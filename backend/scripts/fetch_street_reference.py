from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import pandas as pd

from backend.app.config import DEFAULT_ARCGIS_LAYER_URL
from backend.output_files import staged_outputs
from backend.scripts.sync_collisions import ArcGISClient, normalize_segkey


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "data/processed"
COLLISIONS = OUTPUT / "Collision_Processed.parquet"
SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
STREETS_URL = f"{SERVICES}/Seattle_Streets_1/FeatureServer/0"
NETWORK_URL = f"{SERVICES}/Vision_Zero_High_Injury_Network_Score/FeatureServer/2"
PAGE_SIZE = 2_000
CREDIT = "City of Seattle, Seattle Department of Transportation"
LICENSE_NOTE = (
    "The source items publish an accuracy disclaimer and no explicit reuse license."
)
STREET_FIELDS = ["COMPKEY", "STNAME_ORD", "ARTCLASS", "ARTDESCRIPT", "SPEEDLIMIT", "SEGLENGTH"]
# SDOT draws a divided street as two segments and names each side in UNITDESC: "M L KING JR ER WAY S BETWEEN ...".
ROADWAY_SIDE = r"^(?:(?! BETWEEN ).)*?\b([NSEW]R)\b"
NETWORK_FIELDS = ["SEGMENT_NAME", "FROM_", "TO_", "LENGTH_MI", "HIN_SCORE", "PRIORITY"]


def pages(client: ArcGISClient, params: dict[str, Any]) -> Iterator[list[dict[str, Any]]]:
    offset = 0
    while True:
        payload = client._post_json(
            f"{client.layer_url}/query",
            {
                **params,
                "where": "1=1",
                "orderByFields": "OBJECTID",
                "resultOffset": offset,
                "resultRecordCount": PAGE_SIZE,
            },
        )
        rows = payload.get("features")
        if not isinstance(rows, list):
            raise RuntimeError("ArcGIS query returned no features array")
        if not rows:
            return
        yield rows
        offset += len(rows)


def read_table(client: ArcGISClient, fields: list[str]) -> pd.DataFrame:
    records = [
        feature["attributes"]
        for rows in pages(client, {"f": "json", "outFields": ",".join(fields), "returnGeometry": "false"})
        for feature in rows
    ]
    frame = pd.DataFrame.from_records(records)
    missing = sorted(set(fields) - set(frame.columns))
    if missing:
        raise RuntimeError(f"{client.layer_url} returned no {missing} fields")
    return frame[fields]


def streets(client: ArcGISClient) -> pd.DataFrame:
    frame = read_table(client, [*STREET_FIELDS, "UNITDESC"])
    if frame.empty or frame["COMPKEY"].isna().any() or frame["COMPKEY"].duplicated().any():
        raise RuntimeError("Street segments must be nonempty with unique COMPKEY values")
    frame["COMPKEY"] = frame["COMPKEY"].astype("int32")
    for column in ("STNAME_ORD", "ARTDESCRIPT"):
        frame[column] = frame[column].astype("string").str.strip()
    frame["ARTCLASS"] = pd.to_numeric(frame["ARTCLASS"], errors="coerce").astype("Int8")
    frame["SPEEDLIMIT"] = pd.to_numeric(frame["SPEEDLIMIT"], errors="coerce").astype("Int16")
    frame["SEGLENGTH"] = pd.to_numeric(frame["SEGLENGTH"], errors="coerce")
    frame["ROADWAY"] = frame.pop("UNITDESC").astype("string").str.extract(ROADWAY_SIDE, expand=False)
    return frame.sort_values("COMPKEY").reset_index(drop=True)


def rounded(coordinates: Any) -> Any:
    if isinstance(coordinates[0], (int, float)):
        return [round(value, 5) for value in coordinates]
    return [rounded(part) for part in coordinates]


