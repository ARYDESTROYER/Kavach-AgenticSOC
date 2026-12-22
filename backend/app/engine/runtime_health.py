"""The running application's own figures for the Health page (Round 20 HEALTH, health
SPEC 4.10, 5.1 to 5.5).

Process memory only: nothing here is written to a store (HEALTH-D21). A restart starts
every counter, ring and "since" time empty.

* **Counters** (health SPEC 5.2): :class:`MinuteCounters` and the counters built on the
  same ring of 60 one-minute buckets keyed on ``time.monotonic()``: model calls per Demo
  flag (noted by the gateway after its one ledger write, HEALTH-D7), HTTP requests (the
  request id middleware), notification sends (the dispatcher), the real audit writer's
  rows (HEALTH-D12) and the cache's reads per closed family (HEALTH-D30). Each note is
  constant time, synchronous and swallows its own errors: an observer can never reach
  the call it observes.
* **Process probes** (health SPEC 5.3): :class:`ProcessProbe` reads ``/proc/self``, the
  process's own cgroup (found through ``/proc/self/cgroup``, falling back to the root of
  ``/sys/fs/cgroup``), ``resource`` and ``shutil.disk_usage``. A file that is missing
  gives ``None`` and an unknown; nothing raises. The host's load average is never read
  and ``platform.node()`` never is.
* **The store probe and sizes** (health SPEC 5.4, HEALTH-D19, HEALTH-D20): a read, never
  the readiness write sentinel.
* **The sampler** (health SPEC 5.1, HEALTH-D6): one tick every 10 s evaluates every
  section from memory; every third tick probes the store and every sixth refreshes the
  inputs that need I/O through the same caches the route uses. It keeps one hour of 10 s
  points and 24 hours of 5 minute points in fixed arrays (under 256 KiB full).
* :func:`collect` builds a :class:`~app.engine.health_assess.HealthSnapshot` for the
  sampler and the route.

Only the standard library is imported at module level: every module this one is wired
into (the gateway, the bus, the cache, the audit writers, the middleware, the
dispatcher) imports it without an import cycle. Anything from ``app`` is imported inside
the functions that need it.
"""

from __future__ import annotations

import asyncio
import bisect
import contextlib
import importlib.metadata
import logging
import math
import os
import platform as _platform
import re
import secrets as _secrets
import shutil
import sys
import threading
import time
import weakref
from array import array
from collections import deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

try:  # pragma: no cover - not on Windows
    import resource as _resource
except ImportError:  # pragma: no cover
    _resource = None  # type: ignore[assignment]

logger = logging.getLogger("tlsoc.engine.runtime_health")

# --------------------------------------------------------------------------- #
# Cadences and bounds (health SPEC 5.1)
# --------------------------------------------------------------------------- #
SAMPLE_SECONDS = 10.0
#: Every third tick (30 s) probes the store.
PROBE_EVERY = 3
#: Every sixth tick (60 s) refreshes the inputs that need I/O.
SLOW_EVERY = 6
#: Every 30th tick (5 minutes) folds the hour ring into one day point.
DAY_FOLD = 30
HOUR_POINTS = 360
DAY_POINTS = 288
STORE_PROBE_TIMEOUT_S = 2.0
REDIS_PING_TIMEOUT_S = 1.0
#: Probes kept (15 minutes at 30 s).
STORE_PROBE_KEEP = 30
#: Without a sampler the route probes the store itself, at most this often (two route
#: reads 10 s apart are two probes, health SPEC A7).
ROUTE_PROBE_TTL_S = 10.0
SIZES_TTL_S = 300.0
SIZES_TIMEOUT_S = 3.0
SUB_READ_TIMEOUT_S = 2.0
#: Route caches (health SPEC 5.5).
ROWS_TTL_S = 15.0
JOBS_TTL_S = 15.0
WORKERS_TTL_S = 15.0
BUDGET_TTL_S = 60.0
READINESS_TTL_S = 30.0
LIMITER_CLASSES: tuple[str, ...] = ("chat", "investigation", "review")
#: The most roles one counter names before the rest read ``other``.
MAX_ROLES = 12
_ROLE_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")

_INF = float("inf")
LLM_LATENCY_BOUNDS_MS: tuple[float, ...] = (
    50, 100, 200, 300, 500, 750, 1_000, 1_500, 2_000, 3_000, 5_000, 7_500, 10_000, 15_000,
    20_000, 30_000, 45_000, 60_000, 90_000, _INF,
)
REQUEST_LATENCY_BOUNDS_MS: tuple[float, ...] = (
    10, 25, 50, 100, 200, 300, 500, 750, 1_000, 2_000, 3_000, 5_000, 10_000, _INF,
)
NOTIFICATION_TYPES: tuple[str, ...] = (
    "email", "resend", "webhook", "slack", "teams", "pagerduty", "telegram", "other",
)
CACHE_FAMILIES: tuple[str, ...] = ("enrichment", "notifications", "other")
#: HEALTH-D30: the closed map of key prefixes to families. Nothing else is read from a key.
_CACHE_PREFIXES: tuple[tuple[str, str], ...] = (
    ("enrich:", "enrichment"),
    ("tlsoc:notif:dedup:", "notifications"),
    ("tlsoc:notif:rate:", "notifications"),
)


# --------------------------------------------------------------------------- #
# Clocks (injectable for tests)
# --------------------------------------------------------------------------- #
class _Clocks:
    """The monotonic and wall clocks every counter and the sampler read. Tests replace
    ``mono`` and ``wall`` (``monkeypatch.setattr(runtime_health.CLOCKS, "mono", ...)``)."""

    def __init__(self) -> None:
        self.mono: Callable[[], float] = time.monotonic
        self.wall: Callable[[], datetime] = lambda: datetime.now(timezone.utc)


CLOCKS = _Clocks()


def _mono() -> float:
    return CLOCKS.mono()


def _wall() -> datetime:
    return CLOCKS.wall()


