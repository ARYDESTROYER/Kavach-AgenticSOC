"""Round 20 CHATUI (SPEC 4.3): the record-kind golden fixture, written from LOGS's code.

The chat page renders a log record's kind (the Kind cell as LOGS's word with its glyph,
the run log's "Records" token, the kind view control and the phone event list). Its
Vitest tests read ``webui/src/soc/chat/blocks/__fixtures__/record-kind.golden.json``, never
a fixture CHATUI writes by hand, so a word LOGS changes fails CHATUI's tests instead of
silently showing no token.

This test builds, through LOGS's merged code: a fan-out entity table and a single-source
``search_logs`` table (``event_columns``, ``event_row``, ``table_cell``) materialised to
answer blocks (``agents.blocks.to_blocks``), and the run log parameters of a step that
filtered by kind (each log tool's ``display_params`` with ``record_kind="alert"``). Since the
Round 20 integration it also runs ``log_stats`` (grouped by ``record_kind``) and
``investigate_entity`` on a source whose feeds declare alerts, events and no role, and keeps
their "Records by kind" blocks (CHATUI requests 4 and 5), the entity's count label
("Records"), its table title ("Matching records") and each step's summary ("records" for a
count that spans kinds, review X6). It compares them with the fixture; ``UPDATE_GOLDEN=1``
rewrites it. A test only: no product code changes.
"""

from __future__ import annotations

import asyncio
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


def _materialised(artifact: Artifact, block_id: str) -> list[dict[str, Any]]:
    blocks = to_blocks(artifact, MaterialiseOptions(block_id=block_id))
    for block in blocks:
        block.pop("as_of", None)  # the materialisation time, not LOGS's contract
        block.pop("open_in", None)  # the Logs link holds the read's instants, not the kind contract
    return blocks


async def _run_tools() -> dict[str, Any]:
    """``log_stats`` by kind and ``investigate_entity`` on LOGS's mixed source (alerts, events
    and a feed that declares no role), through the real tools (CHATUI requests 4 and 5, Q9, X6)."""
    from app.connectors.elastic import clear_field_caps_cache
    from app.engine import log_explore
    from tests.test_chat_logs_record_kind import IP, _run

    clear_field_caps_cache()
    log_explore.clear_index_lists()
    try:
        stats, _sent, _ = await _run("log_stats", {"group_by": ["record_kind"], "window": "now-7d"})
        entity, _sent, _ = await _run("investigate_entity", {"value": IP})
    finally:
        clear_field_caps_cache()
        log_explore.clear_index_lists()

    def by_kind(out: Any) -> dict[str, Any]:
        (artifact,) = [a for a in out.artifacts if a.kind == "categories" and a.title == "Records by kind"]
        # The read's instants (``open_in``) and the per-bucket ``trend`` move with the clock (the
        # rows are minutes old, so a bucket edge can split them); neither is the kind contract.
        data = {k: v for k, v in artifact.data.items() if k not in ("open_in", "trend")}
        return {"artifact": {"title": artifact.title, "data": data,
                             "untrusted_labels": artifact.untrusted_labels},
                "blocks": _materialised(artifact, "b1")}

    card = next(a for a in entity.artifacts if a.kind == "entity")
    table = next(a for a in entity.artifacts if a.kind == "table")
    return {
        "records_by_kind": {"log_stats": by_kind(stats), "investigate_entity": by_kind(entity)},
        "entity_counts": [{"key": c["key"], "label": c["label"]} for c in card.data["counts"]],
        "entity_table_title": table.title,
        "step_summaries": {"log_stats": stats.summary, "investigate_entity": entity.summary},
    }


def build() -> dict[str, Any]:
    alert = {"record_kind": "alert", "window": "now-7d"}
    return {
        **asyncio.run(_run_tools()),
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


def test_the_golden_holds_records_by_kind_from_both_tools() -> None:
    built = build()
    words = [built["kind_words"][k] for k in ("alert", "event", "undeclared")]
    for tool in ("log_stats", "investigate_entity"):
        artifact = built["records_by_kind"][tool]["artifact"]
        assert artifact["data"]["dimension"] == "Record kind" and artifact["data"]["ordered"] is True
        assert artifact["data"]["labels"] == words and artifact["untrusted_labels"] is False
        # Materialised in the producer's order (Alert, Event, Undeclared), not by size.
        (block,) = built["records_by_kind"][tool]["blocks"]
        assert block["type"] == "chart" and block["title"] == "Records by kind"
        assert block["x"]["label"] == "Record kind"
        assert block["x"]["values"] == words
        assert block["series"][0]["values"] == [1, 2, 1]
    assert built["entity_counts"][0] == {"key": "events", "label": "Records"}
    assert built["entity_table_title"] == "Matching records"
    # Review X6: a count that spans kinds says records.
    assert built["step_summaries"]["log_stats"].startswith("4 records ")
    assert built["step_summaries"]["investigate_entity"].startswith("4 records matched the IP")
