from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.app.data import SEVERITY_KEYS, DataStore
from backend.app.main import app, get_store
from backend.app.repository import DatasetBundle
from backend.app.severe import MODES, collision_modes, light_key, reference_from, severe_analysis, speed_key
from backend.app.static_export import analytical_files, canonical_json, verify_analytical_outputs, write_export

SEVERE = SEVERITY_KEYS["serious-injury"]
FATAL = SEVERITY_KEYS["fatal"]
INJURY = SEVERITY_KEYS["injury"]
DAMAGE = SEVERITY_KEYS["property-damage"]


def total(counts) -> int:
    return sum(counts.model_dump().values())


def rows(spec: list[dict]) -> pd.DataFrame:
    defaults = {
        "YEAR": 2025, "MONTH": 6, "HOUR": 12.0, "Day_of_Week": "Monday", "MAXSEVERITYDESC": SEVERE,
        "PEDCOUNT": 0, "PEDCYLCOUNT": 0, "LIGHTCOND": "Daylight", "SEGKEY": 1, "X": -122.3, "Y": 47.6,
    }
    frame = pd.DataFrame([{**defaults, **row} for row in spec])
    frame["COLDETKEY"] = range(1, len(frame) + 1)
    frame["SEGKEY"] = frame["SEGKEY"].astype("Int32")
    return frame


def streets(*segments: tuple[int, str | None, int, int, float], sides: dict[int, str] | None = None) -> object:
    frame = pd.DataFrame(segments, columns=["COMPKEY", "STNAME_ORD", "ARTCLASS", "SPEEDLIMIT", "SEGLENGTH"])
    frame["ROADWAY"] = frame["COMPKEY"].map(sides or {}).astype("string")
    return reference_from(frame)


def analyse(frame: pd.DataFrame, reference, years=(2025,), partial=()):
    damage = frame[frame["MAXSEVERITYDESC"] == DAMAGE]
    severe = frame[frame["MAXSEVERITYDESC"].isin([SEVERE, FATAL])]
    return severe_analysis(frame, severe, damage, list(years), list(partial), reference)


def test_mode_precedence_walking_then_biking_then_motor():
    frame = rows([
        {"PEDCOUNT": 1, "PEDCYLCOUNT": 1}, {"PEDCOUNT": 2}, {"PEDCYLCOUNT": 1}, {},
    ])
    assert list(collision_modes(frame)) == ["walking", "walking", "biking", "motor"]


def test_severity_rule_follows_the_description_not_people_counts():
    frame = rows([
        {"MAXSEVERITYDESC": SEVERE, "SEGKEY": 1}, {"MAXSEVERITYDESC": FATAL, "SEGKEY": 1},
        {"MAXSEVERITYDESC": INJURY, "SEGKEY": 1}, {"MAXSEVERITYDESC": DAMAGE, "SEGKEY": 1},
    ])
    frame["SERIOUSINJURIES"] = [0, 0, 3, 0]
    result = analyse(frame, streets((1, "A ST", 1, 25, 5280.0)))
    assert total(result.severe) == 2 and total(result.fatal) == 1
    assert total(result.collisions) == 4
    assert result.annual[0].propertyDamageOnly == 1


def test_unknown_hour_light_and_street_stay_visible():
    frame = rows([
        {"HOUR": np.nan, "LIGHTCOND": "Unknown", "SEGKEY": 99},
        {"HOUR": 22.0, "Day_of_Week": "Sunday", "LIGHTCOND": "Dark - Street Lights On", "SEGKEY": 1},
        {"LIGHTCOND": "Other", "SEGKEY": pd.NA},
    ])
    result = analyse(frame, streets((1, "A ST", 1, 25, 5280.0)))
    assert total(result.unknownHour) == 1
    assert total(result.unmatchedStreet) == 2
    assert total(result.months[5].unknown) == 2 and total(result.months[5].dark) == 1
    assert sum(total(cell.severe) for cell in result.times) == 2
    assert [(cell.day, cell.startHour) for cell in result.times][:2] == [(0, 0), (0, 3)]
    assert len(result.times) == 56
    assert result.times[6 * 8 + 7].severe.motor == 1


