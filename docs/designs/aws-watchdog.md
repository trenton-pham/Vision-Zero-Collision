# Design: AWS publication watchdog

Date: 2026-12-25
Repo: trenton-pham/Vision-Zero-Collision
Status: APPROVED
Replaces: "AWS Serverless Integration" plan

## Goal

Get real practice with AWS serverless, infrastructure as code, and OIDC by building something this project needs, at an expected $0/month, that keeps running after the AWS Free plan ends.

This adds AWS beside the existing system. It does not migrate anything. The dashboard, Atlas, Cloudflare, FastAPI, and the notebooks stay as they are, and the dashboard must work with AWS switched off.

## Problem

The weekly refresh fails often, and one status does not show what failed. Of the eight scheduled runs from 2026-10-08 to 2026-12-23, six failed:

| Scheduled run | Atlas refreshed | Website published |
| --- | --- | --- |
| Nov 8, Nov 18, Nov 25, Dec 10 | Yes | No |
| Dec 16, Dec 23 | No | No |

GitHub can report a failed run. It cannot report a run that never starts: it disables schedules in public repositories after 60 days without activity, and a newer run can replace one waiting in the publication queue. A check outside GitHub covers those cases.

**Replay of the main alert.** The rule is "no refreshed data has reached the site in 8 days." The Dec 3 refresh was published, so the alert would have started on Dec 11. It would have cleared on Dec 25, after the next refresh was published.

## Decisions

| Decision | Reason |
| --- | --- |
| Build on the Free plan, then move to the Paid plan by 2027-03-01 | The account's Free plan ends 2027-03-23. Access then stops, and AWS deletes the account's contents 90 days later. Always-free allowances continue only on the Paid plan. |
| Terraform, applied from a laptop, with state in HCP Terraform Free | S3 has no always-free allowance. HCP Free covers 500 managed resources; this uses about 20. |
| No infrastructure deploy role in CI | It would need broad IAM permissions in a public repository to save an occasional local command. |
| Add SNS email | The original plan had alarms but no way to deliver them. |
| No reserved concurrency | The account's limit is 10 and AWS requires 100 unreserved, so the setting would be rejected. One daily run does not need it. |
| Budget excludes credits | Budgets include credits by default, which would hide spending until the credits ran out. |
| AWS trusts `main`, not the `production` environment | That environment has no branch restriction, so a workflow on any branch could use it. |
| Two alarms, no custom metrics | A timeout already counts as a Lambda error, so a duration alarm adds nothing. |
| Logs kept 30 days, not 7 | The pipeline is weekly. Seven days can expire before the next run. |

## Architecture

```
GitHub Actions (existing pipeline, unchanged order)
  └─ record job ──OIDC──> DynamoDB  RUN rows
                             │
EventBridge Scheduler ──> Lambda ──reads──> Cloudflare /data/current.json + sample files
        (daily)              ├──writes──> DynamoDB  CHECK rows
                             └──logs / errors──> CloudWatch ──> SNS ──> email
AWS Budgets ──> email
```

Region: `us-west-2`.

### DynamoDB: one table, provisioned 5 RCU / 5 WCU

No autoscaling, backups, or point-in-time recovery.

| Row | `pk` | `sk` | Written by |
| --- | --- | --- | --- |
| Pipeline run | `RUN` | GitHub run ID, zero-padded to 20 digits | record job |
| Site check | `CHECK` | UTC date | Lambda |

**RUN fields:** `recordedAt`, `event`, `action`, `codeRevision`, `atlasStatus`, `websiteStatus`, `jobResults`, and, when known, `datasetVersion`, `releaseId`, `workerVersion`, `collisionCount`, `dataAsOf`, `partialYears`.

- `atlasStatus`: `published`, `no_change`, `dry_run`, `not_completed`, `not_requested`
- `websiteStatus`: `promoted`, `rolled_back`, `dry_run`, `failed`, `not_attempted`

The two statuses stay separate because Atlas can advance while the website does not. A run can also be `promoted` and still have a failed job if a step after promotion fails.

**CHECK fields:** `outcome`, `releaseId`, `datasetVersion`, `dataAsOf`, `refreshAgeDays`, `durationMs`.

