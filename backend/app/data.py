from __future__ import annotations

import threading
from collections import OrderedDict
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Callable, Iterable, TypeVar
from zoneinfo import ZoneInfo

import geopandas as gpd
import numpy as np
import pandas as pd
from pyproj import Transformer
from scipy.stats import gaussian_kde
from shapely.geometry import Point

from .config import Settings
from .dataset import add_metric_columns
from .repository import (
    ArtifactDatasetRepository, ArtifactError, DatasetBundle, MongoDatasetRepository,
    compact_collisions,
)
from .severe import SEVERE_COLUMNS, severe_analysis, street_reference
from .schemas import (
    ApiModel,
    AnnualMetric,
    CitywideSummary,
    CitywideTrendContext,
    DatasetMeta,
    DowntownAnnual,
    DowntownComparisonResponse,
    JunctionBreakdownResponse,
    JunctionCategory,
    HeatmapPoint,
    HeatmapResponse,
    KdeCell,
    KdeResponse,
    MetricDefinition,
    MonthlyMetric,
    NeighborhoodContext,
    NeighborhoodMetricSet,
    ResolveResponse,
    SevereResponse,
    SevereUnavailable,
    ShiftPeriod,
    SpatialShiftResponse,
    TrendComparison,
    TrendPeriod,
    WeeklyContribution,
    WeeklySeries,
)


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_ARTIFACT_DIR = ROOT / "data/dashboard"
DOWNTOWN_BBOX = {"yMin": 47.595, "yMax": 47.620, "xMin": -122.345, "xMax": -122.320}
# Raw ArcGIS JUNCTIONTYPE label -> (key, short label). Dict order is the display order.
JUNCTION_CATEGORIES = {
    "At Intersection (intersection related)": ("intersection", "At intersection"),
    "Mid-Block (not related to intersection)": ("midblock", "Mid-block"),
    "Mid-Block (but intersection related)": ("midblock-near", "Mid-block, near intersection"),
    "At Intersection (but not related to intersection)": ("intersection-unrelated", "At intersection, unrelated"),
    "Driveway Junction": ("driveway", "Driveway"),
    "Ramp Junction": ("other", "Other"),
    "Unknown": ("unknown", "Unknown"),
}
JUNCTION_OTHER = ("other", "Other")
# Below this many collisions a category's mean severity is too noisy to show.
JUNCTION_MIN_MEAN_N = 30
JUNCTION_ORDER = list(dict.fromkeys(JUNCTION_CATEGORIES.values()))


def junction_keys(raw: pd.Series) -> pd.Series:
    return raw.astype(object).map(lambda value: JUNCTION_CATEGORIES.get(value, JUNCTION_OTHER)[0])


SEVERITY_KEYS = {
    "property-damage": "Property Damage Only Collision",
    "injury": "Injury Collision",
    "serious-injury": "Serious Injury Collision",
    "fatal": "Fatal Collision",
    "unknown": None,
}
_DENSITY_CACHE_MAX_ENTRIES = 32
_DENSITY_CACHE_MAX_BYTES = 8 * 1024**2
_DensityResponse = TypeVar("_DensityResponse", bound=ApiModel)