@pytest.mark.parametrize("label,key", [
    ("Daylight", "daylight"), ("Dawn", "twilight"), ("Dusk", "twilight"), ("Dark - No Street Lights", "dark"),
    ("Dark - Street Lights Off", "dark"), ("Unknown", "unknown"), ("Other", "unknown"), (None, "unknown"),
])
def test_light_registry(label, key):
    assert light_key(label) == key


@pytest.mark.parametrize("limit,key", [
    (20, "20"), (35, "35"), (40, "40-plus"), (60, "40-plus"), (15, "other"), (0, "not-recorded"), (pd.NA, "not-recorded"),
])
def test_speed_limit_registry(limit, key):
    assert speed_key(limit) == key


def test_partial_years_leave_the_months_only():
    frame = rows([{"YEAR": 2025, "MONTH": 1}, {"YEAR": 2026, "MONTH": 1}])
    result = analyse(frame, streets((1, "A ST", 1, 25, 5280.0)), years=(2025, 2026), partial=(2026,))
    assert total(result.severe) == 2
    assert [(a.year, a.isPartial, total(a.severe)) for a in result.annual] == [(2025, False, 1), (2026, True, 1)]
    assert result.monthYears == [2025]
    assert sum(total(m.daylight) for m in result.months) == 1
    only_partial = analyse(frame[frame["YEAR"] == 2026], streets((1, "A ST", 1, 25, 5280.0)), years=(2026,), partial=(2026,))
    assert only_partial.monthYears == []
    assert sum(total(getattr(m, key)) for m in only_partial.months for key in ("dark", "twilight", "daylight", "unknown")) == 0
    assert total(only_partial.severe) == 1


def test_per_mile_needs_five_collisions_and_a_mile():
    reference = streets((1, "BUSY ST", 1, 25, 2 * 5280.0), (2, "SHORT ST", 1, 25, 0.5 * 5280.0), (3, "QUIET ST", 1, 25, 5280.0))
    frame = rows([{"SEGKEY": 1}] * 5 + [{"SEGKEY": 2}] * 5 + [{"SEGKEY": 3}] * 4 + [{"SEGKEY": 1, "PEDCOUNT": 1}] * 1)
    by_name = {c.name: c for c in analyse(frame, reference).corridors}
    assert by_name["BUSY ST"].perMile.all == 3.0
    assert by_name["BUSY ST"].perMile.motor == 2.5
    assert by_name["BUSY ST"].perMile.walking is None
    assert by_name["SHORT ST"].miles == 0.5 and by_name["SHORT ST"].perMile.all is None
    assert by_name["QUIET ST"].perMile.all is None


def test_a_divided_street_counts_its_length_once():
    mile = 5280.0
    reference = streets(
        (1, "WIDE WAY", 1, 25, 2 * mile), (2, "WIDE WAY", 1, 25, 1.5 * mile), (3, "WIDE WAY", 1, 25, mile),
        (4, "LONE ST", 2, 30, 2 * mile), (5, None, 3, 30, mile), (6, None, 3, 30, mile),
        sides={1: "ER", 2: "WR", 4: "NR", 5: "ER", 6: "WR"},
    )
    assert reference.name_miles == pytest.approx({"WIDE WAY": 3.0, "LONE ST": 2.0})
    assert reference.type_miles == pytest.approx({"principal": 3.0, "minor": 2.0, "collector": 2.0})
    assert reference.speed_miles == pytest.approx({"25": 3.0, "30": 4.0})
    by_name = {c.name: c for c in analyse(rows([{"SEGKEY": 1}] * 3 + [{"SEGKEY": 2}] * 3), reference).corridors}
    assert by_name["WIDE WAY"].perMile.all == 2.0


