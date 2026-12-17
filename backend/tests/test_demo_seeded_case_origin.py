"""Review of the Round 20 integration (BS-2): the seeded Demo's cases carry the origin their own
rows give them, as a live cluster's members do (``events_routing.cluster_origin_role``).

Chat's "Opened from" fact and its origin filter (R20-D4) read ``Case.origin_role``. The seed
built its cases without one, so chat called the Demo's Splunk ES notables "Not known (an older
case, or a feed that declares no role)" while the case's own Evidence rows read alerts. The
origin is read from the rows the case's Demo source keeps for it, after they are recorded: no
seed draw, so every pin on the seed's stream holds.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
import pytest_asyncio

import app.llm.providers as providers
from app.agents.chat_tools.common import ORIGIN_WORDS, case_origin
from app.agents.chat_tools.registry import catalogue_grant_pairs
from app.engine.demo_generator import _seeded_case_rows, seeded_origin_role
from app.engine.record_kind import record_kind_of
from app.models import ChatRequest
from tests.test_chat_tools_support import build_demo_state


@pytest_asyncio.fixture
async def demo_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    yield state
    await state.shutdown()


def test_the_origin_follows_the_rows() -> None:
    alert = SimpleNamespace(index_role="alerts", role_declared=False)
    event = SimpleNamespace(index_role=None, role_declared=False)
    assert seeded_origin_role([alert, alert]) == "alert"
    assert seeded_origin_role([event]) == "event"
    assert seeded_origin_role([alert, event]) == "mixed"
    assert seeded_origin_role([]) is None


async def test_every_seeded_case_reads_the_origin_of_its_own_rows(demo_state) -> None:
    cases, _total = await demo_state.cases.list(limit=500)
    seeded = [c for c in cases if c.source_id and c.source_id != "demo-elastic"]
    assert seeded
    checked = set()
    for case in seeded:
        source = demo_state.demo_source_connector(case.source_id)
        rows = _seeded_case_rows(source, case) if source is not None else []
        if not rows:
            continue
        kinds = {record_kind_of(row, simulated=True) for row in rows}
        expected = "alert" if kinds == {"alert"} else "event" if "alert" not in kinds else "mixed"
        assert case_origin(case) == expected, (case.case_id, case.source_id, kinds)
        checked.add(expected)
    # The Splunk ES notables are alerts; the QRadar and syslog rows are event logs.
    assert {"alert", "event"} <= checked


async def test_chat_says_a_splunk_notable_case_was_opened_from_alerts(demo_state) -> None:
    cases, _total = await demo_state.cases.list(limit=500)
    splunk = next(c for c in cases if c.source_id == "demo-splunk" and c.case_number)
    question = f"Show case {splunk.case_number}"
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(tlsoc=demo_state)), cookies={}, headers={})
    ctx = await demo_state.build_chat_tool_context(request, ChatRequest(message=question),
                                                   grants=catalogue_grant_pairs())
    response = await demo_state.chat_engine.chat(question, demo_state.execution_prefs, tool_context=ctx,
                                                 origin="user")
    entity = next(b for b in response.blocks if b.get("type") == "entity")
    facts: dict[str, Any] = {f.get("label"): f.get("value") for f in entity.get("facts") or []}
    assert facts.get("Opened from") == ORIGIN_WORDS["alert"], facts
