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
])
def test_a_split_by_kind_groups_by_record_kind(question: str) -> None:
    inp = _one(question, "log_stats")
    assert inp["group_by"] == ["record_kind"] and "record_kind" not in inp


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
