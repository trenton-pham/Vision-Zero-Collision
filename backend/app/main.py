from __future__ import annotations

import asyncio
import logging
from contextlib import suppress
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from .data import ArtifactError, DataStore, get_store, get_store_manager
from .severe import high_injury_network
from .schemas import (
    CitywideSummary,
    CitywideTrendContext,
    DatasetMeta,
    DowntownComparisonResponse,
    HeatmapResponse,
    HealthResponse,
    KdeResponse,
    NeighborhoodContext,
    NeighborhoodMetricSet,
    ResolveResponse,
    SevereResponse,
    SpatialShiftResponse,
    WeeklySeries,
)


ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST = ROOT / "frontend/dist"
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    manager = get_store_manager()
    try:
        await asyncio.to_thread(manager.get)
    except Exception as error:
        logger.error("Initial dataset load failed; readiness remains false: %s", error)
    polling_task: asyncio.Task[None] | None = None

    async def poll_for_updates() -> None:
        while True:
            await asyncio.sleep(manager.settings.dataset_refresh_seconds)
            try:
                await asyncio.to_thread(manager.refresh)
            except Exception:
                continue

    if manager.backend == "mongodb":
        polling_task = asyncio.create_task(poll_for_updates())
    try:
        yield
    finally:
        if polling_task is not None:
            polling_task.cancel()
            with suppress(asyncio.CancelledError):
                await polling_task
        manager.close()


app = FastAPI(
    title="Seattle Collision Dashboard API",
    version="2.0.0",
    description="Read-only observed collision and neighborhood context.",
    lifespan=lifespan,
)


Store = Annotated[DataStore, Depends(get_store)]
SeverityQuery = Annotated[list[str] | None, Query(description="Repeatable citywide-only severity keys.")]


def safe_year_call(callable_, *args):
    try:
        return callable_(*args)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get("/healthz", response_model=HealthResponse, tags=["system"])
def health() -> HealthResponse:
    manager = get_store_manager()
    store = manager.current
    return HealthResponse(
        status="ok" if store is not None else "degraded",
        backend=manager.backend,
        artifactVersion=str(store.manifest["artifactVersion"]) if store else None,
        datasetVersion=str(store.manifest["datasetVersion"]) if store else None,
        dataAsOf=str(store.manifest["dataAsOf"]) if store else None,
        detail=manager.last_error,
    )


@app.get("/readyz", response_model=HealthResponse, tags=["system"])
def readiness() -> HealthResponse:
    manager = get_store_manager()
    if not manager.ready:
        raise HTTPException(
            status_code=503,
            detail=manager.last_error or "No validated dataset snapshot is loaded",
        )
    store = manager.get()
    return HealthResponse(
        status="ok",
        backend=manager.backend,
        artifactVersion=str(store.manifest["artifactVersion"]),
        datasetVersion=str(store.manifest["datasetVersion"]),
        dataAsOf=str(store.manifest["dataAsOf"]),
    )


@app.get("/api/meta", response_model=DatasetMeta, tags=["metadata"])
def meta() -> DatasetMeta:
    manager = get_store_manager()
    return manager.get().meta()


@app.get("/api/neighborhoods/geojson", tags=["neighborhoods"])
def neighborhoods_geojson(store: Store) -> dict:
    return store.geojson


@app.get("/api/neighborhoods/summary", response_model=list[NeighborhoodMetricSet], tags=["neighborhoods"])
def neighborhoods_summary(start_year: int, end_year: int, store: Store) -> list[NeighborhoodMetricSet]:
    return safe_year_call(store.neighborhood_summary, start_year, end_year)


@app.get("/api/neighborhoods/resolve", response_model=ResolveResponse, tags=["neighborhoods"])
def resolve_neighborhood(
    lat: Annotated[float, Query(ge=-90, le=90)],
    lng: Annotated[float, Query(ge=-180, le=180)],
    store: Store,
) -> ResolveResponse:
    return store.resolve(lat, lng)