def network(client: ArcGISClient) -> dict[str, Any]:
    features = []
    for rows in pages(client, {"f": "geojson", "outFields": ",".join(NETWORK_FIELDS), "outSR": "4326"}):
        for feature in rows:
            geometry = feature.get("geometry")
            if not geometry or not geometry.get("coordinates"):
                raise RuntimeError("High Injury Network feature has no geometry")
            missing = sorted(set(NETWORK_FIELDS) - set(feature["properties"]))
            if missing:
                raise RuntimeError(f"High Injury Network feature lacks {missing}")
            features.append({
                "type": "Feature",
                "properties": {name: feature["properties"][name] for name in NETWORK_FIELDS},
                "geometry": {"type": geometry["type"], "coordinates": rounded(geometry["coordinates"])},
            })
    if not features:
        raise RuntimeError("High Injury Network layer returned no features")
    return {"type": "FeatureCollection", "features": features}


def collision_segments(client: ArcGISClient, coldetkeys: pd.Series) -> pd.DataFrame:
    live = read_table(client, ["COLDETKEY", "SEGKEY"])
    if live["COLDETKEY"].duplicated().any():
        raise RuntimeError("Collision layer returned duplicate COLDETKEY values")
    live["COLDETKEY"] = live["COLDETKEY"].astype("int32")
    live["SEGKEY"] = normalize_segkey(live["SEGKEY"])
    wanted = live[live["COLDETKEY"].isin(coldetkeys)]
    if wanted.empty:
        raise RuntimeError("No checked-in COLDETKEY values were found in the collision layer")
    return wanted.sort_values("COLDETKEY").reset_index(drop=True)


def describe(client: ArcGISClient, rows: int, retrieved: str) -> dict[str, Any]:
    metadata = client.metadata()
    edited = ArcGISClient.last_edit(metadata)
    return {
        "layerName": metadata.get("name"),
        "sourceUrl": client.layer_url,
        "lastEditDate": datetime.fromtimestamp(edited / 1000, timezone.utc).isoformat(),
        "retrievedOn": retrieved,
        "rowCount": rows,
        "credit": CREDIT,
    }


def fetch(output: Path, collisions_path: Path, collision_url: str) -> dict[str, Any]:
    retrieved = datetime.now(timezone.utc).date().isoformat()
    coldetkeys = pd.read_parquet(collisions_path, columns=["COLDETKEY"])["COLDETKEY"]
    street_client, network_client, collision_client = (
        ArcGISClient(STREETS_URL), ArcGISClient(NETWORK_URL), ArcGISClient(collision_url),
    )
    try:
        edits_before = [c.last_edit(c.metadata()) for c in (street_client, network_client, collision_client)]
        street_frame = streets(street_client)
        network_collection = network(network_client)
        segment_frame = collision_segments(collision_client, coldetkeys)
        edits_after = [c.last_edit(c.metadata()) for c in (street_client, network_client, collision_client)]
        if edits_before != edits_after:
            raise RuntimeError("A source layer changed while downloading; rerun the script")
        manifest = {
            "files": {
                "Seattle_Streets.parquet": describe(street_client, len(street_frame), retrieved),
                "High_Injury_Network_2026.geojson": describe(
                    network_client, len(network_collection["features"]), retrieved,
                ),
                "Collision_Segments.parquet": {
                    **describe(collision_client, len(segment_frame), retrieved),
                    "checkedInCollisionsMissingFromLayer": int(len(coldetkeys) - len(segment_frame)),
                    "rowsWithoutSegment": int(segment_frame["SEGKEY"].isna().sum()),
                },
            },
            "license": LICENSE_NOTE,
        }
    finally:
        for client in (street_client, network_client, collision_client):
            client.close()

    with staged_outputs(output) as staged:
        street_frame.to_parquet(staged / "Seattle_Streets.parquet", index=False)
        (staged / "High_Injury_Network_2026.geojson").write_text(
            json.dumps(network_collection, separators=(",", ":")) + "\n"
        )
        segment_frame.to_parquet(staged / "Collision_Segments.parquet", index=False)
        (staged / "street_reference_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Download the pinned street reference files.")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--collisions", type=Path, default=COLLISIONS)
    parser.add_argument("--collision-url", default=DEFAULT_ARCGIS_LAYER_URL)
    args = parser.parse_args()
    print(json.dumps(fetch(args.output, args.collisions, args.collision_url), indent=2))
