"""Round 20 (LOGS part 2, CHATUI requests 4 and 5, Q9): the record kinds as blocks.

* Request 4: ``log_stats`` with ``group_by: record_kind`` draws "Records by kind": the code-built
  words Alert, Event and Undeclared in that fixed order (``ordered``), the dimension "Record kind",
  labels that are not log values.
* Request 5: ``investigate_entity`` draws the same block from the counts by kind its profile
  already computed, when the matched records hold more than one kind (never under a kind filter),
  after the counterparts; the Demo's entity answer shows it.
* Q9 (decided): the entity profile's count is "Records" and its table "Matching records" in every
  case, since it counts alerts as well as event logs.
"""

from __future__ import annotations

import re
from typing import Any

import pytest
import pytest_asyncio

import app.llm.providers as providers
from app.agents.chat_tools.logs import (
    GROUP_TITLES,
    RECORD_KIND_DIMENSION,
    record_kind_categories,
    record_kind_pairs,
)
from tests.test_chat_logs_record_kind import IP, MIXED, NO_ROLES, _fresh, _run  # noqa: F401
from tests.test_chat_tools_support import build_demo_state
from tests.test_demo_chat_e2e import _turn

C2 = "198.51.100.77"


def _by_kind(out: Any) -> list[Any]:
    return [a for a in out.artifacts if a.kind == "categories" and a.title == "Records by kind"]


# --------------------------------------------------------------------------- #
# The pure builders
# --------------------------------------------------------------------------- #
def test_kind_pairs_keep_the_fixed_order_and_drop_zeros_and_strangers() -> None:
    assert record_kind_pairs([("undeclared", 4), ("event", 2), ("alert", 1)]) == [
        ("alert", 1), ("event", 2), ("undeclared", 4)]
    assert record_kind_pairs({"event": 0, "alert": 3, "incident": 9}) == [("alert", 3)]
    assert record_kind_pairs([]) == [] and record_kind_pairs(None) == []


def test_the_categories_block_is_code_worded_and_ordered() -> None:
    art = record_kind_categories({"event": 5, "alert": 2}, artifact_id="a3", basis="exact", window="last 7 days")
    assert art is not None
    assert art.title == GROUP_TITLES["record_kind"] == "Records by kind" and art.title_trusted
    assert art.data["labels"] == ["Alert", "Event"] and art.data["values"] == [2, 5]
    assert art.data["ordered"] is True and art.data["dimension"] == RECORD_KIND_DIMENSION == "Record kind"
    assert art.data["other"] == 0 and art.untrusted_labels is False
    assert art.basis == "exact" and art.window == "last 7 days"
    assert record_kind_categories({}, artifact_id="a1", basis=None, window=None) is None


# --------------------------------------------------------------------------- #
# Request 4: log_stats
# --------------------------------------------------------------------------- #
async def test_log_stats_by_record_kind_draws_records_by_kind() -> None:
    out, _sent, _ = await _run("log_stats", {"group_by": ["record_kind"]})
    assert out.status == "ok"
    (block,) = _by_kind(out)
    assert block.data["labels"] == ["Alert", "Event", "Undeclared"]
    assert block.data["values"] == [1, 2, 1]
    assert block.data["ordered"] is True and block.data["dimension"] == "Record kind"
    assert block.untrusted_labels is False and block.data["other"] == 0


async def test_log_stats_by_another_field_keeps_its_own_block() -> None:
    out, _sent, _ = await _run("log_stats", {"group_by": ["host"]})
    assert out.status == "ok" and not _by_kind(out)


# --------------------------------------------------------------------------- #
# Request 5 and Q9: investigate_entity
# --------------------------------------------------------------------------- #
async def test_the_entity_profile_draws_records_by_kind_after_the_counterparts() -> None:
    out, _sent, _ = await _run("investigate_entity", {"value": IP})
    assert out.status == "ok"
    (block,) = _by_kind(out)
    assert block.data["labels"] == ["Alert", "Event", "Undeclared"] and block.data["values"] == [1, 2, 1]
    assert block.basis == "exact" and block.data["ordered"] is True
    categories = [a for a in out.artifacts if a.kind == "categories"]
    assert categories[-1] is block


@pytest.mark.parametrize("inp,config", [
    ({"value": IP, "record_kind": "alert"}, MIXED),
    ({"value": IP, "record_kind": "event"}, MIXED),
    ({"value": IP}, NO_ROLES),
])
async def test_one_kind_or_a_kind_filter_draws_no_kind_block(inp: dict[str, Any], config: dict[str, Any]) -> None:
    out, _sent, _ = await _run("investigate_entity", inp, config=config)
    assert out.status == "ok" and not _by_kind(out)