class DataStore:
    def __init__(
        self,
        artifact_dir: Path = DEFAULT_ARTIFACT_DIR,
        validate_sources: bool = True,
        bundle: DatasetBundle | None = None,
    ):
        self.artifact_dir = Path(artifact_dir)
        if bundle is None:
            bundle = ArtifactDatasetRepository(self.artifact_dir).load_active(validate_sources)
            self.neighborhoods = gpd.read_file(self.artifact_dir / "neighborhoods.geojson").sort_values("id")
        else:
            self.neighborhoods = gpd.GeoDataFrame.from_features(bundle.geojson, crs="EPSG:4326").sort_values("id")
        self.manifest = dict(bundle.manifest)
        self.collisions = compact_collisions(bundle.collisions)
        self.annual = bundle.annual.copy()
        self.monthly = bundle.monthly.copy()
        self.geojson = bundle.geojson

        self.manifest.setdefault("datasetVersion", self.manifest["artifactVersion"])
        self.manifest.setdefault("lastPublishedAt", self.manifest.get("builtAt"))
        self._validate_bundle()
        self.neighborhoods_projected = self.neighborhoods.to_crs("EPSG:26910")
        self.name_by_id = dict(zip(self.neighborhoods["id"], self.neighborhoods["name"], strict=True))
        self.has_known_time_night_share = bool(self.manifest.get("knownTimeNightShare"))
        self._known_time_by_scope_year: dict[tuple[str, int], int] = {}
        if self.has_known_time_night_share:
            known = self.collisions.loc[self.collisions["HOUR"].notna()]
            self._known_time_by_scope_year = {
                (str(scope), int(year)): int(count)
                for (scope, year), count in known.groupby(
                    ["neighborhood_id", "YEAR"], observed=True
                ).size().items()
            }
            self._known_time_by_scope_year.update({
                ("citywide", int(year)): int(count)
                for year, count in known.groupby("YEAR").size().items()
            })

        self.collisions = add_metric_columns(self.collisions)
        self._density_cache: OrderedDict[tuple[str, int, int, tuple[str, ...]], bytes] = OrderedDict()
        self._density_cache_bytes = 0
        self._density_cache_lock = threading.Lock()
        self._heatmap_lock = threading.Lock()
        self._kde_lock = threading.Lock()

    def _validate_bundle(self) -> None:
        collision_columns = {
            "INCKEY", "COLDETKEY", "MAXSEVERITYDESC", "INJURIES", "SERIOUSINJURIES",
            "FATALITIES", "PEDCOUNT", "INCDATE", "JUNCTIONTYPE", "HOUR", "Day_of_Week",
            "YEAR", "MONTH", "X", "Y",
        }
        annual_columns = {
            "neighborhood_id", "YEAR", "collision_count", "injuries", "serious_injuries",
            "fatalities", "total_severity", "pedestrian_collisions", "intersection_collisions",
            "night_collisions", "weekend_collisions", "mean_severity",
        }
        monthly_columns = annual_columns | {"period", "MONTH"}
        missing = {
            "collisions": sorted(collision_columns - set(self.collisions.columns)),
            "annual": sorted(annual_columns - set(self.annual.columns)),
            "monthly": sorted(monthly_columns - set(self.monthly.columns)),
        }
        missing = {key: value for key, value in missing.items() if value}
        if missing:
            raise ArtifactError(f"Dataset is missing required columns: {missing}")
        if self.collisions.empty or self.annual.empty or self.monthly.empty:
            raise ArtifactError("Dataset collections must not be empty")
        if len(self.collisions) != int(self.manifest["collisionCount"]):
            raise ArtifactError("Dataset collision count does not match its manifest")
        if len(self.neighborhoods) != int(self.manifest["neighborhoodCount"]):
            raise ArtifactError("Dataset neighborhood count does not match its manifest")

        for key in ("INCKEY", "COLDETKEY"):
            if self.collisions[key].isna().any():
                raise ArtifactError(f"Dataset contains missing {key} values")
        if self.collisions["COLDETKEY"].duplicated().any():
            raise ArtifactError("Dataset contains duplicate COLDETKEY values")
        if "OBJECTID" in self.collisions:
            if self.collisions["OBJECTID"].isna().any() or self.collisions["OBJECTID"].duplicated().any():
                raise ArtifactError("Dataset contains missing or duplicate OBJECTID values")

        count_columns = ["INJURIES", "SERIOUSINJURIES", "FATALITIES", "PEDCOUNT"]
        if self.collisions[count_columns].lt(0).any().any():
            raise ArtifactError("Dataset contains negative collision counts")
        metric_columns = [
            "collision_count", "injuries", "serious_injuries", "fatalities", "total_severity",
            "pedestrian_collisions", "intersection_collisions", "night_collisions",
            "weekend_collisions",
        ]
        if self.annual[metric_columns].lt(0).any().any() or self.monthly[metric_columns].lt(0).any().any():
            raise ArtifactError("Dataset contains negative aggregate metrics")

        incident_dates = pd.to_datetime(self.collisions["INCDATE"], utc=True, errors="coerce")
        if incident_dates.isna().any():
            raise ArtifactError("Dataset contains invalid incident dates")
        newest_incident = incident_dates.max().date()
        if newest_incident.isoformat() != str(self.manifest["dataAsOf"]):
            raise ArtifactError("Dataset newest incident date does not match its manifest")
        if newest_incident > datetime.now(ZoneInfo("America/Los_Angeles")).date():
            raise ArtifactError("Dataset contains incident dates in the future")

        minimum_year = min(int(value) for value in self.manifest["availableYears"])
        maximum_year = max(int(value) for value in self.manifest["availableYears"])
        scopes = {str(value) for value in self.neighborhoods["id"]} | {"citywide"}
        expected_annual = {
            (scope, year)
            for scope in scopes
            for year in range(minimum_year, maximum_year + 1)
        }
        annual_keys = set(zip(
            self.annual["neighborhood_id"].astype(str),
            self.annual["YEAR"].astype(int),
            strict=True,
        ))
        if len(self.annual) != len(annual_keys) or annual_keys != expected_annual:
            raise ArtifactError("Annual aggregates are not uniquely zero-filled for every scope and year")

        periods = pd.period_range(f"{minimum_year}-01", newest_incident.strftime("%Y-%m"), freq="M")
        expected_monthly = {(scope, str(period)) for scope in scopes for period in periods}
        monthly_keys = set(zip(
            self.monthly["neighborhood_id"].astype(str),
            self.monthly["period"].astype(str),
            strict=True,
        ))
        if len(self.monthly) != len(monthly_keys) or monthly_keys != expected_monthly:
            raise ArtifactError("Monthly aggregates are not uniquely zero-filled through dataAsOf")

        raw_count = len(self.collisions)
        annual_citywide = int(
            self.annual.loc[self.annual["neighborhood_id"] == "citywide", "collision_count"].sum()
        )
        monthly_citywide = int(
            self.monthly.loc[self.monthly["neighborhood_id"] == "citywide", "collision_count"].sum()
        )
        if annual_citywide != raw_count or monthly_citywide != raw_count:
            raise ArtifactError("Citywide aggregates do not reconcile with collision records")

        monthly_by_year = self.monthly.groupby(
            ["neighborhood_id", "YEAR"], as_index=False
        )[metric_columns].sum()
        annual_totals = self.annual[["neighborhood_id", "YEAR", *metric_columns]]
        comparison = annual_totals.merge(
            monthly_by_year,
            on=["neighborhood_id", "YEAR"],
            how="outer",
            suffixes=("_annual", "_monthly"),
            indicator=True,
        )
        if not comparison["_merge"].eq("both").all() or any(
            not comparison[f"{column}_annual"].eq(comparison[f"{column}_monthly"]).all()
            for column in metric_columns
        ):
            raise ArtifactError("Annual and monthly aggregates do not reconcile")

    @property
    def available_years(self) -> list[int]:
        return [int(v) for v in self.manifest["availableYears"]]

    @property
    def partial_years(self) -> list[int]:
        return [int(v) for v in self.manifest["partialYears"]]

    def validate_year_range(self, start_year: int, end_year: int) -> None:
        minimum, maximum = min(self.available_years), max(self.available_years)
        if start_year > end_year:
            raise ValueError("start_year must be less than or equal to end_year")
        if start_year < minimum or end_year > maximum:
            raise ValueError(f"year range must be between {minimum} and {maximum}")

    def meta(self) -> DatasetMeta:
        definitions = [
            MetricDefinition(key="collisionCount", label="Collisions", definition="Recorded collisions in the selected years.", unit="count"),
            MetricDefinition(key="injuries", label="Injuries", definition="Sum of reported injuries.", unit="people"),
            MetricDefinition(key="seriousInjuries", label="Serious injuries", definition="Sum of reported serious injuries.", unit="people"),
            MetricDefinition(key="fatalities", label="Fatalities", definition="Sum of reported fatalities.", unit="people"),
            MetricDefinition(key="totalSeverity", label="Severity burden", definition="Injuries + 3× serious injuries + 5× fatalities.", unit="score"),
            MetricDefinition(key="meanSeverity", label="Mean severity", definition="Composite severity burden per collision.", unit="score/collision"),
            MetricDefinition(key="pedestrianCollisions", label="Pedestrian-involved", definition="Collisions where PEDCOUNT is greater than zero.", unit="count"),
            MetricDefinition(key="intersectionShare", label="Intersection share", definition="Share whose junction type starts with At Intersection.", unit="percent"),
            MetricDefinition(
                key="nightShare", label="Night share",
                definition=(
                    "Share of collisions with a recorded incident time occurring from 20:00 through 05:59."
                    if self.has_known_time_night_share
                    else "Unavailable until the dataset is refreshed with recorded-time information."
                ),
                unit="percent",
            ),
            MetricDefinition(key="weekendShare", label="Weekend share", definition="Share occurring Saturday or Sunday.", unit="percent"),
        ]
        return DatasetMeta(
            dataAsOf=self.manifest["dataAsOf"],
            availableYears=self.available_years,
            partialYears=self.partial_years,
            metricDefinitions=definitions,
            neighborhoodCount=int(self.manifest["neighborhoodCount"]),
            collisionCount=int(self.manifest["collisionCount"]),
            artifactVersion=self.manifest["artifactVersion"],
            datasetVersion=self.manifest["datasetVersion"],
            lastPublishedAt=self.manifest.get("lastPublishedAt"),
        )

    @staticmethod
    def _nullable_ratio(numerator: float, denominator: int) -> float | None:
        return round(float(numerator) / denominator, 4) if denominator else None

    def _metric_set_from_annual(self, neighborhood_id: str, rows: pd.DataFrame) -> NeighborhoodMetricSet:
        count = int(rows["collision_count"].sum())
        severity = int(rows["total_severity"].sum())
        known_time_count = sum(
            self._known_time_by_scope_year.get((neighborhood_id, int(year)), 0)
            for year in rows["YEAR"]
        )
        return NeighborhoodMetricSet(
            id=neighborhood_id,
            name=self.name_by_id.get(neighborhood_id, "Citywide"),
            collisionCount=count,
            injuries=int(rows["injuries"].sum()),
            seriousInjuries=int(rows["serious_injuries"].sum()),
            fatalities=int(rows["fatalities"].sum()),
            totalSeverity=severity,
            meanSeverity=round(severity / count, 3) if count else None,
            pedestrianCollisions=int(rows["pedestrian_collisions"].sum()),
            intersectionShare=self._nullable_ratio(rows["intersection_collisions"].sum(), count),
            nightShare=(
                self._nullable_ratio(rows["night_collisions"].sum(), known_time_count)
                if self.has_known_time_night_share else None
            ),
            weekendShare=self._nullable_ratio(rows["weekend_collisions"].sum(), count),
        )

    def neighborhood_summary(self, start_year: int, end_year: int) -> list[NeighborhoodMetricSet]:
        self.validate_year_range(start_year, end_year)
        subset = self.annual[self.annual["YEAR"].between(start_year, end_year)]
        return [
            self._metric_set_from_annual(hood_id, subset[subset["neighborhood_id"] == hood_id])
            for hood_id in self.neighborhoods["id"]
        ]

    def _trend(self, rows: pd.DataFrame) -> TrendComparison:
        complete = rows[~rows["YEAR"].isin(self.partial_years)].sort_values("YEAR")
        years = complete["YEAR"].astype(int).tolist()
        if len(years) < 6:
            return TrendComparison(
                status="insufficient_years",
                message="At least six complete years are required for non-overlapping three-year comparison periods.",
            )
        first_years, last_years = years[:3], years[-3:]
        first = complete[complete["YEAR"].isin(first_years)]
        last = complete[complete["YEAR"].isin(last_years)]
        first_collisions = float(first["collision_count"].mean())
        last_collisions = float(last["collision_count"].mean())
        first_severity = float(first["total_severity"].mean())
        last_severity = float(last["total_severity"].mean())

        def change(current: float, baseline: float) -> float | None:
            return round((current - baseline) / baseline * 100, 1) if baseline else None

        return TrendComparison(
            status="available",
            firstPeriod=TrendPeriod(years=first_years, averageCollisions=round(first_collisions, 1), averageSeverityBurden=round(first_severity, 1)),
            lastPeriod=TrendPeriod(years=last_years, averageCollisions=round(last_collisions, 1), averageSeverityBurden=round(last_severity, 1)),
            collisionChangePercent=change(last_collisions, first_collisions),
            severityChangePercent=change(last_severity, first_severity),
            message="Compares non-overlapping first and last three-year averages, excluding partial years.",
        )

    def _annual_metrics(self, rows: pd.DataFrame) -> list[AnnualMetric]:
        return [
            AnnualMetric(
                year=int(row.YEAR),
                collisionCount=int(row.collision_count),
                injuries=int(row.injuries),
                seriousInjuries=int(row.serious_injuries),
                fatalities=int(row.fatalities),
                totalSeverity=int(row.total_severity),
                meanSeverity=round(float(row.mean_severity), 3) if pd.notna(row.mean_severity) else None,
                isPartial=int(row.YEAR) in self.partial_years,
            )
            for row in rows.itertuples(index=False)
        ]

    def _monthly_metrics(self, rows: pd.DataFrame) -> list[MonthlyMetric]:
        return [
            MonthlyMetric(
                period=str(row.period),
                year=int(row.YEAR),
                month=int(row.MONTH),
                collisionCount=int(row.collision_count),
                injuries=int(row.injuries),
                seriousInjuries=int(row.serious_injuries),
                fatalities=int(row.fatalities),
                totalSeverity=int(row.total_severity),
                meanSeverity=round(float(row.mean_severity), 3) if pd.notna(row.mean_severity) else None,
                isPartial=int(row.YEAR) in self.partial_years,
            )
            for row in rows.itertuples(index=False)
        ]

    def _warnings(self, start_year: int, end_year: int) -> list[str]:
        if not any(year in self.partial_years for year in range(start_year, end_year + 1)):
            return []
        received = date.fromisoformat(self.manifest["dataAsOf"])
        return [
            f"{received.year} partial · records received through "
            f"{received.strftime('%B')} {received.day}, {received.year}"
        ]

    def neighborhood_context(self, neighborhood_id: str, start_year: int, end_year: int) -> NeighborhoodContext:
        self.validate_year_range(start_year, end_year)
        if neighborhood_id not in self.name_by_id:
            raise KeyError(neighborhood_id)
        rows = self.annual[
            (self.annual["neighborhood_id"] == neighborhood_id)
            & self.annual["YEAR"].between(start_year, end_year)
        ].sort_values("YEAR")
        monthly_rows = self.monthly[
            (self.monthly["neighborhood_id"] == neighborhood_id)
            & self.monthly["YEAR"].between(start_year, end_year)
        ].sort_values(["YEAR", "MONTH"])
        return NeighborhoodContext(
            neighborhood={"id": neighborhood_id, "name": self.name_by_id[neighborhood_id]},
            selectedYears=[start_year, end_year],
            metrics=self._metric_set_from_annual(neighborhood_id, rows),
            annual=self._annual_metrics(rows),
            monthly=self._monthly_metrics(monthly_rows),
            comparison=self._trend(rows),
            warnings=self._warnings(start_year, end_year),
            junctionBreakdown=self._junction_breakdown(self.collisions[
                (self.collisions["neighborhood_id"] == neighborhood_id)
                & self.collisions["YEAR"].between(start_year, end_year)
            ]),
        )

    def citywide_trend(self, start_year: int, end_year: int) -> CitywideTrendContext:
        self.validate_year_range(start_year, end_year)
        annual_rows = self.annual[
            (self.annual["neighborhood_id"] == "citywide")
            & self.annual["YEAR"].between(start_year, end_year)
        ].sort_values("YEAR")
        metrics = self._metric_set_from_annual("citywide", annual_rows)
        monthly_rows = self.monthly[
            (self.monthly["neighborhood_id"] == "citywide")
            & self.monthly["YEAR"].between(start_year, end_year)
        ].sort_values(["YEAR", "MONTH"])
        return CitywideTrendContext(
            scope={"id": "citywide", "name": "Seattle citywide"},
            selectedYears=[start_year, end_year],
            metrics=metrics,
            annual=self._annual_metrics(annual_rows),
            monthly=self._monthly_metrics(monthly_rows),
            comparison=self._trend(annual_rows),
            warnings=self._warnings(start_year, end_year),
            junctionBreakdown=self._junction_breakdown(self._filter_citywide(start_year, end_year, [])),
        )

    def weekly_series(self) -> WeeklySeries:
        rows = self.collisions[["neighborhood_id", "YEAR", "MONTH", "severity_score"]].copy()
        dates = pd.to_datetime(self.collisions["INCDATE"], utc=True).dt.tz_localize(None)
        rows["weekStart"] = dates.dt.to_period("W-SUN").dt.start_time.dt.date

        def contributions(grouped: pd.DataFrame) -> list[WeeklyContribution]:
            return [
                WeeklyContribution(weekStart=week, year=year, month=month, collisionCount=count, totalSeverity=burden)
                for week, year, month, count, burden in grouped.itertuples(index=False, name=None)
            ]

        week_keys = ["weekStart", "YEAR", "MONTH"]
        metrics = {"collisionCount": ("severity_score", "size"), "totalSeverity": ("severity_score", "sum")}
        citywide = rows.groupby(week_keys).agg(**metrics).reset_index()
        assigned = rows.groupby(["neighborhood_id", *week_keys], observed=True).agg(**metrics).reset_index()
        neighborhoods: dict[str, list[WeeklyContribution]] = {name: [] for name in self.name_by_id}
        for scope, group in assigned.groupby("neighborhood_id", observed=True):
            neighborhoods[str(scope)] = contributions(group.drop(columns="neighborhood_id"))
        snapshot_date = datetime.fromisoformat(self.manifest["builtAt"]).astimezone(ZoneInfo("America/Los_Angeles")).date()
        return WeeklySeries(snapshotDate=snapshot_date, citywide=contributions(citywide), neighborhoods=neighborhoods)

    def resolve(self, lat: float, lng: float) -> ResolveResponse:
        point = Point(lng, lat)
        contained = self.neighborhoods[self.neighborhoods.geometry.contains(point)]
        if not contained.empty:
            row = contained.sort_values("id").iloc[0]
            return ResolveResponse(id=row.id, name=row["name"], method="contains", distanceMeters=0)
        boundary = self.neighborhoods[self.neighborhoods.geometry.intersects(point)]
        if not boundary.empty:
            candidates = boundary.copy()
            candidates["area"] = candidates.to_crs("EPSG:26910").area.values
            row = candidates.sort_values(["area", "id"]).iloc[0]
            return ResolveResponse(id=row.id, name=row["name"], method="boundary", distanceMeters=0)
        projected = gpd.GeoSeries([point], crs="EPSG:4326").to_crs("EPSG:26910").iloc[0]
        distances = self.neighborhoods_projected.geometry.distance(projected)
        minimum = float(distances.min())
        if minimum <= 25:
            nearest = self.neighborhoods_projected.loc[distances[distances == distances.min()].index].sort_values("id").iloc[0]
            return ResolveResponse(id=nearest.id, name=nearest["name"], method="nearest", distanceMeters=round(minimum, 2))
        return ResolveResponse(id=None, name=None, method="unassigned", distanceMeters=round(minimum, 2))

    def _filter_citywide(self, start_year: int, end_year: int, severities: Iterable[str]) -> pd.DataFrame:
        self.validate_year_range(start_year, end_year)
        selected = list(dict.fromkeys(severities))
        invalid = sorted(set(selected) - set(SEVERITY_KEYS))
        if invalid:
            raise ValueError(f"unknown severity filter: {', '.join(invalid)}")
        mask = self.collisions["YEAR"].between(start_year, end_year)
        if selected:
            include_null = "unknown" in selected
            labels = [SEVERITY_KEYS[item] for item in selected if item != "unknown"]
            severity_mask = self.collisions["MAXSEVERITYDESC"].isin(labels)
            if include_null:
                severity_mask |= self.collisions["MAXSEVERITYDESC"].isna()
            mask &= severity_mask
        return self.collisions[mask]

    def _metric_set_from_collisions(self, frame: pd.DataFrame) -> NeighborhoodMetricSet:
        count = len(frame)
        severity = int(frame["severity_score"].sum())
        return NeighborhoodMetricSet(
            id="citywide",
            name="Seattle citywide",
            collisionCount=count,
            injuries=int(frame["INJURIES"].sum()),
            seriousInjuries=int(frame["SERIOUSINJURIES"].sum()),
            fatalities=int(frame["FATALITIES"].sum()),
            totalSeverity=severity,
            meanSeverity=round(severity / count, 3) if count else None,
            pedestrianCollisions=int(frame["pedestrian_collision"].sum()),
            intersectionShare=self._nullable_ratio(frame["intersection"].sum(), count),
            nightShare=(
                self._nullable_ratio(frame["night"].sum(), int(frame["HOUR"].notna().sum()))
                if self.has_known_time_night_share else None
            ),
            weekendShare=self._nullable_ratio(frame["weekend"].sum(), count),
        )

    def citywide_summary(self, start_year: int, end_year: int, severities: list[str]) -> CitywideSummary:
        frame = self._filter_citywide(start_year, end_year, severities)
        return CitywideSummary(
            selectedYears=[start_year, end_year],
            severities=severities,
            metrics=self._metric_set_from_collisions(frame),
            warnings=self._warnings(start_year, end_year),
        )

    def heatmap(self, start_year: int, end_year: int, severities: list[str]) -> HeatmapResponse:
        return self._cached_density("heatmap", start_year, end_year, severities, HeatmapResponse, self._heatmap, self._heatmap_lock)

    def kde(self, start_year: int, end_year: int, severities: list[str]) -> KdeResponse:
        return self._cached_density("kde", start_year, end_year, severities, KdeResponse, self._kde, self._kde_lock)

    def _cached_density(
        self,
        endpoint: str,
        start_year: int,
        end_year: int,
        severities: list[str],
        model_type: type[_DensityResponse],
        compute: Callable[[int, int, list[str]], _DensityResponse],
        compute_lock: threading.Lock,
    ) -> _DensityResponse:
        self.validate_year_range(start_year, end_year)
        selected = tuple(sorted(set(severities)))
        invalid = sorted(set(selected) - set(SEVERITY_KEYS))
        if invalid:
            raise ValueError(f"unknown severity filter: {', '.join(invalid)}")
        key = (endpoint, start_year, end_year, selected)
        with self._density_cache_lock:
            cached = self._density_cache.get(key)
            if cached is not None:
                self._density_cache.move_to_end(key)
        if cached is not None:
            return model_type.model_validate_json(cached)
        with compute_lock:
            with self._density_cache_lock:
                cached = self._density_cache.get(key)
                if cached is not None:
                    self._density_cache.move_to_end(key)
            if cached is not None:
                return model_type.model_validate_json(cached)
            response = compute(start_year, end_year, list(selected))
            payload = response.model_dump_json().encode()
            if len(payload) <= _DENSITY_CACHE_MAX_BYTES:
                with self._density_cache_lock:
                    self._density_cache[key] = payload
                    self._density_cache_bytes += len(payload)
                    while (
                        len(self._density_cache) > _DENSITY_CACHE_MAX_ENTRIES
                        or self._density_cache_bytes > _DENSITY_CACHE_MAX_BYTES
                    ):
                        _, evicted = self._density_cache.popitem(last=False)
                        self._density_cache_bytes -= len(evicted)
            return response

    def _heatmap(self, start_year: int, end_year: int, severities: list[str]) -> HeatmapResponse:
        frame = self._filter_citywide(start_year, end_year, severities)
        if frame.empty:
            return HeatmapResponse(points=[], maxWeight=0, collisionCount=0)
        counts, lat_edges, lng_edges = np.histogram2d(frame["Y"], frame["X"], bins=[55, 55])
        points: list[HeatmapPoint] = []
        for row, column in np.argwhere(counts > 0):
            points.append(HeatmapPoint(
                lat=round(float((lat_edges[row] + lat_edges[row + 1]) / 2), 6),
                lng=round(float((lng_edges[column] + lng_edges[column + 1]) / 2), 6),
                weight=int(counts[row, column]),
            ))
        return HeatmapResponse(points=points, maxWeight=int(counts.max()), collisionCount=len(frame))

    def _kde(self, start_year: int, end_year: int, severities: list[str]) -> KdeResponse:
        frame = self._filter_citywide(start_year, end_year, severities)
        bounds = [
            float(self.collisions["Y"].min()), float(self.collisions["X"].min()),
            float(self.collisions["Y"].max()), float(self.collisions["X"].max()),
        ]
        rows = columns = 42
        if len(frame) < 3:
            return KdeResponse(cells=[], rows=rows, columns=columns, bounds=bounds, collisionCount=len(frame))
        stride = max(1, len(frame) // 12_000)
        sample = frame.iloc[::stride, :].head(12_000)
        lat_values = np.linspace(bounds[0], bounds[2], rows)
        lng_values = np.linspace(bounds[1], bounds[3], columns)
        lng_grid, lat_grid = np.meshgrid(lng_values, lat_values)
        try:
            estimator = gaussian_kde(np.vstack([sample["X"], sample["Y"]]))
            density = estimator(np.vstack([lng_grid.ravel(), lat_grid.ravel()]))
        except np.linalg.LinAlgError:
            return KdeResponse(cells=[], rows=rows, columns=columns, bounds=bounds, collisionCount=len(frame))
        maximum = float(density.max()) or 1.0
        cells = [
            KdeCell(lat=round(float(lat), 6), lng=round(float(lng), 6), density=round(float(value / maximum), 6))
            for lat, lng, value in zip(lat_grid.ravel(), lng_grid.ravel(), density, strict=True)
        ]
        return KdeResponse(cells=cells, rows=rows, columns=columns, bounds=bounds, collisionCount=len(frame))

    def spatial_shift(self, start_year: int, end_year: int, severities: list[str]) -> SpatialShiftResponse:
        frame = self._filter_citywide(start_year, end_year, severities)
        complete = frame[~frame["YEAR"].isin(self.partial_years)]
        before = complete[complete["YEAR"] < 2020]
        after = complete[complete["YEAR"] >= 2020]
        forward = Transformer.from_crs("EPSG:4326", "EPSG:26910", always_xy=True)
        inverse = Transformer.from_crs("EPSG:26910", "EPSG:4326", always_xy=True)

        def period(label: str, rows: pd.DataFrame) -> tuple[ShiftPeriod, tuple[float, float] | None]:
            years = sorted(int(v) for v in rows["YEAR"].unique())
            if rows.empty:
                return ShiftPeriod(label=label, years=years, collisionCount=0, centroidLat=None, centroidLng=None), None
            xs, ys = forward.transform(rows["X"].to_numpy(), rows["Y"].to_numpy())
            centroid = (float(np.mean(xs)), float(np.mean(ys)))
            lng, lat = inverse.transform(*centroid)
            return ShiftPeriod(label=label, years=years, collisionCount=len(rows), centroidLat=round(lat, 6), centroidLng=round(lng, 6)), centroid

        before_period, before_xy = period("Pre-2020 complete years", before)
        after_period, after_xy = period("2020+ complete years", after)
        shift = None if before_xy is None or after_xy is None else round(float(np.hypot(after_xy[0] - before_xy[0], after_xy[1] - before_xy[1])), 1)
        return SpatialShiftResponse(
            before=before_period,
            after=after_period,
            shiftMeters=shift,
            excludedYears=[year for year in self.partial_years if start_year <= year <= end_year],
            status="available" if shift is not None else "insufficient_periods",
        )

    def downtown_comparison(self, start_year: int, end_year: int, severities: list[str]) -> DowntownComparisonResponse:
        frame = self._filter_citywide(start_year, end_year, severities).copy()
        frame["downtown"] = (
            frame["Y"].between(DOWNTOWN_BBOX["yMin"], DOWNTOWN_BBOX["yMax"])
            & frame["X"].between(DOWNTOWN_BBOX["xMin"], DOWNTOWN_BBOX["xMax"])
        )
        result: list[DowntownAnnual] = []
        for year in range(start_year, end_year + 1):
            year_rows = frame[frame["YEAR"] == year]
            downtown = year_rows[year_rows["downtown"]]
            outer = year_rows[~year_rows["downtown"]]
            result.append(DowntownAnnual(
                year=year,
                downtownCollisions=len(downtown),
                outerCollisions=len(outer),
                downtownMeanSeverity=round(float(downtown["severity_score"].mean()), 3) if len(downtown) else None,
                outerMeanSeverity=round(float(outer["severity_score"].mean()), 3) if len(outer) else None,
                isPartial=year in self.partial_years,
            ))
        return DowntownComparisonResponse(bbox=DOWNTOWN_BBOX, annual=result)

    def junction_breakdown(self, start_year: int, end_year: int, severities: list[str]) -> JunctionBreakdownResponse:
        return self._junction_breakdown(self._filter_citywide(start_year, end_year, severities))

    @staticmethod
    def _junction_breakdown(frame: pd.DataFrame) -> JunctionBreakdownResponse:
        grouped = frame["severity_score"].groupby(junction_keys(frame["JUNCTIONTYPE"])).agg(["size", "sum"]).reindex(
            [key for key, _ in JUNCTION_ORDER], fill_value=0,
        )
        return JunctionBreakdownResponse(
            collisionCount=len(frame),
            categories=[
                JunctionCategory(
                    key=key, label=label, collisionCount=int(count), totalSeverity=int(total),
                    meanSeverity=round(total / count, 3) if count >= JUNCTION_MIN_MEAN_N else None,
                )
                for (key, label), (count, total) in zip(JUNCTION_ORDER, grouped.itertuples(index=False))
            ],
        )

    def severe_analysis(self, start_year: int, end_year: int) -> SevereResponse:
        self.validate_year_range(start_year, end_year)
        years = list(range(start_year, end_year + 1))
        if not SEVERE_COLUMNS <= set(self.collisions.columns):
            return SevereUnavailable(status="unavailable", selectedYears=years)
        return severe_analysis(
            self._filter_citywide(start_year, end_year, []),
            self._filter_citywide(start_year, end_year, ["serious-injury", "fatal"]),
            self._filter_citywide(start_year, end_year, ["property-damage"]),
            years, self.partial_years, street_reference(),
        )


class DataStoreManager:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or Settings.from_env()
        if self.settings.data_backend == "mongodb":
            assert self.settings.mongodb_uri is not None
            self.repository = MongoDatasetRepository(
                self.settings.mongodb_uri,
                self.settings.mongodb_database,
            )
        else:
            self.repository = ArtifactDatasetRepository(DEFAULT_ARTIFACT_DIR)
        self._store: DataStore | None = None
        self._lock = threading.RLock()
        self._refresh_lock = threading.Lock()
        self.last_error: str | None = None

    @property
    def backend(self) -> str:
        return self.settings.data_backend

    @property
    def ready(self) -> bool:
        return self._store is not None

    @property
    def current(self) -> DataStore | None:
        with self._lock:
            return self._store

    def get(self) -> DataStore:
        store = self.current
        if store is None:
            self.refresh()
            store = self.current
        assert store is not None
        return store

    def refresh(self, force: bool = False) -> bool:
        with self._refresh_lock:
            return self._refresh(force)

    def _refresh(self, force: bool) -> bool:
        try:
            active_version = self.repository.active_version()
            with self._lock:
                current_version = (
                    str(self._store.manifest["datasetVersion"])
                    if self._store is not None
                    else None
                )
            if not force and active_version == current_version:
                self.last_error = None
                return False

            candidate = DataStore(bundle=self.repository.load_active(), validate_sources=False)
            with self._lock:
                self._store = candidate
                self.last_error = None
            return True
        except Exception as error:
            self.last_error = str(error)
            raise

    def close(self) -> None:
        self.repository.close()


@lru_cache(maxsize=1)
def get_store_manager() -> DataStoreManager:
    return DataStoreManager()


def get_store() -> DataStore:
    return get_store_manager().get()