def test_corridors_keep_the_top_fifteen_of_every_mode_in_one_union():
    segments = [(i + 1, f"S{i:02d}", 1, 25, 2 * 5280.0) for i in range(20)] + [(100, None, 1, 25, 5280.0)]
    spec = [{"SEGKEY": i + 1} for i in range(20) for _ in range(i + 1)]
    spec += [{"SEGKEY": 1, "PEDCYLCOUNT": 1}] * 3 + [{"SEGKEY": 100}] * 30
    result = analyse(rows(spec), streets(*segments))
    names = [c.name for c in result.corridors]
    assert names[:2] == ["S19", "S18"]
    assert "S00" in names
    assert not {"S01", "S02", "S03", "S04"} & set(names)
    assert len(names) == 16
    counts = [total(c.severe) for c in result.corridors]
    assert counts == sorted(counts, reverse=True)
    assert result.unmatchedStreet.motor == 0
    assert total(result.streetTypes[0].severe) == len(spec)


def test_equal_counts_rank_by_name():
    reference = streets((1, "B ST", 1, 25, 5280.0), (2, "A ST", 1, 25, 5280.0))
    result = analyse(rows([{"SEGKEY": 1}, {"SEGKEY": 2}]), reference)
    assert [c.name for c in result.corridors] == ["A ST", "B ST"]


RANGES = [(2015, 2026), (2021, 2025), (2025, 2025), (2026, 2026), (2015, 2015), (2024, 2026)]


@pytest.mark.parametrize("start,end", RANGES)
def test_every_breakdown_reconciles_to_the_severe_total(store: DataStore, start, end):
    result = store.severe_analysis(start, end)
    severe = total(result.severe)
    expected = int(store.collisions[
        store.collisions["YEAR"].between(start, end) & store.collisions["MAXSEVERITYDESC"].isin([SEVERE, FATAL])
    ].shape[0])
    assert severe == expected
    assert sum(total(a.severe) for a in result.annual) == severe
    assert [a.year for a in result.annual] == list(range(start, end + 1))
    assert sum(total(c.severe) for c in result.times) + total(result.unknownHour) == severe
    assert sum(total(g.severe) for g in result.streetTypes) + total(result.unmatchedStreet) == severe
    assert sum(total(g.severe) for g in result.speedLimits) + total(result.unmatchedStreet) == severe
    assert len(result.points) == severe
    assert {mode: sum(p.mode == mode for p in result.points) for mode in MODES} == result.severe.model_dump()
    assert len(result.times) == 56 and len(result.months) == 12
    in_months = sum(total(getattr(m, key)) for m in result.months for key in ("dark", "twilight", "daylight", "unknown"))
    complete = [y for y in range(start, end + 1) if y not in store.partial_years]
    assert result.monthYears == complete
    assert in_months == sum(total(a.severe) for a in result.annual if not a.isPartial)
    assert all(p.lat and p.lng for p in result.points)


def test_checked_in_snapshot_matches_independent_counts(store: DataStore):
    result = store.severe_analysis(2021, 2025)
    assert result.severe.model_dump() == {"walking": 461, "biking": 147, "motor": 661}
    assert total(result.collisions) == 34_883
    assert total(result.fatal) == 143
    assert total(result.unknownHour) == 27
    blocks = [sum(total(c.severe) for c in result.times if c.startHour == hour) for hour in range(0, 24, 3)]
    assert blocks == [160, 66, 86, 113, 163, 252, 219, 183]
    assert [total(getattr(m, "dark")) for m in result.months][11] == 68
    assert [total(g.severe) for g in result.streetTypes] == [640, 327, 92, 204, 5, 0]
    assert total(result.unmatchedStreet) == 1
    corridors = {c.name: c for c in result.corridors}
    assert total(corridors["RAINIER AVE S"].severe) == 74 and round(corridors["RAINIER AVE S"].miles, 1) == 8.0
    assert total(corridors["AURORA AVE N"].severe) == 70
    assert corridors["M L KING JR WAY S"].miles == pytest.approx(6.8, abs=0.1)
    assert corridors["2ND AVE"].miles == pytest.approx(1.6, abs=0.1)
    full = store.severe_analysis(2015, 2026)
    assert [total(a.severe) for a in full.annual] == [162, 203, 195, 186, 193, 170, 221, 257, 299, 246, 246, 123]