def _iso(dt: datetime) -> str:
    """ISO 8601 UTC to the second (the Health payload stays small)."""
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def iso_seconds(value: Any) -> str | None:
    """Any ISO time as UTC to the second, or ``None`` when it does not parse."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return _iso(dt)


# --------------------------------------------------------------------------- #
# Process identity (HEALTH-D13, HEALTH-D31)
# --------------------------------------------------------------------------- #
class _Process:
    def __init__(self) -> None:
        self.instance = _secrets.token_hex(6)
        self.started_wall: datetime | None = None
        self.started_mono: float | None = None
        self.background_started = False


PROCESS = _Process()


def mark_started() -> None:
    """Record this process's start (once; ``startup()`` calls it first thing, so uptime
    is right even when the sampler never starts)."""
    if PROCESS.started_wall is None:
        PROCESS.started_wall = _wall()
        PROCESS.started_mono = _mono()


def instance_id() -> str:
    return PROCESS.instance


def started_at() -> str:
    mark_started()
    return _iso(PROCESS.started_wall)  # type: ignore[arg-type]


def uptime_seconds() -> int:
    mark_started()
    return max(0, int(_mono() - float(PROCESS.started_mono or 0.0)))


def background_started() -> bool:
    return PROCESS.background_started


# --------------------------------------------------------------------------- #
# Minute rings and histograms (health SPEC 5.2)
# --------------------------------------------------------------------------- #
def bin_for(bounds: tuple[float, ...], value_ms: float) -> int:
    """The histogram bin holding ``value_ms`` (the first bound at or over it)."""
    try:
        return min(len(bounds) - 1, bisect.bisect_left(bounds, max(0.0, float(value_ms))))
    except (TypeError, ValueError):
        return len(bounds) - 1


def percentile_ms(bounds: tuple[float, ...], counts: Iterable[int], q: float) -> int | None:
    """The upper bound of the bin that holds the ``q`` rank (the last finite bound for
    the open bin), so a latency reads "about" (health SPEC 5.2)."""
    counts = list(counts)
    total = sum(counts)
    if total <= 0:
        return None
    rank = max(1, math.ceil(q * total))
    running = 0
    last_finite = bounds[-2] if len(bounds) > 1 else bounds[-1]
    for i, count in enumerate(counts):
        running += count
        if running >= rank:
            bound = bounds[i]
            return int(bound if math.isfinite(bound) else last_finite)
    return int(last_finite)


class _MinuteRing:
    """A ring of one-minute slots keyed by the monotonic minute; a slot is reset when its
    minute comes round again. Fixed memory whatever the volume."""

    __slots__ = ("_factory", "_clock", "_minutes", "_slots")

    def __init__(self, factory: Callable[[], Any], clock: Callable[[], float] | None = None,
                 size: int = 60) -> None:
        self._factory = factory
        self._clock = clock or _mono
        self._minutes = [-1] * int(size)
        self._slots: list[Any] = [None] * int(size)

    def current(self) -> Any:
        minute = int(self._clock() // 60)
        i = minute % len(self._minutes)
        if self._minutes[i] != minute:
            self._minutes[i] = minute
            self._slots[i] = self._factory()
        return self._slots[i]

    def window(self, minutes: int) -> list[Any]:
        """The slots of the last ``minutes`` minutes, the current one included."""
        now = int(self._clock() // 60)
        lo = now - max(1, int(minutes))
        return [slot for m, slot in zip(self._minutes, self._slots) if slot is not None and lo < m <= now]

    def reset(self) -> None:
        self._minutes = [-1] * len(self._minutes)
        self._slots = [None] * len(self._slots)


class MinuteCounters:
    """Named counts in 60 one-minute buckets (health SPEC 5.2). ``note`` is constant
    time; ``totals(minutes)`` sums the buckets inside the window."""

    def __init__(self, names: Iterable[str], *, clock: Callable[[], float] | None = None,
                 buckets: int = 60) -> None:
        self.names = tuple(names)
        self._index = {name: i for i, name in enumerate(self.names)}
        width = len(self.names)
        self._ring = _MinuteRing(lambda: [0] * width, clock, buckets)

    def note(self, name: str, n: int = 1) -> None:
        try:
            idx = self._index.get(name)
            if idx is not None:
                self._ring.current()[idx] += int(n)
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            logger.debug("counter note failed", exc_info=True)

    def totals(self, minutes: int) -> dict[str, int]:
        out = dict.fromkeys(self.names, 0)
        for slot in self._ring.window(minutes):
            for name, idx in self._index.items():
                out[name] += slot[idx]
        return out

    def total(self, name: str, minutes: int) -> int:
        return self.totals(minutes).get(name, 0)

    def reset(self) -> None:
        self._ring.reset()


def window_minutes(wanted: int) -> int:
    """``wanted`` minutes, or, while this process is younger than that, every one-minute
    bucket from the one it started in to the current one, both included. The rings key
    their buckets on the same monotonic minute, so a note made in the start-up minute
    is counted until it ages out of ``wanted`` (a partial first minute is one bucket
    more than the whole minutes of uptime)."""
    mark_started()
    now_bucket = int(_mono() // 60)
    start_bucket = int(float(PROCESS.started_mono or 0.0) // 60)
    return max(1, min(int(wanted), now_bucket - start_bucket + 1))


# --------------------------------------------------------------------------- #
# Model calls (HEALTH-D7): per Demo flag
# --------------------------------------------------------------------------- #
class _LlmSlot:
    __slots__ = ("calls", "errors", "capped", "roles", "hist")

    def __init__(self) -> None:
        self.calls = 0
        self.errors = 0
        self.capped = 0
        self.roles: dict[str, list[int]] = {}
        self.hist = [0] * len(LLM_LATENCY_BOUNDS_MS)


class LlmCounters:
    """Calls, errors, capped calls, calls per role and a 20-bin latency histogram per
    minute, plus the 10 s interval the sampler drains for its trend."""

    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self._ring = _MinuteRing(_LlmSlot, clock)
        self._roles: set[str] = set()
        self._iv_calls = 0
        self._iv_errors = 0
        self._iv_hist = [0] * len(LLM_LATENCY_BOUNDS_MS)

    def _role(self, role: Any) -> str:
        text = str(role or "").strip().lower()
        if not _ROLE_RE.match(text):
            return "other"
        if text not in self._roles:
            if len(self._roles) >= MAX_ROLES:
                return "other"
            self._roles.add(text)
        return text

    def note(self, role: Any, outcome: Any, latency_ms: Any) -> None:
        slot = self._ring.current()
        name = self._role(role)
        error = str(getattr(outcome, "value", outcome)) == "error"
        capped = str(getattr(outcome, "value", outcome)) == "capped"
        slot.calls += 1
        slot.errors += int(error)
        slot.capped += int(capped)
        counts = slot.roles.get(name)
        if counts is None:
            counts = slot.roles[name] = [0, 0]
        counts[0] += 1
        counts[1] += int(error)
        b = bin_for(LLM_LATENCY_BOUNDS_MS, float(latency_ms or 0))
        slot.hist[b] += 1
        self._iv_calls += 1
        self._iv_errors += int(error)
        self._iv_hist[b] += 1

    def drain_interval(self) -> tuple[int, int, int | None]:
        """The calls, errors and p95 since the last drain (the sampler's 10 s point)."""
        out = (self._iv_calls, self._iv_errors, percentile_ms(LLM_LATENCY_BOUNDS_MS, self._iv_hist, 0.95))
        self._iv_calls = self._iv_errors = 0
        self._iv_hist = [0] * len(LLM_LATENCY_BOUNDS_MS)
        return out

    def stats(self, minutes: int) -> dict[str, Any]:
        slots = self._ring.window(minutes)
        calls = sum(s.calls for s in slots)
        errors = sum(s.errors for s in slots)
        capped = sum(s.capped for s in slots)
        hist = [sum(s.hist[i] for s in slots) for i in range(len(LLM_LATENCY_BOUNDS_MS))]
        roles: dict[str, list[int]] = {}
        for s in slots:
            for name, (c, e) in s.roles.items():
                agg = roles.setdefault(name, [0, 0])
                agg[0] += c
                agg[1] += e
        by_role = sorted(roles.items(), key=lambda item: (-item[1][0], item[0]))[:MAX_ROLES]
        return {
            "calls": calls, "errors": errors, "capped": capped,
            "error_rate": round(errors / calls, 4) if calls else None,
            "latency_p50_ms": percentile_ms(LLM_LATENCY_BOUNDS_MS, hist, 0.50),
            "latency_p95_ms": percentile_ms(LLM_LATENCY_BOUNDS_MS, hist, 0.95),
            "by_role": [{"role": name, "calls": c, "errors": e} for name, (c, e) in by_role],
        }

    def reset(self) -> None:
        self._ring.reset()
        self._roles.clear()
        self.drain_interval()


LLM_COUNTERS: dict[bool, LlmCounters] = {False: LlmCounters(), True: LlmCounters()}


def note_llm_call(*, role: Any, outcome: Any, latency_ms: Any, demo: bool) -> None:
    """The gateway's note after its one ledger write (HEALTH-D7). Never raises."""
    try:
        LLM_COUNTERS[bool(demo)].note(role, outcome, latency_ms)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("model call note failed", exc_info=True)


# --------------------------------------------------------------------------- #
# HTTP requests (HEALTH-D29)
# --------------------------------------------------------------------------- #
class RequestCounters:
    """Requests, client errors and server errors per minute with a 14-bin latency
    histogram; no path, method, user or id is kept."""

    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        width = 3 + len(REQUEST_LATENCY_BOUNDS_MS)
        self._ring = _MinuteRing(lambda: [0] * width, clock)
        self._iv = [0, 0]

    def note(self, status: int, seconds: float | None, *, latency: bool = True) -> None:
        slot = self._ring.current()
        code = int(status or 0)
        server = 500 <= code <= 599
        slot[0] += 1
        slot[1] += int(400 <= code <= 499)
        slot[2] += int(server)
        if latency and seconds is not None:
            slot[3 + bin_for(REQUEST_LATENCY_BOUNDS_MS, float(seconds) * 1000.0)] += 1
        self._iv[0] += 1
        self._iv[1] += int(server)

    def drain_interval(self) -> tuple[int, int]:
        out = (self._iv[0], self._iv[1])
        self._iv = [0, 0]
        return out

    def stats(self, minutes: int) -> dict[str, Any]:
        slots = self._ring.window(minutes)
        requests = sum(s[0] for s in slots)
        client = sum(s[1] for s in slots)
        server = sum(s[2] for s in slots)
        hist = [sum(s[3 + i] for s in slots) for i in range(len(REQUEST_LATENCY_BOUNDS_MS))]
        return {
            "requests": requests, "client_errors": client, "server_errors": server,
            "per_minute": round(requests / max(1, minutes), 2),
            "server_error_fraction": round(server / requests, 4) if requests else None,
            "latency_p50_ms": percentile_ms(REQUEST_LATENCY_BOUNDS_MS, hist, 0.50),
            "latency_p95_ms": percentile_ms(REQUEST_LATENCY_BOUNDS_MS, hist, 0.95),
        }

    def reset(self) -> None:
        self._ring.reset()
        self._iv = [0, 0]


REQUEST_COUNTERS = RequestCounters()


def note_request(*, status: int, seconds: float | None, latency: bool = True) -> None:
    """The request id middleware's note (health SPEC 4.10 item 8). Never raises."""
    try:
        REQUEST_COUNTERS.note(status, seconds, latency=latency)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("request note failed", exc_info=True)


# --------------------------------------------------------------------------- #
# Notification sends (HEALTH-D29)
# --------------------------------------------------------------------------- #
class NotificationCounters:
    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self._ring = _MinuteRing(lambda: {t: [0, 0] for t in NOTIFICATION_TYPES}, clock)

    def note(self, channel_type: Any, ok: bool) -> None:
        name = str(channel_type or "").lower()
        if name not in NOTIFICATION_TYPES:
            name = "other"
        counts = self._ring.current()[name]
        counts[0] += 1
        counts[1] += int(not ok)

    def stats(self, minutes: int) -> dict[str, Any]:
        totals = {t: [0, 0] for t in NOTIFICATION_TYPES}
        for slot in self._ring.window(minutes):
            for name, (sent, failed) in slot.items():
                totals[name][0] += sent
                totals[name][1] += failed
        return {
            "sent": sum(v[0] for v in totals.values()),
            "failed": sum(v[1] for v in totals.values()),
            "by_type": [{"type": t, "sent": v[0], "failed": v[1]} for t, v in totals.items() if v[0]],
        }

    def reset(self) -> None:
        self._ring.reset()


NOTIFY_COUNTERS = NotificationCounters()


def note_notification(*, type: Any, ok: bool) -> None:
    """The dispatcher's note after each attempted channel send. Never raises."""
    try:
        NOTIFY_COUNTERS.note(type, bool(ok))
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("notification note failed", exc_info=True)


# --------------------------------------------------------------------------- #
# The real audit writer (HEALTH-D12)
# --------------------------------------------------------------------------- #
class AuditHealthCounter:
    """Rows saved and failed per minute, the newest of each and the run of failures,
    noted by the real audit writer's ``write_strict`` only."""

    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self._ring = _MinuteRing(lambda: [0, 0], clock)
        self.last_write_at: str | None = None
        self.last_failure_at: str | None = None
        self.failing_since: str | None = None
        self.failed_since_start = 0

    def note(self, *, ok: bool) -> None:
        try:
            slot = self._ring.current()
            now = _iso(_wall())
            if ok:
                slot[0] += 1
                self.last_write_at = now
                self.failing_since = None
            else:
                slot[1] += 1
                self.last_failure_at = now
                self.failed_since_start += 1
                if self.failing_since is None:
                    self.failing_since = now
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            logger.debug("audit note failed", exc_info=True)

    def window(self, minutes: int) -> tuple[int, int]:
        slots = self._ring.window(minutes)
        return sum(s[0] for s in slots), sum(s[1] for s in slots)

    def reset(self) -> None:
        self._ring.reset()
        self.last_write_at = self.last_failure_at = self.failing_since = None
        self.failed_since_start = 0


AUDIT_COUNTER = AuditHealthCounter()


# --------------------------------------------------------------------------- #
# The cache (HEALTH-D30)
# --------------------------------------------------------------------------- #
def cache_family(key: Any) -> str:
    """The family of an unqualified cache key from the closed map: ``enrichment``,
    ``notifications`` or ``other``. No part of the key is ever kept."""
    text = str(key or "")
    for prefix, family in _CACHE_PREFIXES:
        if text.startswith(prefix):
            return family
    return "other"


class CacheCounters:
    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self._ring = _MinuteRing(lambda: {f: [0, 0, 0] for f in CACHE_FAMILIES}, clock)

    def note(self, key: Any, *, read: bool = False, hit: bool = False, error: bool = False) -> None:
        try:
            counts = self._ring.current()[cache_family(key)]
            counts[0] += int(read)
            counts[1] += int(hit)
            counts[2] += int(error)
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            logger.debug("cache note failed", exc_info=True)

    def stats(self, minutes: int) -> dict[str, Any]:
        totals = {f: [0, 0, 0] for f in CACHE_FAMILIES}
        for slot in self._ring.window(minutes):
            for family, (reads, hits, errors) in slot.items():
                totals[family][0] += reads
                totals[family][1] += hits
                totals[family][2] += errors
        reads = sum(v[0] for v in totals.values())
        hits = sum(v[1] for v in totals.values())
        return {
            "reads_15m": reads, "hits_15m": hits,
            "errors_15m": sum(v[2] for v in totals.values()),
            "hit_rate": round(hits / reads, 4) if reads else None,
            "families": [{"family": f, "reads": v[0], "hits": v[1]} for f, v in totals.items() if v[0]],
        }

    def reset(self) -> None:
        self._ring.reset()


# --------------------------------------------------------------------------- #
# LOGS' read limiter (HEALTH-D32): one adapter for both of its shapes
# --------------------------------------------------------------------------- #
def read_limiter_counts(value: Any) -> dict[str, Any] | None:
    """``{granted, waited, refused, by_class}`` from LOGS' ``read_limiter`` health row
    field (``{"granted": {cls: n}, "waited": {...}, "refused": {...}, ...}``) or from
    one ``SourceReadLimiter.snapshot()`` entry (``{"classes": {cls: {granted, waited,
    refused}}}``); ``None`` when the value is neither (not metered). Read, never
    recomputed."""
    if not isinstance(value, dict):
        return None
    by_class: dict[str, dict[str, int]] = {}
    classes = value.get("classes")
    if isinstance(classes, dict):
        for cls in LIMITER_CLASSES:
            entry = classes.get(cls) if isinstance(classes.get(cls), dict) else {}
            by_class[cls] = {k: _int(entry.get(k)) for k in ("granted", "waited", "refused")}
    elif all(isinstance(value.get(k), dict) for k in ("granted", "waited", "refused")):
        for cls in LIMITER_CLASSES:
            by_class[cls] = {k: _int(value[k].get(cls)) for k in ("granted", "waited", "refused")}
    else:
        return None
    return {
        "granted": sum(c["granted"] for c in by_class.values()),
        "waited": sum(c["waited"] for c in by_class.values()),
        "refused": sum(c["refused"] for c in by_class.values()),
        "by_class": by_class,
    }


def _int(value: Any) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


# --------------------------------------------------------------------------- #
# Process probes (health SPEC 5.3, HEALTH-D5)
# --------------------------------------------------------------------------- #
def _read_text(path: str) -> str | None:
    try:
        with open(path, encoding="utf-8") as handle:
            return handle.read()
    except (OSError, UnicodeDecodeError, ValueError):
        return None


_V1_UNLIMITED = 1 << 60


def parse_cgroup(text: str | None) -> dict[str, str | None]:
    """The process's cgroup paths from ``/proc/self/cgroup``: ``v2`` (the ``0::`` line)
    and the v1 ``memory`` and ``cpu`` controller paths, with the v1 controller directory
    names (``cpu,cpuacct`` and the like)."""
    out: dict[str, str | None] = {"v2": None, "memory": None, "cpu": None,
                                  "memory_dir": None, "cpu_dir": None}
    for line in (text or "").splitlines():
        parts = line.strip().split(":", 2)
        if len(parts) != 3:
            continue
        hier, controllers, path = parts
        if hier == "0" and controllers == "":
            out["v2"] = path or "/"
            continue
        names = controllers.split(",")
        if "memory" in names:
            out["memory"], out["memory_dir"] = path or "/", controllers
        if "cpu" in names:
            out["cpu"], out["cpu_dir"] = path or "/", controllers
    return out


class ProcessProbe:
    """Reads the process figures from the standard library and Linux files. Every
    reader is injectable for tests; a missing file reads ``None``."""

    def __init__(
        self,
        *,
        read_text: Callable[[str], str | None] = _read_text,
        listdir: Callable[[str], list[str]] = os.listdir,
        getrusage: Callable[[], Any] | None = None,
        nofile_limit: Callable[[], int | None] | None = None,
        page_size: int | None = None,
        platform: str | None = None,
        cgroup_root: str = "/sys/fs/cgroup",
        proc_self: str = "/proc/self",
        disk_usage: Callable[[str], Any] = shutil.disk_usage,
        cores_fallback: Callable[[], int | None] | None = None,
        clock: Callable[[], float] | None = None,
        limits_ttl: float = 60.0,
    ) -> None:
        self._read = read_text
        self._listdir = listdir
        self._getrusage = getrusage or _default_rusage
        self._nofile = nofile_limit or _default_nofile
        self._page = page_size or _page_size()
        self._platform = platform or sys.platform
        self._root = cgroup_root.rstrip("/")
        self._proc = proc_self.rstrip("/")
        self._disk_usage = disk_usage
        self._cores_fallback = cores_fallback or _default_cores
        self._clock = clock or _mono
        self._limits_ttl = limits_ttl
        self._cgroup: dict[str, str | None] | None = None
        self._limits: dict[str, Any] | None = None
        self._limits_at = -_INF
        self._cpu_last: tuple[float, float] | None = None
        self._cpu_samples: deque[float] = deque(maxlen=6)

    # -- cgroup -- #
    def cgroup(self) -> dict[str, str | None]:
        if self._cgroup is None:
            self._cgroup = parse_cgroup(self._read(f"{self._proc}/cgroup"))
        return self._cgroup

    def _cg_v2(self, name: str) -> str | None:
        path = self.cgroup().get("v2")
        candidates = []
        if path:
            candidates.append(f"{self._root}{path.rstrip('/')}/{name}")
        candidates.append(f"{self._root}/{name}")
        for candidate in candidates:
            text = self._read(candidate)
            if text is not None:
                return text.strip()
        return None

    def _cg_v1(self, controller: str, name: str) -> str | None:
        cg = self.cgroup()
        path = cg.get(controller)
        dirs = [d for d in (cg.get(f"{controller}_dir"), controller) if d]
        candidates = []
        for directory in dict.fromkeys(dirs):
            if path:
                candidates.append(f"{self._root}/{directory}{path.rstrip('/')}/{name}")
            candidates.append(f"{self._root}/{directory}/{name}")
        for candidate in dict.fromkeys(candidates):
            text = self._read(candidate)
            if text is not None:
                return text.strip()
        return None

    def limits(self, *, force: bool = False) -> dict[str, Any]:
        """``{limit_bytes, limit_source, usage_bytes, cores}`` from the cgroup, read at
        most once a minute."""
        now = self._clock()
        if not force and self._limits is not None and now - self._limits_at < self._limits_ttl:
            return self._limits
        out: dict[str, Any] = {"limit_bytes": None, "limit_source": "none", "usage_bytes": None,
                               "cores": None, "limit_read": False}
        v2_max = self._cg_v2("memory.max")
        if v2_max is not None:
            out["limit_source"], out["limit_read"] = "cgroup_v2", True
            out["limit_bytes"] = None if v2_max == "max" else _int_or_none(v2_max)
            out["usage_bytes"] = _int_or_none(self._cg_v2("memory.current"))
        else:
            v1_limit = self._cg_v1("memory", "memory.limit_in_bytes")
            if v1_limit is not None:
                out["limit_source"], out["limit_read"] = "cgroup_v1", True
                value = _int_or_none(v1_limit)
                out["limit_bytes"] = None if value is None or value >= _V1_UNLIMITED else value
                out["usage_bytes"] = _int_or_none(self._cg_v1("memory", "memory.usage_in_bytes"))
        cpu_max = self._cg_v2("cpu.max")
        cores: float | None = None
        if cpu_max is not None:
            parts = cpu_max.split()
            if len(parts) == 2 and parts[0] != "max":
                quota, period = _int_or_none(parts[0]), _int_or_none(parts[1])
                if quota and period:
                    cores = round(quota / period, 2)
        else:
            quota = _int_or_none(self._cg_v1("cpu", "cpu.cfs_quota_us"))
            period = _int_or_none(self._cg_v1("cpu", "cpu.cfs_period_us"))
            if quota and period and quota > 0:
                cores = round(quota / period, 2)
        if cores is None:
            fallback = self._cores_fallback()
            cores = float(fallback) if fallback else None
        out["cores"] = cores
        self._limits, self._limits_at = out, now
        return out

    # -- memory, cpu, files -- #
    def rss_bytes(self) -> int | None:
        text = self._read(f"{self._proc}/statm")
        if not text:
            return None
        parts = text.split()
        if len(parts) < 2:
            return None
        pages = _int_or_none(parts[1])
        return pages * self._page if pages is not None else None

    def peak_rss_bytes(self, rss: int | None = None) -> int | None:
        """The process's highest resident memory, never below ``rss`` (the current
        figure, read here when not given): Linux updates ``ru_maxrss`` lazily, so it can
        lag the resident pages ``statm`` reads, and a peak below the current figure
        reads wrong."""
        try:
            usage = self._getrusage()
            peak = None
            if usage is not None:
                raw = int(usage.ru_maxrss)
                peak = raw if self._platform == "darwin" else raw * 1024
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            peak = None
        if rss is None:
            try:
                rss = self.rss_bytes()
            except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                rss = None
        if peak is None:
            return None
        return max(peak, rss) if rss is not None else peak

    def cpu_sample(self) -> float | None:
        """Processor percent of one core since the previous sample (kept, the last 6)."""
        try:
            usage = self._getrusage()
            if usage is None:
                return None
            cpu = float(usage.ru_utime) + float(usage.ru_stime)
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            return None
        now = self._clock()
        last, self._cpu_last = self._cpu_last, (now, cpu)
        if last is None or now <= last[0]:
            return None
        percent = max(0.0, (cpu - last[1]) / (now - last[0]) * 100.0)
        self._cpu_samples.append(percent)
        return round(percent, 2)

    def cpu_percent_1m(self) -> float | None:
        if not self._cpu_samples:
            return None
        return round(sum(self._cpu_samples) / len(self._cpu_samples), 2)

    def open_files(self) -> tuple[int | None, int | None]:
        try:
            count: int | None = len(self._listdir(f"{self._proc}/fd"))
        except OSError:
            count = None
        try:
            limit = self._nofile()
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            limit = None
        return count, limit

    def disk(self, paths: Iterable[str]) -> dict[str, Any] | None:
        """``{total_bytes, free_bytes, free_fraction}`` of the smallest free figure over
        the volumes of ``paths`` (each resolved to its nearest existing parent). The
        path itself is never returned."""
        best: dict[str, Any] | None = None
        for raw in paths:
            path = _existing_parent(raw)
            if path is None:
                continue
            try:
                usage = self._disk_usage(path)
            except OSError:
                continue
            total, free = int(usage.total), int(usage.free)
            if total <= 0:
                continue
            reading = {"total_bytes": total, "free_bytes": free, "free_fraction": round(free / total, 4)}
            if best is None or free < best["free_bytes"]:
                best = reading
        return best


def _int_or_none(text: Any) -> int | None:
    try:
        return int(str(text).strip())
    except (TypeError, ValueError):
        return None


def _page_size() -> int:
    try:
        return int(os.sysconf("SC_PAGE_SIZE"))
    except (AttributeError, ValueError, OSError):  # pragma: no cover
        return 4096


def _default_rusage() -> Any:
    if _resource is None:  # pragma: no cover
        return None
    return _resource.getrusage(_resource.RUSAGE_SELF)


def _default_nofile() -> int | None:
    if _resource is None:  # pragma: no cover
        return None
    soft = _resource.getrlimit(_resource.RLIMIT_NOFILE)[0]
    return None if soft == _resource.RLIM_INFINITY or soft <= 0 else int(soft)


def _default_cores() -> int | None:
    try:
        return len(os.sched_getaffinity(0))  # type: ignore[attr-defined]
    except (AttributeError, OSError):
        return os.cpu_count()


def _existing_parent(raw: str) -> str | None:
    try:
        path = os.path.abspath(str(raw or "."))
    except (TypeError, ValueError):
        return None
    for _ in range(64):
        if os.path.exists(path):
            return path
        parent = os.path.dirname(path)
        if parent == path:
            return None
        path = parent
    return None


_LIBRARIES: dict[str, str] | None = None


def library_versions() -> dict[str, str]:
    """Installed versions of the fixed list (read once; an absent one is skipped)."""
    global _LIBRARIES
    if _LIBRARIES is None:
        from ..models_health import SUPPORT_LIBRARIES

        found: dict[str, str] = {}
        for name in SUPPORT_LIBRARIES:
            try:
                found[name] = importlib.metadata.version(name)
            except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                continue
        _LIBRARIES = found
    return dict(_LIBRARIES)


def platform_text() -> str:
    """``"Linux x86_64"``; never the host name."""
    return f"{_platform.system()} {_platform.machine()}".strip() or "other"


# --------------------------------------------------------------------------- #
# Fixed-size trend rings (health SPEC 5.1): one ``array('d')`` per series
# --------------------------------------------------------------------------- #
class SeriesRing:
    """``size`` points of a fixed set of series; ``NaN`` marks "not measured"."""

    def __init__(self, names: Iterable[str], size: int) -> None:
        self.names = tuple(names)
        self.size = int(size)
        self._data = {name: array("d", [math.nan]) * self.size for name in self.names}
        self._at = array("d", [math.nan]) * self.size
        self._head = 0
        self.count = 0

    def append(self, at: float, values: dict[str, float | None]) -> None:
        i = self._head
        self._at[i] = at
        for name in self.names:
            value = values.get(name)
            self._data[name][i] = math.nan if value is None else float(value)
        self._head = (i + 1) % self.size
        self.count = min(self.size, self.count + 1)

    def _order(self) -> list[int]:
        start = (self._head - self.count) % self.size
        return [(start + k) % self.size for k in range(self.count)]

    def series(self, name: str, last: int | None = None) -> list[float | None]:
        idx = self._order()
        if last is not None:
            idx = idx[-last:]
        data = self._data[name]
        return [_point(data[i]) for i in idx]

    def times(self, last: int | None = None) -> list[float]:
        idx = self._order()
        if last is not None:
            idx = idx[-last:]
        return [self._at[i] for i in idx]


def _point(value: float) -> float | int | None:
    """A trend point as JSON keeps it short: ``None`` for not measured, an integer when
    whole, else one decimal."""
    if math.isnan(value):
        return None
    if value.is_integer():
        return int(value)
    return round(value, 1)


HOUR_SERIES: tuple[str, ...] = (
    "rss_bytes", "cpu_percent", "loop_p99_ms", "store_ms", "api_requests", "api_server_errors",
    "llm_calls_real", "llm_errors_real", "llm_p95_ms_real", "llm_calls_demo", "llm_errors_demo",
    "llm_p95_ms_demo", "sse_subscribers", "investigations_running", "chat_turns",
)
DAY_SERIES: tuple[str, ...] = (
    "rss_bytes", "cpu_percent", "loop_p99_ms", "store_ms", "api_requests", "api_server_errors",
    "llm_calls_real", "llm_errors_real", "llm_calls_demo", "llm_errors_demo",
)
#: The series ids of the response (the ``llm_*`` ones are the Demo's while Demo mode is
#: on, the real stack's otherwise, never a mix, HEALTH-D12).
HOUR_RESPONSE: tuple[str, ...] = (
    "rss_bytes", "cpu_percent", "loop_p99_ms", "store_ms", "api_requests", "api_server_errors",
    "llm_calls", "llm_errors", "llm_p95_ms", "sse_subscribers", "investigations_running", "chat_turns",
)
DAY_RESPONSE: tuple[str, ...] = (
    "rss_bytes", "cpu_percent", "loop_p99_ms", "store_ms", "api_requests", "api_server_errors",
    "llm_calls", "llm_errors",
)


# --------------------------------------------------------------------------- #
# The per-state hub: the probe log and the I/O caches the sampler and route share
# --------------------------------------------------------------------------- #
@dataclass
class _Cached:
    value: Any = None
    ok: bool = False
    read_mono: float = -_INF
    reason: str = ""
    task: asyncio.Task | None = None
    #: The Demo run the value belongs to (the Demo keys are one slot each, so the
    #: cache stays bounded however many Demo runs this process sees).
    tag: str | None = None


class HealthHub:
    """Per application state: the process probe, the store probe log, the time-bounded
    I/O caches (single flight) and the route's fallback dwell state."""

    def __init__(self) -> None:
        self.process = ProcessProbe()
        self.probes: deque = deque(maxlen=STORE_PROBE_KEEP)
        self.last_ok_at: str | None = None
        self.cache: dict[str, _Cached] = {}
        self.ping: tuple[float, float | None] | None = None
        self.events_24h = 0
        self._tasks: set[asyncio.Task] = set()
        self._probe_task: asyncio.Task | None = None
        # Route-only state (no sampler): the dwell and "since" bookkeeping.
        self.assess_state: Any = None

    def record_probe(self, result: Any) -> None:
        self.probes.append(result)
        if result.ok:
            self.last_ok_at = result.at

    async def cached(
        self, name: str, ttl: float, factory: Callable[[], Any], *, timeout: float = SUB_READ_TIMEOUT_S,
        refresh: bool = True, tag: str | None = None,
    ) -> _Cached:
        """The value of ``factory()`` read at most every ``ttl`` seconds (one read at a
        time, each bounded by ``timeout``). ``refresh=False`` returns the last value
        without reading again once one exists (the sampler between its 60 s reads). A
        ``tag`` other than the stored one (a new Demo run) starts the slot afresh; a
        read still running for the old tag writes only the replaced entry."""
        entry = self.cache.get(name)
        if entry is None or entry.tag != tag:
            entry = self.cache[name] = _Cached(tag=tag)
        now = _mono()
        if entry.read_mono > -_INF and (not refresh or now - entry.read_mono < ttl):
            return entry
        if entry.task is None or entry.task.done():
            async def run() -> None:
                try:
                    value = await asyncio.wait_for(factory(), timeout)
                except asyncio.TimeoutError:
                    entry.ok, entry.reason = False, "timeout_2" if timeout <= 2 else "timeout_3"
                except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                    entry.ok, entry.reason = False, "failed"
                else:
                    entry.value, entry.ok, entry.reason = value, True, ""
                entry.read_mono = _mono()

            entry.task = asyncio.ensure_future(run())
        with contextlib.suppress(Exception):
            await asyncio.wait_for(asyncio.shield(entry.task), timeout + 0.5)
        return entry

    def spawn(self, coro: Any) -> None:
        task = asyncio.ensure_future(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def aclose(self) -> None:
        tasks = [t for t in self._tasks if not t.done()]
        tasks += [e.task for e in self.cache.values() if e.task is not None and not e.task.done()]
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)


_HUBS: weakref.WeakKeyDictionary[Any, HealthHub] = weakref.WeakKeyDictionary()


def hub_for(state: Any) -> HealthHub:
    hub = _HUBS.get(state)
    if hub is None:
        hub = _HUBS[state] = HealthHub()
    return hub


# --------------------------------------------------------------------------- #
# The state store probe and sizes (health SPEC 5.4)
# --------------------------------------------------------------------------- #
def store_backend(state: Any) -> str:
    backend = str(getattr(getattr(state, "secrets", None), "state_backend", "elasticsearch") or "elasticsearch")
    return backend if backend in ("postgres", "sqlite", "elasticsearch") else "elasticsearch"


def store_type(state: Any) -> str:
    backend = store_backend(state)
    if backend == "sqlite":
        return "SQLiteStateStore"
    if backend == "postgres":
        return "PostgresStateStore"
    return type(getattr(state, "es", None)).__name__


async def _probe_once(state: Any) -> bool:
    backend = store_backend(state)
    if backend in ("sqlite", "postgres"):
        engine = getattr(state, "sql_engine", None)
        if engine is None:
            return False
        async with engine.connect() as connection:
            await connection.exec_driver_sql("SELECT 1")
        return True
    return bool(await state.es.ping_state())


async def probe_store(state: Any, *, timeout: float = STORE_PROBE_TIMEOUT_S) -> Any:
    """One read probe of the state store (``SELECT 1`` or ``ping_state()``), bounded by
    ``timeout``. Never writes and never raises (HEALTH-D19)."""
    from .health_assess import ProbeResult

    started = _mono()
    at = _iso(_wall())
    try:
        ok = bool(await asyncio.wait_for(_probe_once(state), timeout))
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        ok = False
    ms = round((_mono() - started) * 1000.0, 1)
    return ProbeResult(mono=started, at=at, ok=ok, ms=ms if ok else None)


def _sqlite_file(url: str) -> str | None:
    text = str(url or "")
    if not text.startswith("sqlite"):
        return None
    _, _, rest = text.partition(":///")
    rest = rest.split("?", 1)[0]
    if not rest or rest == ":memory:":
        return None
    return rest


async def store_sizes(state: Any) -> Any:
    """Rows and documents held, and the database size where it is measured (HEALTH-D20)."""
    from ..models_health import StoreSizes

    backend = store_backend(state)
    read_at = _iso(_wall())
    if backend in ("sqlite", "postgres") and getattr(state, "sql_engine", None) is not None:
        from sqlalchemy import text

        tables = (("cases", "cases"), ("audit", "audit_rows"), ("usage", "usage_rows"),
                  ("kv", "kv_documents"), ("rag_chunks", "knowledge_chunks"))
        counts: dict[str, int | None] = {}
        db_bytes: int | None = None
        async with state.sql_engine.connect() as conn:
            for table, key in tables:
                try:
                    if backend == "postgres":
                        row = (await conn.execute(
                            text("SELECT reltuples::bigint FROM pg_class WHERE oid = to_regclass(:name)"),
                            {"name": table})).first()
                        value = int(row[0]) if row is not None and row[0] is not None else None
                        counts[key] = value if value is not None and value >= 0 else None
                    else:
                        row = (await conn.execute(text(f"SELECT count(*) FROM {table}"))).first()
                        counts[key] = int(row[0]) if row is not None else None
                except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                    counts[key] = None
            try:
                if backend == "postgres":
                    row = (await conn.execute(text("SELECT pg_database_size(current_database())"))).first()
                    db_bytes = int(row[0]) if row is not None else None
                else:
                    pages = (await conn.execute(text("PRAGMA page_count"))).first()
                    size = (await conn.execute(text("PRAGMA page_size"))).first()
                    if pages is not None and size is not None:
                        db_bytes = int(pages[0]) * int(size[0])
            except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                db_bytes = None
        return StoreSizes(approximate=backend == "postgres", database_bytes=db_bytes, read_at=read_at, **counts)
    from ..constants import AUDIT_READ_PATTERN, CASES_READ_PATTERN, CONFIG_INDEX, USAGE_READ_PATTERN

    es = state.es
    body = {"query": {"match_all": {}}}
    out: dict[str, int | None] = {}
    for key, pattern in (("cases", CASES_READ_PATTERN), ("audit_rows", AUDIT_READ_PATTERN),
                         ("usage_rows", USAGE_READ_PATTERN), ("kv_documents", CONFIG_INDEX)):
        try:
            out[key] = int(await es.count(pattern, body))
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            out[key] = None
    return StoreSizes(approximate=False, database_bytes=None, knowledge_chunks=None, read_at=read_at, **out)


# --------------------------------------------------------------------------- #
# Collecting a snapshot (health SPEC 5.1 and 5.5)
# --------------------------------------------------------------------------- #
_SOURCE_ROW_ORDER = {"failing": 0, "retrying": 1, "silent": 2}
_ZONE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_+\-]*(/[A-Za-z0-9_+\-]+){0,3}$")
_LOCAL_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_CADENCES = ("nightly", "daily", "weekly", "hourly", "on_ingest", "continuous", "manual")
_PAUSED_REASONS = ("demo", "setup", "kill_switch", "owner_lost", "manual")