@app.get("/api/neighborhoods/citywide-trend", response_model=CitywideTrendContext, tags=["neighborhoods"])
def citywide_neighborhood_trend(start_year: int, end_year: int, store: Store) -> CitywideTrendContext:
    return safe_year_call(store.citywide_trend, start_year, end_year)


@app.get("/api/neighborhoods/weekly-series", response_model=WeeklySeries, tags=["neighborhoods"])
def neighborhood_weekly_series(store: Store) -> WeeklySeries:
    return store.weekly_series()


@app.get("/api/neighborhoods/{neighborhood_id}/context", response_model=NeighborhoodContext, tags=["neighborhoods"])
def neighborhood_context(neighborhood_id: str, start_year: int, end_year: int, store: Store) -> NeighborhoodContext:
    try:
        return safe_year_call(store.neighborhood_context, neighborhood_id, start_year, end_year)
    except KeyError as error:
        raise HTTPException(status_code=404, detail=f"Unknown neighborhood: {neighborhood_id}") from error


@app.get("/api/citywide/summary", response_model=CitywideSummary, tags=["citywide"])
def citywide_summary(start_year: int, end_year: int, store: Store, severity: SeverityQuery = None) -> CitywideSummary:
    return safe_year_call(store.citywide_summary, start_year, end_year, severity or [])


@app.get("/api/citywide/heatmap", response_model=HeatmapResponse, tags=["citywide"])
def citywide_heatmap(start_year: int, end_year: int, store: Store, severity: SeverityQuery = None) -> HeatmapResponse:
    return safe_year_call(store.heatmap, start_year, end_year, severity or [])


@app.get("/api/citywide/kde", response_model=KdeResponse, tags=["citywide"])
def citywide_kde(start_year: int, end_year: int, store: Store, severity: SeverityQuery = None) -> KdeResponse:
    return safe_year_call(store.kde, start_year, end_year, severity or [])


@app.get("/api/citywide/spatial-shift", response_model=SpatialShiftResponse, tags=["citywide"])
def citywide_spatial_shift(start_year: int, end_year: int, store: Store, severity: SeverityQuery = None) -> SpatialShiftResponse:
    return safe_year_call(store.spatial_shift, start_year, end_year, severity or [])


@app.get("/api/citywide/downtown-comparison", response_model=DowntownComparisonResponse, tags=["citywide"])
def citywide_downtown(start_year: int, end_year: int, store: Store, severity: SeverityQuery = None) -> DowntownComparisonResponse:
    return safe_year_call(store.downtown_comparison, start_year, end_year, severity or [])


@app.get("/api/citywide/severe", response_model=SevereResponse, tags=["citywide"])
def citywide_severe(start_year: int, end_year: int, store: Store) -> SevereResponse:
    return safe_year_call(store.severe_analysis, start_year, end_year)


@app.get("/api/citywide/high-injury-network", tags=["citywide"])
def citywide_high_injury_network() -> dict:
    return high_injury_network()


@app.head("/", include_in_schema=False)
def root_head() -> Response:
    return Response(status_code=204)


STATIC_DATA = ROOT / "build/export/data"
if STATIC_DATA.exists():
    app.mount("/data", StaticFiles(directory=STATIC_DATA), name="static-data")


if FRONTEND_DIST.exists():
    assets = FRONTEND_DIST / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str, request: Request):
        candidate = FRONTEND_DIST / full_path
        if candidate.is_file() and FRONTEND_DIST in candidate.resolve().parents:
            return FileResponse(candidate)
        if full_path.startswith(("api/", "data/")):
            raise HTTPException(status_code=404, detail="API route not found")
        return FileResponse(FRONTEND_DIST / "index.html")


def create_app() -> FastAPI:
    return app


__all__ = ["app", "create_app", "ArtifactError"]
