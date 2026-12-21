"""Round 20 HUNT part 2 (SPEC 4.7 "Review reads", 9.1 item 54, HUNT-D7, #2): every read of
the daily event review writes its one ``ES_QUERY`` row strictly before its first request.

The corpus's strict clients record each request and the audit store records each row in one
shared order, so the test reads the true order of rows and requests per source."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.constants import JobStatus
from app.engine.source_read_limiter import LIMITER
from hunt_run_support import audit_rows, make_state, report, scheduled_run

NATIVE_AND_RING = ("corpus-siem", "corpus-edr", "corpus-ring")


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


def _trace(state: Any, stack: Any, monkeypatch: Any, *, fail_rows: bool = False) -> list[tuple[str, str]]:
    """``[(event, source_id)]`` in order: ``row`` for an ES_QUERY row, ``request`` for a sent
    request. With ``fail_rows`` every ES_QUERY row write fails."""
    events: list[tuple[str, str]] = []
    audit = state.control_audit
    real_record = audit.record_strict

    async def record_strict(**kw: Any) -> None:
        if getattr(kw.get("action_type"), "value", kw.get("action_type")) == "es_query":
            if fail_rows:
                raise RuntimeError("the audit store is down")
            events.append(("row", str(kw.get("source_id") or "")))
        await real_record(**kw)

    monkeypatch.setattr(audit, "record_strict", record_strict)
    for source_id, client in stack.clients.items():
        real_search = client.search_logs

        async def search_logs(pattern: str, body: dict[str, Any], *, _sid: str = source_id,
                              _real: Any = real_search, **kw: Any) -> Any:
            events.append(("request", _sid))
            return await _real(pattern, body, **kw)

        monkeypatch.setattr(client, "search_logs", search_logs)
    return events


def test_every_read_writes_its_row_before_its_first_request(run, monkeypatch) -> None:
    async def go() -> None:
        state, stack = await make_state(0, sources=NATIVE_AND_RING)
        events = _trace(state, stack, monkeypatch)
        _job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        for source_id in ("corpus-siem", "corpus-edr"):
            mine = [e for e, sid in events if sid == source_id]
            assert mine and mine[0] == "row", source_id
            # A read's later requests (paging, later phases) ride on its one row.
            assert mine.count("row") == rep["reads"]["by_source"][source_id]
            assert mine.count("request") >= mine.count("row")
        assert not [sid for _e, sid in events if sid == "corpus-undeclared"]
        ring_rows = [sid for e, sid in events if e == "row" and sid == "corpus-ring"]
        assert len(ring_rows) == rep["reads"]["by_source"]["corpus-ring"]
        assert len([e for e in events if e[0] == "row"]) == rep["reads"]["used"]
        rows = await audit_rows(state, action_type="es_query")
        assert len(rows) == rep["reads"]["used"]
        for row in rows:
            assert (row["actor"], row["actor_type"], row["surface"]) == ("daily_event_review", "service", "hunt")
            assert row["run_id"] == run_id and row["outcome"] == "unknown"
            tool_input = row["tool_input"]
            assert tool_input["read_id"].startswith("h-") and tool_input["on_behalf_of"] == ""
            assert tool_input["record_kind"] == "event" and tool_input["status"] == "sent"
            if row["source_id"] == "corpus-ring":
                assert row["query_text"] == "(in-memory ring: the newest events of the window)"
            else:
                assert row["query_text"].startswith("{") and len(row["query_text"]) <= 4000
        # Every read's id is on its method's outcome row.
        read_ids = {r["tool_input"]["read_id"] for r in rows}
        slot_ids = {read["read_id"] for r in await audit_rows(state, action="hunt.slot_finished")
                    for read in r["tool_input"]["reads"]}
        assert slot_ids == read_ids

    run(go())


def test_a_read_whose_row_cannot_be_written_sends_nothing(run, monkeypatch) -> None:
    async def go() -> None:
        state, stack = await make_state(0, sources=NATIVE_AND_RING)
        events = _trace(state, stack, monkeypatch, fail_rows=True)
        job, run_id = await scheduled_run(state)
        assert [e for e in events if e[0] == "request"] == []
        rep = await report(state, run_id)
        assert rep["state"] == "failed" and rep["failure_code"] == "hunt_store_unavailable"
        assert job.status == JobStatus.FAILED and job.failures[-1].reason.startswith("hunt_store_unavailable")
        assert await audit_rows(state, action_type="es_query") == []

    run(go())


def test_a_busy_source_is_not_read_and_says_so(run, monkeypatch) -> None:
    async def go() -> None:
        state, stack = await make_state(0, sources=("corpus-siem",), plan={"read_deadline_seconds": 2})
        # A rate of 4 a minute leaves the review no permit (``floor(0.2 x 4)`` is 0).
        monkeypatch.setattr(LIMITER, "_rate", lambda: 4)
        events = _trace(state, stack, monkeypatch)
        job, run_id = await scheduled_run(state)
        assert events == []
        rep = await report(state, run_id)
        sweep = next(s for s in rep["slots"] if s["slot"] == 1)
        assert sweep["sources_failed"] == [{"source_id": "corpus-siem", "code": "busy"}]
        assert sweep["outcome"] == "inconclusive"
        # Three busy reads open the source's breaker; later methods do not try it.
        later = [s for s in rep["slots"] if s["slot"] >= 3]
        assert any(f["code"] == "breaker" for s in later for f in s["sources_failed"])
        assert rep["state"] == "partial" and job.status == JobStatus.PARTIAL

    run(go())
