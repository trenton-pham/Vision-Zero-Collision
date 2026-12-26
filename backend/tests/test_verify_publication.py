from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from threading import Thread
from time import sleep

import pytest

from backend.scripts import verify_publication
from backend.scripts.static_release import canonical, digest

NOW = datetime(2026, 12, 26, 17, tzinfo=timezone.utc)
FILES = {name: name.encode() for name in ("meta.json", "resolver.json", "neighborhoods.geojson", "provenance.json", "citywide/2015-2015/0.json")}


def release(dataset="live"):
    manifest = {
        "schemaVersion": 1, "datasetVersion": dataset, "codeRevision": "a" * 40, "dependencyFingerprint": "b" * 64,
        "meta": {"dataAsOf": "2026-12-15"}, "files": {name: digest(content) for name, content in FILES.items()},
    }
    return {**manifest, "releaseId": hashlib.sha256(canonical(manifest)).hexdigest()}


MANIFEST = release()


class Site:
    def __init__(self):
        self.responses = {"/data/current.json": json.dumps(MANIFEST).encode()}
        for name, content in FILES.items():
            self.responses[f"/data/releases/{MANIFEST['releaseId']}/{name}"] = content
        self.failures = {}

    def file(self, name):
        return f"/data/releases/{MANIFEST['releaseId']}/{name}"


@pytest.fixture
def site(monkeypatch):
    state = Site()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            failures = state.failures.get(self.path, [])
            failure = failures.pop(0) if failures else None
            if failure == "timeout":
                sleep(0.4)
            content = state.responses.get(self.path)
            status = failure if isinstance(failure, int) else 200 if content is not None else 404
            try:
                self.send_response(status)
                self.end_headers()
                if status == 200:
                    self.wfile.write(content)
            except OSError:
                pass

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(verify_publication, "sleep", lambda seconds: None)
    monkeypatch.setattr(verify_publication, "TIMEOUT_SECONDS", 0.2)
    state.url = f"http://127.0.0.1:{server.server_port}"
    yield state
    server.shutdown()
    server.server_close()


class Table:
    def __init__(self, runs=()):
        self.rows = {}
        for index, run in enumerate(runs):
            key = ("RUN", f"{index:020}")
            self.rows[key] = {"pk": {"S": "RUN"}, "sk": {"S": key[1]}, **{name: {"S": value} for name, value in run.items()}}

    def query(self, *, TableName, KeyConditionExpression, ExpressionAttributeValues, ScanIndexForward, Limit):
        assert ScanIndexForward is False
        kind = ExpressionAttributeValues[":kind"]["S"]
        before = ExpressionAttributeValues.get(":before", {}).get("S")
        rows = [row for key, row in sorted(self.rows.items(), reverse=True) if key[0] == kind and (before is None or key[1] < before)]
        return {"Items": rows[:Limit]}

    def put_item(self, *, TableName, Item):
        self.rows[Item["pk"]["S"], Item["sk"]["S"]] = Item

    def checks(self):
        return [row["outcome"]["S"] for key, row in sorted(self.rows.items()) if key[0] == "CHECK"]


def run(atlas="published", website="promoted", release_id=MANIFEST["releaseId"], at=NOW - timedelta(days=1)):
    record = {"atlasStatus": atlas, "websiteStatus": website, "recordedAt": at.isoformat()}
    return {**record, "releaseId": release_id} if website in {"promoted", "rolled_back"} else record


def verify(table, site, now=NOW):
    return verify_publication.verify(table, "table", site.url, now)["outcome"]


def test_a_matching_site_is_ok_and_a_duplicate_run_keeps_one_row(site):
    table = Table([run()])
    assert verify(table, site) == "ok"
    assert verify(table, site) == "ok"
    assert table.checks() == ["ok"]


def test_no_recorded_promotion_does_not_alert(site):
    assert verify(Table(), site) == "no_baseline"


