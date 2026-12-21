"""Round 19 SRC S1: a frontier read that fails on its first page fails the feed.

Before Round 19 the offset fallback of ``ElasticConnector._drain_pages`` swallowed a
failure at any page, ``from=0`` included, and answered ``(hits, True)``: a source whose
every read failed polled as an empty window, its cursor never moved and it read Active.
The frontier read now raises on a first-page failure (the late-arrival read keeps its
soft truncation), and the connector exposes ``last_poll_window_truncated`` for the
poller's ``window_truncated`` stat (EVR's request).
"""

from __future__ import annotations

from typing import Any

import pytest

from app.api.routes import sources_health
from app.config import SourceInstance
from app.connectors.elastic import ElasticConnector
from app.constants import SourceType
from app.models import Cursor
from app.state import AppState
from app.utils import now_utc, to_millis
from tests.conftest import make_log_event

asyncio = pytest.mark.asyncio


class _FlakyES:
    """A log client without a point in time whose searches fail on chosen calls."""

    def __init__(self, *, fail_calls: set[int] | None = None, page_hits: int = 1,
                 fail_all: bool = False) -> None:
        self.calls: list[dict[str, Any]] = []
        self.fail_calls = fail_calls or set()
        self.page_hits = page_hits
        self.fail_all = fail_all

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        self.calls.append(body)
        if self.fail_all or (len(self.calls) - 1) in self.fail_calls:
            raise RuntimeError("ConnectionError: Connection refused")
        frm = int(body.get("from", 0) or 0)
        hits = [
            {"_index": index, "_id": f"{frm}-{j}",
             "_source": {"@timestamp": "2026-12-12T10:00:00Z", "source": {"ip": "10.0.0.1"}}}
            for j in range(self.page_hits)
        ]
        return {"hits": {"hits": hits}}

    async def ping(self) -> bool:
        return True


async def test_frontier_first_page_failure_raises() -> None:
    conn = ElasticConnector(_FlakyES(fail_all=True), config={"data_view_pattern": "logs-*"})
    with pytest.raises(RuntimeError):
        await conn._drain_pages("logs-*", {"size": 10, "query": {"match_all": {}}},
                                time_field="@timestamp", max_pages=4, raise_on_first_page=True)


async def test_soft_read_keeps_truncating_on_first_page_failure() -> None:
    conn = ElasticConnector(_FlakyES(fail_all=True), config={"data_view_pattern": "logs-*"})
    hits, truncated = await conn._drain_pages(
        "logs-*", {"size": 10, "query": {"match_all": {}}}, time_field="@timestamp", max_pages=4)
    assert hits == [] and truncated is True


async def test_truncation_after_progress_is_kept_on_the_frontier() -> None:
    # Page 0 answers a full page, page 1 fails: progress was made, so the read truncates
    # instead of raising (the audit #6 intent: never stall a busy feed).
    es = _FlakyES(fail_calls={1}, page_hits=10)
    conn = ElasticConnector(es, config={"data_view_pattern": "logs-*"})
    hits, truncated = await conn._drain_pages(
        "logs-*", {"size": 10, "query": {"match_all": {}}}, time_field="@timestamp",
        max_pages=4, raise_on_first_page=True)
    assert len(hits) == 10 and truncated is True


async def test_late_read_failure_keeps_frontier_and_marks_incomplete() -> None:
    from app.config import Preferences

    # Call 0 is the frontier page (succeeds, short page), call 1 the late page 0 (fails).
    es = _FlakyES(fail_calls={1}, page_hits=1)
    conn = ElasticConnector(es, config={"data_view_pattern": "logs-*"})
    prefs = Preferences()
    cursor = Cursor(timestamp_millis=to_millis(now_utc()) - 60_000, boundary_ids=[],
                    overlap_initialized=True)
    frontier, late, late_complete = await conn._collect_poll_hits(
        prefs.model_copy(update={"data_view_pattern": "logs-*"}), cursor, 0)
    assert len(frontier) == 1
    assert late == [] and late_complete is False
    assert conn.last_poll_window_truncated is False


async def test_last_poll_window_truncated_reports_the_frontier_bound(monkeypatch) -> None:
    from app.config import Preferences
    import app.connectors.elastic as elastic

    monkeypatch.setattr(elastic, "_MAX_FRONTIER_PAGES", 2)
    es = _FlakyES(page_hits=5)  # every page is full, so two pages hit the bound
    conn = ElasticConnector(es, config={"data_view_pattern": "logs-*"})
    assert conn.last_poll_window_truncated is None
    prefs = Preferences().model_copy(update={"data_view_pattern": "logs-*", "poll_batch_size": 5})
    await conn.poll(prefs, Cursor(), 0)
    assert conn.last_poll_window_truncated is True

    # A multi-feed source reports True when any feed's frontier was cut.
    quiet = _FlakyES(page_hits=1)
    multi = ElasticConnector(quiet, config={"index_patterns": [
        {"pattern": "a-*", "role": "alerts"}, {"pattern": "b-*", "role": "events"}]})
    await multi.poll(prefs, Cursor(), 0)
    assert multi.last_poll_window_truncated is False


def _source(sid: str, **cfg: Any) -> SourceInstance:
    return SourceInstance(id=sid, source_type=SourceType.ELASTICSEARCH, display_name=sid,
                          enabled=True, is_primary=True, config=cfg)


@asyncio
async def test_poller_records_error_and_keeps_cursor_on_first_page_failure(
    app_state: AppState, monkeypatch
) -> None:
    base = to_millis(now_utc()) - 60_000
    app_state.es.add_log("broken-logs", make_log_event(ip="10.9.0.1", ts_millis=base), doc_id="b1")
    prefs = app_state.prefs.model_copy(deep=True)
    prefs.sources = [_source("broken", index_patterns=[{"pattern": "broken-logs*", "role": "alerts"}])]
    await app_state.update_prefs(prefs)
    app_state.rebuild_log_source()

    async def _refuse(index: str, body: dict[str, Any]) -> dict[str, Any]:
        raise RuntimeError("ConnectionError: Connection refused")

    monkeypatch.setattr(app_state.es, "search_logs", _refuse)
    key = "broken:" + app_state.prefs.sources[0].feeds()[0].id
    before = await app_state.cursor_store.load_keyed(key)
    await app_state.poller.poll_once(app_state.prefs)
    after = await app_state.cursor_store.load_keyed(key)
    assert after == before  # the cursor did not move

    rows = (await sources_health(state=app_state))["sources"]
    row = next(r for r in rows if r["source_id"] == "broken")
    assert row["last_poll_ok"] is False
    assert "refused" in (row["last_poll_error"] or "").lower()