@pytest.mark.parametrize("inp,config", [
    ({"value": IP}, MIXED),
    ({"value": IP, "record_kind": "alert"}, MIXED),
    ({"value": IP, "record_kind": "event"}, MIXED),
    ({"value": IP}, NO_ROLES),
])
async def test_the_profile_counts_records_in_every_case(inp: dict[str, Any], config: dict[str, Any]) -> None:
    out, _sent, _ = await _run("investigate_entity", inp, config=config)
    entity = next(a for a in out.artifacts if a.kind == "entity")
    assert entity.data["counts"][0]["label"] == "Records"
    table = next(a for a in out.artifacts if a.kind == "table")
    assert table.title == "Matching records"


# --------------------------------------------------------------------------- #
# The Demo's entity answer
# --------------------------------------------------------------------------- #
@pytest_asyncio.fixture
async def demo_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    yield state
    await state.shutdown()


async def test_the_demo_entity_answer_shows_records_by_kind(demo_state) -> None:
    response = await _turn(demo_state, f"Investigate all logs from {C2}", origin="user", prior=[])
    titles = [(b["type"], b.get("title")) for b in response.blocks]
    assert titles[0] == ("entity", "Entity")
    assert ("chart", "Records by kind") in titles
    kinds = next(b for b in response.blocks if b.get("title") == "Records by kind")
    assert kinds["x"]["values"] == ["Alert", "Event"] and kinds["x"]["label"] == "Record kind"
    assert kinds["series"][0]["values"] == [9, 3]
    assert ("table", "Matching records") in titles
    # The counterparts are still the counterparts: no block is drawn twice.
    assert len(titles) == len(set(titles))
    # The counts by kind cover all 12 records here, so no caption says otherwise.
    assert "Counted in" not in (kinds.get("caption") or "")


async def test_counts_by_kind_that_cover_fewer_records_say_so(demo_state) -> None:
    """Records 36 beside "Records by kind" of 16: the block's caption says how many records the
    kinds were counted in, so the two figures never read as one total (review LOGS2-X10)."""
    response = await _turn(demo_state, "Investigate all logs for user pnair", origin="user", prior=[])
    entity = next(b for b in response.blocks if b.get("type") == "entity")
    records = int(entity["counts"][0]["value"])
    kinds = next(b for b in response.blocks if b.get("title") == "Records by kind")
    counted = sum(kinds["series"][0]["values"])
    assert counted < records
    assert kinds["caption"].startswith(f"Counted in {counted} of the {records} records")


# --------------------------------------------------------------------------- #
# Ruling LOGS1-R9 (2): the Demo counts alerts with log_stats
# --------------------------------------------------------------------------- #
def test_the_demo_planner_counts_alerts_with_log_stats() -> None:
    from app.engine.demo_chat import plan_turn

    from tests.test_demo_chat_planner import prompt, tools_of

    calls = [(name, inp) for name, inp in tools_of(plan_turn(prompt("How many alerts did 10.0.0.5 trigger yesterday?")))
             if name in ("search_logs", "log_stats", "investigate_entity")]
    assert [name for name, _inp in calls] == ["log_stats"]
    inp = calls[0][1]
    assert inp["record_kind"] == "alert" and inp["entity"] == "10.0.0.5" and inp["window"] == "yesterday"
    assert inp["group_by"] == ["host", "user", "rule"]
    # A search for alerts, and an investigation, stay as they were.
    shown = [name for name, _inp in tools_of(plan_turn(prompt("Show me alerts for 10.0.0.5")))]
    assert "search_logs" in shown and "log_stats" not in shown


async def test_the_demo_alert_count_keeps_its_words(demo_state) -> None:
    from tests.test_demo_chat_e2e import _tool_steps

    response = await _turn(demo_state, f"How many alerts did {C2} trigger in the last 7 days?", origin="user", prior=[])
    steps = {step.tool: step for step in _tool_steps(response)}
    assert set(steps) >= {"lookup_indicator", "log_stats", "search_cases"} and "search_logs" not in steps
    assert steps["log_stats"].params["record_kind"] == "alert"
    assert f"**9 alerts** match `{C2}` in the last 7 days" in response.answer
    assert "They involve hosts `appsrv02`" in response.answer


