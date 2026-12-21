"""Round 18 LOGQ: ``GET /api/logs`` entity filter (the chat's "Open in Logs" population)
and the shared ``LogFilter`` entity (LOGQ SPEC §2.2)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pytest

from app.connectors.elastic import clear_field_caps_cache
from app.engine.log_rows import LogFilter
from app.utils import now_utc, to_millis
from tests.test_logs_rule_filter import _add_source, _client_for, _es, _logs

UTC = timezone.utc
INDEX = "ecs-logs-2026.12.08"


@pytest.fixture
def client(secrets, mock_provider):
    clear_field_caps_cache()
    yield from _client_for(secrets, mock_provider)
    clear_field_caps_cache()


def _doc(**fields: Any) -> dict[str, Any]:
    ts = datetime.fromtimestamp((to_millis(now_utc()) - 60_000) / 1000, tz=UTC).isoformat()
    doc: dict[str, Any] = {"@timestamp": ts, "event": {"module": "fw", "severity": 5}, "message": "flow"}
    doc.update(fields)
    ips = [v["ip"] for v in fields.values() if isinstance(v, dict) and "ip" in v]
    doc["related"] = {"ip": ips}
    return doc


def test_the_filter_parses_and_echoes_an_entity() -> None:
    flt = LogFilter.parse(entity="203.0.113.7")
    assert flt.active and flt.entity.kind == "ip"
    assert flt.echo() == {"rule": None, "severity": None, "severity_gte": None,
                          "entity": "203.0.113.7", "entity_kind": "ip", "entity_role": "any"}
    assert LogFilter.parse().echo() == {"rule": None, "severity": None, "severity_gte": None}
    with pytest.raises(ValueError, match="give entity_kind"):
        LogFilter.parse(entity="alice")
    with pytest.raises(ValueError, match="need an entity"):
        LogFilter.parse(entity_kind="user")


def test_the_logs_route_filters_every_role_of_an_address(client) -> None:
    es = _es(client)
    es.add_log(INDEX, _doc(source={"ip": "203.0.113.7"}, destination={"ip": "10.0.0.5"}))
    es.add_log(INDEX, _doc(source={"ip": "10.0.0.9"}, destination={"ip": "203.0.113.7"}))
    es.add_log(INDEX, _doc(source={"ip": "10.0.0.11"}, destination={"ip": "10.0.0.12"}))
    _add_source(client, "ecs", INDEX)

    body = _logs(client, entity="203.0.113.7")
    assert body["count"] == 2
    assert body["filters"]["entity"] == "203.0.113.7" and body["filters"]["entity_kind"] == "ip"
    assert body["sources"][0]["exact"] is True and body["matched"] == {"count": 2, "relation": "eq"}
    only_destination = _logs(client, entity="203.0.113.7", entity_role="destination")
    assert only_destination["count"] == 1
    assert only_destination["logs"][0]["_raw"]["destination"]["ip"] == "203.0.113.7"


def test_the_logs_route_answers_400_for_a_bad_entity(client) -> None:
    for params in ({"entity": "alice"}, {"entity": "x", "entity_kind": "nope"},
                   {"entity_kind": "ip"}, {"entity": "web01", "entity_kind": "host", "entity_role": "source"}):
        r = client.get("/api/logs", params=params)
        assert r.status_code == 400, (params, r.text)


def test_a_route_without_an_entity_is_unchanged(client) -> None:
    es = _es(client)
    es.add_log(INDEX, _doc(source={"ip": "203.0.113.7"}))
    _add_source(client, "ecs", INDEX)
    body = _logs(client)
    assert "filters" not in body and "matched" not in body
