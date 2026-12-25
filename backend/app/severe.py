from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd

from .schemas import (
    ModeCounts,
    SevereAnalysis,
    SevereAnnual,
    SevereCorridor,
    SeverePerMile,
    SeverePoint,
    SevereMonth,
    SevereStreetGroup,
    SevereTimeCell,
)


STREET_DIR = Path(__file__).resolve().parents[2] / "data/processed"
SEVERE_COLUMNS = frozenset({"PEDCYLCOUNT", "LIGHTCOND", "SEGKEY"})
MODES = ("walking", "biking", "motor")
FATAL = "Fatal Collision"
FEET_PER_MILE = 5280
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
HOUR_BLOCKS = range(0, 24, 3)
LIGHT_KEYS = ("dark", "twilight", "daylight", "unknown")
# LIGHTCOND label prefix -> key. Anything unlisted, including "Unknown" and "Other", is unknown.
LIGHT_PREFIXES = (("Daylight", "daylight"), ("Dawn", "twilight"), ("Dusk", "twilight"), ("Dark", "dark"))
# SDOT ARTCLASS code -> (key, label). Dict order is the display order; unlisted codes fall to "other".
STREET_TYPES = {
    1: ("principal", "Principal arterial"),
    2: ("minor", "Minor arterial"),
    3: ("collector", "Collector arterial"),
    0: ("not-arterial", "Not an arterial"),
    4: ("highway", "Highway or freeway"),
    5: ("highway", "Highway or freeway"),
}
STREET_TYPE_OTHER = ("other", "Other or unclassified")
STREET_TYPE_ORDER = list(dict.fromkeys([*STREET_TYPES.values(), STREET_TYPE_OTHER]))
SPEED_LIMITS = {
    20: ("20", "20 mph"),
    25: ("25", "25 mph"),
    30: ("30", "30 mph"),
    35: ("35", "35 mph"),
}
SPEED_LIMIT_FAST = ("40-plus", "40 mph or more")
SPEED_LIMIT_OTHER = ("other", "Other limit")
SPEED_LIMIT_UNRECORDED = ("not-recorded", "Not recorded")
SPEED_LIMIT_ORDER = [*SPEED_LIMITS.values(), SPEED_LIMIT_FAST, SPEED_LIMIT_OTHER, SPEED_LIMIT_UNRECORDED]
CORRIDOR_LIMIT = 15
# Below these a per-mile figure is dominated by one or two collisions.
PER_MILE_MIN_COUNT = 5
PER_MILE_MIN_MILES = 1.0
OPPOSITE_ROADWAY = {"NR": "SR", "SR": "NR", "ER": "WR", "WR": "ER"}


def light_key(label: object) -> str:
    text = label if isinstance(label, str) else ""
    return next((key for prefix, key in LIGHT_PREFIXES if text.startswith(prefix)), "unknown")


def speed_key(limit: object) -> str:
    if pd.isna(limit) or limit == 0:
        return SPEED_LIMIT_UNRECORDED[0]
    if limit >= 40:
        return SPEED_LIMIT_FAST[0]
    return SPEED_LIMITS.get(int(limit), SPEED_LIMIT_OTHER)[0]


@dataclass(frozen=True)
class StreetReference:
    segments: pd.DataFrame
    type_miles: dict[str, float]
    speed_miles: dict[str, float]
    name_miles: dict[str, float]


def street_miles(segments: pd.DataFrame) -> pd.Series:
    """Miles of street. The two sides of a divided street share one length, that of the longer side."""
    miles = segments["SEGLENGTH"].fillna(0) / FEET_PER_MILE
    sides = miles.groupby([segments["STNAME_ORD"], segments["ROADWAY"]]).sum()

    def side_miles(side: pd.Series) -> np.ndarray:
        return sides.reindex(pd.MultiIndex.from_arrays([segments["STNAME_ORD"], side])).fillna(0).to_numpy()

    own, opposite = side_miles(segments["ROADWAY"]), side_miles(segments["ROADWAY"].map(OPPOSITE_ROADWAY))
    divided = (own > 0) & (opposite > 0)
    return miles * np.divide(np.maximum(own, opposite), own + opposite, out=np.ones(len(miles)), where=divided)


def reference_from(segments: pd.DataFrame) -> StreetReference:
    segments = segments.set_index("COMPKEY")
    segments["type"] = segments["ARTCLASS"].astype(object).map(
        lambda code: STREET_TYPES.get(code, STREET_TYPE_OTHER)[0] if pd.notna(code) else STREET_TYPE_OTHER[0],
    )
    segments["speed"] = segments["SPEEDLIMIT"].astype(object).map(speed_key)
    segments["miles"] = street_miles(segments)
    return StreetReference(
        segments,
        segments.groupby("type")["miles"].sum().to_dict(),
        segments.groupby("speed")["miles"].sum().to_dict(),
        segments.dropna(subset=["STNAME_ORD"]).groupby("STNAME_ORD")["miles"].sum().to_dict(),
    )


@lru_cache(maxsize=1)
def street_reference() -> StreetReference:
    return reference_from(pd.read_parquet(STREET_DIR / "Seattle_Streets.parquet"))


