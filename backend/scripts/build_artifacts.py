from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely import from_wkb

from backend.output_files import staged_outputs
from backend.app.data import DataStore

from backend.app.dataset import (
    EXPECTED_NEIGHBORHOODS,
    EXPECTED_TOTAL,
    VERSION,
    aggregate_annual,
    aggregate_monthly,
    assign,
    dashboard_geojson,
    load_neighborhoods,
    partial_years,
    sha256,
)


ROOT = Path(__file__).resolve().parents[2]
COLLISIONS = ROOT / "data/processed/Collision_Processed.parquet"
NEIGHBORHOODS = ROOT / "data/processed/Neighborhood_Map_Atlas_Neighborhoods.geojson"
STREET_REFERENCE = [
    ROOT / "data/processed/Seattle_Streets.parquet",
    ROOT / "data/processed/High_Injury_Network_2026.geojson",
    ROOT / "data/processed/Collision_Segments.parquet",
]
OUTPUT = ROOT / "data/dashboard"
EXPECTED_ASSIGNMENTS = {"direct": 104_579, "nearest": 1_193, "unassigned": 278}


def load_sources() -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    raw = pd.read_parquet(COLLISIONS)
    geometry = gpd.GeoSeries(from_wkb(raw.pop("geometry")), crs="EPSG:4326")
    points = gpd.GeoDataFrame(raw, geometry=geometry, crs="EPSG:4326")

    polygons = load_neighborhoods(NEIGHBORHOODS)
    if len(points) != EXPECTED_TOTAL:
        raise RuntimeError(f"Expected {EXPECTED_TOTAL:,} collisions; found {len(points):,}.")
    if len(polygons) != EXPECTED_NEIGHBORHOODS or polygons["id"].nunique() != EXPECTED_NEIGHBORHOODS:
        raise RuntimeError("Neighborhood source must contain exactly 94 unique S_HOOD polygons.")
    return points, polygons


def add_segments(points: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    segments = pd.read_parquet(ROOT / "data/processed/Collision_Segments.parquet")
    if segments["COLDETKEY"].duplicated().any():
        raise RuntimeError("Collision_Segments.parquet must have one row per COLDETKEY.")
    merged = points.merge(segments, on="COLDETKEY", how="left", validate="one_to_one")
    if len(merged) != len(points):
        raise RuntimeError("Merging SEGKEY changed the collision row count.")
    return merged


def build(output: Path, enforce_baseline: bool = True) -> dict[str, object]:
    points, polygons = load_sources()
    points = add_segments(points)
    assignment = assign(points, polygons)
    frame = pd.concat([points.drop(columns="geometry"), assignment], axis=1)
    counts = assignment["assignment_method"].value_counts().to_dict()
    counts = {key: int(counts.get(key, 0)) for key in EXPECTED_ASSIGNMENTS}
    if enforce_baseline and counts != EXPECTED_ASSIGNMENTS:
        raise RuntimeError(f"Assignment regression: expected {EXPECTED_ASSIGNMENTS}, found {counts}.")

    with staged_outputs(output) as staged:
        frame.to_parquet(staged / "collisions_assigned.parquet", index=False)
        aggregate_annual(frame, polygons).to_parquet(staged / "neighborhood_annual.parquet", index=False)
        aggregate_monthly(frame, polygons).to_parquet(staged / "context_monthly.parquet", index=False)

        clean_geojson = dashboard_geojson(polygons)
        (staged / "neighborhoods.geojson").write_text(json.dumps(clean_geojson, separators=(",", ":")))

        data_as_of_date = pd.to_datetime(points["INCDATE"], utc=True).max().date()
        data_as_of = data_as_of_date.isoformat()
        built_at = datetime.now(timezone.utc).isoformat()
        collision_hash = sha256(COLLISIONS)
        manifest = {
            "artifactVersion": VERSION,
            "datasetVersion": f"artifact-{collision_hash[:16]}",
            "builtAt": built_at,
            "lastPublishedAt": built_at,
            "dataAsOf": data_as_of,
            "sourceHashes": {
                str(COLLISIONS.relative_to(ROOT)): collision_hash,
                str(NEIGHBORHOODS.relative_to(ROOT)): sha256(NEIGHBORHOODS),
                **{str(path.relative_to(ROOT)): sha256(path) for path in STREET_REFERENCE},
            },
            "availableYears": sorted(int(v) for v in frame["YEAR"].dropna().unique()),
            "partialYears": partial_years(data_as_of_date),
            "knownTimeNightShare": True,
            "collisionCount": len(frame),
            "neighborhoodCount": len(polygons),
            "assignmentCounts": counts,
        }
        (staged / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        DataStore(staged)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build deterministic dashboard artifacts.")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--allow-baseline-drift", action="store_true")
    args = parser.parse_args()
    result = build(args.output, enforce_baseline=not args.allow_baseline_drift)
    print(json.dumps(result, indent=2))
