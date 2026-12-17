"""Review of the Round 20 integration (BS-1, CX-2, DEMO-2, DEMO-9): the seeded Demo's chat tells
alerts from event logs on the questions that name no indicator.

The Demo planner plays the model, so the operator sees the feature through it. A count or a
breakdown that names alerts (or event logs) filters by that record kind (R20-D4); "by kind" and
"alerts versus event logs" split the records by kind; an alert count about one user or host is the
same count as for an address (ruling LOGS1-R9 (2)); "alerts for host X" reads the logs, never a case
search; a case question that names where cases were opened from filters (or groups) by origin.
DEMO-9: an alert's rule is the detection's name, never the module that logged it (``event.module``,
the default rule field), as the Logs explorer names it.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
import pytest_asyncio

import app.llm.providers as providers
from app.agents.chat_tools.registry import catalogue_grant_pairs
from app.engine.demo_chat import plan_turn
from app.models import ChatRequest, ChatResponse
from tests.test_chat_tools_support import build_demo_state
from tests.test_demo_chat_planner import prompt, tools_of


def _plan(question: str) -> list[tuple[str, dict[str, Any]]]:
    return tools_of(plan_turn(prompt(question)))


def _one(question: str, tool: str) -> dict[str, Any]:
    (inp,) = [inp for name, inp in _plan(question) if name == tool]
    return inp


# --------------------------------------------------------------------------- #
# The plans (pure)
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("question, kind", [
    ("How many alerts were there in the last 7 days?", "alert"),
    ("How many alerts did we get today?", "alert"),
    ("Show alerts by severity for the last 3 days", "alert"),
    ("Which hosts raised the most alerts this week?", "alert"),
    ("Any suspicious alerts in the last 3 days?", "alert"),
    ("Show me the alert trend this week", "alert"),
    ("How many event logs came in today?", "event"),
])
def test_a_count_that_names_a_kind_filters_by_it(question: str, kind: str) -> None:
    assert _one(question, "log_stats")["record_kind"] == kind


@pytest.mark.parametrize("question", [
    "How many events came in today?", "Which hosts generated the most events this week?",
    "Any suspicious activity in the last 3 days?",
])
def test_a_count_that_names_no_kind_filters_none(question: str) -> None:
    assert "record_kind" not in _one(question, "log_stats")


@pytest.mark.parametrize("question", [
    "Count log records by record kind over the last 7 days",
    "Alerts versus event logs over the last 7 days",
    "How many alerts and how many event logs this week?",
    # NP-6: "events" names the other kind as well as "event logs" does when alerts are named too.
    "How many alerts versus events this week?",
    "How many events versus alerts this week?",
    "How many alerts and events this week?",
    "Alerts vs events in the last 7 days",
])
def test_a_split_by_kind_groups_by_record_kind(question: str) -> None:
    inp = _one(question, "log_stats")
    assert inp["group_by"] == ["record_kind"] and "record_kind" not in inp


def test_events_alone_still_count_every_record() -> None:
    """NP-6: a bare "events" is not a kind (``_KIND_EVENT_RE``), so only a question that names both
    alerts and events asks for the split."""
    inp = _one("Count events by host", "log_stats")
    assert inp["group_by"] == ["host"] and "record_kind" not in inp


# --------------------------------------------------------------------------- #
# NP-1: the phrasings the review added never take an indicator from the hunt
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("question, value, kind, record_kind", [
    ("Show me alerts for 198.51.100.42", "198.51.100.42", "ip", "alert"),
    ("Show alerts for 10.0.0.5", "10.0.0.5", "ip", "alert"),
    ("Show logs from 198.51.100.42", "198.51.100.42", "ip", None),
])
def test_an_address_after_alerts_or_from_is_the_entity_hunt(question: str, value: str, kind: str,
                                                            record_kind: str | None) -> None:
    """The hunt searches the address in any role over 7 days (Round 18) and keeps the kind the
    question names; never a 24-hour search of the source IP field alone."""
    plan = _plan(question)
    assert [name for name, _inp in plan] == ["lookup_indicator", "search_logs", "search_cases"], plan
    search = plan[1][1]
    assert search["entity"] == value and search["entity_kind"] == kind and search["time_from"] == "now-7d"
    assert search.get("record_kind") == record_kind and "ip" not in search


@pytest.mark.parametrize("question, value, kind", [
    ("Show me alerts for evil-domain.com", "evil-domain.com", "domain"),
    ("Show alerts for hash d41d8cd98f00b204e9800998ecf8427e", "d41d8cd98f00b204e9800998ecf8427e", "hash"),
])
def test_another_indicator_after_alerts_is_the_hunt(question: str, value: str, kind: str) -> None:
    plan = _plan(question)
    assert plan[0] == ("lookup_indicator", {"indicator": value, "kind": kind}), plan
    search = dict(plan)["search_logs"]
    assert search["record_kind"] == "alert" and search["time_from"] == "now-7d"
    assert search.get("contains") == value


def test_from_before_a_window_reads_that_window_and_never_searches_the_word() -> None:
    assert _plan("Show alerts for host jumpbox01 from yesterday") == [
        ("search_logs", {"host": "jumpbox01", "window": "yesterday", "record_kind": "alert"})]
    assert _plan("Search logs for mimikatz from yesterday") == [
        ("search_logs", {"contains": "mimikatz", "window": "yesterday"})]
    assert _plan("Show alerts from yesterday") == [("search_logs", {"window": "yesterday", "record_kind": "alert"})]
    assert _plan("Show alerts from the last hour") == [
        ("search_logs", {"time_from": "now-1h", "record_kind": "alert"})]


def test_a_source_name_after_from_is_never_a_text_search() -> None:
    for question in ("Show alerts from Splunk", "Show logs from the web server"):
        assert not [inp for name, inp in _plan(question) if name == "search_logs" and "contains" in inp], question


@pytest.mark.parametrize("question, field, value", [
    ("How many alerts did user pnair trigger in the last 7 days?", "user", "pnair"),
    ("How many alerts did host jumpbox01 trigger in the last 7 days?", "host", "jumpbox01"),
])
def test_an_alert_count_about_a_user_or_host_is_an_alert_count(question: str, field: str, value: str) -> None:
    inp = _one(question, "log_stats")
    assert inp[field] == value and inp["record_kind"] == "alert" and inp["time_from"] == "now-7d"
    assert inp["group_by"] == ["host", "user", "rule"]


def test_alerts_for_a_host_read_the_logs() -> None:
    plan = _plan("Show alerts for host jumpbox01 in the last 7 days")
    assert plan == [("search_logs", {"host": "jumpbox01", "time_from": "now-7d", "record_kind": "alert"})]
    assert _plan("Show event logs from today") == [("search_logs", {"window": "today", "record_kind": "event"})]


def test_a_case_question_filters_or_groups_by_origin() -> None:
    assert _one("How many cases were opened from event logs?", "search_cases")["origin"] == "event"
    assert _one("Which cases were opened from alerts this week?", "search_cases")["origin"] == "alert"
    split = _one("How many open cases were opened from alerts and how many from event logs?", "case_stats")
    assert split["group_by"] == ["origin_role"] and "origin" not in split


# --------------------------------------------------------------------------- #
# The answers (the seeded Demo, the real engine)
# --------------------------------------------------------------------------- #
@pytest_asyncio.fixture
async def demo_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    yield state
    await state.shutdown()


async def _turn(state: Any, question: str) -> ChatResponse:
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(tlsoc=state)), cookies={}, headers={})
    ctx = await state.build_chat_tool_context(request, ChatRequest(message=question), grants=catalogue_grant_pairs())
    return await state.chat_engine.chat(question, state.execution_prefs, tool_context=ctx, origin="user")


async def test_an_alert_count_says_alerts_and_a_split_by_kind_draws_records_by_kind(demo_state) -> None:
    response = await _turn(demo_state, "How many alerts did we get in the last 7 days?")
    lead = response.answer.split("\n")[0]
    assert lead.startswith("**") and " alerts** in the last 7 days" in lead, lead
    assert "record kind" not in response.answer and "records" not in lead
    assert [b.get("title") for b in response.blocks] == ["Alerts by severity (last 7 days)"]
    split = await _turn(demo_state, "Count log records by record kind over the last 7 days")
    assert "; by kind, " in split.answer and " alerts" in split.answer and " events" in split.answer
    assert "`alert`" not in split.answer and "`event`" not in split.answer
    assert [b.get("title") for b in split.blocks] == ["Records by kind (last 7 days)"]
    # CX-3: the Help Center's Severity breakdowns example. The alert question titles its block
    # Alerts by severity; a question that names no kind counts every kind as Records.
    severity = await _turn(demo_state, "Show alerts by severity for the last 3 days")
    assert [b.get("title") for b in severity.blocks] == ["Alerts by severity (last 3 days)"]
    records = await _turn(demo_state, "Show log records by severity for the last 3 days")
    assert [b.get("title") for b in records.blocks] == ["Records by severity (last 3 days)"]


async def test_an_alert_count_and_the_entity_rows_name_the_detection_rule_not_the_module(demo_state) -> None:
    """DEMO-9: the Demo Elasticsearch source's rule field is the default ``event.module``; its
    alerts carry the detection's name, which the answer, its Top rules block and the entity
    profile's Matching records name, as the Logs explorer does."""
    response = await _turn(demo_state, "How many alerts did 198.51.100.42 trigger in the last 7 days?")
    assert "`RDP brute-force attempt`" in response.answer, response.answer
    assert "`system`" not in response.answer
    rules = next(b for b in response.blocks if b.get("title") == "Top rules")
    labels = rules["x"]["values"] if rules.get("type") == "chart" else [r[0] for r in rules["rows"]]
    assert labels and "system" not in labels and "RDP brute-force attempt" in labels
    profile = await _turn(demo_state, "Investigate all logs from 198.51.100.42")
    table = next(b for b in profile.blocks if b.get("title") == "Matching records")
    rule_at = next(i for i, c in enumerate(table["columns"]) if c.get("key") == "rule")
    names = {row[rule_at] for row in table["rows"]}
    assert names and "system" not in names and "RDP brute-force attempt" in names


