"""The source page's figures and the health rows' additions (Round 19 SRC, sources SPEC
4.11).

* :func:`build_insights` answers ``GET /api/sources/{id}/insights``: the volume (the
  noise counters' per-source hourly ``ingested`` bands, 168 hours, with the usual band
  from the same hour on earlier days), the polls (the audit's ``poll`` rows of the last
  24 hours), the cases (an exact case aggregate over 7 days in the SLA zone), the feeds
  with their cursors, the last stored test, the key posture and the receiver state.
  Every part has a 2 s bound (3 s in all) and the answer is cached 30 s per stack and
  source; a viewer without ``cases:read`` gets the cases part removed after the cache.
* :func:`enrich_health_rows` adds to ``GET /api/sources/health``: findings, the lost
  secret names, the key posture, the last test, the configuration hash, the receiver
  state, ``events_24h`` and ``volume_24h``, from one cached counter read per stack.

Read only: nothing here writes a case, calls a model or reads a log through a write
credential. Error text served to a viewer is redacted (S18) and plain (#9).
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone
from typing import Any

from ..constants import NOISE_KEY, NOISE_NS
from ..models_sources import SourceFinding, SourceInsights, SourceVolumeBucket
from ..utils import now_utc, to_millis
from . import source_posture
from .source_test import (
    DAY_MS,
    HOUR_MS,
    INSIGHTS_CACHE_S,
    _iso,
    _nearest_rank,
    classify_error,
    config_hash,
    poll_cursor_key,
)

logger = logging.getLogger("tlsoc.source_insights")

PART_TIMEOUT_S = 2.0
TOTAL_TIMEOUT_S = 3.0
POLL_ROWS_MAX = 3000
USUAL_DAYS_NEEDED = 4

_NOISE_CACHE: dict[int, tuple[float, dict[str, Any]]] = {}
_INSIGHTS_CACHE: dict[tuple[int, str], tuple[float, dict[str, Any]]] = {}
_DEMO_HELD_CACHE: dict[int, tuple[float, list[int]]] = {}

WINDOW_TRUNCATED_SENTENCE = ("The last correlation read stopped at the page limit, so thresholds saw part of "
                             "the window.")
KEY_TOO_POWERFUL_SENTENCE = "Its key has more access than Agentic SOC allows."
CREDENTIAL_LOST_SENTENCE = "Its key was lost when the backend restarted. Enter it again."


def _stack(state: Any) -> int:
    demo = getattr(state, "_demo", None)
    return id(demo.kv if demo is not None else state.kv)


# --------------------------------------------------------------------------- #
# The noise counter document (one read per stack, 30 s)
# --------------------------------------------------------------------------- #
async def noise_doc(state: Any) -> dict[str, Any]:
    stack = _stack(state)
    hit = _NOISE_CACHE.get(stack)
    if hit is not None and time.monotonic() - hit[0] < INSIGHTS_CACHE_S:
        return hit[1]
    demo = getattr(state, "_demo", None)
    kv = demo.kv if demo is not None else state.kv
    try:
        doc = await asyncio.wait_for(kv.get(NOISE_NS, NOISE_KEY), PART_TIMEOUT_S)
    except Exception:  # noqa: BLE001 (advisory: an unread counter reads as no data)
        doc = None
    doc = doc if isinstance(doc, dict) else {}
    _NOISE_CACHE[stack] = (time.monotonic(), doc)
    return doc


def hourly_series(doc: dict[str, Any], source_id: str, now_ms: int, hours: int = 168
                  ) -> tuple[list[int], list[int | None], int]:
    """``(ingested per hour, events per hour or None, days with data in the last 8)``,
    oldest first, ending with the current hour (UTC epoch hours, as the store keys)."""
    from ..stores.noise_counters import _norm_bucket

    buckets = doc.get("buckets") if isinstance(doc.get("buckets"), dict) else {}
    end_hour = now_ms // HOUR_MS
    start_hour = end_hour - hours + 1
    counts = [0] * hours
    events: list[int | None] = [None] * hours
    days_with_data: set[int] = set()
    for key, raw in buckets.items():
        try:
            hour = int(key)
        except (TypeError, ValueError):
            continue
        sub_raw = ((raw or {}).get("by_source") or {}).get(source_id) if isinstance(raw, dict) else None
        if not isinstance(sub_raw, dict):
            continue
        sub = _norm_bucket(raw)["by_source"].get(source_id) or {}
        total = sum(int(v or 0) for v in (sub.get("ingested") or {}).values())
        if hour >= end_hour - 8 * 24 and total:
            days_with_data.add(hour // 24)
        if start_hour <= hour <= end_hour:
            pos = hour - start_hour
            counts[pos] += total
            # EVR (R-EVR-3): the per-source events share of the hour, when recorded.
            ev = sub_raw.get("events_ingested_total")
            if isinstance(ev, (int, float)) and not isinstance(ev, bool):
                events[pos] = int(ev)
    return counts, events, len(days_with_data)


async def events_24h_for(state: Any, source_id: str) -> int:
    doc = await noise_doc(state)
    counts, _events, _days = hourly_series(doc, source_id, to_millis(now_utc()), hours=24)
    return sum(counts)


# --------------------------------------------------------------------------- #
# Health rows
# --------------------------------------------------------------------------- #
def secret_lost(state: Any, src: Any) -> list[str]:
    held = state.secrets.source_secrets(src.id) if hasattr(state.secrets, "source_secrets") else {}
    return [n for n in (getattr(src, "configured_secrets", None) or []) if n not in held]


def source_config_hash(src: Any, secret_keys: tuple[str, ...] = ()) -> str:
    st = src.source_type.value if hasattr(src.source_type, "value") else str(src.source_type)
    return config_hash({**dict(src.config or {}), "source_type": st}, secret_keys)


async def enrich_health_rows(state: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The SPEC 4.8 additive health fields on the real sources' rows (no secret)."""
    from ..api.routes_source_test import manifest_labels
    from ..stores.source_tests import source_test_store_for
    from .receiver_test import receiver_status_model

    now_ms = to_millis(now_utc())
    doc = await noise_doc(state)
    await source_posture.seed(state)
    store = source_test_store_for(state.kv)
    by_id = {s.id: s for s in getattr(state.prefs, "sources", []) or []}
    snaps: dict[str, Any] = {}
    try:
        snaps = state.poller.last_tick_by_source() or {}
    except Exception:  # noqa: BLE001
        snaps = {}
    for row in rows:
        src = by_id.get(row.get("source_id"))
        if src is None:
            continue
        st = src.source_type.value
        _labels, secret_keys = manifest_labels(st)
        lost = secret_lost(state, src)
        counts, _events, _days = hourly_series(doc, src.id, now_ms, hours=24)
        row["events_24h"] = sum(counts)
        row["volume_24h"] = counts
        row["secret_lost"] = lost
        row["config_hash"] = source_config_hash(src, secret_keys)
        posture = source_posture.cached(state, src.id)
        row["key_posture"] = posture.model_dump(mode="json") if posture is not None else None
        report = None
        try:
            report = await store.report(src.id)
        except Exception:  # noqa: BLE001
            report = None
        row["last_test"] = _last_test(report, row["config_hash"]) if report is not None else None
        receiver = None
        if row.get("kind") == "push":
            model = receiver_status_model(state, src.id, st)
            receiver = model.model_dump(mode="json") if model is not None else None
        row["receiver"] = receiver
        findings: list[SourceFinding] = []
        if posture is not None and posture.status == "too_powerful":
            findings.append(SourceFinding(level="error", code="key_too_powerful", sentence=KEY_TOO_POWERFUL_SENTENCE))
        kind = row.get("poll_error_kind")
        if lost or kind == "credential_lost":
            findings.append(SourceFinding(level="error", code="credential_lost", sentence=CREDENTIAL_LOST_SENTENCE))
        if kind == "not_elasticsearch":
            findings.append(SourceFinding(level="error", code="not_elasticsearch",
                                          sentence=row.get("status_reason") or ""))
        elif row.get("last_poll_ok") is False and kind != "credential_lost":
            findings.append(SourceFinding(level="error", code="poll_failed",
                                          sentence=row.get("status_reason") or "The last poll failed."))
        if receiver and receiver.get("state") == "retrying":
            sentence = ("The listener could not start." if st == "syslog"
                        else "The consumer keeps failing and retrying.")
            findings.append(SourceFinding(level="error", code="receiver_retrying", sentence=sentence))
        snap = snaps.get(src.id) if isinstance(snaps, dict) else None
        stats = (snap or {}).get("stats") if isinstance(snap, dict) else None
        if isinstance(stats, dict) and stats.get("window_truncated"):
            findings.append(SourceFinding(level="warning", code="window_truncated", sentence=WINDOW_TRUNCATED_SENTENCE))
        if report is not None:
            c14 = next((c for c in report.checks if c.id == "C14"), None)
            if c14 is not None and c14.status == "warn" and c14.summary.startswith("This feed's role is Events"):
                # D40 (EVR SPEC section 11): an Events feed that mostly holds alerts.
                findings.append(SourceFinding(level="warning", code="events_role_alerts", sentence=c14.summary))
        row["findings"] = [f.model_dump(mode="json") for f in findings]
        if findings and findings[0].level == "error" and not row.get("status_reason"):
            row["status_reason"] = findings[0].sentence
    return rows