def _ms_to_iso(millis: Any) -> str | None:
    try:
        value = int(millis or 0)
    except (TypeError, ValueError):
        return None
    if value <= 0:
        return None
    return _iso(datetime.fromtimestamp(value / 1000.0, tz=timezone.utc))


def _task_alive(task: Any) -> bool:
    return task is not None and not task.done()


# The reads that need I/O, each bounded and cached in the hub (health SPEC 5.5 step 2).
# ``collect`` starts every one it needs at once, so the slowest bounds the whole read.
def _read_defs(state: Any, *, with_rows: bool, demo: bool) -> dict[str, tuple[Any, ...]]:
    """``{cache key: (ttl, factory, timeout, demo tag)}`` for this read."""
    from ..api.routes_models import _budget_gate, _events_share_reached_at
    from ..llm.readiness import ai_runtime_status_for

    async def read_budget() -> dict[str, Any]:
        status = await _budget_gate(state).status()
        share = status.get("events_share") if isinstance(status.get("events_share"), dict) else None
        reached_at = None
        if share and share.get("reached"):
            reached_at = await _events_share_reached_at(state)
        return {"status": status, "reached_at": reached_at}

    async def read_jobs() -> dict[str, Any]:
        return await state.jobs.status_counts(now_millis=int(_wall().timestamp() * 1000))

    async def read_readiness() -> dict[str, Any]:
        if demo:
            # The Demo runs on the deterministic mock runtime whatever the stored model
            # settings name (``ai_runtime_status_for`` reads the real settings).
            return {"ready": True, "provider": "mock"}
        return await ai_runtime_status_for(state)

    defs: dict[str, tuple[float, Callable[[], Any], float]] = {
        _readiness_key(state): (READINESS_TTL_S, read_readiness, SUB_READ_TIMEOUT_S),
        "budget": (BUDGET_TTL_S, read_budget, SUB_READ_TIMEOUT_S),
        "workers": (WORKERS_TTL_S, state.scheduler_health, SUB_READ_TIMEOUT_S),
        "jobs": (JOBS_TTL_S, read_jobs, SUB_READ_TIMEOUT_S),
    }
    if with_rows:
        defs[_rows_key(state, demo)] = (ROWS_TTL_S, _rows_factory(state, demo), SUB_READ_TIMEOUT_S)
    return {key: (*value, _demo_tag(state, key)) for key, value in defs.items()}  # type: ignore[misc]