# --------------------------------------------------------------------------- #
# Leftovers of the review: NP-2 (log rows), NP-3 (the rule sheet drill), NP-4 (level drills)
# --------------------------------------------------------------------------- #
def test_a_chat_log_row_names_the_rule_name_when_its_rule_is_the_module() -> None:
    """NP-2: chat's rows (``browse_row`` over ``log_rows.log_row``, what ``search_logs`` reads)
    name a detection's rule name when the event's rule is its own ``event.module`` value, as the
    Logs explorer and chat's entity rows do; any other rule is kept. The Logs row itself keeps the
    rule identity (a "Rule is" view shows the value it filtered on) and carries the rule name."""
    from app.agents.chat_tools.logs import _matches_buffer, browse_row, raw_value
    from app.engine.log_rows import log_row
    from app.models import RawEvent

    doc = {"event": {"module": "system"}, "rule": {"name": "RDP brute-force attempt"}}
    module = log_row(RawEvent(id="a", source=doc, rule="system", rule_name="RDP brute-force attempt"))
    assert module["rule"] == "system" and module["rule_name"] == "RDP brute-force attempt"
    row = browse_row(module)
    assert row["rule"] == "RDP brute-force attempt" and raw_value(row, "rule") == "RDP brute-force attempt"
    # A rule filter a live-tail ring leaves to chat still matches the module it carries.
    window = SimpleNamespace(start=None, end=None)
    args = SimpleNamespace(ip=None, user=None, host=None, rule="system", severity_gte=None, contains=None)
    row["ts"] = None
    assert _matches_buffer(row, args, window)
    # A rule that is not the module (a suite rule, a source's own rule field) is kept.
    own = browse_row(log_row(RawEvent(id="b", source=doc, rule="demo_rdp_bruteforce",
                                      rule_name="RDP brute-force attempt")))
    assert own["rule"] == "demo_rdp_bruteforce"
    # A module with no rule name has nothing better to show.
    bare = browse_row(log_row(RawEvent(id="c", source={"event": {"module": "system"}}, rule="system")))
    assert bare["rule"] == "system"


