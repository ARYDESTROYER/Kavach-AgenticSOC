"""Round 20 CHATUI (SPEC 4.3): the record-kind golden fixture, written from LOGS's code.

The chat page renders a log record's kind (the Kind cell as LOGS's word with its glyph,
the run log's "Records" token, the kind view control and the phone event list). Its
Vitest tests read ``webui/src/soc/chat/blocks/__fixtures__/record-kind.golden.json``, never
a fixture CHATUI writes by hand, so a word LOGS changes fails CHATUI's tests instead of
silently showing no token.

This test builds, through LOGS's merged code: a fan-out entity table and a single-source
``search_logs`` table (``event_columns``, ``event_row``, ``table_cell``) materialised to
answer blocks (``agents.blocks.to_blocks``), and the run log parameters of a step that
filtered by kind (each log tool's ``display_params`` with ``record_kind="alert"``). It
compares them with the fixture; ``UPDATE_GOLDEN=1`` rewrites it. A test only: no product
code changes.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from app.agents.blocks import MaterialiseOptions, to_blocks
from app.agents.chat_tools.base import Artifact
from app.agents.chat_tools.log_entity import InvestigateEntityTool
from app.agents.chat_tools.logs import LogStatsTool, SearchLogsTool, event_columns, event_row, table_cell

FIXTURE = (
    Path(__file__).resolve().parents[2]
    / "webui" / "src" / "soc" / "chat" / "blocks" / "__fixtures__" / "record-kind.golden.json"
)

# A fixed base time (2026-12-15T05:25:41Z) so the fixture never drifts with the clock.
BASE_MS = 1_797_312_341_000


def _event(i: int, *, kind: str, ip: str, dest: str, port: int, rule: str | None, message: str) -> Any:
    """A minimal RawEvent stand-in: the attributes ``event_row`` reads."""
    return SimpleNamespace(
        id=f"ev-{i}",
        source_id="corp-elastic",
        index="logs-2026.12.15",
        timestamp_millis=BASE_MS - i * 600_000,
        ip=ip,
        user=None,
        host=None,
        rule=rule,
        rule_name=None,
        severity=None,
        index_role="alerts" if kind == "alert" else None,
        role_declared=kind == "event",
        source={
            "message": message,
            "destination": {"ip": dest, "port": port},
            "event": {"action": "allowed"},
        },
    )


EVENTS = [
    _event(0, kind="alert", ip="10.20.1.23", dest="198.51.100.77", port=443, rule="Outbound beacon to rare host",
           message="Outbound beacon to rare host"),
    _event(1, kind="event", ip="10.20.1.23", dest="198.51.100.77", port=443, rule=None, message="network_flow"),
    _event(2, kind="event", ip="198.51.100.77", dest="10.80.0.10", port=443, rule=None, message="nginx access"),
    _event(3, kind="undeclared", ip="198.51.100.77", dest="10.80.0.12", port=3389, rule=None, message="Firewall deny"),
    _event(4, kind="alert", ip="198.51.100.77", dest="10.80.0.10", port=22, rule="SSH scan from external host",
           message="SSH scan from external host"),
]


def _table(*, multi: bool, entity: bool, title: str) -> list[dict[str, Any]]:
    rows = [event_row(ev, "Corporate Elastic") for ev in EVENTS]
    columns = event_columns(multi=multi, entity=entity)
    keys = [c["key"] for c in columns]
    data = {"columns": columns, "rows": [[table_cell(r, k) for k in keys] for r in rows]}
    artifact = Artifact(id="a1", kind="table", title=title, title_trusted=True, data=data,
                        provenance="source", untrusted_labels=True, basis="exact", total=len(rows),
                        window="last 7 days")
    blocks = to_blocks(artifact, MaterialiseOptions(block_id="b1"))
    for block in blocks:
        block.pop("as_of", None)  # the materialisation time, not LOGS's contract
    return blocks


def _display(tool: Any, inp: dict[str, Any]) -> dict[str, Any]:
    return tool.display_params(inp)


def build() -> dict[str, Any]:
    alert = {"record_kind": "alert", "window": "now-7d"}
    return {
        "note": "Written by backend/tests/test_chat_record_kind_golden.py from LOGS's code; never edit by hand.",
        "kind_words": {kind: table_cell({"record_kind": kind}, "record_kind") for kind in ("alert", "event", "undeclared")},
        "search_table": _table(multi=False, entity=False, title="Matching records"),
        "entity_table": _table(multi=True, entity=True, title="Matching records"),
        "step_params": {
            "search_logs": _display(SearchLogsTool(), {"ip": "198.51.100.77", **alert}),
            "log_stats": _display(LogStatsTool(), {"group_by": ["record_kind"], **alert}),
            "investigate_entity": _display(InvestigateEntityTool(), {"value": "198.51.100.77", **alert}),
        },
    }


def test_record_kind_golden_matches_logs_code() -> None:
    built = json.loads(json.dumps(build(), sort_keys=True, default=str))
    if os.environ.get("UPDATE_GOLDEN") == "1" or not FIXTURE.exists():
        FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        FIXTURE.write_text(json.dumps(built, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    stored = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert stored == built, "record-kind golden drifted from LOGS's code: rerun with UPDATE_GOLDEN=1 and review"


def test_the_golden_holds_every_kind_word_and_the_kind_column() -> None:
    built = build()
    assert built["kind_words"] == {"alert": "Alert", "event": "Event", "undeclared": "Undeclared"}
    for key in ("search_table", "entity_table"):
        blocks = built[key]
        assert len(blocks) == 1 and blocks[0]["type"] == "table"
        columns = [c["key"] for c in blocks[0]["columns"]]
        assert columns[:2] == ["ts", "record_kind"]
        kind_at = columns.index("record_kind")
        assert {row[kind_at] for row in blocks[0]["rows"]} == {"Alert", "Event", "Undeclared"}
    for params in built["step_params"].values():
        assert params.get("record_kind") == "alert"
