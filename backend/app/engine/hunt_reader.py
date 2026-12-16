"""The hunting read driver (Round 20, HUNT SPEC 4.12.4, HUNT-D2, HUNT-D7, HUNT-D15).

One read is one primitive call against one source (HUNT-D7). This module runs one read:

* a native read enters ONE ``read_scope`` (LOGS 4.4): the limiter permit is taken once,
  under the caller's read class (chat's, or ``review`` with the review's deadline and
  reserve), and one read record is watched, so the ``before_send`` callback (chat's
  registry callback, or the review's own) writes the read's one ``ES_QUERY`` row BEFORE its
  first request leaves (``connectors.base.announce_send``, R20-D5, #2). Every request goes
  through ``ElasticConnector._send_logs`` on the read-only client (#1); no HUNT module calls
  ``search_logs`` or ``aggregate_composite`` itself;
* a ring read watches its own record and announces itself (``announce_send(None, "ring",
  metered=False)``) before it reads the held events, so its row is written first too.

A read never sends more than its primitive's request budget (at most 12). Its deadline
covers the permit wait and every request; the time left is sent as each body's ``timeout``,
so a slow shard answers "at least" instead of the read timing out. A refused read
(``SourceBusy``, ``AuditWriteFailed``) sends nothing and says so.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from ..connectors.base import AuditWriteFailed, BeforeSend, ReadNotScoped, announce_send, before_send_scope
from ..connectors.base import current_read_class_info
from .hunt_primitives import (
    MAX_REQUESTS_PER_READ,
    HeldEvent,
    RING_HISTORY_SENTENCE,
    NotSearchable,
    Primitive,
    PrimitiveResult,
    Reply,
    RingScope,
    Scope,
    body_sha256,
    dotted,
)
from .source_read_limiter import SourceBusy, read_scope

logger = logging.getLogger("tlsoc.engine.hunt_reader")

#: A read's deadline when neither the caller nor the read class names one.
DEFAULT_READ_SECONDS = 20.0
#: A request is not sent with less than this left (it could not answer in time).
MIN_REQUEST_SECONDS = 0.25
#: The first request body kept on the read record (the review's ``query_text``), in characters.
FIRST_BODY_CHARS = 4_000
BUSY_SENTENCE = "Not read: the source was busy."
AUDIT_SENTENCE = AuditWriteFailed.sentence
TIMEOUT_SENTENCE = "Not read: the source did not answer in time."
ERROR_SENTENCE = "Not read: the source did not answer."
#: A push ring none of whose held events falls in the window (it keeps only its newest 500):
#: the hunt could not look there, so it is a data gap, never a zero (PUSH-01).
RING_EMPTY_WINDOW_SENTENCE = ("Not read: this push source keeps only its newest 500 events, and none of them "
                              "falls in this window.")
#: A push ring whose events in the window lack a field the read needs.
RING_FIELD_SENTENCE = "this source has no field {fields} in the events it holds for this window"


def canonical_json(body: Mapping[str, Any]) -> str:
    return json.dumps(body, sort_keys=True, separators=(",", ":"), default=str)


@dataclass
class ReadOptions:
    """How one read runs. ``read_class`` ``None`` uses the task's class (chat's registry sets
    ``chat``); the review passes ``READ_CLASS_REVIEW``, a deadline (read start plus
    ``read_deadline_seconds``) and ``reserve_s`` (half the read deadline plus one second, so
    half the read's time is left for its requests), and its ``before_send`` callback.
    ``record`` is copied into the read record before the first send (the review's slot,
    primitive, window and plan), where the callback reads it."""

    read_class: str | None = None
    deadline: float | None = None
    reserve_s: float = 0.0
    before_send: BeforeSend | None = None
    record: Mapping[str, Any] | None = None
    request_budget: int = MAX_REQUESTS_PER_READ
    kql: str | None = None


@dataclass
class ReadResult:
    """One read's outcome. ``status``: ``ok``, ``busy`` or ``audit_failed`` (refused before
    any send), ``timeout`` or ``error`` (nothing answered), ``not_searchable`` (this source
    cannot answer this primitive, with ``reason``)."""

    source_id: str
    source_name: str
    mode: str
    status: str = "ok"
    reason: str | None = None
    result: PrimitiveResult | None = None
    requests: int = 0
    request_hashes: list[str] = field(default_factory=list)
    first_body: dict[str, Any] | None = None
    kql: str | None = None
    seconds: float = 0.0
    record: dict[str, Any] = field(default_factory=dict)
    #: A ring read that could not look for lack of data (``fields`` of :func:`read_ring`):
    #: the fields its events in the window lack (every asked field when it held none).
    missing: list[str] = field(default_factory=list)

    @property
    def data_gap(self) -> bool:
        """The source holds no data this read needs: a data gap, never a failed read."""
        return self.status == "not_searchable" and bool(self.missing)

    @property
    def answered(self) -> bool:
        return self.status == "ok" and self.result is not None

    @property
    def cut(self) -> bool:
        return self.result is not None and self.result.cut

    @property
    def read_id(self) -> str | None:
        rid = self.record.get("read_id") if isinstance(self.record, Mapping) else None
        return str(rid) if rid else None


def _deadline(opts: ReadOptions) -> float:
    if opts.deadline is not None:
        return float(opts.deadline)
    info = current_read_class_info()
    if info is not None and info[1] is not None:
        return float(info[1])
    return time.monotonic() + DEFAULT_READ_SECONDS


def _refused(result: ReadResult, exc: BaseException) -> ReadResult:
    if isinstance(exc, SourceBusy):
        result.status, result.reason = "busy", BUSY_SENTENCE
    else:
        result.status, result.reason = "audit_failed", AUDIT_SENTENCE
    return result


async def read_native(conn: Any, pattern: str, primitive: Primitive, scope: Scope, *, source_id: str,
                      source_name: str = "", opts: ReadOptions | None = None) -> ReadResult:
    """Run ``primitive`` against one native source (an ``ElasticConnector``) as ONE read."""
    opts = opts or ReadOptions()
    started = time.monotonic()
    out = ReadResult(source_id=str(source_id), source_name=source_name or str(source_id), mode="native",
                     kql=opts.kql)
    deadline = _deadline(opts)
    budget = max(1, min(int(opts.request_budget or MAX_REQUESTS_PER_READ), MAX_REQUESTS_PER_READ,
                        primitive.budget))
    result = primitive.result
    async with contextlib.AsyncExitStack() as stack:
        if opts.before_send is not None:
            stack.enter_context(before_send_scope(opts.before_send))
        try:
            granted = await stack.enter_async_context(read_scope(
                out.source_id, read_class=opts.read_class, deadline=deadline, reserve_s=opts.reserve_s))
        except SourceBusy as exc:
            out.seconds = time.monotonic() - started
            return _refused(out, exc)
        record = granted.record
        out.record = record
        record.update({k: v for k, v in (opts.record or {}).items() if not str(k).startswith("_")})
        record.setdefault("primitive", primitive.name)
        record["phases"] = list(primitive.phases)
        record["request_budget"] = budget
        if opts.kql:
            record["kql"] = opts.kql
        gen = primitive.plan(scope)
        try:
            request = next(gen)
        except StopIteration:
            out.result = result
            out.seconds = time.monotonic() - started
            return out
        while True:
            if out.requests >= budget:
                result.capped = True
                result.note("the read reached its request budget")
                gen.close()
                break
            left = deadline - time.monotonic()
            if left < MIN_REQUEST_SECONDS:
                if out.requests == 0:
                    out.status, out.reason = "timeout", TIMEOUT_SENTENCE
                result.window_cut = result.window_cut or not request.history
                result.history_cut = result.history_cut or request.history
                result.note("the read's time ran out before every request was sent, so its figures are a lower "
                            "bound")
                gen.close()
                break
            body = dict(request.body)
            body["timeout"] = f"{max(1, int(left * 1000) - 100)}ms"
            if out.requests == 0:
                out.first_body = body
                record["first_body"] = canonical_json(body)[:FIRST_BODY_CHARS]
            out.request_hashes.append(body_sha256(body))
            try:
                resp = await asyncio.wait_for(conn._send_logs(pattern, body, opts.kql), timeout=left)
                reply = Reply.of(resp)
            except (AuditWriteFailed, ReadNotScoped) as exc:
                # Refused at the seam (the pre-send row could not be written): nothing was sent.
                logger.warning("hunt read of %s refused before its send: %s", out.source_id, type(exc).__name__)
                out.request_hashes.pop()
                if out.requests == 0:
                    out.seconds = time.monotonic() - started
                    gen.close()
                    return _refused(out, AuditWriteFailed())
                reply = Reply.failure()
            except asyncio.TimeoutError:
                reply = Reply.failure()
                if out.requests == 0:
                    out.status, out.reason = "timeout", TIMEOUT_SENTENCE
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 - one source degrades alone (#11)
                logger.info("hunt read of %s failed: %s", out.source_id, type(exc).__name__)
                reply = Reply.failure()
                if out.requests == 0:
                    out.status, out.reason = "error", ERROR_SENTENCE
            out.requests += 1
            result.requests = out.requests
            try:
                request = gen.send(reply)
            except StopIteration:
                break
    out.result = result
    out.seconds = time.monotonic() - started
    return out


async def read_ring(reader: Callable[[int, int], Any], primitive: Primitive, scope: RingScope, *,
                    source_id: str, source_name: str = "", opts: ReadOptions | None = None,
                    lookback_ms: int = 0, fields: Sequence[str] = ()) -> ReadResult:
    """Run ``primitive`` over a push ring's held events (never metered, LOGS-D6): its own
    watched record, announced before the ring is read. A history primitive answers
    ``not_searchable`` (a ring keeps only its newest 500 events).

    ``fields`` (the fields the read needs): a ring's fields are not known before it is read,
    so they are checked on its events in the window once it is. None of them in the window,
    or none holding a needed field, is ``not_searchable`` with ``missing`` set: a data gap,
    as for an Elasticsearch source without the field, never a zero."""
    opts = opts or ReadOptions()
    started = time.monotonic()
    out = ReadResult(source_id=str(source_id), source_name=source_name or str(source_id), mode="ring", kql=None)
    async with contextlib.AsyncExitStack() as stack:
        if opts.before_send is not None:
            stack.enter_context(before_send_scope(opts.before_send))
        try:
            granted = await stack.enter_async_context(read_scope(out.source_id, metered=False))
        except SourceBusy as exc:  # pragma: no cover - a memory read takes no permit
            return _refused(out, exc)
        record = granted.record
        out.record = record
        record.update({k: v for k, v in (opts.record or {}).items() if not str(k).startswith("_")})
        record.setdefault("primitive", primitive.name)
        if not primitive.ring_ok:
            # A history read: the ring is never read for it (it keeps only its newest events).
            out.status, out.reason = "not_searchable", RING_HISTORY_SENTENCE
            out.seconds = time.monotonic() - started
            return out
        try:
            await announce_send(None, "ring", source_id=out.source_id, metered=False)
        except AuditWriteFailed as exc:
            return _refused(out, exc)
        try:
            events: Sequence[HeldEvent] = await reader(scope.from_ms - lookback_ms, scope.to_ms)
        except Exception as exc:  # noqa: BLE001
            logger.info("hunt ring read of %s failed: %s", out.source_id, type(exc).__name__)
            out.status, out.reason = "error", ERROR_SENTENCE
            out.seconds = time.monotonic() - started
            return out
        gap = _ring_gap(events, scope, fields)
        if gap is not None:
            out.status, out.reason, out.missing = "not_searchable", gap[0], gap[1]
            out.seconds = time.monotonic() - started
            return out
        try:
            primitive.run_python(list(events), scope)
        except NotSearchable as exc:
            out.status, out.reason = "not_searchable", exc.reason
            out.seconds = time.monotonic() - started
            return out
        primitive.result.note("a push source keeps only its newest 500 events: these figures cover what it holds")
        out.result = primitive.result
    out.seconds = time.monotonic() - started
    return out


def _ring_gap(events: Sequence[HeldEvent], scope: RingScope,
              fields: Sequence[str]) -> tuple[str, list[str]] | None:
    """``(reason, missing fields)`` when the ring's events in the window cannot answer a read
    that needs ``fields``, else ``None`` (no field asked: nothing is checked)."""
    wanted = [f for f in dict.fromkeys(fields) if f and not str(f).startswith("@")]
    if not wanted:
        return None
    held = [ev for ev in events if scope.from_ms <= int(ev.timestamp_millis) < scope.to_ms]
    if not held:
        return RING_EMPTY_WINDOW_SENTENCE, wanted
    missing = [f for f in wanted if not any(dotted(ev.source, f) not in (None, "", []) for ev in held)]
    if missing:
        return RING_FIELD_SENTENCE.format(fields=", ".join(missing)), missing
    return None


__all__ = [
    "AUDIT_SENTENCE", "BUSY_SENTENCE", "DEFAULT_READ_SECONDS", "ERROR_SENTENCE", "RING_EMPTY_WINDOW_SENTENCE",
    "RING_FIELD_SENTENCE", "ReadOptions", "ReadResult", "TIMEOUT_SENTENCE", "canonical_json", "read_native",
    "read_ring",
]
