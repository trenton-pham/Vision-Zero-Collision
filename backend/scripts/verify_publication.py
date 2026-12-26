"""AWS Lambda that checks the public site against the recorded production runs. Standard library and boto3 only."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import os
from time import monotonic, sleep
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from backend.scripts.static_release import MAX_FILE_SIZE, digest, validate_manifest

MAX_REFRESH_AGE = timedelta(days=8)
ALERTS = {"site_invalid", "mismatch", "refresh_stale"}
CHECKED_FILES = ("meta.json", "resolver.json", "neighborhoods.geojson")
ATTEMPTS = 3
TIMEOUT_SECONDS = 10


class SiteInvalid(Exception):
    pass


class VerificationFailed(Exception):
    pass


def fetch(url: str) -> bytes:
    request = Request(url, headers={"User-Agent": "VisionZeroWatchdog/1.0"})
    for attempt in range(1, ATTEMPTS + 1):
        try:
            with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                content = response.read(MAX_FILE_SIZE + 1)
        except HTTPError as error:
            if error.code < 500 or attempt == ATTEMPTS:
                raise SiteInvalid(f"HTTP {error.code}") from error
        except OSError as error:
            if attempt == ATTEMPTS:
                raise SiteInvalid(f"request failed: {type(error).__name__}") from error
        else:
            if len(content) > MAX_FILE_SIZE:
                raise SiteInvalid("response is too large")
            return content
        sleep(attempt)
    raise AssertionError("unreachable")


def live_manifest(site_url: str) -> dict:
    """Return the public manifest after checking it and a sample of its files."""
    try:
        manifest = json.loads(fetch(f"{site_url}/data/current.json"))
        release_id = validate_manifest(manifest)
        sample = [*CHECKED_FILES, min(name for name in manifest["files"] if name.startswith("citywide/"))]
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise SiteInvalid(f"invalid manifest: {type(error).__name__}") from error
    for name in sample:
        try:
            content = fetch(f"{site_url}/data/releases/{release_id}/{name}")
        except SiteInvalid as error:
            raise SiteInvalid(f"{name}: {error}") from error
        if digest(content) != manifest["files"][name]:
            raise SiteInvalid(f"{name}: checksum mismatch")
    return manifest


def published_refresh_at(runs: list[dict]) -> str:
    """Return when the newest refresh that reached the site was recorded. Runs are newest first."""
    promoted = False
    for run in runs:
        promoted = promoted or run["websiteStatus"] == "promoted"
        if promoted and run["atlasStatus"] in {"published", "no_change"}:
            return run["recordedAt"]
    return runs[-1]["recordedAt"]


def evaluate(manifest: dict | None, runs: list[dict], previous: dict | None, now: datetime) -> dict:
    """Return the fields of one check. Runs are newest first. Previous is the last check from an earlier day."""
    check = {}
    if manifest:
        check["releaseId"] = manifest["releaseId"]
        check["datasetVersion"] = manifest["datasetVersion"]
        check["dataAsOf"] = manifest["meta"].get("dataAsOf")
    expected = next((run["releaseId"] for run in runs if run["websiteStatus"] in {"promoted", "rolled_back"} and "releaseId" in run), None)
    if expected:
        check["expectedReleaseId"] = expected
    stale = False
    if runs:
        age = now - datetime.fromisoformat(published_refresh_at(runs))
        check["refreshAgeDays"] = round(age / timedelta(days=1), 1)
        stale = age > MAX_REFRESH_AGE

    differs = bool(manifest and expected and expected != manifest["releaseId"])
    repeated = differs and previous is not None and all(previous.get(key) == check[key] for key in ("releaseId", "expectedReleaseId"))
    if manifest is None:
        check["outcome"] = "site_invalid"
    elif repeated:
        check["outcome"] = "mismatch"
    elif stale:
        check["outcome"] = "refresh_stale"
    elif differs:
        check["outcome"] = "mismatch_pending"
    elif expected is None:
        check["outcome"] = "no_baseline"
    else:
        check["outcome"] = "ok"
    return check


def plain(item: dict) -> dict:
    return {name: value["S"] for name, value in item.items() if "S" in value}


def query(client, table: str, kind: str, limit: int, before: str | None = None) -> list[dict]:
    condition, values = "pk = :kind", {":kind": {"S": kind}}
    if before:
        condition, values[":before"] = condition + " AND sk < :before", {"S": before}
    return [plain(item) for item in client.query(
        TableName=table, KeyConditionExpression=condition, ExpressionAttributeValues=values,
        ScanIndexForward=False, Limit=limit,
    )["Items"]]


def verify(client, table: str, site_url: str, now: datetime) -> dict:
    started = monotonic()
    today = now.date().isoformat()
    manifest, detail = None, None
    try:
        manifest = live_manifest(site_url)
    except SiteInvalid as error:
        detail = str(error)
    runs = query(client, table, "RUN", 100)
    previous = query(client, table, "CHECK", 1, before=today)
    check = evaluate(manifest, runs, previous[0] if previous else None, now)
    if detail:
        check["detail"] = detail
    check["checkedAt"] = now.isoformat(timespec="seconds")
    check["durationMs"] = round((monotonic() - started) * 1000)
    print(json.dumps({"check": "publication", **check}))
    client.put_item(TableName=table, Item={
        "pk": {"S": "CHECK"}, "sk": {"S": today},
        **{name: {"N": str(value)} if isinstance(value, (int, float)) else {"S": value} for name, value in check.items() if value is not None},
    })
    if check["outcome"] in ALERTS:
        raise VerificationFailed(check["outcome"])
    return check


def handler(event: dict, context: object) -> dict:
    import boto3
    return verify(boto3.client("dynamodb"), os.environ["TABLE_NAME"], os.environ["SITE_URL"], datetime.now(timezone.utc))