@pytest.mark.parametrize("break_site,detail", [
    (lambda site: site.responses.pop("/data/current.json"), "HTTP 404"),
    (lambda site: site.responses.update({"/data/current.json": b"<html>"}), "invalid manifest"),
    (lambda site: site.responses.update({"/data/current.json": b"7"}), "invalid manifest"),
    (lambda site: site.responses.update({"/data/current.json": json.dumps({k: v for k, v in MANIFEST.items() if k != "meta"}).encode()}), "invalid manifest"),
    (lambda site: site.responses.update({"/data/current.json": json.dumps({**MANIFEST, "datasetVersion": "edited"}).encode()}), "invalid manifest"),
    (lambda site: site.responses.pop(site.file("resolver.json")), "resolver.json: HTTP 404"),
    (lambda site: site.responses.update({site.file("citywide/2015-2015/0.json"): b"corrupt"}), "checksum mismatch"),
    (lambda site: site.failures.update({"/data/current.json": ["timeout"] * 3}), "request failed"),
    (lambda site: site.failures.update({"/data/current.json": [503] * 3}), "HTTP 503"),
])
def test_an_invalid_site_is_recorded_and_alerts(site, break_site, detail):
    break_site(site)
    table = Table([run()])
    with pytest.raises(verify_publication.VerificationFailed, match="site_invalid"):
        verify(table, site)
    assert table.checks() == ["site_invalid"]
    assert detail in table.rows["CHECK", "2026-12-26"]["detail"]["S"]


def test_an_oversized_response_alerts(site, monkeypatch):
    monkeypatch.setattr(verify_publication, "MAX_FILE_SIZE", 10)
    with pytest.raises(verify_publication.VerificationFailed, match="site_invalid"):
        verify(Table([run()]), site)


def test_brief_network_failures_are_retried(site):
    site.failures["/data/current.json"] = ["timeout", 503]
    assert verify(Table([run()]), site) == "ok"


def test_a_mismatch_alerts_only_when_the_next_daily_check_repeats_it(site):
    table = Table([run(release_id="f" * 64)])
    assert verify(table, site) == "mismatch_pending"
    assert verify(table, site) == "mismatch_pending"
    with pytest.raises(verify_publication.VerificationFailed, match="mismatch"):
        verify(table, site, NOW + timedelta(days=1))
    assert table.checks() == ["mismatch_pending", "mismatch"]


def test_a_recorded_rollback_matches_the_site(site):
    assert verify(Table([run(release_id="f" * 64), run("not_requested", "rolled_back")]), site) == "ok"


@pytest.mark.parametrize("runs,stale", [
    ([run("no_change", at=NOW - timedelta(days=7.9))], False),
    ([run("no_change", at=NOW - timedelta(days=8.1))], True),
    ([run(at=NOW - timedelta(days=9)), run("published", "not_attempted")], True),
    ([run(at=NOW - timedelta(days=9)), run("published", "failed", at=NOW - timedelta(days=2)), run("not_requested")], False),
    ([run(at=NOW - timedelta(days=9)), run("not_requested")], True),
    ([run(at=NOW - timedelta(days=9)), run("dry_run", "dry_run")], True),
    ([run("not_requested", at=NOW - timedelta(days=1))], False),
])
def test_only_a_refresh_that_reached_the_site_resets_the_age(site, runs, stale):
    table = Table(runs)
    if stale:
        with pytest.raises(verify_publication.VerificationFailed, match="refresh_stale"):
            verify(table, site)
    else:
        assert verify(table, site) == "ok"


def test_the_december_outage_would_have_alerted_from_december_11_to_25():
    def at(month, day, hour):
        return datetime(2026, month, day, hour, tzinfo=timezone.utc)
    history = [
        run("published", "promoted", at=at(12, 3, 13)), run("published", "not_attempted", at=at(12, 10, 2)),
        run("not_completed", "not_attempted", at=at(12, 16, 20)), run("not_requested", "promoted", at=at(12, 21, 5)),
        run("not_completed", "not_attempted", at=at(12, 23, 18)), run("dry_run", "dry_run", at=at(12, 23, 19)),
        run("published", "not_attempted", at=at(12, 25, 21)), run("not_requested", "promoted", at=at(12, 25, 22)),
    ]
    stale = []
    for day in range(4, 27):
        now = at(12, day, 17)
        runs = [record for record in reversed(history) if datetime.fromisoformat(record["recordedAt"]) <= now]
        if verify_publication.evaluate(MANIFEST, runs, None, now)["outcome"] == "refresh_stale":
            stale.append(day)
    assert stale == list(range(11, 26))


def test_an_unavailable_table_raises(site):
    class Unavailable(Table):
        def query(self, **arguments):
            raise ConnectionError("throttled")
    with pytest.raises(ConnectionError):
        verify(Unavailable(), site)
