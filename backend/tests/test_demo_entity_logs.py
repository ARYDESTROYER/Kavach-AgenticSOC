"""Round 18 LOGQ part 2: the Demo Elasticsearch source and the Demo planner's entity
log questions (LOGQ SPEC §9, DECISIONS item 14).

* The Demo Elasticsearch source is the REAL ``ElasticConnector`` over the in-memory
  client, seeded from the storylines in their ECS roles: the C2 address is the
  destination of appsrv02's beacons, the source of an inbound scan, the client of two
  web requests and only in ``related.ip`` of the DNS answer that resolved the C2 domain.
* It is listed, browsed and read like any Demo source, never polled into cases, and
  "View event" reads one of its documents by index and id.
* The Demo planner sends "investigate all logs from / everything about / show raw events
  for <value>" and back references ("this IP") to ``investigate_entity``, and a
  follow-up such as "which hosts did it touch" to ``log_stats`` with the entity.
"""

from __future__ import annotations

from typing import Any

import pytest
import pytest_asyncio

import app.llm.providers as providers
from app.agents.chat_protocol import PriorExchange
from app.agents.chat_tools.registry import build_toolbox
from app.config import Preferences
from app.connectors.base import StructuredQuery
from app.connectors.elastic import ElasticConnector, LogFilterQuery
from app.connectors.entity_fields import EntityMatch
from app.engine.demo_chat import PriorCall, PromptView, classify
from app.engine.demo_elastic import DEMO_ELASTIC_SOURCE_ID, DemoElasticSource
from tests.test_chat_tools_support import build_demo_state, demo_context
from tests.test_demo_chat_e2e import _prior, _tool_steps, _turn

C2 = "198.51.100.77"


@pytest_asyncio.fixture
async def demo_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    yield state
    await state.shutdown()


# --------------------------------------------------------------------------- #
# The source itself.
# --------------------------------------------------------------------------- #
def _docs_holding(source: DemoElasticSource, value: str) -> list[dict[str, Any]]:
    return [doc for docs in source.client.docs.values() for doc in docs.values()
            if value in (doc.get("related") or {}).get("ip", [])]


def test_the_seed_is_deterministic_and_carries_ecs_roles() -> None:
    a, b = DemoElasticSource(1337, now_millis=1_800_000_000_000), DemoElasticSource(1337, now_millis=1_800_000_000_000)
    assert a.client.docs == b.client.docs and a.events_total == b.events_total > 150
    held = _docs_holding(a, C2)
    beacons = [d for d in held if (d.get("rule") or {}).get("name") == "C2 beacon (regular interval)"]
    assert len(beacons) == 6
    # The C2 address is where appsrv02's beacons went: destination, never source.
    assert all(d["destination"]["ip"] == C2 and d["host"]["name"] == "appsrv02" for d in beacons)
    assert all(d["source"]["ip"] != C2 for d in beacons)
    inbound = [d for d in held if (d.get("source") or {}).get("ip") == C2]
    assert inbound and any((d.get("client") or {}).get("ip") == C2 for d in inbound)
    related_only = [d for d in held if C2 not in {(d.get(k) or {}).get("ip") for k in ("source", "destination",
                                                                                       "client", "server")}]
    assert related_only and related_only[0]["dns"]["question"]["name"] == "updates-win-sync.example"
    # Every index is a daily index under the source's data view.
    assert all(name.startswith("logs-demo-ecs-") for name in a.client.docs)


async def test_the_real_connector_finds_every_role_of_the_c2_address() -> None:
    source = DemoElasticSource(1337)
    assert isinstance(source.connector, ElasticConnector)
    query = LogFilterQuery(entity_any=EntityMatch(kind="ip", value=C2), time_from="now-7d", time_to="now", size=200)
    result = await source.connector.search(Preferences(), query)
    assert result.total == len(_docs_holding(source, C2)) == 12
    # The rendering is the real Query DSL over the ECS role fields, typed by _field_caps.
    rendering = result.rendering
    assert rendering is not None and rendering.language == "kuery"
    assert "destination.ip" in rendering.query and "related.ip" in rendering.query
    assert isinstance(getattr(rendering, "dsl", None), dict)
    # Round 19 (EVT SPEC 6, re-pinned): the corpus spans 14 days, so a 7-day read counts
    # the documents of the last 7 days, not every document.
    from app.utils import millis_to_iso_utc, now_utc, to_millis

    now = to_millis(now_utc())
    week = now - 7 * 86_400_000
    plain = await source.connector.search(
        Preferences(), StructuredQuery(time_from=millis_to_iso_utc(week), time_to=millis_to_iso_utc(now), size=5))
    assert plain.total == source.count_since(week)


