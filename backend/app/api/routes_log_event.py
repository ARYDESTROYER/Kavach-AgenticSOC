"""One raw log event for the analyst (Round 18, LOGQ SPEC §8).

    GET /api/logs/event?source_id=&id=&index=        sources:read

A chat answer's "Matching events" table carries, per row, a reference to the event it
shows (``event_refs``: the source, the index and the native id). "View event" opens the
whole event document through this route:

* the source is resolved in the ACTIVE view: while Demo Mode is on only a Demo source
  answers (a tenant id is indistinguishable from an unknown one, 404); otherwise a
  configured, enabled source, or the implicit legacy source of a single-source
  deployment configured through the environment;
* a pull source is read on its own scoped read-only client (``es_client_for_source``:
  per-source TLS, the management key dropped, #1) with ``fetch_by_keys`` (index and id
  together, so a copy of the id in another index never answers) or ``fetch_by_ids``;
  a push source's process-local live-tail ring is searched by id;
* the answer is :class:`app.models.LogEventView`: the ``/api/logs`` row projection and
  the raw document, both UNTRUSTED data the Console renders as text (#9). Nothing here
  reaches a model (#7) or changes anything.

Reading writes one ``logs.event_viewed`` audit row per viewer and source per ten
minutes, best-effort, on the execution audit (the Demo audit in Demo Mode). A read that
found no event writes none.
"""

from __future__ import annotations

import asyncio
import logging
import re
import unicodedata
from typing import Any, Mapping

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..audit.context import audit_context
from ..audit.views import ViewRecorder
from ..connectors.registry import get_registry
from ..constants import DEFAULT_SEVERITY_SCALE_MAX, ActionType
from ..engine.log_rows import (
    BUFFER_FILTER_SCAN,
    feed_labels_of,
    is_simulator,
    log_row,
    open_pull_connector,
    source_can_browse,
)
from ..engine.severity_levels import scale_max_for_source
from ..models import AuditTarget, LogEventView, RawEvent, make_cursor_event_key
from ..state import AppState
from .deps import current_username, get_state, require_permission

logger = logging.getLogger("tlsoc.api.log_event")

router = APIRouter(prefix="/api")

_READ_SOURCES = require_permission("sources", "read")

#: How long one source read may take before the view answers ``source_unavailable``.
READ_TIMEOUT_S = 8.0
_SOURCE_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
_INDEX_RE = re.compile(r"^[A-Za-z0-9_.+:@-]{1,255}$")
_MAX_ID_CHARS = 512

#: The structured action of a view row (category Access and identity).
EVENT_VIEW_ACTION = "logs.event_viewed"
EVENT_VIEW_SURFACE = "logs"
EVENT_COALESCE_SECONDS = 600.0


class LogEventViewRecorder(ViewRecorder):
    """One ``logs.event_viewed`` row per viewer and source per ten minutes (the audit
    log's bounded, process-local coalescing map, :mod:`app.audit.views`)."""

    def __init__(self) -> None:
        super().__init__(window=EVENT_COALESCE_SECONDS, action=EVENT_VIEW_ACTION, surface=EVENT_VIEW_SURFACE,
                         action_type=ActionType.AUDIT_VIEW)

    async def note_event(self, audit: Any, *, actor: str, source_id: str, source_name: str, event_id: str,
                         context: Any = None) -> bool:
        """Write the view row unless this viewer wrote one for this source inside the
        window. Returns whether a row was written. Never raises."""
        view: Mapping[str, Any] = {"source_id": source_id}
        key = self.key(actor, view)
        now = self._clock()
        if not self._due(key, now):
            return False
        self._pending.add(key)
        try:
            await audit.record_strict(
                action_type=self.action_type,
                surface=self.surface,
                actor=actor,
                actor_type="human",
                action=self.action,
                outcome="success",
                source_id=source_id,
                target=AuditTarget(type="source", id=source_id, label=source_name),
                result_summary=f"Opened a raw log event of {source_name}.",
                tool_input={"source_id": source_id, "id": event_id[:_MAX_ID_CHARS]},
                actor_role=getattr(context, "actor_role", None),
                client=getattr(context, "client", None),
                session_ref=getattr(context, "session_ref", None),
                request_id=getattr(context, "request_id", None),
            )
        except Exception as exc:  # noqa: BLE001 (viewing is a read; never fail it)
            self.dropped += 1
            logger.warning("%s row dropped (%d so far): %s", self.action, self.dropped, exc)
            return False
        finally:
            self._pending.discard(key)
        self.written += 1
        self._remember(key, now)
        return True


#: The process's recorder (tests reset it).
RECORDER = LogEventViewRecorder()


def _plain_id(value: str) -> bool:
    return 1 <= len(value) <= _MAX_ID_CHARS and not any(
        ch in "  " or unicodedata.category(ch).startswith("C") for ch in value)


def _bad(code: str, message: str) -> HTTPException:
    return HTTPException(status_code=400, detail={"code": code, "message": message})


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Source not found")


def _pick(events: list[Any], event_id: str, index: str | None) -> RawEvent | None:
    """The event with this id (and this index, when one was given)."""
    for ev in events:
        if not isinstance(ev, RawEvent) or str(ev.id) != event_id:
            continue
        if index is None or not ev.index or ev.index == index:
            return ev
    return None


async def _read_connector(conn: Any, prefs: Any, event_id: str, index: str | None) -> RawEvent | None:
    keyed = getattr(conn, "fetch_by_keys", None)
    if index is not None and callable(keyed):
        result = await keyed(prefs, [make_cursor_event_key(index, event_id)], size=2)
    else:
        result = await conn.fetch_by_ids(prefs, [event_id], size=4)
    return _pick(list(getattr(result, "events", None) or []), event_id, index)


