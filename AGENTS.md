# AGENTS.md — Seattle Collision Dashboard

Public dashboard, data pipeline, and research notebooks for Seattle Department of
Transportation (SDOT) collisions. Read [README.md](README.md) for metric and product
rules, [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md) before UI work, and the
[static hosting guide](docs/deployment/static-hosting.md) for setup, publication, and
recovery.

## Where changes belong

| Area | Entry points |
| --- | --- |
| Offline cleaning and research | `scripts/clean.py`, `data/processed/`, `notebooks/` |
| Metrics and reference API | In `backend/app/`: `dataset.py`, `data.py`, `severe.py`, `schemas.py`, `main.py` |
| Static export and release | `backend/app/static_export.py`, `backend/scripts/export_static.py`, `backend/scripts/static_release.py` |
| React UI | `frontend/src/routes/`, `frontend/src/components/`, `frontend/src/styles/tokens.css` |
| Response contracts | `frontend/src/lib/contracts.ts`, `frontend/src/lib/api.ts` |
| Production refresh | `backend/scripts/sync_collisions.py`, `backend/app/mongo_writer.py`, `.github/workflows/monthly-collision-sync.yml` |
| Street reference data (manual refresh) | `backend/scripts/fetch_street_reference.py` |

- Production runs ArcGIS → MongoDB Atlas → verified static export → Cloudflare
  Workers Static Assets. The browser resolves `/data/current.json` and reads one
  immutable release. FastAPI is the analytical reference and local server only.
- Develop against the checked-in Parquet and the local artifact backend.
- Keep raw inputs, generated releases, and credentials out of Git, and cloud
  credentials out of browser code and logs.
- Refresh-only work leaves the dashboard, hosting path, and notebooks unchanged.

## Data and UI contracts

- **Grain:** `COLDETKEY` is the collision key. Count collisions at collision grain;
  vehicle rows have their own. The dashboard uses only records with usable geometry,
  while the all-collision EDA also includes records without it.
- **Severity:** burden is `INJURIES + 3 × SERIOUSINJURIES + 5 × FATALITIES`. Keep
  total burden distinct from mean severity per collision. Counts and burden are
  observations; risk rates need exposure data.
- **Neighborhood Explorer** (`/neighborhoods`) always includes all severities. With
  nothing selected it shows the citywide series, including rows without a
  neighborhood. The junction breakdown follows the selection and years, and hides
  mean severity below 30 collisions.
- **Citywide Analysis** (`/citywide`) has its own severity filter, which must not
  affect neighborhood data.
- **Serious & fatal** (`/severe`) counts `MAXSEVERITYDESC` of Serious Injury or Fatal
  Collision and assigns each collision one mode: walking, then biking, then motor
  vehicle. It needs `PEDCYLCOUNT`, `LIGHTCOND`, and `SEGKEY`; keep its unavailable
  state for datasets without them. Per-mile figures show concentration, not risk.
- **Time:** year slices are inclusive. Zero-fill months through the last observed one.
  Label from the snapshot's `dataAsOf` and `partialYears`, and exclude partial years
  from trend comparisons and spatial shift. Date-only records have an unknown hour and
  stay out of the night-share denominator. Weekly points are partial when clipped and
  provisional when they end under 36 weeks before the snapshot date.
- **Charts:** keep the accessible table in sync with the chart's values and filters.
- **Responses:** change the Python schema, static export, TypeScript contract, and
  React consumer together.
- **Model notebook:** it estimates historical grid-cell severity. Fit preprocessing
  and the severity prior inside each training fold, keep held-out data for
  evaluation, and preserve notebook input paths.

## Workflow

1. **Investigate** with `/pstack:poteto-mode` and its Investigation playbook. Every
   new task starts here, and no code changes in this step. Trace the affected data
   from source to consumer, then report the contracts involved and the smallest
   working change.
2. **Implement and verify** with `/pstack:poteto-mode`. Keep the diff scoped to the
   request, run the matching checks below, and rerun them after each fix.
3. **Review** with `/pstack:interrogate` against the target branch, usually `main`.
   Look for crossed versions, stale assets, empty data, and partial publication.
   Rerun the affected checks if review changes behavior.

## Verification by change

Match CI with Python 3.11 (`uv`) and Node 22.19+ within Node 22. Run from the repo
root after the hosting guide's setup.

| Change | Evidence to collect |
| --- | --- |
| Metrics, cleaning, or API | `uv run --frozen pytest backend/tests`, or the affected files. Compare date coverage, collision counts, and severity totals on one snapshot. MongoDB integration tests skip unless `MONGODB_TEST_URI` points to a separate test instance. |
| Export or release | Run `uv run --frozen python -m backend.scripts.build_artifacts`, then `uv run --frozen python -m backend.scripts.export_static --output build/export --backend artifacts --verify`. Assemble the release to test publication behavior. |
| React | `npm --prefix frontend test` and `npm --prefix frontend run build`. Run affected Playwright checks with `npm --prefix frontend run test:e2e` against a freshly assembled `build/site`. For trend changes, exercise year slicing, partial-year labels, and the accessible table. |
| Publication scripts | `node --test frontend/scripts/publication-archives.test.mjs frontend/scripts/preview-navigation.test.mjs` |
| Production publication | Use the Actions workflow. Check the pinned dataset, preview smoke checks, retained archive, and public pointer and metadata after promotion. Record the dataset version, release ID, and workflow run. |

State which checks ran and which need production access.

## Publication

- A push to `main` publishes the active Atlas dataset to the live site. The weekly
  schedule refreshes Atlas first. Pull requests only run checks.
- Atlas and Cloudflare are separate outcomes: Atlas can advance while the website
  export fails. Report both.
- Preserve full-snapshot reconciliation and the stable fingerprint behind `no_change`.
- Pin exports to a published Atlas version, then verify, archive, and promote the same
  Cloudflare candidate.
- Start a new workflow run instead of rerunning an old attempt. Follow the hosting
  guide for `publish-only`, `refresh-and-publish`, `website-rollback`, and `dry_run`.
- The workflow filename says `monthly`, but it runs weekly. Archive discovery depends
  on that name, so do not rename it.
