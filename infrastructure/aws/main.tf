data "aws_caller_identity" "current" {}

locals {
  name         = "collision-watchdog"
  boundary_arn = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/${local.name}-boundary"
}

resource "aws_budgets_budget" "zero_spend" {
  name         = "${local.name}-zero-spend"
  budget_type  = "COST"
  limit_amount = "0.01"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Credits would otherwise hide real charges until they run out.
  cost_types {
    include_credit = false
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "ACTUAL"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alert_email]
  }
}

resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Fixed capacity stays inside the always-free 25 RCU and 25 WCU. On-demand mode is not free.
resource "aws_dynamodb_table" "watchdog" {
  name           = local.name
  billing_mode   = "PROVISIONED"
  read_capacity  = 5
  write_capacity = 5
  hash_key       = "pk"
  range_key      = "sk"

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }
}

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "recorder_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    # A job that names a GitHub environment gets a different subject and is refused.
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:trenton-pham/Vision-Zero-Collision:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "recorder" {
  name                 = "${local.name}-recorder"
  assume_role_policy   = data.aws_iam_policy_document.recorder_trust.json
  permissions_boundary = local.boundary_arn
}

data "aws_iam_policy_document" "recorder" {
  statement {
    actions   = ["dynamodb:PutItem"]
    resources = [aws_dynamodb_table.watchdog.arn]

    condition {
      test     = "ForAllValues:StringEquals"
      variable = "dynamodb:LeadingKeys"
      values   = ["RUN"]
    }
  }
}

resource "aws_iam_role_policy" "recorder" {
  name   = "put-run-rows"
  role   = aws_iam_role.recorder.name
  policy = data.aws_iam_policy_document.recorder.json
}
