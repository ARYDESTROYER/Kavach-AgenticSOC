"""Shared builders for the Round 19 EVR (events routing) tests. Offline: no network, no model."""

from __future__ import annotations

from typing import Any

from app.config import CorrelationRule, Preferences, SourceInstance
from app.constants import CorrelationMode, EntityType, IngestMode, SourceType
from app.engine.correlation import cluster_from_events
from app.models import Cluster, RawEvent
from app.utils import now_utc, to_millis

SOURCE_ID = "s1"
FEED_ID = "evt"


def declared_source(*, role: str = "events", explicit: bool = True) -> SourceInstance:
    """One pull source with a single feed; ``explicit`` stores the role in the feed entry."""
    entry: dict[str, Any] = {"pattern": "logs-*", "id": FEED_ID}
    if explicit:
        entry["role"] = role
    return SourceInstance(
        id=SOURCE_ID, source_type=SourceType.ELASTICSEARCH, display_name="Primary SIEM",
        ingest_mode=IngestMode.PULL, config={"index_patterns": [entry]},
    )


def routing_prefs(*, declared: bool = True, mode: str = "signal", enrichment: bool = False,
                  base: Preferences | None = None) -> Preferences:
    """Preferences with one source (declared Events feed by default), threshold correlation n=3 in an
    hour by IP, enrichment off unless asked."""
    prefs = (base or Preferences()).model_copy(deep=True)
    prefs.sources = [declared_source(explicit=declared)]
    prefs.default_correlation = CorrelationRule(
        mode=CorrelationMode.THRESHOLD, n=3, window_seconds=3600, group_by=EntityType.IP,
    )
    prefs.enrichment.enabled = enrichment
    prefs.events_routing.mode = mode  # type: ignore[assignment]
    prefs.background_scan_enabled = True
    return prefs


def events(ip: str, n: int, *, span_s: float = 119.0, rules: tuple[str, ...] = ("r",),
           sev: float = 5.0, declared: bool = True, role: str = "events",
           start_ms: int | None = None, source: dict[str, Any] | None = None,
           id_prefix: str | None = None, index: str = "logs-a") -> list[RawEvent]:
    """``n`` events for ``ip`` spread over ``span_s`` seconds (the measured spec entities use 119 s)."""
    start = start_ms if start_ms is not None else to_millis(now_utc()) - int(span_s * 1000) - 1000
    step = (span_s * 1000.0 / max(1, n - 1)) if n > 1 else 0.0
    prefix = id_prefix or f"{ip}"
    out: list[RawEvent] = []
    for i in range(n):
        rule = rules[i % len(rules)]
        out.append(RawEvent(
            id=f"{prefix}-{i}", index=index, source=dict(source or {}),
            timestamp_millis=int(start + i * step), ip=ip, user="u", host="h",
            rule=rule, rule_name=rule, severity=sev, index_role=role,
            role_declared=declared, source_id=SOURCE_ID, source_name="Primary SIEM",
            feed_id=FEED_ID if declared else "",
        ))
    return out


def cluster(ip: str, n: int, **kw: Any) -> Cluster:
    """One cluster over ``events(ip, n, **kw)`` (entity IP)."""
    return cluster_from_events(EntityType.IP, ip, events(ip, n, **kw))


def measured_entities(**kw: Any) -> list[Cluster]:
    """The three measured entities of the SPEC (default Preferences, 119 s): 300 events with one rule
    (routing score 80), 40 events with two rules (82.69) and 6 events (35.7)."""
    return [
        cluster("198.51.100.10", 300, rules=("r1",), **kw),
        cluster("198.51.100.20", 40, rules=("r1", "r2"), **kw),
        cluster("198.51.100.30", 6, rules=("r1",), **kw),
    ]