@lru_cache(maxsize=1)
def high_injury_network() -> dict:
    return json.loads((STREET_DIR / "High_Injury_Network_2026.geojson").read_text())


def collision_modes(frame: pd.DataFrame) -> pd.Series:
    return pd.Series(
        np.select([frame["PEDCOUNT"] > 0, pd.to_numeric(frame["PEDCYLCOUNT"], errors="coerce") > 0], MODES[:2], MODES[2]),
        index=frame.index, dtype=object,
    )


def mode_counts(tally: Counter, *key: object) -> ModeCounts:
    return ModeCounts(**{mode: tally[(*key, mode)] for mode in MODES})


def count_modes(mode: pd.Series) -> ModeCounts:
    return ModeCounts(**{name: int((mode == name).sum()) for name in MODES})


def severe_analysis(
    all_rows: pd.DataFrame,
    severe: pd.DataFrame,
    property_damage: pd.DataFrame,
    years: list[int],
    partial_years: list[int],
    streets: StreetReference,
) -> SevereAnalysis:
    """Count severe collisions by mode. The three mode columns are the only totals, so views cannot disagree."""
    severe = severe.sort_values("COLDETKEY")
    mode = collision_modes(severe)
    day = severe["Day_of_Week"].astype(object).map({name: index for index, name in enumerate(DAYS)})
    known_time = severe["HOUR"].notna() & day.notna()
    block = (severe["HOUR"].fillna(0) // 3 * 3).astype(int)
    light = severe["LIGHTCOND"].astype(object).map(light_key)
    segment = severe["SEGKEY"].astype("float64")
    matched = segment.isin(streets.segments.index)
    street = streets.segments.loc[segment[matched].astype(int)]
    matched_mode = mode[matched].to_numpy()
    complete = [year for year in years if year not in partial_years]
    in_complete = severe["YEAR"].isin(complete)
    named = street["STNAME_ORD"].notna().to_numpy()

    by_year = Counter(zip(severe["YEAR"], mode))
    by_time = Counter(zip(day[known_time], block[known_time], mode[known_time]))
    by_light = Counter(zip(severe.loc[in_complete, "MONTH"], light[in_complete], mode[in_complete]))
    by_type = Counter(zip(street["type"], matched_mode))
    by_speed = Counter(zip(street["speed"], matched_mode))
    by_name = Counter(zip(street["STNAME_ORD"][named], matched_mode[named]))
    damage_by_year = property_damage.groupby("YEAR").size()

    names = sorted({name for name, _ in by_name})
    per_mode = {name: {m: by_name[(name, m)] for m in MODES} for name in names}
    total = {name: sum(counts.values()) for name, counts in per_mode.items()}
    rankings = {"all": total, **{m: {name: per_mode[name][m] for name in names} for m in MODES}}
    chosen = {
        name
        for counts in rankings.values()
        for name in sorted((n for n in names if counts[n] > 0), key=lambda n: (-counts[n], n))[:CORRIDOR_LIMIT]
    }

    def per_mile(count: int, miles: float) -> float | None:
        return round(count / miles, 4) if count >= PER_MILE_MIN_COUNT and miles >= PER_MILE_MIN_MILES else None

    def group(order: list[tuple[str, str]], tally: Counter, miles: dict[str, float]) -> list[SevereStreetGroup]:
        return [
            SevereStreetGroup(key=key, label=label, miles=round(miles.get(key, 0.0), 2), severe=mode_counts(tally, key))
            for key, label in order
        ]

    return SevereAnalysis(
        status="available",
        selectedYears=years,
        collisions=count_modes(collision_modes(all_rows)),
        severe=count_modes(mode),
        fatal=count_modes(mode[severe["MAXSEVERITYDESC"] == FATAL]),
        annual=[
            SevereAnnual(
                year=year, isPartial=year in partial_years, severe=mode_counts(by_year, year),
                propertyDamageOnly=int(damage_by_year.get(year, 0)),
            )
            for year in years
        ],
        times=[
            SevereTimeCell(day=index, startHour=start, severe=mode_counts(by_time, index, start))
            for index in range(len(DAYS)) for start in HOUR_BLOCKS
        ],
        unknownHour=count_modes(mode[~known_time]),
        months=[
            SevereMonth(month=month, **{key: mode_counts(by_light, month, key) for key in LIGHT_KEYS})
            for month in range(1, 13)
        ],
        monthYears=complete,
        streetTypes=group(STREET_TYPE_ORDER, by_type, streets.type_miles),
        speedLimits=group(SPEED_LIMIT_ORDER, by_speed, streets.speed_miles),
        unmatchedStreet=count_modes(mode[~matched]),
        corridors=[
            SevereCorridor(
                name=name,
                miles=round(streets.name_miles[name], 2),
                severe=ModeCounts(**per_mode[name]),
                perMile=SeverePerMile(
                    all=per_mile(total[name], streets.name_miles[name]),
                    **{m: per_mile(per_mode[name][m], streets.name_miles[name]) for m in MODES},
                ),
            )
            for name in sorted(chosen, key=lambda n: (-total[n], n))
        ],
        points=[
            SeverePoint(lat=round(lat, 5), lng=round(lng, 5), mode=m)
            for lat, lng, m in zip(severe["Y"], severe["X"], mode)
        ],
    )
