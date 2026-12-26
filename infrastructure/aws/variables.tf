variable "alert_email" {
  description = "Address for budget and watchdog alerts. Set it in the untracked terraform.tfvars."
  type        = string
  sensitive   = true
}
