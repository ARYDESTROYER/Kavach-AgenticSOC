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