def _last_test(report: Any, current_hash: str) -> dict[str, Any]:
    c22 = next((c for c in report.checks if c.id == "C22"), None)
    metrics = (c22.metrics if c22 is not None else {}) or {}
    return {
        "finished_at": report.finished_at, "overall": report.overall, "counts": report.counts,
        "config_hash": report.config_hash, "stale": report.config_hash != current_hash,
        "hosts_24h": metrics.get("hosts_24h"), "hosts_quiet": metrics.get("quiet_count"),
        "actor": report.actor, "complete": report.complete,
    }


async def demo_held_hourly(state: Any) -> list[int]:
    """The Demo Elasticsearch source's held events per hour over 168 hours (cached 30 s)."""
    demo = getattr(state, "_demo", None)
    elastic = getattr(demo, "elastic", None) if demo is not None else None
    if elastic is None:
        return [0] * 168
    stack = id(demo)
    hit = _DEMO_HELD_CACHE.get(stack)
    if hit is not None and time.monotonic() - hit[0] < INSIGHTS_CACHE_S:
        return hit[1]
    now = to_millis(now_utc())
    body = {"size": 0, "track_total_hits": False,
            "query": {"range": {"@timestamp": {"gte": now - 7 * DAY_MS, "lte": now, "format": "epoch_millis"}}},
            "aggs": {"h": {"date_histogram": {"field": "@timestamp", "fixed_interval": "1h", "min_doc_count": 0}}}}
    try:
        pattern = str((elastic.connector.config or {}).get("data_view_pattern") or "logs-demo-ecs-*")
        resp = await elastic.client.search_logs(pattern, body)
        from .source_test import _hourly

        series = _hourly(((resp.get("aggregations") or {}).get("h") or {}).get("buckets"), now)
    except Exception:  # noqa: BLE001
        series = [0] * 168
    _DEMO_HELD_CACHE[stack] = (time.monotonic(), series)
    return series


