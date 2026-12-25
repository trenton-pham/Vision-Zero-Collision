from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


class ApiModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")


class MetricDefinition(ApiModel):
    key: str
    label: str
    definition: str
    unit: str


class DatasetMeta(ApiModel):
    dataAsOf: str
    availableYears: list[int]
    partialYears: list[int]
    metricDefinitions: list[MetricDefinition]
    neighborhoodCount: int
    collisionCount: int
    artifactVersion: str
    datasetVersion: str
    lastPublishedAt: str | None


class HealthResponse(ApiModel):
    status: Literal["ok", "degraded"]
    backend: Literal["artifacts", "mongodb"]
    artifactVersion: str | None = None
    datasetVersion: str | None = None
    dataAsOf: str | None = None
    detail: str | None = None


class NeighborhoodMetricSet(ApiModel):
    id: str
    name: str
    collisionCount: int
    injuries: int
    seriousInjuries: int
    fatalities: int
    totalSeverity: int
    meanSeverity: float | None
    pedestrianCollisions: int
    intersectionShare: float | None
    nightShare: float | None
    weekendShare: float | None


class AnnualMetric(ApiModel):
    year: int
    collisionCount: int
    injuries: int
    seriousInjuries: int
    fatalities: int
    totalSeverity: int
    meanSeverity: float | None
    isPartial: bool


class MonthlyMetric(ApiModel):
    period: str
    year: int
    month: int
    collisionCount: int
    injuries: int
    seriousInjuries: int
    fatalities: int
    totalSeverity: int
    meanSeverity: float | None
    isPartial: bool


class WeeklyContribution(ApiModel):
    weekStart: date
    year: int
    month: int = Field(ge=1, le=12)
    collisionCount: int = Field(gt=0)
    totalSeverity: int = Field(ge=0)


class WeeklySeries(ApiModel):
    snapshotDate: date
    citywide: list[WeeklyContribution]
    neighborhoods: dict[str, list[WeeklyContribution]]


class TrendPeriod(ApiModel):
    years: list[int]
    averageCollisions: float
    averageSeverityBurden: float


class TrendComparison(ApiModel):
    status: Literal["available", "insufficient_years"]
    firstPeriod: TrendPeriod | None = None
    lastPeriod: TrendPeriod | None = None
    collisionChangePercent: float | None = None
    severityChangePercent: float | None = None
    message: str


class JunctionCategory(ApiModel):
    key: str
    label: str
    collisionCount: int
    totalSeverity: int
    meanSeverity: float | None


class JunctionBreakdownResponse(ApiModel):
    collisionCount: int
    categories: list[JunctionCategory]


class NeighborhoodContext(ApiModel):
    neighborhood: dict[str, str]
    selectedYears: list[int]
    metrics: NeighborhoodMetricSet
    annual: list[AnnualMetric]
    monthly: list[MonthlyMetric]
    comparison: TrendComparison
    warnings: list[str]
    junctionBreakdown: JunctionBreakdownResponse


class CitywideTrendContext(ApiModel):
    scope: dict[str, str]
    selectedYears: list[int]
    metrics: NeighborhoodMetricSet
    annual: list[AnnualMetric]
    monthly: list[MonthlyMetric]
    comparison: TrendComparison
    warnings: list[str]
    junctionBreakdown: JunctionBreakdownResponse


class ResolveResponse(ApiModel):
    id: str | None
    name: str | None
    method: Literal["contains", "boundary", "nearest", "unassigned"]
    distanceMeters: float | None = None


class CitywideSummary(ApiModel):
    selectedYears: list[int]
    severities: list[str]
    metrics: NeighborhoodMetricSet
    warnings: list[str]


class HeatmapPoint(ApiModel):
    lat: float
    lng: float
    weight: int


class HeatmapResponse(ApiModel):
    points: list[HeatmapPoint]
    maxWeight: int
    collisionCount: int


class KdeCell(ApiModel):
    lat: float
    lng: float
    density: float


class KdeResponse(ApiModel):
    cells: list[KdeCell]
    rows: int
    columns: int
    bounds: list[float]
    collisionCount: int


class ShiftPeriod(ApiModel):
    label: str
    years: list[int]
    collisionCount: int
    centroidLat: float | None
    centroidLng: float | None


class SpatialShiftResponse(ApiModel):
    before: ShiftPeriod
    after: ShiftPeriod
    shiftMeters: float | None
    excludedYears: list[int]
    status: Literal["available", "insufficient_periods"]


class DowntownAnnual(ApiModel):
    year: int
    downtownCollisions: int
    outerCollisions: int
    downtownMeanSeverity: float | None
    outerMeanSeverity: float | None
    isPartial: bool


class DowntownComparisonResponse(ApiModel):
    bbox: dict[str, float]
    annual: list[DowntownAnnual]


class ModeCounts(ApiModel):
    walking: int
    biking: int
    motor: int


class SevereAnnual(ApiModel):
    year: int
    isPartial: bool
    severe: ModeCounts
    propertyDamageOnly: int


class SevereTimeCell(ApiModel):
    day: int = Field(ge=0, le=6)
    startHour: int = Field(ge=0, le=21)
    severe: ModeCounts


class SevereMonth(ApiModel):
    month: int = Field(ge=1, le=12)
    dark: ModeCounts
    twilight: ModeCounts
    daylight: ModeCounts
    unknown: ModeCounts


class SevereStreetGroup(ApiModel):
    key: str
    label: str
    miles: float
    severe: ModeCounts


class SeverePerMile(ApiModel):
    all: float | None
    walking: float | None
    biking: float | None
    motor: float | None


class SevereCorridor(ApiModel):
    name: str
    miles: float
    severe: ModeCounts
    perMile: SeverePerMile


class SeverePoint(ApiModel):
    lat: float
    lng: float
    mode: Literal["walking", "biking", "motor"]


class SevereUnavailable(ApiModel):
    status: Literal["unavailable"]
    selectedYears: list[int]


class SevereAnalysis(ApiModel):
    status: Literal["available"]
    selectedYears: list[int]
    collisions: ModeCounts
    severe: ModeCounts
    fatal: ModeCounts
    annual: list[SevereAnnual]
    times: list[SevereTimeCell]
    unknownHour: ModeCounts
    months: list[SevereMonth]
    monthYears: list[int]
    streetTypes: list[SevereStreetGroup]
    speedLimits: list[SevereStreetGroup]
    unmatchedStreet: ModeCounts
    corridors: list[SevereCorridor]
    points: list[SeverePoint]


SevereResponse = Annotated[SevereAnalysis | SevereUnavailable, Field(discriminator="status")]