# --------------------------------------------------------------------------- #
# In the Demo stack.
# --------------------------------------------------------------------------- #
async def test_the_demo_lists_and_browses_the_elasticsearch_source(demo_state) -> None:
    overlay = demo_state.demo_sources_overlay()
    assert overlay[0]["id"] == DEMO_ELASTIC_SOURCE_ID and overlay[0]["source_type"] == "elasticsearch"
    assert isinstance(demo_state.demo_source_connector(DEMO_ELASTIC_SOURCE_ID), ElasticConnector)
    health = {row["source_id"]: row for row in demo_state.demo_source_health_overlay()}
    assert health[DEMO_ELASTIC_SOURCE_ID]["kind"] == "pull"
    assert health[DEMO_ELASTIC_SOURCE_ID]["healthy"] is True


async def test_investigate_entity_reads_the_demo_store_natively(demo_state) -> None:
    box = build_toolbox(demo_context(demo_state))
    out = await box.execute("investigate_entity", {"value": C2, "source_id": DEMO_ELASTIC_SOURCE_ID})
    assert out.ok, out.error
    obs = out.observation
    assert obs["total"] == 12 and obs["total_is_lower_bound"] is False
    assert obs["matched_as"]["Destination"] == 6
    assert {"Source", "Client", "Related only"} <= set(obs["matched_as"])
    assert {row["value"] for row in obs["top"]["host"]} >= {"appsrv02"}
    kinds = [a.kind for a in out.artifacts]
    assert kinds[0] == "entity" and "table" in kinds and "query" in kinds
    query = next(a for a in out.artifacts if a.kind == "query")
    assert query.data.get("dsl") and query.data.get("source_id") == DEMO_ELASTIC_SOURCE_ID
    table = next(a for a in out.artifacts if a.kind == "table")
    refs = [r for r in table.data.get("event_refs") or [] if r]
    assert refs and all(r["source_id"] == DEMO_ELASTIC_SOURCE_ID and r["index"].startswith("logs-demo-ecs-")
                        for r in refs)


async def test_a_demo_fan_out_names_every_row_and_shows_only_queries_that_searched(demo_state) -> None:
    # Integration review (LIVE-2, LIVE-3, LIVE-5): across every Demo source, each row
    # names its source and can be opened with View event; only a source whose native
    # clause searched the value shows a query block (the Demo adapters match it here in
    # their newest events); the counterparts leave the searched addresses out.
    import ipaddress

    from app.api.routes_log_event import _demo_event

    net = "198.51.100.0/24"
    box = build_toolbox(demo_context(demo_state))
    out = await box.execute("investigate_entity", {"value": net})
    assert out.ok, out.error
    table = next(a for a in out.artifacts if a.kind == "table")
    keys = [c["key"] for c in table.data["columns"]]
    sources = {row[keys.index("source")] for row in table.data["rows"]}
    assert "" not in sources and {"Elasticsearch (ECS logs)", "Splunk Enterprise Security (HEC)"} <= sources
    refs = table.data["event_refs"]
    assert len(refs) == len(table.data["rows"]) and all(refs)
    adapter = next(r for r in refs if r["source_id"] != DEMO_ELASTIC_SOURCE_ID)
    view = await _demo_event(demo_state, adapter["source_id"], adapter["id"], adapter.get("index"))
    assert view.available is True and view.id == adapter["id"]
    queries = [a for a in out.artifacts if a.kind == "query"]
    assert [q.data["source_id"] for q in queries] == [DEMO_ELASTIC_SOURCE_ID]
    inside = ipaddress.ip_network(net)

    def _inside(value: str) -> bool:
        try:
            return ipaddress.ip_address(value) in inside
        except ValueError:
            return False

    for group in ("dest_ip", "src_ip_any"):
        assert not any(_inside(d["value"]) for d in out.observation["top"].get(group, []))
    for chart in (a for a in out.artifacts if a.kind == "categories"):
        if chart.title in ("Top destination IPs", "Top source IPs (ECS)"):
            assert not any(_inside(label) for label in chart.data["labels"])

    searched = await box.execute("search_logs", {"entity": net})
    assert searched.ok, searched.error
    assert [a.data["source_id"] for a in searched.artifacts if a.kind == "query"] == [DEMO_ELASTIC_SOURCE_ID]


