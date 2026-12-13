"""The Logs explorer routes (Round 19 EVT SPEC 4.4, 4.5, 4.9).

    POST /api/logs/explore/parse        the query parsed and checked (capabilities only)
    POST /api/logs/explore/search       rows, totals and the paging cursor; ``since`` for Live
    POST /api/logs/explore/histogram    the volume chart (level, role, source or matched-as split)
    POST /api/logs/explore/fields       field presence, top values and distinct counts
    GET  /api/logs/explore/catalog      every field name and type, the virtual fields, Common fields
    POST /api/logs/explore/values       up to 10 values for autocomplete
    GET  /api/logs/explore/context      the events around one event

Every route needs ``sources:read``. The query is the HUNT-04 filter grammar
(``connectors/filter_grammar.py``) and the engine is ``engine/log_explore.py``: every read
is on a read-only client (#1), nothing is sent to a model (#6, #7), nothing is written
except the audit.

One read is one route call, held from its arrival to its answer. A call of the same
viewer, route and ``lane`` supersedes the one in flight (``409 logs_superseded``; its
source reads stop); beyond 12 calls in flight per viewer or 32 per process the answer is
``429 logs_busy`` with ``Retry-After: 2``. The Console ends each lane with its page's own
id (``rows-k3j9x2``), so a second tab, or a second person while sign-in is off, never
replaces the first page's read, and a page retries a 409 its own signal did not cause.

Audit (#2, D19): every route that returns event data or values writes one coalesced
``logs.searched`` row per viewer, normalised query and set of sources read per ten
minutes, after the read and before the answer; ``/context`` writes ``logs.event_viewed``;
``/parse``, ``/catalog`` and the fixed-list answers of ``/values`` write nothing. The rows
go to ``state.audit``, the Demo audit while Demo Mode is on.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..audit.context import audit_context
from ..audit.views import ViewRecorder, quoted
from ..connectors import filter_grammar as fg
from ..connectors.entity_fields import valid_field_path
from ..constants import ActionType
from ..engine import log_explore as lx
from ..models import (
    AuditTarget,
    LogContextResult,
    LogExploreRequest,
    LogExploreResult,
    LogFieldCatalog,
    LogFieldsRequest,
    LogFieldsResult,
    LogHistogramRequest,
    LogHistogramResult,
    LogParseRequest,
    LogQueryParse,
    LogValuesRequest,
    LogValuesResult,
)
from ..state import AppState
from . import routes_log_event as rle
from .deps import current_username, get_state, require_permission

logger = logging.getLogger("tlsoc.api.logs_explore")

router = APIRouter(prefix="/api/logs/explore")

_READ_SOURCES = require_permission("sources", "read")

SEARCH_ACTION = "logs.searched"
SEARCH_SURFACE = "logs"
SEARCH_COALESCE_SECONDS = 600.0
QUERY_TEXT_MAX = 2_000
SOURCE_IDS_MAX = 32

_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _range_words(from_ms: int, to_ms: int) -> str:
    """``12 Dec 2026 09:00 to 10:00 UTC`` (the second day written only when it differs)."""
    a = datetime.fromtimestamp(from_ms / 1000.0, tz=UTC)
    b = datetime.fromtimestamp(to_ms / 1000.0, tz=UTC)
    head = f"{a.day} {_MONTHS[a.month - 1]} {a.year} {a.hour:02d}:{a.minute:02d}"
    if a.date() == b.date():
        return f"{head} to {b.hour:02d}:{b.minute:02d} UTC"
    return f"{head} to {b.day} {_MONTHS[b.month - 1]} {b.year} {b.hour:02d}:{b.minute:02d} UTC"


class LogSearchRecorder(ViewRecorder):
    """One ``logs.searched`` row per viewer, normalised query and sorted set of sources
    read per ten minutes (the audit log's bounded, process-local coalescing map)."""

    def __init__(self) -> None:
        super().__init__(window=SEARCH_COALESCE_SECONDS, action=SEARCH_ACTION, surface=SEARCH_SURFACE,
                         action_type=ActionType.AUDIT_VIEW)

    async def note_search(
        self, audit: Any, *, actor: str, q: str, normalised: str, source_ids: list[str], window: lx.Window,
        sort: str, via: str, partial: bool, context: Any = None,
    ) -> bool:
        """Write the row unless this viewer wrote one for the same query and sources in
        the window. Returns whether a row was written. Never raises."""
        ids = sorted(dict.fromkeys(str(s) for s in source_ids))
        if not ids:
            return False
        view = {"qh": lx.sha(normalised), "src": ids}
        key = self.key(actor, view)
        now = self._clock()
        if not self._due(key, now):
            return False
        self._pending.add(key)
        count = len(ids)
        phrase = quoted(q, limit=120) if q.strip() else "everything"
        summary = (f"Searched the logs: {phrase} in {count} source{'s' if count != 1 else ''}, "
                   f"{_range_words(window.from_ms, window.to_ms)}.")
        try:
            await audit.record_strict(
                action_type=self.action_type, surface=self.surface, actor=actor, actor_type="human",
                action=self.action, outcome="partial" if partial else "success",
                source_id=ids[0] if count == 1 else None,
                target=AuditTarget(type="logs", id="explorer", label="Logs"),
                result_summary=summary,
                tool_input={"q": q[:QUERY_TEXT_MAX], "source_ids": ids[:SOURCE_IDS_MAX],
                            "from": lx.iso_ms(window.from_ms), "to": lx.iso_ms(window.to_ms), "sort": sort,
                            "via": via},
                actor_role=getattr(context, "actor_role", None), client=getattr(context, "client", None),
                session_ref=getattr(context, "session_ref", None),
                request_id=getattr(context, "request_id", None),
            )
        except Exception as exc:  # noqa: BLE001 (searching is a read; never fail it)
            self.dropped += 1
            logger.warning("%s row dropped (%d so far): %s", self.action, self.dropped, exc)
            return False
        finally:
            self._pending.discard(key)
        self.written += 1
        self._remember(key, now)
        return True


#: The process's recorder (tests reset it).
RECORDER = LogSearchRecorder()


class InFlight:
    """The process-local registry of explorer calls in flight, per (viewer, route, lane)."""

    def __init__(self) -> None:
        self.calls: dict[tuple[str, str, str], asyncio.Task[Any]] = {}

    def _live(self) -> list[tuple[str, str, str]]:
        for key in [k for k, task in self.calls.items() if task.done()]:
            self.calls.pop(key, None)
        return list(self.calls)

    async def run(self, actor: str, route: str, lane: str, work: Callable[[], Awaitable[Any]]) -> Any:
        key = (actor, route, lane)
        older = self.calls.pop(key, None)
        if older is not None and not older.done():
            older.cancel()
        live = self._live()
        if sum(1 for k in live if k[0] == actor) >= lx.PER_VIEWER_READS or len(live) >= lx.PROCESS_READS:
            raise HTTPException(
                status_code=429, headers={"Retry-After": str(lx.RETRY_AFTER_S)},
                detail={"code": "logs_busy",
                        "message": "Several log searches are still running for you. Wait a moment and try again."},
            )
        task: asyncio.Task[Any] = asyncio.ensure_future(work())
        self.calls[key] = task
        try:
            return await task
        except asyncio.CancelledError:
            current = asyncio.current_task()
            if task.cancelled() and (current is None or not current.cancelling()):
                raise HTTPException(status_code=409, detail={
                    "code": "logs_superseded", "message": "A newer search replaced this one."}) from None
            task.cancel()
            raise
        finally:
            if self.calls.get(key) is task:
                self.calls.pop(key, None)

    def reset(self) -> None:
        for task in self.calls.values():
            if not task.done():
                task.cancel()
        self.calls.clear()


INFLIGHT = InFlight()


def _http(exc: lx.ExploreError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=exc.detail())


def _actor(request: Request) -> str:
    return current_username(request) or "analyst"


def _check_paths(paths: list[str]) -> None:
    if any(not valid_field_path(p) for p in paths):
        raise HTTPException(status_code=400, detail={"code": "logs_columns_invalid",
                                                     "message": "A column must be a field name."})


def _read_ids(statuses: list[dict[str, Any]]) -> tuple[list[str], bool]:
    """The sources a call read (attempted, failed included) and whether any failed."""
    read = [s["source_id"] for s in statuses if not s.get("skipped") and (s.get("total") is not None
                                                                          or s.get("ok") is False)]
    partial = any(s.get("ok") is False for s in statuses)
    return read, partial


async def _guarded(actor: str, route: str, lane: str | None, work: Callable[[], Awaitable[Any]]) -> Any:
    try:
        return await INFLIGHT.run(actor, route, lane or route, work)
    except lx.ExploreError as exc:
        raise _http(exc) from None


# --------------------------------------------------------------------------- #
# Parse
# --------------------------------------------------------------------------- #
@router.post("/parse", response_model=LogQueryParse)
async def explore_parse(
    body: LogParseRequest, request: Request, state: AppState = Depends(get_state), _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    """The query parsed and checked against the sources' field capabilities (cached);
    no event data is read and nothing is audited."""
    actor = _actor(request)

    async def work() -> dict[str, Any]:
        parsed = fg.parse(body.q)
        targets = lx.explore_targets(state, fg.named_sources(parsed.ast))
        if parsed.ast is None or not targets:
            return parsed.as_dict()
        now = lx.server_now_ms()
        window = lx.Window(now - lx.EXPLORE_WINDOW_MAX_DAYS * 86_400_000, now, now)
        async with contextlib.AsyncExitStack() as stack:
            prepared = await lx.open_all(state, stack, parsed, window=window,
                                         timeout_s=lx.clamp_timeout(None, "parse"), targets=targets)
        # The conditions that parsed are checked even beside a syntax error, so a person
        # sees every problem at once.
        issues = [*parsed.issues, *fg.check_query(parsed, lx.source_infos(prepared), now_ms=window.now_ms)]
        if parsed.ok:
            issues = lx.python_match_read(issues, prepared, parsed)
        out = parsed.as_dict()
        out["issues"] = [i.as_dict() for i in sorted(issues, key=lambda i: (i.start, i.end))]
        out["ok"] = not any(i.severity == "error" for i in issues)
        return out

    return await _guarded(actor, "parse", None, work)


# --------------------------------------------------------------------------- #
# Search
# --------------------------------------------------------------------------- #
@router.post("/search", response_model=LogExploreResult)
async def explore_search(
    body: LogExploreRequest, request: Request, state: AppState = Depends(get_state), _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    """Rows, totals and the cursor of the next page (EVT SPEC 4.6). With ``since`` the
    rows at or after it and ``newer`` (Live), with no cursor."""
    actor = _actor(request)
    _check_paths(list(body.columns))

    async def work() -> dict[str, Any]:
        from ..utils import relative_to_millis_strict

        key = state.export_cursor_signing_key
        cursor = None
        live = body.since is not None
        if body.cursor and not live:
            cursor = lx.decode_cursor(body.cursor, key)
        now_ms = int(cursor["nw"]) if cursor is not None else body.now_ms
        window = lx.resolve_window(body.from_, body.to, now_ms)
        parsed_early = fg.parse(body.q)
        base = {"v": 1, "sub": lx.sha(actor), "qh": lx.sha(parsed_early.normalised),
                "w": [window.from_ms, window.to_ms], "nw": window.now_ms, "d": state.demo_run_id or ""}
        if cursor is not None and any(cursor.get(k) != v for k, v in (*base.items(), ("s", body.sort))):
            raise lx.ExploreError(400, "logs_cursor_invalid", "This page cannot continue. Search again.",
                                  reason="mismatch")
        since_ms = None
        if live:
            since_ms = relative_to_millis_strict(body.since,
                                                 now=datetime.fromtimestamp(window.now_ms / 1000, tz=UTC))
            if since_ms is None:
                raise lx.ExploreError(400, "logs_window_invalid", "The time range is not valid.")
        timeout = lx.clamp_timeout(body.timeout_s, "search")
        async with contextlib.AsyncExitStack() as stack:
            req = await lx.prepare(state, stack, q=body.q, window=window, timeout_s=timeout)
            result = await lx.search(req, sort=body.sort, size=body.size, columns=list(body.columns),
                                     cursor=cursor, since_ms=since_ms, cursor_base=base, signing_key=key)
        read, partial = _read_ids(result["sources"])
        await RECORDER.note_search(state.audit, actor=actor, q=body.q, normalised=req.parsed.normalised,
                                   source_ids=read, window=window, sort=body.sort, via="search", partial=partial,
                                   context=audit_context(request))
        return result

    return await _guarded(actor, "search", body.lane, work)


# --------------------------------------------------------------------------- #
# Histogram
# --------------------------------------------------------------------------- #
@router.post("/histogram", response_model=LogHistogramResult)
async def explore_histogram(
    body: LogHistogramRequest, request: Request, state: AppState = Depends(get_state),
    _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    actor = _actor(request)

    async def work() -> dict[str, Any]:
        window = lx.resolve_window(body.from_, body.to, body.now_ms)
        if body.split == "matched_as" and fg.parse(body.q).entity is None:
            raise lx.ExploreError(400, "logs_split_unavailable",
                                  "Matched as needs exactly one entity condition, such as @ip:10.0.0.1.")
        timeout = lx.clamp_timeout(body.timeout_s, "histogram")
        async with contextlib.AsyncExitStack() as stack:
            req = await lx.prepare(state, stack, q=body.q, window=window, timeout_s=timeout,
                                   need_indices=body.split == "role")
            result = await lx.histogram(req, split=body.split, zone=body.zone)
        read, partial = _read_ids(result["sources"])
        await RECORDER.note_search(state.audit, actor=actor, q=body.q, normalised=req.parsed.normalised,
                                   source_ids=read, window=window, sort="desc", via="histogram",
                                   partial=partial, context=audit_context(request))
        return result

    return await _guarded(actor, "histogram", body.lane, work)


# --------------------------------------------------------------------------- #
# Fields
# --------------------------------------------------------------------------- #
@router.post("/fields", response_model=LogFieldsResult)
async def explore_fields(
    body: LogFieldsRequest, request: Request, state: AppState = Depends(get_state), _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    actor = _actor(request)
    _check_paths([*body.paths, *body.top])

    async def work() -> dict[str, Any]:
        window = lx.resolve_window(body.from_, body.to, body.now_ms)
        timeout = lx.clamp_timeout(body.timeout_s, "fields")
        async with contextlib.AsyncExitStack() as stack:
            req = await lx.prepare(state, stack, q=body.q, window=window, timeout_s=timeout)
            result = await lx.field_stats(req, paths=list(body.paths), top=list(body.top))
        read, partial = _read_ids(result["sources"])
        await RECORDER.note_search(state.audit, actor=actor, q=body.q, normalised=req.parsed.normalised,
                                   source_ids=read, window=window, sort="desc", via="fields", partial=partial,
                                   context=audit_context(request))
        return result

    return await _guarded(actor, "fields", body.lane, work)


# --------------------------------------------------------------------------- #
# Catalog
# --------------------------------------------------------------------------- #
@router.get("/catalog", response_model=LogFieldCatalog)
async def explore_catalog(
    request: Request,
    lane: str | None = Query(default=None, pattern=r"^[a-z][a-z0-9-]{0,23}$"),
    state: AppState = Depends(get_state), _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    """Field names and types only: not audited."""
    actor = _actor(request)

    async def work() -> dict[str, Any]:
        async with contextlib.AsyncExitStack() as stack:
            return await lx.catalog(state, stack, timeout_s=lx.clamp_timeout(None, "catalog"))

    return await _guarded(actor, "catalog", lane, work)


# --------------------------------------------------------------------------- #
# Values
# --------------------------------------------------------------------------- #
@router.post("/values", response_model=LogValuesResult)
async def explore_values(
    body: LogValuesRequest, request: Request, state: AppState = Depends(get_state), _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    actor = _actor(request)
    if not (body.field in fg.VIRTUAL_FIELDS or valid_field_path(body.field)):
        raise HTTPException(status_code=400, detail={"code": "logs_columns_invalid",
                                                     "message": "A column must be a field name."})

    async def work() -> dict[str, Any]:
        window = lx.resolve_window(body.from_, body.to, body.now_ms)
        timeout = lx.clamp_timeout(body.timeout_s, "values")
        if body.field in ("@level", "@role", "@source", "@feed"):
            targets = lx.explore_targets(state)
            feeds: dict[str, list[str]] = {}
            if body.field == "@feed":
                async with contextlib.AsyncExitStack() as stack:
                    for target in targets:
                        if target.mode != "native":
                            continue
                        try:
                            opened = await lx.open_target(state, stack, target, timeout)
                        except Exception:  # noqa: BLE001
                            continue
                        feeds[target.source_id] = [f.id for f in opened.feeds]
            return {"values": lx.fixed_values(body.field, targets, feeds, body.prefix) or [], "basis": "fixed"}
        async with contextlib.AsyncExitStack() as stack:
            req = await lx.prepare(state, stack, q=body.q, window=window, timeout_s=timeout)
            result = await lx.values(req, field_name=body.field, prefix=body.prefix)
        read = result.pop("read", [])
        await RECORDER.note_search(state.audit, actor=actor, q=body.q, normalised=req.parsed.normalised,
                                   source_ids=read, window=window, sort="desc", via="values",
                                   partial=result["basis"] == "partial", context=audit_context(request))
        return result

    return await _guarded(actor, "values", body.lane, work)


# --------------------------------------------------------------------------- #
# Context
# --------------------------------------------------------------------------- #
@router.get("/context", response_model=LogContextResult)
async def explore_context(
    request: Request,
    source_id: str = Query(max_length=128),
    id: str = Query(max_length=512),
    index: str | None = Query(default=None, max_length=255),
    before: int = 10,
    after: int = 10,
    same: str = Query(default="source", pattern=r"^(source|host|user)$"),
    lane: str | None = Query(default=None, pattern=r"^[a-z][a-z0-9-]{0,23}$"),
    state: AppState = Depends(get_state), _s=Depends(_READ_SOURCES),
) -> dict[str, Any]:
    """The events around one event, checked as ``GET /api/logs/event`` checks its
    parameters; writes ``logs.event_viewed``."""
    actor = _actor(request)
    if not rle._SOURCE_ID_RE.fullmatch(source_id):
        raise rle._bad("log_event_bad_source", "The source id is not valid.")
    if not rle._plain_id(id):
        raise rle._bad("log_event_bad_id", "The event id must be one line of at most 512 characters.")
    index = index or None
    if index is not None and not rle._INDEX_RE.fullmatch(index):
        raise rle._bad("log_event_bad_index", "The index name is not valid.")
    before = max(0, min(int(before), lx.CONTEXT_MAX))
    after = max(0, min(int(after), lx.CONTEXT_MAX))

    async def work() -> dict[str, Any]:
        target = next((t for t in lx.explore_targets(state, [source_id]) if t.source_id == source_id), None)
        if target is None:
            raise HTTPException(status_code=404, detail="Source not found")
        timeout = lx.clamp_timeout(None, "context")
        async with contextlib.AsyncExitStack() as stack:
            try:
                prepared = await lx.open_target(state, stack, target, timeout)
            except Exception:  # noqa: BLE001 (a failed source is reported, never raised)
                return {"source_id": source_id, "source_name": target.source_name, "available": False,
                        "reason": "source_unavailable", "same": same}
            result = await lx.context(prepared, event_id=id, index=index, before=before, after=after, same=same,
                                      timeout_s=timeout)
        if result.get("available"):
            await rle.RECORDER.note_event(state.audit, actor=actor, source_id=source_id,
                                          source_name=target.source_name, event_id=id,
                                          context=audit_context(request))
        return result

    return await _guarded(actor, "context", lane, work)
