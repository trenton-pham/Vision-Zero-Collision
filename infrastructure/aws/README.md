# AWS watchdog infrastructure

Terraform for the [publication watchdog](../../docs/designs/aws-watchdog.md). The dashboard does not depend on it. Terraform runs from a laptop, not from CI. To respond to an alert, see the [hosting guide](../../docs/deployment/static-hosting.md#respond-to-watchdog-alerts).

## First-time setup

1. As an account administrator, create the two policies in `bootstrap/` and the `claude-watchdog` user. Replace `ACCOUNT_ID` in both files. Attach `deployer-policy.json` to the user. Do not attach `boundary-policy.json`; Terraform applies it to the roles it creates.
2. In HCP Terraform, create a CLI-driven workspace named `collision-watchdog` and set its execution mode to **Local**. Run `terraform login`.
3. Create `terraform.tfvars` in this directory with `alert_email = "you@example.com"`. Git ignores this file.

## Plan and apply

```sh
aws login --profile claude-login
export AWS_PROFILE=claude-watchdog TF_CLOUD_ORGANIZATION=your-organization
terraform init
terraform plan -out=watchdog.tfplan
terraform apply watchdog.tfplan
```

Read the plan before you apply it. After the first apply, open the confirmation email from AWS and confirm the subscription. Alerts are not delivered until you do.

Then store the recorder role for the workflow's `record` job:

```sh
gh variable set AWS_RECORDER_ROLE_ARN --body "$(terraform output -raw recorder_role_arn)"
```

Apply again after a change to `verify_publication.py` or `static_release.py` in `backend/scripts/`. The Lambda function contains a copy of both files, and a merge to `main` does not update it.

## Pause the daily check

An alarm reports two days without a check, so disable its actions as well. Set `state = "DISABLED"` on the schedule and `actions_enabled = false` on the `not_running` alarm in `check.tf`, then plan and apply. To resume, undo both edits, then plan and apply again.

## Remove everything

`terraform destroy` permanently deletes the run and check history. It also deletes the account's GitHub OIDC provider, which breaks any other project in the account that uses it.

1. Run `terraform destroy`.
2. Remove the `record` job from `.github/workflows/monthly-collision-sync.yml`, along with its tests, `backend/scripts/record_run.py`, and the `release` step and outputs in the `publish` job that only `record` uses. Until you do, each production run reports a recording failure but still publishes the site.
3. Run `gh variable delete AWS_RECORDER_ROLE_ARN`.
4. As an administrator, delete the `claude-watchdog` user and the two bootstrap policies.

To create everything again instead, skip steps 2 to 4 and follow [Plan and apply](#plan-and-apply). Confirm the new email subscription. The first checks return `no_baseline` until a production run is recorded.
