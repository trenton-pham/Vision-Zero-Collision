output "recorder_role_arn" {
  description = "Role that the GitHub Actions record job assumes."
  value       = aws_iam_role.recorder.arn
}
