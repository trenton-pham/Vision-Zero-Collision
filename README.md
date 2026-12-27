# Vision Zero Collision Analysis (Seattle, WA)

Seattle's Department of Transportation (SDOT) launched [Vision Zero](https://www.seattle.gov/transportation/projects-and-programs/safety-first/vision-zero) in 2015 to end traffic deaths and serious injuries by 2030. This project examines recorded collisions during that period.

## Project overview

The checked-in spatial dataset contains 106,050 Seattle collisions from 2015 through August 31, 2026. The 2026 data covers a partial year. Across complete years, average annual collision counts fell after 2019, while the share of serious and fatal collisions rose.

Notebooks cover exploratory analysis, spatial patterns, and historical severity modeling. A public, read-only React dashboard with precomputed Python results shows observed collision metrics for all 94 Seattle neighborhoods and citywide maps. These analyses do not establish the causal effect of Vision Zero.

The research questions are:

- How did collision locations and severity change before 2020 and from 2020 onward?
- Are high-density collision areas more likely to experience severe outcomes (injuries, serious injuries, fatalities)?
- Which areas have high collision counts or severity and need further investigation?
- How can collision analysis expand to study safe access to transit, walking, and biking?

## Tech stack

| Component | Technology |
| --- | --- |
| Data Sources | Seattle Open Data Portal, SDOT ArcGIS services |
| Cleaning & Feature Engineering | Python, Pandas, GeoPandas, NumPy, PyArrow |
| EDA & Visualization | Matplotlib, Seaborn |
| Spatial Analysis | GeoPandas, Shapely, SciPy (KDE), Folium in notebooks |
| Modeling | Scikit-learn, XGBoost, LightGBM, CatBoost, PyTorch |
| Dashboard | React, TypeScript, Vite, MapLibre GL, Recharts |
| API & Data Storage | FastAPI, local Parquet artifacts, MongoDB Atlas |
| Deployment & Refresh | Cloudflare Workers Static Assets, GitHub Actions |
| Publication Monitoring | AWS Lambda, DynamoDB, EventBridge Scheduler, CloudWatch, SNS, Terraform |

## Datasets

- `data/raw/SDOT_Collisions_All_Years.geojson` contains raw collision records. Cleaning writes `data/cleaned/Collision_All_Filtered.parquet` and `.geojson`. The cleaner also accepts the older filename `SDOT_Collision_All_Years.geojson`.
- `data/raw/SDOT_Vehicle.csv` contains raw vehicle records. Cleaning writes `data/cleaned/Vehicle_Filtered.parquet` and `.csv`.
- `data/processed/Collision_Processed.parquet` is the checked-in spatial dataset for the modeling notebook and local dashboard artifact builder. It includes severity and grid features.
- `data/processed/Neighborhood_Map_Atlas_Neighborhoods.geojson` contains the 94 checked-in `S_HOOD` neighborhood polygons.
- `data/processed/Seattle_Streets.parquet`, `High_Injury_Network_2026.geojson` and `Collision_Segments.parquet` are pinned SDOT street segments, the 2026 High Injury Network, and a `COLDETKEY` to `SEGKEY` lookup. `street_reference_manifest.json` beside them records each source URL, layer edit date, retrieval date and row count. Refresh them by hand with `uv run python -m backend.scripts.fetch_street_reference`, then rebuild the artifacts. The weekly refresh does not download them.
- `data/processed/cleaning_manifest.json` records source dates, hashes, row counts, quality checks, and partial-year coverage.
- `data/dashboard/` contains generated neighborhood assignments, annual and monthly aggregates, boundaries, and a dashboard manifest.

Git excludes raw and cleaned datasets, processed collision GeoJSON, and generated dashboard artifacts. The checked-in Parquet, boundaries, and manifest let you run the local dashboard and modeling notebook without downloading raw data.

The cleaning manifest records 109,040 cleaned collisions. Spatial analysis excludes 2,990 of them because they lack geometry. Collision data ends August 31, 2026, and vehicle data ends January 23, 2026. The weekly dashboard refresh excludes vehicle data. Check `meta` in `/data/current.json` for live dashboard coverage, which may differ from this snapshot.

## Clean the data

