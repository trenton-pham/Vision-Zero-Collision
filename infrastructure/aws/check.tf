data "archive_file" "check" {
  type        = "zip"
  output_path = "${path.module}/.terraform/check.zip"

  dynamic "source" {
    for_each = toset(["static_release.py", "verify_publication.py"])
    content {
      filename = "backend/scripts/${source.value}"
      content  = file("${path.module}/../../backend/scripts/${source.value}")
    }
  }
}

resource "aws_cloudwatch_log_group" "check" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = 30
}

data "aws_iam_policy_document" "check_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "check" {
  name                 = "${local.name}-check"
  assume_role_policy   = data.aws_iam_policy_document.check_trust.json
  permissions_boundary = local.boundary_arn
}

data "aws_iam_policy_document" "check" {
  statement {
    actions   = ["dynamodb:Query"]
    resources = [aws_dynamodb_table.watchdog.arn]
  }

  statement {
    actions   = ["dynamodb:PutItem"]
    resources = [aws_dynamodb_table.watchdog.arn]

    condition {
      test     = "ForAllValues:StringEquals"
      variable = "dynamodb:LeadingKeys"
      values   = ["CHECK"]
    }
  }

  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.check.arn}:*"]
  }
}

resource "aws_iam_role_policy" "check" {
  name   = "check-publication"
  role   = aws_iam_role.check.name
  policy = data.aws_iam_policy_document.check.json
}

resource "aws_lambda_function" "check" {
  function_name    = local.name
  role             = aws_iam_role.check.arn
  runtime          = "python3.14"
  handler          = "backend.scripts.verify_publication.handler"
  filename         = data.archive_file.check.output_path
  source_code_hash = data.archive_file.check.output_base64sha256
  memory_size      = 256
  timeout          = 60

  environment {
    variables = {
      SITE_URL   = "https://vision-zero-collision.trentonpham.workers.dev"
      TABLE_NAME = aws_dynamodb_table.watchdog.name
    }
  }

  depends_on = [aws_cloudwatch_log_group.check, aws_iam_role_policy.check]
}

# Retries would count one failure up to three times.
resource "aws_lambda_function_event_invoke_config" "check" {
  function_name          = aws_lambda_function.check.function_name
  maximum_retry_attempts = 0
}

data "aws_iam_policy_document" "scheduler_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name                 = "${local.name}-scheduler"
  assume_role_policy   = data.aws_iam_policy_document.scheduler_trust.json
  permissions_boundary = local.boundary_arn
}

data "aws_iam_policy_document" "scheduler" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.check.arn]
  }
}

resource "aws_iam_role_policy" "scheduler" {
  name   = "invoke-check"
  role   = aws_iam_role.scheduler.name
  policy = data.aws_iam_policy_document.scheduler.json
}

resource "aws_scheduler_schedule" "daily" {
  name                         = "${local.name}-daily"
  schedule_expression          = "cron(0 9 * * ? *)"
  schedule_expression_timezone = "America/Los_Angeles"
  state                        = "ENABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.check.arn
    role_arn = aws_iam_role.scheduler.arn

    retry_policy {
      maximum_event_age_in_seconds = 3600
      maximum_retry_attempts       = 2
    }
  }

  depends_on = [aws_iam_role_policy.scheduler]
}

resource "aws_cloudwatch_metric_alarm" "failed" {
  alarm_name          = "${local.name}-check-failed"
  alarm_description   = "The site check failed or crashed. Read the newest CHECK row or the Lambda log for the outcome."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.check.function_name }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "not_running" {
  alarm_name          = "${local.name}-check-not-running"
  alarm_description   = "The daily site check has not run for two days. Check the EventBridge schedule."
  namespace           = "AWS/Lambda"
  metric_name         = "Invocations"
  dimensions          = { FunctionName = aws_lambda_function.check.function_name }
  statistic           = "Sum"
  period              = 86400
  evaluation_periods  = 2
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