RUN rows use a conditional write, so a rerun cannot overwrite the original. Production runs are serialized, so run-ID order matches publication order. CHECK rows are keyed by date, so a duplicate daily run replaces the same row. Never store collision records, credentials, or logs.

### Record job (GitHub Actions)

- Runs last on `main`, never on pull requests, and runs even when earlier jobs fail.
- Has `id-token: write` and does not use the `production` environment or its secrets.
- `continue-on-error`, so AWS can never fail a publication. A recording failure is written to the workflow summary.
- The `publish` job gains outputs for the promotion result, Worker version, and release metadata from `build/site/data/current.json`. They are passed through, not recalculated.

### Verification Lambda

Python 3.14, 256 MB, 60-second timeout, no function URL. It reuses `validate_manifest` and `digest` from `backend/scripts/static_release.py`, which imports only the standard library, so the manifest rules stay in one place.

1. Fetch `/data/current.json` and validate its fields and checksum.
2. Fetch `meta.json`, `resolver.json`, `neighborhoods.geojson`, and one citywide file. Compare size and SHA-256 with the manifest.
3. Compare the live release with the latest `promoted` or `rolled_back` RUN row.
4. Measure the age of the newest refresh (`published` or `no_change`) that was followed by a `promoted` website, in the same run or a later one.
5. Write the CHECK row and one JSON log line. Raise an error if the outcome is a failure.

| Outcome | Meaning | Alerts |
| --- | --- | --- |
| `ok` | All checks passed | No |
| `no_baseline` | No promotion recorded yet | No |
| `mismatch_pending` | Live release differs from the record, first day seen | No |
| `mismatch` | Same difference on two consecutive daily checks | Yes |
| `site_invalid` | Manifest or file missing, malformed, or corrupt | Yes |
| `refresh_stale` | No refresh has reached the site in 8 days | Yes |

- Waiting a day on a mismatch covers a publication in progress. It also exposes a lost record.
- `no_change` counts as a successful refresh. Rollbacks are recorded, so they match.
- The 8-day limit allows for GitHub's schedule delays, which have reached about 14 hours.
- `dataAsOf` is stored but does not alert, because SDOT's reporting lag is not a pipeline fault.
- HTTP calls use a 10-second timeout, three attempts, and a response size cap.

### Schedule and alarms

- Scheduler: once a day, with its own role limited to this function. Lambda's asynchronous retries are set to 0 so one failure is not counted three times.
- **Verification failed:** Lambda `Errors` of 1 or more in an hour; missing data is not breaching. It resets within a few hours, so an unresolved problem emails once a day.
- **Verification did not run:** Lambda `Invocations` below 1 for two consecutive days; missing data is breaching.

### IAM

| Role | Trusted by | Allowed |
| --- | --- | --- |
| Recorder | GitHub OIDC, audience `sts.amazonaws.com`, subject exactly `repo:trenton-pham/Vision-Zero-Collision:ref:refs/heads/main` | `dynamodb:PutItem` on this table, limited to `pk = RUN` |
| Lambda | Lambda | `Query` and `PutItem` on this table; write to its own log group |
| Scheduler | EventBridge Scheduler | Invoke this function |

The repository uses GitHub's name-based subject format, checked 2026-12-25. Renaming the repository or opting in to immutable subjects changes that string and breaks the trust policy.

Terraform and the AWS MCP server both run as the IAM user `claude-watchdog`, using short-lived `aws login` credentials and no access keys. Its policy, `infrastructure/aws/bootstrap/deployer-policy.json`, covers only resources named `collision-watchdog*` and GitHub's OIDC provider. It can create a role only with `boundary-policy.json` attached as the permissions boundary, and it cannot change that boundary or its own access. The account owner creates and updates these two policies by hand.

## Cost

Monthly estimate with one check a day and up to 100 production runs:

| Service | Expected use | Always-free allowance |
| --- | --- | --- |
| Lambda | 31 requests, under 500 GB-seconds even if every run hits its timeout | 1 million requests, 400,000 GB-seconds |
| DynamoDB | 5 RCU, 5 WCU, under 1 MB | 25 RCU, 25 WCU, 25 GB |
| EventBridge Scheduler | 31 invocations | 14 million |
| CloudWatch | 2 alarms, under 10 MB of logs | 10 alarm metrics, 5 GB |
| SNS | Under 100 emails | 1,000 emails |
| Budgets, IAM | 1 budget, 3 roles | No charge |