# --------------------------------------------------------------------------- #
# CHATUI review X6 (owner LOGS, done at the integration): a count that spans record kinds
# says "records"; "events" only where every counted record is an event.
# --------------------------------------------------------------------------- #
def test_the_counted_noun_says_records_unless_one_kind_is_certain() -> None:
    from app.agents.chat_tools.logs import observation_noun

    exact = {"total": 3, "total_is_lower_bound": False, "record_kinds_basis": "exact"}
    assert observation_noun({**exact, "record_kinds": {"alert": 1, "event": 2}}) == "records"
    assert observation_noun({**exact, "record_kinds": {"event": 3}}) == "events"
    assert observation_noun({**exact, "record_kinds": {"alert": 3}}) == "alerts"
    assert observation_noun({**exact, "record_kinds": {"undeclared": 3}}) == "records"
    # Kinds counted in the rows read cover the total here, so they are certain; counts short
    # of the total say nothing certain about the rest.
    assert observation_noun({**exact, "record_kinds": {"event": 3}, "record_kinds_basis": "rows"}) == "events"
    assert observation_noun({**exact, "record_kinds": {"event": 2}, "record_kinds_basis": "rows"}) == "records"
    assert observation_noun({**exact, "record_kinds": {"event": 2}}) == "records"
    # No kind counted at all: never called events.
    assert observation_noun({"total": 3, "total_is_lower_bound": False}) == "records"
    assert observation_noun({**exact, "record_kinds": {"event": 3}, "total_is_lower_bound": True}) == "records"
    assert observation_noun({"total": 0}) == "records"
    # A kind filter names its own kind.
    assert observation_noun({"record_kind": "alert", "total": 9}) == "alerts"
    assert observation_noun({"record_kind": "event", "total": 9}) == "events"
    assert observation_noun({"record_kind": "undeclared", "total": 9}) == "records"


def test_a_count_phrase_is_singular_for_exactly_one() -> None:
    from app.agents.chat_tools.logs import count_phrase

    assert count_phrase(1, "alerts") == "1 alert"
    assert count_phrase(12, "records") == "12 records"
    assert count_phrase(10_000, "events", exact=False) == "at least 10,000 events"


async def test_the_entity_step_and_timeline_say_records_across_kinds() -> None:
    out, _sent, _ = await _run("investigate_entity", {"value": IP})
    assert out.summary.startswith("4 records matched the IP")
    titles = [a.title for a in out.artifacts]
    assert "Events over time by role" not in titles
    timeline = [t for t in titles if t and t.endswith("over time by role")]
    assert timeline in ([], ["Records over time by role"])


@pytest.mark.parametrize("kind,start", [("alert", "1 alert matched"), ("event", "2 events matched"),
                                        ("undeclared", "1 record matched")])
async def test_a_kind_filtered_entity_step_names_its_kind(kind: str, start: str) -> None:
    out, _sent, _ = await _run("investigate_entity", {"value": IP, "record_kind": kind})
    assert out.summary.startswith(start), out.summary


async def test_the_log_tools_say_records_across_kinds() -> None:
    out, _sent, _ = await _run("search_logs", {"entity": IP})
    assert out.summary.startswith("4 records matched")
    out, _sent, _ = await _run("search_logs", {"entity": IP, "record_kind": "event"})
    assert out.summary.startswith("2 events matched")
    out, _sent, _ = await _run("log_stats", {"group_by": ["record_kind"]})
    assert out.summary.startswith("4 records ")


async def test_the_demo_entity_answer_counts_records_not_events(demo_state) -> None:
    response = await _turn(demo_state, f"Investigate all logs from {C2}", origin="user", prior=[])
    assert response.answer.startswith("**12 records** hold the IP")
    assert "leads with" in response.answer and " events" not in response.answer
    assert "one record can hold it" in response.answer
    step = next(s for s in response.steps if s.tool == "investigate_entity")
    assert step.summary.startswith("12 records matched the IP")
    titles = [b.get("title") for b in response.blocks]
    assert "Records over time by role" in titles and "Events over time by role" not in titles


# --------------------------------------------------------------------------- #
# Review of the integration, F1: the comparison, the severity breakdown and the other titles
# that name what a count holds follow the same rule as the step summary.
# --------------------------------------------------------------------------- #
def test_a_counted_title_names_the_counted_noun() -> None:
    from app.agents.chat_tools.logs import group_title

    assert group_title("severity", "records") == "Records by severity"
    assert group_title("severity", "alerts") == "Alerts by severity"
    assert group_title("outcome", "events") == "Events by outcome"
    assert group_title("category", "records") == "Records by category"
    # A title that does not name the count keeps its fixed words.
    assert group_title("host", "alerts") == "Top hosts" and group_title("record_kind", "events") == "Records by kind"
    # The fixed default never calls a count that may span kinds events.
    assert not any(t.startswith("Events") for t in GROUP_TITLES.values())


def _severity_block(out: Any) -> Any:
    return next(a for a in out.artifacts if a.kind == "categories" and a.data.get("kind") == "severity")


