"""Shared helpers for the Round 19 Logs explorer tests (EVT SPEC 7.1).

Native targets are the real ``ElasticConnector`` over the in-memory client, wrapped so a
test can count, fail, slow down or record reads; ring targets hold ``RawEvent`` lists."""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Callable
from types import SimpleNamespace
from typing import Any

from app.config import Preferences
from app.connectors.elastic import ElasticConnector
from app.engine import log_explore as lx
from app.es.fake import InMemoryESClient
from app.models import RawEvent

BASE_MS = 1_797_000_000_000


class StatusError(Exception):
    """An error with an HTTP status, as the Elasticsearch driver raises it."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status


class Recording(InMemoryESClient):
    """The in-memory client that records every search body and can fail or stall."""

    def __init__(self) -> None:
        super().__init__()
        self.bodies: list[dict[str, Any]] = []
        self.fail_on: Callable[[int, dict[str, Any]], BaseException | None] | None = None
        self.delay_s = 0.0
        self.canned: Callable[[dict[str, Any]], dict[str, Any] | None] | None = None

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        self.bodies.append(body)
        if self.fail_on is not None:
            error = self.fail_on(len(self.bodies), body)
            if error is not None:
                raise error
        if self.delay_s:
            await asyncio.sleep(self.delay_s)
        if self.canned is not None:
            answer = self.canned(body)
            if answer is not None:
                return answer
        return await super().search_logs(index, body)


def iso(ms: int) -> str:
    return lx.iso_ms(ms)


def doc(ms: int, **fields: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"@timestamp": iso(ms), "event": {"severity": fields.pop("severity", 5),
                                                             "outcome": fields.pop("outcome", "success")},
                           "message": fields.pop("message", f"event at {ms}")}
    out.update(fields)
    return out


def native_target(sid: str, client: InMemoryESClient, *, config: dict[str, Any] | None = None,
                  order: int = 0, source_type: str = "elasticsearch") -> lx.ExploreTarget:
    conn = ElasticConnector(client, config={"display_name": sid.upper(), "data_view_pattern": f"{sid}-*",
                                            "time_field": "@timestamp", **(config or {})}, connector_id=sid)

    @contextlib.asynccontextmanager
    async def _open():
        yield conn

    return lx.ExploreTarget(sid, sid.upper(), "native", source_type=source_type, opener=_open, order=order)


def ring_target(sid: str, events: list[RawEvent], *, order: int = 0, relation: str = "gte",
                push_role: str | None = None) -> lx.ExploreTarget:
    async def _held(start: int | None, end: int | None) -> list[RawEvent]:
        return [ev for ev in events if (start is None or ev.timestamp_millis >= start)
                and (end is None or ev.timestamp_millis <= end)]

    return lx.ExploreTarget(sid, sid.upper(), "ring", ring_relation=relation, push_role=push_role, held=_held,
                            order=order)


def ring_event(eid: str, ms: int, **source: Any) -> RawEvent:
    return RawEvent(id=eid, index="ring", source={"@timestamp": iso(ms), **source}, timestamp_millis=ms,
                    ip=source.get("src_ip"), user=source.get("user"), host=source.get("host"),
                    severity=float(source.get("severity", 0)))


def state(prefs: Preferences | None = None) -> SimpleNamespace:
    return SimpleNamespace(demo_active=False, execution_prefs=prefs or Preferences(), demo_run_id=None,
                           export_cursor_signing_key=b"test-key")


async def run(targets: list[lx.ExploreTarget], q: str = "", *, frm: int, to: int, now: int | None = None,
              timeout_s: float = 5.0, call: Callable[[lx.Request], Any]) -> Any:
    window = lx.Window(frm, to, now if now is not None else to)
    async with contextlib.AsyncExitStack() as stack:
        request = await lx.prepare(state(), stack, q=q, window=window, timeout_s=timeout_s, targets=targets)
        return await call(request)


async def page_all(targets: list[lx.ExploreTarget], q: str = "", *, frm: int, to: int, size: int, sort: str = "desc",
                   key: bytes = b"test-key", limit_pages: int = 100) -> list[dict[str, Any]]:
    """Every page of a search, through the cursor; returns the page envelopes."""
    pages: list[dict[str, Any]] = []
    cursor = None
    base = {"v": 1, "sub": "x", "qh": "q", "w": [frm, to], "nw": to, "d": ""}
    for _ in range(limit_pages):
        result = await run(targets, q, frm=frm, to=to, call=lambda req, c=cursor: lx.search(
            req, sort=sort, size=size, columns=[], cursor=c, since_ms=None, cursor_base=base, signing_key=key))
        pages.append(result)
        if not result["more"]:
            break
        cursor = lx.decode_cursor(result["cursor"], key)
    return pages