def _readiness_key(state: Any) -> str:
    """One slot for the real stack and one for the Demo (the run id is the slot's tag,
    so the cache never grows with Demo runs, health SPEC 5.2)."""
    return "readiness:demo" if getattr(state, "demo_run_id", None) else "readiness:real"


def _rows_key(state: Any, demo: bool) -> str:
    return "rows:demo" if demo else "rows:real"


def _demo_tag(state: Any, key: str) -> str | None:
    """The Demo run a Demo slot's value must belong to (``None`` for the real slots)."""
    if not key.endswith(":demo"):
        return None
    return str(getattr(state, "demo_run_id", None) or "")


def _rows_factory(state: Any, demo: bool) -> Callable[[], Any]:
    if demo:
        from .source_insights import enrich_demo_health_rows

        return lambda: enrich_demo_health_rows(state, [dict(r) for r in state.demo_source_health_overlay()])
    from ..api.routes import _sources_health_rows
    from .source_insights import enrich_health_rows

    async def build() -> list[dict[str, Any]]:
        rows = await _sources_health_rows(state)
        return await enrich_health_rows(state, rows)

    return build


async def _read(hub: HealthHub, defs: dict[str, tuple[Any, ...]], key: str, *,
                refresh: bool) -> _Cached:
    ttl, factory, timeout, *tag = defs[key]
    return await hub.cached(key, ttl, factory, timeout=timeout, refresh=refresh, tag=tag[0] if tag else None)


def fail_open(read: Callable[[], Any], default: Any, failed: set[str], name: str) -> Any:
    """One probe of a block, fail-open: an exception is the ``default`` and the probe's
    ``name`` in ``failed`` (its unknown reads "failed"); its text is never kept."""
    try:
        return read()
    except Exception as exc:  # noqa: BLE001 (fail-open: a health read never raises)
        failed.add(name)
        logger.debug("health probe %s failed (%s)", name, type(exc).__name__)
        return default