def _demo_push_stamps(state: Any, source_id: str) -> list[int] | None:
    """A Demo push source's held events' event times (its simulator ring and the seeded
    cases' rows, as its Events tab and Logs read them), each event once; ``None`` when
    the id is not a Demo push source."""
    try:
        conn = state.demo_source_connector(source_id)
    except Exception:  # noqa: BLE001
        conn = None
    if conn is None or not hasattr(conn, "activity_snapshot"):
        return None
    stamps: list[int] = []
    seen: set[str] = set()
    # The simulator's own bounded rings (Demo only; nothing here is a tenant source).
    for event in [*list(getattr(conn, "_history", []) or []), *list(getattr(conn, "_recent", []) or [])]:
        key = str(getattr(event, "id", "") or id(event))
        if key in seen:
            continue
        seen.add(key)
        stamps.append(int(getattr(event, "timestamp_millis", 0) or 0))
    return stamps


def demo_push_hourly(state: Any, source_id: str, now_ms: int, hours: int = 168) -> list[int] | None:
    """A Demo push source's held events per hour by event time, oldest first; ``None``
    when the id is not a Demo push source (SPEC 4.11, SRC-X6)."""
    stamps = _demo_push_stamps(state, source_id)
    if stamps is None:
        return None
    end_hour = now_ms // HOUR_MS
    start_hour = end_hour - hours + 1
    counts = [0] * hours
    for ts in stamps:
        hour = ts // HOUR_MS
        if start_hour <= hour <= end_hour:
            counts[hour - start_hour] += 1
    return counts