**The Paid plan has no hard spending cap.** Budget alerts can arrive after the charge. The protections are fixed DynamoDB capacity, no public endpoint, one daily schedule, and a $0.01 budget that excludes credits. Other projects in the same account share these allowances.

**What could cause a charge:** DynamoDB on-demand mode, backups, or more than 25 capacity units; customer-managed KMS keys; secrets in Secrets Manager; an S3 state bucket; Budgets Reports; more than 10 alarms.

**Do not enable AWS Organizations while on the Free plan.** It moves the account to the Paid plan immediately.

## Delivery

Each step is one pull request. A merge to `main` publishes the live site, so merge infrastructure-only and docs-only changes with `[skip ci]`.

**Before starting (owner)**
- Create an HCP Terraform Free organization and set the workspace to local execution. If sign-up is unavailable, use CloudFormation.
- Recommended: restrict the `production` environment to `main`. This closes an existing gap for the Atlas and Cloudflare secrets.

**1. Foundation.** `infrastructure/aws/` with the budget, SNS topic, table, OIDC provider, and recorder role. Ignore `*.tfstate*`, `*.tfvars`, and `.terraform/`; commit the lock file. Keep the alert email in an untracked variable file, since the repository is public.
*Done when:* the email subscription is confirmed and a second `terraform plan` shows no changes.

**2. Recording.** The `publish` outputs, record job, and tests in `backend/tests/test_ci_workflow.py`.
*Done when:* one `refresh-and-publish` run produces a correct row, and a run with a deliberately wrong role still publishes the site and reports the recording failure.

**3. Verification.** Lambda, schedule, log group, and alarms.
*Done when:* every outcome in the table has a unit test, and a real email arrives for a forced failure and for a disabled schedule.

**4. Operations.** Update the hosting guide with the resource list, what to do for each alert, how to pause the schedule, and teardown (`terraform destroy`, then remove the record job).
*Done when:* teardown and re-creation have been run once.

Review the Terraform plan, IAM policies, and cost table before the first `apply`.

## Tests

- Manifest: valid, missing field, bad checksum, oversized response, timeout.
- Files: missing, wrong hash.
- Release: match, first mismatch, second mismatch, rollback.
- Refresh: `no_change`; Atlas published but website failed; that refresh published by a later run; no refresh for 8 days. Replay the Oct-Dec run history as a fixture.
- Recording: duplicate write, cancelled run, failed verification job, AWS unavailable.
- DynamoDB unavailable to the Lambda raises an error and alerts.

Mock AWS in tests. Existing repository checks still run.

## Success criteria, by 2027-03-01

- Every production run since step 2 has a RUN row or a reported recording failure.
- Both alarms have delivered a real email.
- Billing shows $0.00 with credits excluded for at least one full calendar month.
- Then upgrade to the Paid plan. If usage is not $0.00, fix it or tear down before 2027-03-23.

## Removed from the original plan

CI infrastructure deploy role, duration alarm, reserved concurrency, run attempt number (production reruns are already rejected), execution duration (GitHub keeps it), dataset fingerprint (the dataset version identifies the snapshot), and the separate investigation phase (completed for this document).

## Check during the build

- CloudWatch accepts a one-day period with two evaluation periods.
- The Terraform AWS provider supports the `python3.14` runtime and the chosen local login method.

## Sources

[Free plan terms](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) ·
[Lambda pricing](https://aws.amazon.com/lambda/pricing/) ·
[Lambda concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html) ·
[DynamoDB pricing](https://aws.amazon.com/dynamodb/pricing/) ·
[CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) ·
[EventBridge pricing](https://aws.amazon.com/eventbridge/pricing/) ·
[SNS free tier](https://aws.amazon.com/pm/sns/) ·
[Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/) ·
[GitHub OIDC](https://docs.github.com/en/actions/reference/security/oidc) ·
[GitHub schedules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