async def test_view_event_reads_a_demo_document_by_index_and_id(demo_state) -> None:
    from app.api.routes_log_event import _demo_event

    source = demo_state._demo.elastic  # noqa: SLF001
    index, doc_id = next((name, did) for name, docs in source.client.docs.items() for did in docs)
    view = await _demo_event(demo_state, DEMO_ELASTIC_SOURCE_ID, doc_id, index)
    assert view.available is True and view.index == index and view.raw.get("@timestamp")
    missing = await _demo_event(demo_state, DEMO_ELASTIC_SOURCE_ID, "no-such-event", index)
    assert missing.available is False and missing.reason == "not_found"


# --------------------------------------------------------------------------- #
# The Demo planner.
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(("question", "entity", "raw"), [
    ("Investigate all logs from 198.51.100.77", ("ip", C2), False),
    ("investigate every event involving user pnair", ("user", "pnair"), False),
    ("Investigate everything about appsrv02", ("host", "appsrv02"), False),
    ("Show me the raw events for 203.0.113.77", ("ip", "203.0.113.77"), True),
    ("All logs from updates-win-sync.example in the last 30 days", ("domain", "updates-win-sync.example"), False),
])
def test_entity_log_requests_route_to_investigate_entity(question: str, entity: tuple[str, str], raw: bool) -> None:
    ask = classify(question)
    assert ask.intent == "entity_logs" and ask.entity == entity
    assert (ask.view == "table") is raw


def test_everything_about_a_named_kind_keeps_the_in_depth_plan() -> None:
    assert classify("Investigate everything about host dc01").intent == "deep"
    assert classify("Investigate everything about 203.0.113.42").intent == "deep"


def test_back_references_and_touch_follow_ups_resolve_from_the_transcript() -> None:
    view = PromptView(prior_calls=[PriorCall(key="m1", tool="investigate_entity",
                                             args=(("value", C2), ("kind", "ip")))])
    raw = classify("show the raw events for this IP", view)
    assert (raw.intent, raw.entity, raw.view) == ("entity_logs", ("ip", C2), "table")
    touched = classify("which hosts did it touch", view)
    assert (touched.intent, touched.entity, touched.groups) == ("entity_touch", ("ip", C2), ("host",))
    both = classify("Which users and hosts did it touch?", view)
    assert both.groups == ("user", "host")
    assert classify("who did it talk to?", view).groups == ("dest_ip", "domain", "dest_port")
    # "this host" finds no host in the transcript: not an entity request.
    assert classify("show the raw events for this host", view).intent != "entity_logs"
    # Without an earlier entity a touch question is not planned as one.
    assert classify("which hosts did it touch").intent != "entity_touch"


async def test_the_demo_conversation_end_to_end(demo_state) -> None:
    questions = ["Investigate all logs from 198.51.100.77", "which hosts did it touch",
                 "show the raw events for this IP", "Investigate everything about appsrv02"]
    prior: list[PriorExchange] = []
    responses = []
    for index, question in enumerate(questions):
        response = await _turn(demo_state, question, origin="user", prior=list(prior))
        responses.append(response)
        prior.append(_prior(question, response, index))
    first, touched, raw, host = responses

    (step,) = _tool_steps(first)
    assert (step.tool, step.status) == ("investigate_entity", "ok")
    assert "hold the IP `198.51.100.77`" in first.answer and "Destination in 6" in first.answer
    types = [b["type"] for b in first.blocks]
    assert types[0] == "entity" and "table" in types and "query" in types
    query = next(b for b in first.blocks if b["type"] == "query" and b.get("source_id") == DEMO_ELASTIC_SOURCE_ID)
    assert query["dsl"].lstrip().startswith("{") and query["open_in"]["opts"]["logEntity"] == C2
    # Open in Logs opens the window the lookup counted: the entity default of 7 days.
    from datetime import datetime

    opts = query["open_in"]["opts"]
    span = datetime.fromisoformat(opts["to"].replace("Z", "+00:00")) - datetime.fromisoformat(
        opts["from"].replace("Z", "+00:00"))
    assert abs(span.total_seconds() - 7 * 86_400) < 120
    table = next(b for b in first.blocks if b["type"] == "table")
    assert any(ref and ref["source_id"] == DEMO_ELASTIC_SOURCE_ID for ref in table["event_refs"])

    (touch_step,) = _tool_steps(touched)
    assert touch_step.tool == "log_stats" and touch_step.params["entity"] == C2
    assert "`appsrv02`" in touched.answer

    (raw_step,) = _tool_steps(raw)
    assert raw_step.tool == "investigate_entity" and raw_step.params["value"] == C2
    assert [b["type"] for b in raw.blocks][:2] == ["entity", "table"]

    (host_step,) = _tool_steps(host)
    assert host_step.tool == "investigate_entity" and host_step.params["kind"] == "host"
    assert "hold the host `appsrv02`" in host.answer
