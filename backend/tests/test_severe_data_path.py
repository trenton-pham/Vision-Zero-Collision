from __future__ import annotations

import copy
from urllib.parse import parse_qs

import httpx
import pandas as pd
import pytest

import backend.scripts.build_artifacts as builder
import backend.scripts.fetch_street_reference as street_reference
from backend.app.data import DataStore
from backend.app.repository import ArtifactDatasetRepository, DatasetBundle
from backend.scripts.sync_collisions import ArcGISClient, clean_features
from backend.tests.test_time_quality import features

NEW_COLUMNS = ["PEDCYLCOUNT", "LIGHTCOND", "SEGKEY"]


def test_live_features_normalize_light_segment_and_cyclist_count() -> None:
    collection = copy.deepcopy(features(["1/15/2025 9:00:00 PM"] * 5))
    values = [
        (" Dark - Street Lights On ", 0, 2),
        (None, 123, 0),
        ("   ", None, 1),
        ("Dusk", 456, 3),
        ("", 0, 0),
    ]
    for feature, (light, segment, cyclists) in zip(collection["features"], values, strict=True):
        feature["properties"].update(LIGHTCOND=light, SEGKEY=segment, PEDCYLCOUNT=cyclists)

    cleaned, _ = clean_features(collection)

    assert cleaned["LIGHTCOND"].tolist() == ["Dark - Street Lights On", "Unknown", "Unknown", "Dusk", "Unknown"]
    assert cleaned["SEGKEY"].isna().tolist() == [True, False, True, False, True]
    assert cleaned["SEGKEY"].dropna().tolist() == [123, 456]
    assert cleaned["PEDCYLCOUNT"].tolist() == [2, 0, 1, 3, 0]


def test_negative_cyclist_count_is_rejected() -> None:
    collection = copy.deepcopy(features(["1/15/2025 9:00:00 PM"]))
    collection["features"][0]["properties"]["PEDCYLCOUNT"] = -1
    with pytest.raises(RuntimeError, match="negative"):
        clean_features(collection)


def test_published_dataset_without_new_columns_still_loads(store: DataStore) -> None:
    old = store.collisions.drop(columns=NEW_COLUMNS)
    bundle = DatasetBundle(
        manifest=dict(store.manifest),
        collisions=old,
        annual=store.annual,
        monthly=store.monthly,
        geojson=store.geojson,
    )

    loaded = DataStore(store.artifact_dir, validate_sources=False, bundle=bundle)

    assert not set(NEW_COLUMNS) & set(loaded.collisions.columns)
    assert len(loaded.collisions) == len(store.collisions)


def test_artifact_snapshot_carries_new_columns_with_compact_types(store: DataStore) -> None:
    loaded = ArtifactDatasetRepository(store.artifact_dir).load_active(validate_sources=False).collisions
    assert set(NEW_COLUMNS) <= set(loaded.columns)
    assert str(loaded["SEGKEY"].dtype) == "Int32"
    assert str(loaded["LIGHTCOND"].dtype) == "category"
    assert not loaded["SEGKEY"].eq(0).any()


def test_add_segments_keeps_rows_and_rejects_duplicate_keys(tmp_path, monkeypatch) -> None:
    points = pd.DataFrame({"COLDETKEY": [1, 2, 3]})
    root = tmp_path
    (root / "data/processed").mkdir(parents=True)
    segments = pd.DataFrame({"COLDETKEY": [1, 2], "SEGKEY": pd.array([10, None], dtype="Int32")})
    segments.to_parquet(root / "data/processed/Collision_Segments.parquet", index=False)
    monkeypatch.setattr(builder, "ROOT", root)

    merged = builder.add_segments(points)
    assert merged["COLDETKEY"].tolist() == [1, 2, 3]
    assert merged["SEGKEY"].isna().tolist() == [False, True, True]

    pd.concat([segments, segments]).to_parquet(root / "data/processed/Collision_Segments.parquet", index=False)
    with pytest.raises(pd.errors.MergeError):
        builder.add_segments(points)


def paged_client(rows: list[dict], page_size: int) -> ArcGISClient:
    def handler(request: httpx.Request) -> httpx.Response:
        params = parse_qs(request.content.decode())
        offset = int(params["resultOffset"][0])
        page = rows[offset : offset + page_size]
        return httpx.Response(200, json={"features": [{"attributes": row} for row in page]})

    return ArcGISClient("https://example.test/layer", httpx.Client(transport=httpx.MockTransport(handler)))


def street(key: int, described: str = "MAIN ST BETWEEN 1ST AVE AND 2ND AVE") -> dict:
    return {"COMPKEY": key, "UNITDESC": described, "STNAME_ORD": " MAIN ST ", "ARTCLASS": 1, "ARTDESCRIPT": "Principal", "SPEEDLIMIT": 25, "SEGLENGTH": 100.5}


def test_street_reference_reads_every_page(monkeypatch) -> None:
    monkeypatch.setattr(street_reference, "PAGE_SIZE", 2)
    frame = street_reference.streets(paged_client([street(key) for key in (5, 3, 4, 1, 2)], 2))
    assert frame["COMPKEY"].tolist() == [1, 2, 3, 4, 5]
    assert frame["STNAME_ORD"].eq("MAIN ST").all()


def test_street_reference_rejects_duplicate_segment_keys() -> None:
    with pytest.raises(RuntimeError, match="unique COMPKEY"):
        street_reference.streets(paged_client([street(1), street(1)], 10))


def test_street_reference_keeps_the_side_of_a_divided_street() -> None:
    frame = street_reference.streets(paged_client([
        street(1, "M L KING JR ER WAY S BETWEEN S OTHELLO ST AND S MYRTLE ST"),
        street(2, "MERCER SR ST BETWEEN 1ST AVE N AND 2ND AVE N"),
        street(3, "MAIN ST BETWEEN BEACON WR AVE S AND 2ND AVE"),
        street(4, None),
    ], 10))
    assert frame["ROADWAY"].isna().tolist() == [False, False, True, True]
    assert frame["ROADWAY"].dropna().tolist() == ["ER", "SR"]