def _application_block(state: Any, hub: HealthHub, *, sample_cpu: bool, unknowns: list) -> Any:
    from .. import __version__
    from ..api.routes import _release_channel
    from ..api.routes_diagnostics import _loop_lag_block
    from ..build_identity import build_stamp
    from ..models_health import (
        ApiReading,
        ApplicationBlock,
        DiskReading,
        EventLoopReading,
        ProcessCpu,
        ProcessMemory,
    )
    from .health_assess import unknown

    probe = hub.process
    failed: set[str] = set()
    commit = fail_open(lambda: build_stamp("TLSOC_BUILD_SHA"), "unknown", failed, "build")
    built = fail_open(lambda: build_stamp("TLSOC_BUILD_DATE"), "unknown", failed, "build")
    # Memory.
    rss = fail_open(probe.rss_bytes, None, failed, "memory")
    if rss is None:
        unknowns.append(unknown("process.memory", "failed" if "memory" in failed else "platform"))
    limits = fail_open(probe.limits, {}, failed, "limits")
    if not limits.get("limit_read"):
        unknowns.append(unknown("process.memory_limit", "failed" if "limits" in failed else "platform"))
    limit = limits.get("limit_bytes")
    memory = ProcessMemory(
        rss_bytes=rss, peak_rss_bytes=fail_open(lambda: probe.peak_rss_bytes(rss), None, failed, "peak"),
        limit_bytes=limit,
        limit_source=limits.get("limit_source") or "none",
        used_fraction=round(rss / limit, 4) if rss is not None and limit else None,
        cgroup_usage_bytes=limits.get("usage_bytes"),
    )
    # Processor.
    if sample_cpu:
        fail_open(probe.cpu_sample, None, failed, "cpu")
    percent = fail_open(probe.cpu_percent_1m, None, failed, "cpu")
    cores = limits.get("cores")
    if percent is None and (probe._cpu_last is None or "cpu" in failed):
        unknowns.append(unknown("process.cpu", "failed" if "cpu" in failed else "platform"))
    cpu = ProcessCpu(
        percent_1m=percent, cores=cores,
        capacity_fraction=round(percent / 100.0 / cores, 4) if percent is not None and cores else None,
    )
    # Event loop.
    loop = fail_open(lambda: _loop_lag_block(state), {}, failed, "loop")
    if not loop.get("available"):
        unknowns.append(unknown("event_loop", "loop_off" if not loop.get("running") else "loop_warming"))
    event_loop = EventLoopReading(
        available=bool(loop.get("available")), p99_ms=loop.get("p99_ms"), worst_ms=loop.get("worst_ms"),
        samples=int(loop.get("samples") or 0), window_seconds=float(loop.get("window_seconds") or 60.0),
        reason="" if loop.get("available") else (
            "The event loop monitor is not running in this process." if not loop.get("running")
            else "No samples yet; the monitor has just started."),
    )
    # API.
    minutes = window_minutes(15)
    api = fail_open(lambda: ApiReading(window_minutes=minutes, **REQUEST_COUNTERS.stats(minutes)),
                None, failed, "api")
    if api is None:
        api = ApiReading(window_minutes=minutes)
        unknowns.append(unknown("api.requests", "failed"))
    # Files and the data volume.
    open_files, files_limit = fail_open(probe.open_files, (None, None), failed, "files")
    if open_files is None:
        unknowns.append(unknown("process.open_files", "failed" if "files" in failed else "platform"))
    secrets = getattr(state, "secrets", None)
    paths = [str(getattr(secrets, "jobs_artifact_dir", "./data/job-artifacts") or "./data/job-artifacts")]
    if store_backend(state) == "sqlite":
        sqlite_path = _sqlite_file(str(getattr(secrets, "state_db_url", "") or ""))
        if sqlite_path:
            paths.append(os.path.dirname(os.path.abspath(sqlite_path)) or ".")
    disk = fail_open(lambda: probe.disk(paths), None, failed, "disk")
    if disk is None:
        unknowns.append(unknown("process.data_volume", "failed" if "disk" in failed else "platform"))
    try:
        tasks = len(asyncio.all_tasks())
    except RuntimeError:
        tasks = 0
    return ApplicationBlock(
        version=__version__, release_channel=_release_channel(), commit_sha=commit, build_time=built,
        provenance_complete=commit != "unknown" and built != "unknown",
        started_at=started_at(), uptime_seconds=uptime_seconds(), background_started=background_started(),
        python_version=_platform.python_version(), python_implementation=_platform.python_implementation(),
        platform=fail_open(platform_text, "unknown", failed, "platform"),
        libraries=fail_open(library_versions, {}, failed, "libraries"), memory=memory, cpu=cpu,
        event_loop=event_loop, api=api, threads=threading.active_count(), asyncio_tasks=tasks,
        open_files=open_files, open_files_limit=files_limit,
        data_volume=DiskReading(**disk) if disk is not None else None,
    )


async def _route_probe(state: Any, hub: HealthHub) -> None:
    """Without a sampler the route probes the store itself, at most every 10 s."""
    last = hub.probes[-1] if hub.probes else None
    if last is not None and _mono() - last.mono < ROUTE_PROBE_TTL_S:
        return
    if hub._probe_task is None or hub._probe_task.done():
        hub._probe_task = asyncio.ensure_future(probe_store(state))
        try:
            hub.record_probe(await asyncio.wait_for(asyncio.shield(hub._probe_task), STORE_PROBE_TIMEOUT_S + 0.5))
        except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
            pass
    else:
        with contextlib.suppress(Exception):
            await asyncio.wait_for(asyncio.shield(hub._probe_task), STORE_PROBE_TIMEOUT_S + 0.5)


async def _sizes_prefetch(state: Any, hub: HealthHub) -> None:
    """The store sizes: stale while a refresh runs in the background, else read now
    (bounded by 3 s)."""
    entry = hub.cache.get("sizes")
    if entry is not None and entry.value is not None:
        if _mono() - entry.read_mono >= SIZES_TTL_S and (entry.task is None or entry.task.done()):
            hub.spawn(hub.cached("sizes", SIZES_TTL_S, lambda: store_sizes(state), timeout=SIZES_TIMEOUT_S))
        return
    await hub.cached("sizes", SIZES_TTL_S, lambda: store_sizes(state), timeout=SIZES_TIMEOUT_S)


async def _store_block(state: Any, hub: HealthHub, *, sampler_running: bool, with_sizes: bool,
                       unknowns: list, inputs: Any) -> Any:
    from ..api.routes_diagnostics import _schema_migration_block
    from ..models_health import SchemaMigrationReading, StoreBlock
    from .health_assess import unknown

    if not sampler_running:
        await _route_probe(state, hub)
    probes = list(hub.probes)
    inputs.store_probes = tuple(probes)
    if not probes:
        unknowns.append(unknown("store.probe", "no_answer"))
    st_type = store_type(state)
    persistent = st_type != "InMemoryESClient"
    last = probes[-1] if probes else None
    recent = probes[-10:]
    window = [p for p in probes if p.ok and p.ms is not None and _mono() - p.mono <= 300]
    p95 = None
    if window:
        values = sorted(float(p.ms) for p in window)
        p95 = values[max(0, math.ceil(0.95 * len(values)) - 1)]
    reasons = inputs.degraded_reasons or ()
    if not persistent:
        top_bar = "in_memory"
    elif last is not None and not last.ok:
        top_bar = "unreachable"
    elif reasons:
        top_bar = "degraded"
    else:
        top_bar = "healthy"
    migration = _schema_migration_block(state)
    sizes = None
    if with_sizes:
        await _sizes_prefetch(state, hub)
        entry = hub.cache.get("sizes")
        if entry is not None and entry.value is not None:
            sizes = entry.value
        else:
            unknowns.append(unknown("store.sizes", (entry.reason if entry is not None else "") or "timeout_3"))
    return StoreBlock(
        backend=store_backend(state), store_type=st_type, persistent=persistent, top_bar=top_bar,
        reachable=None if last is None else bool(last.ok), latency_ms=None if last is None else last.ms,
        latency_p95_ms_5m=p95,
        slow_probes=sum(1 for p in recent if p.ok and p.ms is not None and p.ms >= 1000.0),
        probes=len(recent), last_probe_at=None if last is None else last.at, last_ok_at=hub.last_ok_at,
        schema_migration=SchemaMigrationReading(
            state=migration.get("state") if migration.get("state") in ("ok", "failed", "not_applicable")
            else "not_applicable",
            failed=bool(migration.get("failed")), remediation=str(migration.get("remediation") or ""),
        ),
        sizes=sizes,
    )


def _silence_threshold(state: Any, prefs: Any, source_id: str) -> float:
    k = float(getattr(type(state), "_SILENT_SOURCE_K", 4.0))
    floor = float(getattr(type(state), "_SILENT_SOURCE_FLOOR_SECONDS", 1800))
    established_obs = int(getattr(type(state), "_SILENT_SOURCE_ESTABLISHED_OBS", 2))
    interval = max(1, int(getattr(prefs, "poll_interval_seconds", 30) or 30))
    base = k * interval
    ticks = (getattr(state, "_source_event_ticks", {}) or {}).get(source_id, 0)
    return max(base, floor) if ticks >= established_obs else base


def _row_state(row: dict[str, Any], *, collection_paused: bool, receiver: dict | None) -> str:
    if not row.get("enabled"):
        return "off"
    kind = row.get("kind")
    if kind == "push":
        rstate = (receiver or {}).get("state") or "not_started"
        if rstate == "retrying":
            return "retrying"
        if rstate == "stopped":
            return "stopped"
        if row.get("silent"):
            return "silent"
        if rstate in ("running", "listening"):
            return "receiving"
        return "not_started"
    if row.get("last_poll_ok") is False:
        return "failing"
    if row.get("silent"):
        return "silent"
    if collection_paused:
        return "paused"
    if not row.get("last_poll_at"):
        return "waiting"
    return "collecting"


