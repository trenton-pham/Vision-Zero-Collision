"""Record one production workflow run in the AWS watchdog table. Standard library and AWS CLI only."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import os
import subprocess

TABLE = "collision-watchdog"
REGION = "us-west-2"


def atlas_status(needs: dict, event: str, action: str) -> str:
    reported = needs["prepare_publication"]["outputs"].get("atlas_status")
    if reported:
        return reported
    return "not_completed" if event == "schedule" or action == "refresh-and-publish" else "not_requested"


def website_status(needs: dict, action: str, dry_run: bool) -> str:
    publish = needs["publish"]
    if publish["outputs"].get("promotion") == "success":
        return "rolled_back" if action == "website-rollback" else "promoted"
    if dry_run:
        return "dry_run"
    return "not_attempted" if publish["result"] == "skipped" else "failed"


def build_item(needs: dict, environment: dict[str, str], recorded_at: str) -> dict:
    event, action = environment["GITHUB_EVENT_NAME"], environment["ACTION"]
    prepared, published = needs["prepare_publication"]["outputs"], needs["publish"]["outputs"]
    item = {
        "pk": {"S": "RUN"},
        "sk": {"S": environment["GITHUB_RUN_ID"].zfill(20)},
        "recordedAt": {"S": recorded_at},
        "event": {"S": event},
        "action": {"S": action},
        "codeRevision": {"S": environment["GITHUB_SHA"]},
        "atlasStatus": {"S": atlas_status(needs, event, action)},
        "websiteStatus": {"S": website_status(needs, action, environment["DRY_RUN"] == "true")},
        "jobResults": {"M": {name: {"S": job["result"]} for name, job in needs.items()}},
    }
    optional = {
        "datasetVersion": published.get("dataset_version") or prepared.get("dataset_version") or prepared.get("sync_dataset_version"),
        "releaseId": published.get("release_id"),
        "workerVersion": published.get("worker_version"),
        "dataAsOf": published.get("data_as_of"),
    }
    item.update({name: {"S": value} for name, value in optional.items() if value})
    if published.get("collision_count"):
        item["collisionCount"] = {"N": published["collision_count"]}
    if published.get("partial_years"):
        item["partialYears"] = {"L": [{"N": str(year)} for year in json.loads(published["partial_years"])]}
    return item


def put(item: dict) -> bool:
    """Return False when the run already has a row, so a rerun never replaces the original."""
    result = subprocess.run(
        ["aws", "dynamodb", "put-item", "--region", REGION, "--table-name", TABLE,
         "--item", json.dumps(item), "--condition-expression", "attribute_not_exists(pk)"],
        text=True, capture_output=True, timeout=60,
    )
    if result.returncode == 0:
        return True
    if "ConditionalCheckFailedException" in result.stderr:
        return False
    raise RuntimeError(f"DynamoDB rejected the run record: {result.stderr.strip()}")


def main() -> None:
    item = build_item(json.loads(os.environ["NEEDS"]), dict(os.environ), datetime.now(timezone.utc).isoformat(timespec="seconds"))
    outcome = "saved" if put(item) else "already existed"
    message = f"AWS run record {outcome}: Atlas {item['atlasStatus']['S']}, website {item['websiteStatus']['S']}"
    print(message)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            summary.write(message + "\n")


if __name__ == "__main__":
    main()
