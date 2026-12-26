terraform {
  required_version = ">= 1.16"

  # Set TF_CLOUD_ORGANIZATION. The workspace must use local execution.
  cloud {
    workspaces {
      name = "collision-watchdog"
    }
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}

provider "aws" {
  region = "us-west-2"
}
