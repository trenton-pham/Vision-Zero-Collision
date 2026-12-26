# Static dashboard publication

The live dashboard is [vision-zero-collision.trentonpham.workers.dev](https://vision-zero-collision.trentonpham.workers.dev). Production publication and desktop/mobile browser checks passed on November 5, 2026. The legacy Render service is suspended; its configuration and last deployment (`7c03b224fbf18ae021e57c04aee641898fd88c10`) are retained temporarily as a recovery reference.

React and versioned JSON responses are served directly by Cloudflare Workers Static Assets. There is no Worker request handler, production Python process, or browser database connection. Python/FastAPI remains the reference implementation and local development server. Atlas retains immutable datasets and the authoritative weekly synchronization process.

## Local development and verification

Use Python 3.11, uv, and Node 22.12 or later. From the repository root:

```sh
uv sync --python 3.11 --frozen --extra test
uv run --frozen python -m backend.scripts.build_artifacts
uv run --frozen python -m backend.scripts.export_static --output build/export --backend artifacts --verify
npm --prefix frontend ci --legacy-peer-deps
npm --prefix frontend run build
uv run --frozen python -m backend.scripts.static_release assemble \
  --export-dir build/export --frontend-dir frontend/dist \
  --output build/site --archive-output build/current-release.tar.gz
uv run --frozen pytest backend/tests
npm --prefix frontend test
node --test frontend/scripts/publication-archives.test.mjs frontend/scripts/preview-navigation.test.mjs
npm --prefix frontend run test:e2e
```

Browser tests use one worker so strict animation timing is not measured under competing Chromium instances. Playwright always starts its own server rather than reusing an unknown listener.

Assembly requires a fresh output directory. Remove only the generated `build/site` before assembling it again. The exporter can reuse its output directory; publication copies only the current immutable release, excluding older or incomplete local candidates.

Run `npm --prefix frontend run dev` alongside `uv run --frozen uvicorn backend.app.main:app --reload`. Vite proxies `/data` to FastAPI, which serves `build/export/data`. Restart FastAPI after the first export if it was started before that directory existed. The reference API is available at `/docs` during local development.

`--verify` compares every generated year/severity selection with the independently wired FastAPI HTTP routes against the same pinned snapshot. Metadata and resolver geometry are also checked; Python-generated resolver fixtures test the equivalent browser operation. No requests go to a hosted API during verification.

To regenerate browser resolver fixtures:

```sh
uv run --frozen python -m backend.scripts.resolver_fixtures --output frontend/tests/resolver-fixtures.json
```

The checked-in fixtures cover shared boundaries, overlapping interiors, nearest ties, the 25-metre cutoff, holes, and MultiPolygons. `--real` adds all 94 real-neighborhood representative points to an output file selected by `--output`.

## Cloudflare and GitHub setup

1. Disable automatic deployment on the existing Render service before merging this migration. `render.yaml` records `autoDeploy: false`, but a repository change alone does not confirm the live setting changed. Preserve the existing deployed image; its Dockerfile is a legacy API reference, not the new publication path.
2. Install the locked frontend dependencies and authenticate with `frontend/node_modules/.bin/wrangler login`.
3. Bootstrap the new Worker once with `frontend/node_modules/.bin/wrangler deploy --config wrangler.bootstrap.jsonc`. Cloudflare requires an initial deployment before `versions upload`. This uses a minimal static page with the production workers.dev address disabled; preview URLs remain enabled. The bootstrap contains no dashboard data or handler.
4. In the GitHub `production` environment, set the variable `STATIC_WEBSITE_URL` to the production origin above.
5. Configure the following environment secrets. The export identity must have read-only access to `seattle_collision`.

| Secret | Purpose |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Account containing `vision-zero-collision` |
| `CLOUDFLARE_API_TOKEN` | Account-scoped permission to upload Worker versions and manage their deployment/triggers |
| `MONGODB_EXPORT_URI` | Read-only Atlas connection used by the exporter |
| `MONGODB_INGEST_URI` | Existing separate ingestion/rollback connection with database write access |
| `ATLAS_PUBLIC_KEY`, `ATLAS_PRIVATE_KEY`, `ATLAS_PROJECT_ID` | Existing temporary runner IP access management |

Set the production environment variable `STATIC_WEBSITE_URL` to `https://vision-zero-collision.trentonpham.workers.dev`, without a dashboard path such as `/neighborhoods`. Update it whenever the workers.dev hostname changes; preflight and production smoke checks use this origin.

Keep secrets in the GitHub environment or an explicitly selected, Git-ignored local file. The exporter accepts `--env-file .env.static-export`; it does not automatically load arbitrary `.env` files. Credentials never become Worker bindings or frontend variables.

Run the initial production publication through GitHub Actions so its recovery archive is recorded with its promoted Cloudflare version. Pull-request checks never receive production secrets or deploy. The workflow runs on main pushes, scheduled weekly updates, and manual dispatches.

## Publication behavior

The workflow **Collision data and static website** supports:

| Action | Behavior |
| --- | --- |
| Main push or manual `publish-only` | Export and publish the existing active Atlas version |
| Weekly schedule or manual `refresh-and-publish` | Perform the full authoritative ArcGIS synchronization, then export its published result |
| `dry_run` | Validate without changing the public website; refresh dry runs also leave Atlas unchanged |
| `website-rollback` | Restore a retained Cloudflare version without changing Atlas |

The schedule runs Wednesdays at 3:17 AM America/Los_Angeles. Full synchronization preserves historical corrections and deletions, date checks, reconciliation, and both greater-than-one-percent decrease guards. The workflow filename still contains `monthly` because archive discovery uses that filename.

For the cadence change, run `refresh-and-publish` with `dry_run` on `main`. After the first scheduled run, record the Atlas dataset version, live Cloudflare release ID, and workflow run. Compare the same closed weeks across the two retained release archives to track changes in counts and severity burden. For record-level backfill analysis, compare authorized snapshots by `COLDETKEY` and track additions, removals, and severity changes separately. The 36-week display window is an initial reporting-lag policy based on SDOT's Added date, which measures a source timestamp. It does not establish the first date a record was visible in the feed.

The exporter reads one explicit dataset version. A `no_change` ingestion result exports the already published version, not the candidate manifest. Production runs are serialized and check main's revision again immediately before promotion. For recovery, start a new manual workflow run instead of rerunning an older attempt. Reruns are rejected before archive restoration or cleanup can delete a still-live version's recovery material.

Each candidate includes its frontend, all analytical responses, a content-derived release ID, numerical dependency provenance, and per-file checksums. Local working-tree exports identify their source with a content fingerprint in addition to the base commit. Generated assets stay outside Git.

Before promotion, assembly checks every checksum, the 20,000-file and 25-MiB-per-file limits, unexpected source/raw-data files, and credential patterns. It retains the preceding release's data and hashed frontend assets. Each recovery archive contains only its own current release to prevent recursive growth. Two promoted archives are retained with a combined 200-MiB cap. Failed candidates do not displace promoted archives.

The initial complete hosted verification and publication took 45.4 minutes. These calculations run in publication; visitors receive the existing static release while later publications are prepared.

The workflow uploads a version without production traffic, checks its preview's files, cache policies, deep links and missing-data responses, saves its recovery archive, then promotes that exact version and enables its workers.dev address. Post-promotion smoke tests check the public origin. Archive restoration also checks the live pointer against the retained archive; a missing or inconsistent recovery archive stops publication for operator recovery.

Refreshes fingerprint the published collision fields, neighborhood geometry and labels, annual and monthly aggregates, dataset schema, and stable analytical metadata. Publication timestamps and download bookkeeping do not affect the fingerprint. The first refresh after this change publishes once under the new fingerprint; subsequent identical refreshes return `no_change`. Publish-only runs continue to export the existing active version.

Refresh dry runs leave Atlas unchanged even when download or validation fails. A local failure manifest can still be written. Ingestion and export failures report a sanitized diagnostic tail in Actions logs and the run summary; raw temporary logs are not uploaded. Successful runs also surface publication-lock release warnings. Treat a lock-release warning as a reason to inspect Atlas state before retrying.

Atlas and website publication are separate boundaries. Atlas can advance while website export fails. The website keeps its last coherent release; a new `publish-only` run can complete publication without downloading ArcGIS again. The workflow summary reports these outcomes separately.

## Recovery and cutover

Check the workflow summary and the first failing step before starting a new run.

- **ArcGIS source access.** Codes 498 and 499 mean the layer rejected anonymous access, even if HTTP returned 200. Remove stale `ARC_GIS_LAYER_URL` overrides and check that the layer in `.env.example` serves metadata and queries without a token. If it still rejects access, stop and verify the public source with SDOT. Once restored, run `refresh-and-publish` with `dry_run` enabled on `main`.
- **Atlas.** If admission, database authentication or a write fails, check the runner's Atlas network access, database credentials and publication lock. Verify the active dataset version before retrying a refresh. A failed refresh can leave the prior version active.
- **Website.** If Atlas has the intended dataset but export, preview or archiving failed, start a fresh `publish-only` run for that version. Initial preview navigation allows three attempts per viewport for connection resets. Investigate dashboard assertion failures directly. If promotion started, compare public `/data/current.json` and its release metadata with the retained archive before retrying or rolling back.

For a website regression:

1. In this workflow's GitHub Actions artifacts, locate the earlier `collision-static-RUN_ID-VERSION_UUID` archive. Copy the version UUID from its name. Use a version with a retained production archive, not the initial bootstrap or an unpromoted preview.
2. Open **Actions  to  Collision data and static website  to  Run workflow**, select **main**, choose **website-rollback**, and enter that UUID in **worker_version**. Leave **dry_run** off to perform the restore.
3. Start a new run. The workflow validates the retained archive and that version's preview, then restores the same Cloudflare version.
4. Check the successful promotion and the public `/data/current.json` against the restored archive's dataset version. Atlas remains unchanged.

The first successful publication creates one recovery archive. The policy retains up to two as later publications succeed.

Atlas publication, pruning, and rollback share a database lock in `dataset_state` with `_id: "publication-lock"`. A competing writer fails immediately; retry after the current writer finishes. Dry runs do not acquire the lock. Before introducing this protocol, stop or finish every ingestion or rollback process running older code: those processes do not honor the lock.

The lock has no expiry. If a writer crashes or reports that it could not release the lock, inspect the document's `owner`, `operation`, and `acquiredAt`. Confirm the owning workflow or local process has stopped before removing it. Using the ingestion identity in a MongoDB shell connected to the dashboard database:

```javascript
db.dataset_state.findOne({ _id: "publication-lock" })
// After confirming the owning process has stopped, copy its exact owner token:
db.dataset_state.deleteOne({ _id: "publication-lock", owner: "OWNER_FROM_INSPECTION" })
```

Require `deletedCount: 1`. If it is zero, inspect again; do not delete a replacement lock by ID alone. Check `dataset_state`'s active pointer and the corresponding ingestion record before retrying. A lock-release warning does not mean publication was undone: Atlas may already have advanced. This lock protects writers; it does not pin an export's dataset against later pruning.

Mongo-backed reads now use ascending `COLDETKEY` order, matching ingestion. KDE formulas and sampling are unchanged, but a new export can differ from one previously generated with arbitrary Mongo record order. Artifact-file ordering is unchanged.

Let any active production publication finish before a manual Atlas rollback. For a bad source dataset, the existing rollback command restores Atlas's retained **previousVersion**. It requires the separate ingestion identity with database write access.

Create a private, Git-ignored `.env.atlas-ingest` containing `DASHBOARD_DATA_BACKEND=mongodb`, `MONGODB_DATABASE=seattle_collision`, and the ingestion identity's `MONGODB_URI`. Use restrictive file permissions. Then, from the repository root:

```sh
env -u MONGODB_URI -u MONGODB_DATABASE -u DASHBOARD_DATA_BACKEND \
  uv run --frozen --env-file .env.atlas-ingest \
  python -m backend.scripts.rollback_dataset
```

The command prints the resulting dataset version. Start a new **publish-only** workflow run on **main** to export and publish that now-active version. Confirm the public manifest's `datasetVersion` and `dataAsOf`. A website-only rollback does not undo an Atlas publication, and a later normal publication uses Atlas's active dataset.

If promotion succeeded but a later workflow step failed, use the pre-promotion recovery archive and the actual Cloudflare deployment record. Do not assume the failed workflow means production never changed. If the production pointer and latest retained archive disagree, reconcile the deployed version and archive before resuming automated publication.

During cutover, compare `/data/current.json` with the published Atlas metadata, exercise both views and map clicks on desktop and mobile, and verify that browser requests contain no `/api`, Render, or Atlas data calls. Verify an idle first visit after at least 15 minutes as well. Update project links and suspend Render only after those checks pass. Keep its configuration and last deployed image as a temporary recovery reference.

Open tabs poll the current manifest every five minutes. Queries and immutable URLs include the release ID; responses from an older release cannot populate a newer query. Missing expired releases trigger a bounded refresh while preserving URL filters. Expired lazy chunks can reload once per frontend build and URL.

The free hosting assumptions are documented by [Cloudflare's static asset pricing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) and [asset limits](https://developers.cloudflare.com/workers/platform/limits/). Initial bootstrap and subsequent version promotion follow [Cloudflare's deployment management requirements](https://developers.cloudflare.com/workers/versions-and-deployments/deployment-management/).

## Respond to watchdog alerts

A daily AWS check compares the live site with the recorded production runs and sends an email when something is wrong. The website and its publication workflow do not depend on it. The [watchdog design](../designs/aws-watchdog.md) explains the rules and costs. The [infrastructure README](../../infrastructure/aws/README.md) covers how to set up, pause, and remove it.

All resources are in `us-west-2`, except the IAM and budget resources, which are global.

| Resource | Purpose |
| --- | --- |
| DynamoDB table `collision-watchdog` | One `RUN` row per recorded production run and one `CHECK` row per day |
| Lambda function `collision-watchdog` | Checks the site |
| Log group `/aws/lambda/collision-watchdog` | Keeps the function's logs for 30 days |
| Schedule `collision-watchdog-daily` | Starts the check at 9:00 AM America/Los_Angeles |
| Alarms `collision-watchdog-check-failed` and `collision-watchdog-check-not-running` | Report a failed check, or two days without a check |
| SNS topic `collision-watchdog-alerts` | Sends the alarm emails |
| Budget `collision-watchdog-zero-spend` | Sends an email when monthly spending, before credits, passes $0.01 |
| IAM roles `collision-watchdog-recorder`, `-check`, and `-scheduler` | Give the `record` job, the function, and the schedule their access |

### Find the cause

Sign in, then read the latest checks:

```sh
aws login --profile claude-login
export AWS_PROFILE=claude-watchdog AWS_REGION=us-west-2
aws dynamodb query --table-name collision-watchdog --no-scan-index-forward --max-items 3 \
  --key-condition-expression 'pk = :kind' --expression-attribute-values '{":kind": {"S": "CHECK"}}' \
  --query 'Items[].{day: sk.S, outcome: outcome.S, detail: detail.S, live: releaseId.S, expected: expectedReleaseId.S, refreshAgeDays: refreshAgeDays.N}'
```

To read the latest production runs, replace `CHECK` with `RUN` and use this `--query` value:

```text
Items[].{run: sk.S, atlas: atlasStatus.S, website: websiteStatus.S, release: releaseId.S, recordedAt: recordedAt.S}
```

### When `check-failed` sends an email

Use the `outcome` of the newest row:

- **`site_invalid`.** The site did not respond, or a file did not match its checksum. `detail` names the problem. Open the site and `/data/current.json`. If the site is still broken, follow the website regression steps in [Recovery and cutover](#recovery-and-cutover).
- **`mismatch`.** The live release has differed from the last recorded release for two days. Open the latest production runs in GitHub Actions. Either the `record` job failed, or a release changed outside the workflow. If the live release is the one you want, start a `publish-only` run to record it.
- **`refresh_stale`.** No refresh has reached the site for 8 days. Read the latest `RUN` rows:
  - If a refresh from the last 8 days has `website` set to `not_attempted` or `failed`, fix the failed step, then start a `publish-only` run.
  - If there is no recent refresh, start a `refresh-and-publish` run.
  - If the scheduled runs have stopped, GitHub may have disabled the workflow. Run `gh workflow enable monthly-collision-sync.yml`.
- **No row for today.** The function stopped before it saved a result. Run `aws logs tail /aws/lambda/collision-watchdog --since 1d`.

After the fix, run the check again:

```sh
aws lambda invoke --function-name collision-watchdog /dev/stdout
```

The result replaces today's row. The alarm can take a few hours to return to `OK`, and it does not send an email when it does. An unresolved problem sends one email a day.

### When `check-not-running` sends an email

The check has not run for two days. Read the schedule's state:

```sh
aws scheduler get-schedule --name collision-watchdog-daily --query State
```

If the state is `DISABLED`, someone paused the check. If it is `ENABLED`, run the check by hand with the command above to see whether the function works. One false alert is likely soon after the alarm is first created, because there are no earlier checks.

### When the budget sends an email

Open **Billing and Cost Management** as an administrator and find the service with the charge. The design's [cost section](../designs/aws-watchdog.md#cost) lists the likely causes. The budget covers the whole AWS account, so another project can trigger it.

### When a production run reports a recording failure

The site is not affected. Check that the `AWS_RECORDER_ROLE_ARN` repository variable matches `terraform output -raw recorder_role_arn`. AWS trusts only the `main` branch of this repository by name, so renaming the repository also breaks recording. After the fix, start a `publish-only` run to record the live release.