def test_per_mile_keeps_enough_digits_for_the_page_to_round_once(store: DataStore):
    rainier = next(row for row in store.severe_analysis(2015, 2015).corridors if row.name == "RAINIER AVE S")
    assert total(rainier.severe) == 10 and rainier.miles == 8.02
    assert f"{rainier.perMile.all:.1f}" == "1.2"


def test_invalid_years_still_raise(store: DataStore):
    with pytest.raises(ValueError):
        store.severe_analysis(2026, 2015)
    with pytest.raises(ValueError):
        store.severe_analysis(2010, 2012)


@pytest.fixture(scope="module")
def old_store(store: DataStore) -> DataStore:
    """An older Atlas version: none of the three severe-page columns."""
    collisions = store.collisions.loc[store.collisions["YEAR"].eq(2025)].drop(columns=["PEDCYLCOUNT", "LIGHTCOND", "SEGKEY"])
    manifest = {**store.manifest, "availableYears": [2025], "partialYears": [], "dataAsOf": "2025-12-31", "collisionCount": len(collisions)}
    return DataStore(bundle=DatasetBundle(
        manifest, collisions,
        store.annual.loc[store.annual["YEAR"].eq(2025)].copy(),
        store.monthly.loc[store.monthly["YEAR"].eq(2025)].copy(), store.geojson,
    ))


@pytest.mark.parametrize("missing", ["PEDCYLCOUNT", "LIGHTCOND", "SEGKEY"])
def test_each_missing_column_makes_the_analysis_unavailable(store: DataStore, missing):
    partial = DataStore(bundle=DatasetBundle(
        {**store.manifest}, store.collisions.drop(columns=[missing]), store.annual.copy(), store.monthly.copy(), store.geojson,
    ))
    assert partial.severe_analysis(2021, 2022).model_dump() == {"status": "unavailable", "selectedYears": [2021, 2022]}


def test_old_dataset_is_unavailable_through_store_route_and_export(old_store: DataStore, tmp_path: Path):
    assert old_store.severe_analysis(2025, 2025).model_dump() == {"status": "unavailable", "selectedYears": [2025]}
    with pytest.raises(ValueError):
        old_store.severe_analysis(2024, 2025)
    app.dependency_overrides[get_store] = lambda: old_store
    try:
        client = TestClient(app)
        assert client.get("/api/citywide/severe", params={"start_year": 2025, "end_year": 2025}).json() == {
            "status": "unavailable", "selectedYears": [2025],
        }
        assert client.get("/api/citywide/severe", params={"start_year": 2024, "end_year": 2025}).status_code == 422
    finally:
        app.dependency_overrides.pop(get_store, None)
    files = dict(analytical_files(old_store))
    assert files["severe/2025-2025.json"] == {"status": "unavailable", "selectedYears": [2025]}
    assert "high-injury-network.geojson" in files
    manifest = write_export(old_store, tmp_path, code_revision="rev", provenance={"python": "locked"}, verify=True)
    assert {"severe/2025-2025.json", "high-injury-network.geojson"} <= set(manifest["files"])


def test_available_export_matches_the_reference_route(store: DataStore, tmp_path: Path):
    collisions = store.collisions.loc[store.collisions["YEAR"].eq(2025)].copy()
    single = DataStore(bundle=DatasetBundle(
        {**store.manifest, "availableYears": [2025], "partialYears": [], "dataAsOf": "2025-12-31", "collisionCount": len(collisions)},
        collisions,
        store.annual.loc[store.annual["YEAR"].eq(2025)].copy(),
        store.monthly.loc[store.monthly["YEAR"].eq(2025)].copy(), store.geojson,
    ))
    files = dict(analytical_files(single))
    assert files["severe/2025-2025.json"]["status"] == "available"
    assert canonical_json(files["severe/2025-2025.json"])
    assert files["high-injury-network.geojson"]["type"] == "FeatureCollection"
    app.dependency_overrides[get_store] = lambda: single
    try:
        route = TestClient(app).get("/api/citywide/severe", params={"start_year": 2025, "end_year": 2025}).json()
    finally:
        app.dependency_overrides.pop(get_store, None)
    assert route == json.loads(canonical_json(files["severe/2025-2025.json"]))
