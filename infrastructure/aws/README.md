# AWS watchdog infrastructure

Terraform for the [publication watchdog](../../docs/designs/aws-watchdog.md). The dashboard does not depend on it. Terraform runs from a laptop, not from CI.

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

## Pause the daily check

An alarm reports two days without a check, so disable its actions as well. Set `state = "DISABLED"` on the schedule and `actions_enabled = false` on the `not_running` alarm in `check.tf`, then plan and apply.

## Remove everything

Run `terraform destroy`. An administrator can then delete the `claude-watchdog` user and the two bootstrap policies.