async def test_alerts_for_a_host_name_the_detection_rule_not_the_module(demo_state) -> None:
    """NP-2: the newly routed "Show alerts for host jumpbox01" reads ``search_logs`` rows, whose
    Demo Elasticsearch alerts carry the module ``system`` as their rule field value: the answer and
    its Matching alerts table name the detection rule instead."""
    response = await _turn(demo_state, "Show alerts for host jumpbox01 in the last 7 days")
    assert " alerts** match host `jumpbox01`" in response.answer, response.answer
    assert "`system`" not in response.answer and "`RDP brute-force attempt`" in response.answer
    table = next(b for b in response.blocks if b.get("title") == "Matching alerts")
    rule_at = next(i for i, c in enumerate(table["columns"]) if c.get("key") == "rule")
    names = {row[rule_at] for row in table["rows"]}
    assert "system" not in names and "RDP brute-force attempt" in names, names


def test_the_top_rules_drill_opens_a_rule_sheet_that_counts_its_alerts(secrets) -> None:
    """NP-3: a Top rules bar names the detection rule and drills to the rule sheet with that value;
    the sheet (``GET /api/rules/summary``) reads the Demo Elasticsearch source's rule identity
    (its rule field or its rule name field, as a pull source and the Logs explorer do), so it
    counts at least what the bar counted, never 0."""
    from contextlib import asynccontextmanager

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api import routes_rule_summary
    from app.api.routes import router as monolith_router
    from app.api.routes_rule_summary import router as summary_router
    from app.es.fake import InMemoryESClient
    from app.llm.providers import MockProvider
    from app.models import RuleSummary
    from app.state import AppState

    routes_rule_summary.invalidate_summary_views()
    box: dict[str, Any] = {}
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(api: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        api.state.tlsoc = state
        box["state"] = state
        yield
        if state.demo_active:
            await state.disable_demo()
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(monolith_router)
    api.include_router(summary_router)
    with TestClient(api) as client:
        state = box["state"]
        client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337))
        response = client.portal.call(_turn, state, "How many alerts did 198.51.100.42 trigger in the last 7 days?")
        rules = next(b for b in response.blocks if b.get("title") == "Top rules")
        labels = rules["x"]["values"] if rules.get("type") == "chart" else [r[0] for r in rules["rows"]]
        counts = rules["series"][0]["values"] if rules.get("type") == "chart" else [r[1] for r in rules["rows"]]
        at = labels.index("RDP brute-force attempt")
        drill = rules["drill"][at]
        assert drill["page"] == "rule" and drill["opts"]["rule"] == "RDP brute-force attempt", drill
        opts = drill["opts"]
        sheet = client.get("/api/rules/summary", params={"rule": opts["rule"], "window": f"{opts['from']}..{opts['to']}"})
        assert sheet.status_code == 200, sheet.text
        body = RuleSummary.model_validate(sheet.json())
        assert body.alerts.status == "ok", body.alerts
        assert (body.alerts.count or 0) >= counts[at] > 0, (body.alerts, counts[at])