@pytest.mark.parametrize("inp,title,subject,column", [
    ({}, "Records by severity", "records", "Records"),
    ({"record_kind": "alert"}, "Alerts by severity", "alerts", "Alerts"),
    ({"record_kind": "event"}, "Events by severity", "events", "Events"),
    ({"record_kind": "undeclared"}, "Records by severity", "records", "Records"),
])
async def test_a_severity_breakdown_names_what_its_levels_count(
        inp: dict[str, Any], title: str, subject: str, column: str) -> None:
    from app.agents import blocks as B

    out, _sent, _ = await _run("log_stats", {"group_by": ["severity"], **inp})
    assert out.status == "ok"
    sev = _severity_block(out)
    assert sev.title == title and sev.data["subject"] == subject
    table = B.to_blocks(sev, B.MaterialiseOptions(block_id="b1"))[0]
    assert table["columns"][1]["label"] == column and table["severity"]["subject"] == subject
    assert out.summary.split(" ", 2)[1] in (subject, subject[:-1])


@pytest.mark.parametrize("inp,title,row", [
    ({}, "Records compared", "Matching records"),
    ({"record_kind": "alert"}, "Alerts compared", "Matching alerts"),
    ({"record_kind": "event"}, "Events compared", "Matching events"),
])
async def test_a_comparison_names_what_every_period_counts(inp: dict[str, Any], title: str, row: str) -> None:
    out, _sent, _ = await _run("log_stats", {"group_by": ["host"], "window": "now-7d",
                                              "compare": "previous_period", **inp})
    assert out.status == "ok"
    total = next(a for a in out.artifacts if a.kind == "comparison" and a.title != "Top values compared")
    assert total.title == title and total.data["rows"][0]["label"] == row
    assert out.observation["comparison"]["events"]["rows"][0]["label"] == row


async def test_an_outcome_count_names_its_noun() -> None:
    out, _sent, _ = await _run("log_stats", {"group_by": ["outcome"]})
    assert [a.title for a in out.artifacts if a.kind == "categories"] == ["Records by outcome"]
    out, _sent, _ = await _run("log_stats", {"group_by": ["outcome"], "record_kind": "event"})
    assert [a.title for a in out.artifacts if a.kind == "categories"] == ["Events by outcome"]


def test_the_log_count_step_counts_records() -> None:
    from app.agents.chat_tools.logs import LogStatsTool

    assert LogStatsTool.label == "Counted log records" and LogStatsTool.running_label == "Counting log records"


def _says_events(response: Any) -> list[str]:
    """Every block title, series, column and comparison row label that says events."""
    found: list[str] = []
    for block in response.blocks:
        words = [block.get("title") or ""]
        words += [c.get("label") or "" for c in block.get("columns") or [] if isinstance(c, dict)]
        words += [s.get("label") or "" for s in block.get("series") or [] if isinstance(s, dict)]
        words += [str(r.get("label") or "") for r in block.get("rows") or [] if isinstance(r, dict)]
        words += [str(i.get("label") or "") for i in block.get("items") or [] if isinstance(i, dict)]
        found += [w for w in words if re.search(r"\bevents?\b", w, re.IGNORECASE)]
    return found


async def test_the_demo_compare_answer_counts_records_in_prose_and_blocks(demo_state) -> None:
    response = await _turn(demo_state, "Compare log volume this week with last week", origin="user", prior=[])
    assert re.match(r"\*\*[\d,]+ records\*\* this week", response.answer), response.answer[:120]
    assert "- Matching records: **" in response.answer and "Matching events" not in response.answer
    titles = [b.get("title") for b in response.blocks]
    assert "Records compared" in titles and "Events compared" not in titles
    assert not _says_events(response)
    step = next(s for s in response.steps if s.tool == "log_stats")
    assert step.label == "Counted log records" and re.match(r"[\d,]+ records across", step.summary)


async def test_the_demo_severity_answer_counts_records_in_prose_and_blocks(demo_state) -> None:
    response = await _turn(demo_state, "Show log events by severity this week", origin="user", prior=[])
    assert re.match(r"\*\*[\d,]+ records\*\* this week", response.answer), response.answer[:120]
    assert re.search(r"leads with [\d,]+ records", response.answer)
    table = next(b for b in response.blocks if b.get("type") == "table")
    assert table["title"].startswith("Records by severity (")
    assert table["columns"][1]["label"] == "Records" and table["severity"]["subject"] == "records"
    assert not _says_events(response)


async def test_the_demo_suspicious_answer_charts_records(demo_state) -> None:
    response = await _turn(demo_state, "Any suspicious activity in the last 3 days?", origin="user", prior=[])
    assert re.match(r"\*\*[\d,]+ records\*\* in the last 3 days", response.answer), response.answer[:120]
    titles = [b.get("title") for b in response.blocks]
    assert "Records over time" in titles and "Events over time" not in titles
    assert not _says_events(response)
