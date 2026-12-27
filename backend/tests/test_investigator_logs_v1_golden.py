"""Round 20 (LOGS SPEC 9.1 C1, LOGS-D4): with ``mode = "v1"`` the investigator is as at ``92ace0fe``
except LOGS-D4's additions.

``fixtures/investigator_logs/v1_golden.json`` is the snapshot of ``tests/investigator_v1_snapshot.py``
taken once on an export of ``92ace0fe`` (the Round 19 merge): the tool definitions, the caps,
every message each model role received in one scripted v1 investigation (two ``es_query`` calls,
a final answer, the formatter) and a projection of every audit row it wrote. Today's snapshot,
with exactly these additions taken out, must equal it:

* the ``- origin:`` and ``- record_kinds:`` context lines and one ``record_kind`` key per sample
  event in ``render_cluster`` (the router's and the investigator's prompts);
* the record kind sentence in the investigator's system prompt;
* one ``record_kind`` key per ``es_query`` row;
* one durable pre-send ``ES_QUERY`` row per read, and ``log_reads`` on the ``TOOL_CALL`` row;
* the two log read caps (``max_log_reads_per_investigation``, ``max_log_reads_per_minute_per_source``);
* Round 21 (R21-RBS SPEC 5.4, RBS-D18): ``selection_method`` on the ``runbook.selected`` row, and
  ``selection`` there when no runbook was named (the method that chose, recorded; the choice is
  Rules' as before).

Anything else that changes in v1 fails here. A later change made to v1 on purpose (a prompt, a
runbook's text, a cap) takes its own addition out in ``_without_additions`` with its decision
named, so the golden stays the Round 19 merge's.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from app.agents.prompts import INVESTIGATOR_KIND_SENTENCE

from tests.investigator_v1_snapshot import snapshot

GOLDEN = Path(__file__).parent / "fixtures" / "investigator_logs" / "v1_golden.json"
NEW_CAPS = ("max_log_reads_per_investigation", "max_log_reads_per_minute_per_source")
#: Round 21 (R21-RBS SPEC 5.4, RBS-D18): the selection record keys on the ``runbook.selected`` row.
SELECTION_KEYS = ("selection_method", "selection")
#: Round 21 (R21-RBS SPEC 5.4, part 2): the method, posture and guidance keys on the
#: ``run.attached`` row (``ActionType.RUNBOOK`` by ``runbook_selector``).
ATTACHED_SELECTION_KEYS = ("selection_method", "posture", "guided_investigation", "guided_by")
_KIND_KEY = re.compile(r', "record_kind": "(?:alert|event|undeclared)"')
_KIND_LINES = re.compile(r"^- origin: [^\n]*\n- record_kinds: [^\n]*\n", re.MULTILINE)


def _without_additions(snap: dict[str, Any]) -> dict[str, Any]:
    out = json.loads(json.dumps(snap))
    for key in NEW_CAPS:
        out["caps"].pop(key)
    for call in out["calls"]:
        for message in call["messages"]:
            text = message["content"].replace(INVESTIGATOR_KIND_SENTENCE + " ", "")
            text = _KIND_LINES.sub("", text)
            message["content"] = _KIND_KEY.sub("", text)
    rows = []
    for row in out["audit"]:
        keys = row["tool_input_keys"] or []
        if row["action_type"] == "es_query" and "status" in keys and "read_id" in keys:
            continue  # the pre-send row
        if "log_reads" in keys:
            row["tool_input_keys"] = [k for k in keys if k != "log_reads"]
        if row.get("actor") == "runbook_selector" and row["action_type"] == "decision":
            row["tool_input_keys"] = [k for k in row["tool_input_keys"] or [] if k not in SELECTION_KEYS]
        if row.get("actor") == "runbook_selector" and row["action_type"] == "runbook":
            row["tool_input_keys"] = [k for k in row["tool_input_keys"] or [] if k not in ATTACHED_SELECTION_KEYS]
        rows.append(row)
    out["audit"] = rows
    return out


async def test_v1_is_as_at_the_round_19_merge_except_the_logs_d4_additions() -> None:
    golden = json.loads(GOLDEN.read_text(encoding="utf-8"))
    now = await snapshot()
    stripped = _without_additions(now)
    assert stripped["tools"] == golden["tools"]
    assert stripped["caps"] == golden["caps"]
    assert stripped["verdict"] == golden["verdict"]
    assert [c["role"] for c in stripped["calls"]] == [c["role"] for c in golden["calls"]]
    for ours, theirs in zip(stripped["calls"], golden["calls"]):
        assert ours["messages"] == theirs["messages"], ours["role"]
    assert stripped["audit"] == golden["audit"]


async def test_the_additions_are_there() -> None:
    """The comparison above is not vacuous: today's v1 snapshot holds each addition."""
    now = await snapshot()
    investigator = next(c for c in now["calls"] if c["role"] == "investigator")
    system, user = investigator["messages"][0]["content"], investigator["messages"][1]["content"]
    assert INVESTIGATOR_KIND_SENTENCE in system
    assert "- origin: undeclared\n- record_kinds: alert 0, event 0, undeclared 2\n" in user
    assert '"record_kind": "undeclared"' in investigator["messages"][3]["content"]
    pre = [r for r in now["audit"] if r["action_type"] == "es_query" and "read_id" in (r["tool_input_keys"] or [])]
    calls = [r for r in now["audit"] if r["action_type"] == "tool_call" and r["tool_name"] == "es_query"]
    assert len(pre) == len(calls) == 2
    assert all("log_reads" in r["tool_input_keys"] for r in calls)
    assert set(NEW_CAPS) <= set(now["caps"])
    selected = [r for r in now["audit"] if r.get("actor") == "runbook_selector" and r["action_type"] == "decision"]
    assert selected and all("selection_method" in (r["tool_input_keys"] or []) for r in selected)