async def demo_held_24h(state: Any, source_id: str, now_ms: int) -> int | None:
    """A Demo source's held events with an event time in the rolling last 24 hours, the
    window Logs' Last 24 hours reads (review DEMO-14: the last 24 hourly buckets start at
    the top of an hour, so they hold less than 24 hours). A Demo push source counts the
    events its simulator holds, the rows Logs reads, even once the Demo stack's counters
    hold the source too. ``None`` when the id is not a Demo source."""
    elastic = getattr(getattr(state, "_demo", None), "elastic", None)
    if elastic is not None and source_id == elastic.source_id:
        try:
            return max(0, int(elastic.count_since(now_ms - DAY_MS)) - int(elastic.count_since(now_ms + 1)))
        except Exception:  # noqa: BLE001
            return None
    stamps = _demo_push_stamps(state, source_id)
    if stamps is None:
        return None
    return sum(1 for ts in stamps if now_ms - DAY_MS <= ts <= now_ms)


async def demo_push_series(state: Any, source_id: str, now_ms: int) -> list[int] | None:
    """A Demo push source's hourly bars: the events its simulator holds, by event time, the
    one series its 24-hour total (:func:`demo_held_24h`) also counts, so the sparkline and
    chart never contradict the figure beside them (Round 19 leftover L8), even when the Demo
    stack's counters hold the source too. ``None`` when the id is not a Demo push source."""
    return demo_push_hourly(state, source_id, now_ms)