| File | Description |
| --- | --- |
| `scripts/clean.py` | Coordinates collision and vehicle cleaning, writes Parquet/CSV/GeoJSON outputs, and records source lineage and quality checks |
| `scripts/cleaning_base.py` | Shared date parsing, analysis-window filtering, freshness checks, and source checksum validation |
| `scripts/collision_clean.py` | Adds temporal features (`YEAR`, `MONTH`, `DAY`, `HOUR`, `Day_of_Week`, `Season`), standardizes missing categories, flags geometry quality, and engineers spatial/severity features |
| `scripts/vehicle_clean.py` | Standardizes vehicle categories, validates vehicle keys, and separates records without matching collision keys |

Download [SDOT Collisions All Years](https://data-seattlecitygis.opendata.arcgis.com/datasets/SeattleCityGIS::sdot-collisions-all-years/about) as GeoJSON and [SDOT Collisions Vehicles](https://data-seattlecitygis.opendata.arcgis.com/datasets/SeattleCityGIS::sdot-collisions-vehicles) as CSV. Save them under the raw filenames listed above. Complete **Local development**, then run from the repository root in the container terminal:

```bash
.venv/bin/python -m scripts.clean --start-year 2015 --end-year 2026
```

Cleaning replaces the processed snapshot. You do not need to run it to use the checked-in data. The cleaner keeps raw categories alongside standardized fields and retains collisions with missing geometry in the all-collision output. Only valid Seattle points enter the spatial dataset. Records without a known incident time keep an unknown `HOUR`.

Use `--skip-geojson` if you only need Parquet and CSV. The spatial notebook still requires the cleaned GeoJSON. After cleaning, review the local builder's fixed baseline before rebuilding dashboard artifacts.

## Notebooks

| Notebook | Description |
| --- | --- |
| `notebooks/all_collisions_eda.ipynb` | Temporal and categorical EDA: monthly trends, day/hour/season, junction type, severity, collision type, weather, road/light conditions, and pedestrian/cyclist involvement |
| `notebooks/vehicle_eda.ipynb` | Vehicle category distribution and yearly vehicle involvement trends |
| `notebooks/geo.ipynb` | Spatial analysis: Folium heatmap, composite severity, all/severe collision KDE maps, polygon-based downtown density comparisons, and GeoJSON export |
| `notebooks/model.ipynb` | Historical grid-cell severity regression, target stabilization, and comparison of five tuned tree regressors and a PyTorch neural network |

### `all_collisions_eda.ipynb`

- Plots monthly collisions from 2015 through August 2026 and distributions by day, hour, and season.
- Summarizes junction type, severity, the top 10 collision descriptions, weather, road and light conditions, and intersection-related trends.
- Calculates yearly mean pedestrian and cyclist involvement per collision using `PEDCOUNT + PEDCYLCOUNT`.

### `vehicle_eda.ipynb`

- Plots standardized vehicle categories and yearly vehicle involvement from 2015 onward.
- Each row represents a vehicle involved in a collision. Vehicle counts and collision counts have different denominators.

### `geo.ipynb`

- Maps collisions from 2015 onward with a Folium heatmap weighted by vehicle count, `VEHCOUNT`.
- Calculates `SEVERITY = INJURIES + 3 × SERIOUSINJURIES + 5 × FATALITIES` per collision. A Mann-Whitney U test compares severity before 2020 with severity from 2020 onward. Gaussian KDE maps show all collisions and those involving serious injuries or fatalities.
- Joins collisions to neighborhood polygons and defines downtown as `L_HOOD = 'Downtown'`. Projected areas give collision density per km². Yearly plots compare density and mean severity downtown and elsewhere in Seattle.
- The notebook adds grid bins and combined pedestrian/cyclist involvement and exports `data/processed/Collision_Processed.geojson`. The cleaning workflow produces the canonical Parquet used by modeling and local dashboard artifacts.

### `model.ipynb`

- Groups complete-year collisions through 2025 into occupied cells in a 150×150 latitude and longitude grid. Cell summaries include counts, severity, vehicle involvement, pedestrian and cyclist involvement, and temporal and intersection shares.
- Compares raw mean severity with a stabilized score. The latter shrinks sparse cells toward each training fold's severity prior with a smoothing weight of 10. Repeated 5-fold cross-validation selects the target.
- Tunes Decision Tree, Random Forest, XGBoost, LightGBM, CatBoost, and a PyTorch neural network with GridSearchCV or RandomizedSearchCV. Training cross-validation R² determines their rank. The neural network tests three compact hidden-layer layouts with two weight-decay settings on the same five folds.
- Uses cell coordinates, peak hour, night, weekend and seasonal ratios, average vehicle and pedestrian/cyclist involvement, and intersection share derived from `JUNCTIONTYPE`. Predictors exclude severity components, severity aggregates, collision count, and former risk labels. Each cross-validation fold fits its own median imputation. The neural network also standardizes predictors, selects its epoch count on an inner 15% validation split, then restarts and refits on the entire fold training partition.
- Uses an 80/20 cell split and reports held-out R², MAE, RMSE, predictions, residuals, and feature importance. The model estimates historical cell-level severity, not future collision probability.

### Run the notebooks

Complete **Local development** first. In the container terminal at the repository root, install the notebook libraries separately:

```bash
.venv/bin/pip install jupyterlab matplotlib seaborn folium scikit-learn xgboost lightgbm catboost torch
cd notebooks
../.venv/bin/jupyter lab --ip=0.0.0.0 --no-browser
```

Forward the port printed by Jupyter, normally 8888, and open the URL with its token. Start Jupyter from `notebooks/` to match the relative data paths. If you use the VS Code notebook editor instead, select the container project's `.venv/bin/python` kernel. The container config sets each notebook's directory as its working directory. Confirm the kernel with `import sys; print(sys.executable, sys.version)` before running cells. It must report Python 3.11 from the container environment.

`model.ipynb` reads the checked-in Parquet. The EDA and spatial notebooks require cleaned outputs from `scripts/clean.py`. Notebook extras are optional and are not installed by the container creation hook.

## EDA findings

These comparisons use the checked-in `Collision_Processed.parquet` and complete years, 2015 to 2019 versus 2020 to 2025. They describe the spatial subset. The all-collision EDA also includes records without geometry.

- Average annual recorded collisions fell from about 12,364 to 7,007.
- Serious and fatal collision records, identified by `MAXSEVERITYDESC`, rose from about 1.52% to 3.42% of recorded collisions.
- Mean composite severity per collision rose from about 0.362 to 0.481. Part of that rise comes from fewer minor crashes being recorded. Property-damage-only records fell from 9,904 in 2015 to 3,800 in 2025, while serious and fatal collisions rose from 162 to 246. The records do not show why the minor-crash count fell.
- From 2021 to 2025, collisions involving people walking were 5.5% of all records, 36% of serious and fatal collisions, and 53% of fatal ones (76 of 143).
- In the same years, principal arterials were 10% of street miles and 50% of serious and fatal collisions. Rainier Ave S (74) and Aurora Ave N (70) had the most.
- Intersection-related collisions accounted for about 39% and 43% of records, respectively. This uses the notebook's at-intersection and intersection-related mid-block categories.
- The dashboard's projected collision centroid shifted about 309 metres, mainly south. This describes the average location and does not identify individual hotspots.

## Model findings

Corrected model results are pending. The previous scores, selected configurations, and model rankings were removed because their stabilization prior included validation-fold labels.

The notebook now learns the prior separately within each cross-validation fit. Validation targets use that fitted prior; final held-out targets use the full-training refit's prior. Raw and stabilized targets and all six regressors remain available. Small correctness checks verify the evaluation wiring; they do not replace the full target-selection and model searches.

The dashboard displays observed collision metrics and does not serve model predictions.

## Limits

- The COVID-19 period disrupted travel and collision patterns. Compare results with and without 2020 and 2021 before attributing changes to policy or long-term trends.
- The 2026 data is partial. Recent records may change or arrive late. Some notebook comparisons include 2026, so apply complete-year filters before comparing annual totals or period averages. The model excludes 2026. The dashboard excludes partial years from trend and spatial-shift comparisons.
- Spatial findings exclude collisions without usable geometry. Missing-location records remain available in the cleaned data and are summarized in the cleaning manifest.
- The 1, 3, and 5 severity weights are this project's own index. Agencies use different weights, so do not compare the score with theirs.
- The impairment and inattention fields contain no "Yes" values from 2020 onward. The dashboard does not chart causes from them.
- Police reports undercount injuries to people walking and biking.
- Collision counts, composite severity, and KDE describe observed burden. Exposure measures such as traffic volume, population, transit ridership, or pedestrian activity are needed to estimate collision risk per trip or per person.
- The stabilized severity prior uses only the training rows supplied to each cross-validation fit. Validation outcomes are used for scoring, and held-out test outcomes are excluded from the final training prior.
- Neural-network comparisons describe one historical split and seed. They do not establish superiority across seeds or future forecasting.
- The model uses a random split of historical grid cells. Temporal validation and spatial holdouts are needed to assess future prediction and generalization to other areas. The latitude and longitude bins also have unequal physical dimensions.
- `geo.ipynb` uses neighborhood polygons and projected areas for downtown density. The dashboard uses a rectangular downtown boundary for count and severity comparisons. Notebook heatmaps weight vehicles, while dashboard heatmaps count collisions. The dashboard calculates KDE in latitude and longitude and displays relative density.
- The static publication path serves precomputed results from Cloudflare without a sleeping application server. Atlas ingestion remains in GitHub Actions.

## Next steps

- Add temporal and spatial validation, measure sparse-cell uncertainty, and test predictors from earlier observation periods for future-severity analysis.
- Use a projected grid, align downtown boundaries across notebooks and the dashboard, and calculate exposure-adjusted collision rates.
- Overlay transit stops and corridors, bike lanes, school zones, and pedestrian-heavy areas to study safe access to transit.
- Compare collision burden by neighborhood, transit access, and vulnerable road user involvement.

## Learning outcomes

The project covers government-data cleaning, GeoPandas and Folium maps, SciPy KDE, and regression with target stabilization and held-out evaluation. It also turns notebook analysis into a React and FastAPI dashboard with reproducible artifacts and versioned MongoDB publication. The research questions concern street safety and transit access.

## Dashboard

The dashboard has an Overview and three working views:

| View | Description |
| --- | --- |
| Neighborhood Explorer | Map and searchable neighborhood selection, all-severity collision/injury context, a junction-type breakdown, and annual, monthly, or weekly trends |
| Citywide Analysis | Independent year/severity filters, collision heatmap, KDE density, pre/post-2020 centroid shift, and downtown vs. outer-area comparisons |
| Serious & fatal | Who is killed or seriously hurt, at what times, in what light, and on which streets, with a travel-mode filter and the yearly trend |

[Open the dashboard](https://vision-zero-collision.trentonpham.workers.dev). The [static hosting guide](./docs/deployment/static-hosting.md) covers local setup, weekly publication, verification, and recovery.

### Product rules

- Neighborhood metrics always include every severity level. Citywide severity filters cannot enter neighborhood API requests.
- Composite severity is `INJURIES + 3 × SERIOUSINJURIES + 5 × FATALITIES`.
- A severe collision has `MAXSEVERITYDESC` of Serious Injury Collision or Fatal Collision. Each collision has one mode: walking if `PEDCOUNT` is above 0, otherwise biking if `PEDCYLCOUNT` is above 0, otherwise motor vehicle only.
- Serious & fatal per-mile figures total the selected years. They need at least 5 severe collisions and 1 street mile. A divided street counts once. They describe concentration, not risk.
- The Serious & fatal page needs `PEDCYLCOUNT`, `LIGHTCOND`, and `SEGKEY`. When the active dataset lacks them, the page says the details are not in the release yet.
- Night share uses only collisions with a recorded incident time. Date-only timestamps have an unknown hour.
- With no neighborhood selected, Neighborhood Explorer shows all-severity Seattle statistics and trends. Selecting a neighborhood shows local statistics. Clearing it restores the citywide baseline.
- Neighborhood Explorer inspector grids omit Night and Weekend distribution shares without removing those measures from the API or Citywide Analysis.
- Annual trend is the default. `grain=monthly` shows zero-filled monthly observations from January 2015 through the latest received month.
- Collision trends can narrow the selected years to an inclusive month range. Use the chart slider, month selectors, or Last 12 months. The chart range is shareable in `trendFrom` and `trendThrough` URL parameters. The map, inspector, and annual comparison use Observed years.
- `grain=weekly` shows Monday–Sunday collision counts and severity burden through the latest accepted incident. Weeks clipped by the selected years or snapshot coverage are marked partial. Weeks ending fewer than 36 weeks before the snapshot date are provisional because reports can arrive late or be revised.
- The junction breakdown groups `JUNCTIONTYPE` by the registry `JUNCTION_CATEGORIES` in `backend/app/data.py`. Ramp Junction and unseen labels fold into Other, and Unknown stays in the denominator. It follows the Explorer selection (citywide, one neighborhood, or a combined set) and the selected years, across all severity levels. Shares divide by every collision in that selection. Counts are collision-grain observations, not risk. Mean severity is total burden divided by collisions and is hidden below 30 collisions in the selection. `intersectionShare` keeps its separate definition.
- Partial years are labeled with the latest received incident date and excluded from trend and spatial-shift comparisons.
- Trend comparisons use non-overlapping first and last three-year averages only when at least six complete years are present.
- The dashboard is public and read-only. Publication and rollback use a separate ingestion identity with database write access.

See [PRODUCT.md](./PRODUCT.md) and [DESIGN.md](./DESIGN.md) for the product and visual contracts.

The [static hosting guide](./docs/deployment/static-hosting.md) describes the current architecture. The [architecture guide](./docs/architecture/architecture-guide.md) is a historical reference for the application before the static migration.

A daily AWS check compares the live site with the recorded production runs and sends an email when something is wrong. The dashboard does not depend on it. See the [watchdog design](./docs/designs/aws-watchdog.md) and the [infrastructure README](./infrastructure/aws/README.md).

## Repository layout

```text
scripts/                     Offline collision and vehicle cleaning workflow
notebooks/                   EDA, geospatial analysis, and severity regression
backend/app/                 FastAPI routes, schemas, and analytical services
backend/scripts/             Artifact builder, ArcGIS sync, static export, release, and rollback commands
backend/tests/               Assignment, metric, and API tests
frontend/src/                React/TypeScript application
frontend/tests/              Unit, browser, responsive, and accessibility tests
data/raw/                    Downloaded source files (gitignored)
data/cleaned/                Cleaned analytical inputs and exclusions (gitignored)
data/processed/              Preserved source Parquet, GeoJSON, and lineage
data/dashboard/              Reproducible generated artifacts (gitignored)
docs/                        Hosting guide, architecture records, and designs
infrastructure/aws/          Terraform for the publication watchdog
.github/workflows/           Validation, weekly refresh, and publication workflow
```

## Local development

The dashboard now reads generated static files. Follow the [static hosting guide](./docs/deployment/static-hosting.md#local-development-and-verification) for the locked Python environment, export, and static browser verification. The development container generates these files during setup. FastAPI remains available as the analytical reference and serves the local export under `/data`.

### Dev containers and Codespaces (recommended)

Install Docker and the VS Code Dev Containers extension, then open the repository with **Dev Containers: Reopen in Container**. You can also open the repository in GitHub Codespaces. Wait for container creation to finish before opening a terminal.

The container supplies Python 3.11 and Node 22.19 or later within Node 22. It installs dependencies, generates dashboard artifacts, builds React, and starts FastAPI on port 8000. Open forwarded port 8000 to use the dashboard. The container uses local artifact mode. You do not need host Python, a host `.venv`, MongoDB credentials, raw data downloads, or notebook extras for the dashboard.

Python and frontend dependencies live in container volumes mounted at `.venv` and `frontend/node_modules`. The container's `.venv` uses Python 3.11. An old host Python 3.10 `.venv` is unsupported and can be removed from the host after closing any processes that use it. Removing the host environment does not remove the container volume.

Run the cleaning, notebook, artifact, and verification commands in this README in the container terminal from the repository root unless a command changes directories. FastAPI already runs in the container. Do not start a second Uvicorn process on port 8000.

Confirm readiness or inspect startup failures with:

```bash
curl --fail http://127.0.0.1:8000/readyz
tail -n 100 /tmp/dashboard-api.log
```

Readiness confirms a validated dataset is loaded. API documentation is available at [/docs](http://127.0.0.1:8000/docs). Check `/readyz` directly on port 8000 because Vite does not proxy that route.

For live frontend development, open a container terminal and run:

```bash
cd frontend
npm run dev -- --host 0.0.0.0
```

Open forwarded port 5173. Vite proxies only `/data` to port 8000. Use port 8000 directly for `/api`, `/healthz`, `/readyz`, and `/docs`. After changing processed inputs, rebuild the artifacts and restart the container as described below.

### Optional native setup

If you work outside the container, install Python 3.11 and Node 22.19 or later within Node 22. The application package supports Python 3.11 through 3.14. Python 3.11 matches the container and CI. Remove any existing Python 3.10 `.venv` before creating its replacement. Run from the repository root:

```bash
python3.11 --version
node --version
uv sync --python 3.11 --frozen --extra test
export DASHBOARD_DATA_BACKEND=artifacts
.venv/bin/python -m backend.scripts.build_artifacts
.venv/bin/python -m backend.scripts.export_static --output build/export --verify
npm --prefix frontend ci --legacy-peer-deps
npm --prefix frontend run build
.venv/bin/uvicorn backend.app.main:app --reload
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). FastAPI serves both the API and the compiled application when `frontend/dist` exists. The same artifact, notebook, and verification commands apply to this Python 3.11 environment.

### Configuration

`.env.example` lists the environment settings. Export the variables before starting the application. Copying the file to `.env` does not load them.

| Variable | Default / Purpose |
| --- | --- |
| `DASHBOARD_DATA_BACKEND` | `artifacts` for local files; `mongodb` for a published database snapshot |
| `MONGODB_URI` | Required for MongoDB mode; use read-only credentials for the running dashboard and write credentials for ingestion/rollback |
| `MONGODB_DATABASE` | `seattle_collision` |
| `DATASET_REFRESH_SECONDS` | `60`; interval for checking published MongoDB versions, minimum 10 seconds |
| `ARC_GIS_LAYER_URL` | Overrides the public SDOT [Collisions All Years (ACTIVE)](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Collisions_All_Years_(ACTIVE)/FeatureServer/0) layer used by weekly sync. Unset it to use the default. |

## Generated artifacts

Run from the repository root in the container terminal:

```bash
.venv/bin/python -m backend.scripts.build_artifacts
```

The builder hashes the processed collision Parquet and neighborhood GeoJSON. It assigns collisions by polygon containment, with a nearest-neighborhood fallback within 25 metres. It writes assigned records, zero-filled annual and monthly aggregates, boundaries, and a manifest. Monthly aggregates cover 94 neighborhoods plus a citywide scope and end at the latest observed month. After rebuilding them, regenerate `build/export` with `python -m backend.scripts.export_static --output build/export --verify` so the browser receives the new snapshot.

Rebuild artifacts after changing either processed input, then restart the container. For optional native development, stop and rerun Uvicorn. The API validates the generated snapshot but does not compare its source hashes with the processed files. A healthy `/readyz` response does not prove the artifacts are current. Missing or invalid artifacts prevent initial loading and leave `/readyz` at HTTP 503. Direct `DataStore` construction and the artifact tests also check source hashes.

The checked-in spatial snapshot's regression baseline is:

- 104,579 direct polygon assignments
- 1,193 nearest-neighborhood assignments within 25 metres
- 278 explicit unassigned records
- 106,050 total collision records
- 94 unique neighborhoods

The local builder enforces this row-count and assignment baseline. If you replace the processed source, review the baseline and related tests. Production sync validates changing live datasets separately.

## Weekly MongoDB pipeline

Production stores versioned collision and aggregate documents in MongoDB. A sync writes and validates a new version before switching `dataset_state.activeVersion`. Failures before that switch leave the active version unchanged. After a failed job, check the active version before retrying or rolling back. The publication workflow exports the pinned Atlas version and deploys its analytical files with React. Browsers check the current release manifest every five minutes. The local reference API can still refresh an in-memory snapshot.

The ingestion job queries the ArcGIS object-ID list and downloads records in batches of 1,000. It checks for source edits during the download, validates collision fields and geometry, assigns neighborhoods, and reconciles annual and monthly totals. The ingestion manifest records source and spatial row counts, accepted exclusions, the published-content fingerprint, and the difference from the 106,050-record baseline. Each weekly run downloads the full collision source, so it captures historical edits and deletions. Vehicle data is outside this refresh.

The publication gate checks both source feature count and usable spatial collision count for decreases greater than 1%.

Configure the [publication secrets](./docs/deployment/static-hosting.md#cloudflare-and-github-setup) in the GitHub `production` environment. The ingestion credentials are:

- `MONGODB_INGEST_URI`: database user with `readWrite` on `seattle_collision`
- `ATLAS_PUBLIC_KEY` and `ATLAS_PRIVATE_KEY`: Atlas API credentials allowed to create temporary project IP access-list entries
- `ATLAS_PROJECT_ID`: Atlas project identifier

The [collision sync workflow](./.github/workflows/monthly-collision-sync.yml) runs Wednesdays at 3:17 AM America/Los_Angeles. You can also start it manually and choose dry-run mode. It admits the runner IP to Atlas for two hours. Failures appear as failed Actions checks.

[GitHub scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) run from the default branch and may be delayed. GitHub disables schedules in public repositories after 60 days without activity. Schedule notifications follow the settings of the user who last changed the cron schedule.

To run the sync manually, use the ingestion user's write credentials and allow your machine's outbound IP in Atlas. Dry-run validates the candidate without writing to Atlas, including when validation fails:

```bash
export DASHBOARD_DATA_BACKEND=mongodb
export MONGODB_URI='mongodb+srv://...'
export MONGODB_DATABASE=seattle_collision
.venv/bin/python -m backend.scripts.sync_collisions --dry-run
.venv/bin/python -m backend.scripts.sync_collisions
```

To restore the retained previous dataset, use the same write credentials. Record `datasetVersion` and `meta.dataAsOf` from the public `/data/current.json` before running:

```bash
.venv/bin/python -m backend.scripts.rollback_dataset
```

Then start a new `publish-only` workflow run on main. After publication, check `/data/current.json` and confirm `datasetVersion` matches the rollback command's output. Rollback swaps the active and previous versions. Running it again reverses the rollback. The first publication has no previous version. Each publication keeps the active and previous datasets and attempts to prune older ones, so this command cannot step through the full publication history.

After investigating a source decrease greater than 1%, a manual operator can pass `--allow-row-decrease` to the sync command.

## Verification

After container setup has built the artifacts, run from the repository root in the container terminal:

```bash
.venv/bin/python -m pytest backend/tests -q
cd frontend
npm test
npm run build
npx playwright install --with-deps chromium
mkdir -p ../.impeccable/review
npm run test:e2e
```

After building and assembling `build/site` as described in the static hosting guide, Playwright starts a local Wrangler static server on port 4173. It exercises 1440 px desktop and 390 px mobile layouts, keyboard-only neighborhood selection, URL restoration, route-specific filters, partial-year behavior, release recovery, and automated accessibility checks. The review directory stores browser-test screenshots.

MongoDB integration tests run when `MONGODB_TEST_URI` is set. Use a separate test database instance; GitHub Actions supplies MongoDB 8.2 as a service container.

## Credits and sources

- [Seattle Open Data Portal](https://data.seattle.gov)
- [SDOT Collisions All Years](https://data-seattlecitygis.opendata.arcgis.com/datasets/SeattleCityGIS::sdot-collisions-all-years/about)
- [SDOT Collisions Vehicles](https://data-seattlecitygis.opendata.arcgis.com/datasets/SeattleCityGIS::sdot-collisions-vehicles)
- Street segments, the High Injury Network and segment keys: City of Seattle, Seattle Department of Transportation, public ArcGIS layers. SDOT publishes an accuracy disclaimer with them and no explicit reuse license, so this repository redistributes small snapshots with credit and claims no license.
- [Seattle Vision Zero](https://www.seattle.gov/transportation/projects-and-programs/safety-first/vision-zero)
- [COGS 108 (UC San Diego) Repository](https://github.com/cogs108)
- Claude Code / Codex assistance

## Author

**Trenton Pham** <br>
Data Science @ UC San Diego
