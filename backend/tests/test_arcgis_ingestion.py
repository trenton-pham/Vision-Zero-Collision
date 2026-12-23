from __future__ import annotations

from urllib.parse import parse_qs

import httpx
import pytest

import backend.scripts.sync_collisions as sync_module
from backend.scripts.sync_collisions import ArcGISClient, REQUIRED_FIELD_TYPES


def request_params(request: httpx.Request) -> dict[str, list[str]]:
    if request.method == "POST":
        return parse_qs(request.content.decode())
    return parse_qs(request.url.query.decode())


def metadata(last_edit: int = 100) -> dict:
    return {
        "geometryType": "esriGeometryPoint",
        "editingInfo": {"lastEditDate": last_edit},
        "fields": [
            {"name": name, "type": field_type}
            for name, field_type in REQUIRED_FIELD_TYPES.items()
        ],
    }


def test_download_uses_id_batches_and_reconciles_more_than_transfer_limit() -> None:
    object_ids = list(range(1, 2_502))
    batch_sizes: list[int] = []
    batch_methods: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        params = request_params(request)
        if request.url.path.endswith("/query") and params.get("returnIdsOnly") == ["true"]:
            return httpx.Response(200, json={"objectIdFieldName": "OBJECTID", "objectIds": object_ids})
        if request.url.path.endswith("/query"):
            batch = [int(value) for value in params["objectIds"][0].split(",")]
            batch_sizes.append(len(batch))
            batch_methods.append(request.method)
            return httpx.Response(200, json={
                "type": "FeatureCollection",
                "features": [
                    {"type": "Feature", "geometry": None, "properties": {"OBJECTID": value}}
                    for value in batch
                ],
            })
        return httpx.Response(200, json=metadata())

    client = ArcGISClient("https://example.test/layer", httpx.Client(transport=httpx.MockTransport(handler)))
    collection, source = client.download_consistent_snapshot()
    assert len(collection["features"]) == 2_501
    assert batch_sizes == [1_000, 1_000, 501]
    assert batch_methods == ["POST", "POST", "POST"]
    assert source["sourceFeatureCount"] == 2_501


def test_download_restarts_when_layer_changes_mid_fetch() -> None:
    metadata_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal metadata_calls
        params = request_params(request)
        if request.url.path.endswith("/query") and params.get("returnIdsOnly") == ["true"]:
            return httpx.Response(200, json={"objectIds": [1]})
        if request.url.path.endswith("/query"):
            return httpx.Response(200, json={
                "type": "FeatureCollection",
                "features": [{"type": "Feature", "geometry": None, "properties": {"OBJECTID": 1}}],
            })
        metadata_calls += 1
        return httpx.Response(200, json=metadata([100, 101, 101, 101][metadata_calls - 1]))

    client = ArcGISClient("https://example.test/layer", httpx.Client(transport=httpx.MockTransport(handler)))
    _, source = client.download_consistent_snapshot()
    assert source["downloadAttempt"] == 2


def test_schema_drift_fails_before_downloading_records() -> None:
    changed = metadata()
    changed["fields"] = [field for field in changed["fields"] if field["name"] != "COLDETKEY"]
    with pytest.raises(RuntimeError, match="schema drift"):
        ArcGISClient.validate_schema(changed)


def test_transient_http_failure_is_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    metadata_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal metadata_calls
        params = request_params(request)
        if request.url.path.endswith("/query") and params.get("returnIdsOnly") == ["true"]:
            return httpx.Response(200, json={"objectIds": [1]})
        if request.url.path.endswith("/query"):
            return httpx.Response(200, json={
                "type": "FeatureCollection",
                "features": [{"type": "Feature", "geometry": None, "properties": {"OBJECTID": 1}}],
            })
        metadata_calls += 1
        if metadata_calls == 1:
            return httpx.Response(503, json={"message": "temporarily unavailable"})
        return httpx.Response(200, json=metadata())

    monkeypatch.setattr(sync_module.time, "sleep", lambda _: None)
    client = ArcGISClient("https://example.test/layer", httpx.Client(transport=httpx.MockTransport(handler)))
    collection, _ = client.download_consistent_snapshot()
    assert len(collection["features"]) == 1
    assert metadata_calls == 3


@pytest.mark.parametrize("code", [498, 499])
@pytest.mark.parametrize("status", [200, 403, None])
def test_source_access_denied_without_retry(code, status, monkeypatch):
    def handler(request):
        if status is None:
            return httpx.Response(code, text="Access denied")
        return httpx.Response(status, json={"error": {"code": code, "message": "private detail"}})

    monkeypatch.setattr(sync_module.time, "sleep", lambda _: pytest.fail("unexpected retry"))
    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        client = ArcGISClient("https://example.test/layer", http)
        with pytest.raises(RuntimeError, match=rf"ArcGIS source access denied \({code}\).*ARC_GIS_LAYER_URL") as exc:
            client.metadata()
        assert "private detail" not in str(exc.value)


def test_public_layer_metadata_after_transient_failures(monkeypatch):
    from backend.app.config import Settings

    monkeypatch.delenv("ARC_GIS_LAYER_URL", raising=False)
    url = Settings.from_env().arcgis_layer_url
    assert url == (
        "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/"
        "Collisions_All_Years_(ACTIVE)/FeatureServer/0"
    )
    waits = []
    monkeypatch.setattr(sync_module.time, "sleep", waits.append)

    def handler(request):
        assert str(request.url) == f"{url}?f=json"
        if not waits:
            raise httpx.ConnectError("connection reset")
        if len(waits) == 1:
            return httpx.Response(429)
        return httpx.Response(200, json=metadata())

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        result = ArcGISClient(url, http).metadata()
        assert result == metadata()
        ArcGISClient.validate_schema(result)
    assert len(waits) == 2


def test_field_type_drift_stops_before_id_query():
    changed = metadata()
    changed["fields"][0]["type"] = "esriFieldTypeString"

    def handler(request):
        assert request.url.path == "/layer"
        return httpx.Response(200, json=changed)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        with pytest.raises(RuntimeError, match="schema drift.*OBJECTID"):
            ArcGISClient("https://example.test/layer", http).download_consistent_snapshot()