async def _sources_block(state: Any, hub: HealthHub, *, with_rows: bool, refresh: bool, demo: bool,
                         now: datetime, unknowns: list, inputs: Any, defs: dict[str, Any]) -> Any:
    from ..connectors.registry import get_registry
    from ..models_health import CollectionReading, ReadClassCounts, SourceRow, SourcesBlock
    from . import receiver_status
    from .health_assess import unknown
    from .source_insights import poll_error_fields

    prefs = state.prefs
    reg = get_registry()
    now_ms = int(now.timestamp() * 1000)
    bg = background_started()
    kill = bool(getattr(getattr(prefs, "caps", None), "kill_switch", False))
    poller = getattr(state, "poller", None)
    poller_alive = _task_alive(getattr(poller, "_task", None))
    inputs.poller_alive = poller_alive if bg else None
    if demo:
        paused_reason = "demo"  # health SPEC 4.9: the Demo's collection reads paused for the Demo
    elif not bg:
        paused_reason = "background_off"
    elif kill:
        paused_reason = "kill_switch"
    elif not prefs.setup_complete:
        paused_reason = "setup_incomplete"
    elif not prefs.polling_enabled:
        paused_reason = "polling_off"
    else:
        paused_reason = None

    # The raw rows: the Demo overlay (memory) or, for the route, the real rows with
    # their enrichment (cached 15 s); the sampler builds its view from memory only.
    raw: list[dict[str, Any]] | None = None
    if demo:
        raw = [dict(r) for r in state.demo_source_health_overlay()]
    if with_rows:
        entry = await _read(hub, defs, _rows_key(state, demo), refresh=refresh)
        if entry.ok and entry.value is not None:
            raw = [dict(r) for r in entry.value]
        elif not demo:
            unknowns.append(unknown("sources.rows", entry.reason or "failed"))

    snaps: dict[str, Any] = {}
    if not demo:
        with contextlib.suppress(Exception):
            snaps = poller.last_tick_by_source() or {} if poller is not None else {}
    try:
        silent_ids = set(state.silent_sources()) if not demo else set()
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        silent_ids = set()
    last_events = dict(getattr(state, "_source_last_event", {}) or {})

    if demo:
        sources_meta = [
            {"source_id": r.get("source_id"), "source_type": str(r.get("source_type") or "generic"),
             "enabled": bool(r.get("enabled", True)), "kind": r.get("kind") or "push",
             "name": str(r.get("source_name") or r.get("source_id"))}
            for r in raw or []
        ]
    else:
        sources_meta = []
        for src in getattr(prefs, "sources", []) or []:
            is_receiver = reg.is_receiver(src.source_type)
            kind = "push" if is_receiver else ("pull" if reg.is_pull(src.source_type) else "unknown")
            sources_meta.append({"source_id": src.id, "source_type": src.source_type.value,
                                 "enabled": bool(src.enabled), "kind": kind,
                                 "name": src.display_name or src.id})
    by_raw = {str(r.get("source_id")): r for r in (raw or [])}

    ticks: dict[str, tuple[str, bool]] = {}
    reasons: dict[str, str | None] = {}
    silent_since: dict[str, str | None] = {}
    receivers: dict[str, tuple[str, str | None]] = {}
    failing = retrying = silent = 0
    events_per_min = 0.0
    worst: int | None = None
    last_pass: str | None = None
    pull_enabled = 0
    for meta in sources_meta:
        sid = str(meta["source_id"])
        if not meta["enabled"]:
            continue
        row = by_raw.get(sid) or {}
        if meta["kind"] == "pull":
            pull_enabled += 1
            snap = snaps.get(sid) if not demo else (
                {"ts": row.get("last_poll_at"), "ok": row.get("last_poll_ok"),
                 "events_per_min": row.get("events_per_min"), "error": row.get("last_poll_error")}
                if row.get("last_poll_at") else None)
            if isinstance(snap, dict) and snap.get("ts"):
                ok = bool(snap.get("ok"))
                ticks[sid] = (str(snap.get("ts")), ok)
                last_pass = max(last_pass or "", str(snap.get("ts"))) or None
                if not ok:
                    failing += 1
                    reason = row.get("status_reason")
                    if not reason and not demo:
                        reason = poll_error_fields(snap.get("error"), meta["source_type"]).get("status_reason")
                    reasons[sid] = reason
                with contextlib.suppress(TypeError, ValueError):
                    events_per_min += float(snap.get("events_per_min") or 0.0)
        elif meta["kind"] == "push":
            status = receiver_status.get(sid) if not demo else (row.get("receiver") or None)
            rstate = str((status or {}).get("state") or "not_started")
            receivers[sid] = (rstate, (status or {}).get("since"))
            retrying += int(rstate == "retrying")
            if demo:
                with contextlib.suppress(TypeError, ValueError):
                    events_per_min += float(row.get("events_per_min") or 0.0)
            else:
                ingest = getattr(state, "ingest_service", None)
                with contextlib.suppress(Exception):
                    events_per_min += float(ingest.events_per_min_for_source(sid) or 0.0) if ingest else 0.0
        is_silent = (sid in silent_ids) if not demo else bool(row.get("silent"))
        if is_silent:
            silent += 1
            last = last_events.get(sid)
            onset = None
            if isinstance(last, datetime):
                last_utc = last if last.tzinfo else last.replace(tzinfo=timezone.utc)
                onset = _iso(last_utc + timedelta(seconds=_silence_threshold(state, prefs, sid)))
            silent_since[sid] = onset
        last_ev = last_events.get(sid) if not demo else None
        last_ms = int(last_ev.timestamp() * 1000) if isinstance(last_ev, datetime) else int(
            row.get("last_event_millis") or 0)
        if last_ms > 0:
            age = max(0, (now_ms - last_ms) // 1000)
            worst = age if worst is None else max(worst, age)
    inputs.source_ticks = ticks
    inputs.source_reasons = reasons
    inputs.silent_since = silent_since
    inputs.receivers = receivers

    # LOGS' read limiter (HEALTH-D32): the row field, else the process limiter's snapshot.
    limiter_by_source: dict[str, dict[str, Any]] = {}
    if raw is not None and not demo:
        for row in raw:
            counts = read_limiter_counts(row.get("read_limiter"))
            if counts is not None:
                limiter_by_source[str(row.get("source_id"))] = counts
    if not limiter_by_source and not demo:
        limiter = getattr(state, "source_read_limiter", None) if _limiter_merged(state) else None
        with contextlib.suppress(Exception):
            for entry in (limiter.snapshot() if limiter is not None else []) or []:
                counts = read_limiter_counts(entry)
                if counts is not None and entry.get("source_id"):
                    limiter_by_source[str(entry["source_id"])] = counts
    metered = bool(limiter_by_source)
    if (not metered and not demo and with_rows and raw and _limiter_merged(state)):
        unknowns.append(unknown("sources.read_limiter", "limiter_missing"))

    rows_out = None
    if with_rows and raw is not None:
        rows_list = []
        for meta in sources_meta:
            sid = str(meta["source_id"])
            row = by_raw.get(sid) or {"enabled": meta["enabled"], "kind": meta["kind"]}
            row.setdefault("kind", meta["kind"])
            row.setdefault("enabled", meta["enabled"])
            if not demo:
                row["silent"] = sid in silent_ids
            receiver = receivers.get(sid)
            rec = {"state": receiver[0]} if receiver else (row.get("receiver") or None)
            if demo and meta["kind"] == "push":
                # The Demo's simulated receivers: a live Demo receives, a seeded one is
                # paused with the rest of the Demo's collection (health SPEC 4.9).
                live = str(row.get("state") or "") == "live"
                state_word = ("silent" if row.get("silent") else "receiving") if live else "paused"
            else:
                state_word = _row_state(row, collection_paused=paused_reason is not None and meta["kind"] == "pull",
                                        receiver=rec)
            last_ms = int(row.get("last_event_millis") or 0)
            counts = limiter_by_source.get(sid)
            restarts = None
            if meta["kind"] == "push":
                status = receiver_status.get(sid) if not demo else None
                restarts = int((status or {}).get("restarts") or 0) if status is not None else None
            rows_list.append(SourceRow(
                source_id=sid, name=meta["name"], source_type=meta["source_type"], kind=meta["kind"],
                enabled=meta["enabled"], state=state_word,  # type: ignore[arg-type]
                reason=row.get("status_reason") if state_word in ("failing", "retrying") else None,
                poll_error_kind=row.get("poll_error_kind"), last_poll_at=iso_seconds(row.get("last_poll_at")),
                last_event_at=_ms_to_iso(last_ms),
                lag_seconds=max(0, (now_ms - last_ms) // 1000) if last_ms > 0 else None,
                events_per_min=round(float(row.get("events_per_min") or 0.0), 2),
                receiver_restarts=restarts,
                reads_granted_1h=counts["granted"] if counts else None,
                reads_waited_1h=counts["waited"] if counts else None,
                reads_refused_1h=counts["refused"] if counts else None,
                # The split by class only where a read waited or was turned away (the
                # cell's tooltip); the sums carry the zeros (the payload stays small).
                reads_by_class=({k: ReadClassCounts(**v) for k, v in counts["by_class"].items()}
                                if counts and (counts["waited"] or counts["refused"]) else None),
            ))
        rows_list.sort(key=lambda r: _SOURCE_ROW_ORDER.get(r.state, 3))
        rows_out = rows_list[:50]
        hub.events_24h = sum(int((by_raw.get(m["source_id"]) or {}).get("events_24h") or 0) for m in sources_meta)
    return SourcesBlock(
        total=len(sources_meta), enabled=sum(1 for m in sources_meta if m["enabled"]),
        failing=failing, silent=silent, retrying=retrying,
        reads_refused_sources_1h=(sum(1 for c in limiter_by_source.values() if c["refused"] > 0)
                                  if metered else None),
        events_per_min=round(events_per_min, 2), events_24h=hub.events_24h,
        worst_last_event_seconds=worst,
        collection=CollectionReading(
            running=bool(poller_alive and paused_reason is None), paused_reason=paused_reason,
            pull_sources=pull_enabled, interval_seconds=int(getattr(prefs, "poll_interval_seconds", 30) or 30),
            last_pass_at=last_pass,
        ),
        rows=rows_out, rows_total=len(sources_meta),
    )


def _limiter_merged(state: Any) -> bool:
    """Whether LOGS' read limiter exists in this build (``AppState.source_read_limiter``)."""
    return hasattr(type(state), "source_read_limiter")


async def _ai_block(state: Any, hub: HealthHub, *, refresh: bool, demo: bool, unknowns: list,
                    inputs: Any, defs: dict[str, Any]) -> Any:
    from ..models_health import AiBlock, BudgetReading, CallStats, ProviderRow, SpendFigures
    from .health_assess import unknown

    entry = await _read(hub, defs, _readiness_key(state), refresh=refresh)
    readiness = entry.value if entry.ok and isinstance(entry.value, dict) else None
    inputs.ai_readiness_read = readiness is not None
    if readiness is None:
        unknowns.append(unknown("ai.readiness", entry.reason or "failed"))
    providers = None
    enforcing = False
    open_keys = 0
    try:
        tracker = getattr(state, "_provider_health", None)
        if tracker is None:
            raise LookupError("no tracker")
        snap = tracker.snapshot()
        providers = [
            ProviderRow(
                provider=str(row.get("provider") or "unknown"), channel=str(row.get("channel") or "completion"),
                state=str(row.get("state") or "ok"), consecutive_failures=int(row.get("consecutive_failures") or 0),
                last_failure_class=str(row.get("last_failure_class") or ""),
                last_success_at=iso_seconds(row.get("last_success_at")),
                last_failure_at=iso_seconds(row.get("last_failure_at")),
            )
            for row in (snap.get("providers") or {}).values()
        ]
        breaker = snap.get("breaker") or {}
        enforcing = bool(breaker.get("enforced"))
        open_keys = sum(1 for k in (breaker.get("keys") or {}).values() if k.get("state") == "open")
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        providers = None
        unknowns.append(unknown("ai.providers", "failed"))
    counters = LLM_COUNTERS[bool(demo)]
    minutes = window_minutes(60)
    calls = CallStats(window_minutes=minutes, **counters.stats(minutes))
    stats15 = counters.stats(window_minutes(15))
    inputs.llm_calls_15m, inputs.llm_errors_15m = stats15["calls"], stats15["errors"]
    budget_entry = await _read(hub, defs, "budget", refresh=refresh)
    budget = None
    if budget_entry.ok and isinstance(budget_entry.value, dict):
        status = budget_entry.value["status"]
        daily = status.get("daily") or {}
        monthly = status.get("monthly") or {}
        share = status.get("events_share") if isinstance(status.get("events_share"), dict) else {}
        band = daily.get("band") if daily.get("band") in ("ok", "warn", "over") else None
        budget = BudgetReading(
            budget_enabled=bool(status.get("enabled")), on_exceed=str(status.get("on_exceed") or "block"),
            daily_cap_usd=daily.get("cap"), monthly_cap_usd=monthly.get("cap"),
            events_share=share.get("share") if share else None,
            events_share_reached=bool(share.get("reached")) if share else False,
            events_share_reached_at=budget_entry.value.get("reached_at"),
            spend=SpendFigures(
                today_usd=daily.get("spent"), daily_fraction=daily.get("fraction"), daily_band=band,
                month_usd=monthly.get("spent"), chat_today_usd=status.get("excluded_today"),
            ),
        )
    else:
        unknowns.append(unknown("ai.budget", budget_entry.reason or "failed"))
    return AiBlock(
        runtime_ready=bool(readiness.get("ready")) if readiness else False,
        runtime_provider=str(readiness.get("provider")) if readiness else None,
        providers=providers, breaker_enforcing=enforcing, breaker_open_keys=open_keys, calls=calls,
        budget=budget,
    )


def map_worker(worker_id: str, row: dict[str, Any], *, gate_reason: str | None, bg: bool) -> Any:
    """One ``scheduler_health()`` row as a :class:`WorkerRow` (health SPEC 6.5.5)."""
    from ..audit.changes import redact_text
    from ..models_health import WorkerRow

    last_attempt = str(row.get("last_attempt_at") or "") or None
    last_success = str(row.get("last_success_at") or "") or None
    error = str(row.get("last_error") or "")
    raw_cadence = str(row.get("cadence") or "")
    cadence = raw_cadence if raw_cadence in _CADENCES else "other"
    failing = bool(error) and _newer(last_attempt, last_success)
    paused = row.get("paused_reason")
    paused = paused if paused in _PAUSED_REASONS else None
    if failing:
        state_word, reason = "failing", None
    elif not row.get("enabled"):
        state_word, reason = "off", None
    elif row.get("gated"):
        state_word = "paused"
        reason = paused or ("manual" if cadence == "manual" else gate_reason)
    elif row.get("running"):
        state_word, reason = "running", None
    else:
        state_word, reason = ("stopped" if bg else "not_started"), None
    local_time = row.get("local_time")
    zone = row.get("zone")
    next_run = row.get("next_run_at")
    redacted = None
    if failing:
        cleaned, _removed = redact_text(error)
        redacted = cleaned[:200]
    processed = row.get("processed")
    return WorkerRow(
        id=str(worker_id)[:48], state=state_word, paused_reason=reason,  # type: ignore[arg-type]
        cadence=cadence,  # type: ignore[arg-type]
        local_time=local_time if isinstance(local_time, str) and _LOCAL_TIME_RE.match(local_time) else None,
        zone=zone if isinstance(zone, str) and len(zone) <= 64 and _ZONE_RE.match(zone) else None,
        last_attempt_at=iso_seconds(last_attempt), last_success_at=iso_seconds(last_success),
        next_run_at=iso_seconds(next_run) if isinstance(next_run, str) and _parse_iso_ok(next_run) else None,
        processed=int(processed) if isinstance(processed, int) else None,
        error=redacted, scope="process",
    )


def _newer(attempt: str | None, success: str | None) -> bool:
    """Whether the last attempt is newer than the last success (or there is none)."""
    a = _parse_dt(attempt)
    if a is None:
        return False
    b = _parse_dt(success)
    return b is None or a > b


def _parse_dt(text: str | None) -> datetime | None:
    if not text:
        return None
    try:
        dt = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _parse_iso_ok(text: str) -> bool:
    try:
        datetime.fromisoformat(text.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


def _gate_reason(state: Any) -> str | None:
    prefs = state.prefs
    if bool(getattr(getattr(prefs, "demo", None), "active", False)):
        return "demo"
    if not prefs.setup_complete:
        return "setup"
    if bool(getattr(getattr(prefs, "caps", None), "kill_switch", False)):
        return "kill_switch"
    return None


def _builtin_workers(state: Any, sampler: Any) -> list[Any]:
    from ..models_health import WorkerRow

    bg = background_started()
    rows = []
    poller_alive = _task_alive(getattr(getattr(state, "poller", None), "_task", None))
    prefs = state.prefs
    demo = bool(getattr(state, "demo_active", False))
    kill = bool(getattr(getattr(prefs, "caps", None), "kill_switch", False))
    if not bg:
        poller_state, reason = "not_started", None
    elif demo:
        poller_state, reason = "paused", "demo"
    elif kill:
        poller_state, reason = "paused", "kill_switch"
    elif not prefs.setup_complete:
        poller_state, reason = "paused", "setup"
    elif not prefs.polling_enabled:
        poller_state, reason = "off", None
    else:
        poller_state, reason = ("running", None) if poller_alive else ("stopped", None)
    if poller_state == "paused" and not poller_alive:
        poller_state = "stopped" if bg else "not_started"
        reason = None
    rows.append(WorkerRow(id="poller", state=poller_state, paused_reason=reason,  # type: ignore[arg-type]
                          cadence="continuous", scope="process"))
    runner = getattr(state, "job_runner", None)
    runner_alive = _task_alive(getattr(runner, "_task", None))
    rows.append(WorkerRow(id="job_runner", state="running" if runner_alive else ("stopped" if bg else "not_started"),
                          cadence="continuous", scope="process"))
    rows.append(WorkerRow(id="update_audit_reconciler",
                          state="running" if getattr(state, "_update_audit_running", False) else "off",
                          cadence="continuous", scope="process"))
    monitor = getattr(state, "loop_lag", None)
    rows.append(WorkerRow(id="loop_lag_monitor",
                          state="running" if bool(getattr(monitor, "running", False)) else (
                              "stopped" if bg else "not_started"),
                          cadence="continuous", scope="process"))
    sampler_running = sampler is not None and sampler.running
    rows.append(WorkerRow(id="health_sampler", state="running" if sampler_running else (
        "stopped" if bg else "not_started"), cadence="continuous", scope="process"))
    return rows


async def _background_block(state: Any, hub: HealthHub, *, refresh: bool, demo: bool, sampler: Any,
                            unknowns: list, inputs: Any, defs: dict[str, Any]) -> Any:
    from ..models_health import (
        BackgroundBlock,
        ChatReading,
        InvestigationsReading,
        JobKindCount,
        JobsReading,
        NotificationsReading,
        NotificationTypeCounts,
    )
    from .health_assess import unknown

    bg = background_started()
    workers = None
    entry = await _read(hub, defs, "workers", refresh=refresh)
    if entry.ok and isinstance(entry.value, dict):
        gate_reason = _gate_reason(state)
        workers = _builtin_workers(state, sampler)
        for wid, row in sorted((entry.value.get("workers") or {}).items()):
            if isinstance(row, dict):
                workers.append(map_worker(str(wid), row, gate_reason=gate_reason, bg=bg))
    else:
        unknowns.append(unknown("background.workers", entry.reason or "failed"))
    # Jobs (shared): counts only.
    jobs_entry = await _read(hub, defs, "jobs", refresh=refresh)
    inputs.jobs_read = (jobs_entry.read_mono, bool(jobs_entry.ok)) if jobs_entry.read_mono > -_INF else None
    if jobs_entry.ok and isinstance(jobs_entry.value, dict):
        counts = dict(jobs_entry.value)
        by_kind = [JobKindCount(**k) for k in counts.pop("by_kind", [])][:8]
        jobs = JobsReading(readable=True, by_kind=by_kind, **{
            k: counts.get(k, 0) for k in ("queued", "running", "succeeded_24h", "partial_24h",
                                          "failed_24h", "cancelled_24h")
        }, oldest_queued_seconds=counts.get("oldest_queued_seconds"))
    else:
        jobs = JobsReading(readable=False)
        unknowns.append(unknown("background.jobs", jobs_entry.reason or "failed"))
    # Investigations (the active stack's registry).
    investigations = None
    try:
        registry = state.investigations
        active = registry.active()
        queued = [h for h in active if h.state == "queued"]
        running = [h for h in active if h.state == "running"]
        prefs = state.execution_prefs
        cap = max(1, int(getattr(prefs.caps, "max_concurrent", 3)))
        gate = getattr(state, "investigation_gate", None)
        in_use = len(running) if demo or gate is None else int(getattr(gate, "active", 0) or 0)
        now = _wall()
        oldest = None
        for handle in queued:
            queued_at = getattr(handle, "queued_at", None)
            if isinstance(queued_at, datetime):
                age = int((now - queued_at).total_seconds())
                oldest = age if oldest is None else max(oldest, age)
        investigations = InvestigationsReading(
            queued=len(queued), running=len(running), finished_recently=len(registry.recent()),
            slots_in_use=in_use, slots_cap=cap, oldest_queued_seconds=oldest,
        )
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        investigations = InvestigationsReading()
    # Chat (the real registry).
    try:
        cfg = state.execution_prefs.chat_agent
        registry = state.chat_turns
        refusals = getattr(registry, "refusals", None)
        totals = refusals.totals(window_minutes(15)) if refusals is not None else {"global": 0, "user": 0}
        chat = ChatReading(
            turns_running=int(registry.active), people=int(getattr(registry, "people", 0) or 0),
            per_user_limit=int(getattr(cfg, "max_concurrent_turns_per_user", 12) or 12),
            global_limit=int(getattr(cfg, "max_concurrent_turns_global", 48) or 48),
            refused_global_15m=int(totals.get("global", 0)), refused_person_15m=int(totals.get("user", 0)),
        )
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        chat = ChatReading()
    # Notifications (this process's dispatcher).
    try:
        cfg = getattr(state.prefs, "notifications", None)
        channels = [c for c in (getattr(cfg, "channels", None) or []) if getattr(c, "enabled", False)]
        minutes = window_minutes(60)
        stats = NOTIFY_COUNTERS.stats(minutes)
        notifications = NotificationsReading(
            channels_enabled=len(channels), window_minutes=minutes, sent=stats["sent"], failed=stats["failed"],
            by_type=[NotificationTypeCounts(**t) for t in stats["by_type"]],
        )
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        notifications = NotificationsReading()
        unknowns.append(unknown("background.notifications", "failed"))
    return BackgroundBlock(workers=workers, jobs=jobs, investigations=investigations, chat=chat,
                           notifications=notifications)


def _bus_stats(bus: Any) -> dict[str, int]:
    if hasattr(bus, "stats"):
        return dict(bus.stats())
    return {"subscribers": int(getattr(bus, "subscriber_count", 0) or 0),
            "heartbeat_seconds": int(getattr(bus, "heartbeat_seconds", 15) or 15)}


def _realtime_block(state: Any) -> Any:
    """This process's live updates. While Demo mode is on, ``GET /api/events`` subscribes
    browsers to the Demo's own bus (``state.event_bus``), so the figures add up both
    transports: a browser is on one of them, and both are this process (health SPEC
    4.9). The cap and the heartbeat are the active transport's."""
    from ..models_health import RealtimeBlock
    from ..realtime import get_event_bus

    real = get_event_bus()
    try:
        active = getattr(state, "event_bus", None) or real
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        active = real
    buses = [real] if active is real else [real, active]
    stats = [_bus_stats(bus) for bus in buses]
    lead = stats[-1]

    def total(name: str) -> int:
        return sum(int(st.get(name, 0) or 0) for st in stats)

    enabled = bool(getattr(getattr(state.prefs, "realtime", None), "enabled", True))
    return RealtimeBlock(
        enabled=enabled, subscribers=total("subscribers"),
        max_subscribers=int(lead.get("max_subscribers", 1024)),
        published_15m=total("published_15m"), dropped_15m=total("dropped_15m"),
        evicted_15m=total("evicted_15m"), history_topics=total("history_topics"),
        heartbeat_seconds=int(lead.get("heartbeat_seconds", 15)),
    )


def _caches_block(state: Any, hub: HealthHub, unknowns: list) -> Any:
    from ..models_health import CacheFamily, CacheReading, CachesBlock, EnrichmentReading
    from .health_assess import unknown

    cache = state.cache
    failed: set[str] = set()
    status = fail_open(cache.status, {}, failed, "cache") if hasattr(cache, "status") else {}
    if not isinstance(status, dict):
        status = {}
    reachable = ping_ms = None
    if "cache" in failed:
        unknowns.append(unknown("caches.ping", "failed"))
    elif status.get("configured") and status.get("connected"):
        if hub.ping is None:
            unknowns.append(unknown("caches.ping", "no_answer"))
        else:
            ping_ms = hub.ping[1]
            reachable = ping_ms is not None
    reading = CacheReading(
        backend=status.get("backend", "memory"), configured=bool(status.get("configured")),
        connected=bool(status.get("connected")), reachable=reachable, ping_ms=ping_ms,
        reads_15m=int(status.get("reads_15m", 0)), hits_15m=int(status.get("hits_15m", 0)),
        errors_15m=int(status.get("errors_15m", 0)), hit_rate=status.get("hit_rate"),
        memory_entries=int(status.get("memory_entries", 0)), memory_cap=int(status.get("memory_cap", 10_000)),
        families=[CacheFamily(**f) for f in status.get("families", [])][:3],
    )
    enrichment = EnrichmentReading()
    try:
        cfg = state.enrichment_settings
        secrets = state.secrets
        on = need_key = keyless = 0
        for cls in state.enrichment_registry.classes():
            try:
                manifest = cls.manifest()
                if not cls.enabled_by_config(cfg):
                    continue
                on += 1
                is_keyless = bool(manifest.keyless or not manifest.secret_fields)
                keyless += int(is_keyless)
                need_key += int((not is_keyless) and not cls.key_present(secrets))
            except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                continue
        enrichment = EnrichmentReading(enabled=bool(getattr(cfg, "enabled", True)), providers_on=on,
                                       providers_need_key=need_key, keyless_on=keyless)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        pass
    return CachesBlock(cache=reading, enrichment=enrichment)


def _audit_block() -> Any:
    from ..audit.views import dropped_total
    from ..models_health import AuditBlock

    writes_15, failed_15 = AUDIT_COUNTER.window(window_minutes(15))
    writes_60, failed_60 = AUDIT_COUNTER.window(window_minutes(60))
    return AuditBlock(
        writes_15m=writes_15, failed_15m=failed_15, writes_1h=writes_60, failed_1h=failed_60,
        last_write_at=AUDIT_COUNTER.last_write_at, last_failure_at=AUDIT_COUNTER.last_failure_at,
        failing_since=AUDIT_COUNTER.failing_since, failed_since_start=AUDIT_COUNTER.failed_since_start,
        view_rows_dropped=int(fail_open(dropped_total, 0, set(), "views") or 0),
    )


async def collect(state: Any, *, with_rows: bool, refresh: bool = True, sampler: Any = None) -> Any:
    """One snapshot of every block (health SPEC 5.1 for the sampler, ``with_rows=False``;
    5.5 for the route, ``with_rows=True``). Every sub-read sits in its own ``try``; a read
    that fails or times out is an unknown with a code-built reason, never an error."""
    from ..api.routes import _degraded_reasons
    from .health_assess import HealthInputs, HealthSnapshot, unknown

    hub = hub_for(state)
    now = _wall()
    mono = _mono()
    demo = bool(getattr(state, "demo_active", False))
    unknowns: list = []
    prefs = state.prefs
    inputs = HealthInputs(
        setup_complete=bool(prefs.setup_complete), polling_enabled=bool(prefs.polling_enabled),
        kill_switch=bool(getattr(getattr(prefs, "caps", None), "kill_switch", False)),
        background_started=background_started(),
    )
    try:
        inputs.degraded_reasons = tuple(_degraded_reasons(state))
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        inputs.degraded_reasons = None
    try:  # Round 21 (FIX-D13): imported here, so neither module imports the other at load
        from . import fail_open as _fail_open

        inputs.fail_open_1h = dict(_fail_open.totals(60))
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        inputs.fail_open_1h = {}
    sampler_running = sampler is not None and sampler.running
    snap = HealthSnapshot(now=now, mono=mono, demo_active=demo, started_at=started_at(),
                          instance=instance_id(), inputs=inputs)
    # Every bounded read at once (health SPEC 5.5 step 2): the slowest bounds the whole.
    defs: dict[str, Any] = {}
    try:
        defs = _read_defs(state, with_rows=with_rows, demo=demo)
        pending = [_read(hub, defs, key, refresh=refresh) for key in defs]
        if with_rows:
            pending.append(_sizes_prefetch(state, hub))
        if not sampler_running:
            pending.append(_route_probe(state, hub))
        await asyncio.gather(*pending, return_exceptions=True)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health prefetch failed", exc_info=True)
    try:
        snap.application = _application_block(state, hub, sample_cpu=not sampler_running or sampler is not None
                                              and sampler.in_tick, unknowns=unknowns)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health application block failed", exc_info=True)
    try:
        snap.store = await _store_block(state, hub, sampler_running=sampler_running, with_sizes=with_rows,
                                        unknowns=unknowns, inputs=inputs)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health store block failed", exc_info=True)
        unknowns.append(unknown("store.probe", "failed"))
    try:
        snap.sources = await _sources_block(state, hub, with_rows=with_rows, refresh=refresh, demo=demo, now=now,
                                            unknowns=unknowns, inputs=inputs, defs=defs)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health sources block failed", exc_info=True)
        unknowns.append(unknown("sources.read", "failed"))
    try:
        snap.ai = await _ai_block(state, hub, refresh=refresh, demo=demo, unknowns=unknowns, inputs=inputs,
                                  defs=defs)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health AI block failed", exc_info=True)
        unknowns.append(unknown("ai.readiness", "failed"))
    try:
        snap.background = await _background_block(state, hub, refresh=refresh, demo=demo, sampler=sampler,
                                                  unknowns=unknowns, inputs=inputs, defs=defs)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health background block failed", exc_info=True)
        unknowns.append(unknown("background.workers", "failed"))
    try:
        snap.realtime = _realtime_block(state)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health realtime block failed", exc_info=True)
    try:
        snap.caches = _caches_block(state, hub, unknowns)
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health caches block failed", exc_info=True)
    try:
        snap.audit = _audit_block()
    except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
        logger.debug("health audit block failed", exc_info=True)
    # History is an unknown when no trends are kept here.
    if not background_started():
        unknowns.append(unknown("history", "history_off"))
    elif sampler is None:
        unknowns.append(unknown("history", "history_not_running"))
    elif not sampler.running:
        stopped = sampler.stopped_at
        unknowns.append(unknown("history", "history_stopped", time=_hhmm(stopped)) if stopped
                        else unknown("history", "history_not_running"))
    # De-duplicate unknowns by id (the first reason wins).
    seen: set[str] = set()
    snap.unknowns = [u for u in unknowns if not (u.id in seen or seen.add(u.id))]
    return snap


def _hhmm(value: str | None) -> str:
    try:
        dt = datetime.fromisoformat(str(value))
        return f"{dt.astimezone(timezone.utc):%H:%M} UTC"
    except (TypeError, ValueError):
        return "an unknown time"


# --------------------------------------------------------------------------- #
# The sampler (health SPEC 5.1, HEALTH-D6)
# --------------------------------------------------------------------------- #
class HealthSampler:
    """One tick every ``interval`` seconds: in-memory reads every tick, the store probe
    every third, the I/O inputs every sixth (through the route's caches), then
    :func:`~app.engine.health_assess.assess` over every section. Never writes, never
    raises and never runs two ticks at once."""

    def __init__(self, state: Any, *, interval: float = SAMPLE_SECONDS,
                 sleep: Callable[[float], Any] = asyncio.sleep) -> None:
        from .health_assess import AssessState

        self._state_ref = weakref.ref(state)
        self.interval = float(interval)
        self._sleep = sleep
        self._task: asyncio.Task | None = None
        self.ticks = 0
        self.in_tick = False
        self.state = AssessState()
        self.checks: list = []
        self.sections: list = []
        self.last_snapshot: Any = None
        self.hour = SeriesRing(HOUR_SERIES, HOUR_POINTS)
        self.day = SeriesRing(DAY_SERIES, DAY_POINTS)
        self.started_at = _iso(_wall())
        self.stopped_at: str | None = None
        self.tick_seconds: deque[float] = deque(maxlen=360)
        self._lock = asyncio.Lock()

    @property
    def owner(self) -> Any:
        return self._state_ref()

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    def start(self) -> None:
        if self.running:
            return
        self.stopped_at = None
        self._task = asyncio.get_running_loop().create_task(self._run(), name="health-sampler")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self.stopped_at = _iso(_wall())
        state = self.owner
        if state is not None:
            with contextlib.suppress(Exception):
                await hub_for(state).aclose()

    async def _run(self) -> None:
        try:
            while True:
                await self.tick()
                await self._sleep(self.interval)
        finally:
            if self.stopped_at is None:
                self.stopped_at = _iso(_wall())

    async def tick(self) -> None:
        """One evaluation. Every collaborator sits in its own ``try``: a tick never
        raises (health SPEC A17)."""
        if self._lock.locked():
            return
        async with self._lock:
            state = self.owner
            if state is None:
                return
            started = time.perf_counter()
            self.ticks += 1
            n = self.ticks
            self.in_tick = True
            hub = hub_for(state)
            try:
                if n % PROBE_EVERY == 1 or PROBE_EVERY == 1:
                    with contextlib.suppress(Exception):
                        hub.record_probe(await probe_store(state))
                slow = n % SLOW_EVERY == 1 or SLOW_EVERY == 1
                if slow:
                    await self._slow_reads(state, hub)
                snap = await collect(state, with_rows=False, refresh=slow, sampler=self)
                self.last_snapshot = snap
                with contextlib.suppress(Exception):
                    from .health_assess import assess

                    self.checks, self.sections, self.state = assess(
                        snap, demo_active=snap.demo_active, previous=self.state, now=snap.now)
                with contextlib.suppress(Exception):
                    self._record_point(snap)
                if n % DAY_FOLD == 0:
                    with contextlib.suppress(Exception):
                        self._fold_day()
            except Exception:  # noqa: BLE001 (fail-open: a health read never raises)
                logger.debug("health sampler tick failed", exc_info=True)
            finally:
                self.in_tick = False
                self.tick_seconds.append(time.perf_counter() - started)

    async def _slow_reads(self, state: Any, hub: HealthHub) -> None:
        cache = getattr(state, "cache", None)
        if cache is not None and hasattr(cache, "ping"):
            with contextlib.suppress(Exception):
                ms = await asyncio.wait_for(cache.ping(REDIS_PING_TIMEOUT_S), REDIS_PING_TIMEOUT_S + 0.5)
                hub.ping = (_mono(), ms)
        with contextlib.suppress(Exception):
            hub.process.limits(force=True)

    def _record_point(self, snap: Any) -> None:
        app = snap.application
        store = snap.store
        api_requests, api_errors = REQUEST_COUNTERS.drain_interval()
        real = LLM_COUNTERS[False].drain_interval()
        demo = LLM_COUNTERS[True].drain_interval()
        bg = snap.background
        self.hour.append(snap.now.timestamp(), {
            "rss_bytes": app.memory.rss_bytes if app else None,
            "cpu_percent": app.cpu.percent_1m if app else None,
            "loop_p99_ms": app.event_loop.p99_ms if app and app.event_loop.available else None,
            "store_ms": store.latency_ms if store else None,
            "api_requests": api_requests, "api_server_errors": api_errors,
            "llm_calls_real": real[0], "llm_errors_real": real[1], "llm_p95_ms_real": real[2],
            "llm_calls_demo": demo[0], "llm_errors_demo": demo[1], "llm_p95_ms_demo": demo[2],
            "sse_subscribers": snap.realtime.subscribers if snap.realtime else None,
            "investigations_running": (bg.investigations.running if bg and bg.investigations else None),
            "chat_turns": bg.chat.turns_running if bg else None,
        })

    def _fold_day(self) -> None:
        last = DAY_FOLD
        times = self.hour.times(last)
        if not times:
            return

        def values(name: str) -> list[float]:
            return [v for v in self.hour.series(name, last) if v is not None]

        def agg(name: str, how: str) -> float | None:
            vals = values(name)
            if not vals:
                return None
            if how == "max":
                return max(vals)
            if how == "sum":
                return sum(vals)
            return sum(vals) / len(vals)

        self.day.append(times[-1], {
            "rss_bytes": agg("rss_bytes", "max"), "cpu_percent": agg("cpu_percent", "mean"),
            "loop_p99_ms": agg("loop_p99_ms", "max"), "store_ms": agg("store_ms", "max"),
            "api_requests": agg("api_requests", "sum"), "api_server_errors": agg("api_server_errors", "sum"),
            "llm_calls_real": agg("llm_calls_real", "sum"), "llm_errors_real": agg("llm_errors_real", "sum"),
            "llm_calls_demo": agg("llm_calls_demo", "sum"), "llm_errors_demo": agg("llm_errors_demo", "sum"),
        })

    def history(self, window: str, *, demo: bool) -> Any:
        """The trend series of ``window`` (``hour`` or ``day``) for the response."""
        from ..models_health import HealthHistory

        flag = "demo" if demo else "real"
        if window == "day":
            ring, ids, step = self.day, DAY_RESPONSE, 300
        else:
            ring, ids, step = self.hour, HOUR_RESPONSE, max(1, int(round(self.interval)))
        series = {}
        for name in ids:
            source = f"{name}_{flag}" if name.startswith("llm_") else name
            series[name] = ring.series(source)
        times = ring.times()
        first = _iso(datetime.fromtimestamp(times[0], tz=timezone.utc)) if times else self.started_at
        last = _iso(datetime.fromtimestamp(times[-1], tz=timezone.utc)) if times else self.started_at
        return HealthHistory(window=window, step_seconds=step, started_at=first, end_at=last,  # type: ignore[arg-type]
                             series=series)


_SAMPLER: HealthSampler | None = None


def sampler_for(state: Any) -> HealthSampler | None:
    """The process's sampler when it belongs to ``state`` (else ``None``)."""
    sampler = _SAMPLER
    if sampler is not None and sampler.owner is state:
        return sampler
    return None


def start_sampler(state: Any, **kwargs: Any) -> HealthSampler:
    """Start (or keep running) the sampler bound to ``state`` and record that this
    process started its background work (HEALTH-D31)."""
    global _SAMPLER
    PROCESS.background_started = True
    mark_started()
    sampler = _SAMPLER
    if sampler is None or sampler.owner is not state:
        sampler = _SAMPLER = HealthSampler(state, **kwargs)
    sampler.start()
    return sampler


async def stop_sampler(state: Any) -> None:
    sampler = sampler_for(state)
    if sampler is not None:
        await sampler.stop()


def reset() -> None:
    """Tests only: every counter, the sampler, the hubs and the process marks."""
    global _SAMPLER, _LIBRARIES
    for counters in LLM_COUNTERS.values():
        counters.reset()
    REQUEST_COUNTERS.reset()
    NOTIFY_COUNTERS.reset()
    AUDIT_COUNTER.reset()
    try:  # Round 21 (FIX-D13): imported here, so neither module imports the other at load
        from . import fail_open as _fail_open

        _fail_open.reset()
    except Exception:  # noqa: BLE001 (tests only; never raises)
        logger.debug("fail-open reset failed", exc_info=True)
    _SAMPLER = None
    _HUBS.clear()
    PROCESS.background_started = False
    PROCESS.started_wall = None
    PROCESS.started_mono = None


__all__ = [
    "AUDIT_COUNTER", "AuditHealthCounter", "CLOCKS", "CacheCounters", "HealthHub", "HealthSampler",
    "LLM_COUNTERS", "LlmCounters", "MinuteCounters", "NOTIFY_COUNTERS", "NotificationCounters",
    "PROCESS", "ProcessProbe", "REQUEST_COUNTERS", "RequestCounters", "SeriesRing", "background_started",
    "bin_for", "cache_family", "collect", "hub_for", "instance_id", "library_versions", "map_worker",
    "mark_started", "note_llm_call", "note_notification", "note_request", "parse_cgroup", "percentile_ms",
    "platform_text", "probe_store", "read_limiter_counts", "reset", "sampler_for", "start_sampler",
    "started_at", "stop_sampler", "store_sizes", "uptime_seconds", "window_minutes",
]