async def enrich_demo_health_rows(state: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Demo: the Demo Elasticsearch row's held volume; the push rows' receiver state."""
    elastic = getattr(getattr(state, "_demo", None), "elastic", None)
    now_ms = to_millis(now_utc())
    for row in rows:
        row.setdefault("findings", [])
        row.setdefault("secret_lost", [])
        row.setdefault("key_posture", None)
        row.setdefault("receiver", None)
        row.setdefault("config_hash", None)
        sid = str(row.get("source_id"))
        if elastic is not None and row.get("source_id") == elastic.source_id:
            series = await demo_held_hourly(state)
            rolling = await demo_held_24h(state, sid, now_ms)
            row["volume_24h"] = series[-24:]
            row["events_24h"] = rolling if rolling is not None else sum(series[-24:])
            row["volume_unit"] = "held"
        else:
            # SRC-X6: a Demo push source's figures from its simulator, as its test reads.
            pushed = await demo_push_series(state, sid, now_ms)
            if pushed is not None:
                rolling = await demo_held_24h(state, sid, now_ms)
                row["volume_24h"] = pushed[-24:]
                row["events_24h"] = rolling if rolling is not None else sum(pushed[-24:])
                row["volume_unit"] = "held"
            else:
                row.setdefault("events_24h", None)
                row.setdefault("volume_24h", None)
        try:
            from ..stores.source_tests import source_test_store_for

            report = await source_test_store_for(state._demo.kv).report(str(row.get("source_id")))
        except Exception:  # noqa: BLE001
            report = None
        row["last_test"] = _last_test(report, report.config_hash) if report is not None else None
    return rows


# --------------------------------------------------------------------------- #
# GET /api/sources/{id}/insights
# --------------------------------------------------------------------------- #
def _usual_band(counts: list[int], pos: int) -> tuple[int, int, int] | None:
    """p25, median, p75 of the same hour on the previous 7 days with data."""
    same = [counts[pos - 24 * k] for k in range(1, 8) if pos - 24 * k >= 0 and counts[pos - 24 * k] > 0]
    if len(same) < USUAL_DAYS_NEEDED:
        return None
    return (int(_nearest_rank(same, 25)), int(_nearest_rank(same, 50)), int(_nearest_rank(same, 75)))


def _volume_part(counts: list[int], events: list[int | None], days: int, now_ms: int, unit: str) -> dict[str, Any]:
    end = (now_ms // HOUR_MS) * HOUR_MS
    start = end - 167 * HOUR_MS
    split_hours = [i for i, e in enumerate(events) if e is not None]
    buckets: list[dict[str, Any]] = []
    for i, count in enumerate(counts):
        bucket = SourceVolumeBucket(start=_iso(start + i * HOUR_MS) or "", count=int(count))
        if i >= 144:
            band = _usual_band(counts, i)
            if band is not None:
                bucket.usual_low, bucket.usual_mid, bucket.usual_high = band
        if events[i] is not None:
            bucket.events = int(events[i] or 0)
            bucket.alerts = max(0, int(count) - int(events[i] or 0))
        buckets.append(bucket.model_dump(mode="json"))
    return {"available": True, "reason": None, "unit": unit, "buckets": buckets,
            "total_24h": sum(counts[-24:]), "total_7d": sum(counts), "history_days": days,
            "role_split": {"available": bool(split_hours),
                           "complete": bool(split_hours) and len([e for e in events[-24:] if e is not None]) == 24}}


async def _polls_part(state: Any, source_id: str) -> dict[str, Any]:
    from datetime import timedelta

    since = (now_utc() - timedelta(hours=24)).isoformat()
    rows = await state.control_audit.records(action_type="poll", source_id=source_id, ts_from=since,
                                             limit=POLL_ROWS_MAX)
    now_ms = to_millis(now_utc())
    end = (now_ms // HOUR_MS) * HOUR_MS
    hourly = [{"success": 0, "partial": 0, "failure": 0} for _ in range(24)]
    totals = {"success": 0, "partial": 0, "failure": 0}
    last_failure_at = None
    last_failure = None
    for row in rows:
        outcome = str(row.get("outcome") or "success")
        outcome = outcome if outcome in totals else "success"
        totals[outcome] += 1
        try:
            from datetime import datetime

            ts = to_millis(datetime.fromisoformat(str(row.get("ts")).replace("Z", "+00:00")))
        except Exception:  # noqa: BLE001
            ts = None
        if ts is not None:
            pos = 23 - int((end - (ts // HOUR_MS) * HOUR_MS) // HOUR_MS)
            if 0 <= pos < 24:
                hourly[pos][outcome] += 1
        if outcome == "failure" and last_failure_at is None:
            from ..audit.changes import redact_text

            last_failure_at = row.get("ts")
            last_failure = redact_text(str(row.get("result_summary") or ""))[0][:300]
    return {"available": True, "reason": None, "ticks": len(rows), **totals,
            "at_least": len(rows) >= POLL_ROWS_MAX, "last_failure_at": last_failure_at,
            "last_failure": last_failure, "hourly": hourly}


async def _cases_part(state: Any, source_id: str) -> dict[str, Any]:
    from .case_aggregate import CaseAggregateSpec, aggregate_cases
    from .time_windows import align_whole_periods, resolve_window

    zone = str(getattr(getattr(state.prefs, "sla", None), "timezone", "UTC") or "UTC")
    # SRC-X11: one window for every figure, seven whole days in the zone (today in
    # progress), so the per-day bars, the totals and the verdicts count the same cases.
    window = align_whole_periods(resolve_window("now-7d", tz=zone))
    per_day = await aggregate_cases(state.cases, CaseAggregateSpec(
        window=window, filters={"source": [source_id]}, bucket="day",
        metrics=("count", "auto_closed", "open_now"), prefs=state.prefs))
    by_verdict = await aggregate_cases(state.cases, CaseAggregateSpec(
        window=window, filters={"source": [source_id]}, group_by=("verdict",), metrics=("count",),
        prefs=state.prefs))
    days = []
    for label, _in_progress in per_day.buckets:
        group = next((g for g in per_day.groups if g.get("bucket") == label), None)
        metrics = (group or {}).get("metrics") or {}
        days.append({"day": label, "count": int(metrics.get("count") or 0),
                     "auto_closed": int(metrics.get("auto_closed") or 0),
                     "open_now": int(metrics.get("open_now") or 0)})
    verdicts = {str((g.get("key") or {}).get("verdict")): int((g.get("metrics") or {}).get("count") or 0)
                for g in by_verdict.groups}
    totals = per_day.totals or {}
    by_origin = None
    event_activity_open = None
    try:
        # R-EVR-2: EVR's aggregate splits the origin role out over the seven days.
        origin = await aggregate_cases(state.cases, CaseAggregateSpec(
            window=window, filters={"source": [source_id]}, group_by=("origin_role",),
            metrics=("count",), prefs=state.prefs))
        by_origin = {str((g.get("key") or {}).get("origin_role")): int((g.get("metrics") or {}).get("count") or 0)
                     for g in origin.groups}
        # Open cases reads ``open_now`` less the open Event activity. Both are the stock now,
        # whenever the case was opened (review DEMO-10), so the event activity waiting is
        # read over every open case of the source, not the seven days.
        waiting = await aggregate_cases(state.cases, CaseAggregateSpec(
            window=resolve_window("all", tz=zone, now=window.now),
            filters={"source": [source_id], "status_group": ["active"]},
            metrics=("event_activity_open",), prefs=state.prefs))
        event_activity_open = int((waiting.totals or {}).get("event_activity_open") or 0)
    except Exception:  # noqa: BLE001
        by_origin = None
        event_activity_open = None
    # Open cases is the window-exempt stock (every case from this source open now, whenever
    # it was opened; review DEMO-10). The per-day ``open_now`` counts only that day's cohort
    # and stays for the bars.
    return {"available": True, "reason": None, "zone": zone, "opened_7d": int(per_day.total),
            "open_now": int(totals.get("open_now") or 0),
            "event_activity_open": event_activity_open, "auto_closed_7d": int(totals.get("auto_closed") or 0),
            "by_verdict": verdicts, "per_day": days, "by_origin": by_origin, "exact": bool(per_day.exact)}


async def _feeds_part(state: Any, src: Any) -> list[dict[str, Any]]:
    from ..config import IndexRole

    feeds = [f for f in src.index_patterns() if (src.config or {}).get("index_patterns")]
    now_ms = to_millis(now_utc())
    out: list[dict[str, Any]] = []
    rows: list[tuple[str, str, str, str, bool, bool, int]] = []
    if feeds:
        for f in feeds:
            rows.append((f.id, f.pattern, f.label or f.pattern, f.role.value, f.enabled,
                         f.effective_auto_investigate(),
                         int(f.poll_interval_seconds or state.prefs.poll_interval_seconds or 30)))
    else:
        pattern = str((src.config or {}).get("data_view_pattern") or "")
        rows.append(("", pattern, "All data", "legacy", True, src.auto_correlate(),
                     int(state.prefs.poll_interval_seconds or 30)))
    for fid, pattern, label, role, enabled, auto, interval in rows:
        key = poll_cursor_key(src.id, fid, is_primary=bool(src.is_primary)) if (role != IndexRole.IGNORE.value) else None
        cursor_ms = None
        try:
            store = getattr(state, "cursor_store", None)
            if key and store is not None:
                cur = await (store.load() if key == "primary" and hasattr(store, "load") else store.load_keyed(key))
                cursor_ms = int(getattr(cur, "timestamp_millis", 0) or 0) or None
        except Exception:  # noqa: BLE001
            cursor_ms = None
        out.append({"feed_id": fid, "pattern": pattern, "label": label, "role": role, "enabled": enabled,
                    "auto_investigate": auto, "interval_s": interval, "cursor_key": key,
                    "cursor_millis": cursor_ms,
                    "lag_seconds": int((now_ms - cursor_ms) / 1000) if cursor_ms else None,
                    "held_back": _held_back(src.id, fid) if key else None,
                    "cursor_ahead_seconds": _cursor_ahead_seconds(cursor_ms, now_ms)})
    return out


def _held_back(source_id: str, feed_id: str) -> dict[str, Any] | None:
    """Round 21 (FIX-D6, FIX-D7): the feed's last held-back count in this process (events dated
    more than a minute after a poll's bound, in the indices the feed owns), or ``None`` when it
    was not counted since the backend started."""
    from ..connectors import future_dated

    reading = future_dated.reading(source_id, feed_id)
    if reading is None:
        return None
    return {"count": int(reading.count), "at_least": bool(reading.at_least),
            "latest_at": _iso_ms(reading.latest_ms), "checked_at": _iso_ms(reading.checked_at_ms)}


def _cursor_ahead_seconds(cursor_ms: int | None, now_ms: int) -> int | None:
    """Round 21 (FIX-D5): how far a stored read position is ahead of this server's present,
    when it is more than a minute ahead; else ``None``."""
    from ..connectors.future_dated import FUTURE_SLACK_MS

    if not cursor_ms or cursor_ms - now_ms <= FUTURE_SLACK_MS:
        return None
    return int((cursor_ms - now_ms) // 1000)


def _iso_ms(ms: int | None) -> str | None:
    if ms is None:
        return None
    try:
        return datetime.fromtimestamp(int(ms) / 1000.0, tz=timezone.utc).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _demo_feeds(row: dict[str, Any], demo_auto: bool) -> list[dict[str, Any]]:
    """The Demo Elasticsearch source's feed rows, as :func:`_feeds_part` builds them from
    its declared ``index_patterns`` (review DEMO-4), with no cursor (Demo mode never polls
    the copy). The single "All data" row only when no feed is declared."""
    from ..config import IndexPattern

    config = row.get("config") or {}
    feeds: list[IndexPattern] = []
    for item in config.get("index_patterns") or []:
        if isinstance(item, dict) and item.get("pattern"):
            try:
                feeds.append(IndexPattern.model_validate(item))
            except Exception:  # noqa: BLE001 (a malformed entry is skipped, as the parser does)
                continue
    if not feeds:
        return [{"feed_id": "", "pattern": str(config.get("data_view_pattern") or ""), "label": "All data",
                 "role": "legacy", "enabled": True, "auto_investigate": demo_auto, "interval_s": None,
                 "cursor_key": None, "cursor_millis": None, "lag_seconds": None,
                 "held_back": None, "cursor_ahead_seconds": None}]
    # Round 21 (FIX-D6): the Demo connector never counts held-back events and never polls.
    return [{"feed_id": f.id, "pattern": f.pattern, "label": f.label or f.pattern, "role": f.role.value,
             "enabled": f.enabled, "auto_investigate": f.effective_auto_investigate(), "interval_s": None,
             "cursor_key": None, "cursor_millis": None, "lag_seconds": None,
             "held_back": None, "cursor_ahead_seconds": None} for f in feeds]


async def _bounded(coro: Any) -> Any:
    try:
        return await asyncio.wait_for(coro, PART_TIMEOUT_S)
    except asyncio.TimeoutError:
        return {"available": False, "reason": "timeout"}
    except Exception as exc:  # noqa: BLE001
        logger.info("insights part failed: %s", type(exc).__name__)
        return {"available": False, "reason": "error"}


async def build_insights(state: Any, source_id: str) -> dict[str, Any] | None:
    """The full insights answer (``None`` when the source does not exist), cached 30 s
    per stack and source. The caller removes ``cases`` for a viewer without
    ``cases:read``."""
    from ..api.routes_source_test import manifest_labels
    from ..stores.source_tests import source_test_store_for
    from .receiver_test import receiver_status_model

    key = (_stack(state), str(source_id))
    hit = _INSIGHTS_CACHE.get(key)
    if hit is not None and time.monotonic() - hit[0] < INSIGHTS_CACHE_S:
        return hit[1]
    now_ms = to_millis(now_utc())
    demo = bool(getattr(state, "demo_active", False))
    started = time.monotonic()
    if demo:
        overlay = {str(r.get("id")): r for r in state.demo_sources_overlay()}
        row = overlay.get(str(source_id))
        if row is None:
            return None
        elastic = getattr(state._demo, "elastic", None)
        is_elastic = elastic is not None and source_id == elastic.source_id
        if is_elastic:
            series = await demo_held_hourly(state)
            volume = _volume_part(series, [None] * 168, sum(1 for d in range(8) if any(series[-24 * (d + 1):-24 * d or None])),
                                  now_ms, "held")
        else:
            # SRC-X6: the simulator's held events by event time (SPEC 4.11), the one series the
            # bars and the 24-hour total share (Round 19 leftover L8); the counters only for a
            # Demo row that holds no simulator.
            held = demo_push_hourly(state, source_id, now_ms)
            if held is not None:
                counts, events = held, [None] * 168
                days = sum(1 for d in range(8) if any(held[max(0, 168 - 24 * (d + 1)):168 - 24 * d]))
            else:
                doc = await noise_doc(state)
                counts, events, days = hourly_series(doc, source_id, now_ms)
            volume = _volume_part(counts, events, days, now_ms, "held")
        # Review DEMO-14: the held 24-hour figure over the rolling window Logs reads.
        rolling = await demo_held_24h(state, source_id, now_ms)
        if rolling is not None:
            volume["total_24h"] = rolling
        polls = {"available": False, "reason": "demo_never_polled"}
        cases = await _bounded(_cases_part(state, source_id))
        # The configured value, as its Configuration shows it (SRC-X18): Demo mode never
        # polls the copy, which the page says beside the feed.
        auto_cfg = (row.get("config") or {}).get("auto_correlate")
        demo_auto = True if auto_cfg is None else str(auto_cfg).strip().lower() not in ("false", "0", "no", "off")
        feeds = _demo_feeds(row, demo_auto) if is_elastic else []
        report = await source_test_store_for(state._demo.kv).report(source_id)
        receiver = None if is_elastic else {"state": "route" if row.get("source_type") in ("webhook", "hec")
                                             else "running", "since": None, "error": None, "restarts": 0,
                                             "bound": None, "auth_failures": 0}
        result = SourceInsights(source_id=source_id, generated_at=now_utc().isoformat(), demo=True,
                                volume=volume, polls=polls, cases=cases, feeds=feeds,
                                last_test=_last_test(report, report.config_hash) if report is not None else None,
                                key_posture=None, receiver=receiver).model_dump(mode="json")
        _INSIGHTS_CACHE[key] = (time.monotonic(), result)
        return result
    src = state.prefs.source_by_id(source_id)
    if src is None:
        return None
    st = src.source_type.value
    _labels, secret_keys = manifest_labels(st)

    async def volume() -> dict[str, Any]:
        doc = await noise_doc(state)
        counts, events, days = hourly_series(doc, source_id, now_ms)
        return _volume_part(counts, events, days, now_ms, "ingested")

    parts = await asyncio.gather(
        _bounded(volume()), _bounded(_polls_part(state, source_id)), _bounded(_cases_part(state, source_id)),
        _bounded(_feeds_part(state, src)), return_exceptions=False)
    volume_part, polls_part, cases_part, feeds_part = parts
    if time.monotonic() - started > TOTAL_TIMEOUT_S:
        logger.info("insights for %s took longer than %ss", source_id, TOTAL_TIMEOUT_S)
    try:
        report = await source_test_store_for(state.kv).report(source_id)
    except Exception:  # noqa: BLE001
        report = None
    posture = source_posture.cached(state, source_id)
    from ..connectors.registry import get_registry

    receiver = receiver_status_model(state, source_id, st) if get_registry().is_receiver(src.source_type) else None
    result = SourceInsights(
        source_id=source_id, generated_at=now_utc().isoformat(), demo=False, volume=volume_part,
        polls=polls_part if isinstance(polls_part, dict) else {"available": False, "reason": "error"},
        cases=cases_part if isinstance(cases_part, dict) else {"available": False, "reason": "error"},
        feeds=feeds_part if isinstance(feeds_part, list) else [],
        last_test=_last_test(report, source_config_hash(src, secret_keys)) if report is not None else None,
        key_posture=posture, receiver=receiver).model_dump(mode="json")
    _INSIGHTS_CACHE[key] = (time.monotonic(), result)
    return result


def poll_error_fields(raw_error: Any, source_type: str) -> dict[str, Any]:
    """``last_poll_error`` redacted and cut to 500 (S18), with ``poll_error_kind`` and
    ``status_reason`` from the classifier on the raw text (server side only)."""
    if not raw_error:
        return {"last_poll_error": None, "poll_error_kind": None, "status_reason": None}
    from ..audit.changes import redact_text

    text = str(raw_error)
    kind, sentence = classify_error(text, source_type=source_type)
    redacted, _removed = redact_text(text)
    return {"last_poll_error": redacted[:500], "poll_error_kind": kind, "status_reason": sentence}


def reset_caches() -> None:
    """Tests only."""
    _NOISE_CACHE.clear()
    _INSIGHTS_CACHE.clear()
    _DEMO_HELD_CACHE.clear()