async def test_a_level_drill_opens_the_kind_the_level_counted(demo_state) -> None:
    """NP-4: a level of an alerts breakdown opens the Logs page on that level's alerts
    (``logRole`` alerts, ``@role:alerts``), not on every kind; a breakdown over every kind keeps
    its plain level views. An event-logs breakdown has none: ``@role:events`` also holds records
    whose feed declares no role, so no Logs view would count only what the level counted."""
    alerts = await _turn(demo_state, "How many alerts were there in the last 7 days?")
    levels = next(b for b in alerts.blocks if b.get("severity"))["severity"]["levels"]
    assert levels and all(level["drill"]["page"] == "logs" and level["drill"]["opts"]["logRole"] == "alerts"
                          for level in levels), levels
    records = await _turn(demo_state, "Show log records by severity for the last 3 days")
    levels = next(b for b in records.blocks if b.get("severity"))["severity"]["levels"]
    assert all(level["drill"]["page"] == "logs" and "logRole" not in level["drill"]["opts"] for level in levels)
    events = await _turn(demo_state, "Show event logs by severity for the last 3 days")
    block = next((b for b in events.blocks if b.get("severity")), None)
    assert block is not None, [b.get("title") for b in events.blocks]
    assert all(level.get("drill") is None for level in block["severity"]["levels"])


def test_a_level_drill_carries_the_entity_and_the_alert_kind() -> None:
    """NP-4: a level of an entity's breakdown opens the Logs view of that entity, and of an alert
    count the alerts role (the population the level counted); an event or undeclared count, and a
    ``where`` condition, which no Logs link carries, leave no view."""
    from datetime import datetime, timedelta, timezone

    from app.agents.chat_tools.common import (
        LOGS_UNEXPRESSIBLE_FILTERS,
        Window,
        entity_log_opts,
        logs_kind_opts,
        severity_drill,
    )
    from app.agents.chat_tools.logs import LogStatsInput

    end = datetime(2026, 12, 10, tzinfo=timezone.utc)
    start = end - timedelta(days=7)
    window = Window(time_from=start.isoformat(), time_to=end.isoformat(), start=start, end=end, hours=168,
                    label="last 7 days", source="tool")
    entity = entity_log_opts(LogStatsInput(entity="198.51.100.42", entity_kind="ip"))
    assert entity == {"logEntity": "198.51.100.42", "logEntityKind": "ip"}
    drill = severity_drill("high", window, entity=entity)
    assert drill is not None and drill["opts"]["logEntity"] == "198.51.100.42", drill
    assert drill["opts"]["severity"] == "high" and drill["opts"]["logEntityKind"] == "ip"
    assert "logRole" not in drill["opts"]
    assert severity_drill("high", window, record_kind="alert")["opts"]["logRole"] == "alerts"
    assert severity_drill("high", window, record_kind="event") is None
    assert severity_drill("high", window, record_kind="undeclared") is None
    assert entity_log_opts(LogStatsInput()) == {}
    # INT-R11: the kind is judged by itself, alerts expressible and the other kinds not.
    assert "where" in LOGS_UNEXPRESSIBLE_FILTERS and "record_kind" not in LOGS_UNEXPRESSIBLE_FILTERS
    assert logs_kind_opts("alert") == {"logRole": "alerts"}
    assert logs_kind_opts(None) == logs_kind_opts("any") == {}
    assert logs_kind_opts("event") is None and logs_kind_opts("undeclared") is None
    assert logs_kind_opts("alerts") is None and logs_kind_opts(1) is None