def _view(source_id: str, name: str, event_id: str, index: str | None, ev: RawEvent | None,
          reason: str | None = None, scale_max: float = DEFAULT_SEVERITY_SCALE_MAX,
          simulated: bool = False, feed_labels: dict[str, str] | None = None) -> LogEventView:
    if ev is None:
        return LogEventView(source_id=source_id, source_name=name, id=event_id, index=index, available=False,
                            reason=reason or "not_found")
    # Round 20 (LOGS-D20): a Demo simulator's record reads as the kind it plays.
    row = log_row(ev, scale_max=scale_max, simulated=simulated, feed_labels=feed_labels)
    raw = row.pop("_raw", {}) or {}
    row["source_id"], row["source_name"] = source_id, name
    return LogEventView(source_id=source_id, source_name=name, id=event_id, index=ev.index or index,
                        available=True, ts=row.get("ts") or None, row=row,
                        raw=raw if isinstance(raw, dict) else {})


async def _demo_event(state: AppState, source_id: str, event_id: str, index: str | None) -> LogEventView:
    rows = {str(r.get("id")): r for r in state.demo_sources_overlay()}
    if source_id not in rows:
        raise _not_found()
    name = str(rows[source_id].get("display_name") or source_id)
    conn = state.demo_source_connector(source_id)
    if conn is None:
        return _view(source_id, name, event_id, index, None, "source_unavailable")
    try:
        ev = await asyncio.wait_for(_read_connector(conn, state.execution_prefs, event_id, index),
                                    timeout=READ_TIMEOUT_S)
    except Exception as exc:  # noqa: BLE001 (a failed read is reported, never raised)
        logger.info("demo log event read failed on %s: %s", source_id, exc)
        return _view(source_id, name, event_id, index, None, "source_unavailable")
    return _view(source_id, name, event_id, index, ev, simulated=is_simulator(conn), feed_labels=feed_labels_of(conn))


async def _tenant_event(state: AppState, source_id: str, event_id: str, index: str | None) -> LogEventView:
    prefs = state.prefs
    src = next((s for s in prefs.sources if s.id == source_id), None)
    if src is None:
        legacy = getattr(state, "log_source", None)
        if not prefs.sources and legacy is not None and getattr(legacy, "connector_id", None) == source_id:
            try:
                ev = await asyncio.wait_for(_read_connector(legacy, state.execution_prefs, event_id, index),
                                            timeout=READ_TIMEOUT_S)
            except Exception as exc:  # noqa: BLE001
                logger.info("log event read failed on %s: %s", source_id, exc)
                return _view(source_id, source_id, event_id, index, None, "source_unavailable")
            return _view(source_id, source_id, event_id, index, ev)
        raise _not_found()
    name = src.display_name or src.id
    registry = get_registry()
    # A turned-off source stays readable here, as its Browse is (Round 19, EVT RC-06).
    if not source_can_browse(registry, src) or registry.get(src.source_type) is None:
        raise _not_found()
    scale = scale_max_for_source(src)
    if registry.is_receiver(src.source_type):
        ring = state.ingest_service.recent_events_for_source(src.id, BUFFER_FILTER_SCAN)
        ev = _pick(list(ring), event_id, index)
        return _view(source_id, name, event_id, index, ev, None if ev is not None else "aged_out", scale)

    labels: dict[str, str] = {}

    async def read() -> RawEvent | None:
        async with open_pull_connector(src, state.es_client_for_source) as conn:
            labels.update(feed_labels_of(conn))
            return await _read_connector(conn, prefs, event_id, index)

    try:
        ev = await asyncio.wait_for(read(), timeout=READ_TIMEOUT_S)
    except Exception as exc:  # noqa: BLE001 (a failed or slow source is reported, not raised)
        logger.info("log event read failed on %s: %s", source_id, exc)
        return _view(source_id, name, event_id, index, None, "source_unavailable", scale)
    return _view(source_id, name, event_id, index, ev, scale_max=scale, feed_labels=labels)


@router.get("/logs/event", response_model=LogEventView)
async def log_event(
    request: Request,
    source_id: str = Query(max_length=128, description="The source that holds the event."),
    id: str = Query(max_length=_MAX_ID_CHARS, description="The event's native id."),  # noqa: A002
    index: str | None = Query(default=None, max_length=255, description="The index it came from, if any."),
    state: AppState = Depends(get_state),
    _sources=Depends(_READ_SOURCES),
) -> LogEventView:
    """One raw event for the analyst's "View event" (see the module docstring). 400 for
    a malformed id or index, 404 for a source not visible in the active view."""
    if not _SOURCE_ID_RE.fullmatch(source_id):
        raise _bad("log_event_bad_source", "The source id is not valid.")
    if not _plain_id(id):
        raise _bad("log_event_bad_id", "The event id must be one line of at most 512 characters.")
    index = index or None
    if index is not None and not _INDEX_RE.fullmatch(index):
        raise _bad("log_event_bad_index", "The index name is not valid.")
    if state.demo_active:
        view = await _demo_event(state, source_id, id, index)
    else:
        view = await _tenant_event(state, source_id, id, index)
    if view.available:
        await RECORDER.note_event(
            state.audit, actor=current_username(request) or "analyst", source_id=source_id,
            source_name=view.source_name or source_id, event_id=id, context=audit_context(request),
        )
    return view
