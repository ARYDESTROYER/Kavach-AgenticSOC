"""Round 20 (LOGS SPEC 5.9, 9.1 T1, LOGS-D15, LOGS-D6, LOGS-D14): runbook trials run in the live
run's mode.

* the live run's ``investigator_logs.mode`` travels in the trial snapshot and the separate
  investigation runs in it: a v2 live run gets a v2 separate investigation (the v2 tools and the
  "Reading the logs" section), a v1 live run a v1 one;
* a v2 separate investigation reads through the environment's factory under the review class;
* every read it sends writes one durable ``runbook.trial_shadow_read`` row on the real audit
  before the request leaves (no case id, a query hash, never the query text);
* the 100-row bound refuses the 101st read, and a failed durable write sends nothing;
* the worker's bound follows the arm's mode: a v2 arm is not abandoned at v1's 150 s.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.config import Preferences
from app.connectors.base import AuditWriteFailed
from app.constants import AUDIT_INDEX, READ_CLASS_REVIEW, ActionType
from app.engine import runbook_trial_shadow as SH
from app.es.fake import InMemoryESClient
from app.models import RunbookTrialMeta, RunbookTrialSettings

from tests.test_runbook_trial_shadow import _drain, _investigate, _records, _rows, _settled, _trial

V2_SECTION = "## Reading the logs"


async def _mode(state, mode: str) -> None:
    prefs = state.prefs
    await state.update_prefs(prefs.model_copy(update={
        "investigator_logs": prefs.investigator_logs.model_copy(update={"mode": mode})}))


def _shadow_reads(es) -> list[dict[str, Any]]:
    return [r for r in _rows(es, AUDIT_INDEX) if r.get("action") == "runbook.trial_shadow_read"]


@pytest.mark.asyncio
async def test_a_v2_live_run_gets_a_v2_separate_investigation_with_its_reads_audited_first(
    app_state, mock_provider,
):
    from tests.investigator_logs_support import doc

    await _settled(app_state)
    await _mode(app_state, "v2")
    for i in range(3):
        app_state.es.add_log("all-logs-2026.06.16", doc(3 + i, ip="203.0.113.70"), doc_id=f"t{i}")
    meta = await _trial(app_state)
    from app.connectors.base import current_read_class_info

    # Each request the fake receives, with its read class and the durable read rows written so far:
    # the separate investigation's reads are the review class's (the live run's, investigation's).
    sends: list[tuple[str | None, int]] = []
    original = app_state.es.search_logs

    async def search_logs(index: str, body: dict[str, Any]) -> dict[str, Any]:
        info = current_read_class_info()
        sends.append((info[0] if info else None, len(_shadow_reads(app_state.es))))
        return await original(index, body)

    app_state.es.search_logs = search_logs  # type: ignore[method-assign]
    calls_before = len(mock_provider.calls)
    live = await _investigate(app_state, ip="203.0.113.70")
    await _drain(app_state)

    (record,) = await _records(app_state, meta)
    assert record.case_id == live.case_id and record.shadow.status == "ok"
    investigator = [c for c in mock_provider.calls[calls_before:] if c["role"] == "investigator"]
    systems = [c["messages"][0]["content"] for c in investigator]
    # Both arms ran in v2 (the live run first, then the separate investigation).
    assert len(systems) == 2 and all(V2_SECTION in s for s in systems)
    rows = _shadow_reads(app_state.es)
    trial_sends = [count for cls, count in sends if cls == READ_CLASS_REVIEW]
    assert rows and trial_sends
    # Every request the separate investigation sent left after at least one durable read row.
    assert min(trial_sends) >= 1
    for row in rows:
        ti = row["tool_input"]
        assert not row.get("case_id") and row["actor"] == "runbook_trial" and row["actor_type"] == "agent"
        assert ti["trial_id"] == meta.trial_id and ti["record_id"] == record.record_id
        assert ti["read_class"] == READ_CLASS_REVIEW and ti["read_id"].startswith("R")
        assert ti["query_sha"] is None or len(ti["query_sha"]) == 16
        assert "203.0.113.70" not in json.dumps(row)
    # The opening read counts as es_query in the trial's tools.
    assert record.shadow.tools.get("es_query", 0) >= 1


@pytest.mark.asyncio
async def test_a_v1_live_run_gets_a_v1_separate_investigation(app_state, mock_provider):
    await _settled(app_state)
    meta = await _trial(app_state)
    mock_provider.push("investigator", mock_provider._default("investigator", []))
    mock_provider.push("investigator", json.dumps({"action": "tool", "tool": "es_query",
                                                   "input": {"ip": "203.0.113.73"}}))
    calls_before = len(mock_provider.calls)
    await _investigate(app_state, ip="203.0.113.73")
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.shadow.status == "ok"
    systems = [c["messages"][0]["content"] for c in mock_provider.calls[calls_before:] if c["role"] == "investigator"]
    assert systems and all(V2_SECTION not in s for s in systems)
    # v1's es_query read is audited before its send too, durably, under the review class.
    (row,) = _shadow_reads(app_state.es)
    assert row["tool_input"]["read_class"] == READ_CLASS_REVIEW and row["tool_input"]["read_id"] == "R1"


def test_the_snapshot_mode_sets_the_stacks_mode_and_never_the_live_prefs() -> None:
    live = Preferences()
    v2 = SH._with_mode(live, "v2")
    assert v2.investigator_logs.mode == "v2" and live.investigator_logs.mode == "v1"
    assert SH._with_mode(live, "v1") is live
    assert SH._with_mode(live, "other") is live
    assert SH.TrialSnapshot.__dataclass_fields__["investigator_mode"].default == "v1"


def test_the_worker_bound_follows_the_arms_mode() -> None:
    prefs = Preferences()
    assert SH._trial_timeout(prefs) == prefs.caps.timeout_seconds == 120
    v2 = SH._with_mode(prefs, "v2")
    assert SH._trial_timeout(v2) == v2.investigator_logs.timeout_seconds == 300
    # A v2 arm given the v2 time is not abandoned at v1's 150 s.
    assert SH._trial_timeout(v2) + SH.TIMEOUT_SLACK_S > 150


def _logger(durable: Any) -> SH.ShadowAuditLogger:
    meta = RunbookTrialMeta(trial_id="rt-1", runbook_id="op-trial", version=1, content_hash="h",
                            started_at="2026-12-16T00:00:00Z", started_by="publisher",
                            settings=RunbookTrialSettings(sample_rate=1.0))
    return SH.ShadowAuditLogger(InMemoryESClient(), durable=durable, trial=meta, record_id="rec-1")


class _Durable:
    def __init__(self, *, fail: bool = False) -> None:
        self.rows: list[dict[str, Any]] = []
        self.fail = fail

    async def record_strict(self, **fields: Any) -> None:
        if self.fail:
            raise RuntimeError("audit store unavailable")
        self.rows.append(fields)


def _pre_send(n: int) -> dict[str, Any]:
    return {"action_type": ActionType.ES_QUERY, "actor": "investigator", "source_id": "s1",
            "tool_name": "search_logs", "query_text": 'source.ip : "203.0.113.9"',
            "tool_input": {"read_id": f"R{n}", "status": "sent", "read_class": READ_CLASS_REVIEW,
                           "window_from": "a", "window_to": "b"}}


@pytest.mark.asyncio
async def test_the_hundred_and_first_read_is_refused() -> None:
    durable = _Durable()
    logger = _logger(durable)
    for n in range(1, SH.MAX_READ_ROWS + 1):
        await logger.record_strict(**_pre_send(n))
    assert len(durable.rows) == SH.MAX_READ_ROWS == 100
    with pytest.raises(AuditWriteFailed) as refused:
        await logger.record_strict(**_pre_send(101))
    assert str(refused.value) == SH.TRIAL_READ_BOUND
    assert len(durable.rows) == 100
    row = durable.rows[0]
    assert row["action"] == "runbook.trial_shadow_read" and row["case_id"] is None
    assert row["tool_input"]["read_id"] == "R1" and len(row["tool_input"]["query_sha"]) == 16
    assert "203.0.113.9" not in json.dumps(row, default=str)


@pytest.mark.asyncio
async def test_a_failed_durable_read_row_sends_nothing() -> None:
    logger = _logger(_Durable(fail=True))
    with pytest.raises(AuditWriteFailed):
        await logger.record_strict(**_pre_send(1))
    assert logger.read_rows == 0


@pytest.mark.asyncio
async def test_rows_that_are_not_pre_send_rows_write_no_read_row() -> None:
    durable = _Durable()
    logger = _logger(durable)
    await logger.record_strict(action_type=ActionType.TOOL_CALL, actor="investigator", tool_name="search_logs",
                               tool_input={"log_reads": []})
    assert not [r for r in durable.rows if r.get("action") == "runbook.trial_shadow_read"]
