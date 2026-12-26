from __future__ import annotations

import json
import os
from pathlib import Path
import stat

import pytest

from backend.scripts import record_run
from backend.tests.test_ci_workflow import job, run, script


def needs(atlas='', promotion='', publish='success', prepared=None, published=None):
    return {
        'verify': {'result': 'success', 'outputs': {}},
        'prepare_publication': {'result': 'success', 'outputs': {'atlas_status': atlas, **(prepared or {})}},
        'production_export': {'result': 'success', 'outputs': {}},
        'publish': {'result': publish, 'outputs': {'promotion': promotion, **(published or {})}},
    }


def item(results, event='workflow_dispatch', action='publish-only', dry_run='false'):
    return record_run.build_item(results, {
        'GITHUB_EVENT_NAME': event, 'ACTION': action, 'DRY_RUN': dry_run,
        'GITHUB_RUN_ID': '51877207487', 'GITHUB_SHA': 'a' * 40,
    }, '2026-12-26T00:00:00+00:00')


@pytest.mark.parametrize('results,options,atlas,website', [
    (needs('published', 'success'), {'event': 'schedule', 'action': 'refresh-and-publish'}, 'published', 'promoted'),
    (needs('no_change', 'success'), {'event': 'schedule', 'action': 'refresh-and-publish'}, 'no_change', 'promoted'),
    (needs('published', '', 'skipped'), {'event': 'schedule', 'action': 'refresh-and-publish'}, 'published', 'not_attempted'),
    (needs('published', 'skipped', 'failure'), {'event': 'schedule', 'action': 'refresh-and-publish'}, 'published', 'failed'),
    (needs('', '', 'skipped'), {'event': 'schedule', 'action': 'refresh-and-publish'}, 'not_completed', 'not_attempted'),
    (needs('', 'success', 'failure'), {'event': 'push'}, 'not_requested', 'promoted'),
    (needs('', '', 'cancelled'), {'event': 'push'}, 'not_requested', 'failed'),
    (needs('', 'success'), {'action': 'website-rollback'}, 'not_requested', 'rolled_back'),
    (needs('dry_run', 'skipped'), {'action': 'refresh-and-publish', 'dry_run': 'true'}, 'dry_run', 'dry_run'),
])
def test_atlas_and_website_outcomes_are_recorded_separately(results, options, atlas, website):
    record = item(results, **options)
    assert (record['atlasStatus']['S'], record['websiteStatus']['S']) == (atlas, website)


def test_a_failed_publication_keeps_the_refreshed_dataset_version():
    record = item(needs('published', '', 'skipped', prepared={'sync_dataset_version': 'refreshed'}))
    assert record['datasetVersion'] == {'S': 'refreshed'}
    assert 'releaseId' not in record


def test_run_ids_sort_in_numeric_order():
    record = item(needs())
    assert record['sk'] == {'S': '00000000051877207487'}


@pytest.fixture
def aws(tmp_path, monkeypatch):
    def install(body):
        stub = tmp_path / 'bin' / 'aws'
        stub.parent.mkdir(exist_ok=True)
        stub.write_text('#!/bin/sh\n' + body)
        stub.chmod(stub.stat().st_mode | stat.S_IXUSR)
        monkeypatch.setenv('PATH', f'{stub.parent}{os.pathsep}{os.environ["PATH"]}')
    return install


def test_a_rerun_does_not_replace_the_original_record(aws):
    aws('echo "An error occurred (ConditionalCheckFailedException)" >&2; exit 254\n')
    assert record_run.put({}) is False


def test_an_unavailable_table_fails_the_record_step(aws):
    aws('echo "An error occurred (ProvisionedThroughputExceededException)" >&2; exit 254\n')
    with pytest.raises(RuntimeError, match='ProvisionedThroughputExceededException'):
        record_run.put({})


def test_promoted_release_metadata_reaches_the_record(tmp_path):
    current = tmp_path / 'build/site/data/current.json'
    current.parent.mkdir(parents=True)
    current.write_text(json.dumps({
        'releaseId': 'b' * 64, 'datasetVersion': 'live',
        'meta': {'dataAsOf': '2026-12-15', 'collisionCount': 108452, 'partialYears': [2026]},
    }))
    result = run(script('publish', 'Describe the promoted release for the run record'), tmp_path, VERSION_ID='worker')
    assert result.returncode == 0, result.stderr
    outputs = dict(line.split('=', 1) for line in (tmp_path / 'output').read_text().splitlines())
    assert set(outputs) <= set(job('publish')['outputs'])
    record = item(needs('published', 'success', published=outputs))
    assert record['releaseId'] == {'S': 'b' * 64}
    assert record['workerVersion'] == {'S': 'worker'}
    assert record['datasetVersion'] == {'S': 'live'}
    assert record['collisionCount'] == {'N': '108452'}
    assert record['partialYears'] == {'L': [{'N': '2026'}]}


def test_recording_cannot_fail_publication_or_reach_production_secrets():
    record = job('record')
    assert record['continue-on-error'] is True
    assert record['if'].startswith("always() && github.ref == 'refs/heads/main' && github.event_name != 'pull_request'")
    assert 'environment' not in record
    assert 'secrets.' not in json.dumps(record)
    assert record['permissions'] == {'contents': 'read', 'id-token': 'write'}
    workflow = Path('.github/workflows/monthly-collision-sync.yml').read_text()
    assert workflow.count('id-token: write') == 1
    describe = next(step for step in job('publish')['steps'] if step.get('id') == 'release')
    assert describe['continue-on-error'] is True
