"""Demo Mode Event activity (Round 19 EVR, SPEC section 6, C04, C38).

Three Event activity cases built directly from the Demo event corpus (never through the pipeline,
no model call, #6), deterministic from the corpus and ``now_millis``:

* a busy server: the ``srv-`` host with the most events in the 24 hours before ``now_millis`` (its
  newest 1,000 events kept, ``member_count`` all of them);
* a workstation: the ``ws-`` host with the most process-start events;
* a quiet host: the ``srv-`` host with the fewest events, at least 3 (never the busy server).

Only records from feeds DECLARED as Events count (``role_declared`` and not the alerts role): the
corpus says which records are event activity, the builder never decides it. Host names are corpus
data, never hard-coded here, and stay untrusted log values (#9).

Each case is open with no verdict, ``origin_role="event"``, ``awaiting_reason=NO_SIGNAL_REASON``,
the ``entered`` history mark, the trigger reason correlation records for the entity's events
(:func:`correlation.cluster_for_entity`) and the routing record :func:`route_decision` gives with
the Demo readings below. It is created at ``now_millis``, as the pipeline stamps a new case with
the instant it makes it, so it is numbered after the other seeded cases in creation order; its
first event's time is ``first_seen_millis``. An entity the route would send to an investigation (a signal fired) is not built:
a case that claims no signal must be one. Risk is ``compute_risk`` over the members with its
recorded inputs, as the pipeline records a candidate. ``decide()`` is never involved (#3).

:class:`DemoRoutingContext` gives the Demo pipeline deterministic readings at $0: the anomaly
baseline learning (120 of 504 observations), reputation read with nothing cached, no events share
(``applies=false``, reason ``off``) and no asset cooldown.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from ..config import Preferences
from ..constants import CaseStatus, EntityType, SourceSurface
from ..models import Case, RawEvent
from ..utils import dotted_get
from .case_members import merge_members, member_fields
from .events_routing import (
    NO_SIGNAL_REASON,
    AnomalyReading,
    EventRoutingContext,
    EventsShareState,
    ReputationReading,
    SignalReadings,
    _public_ip,
    candidate_summary,
    counterpart_addresses,
    event_activity_entry,
    events_share_state,
    route_decision,
    routing_record,
)

logger = logging.getLogger("tlsoc.engine.demo_event_activity")

#: The window the entities are chosen over.
DEMO_EVENT_WINDOW_MS = 24 * 3_600_000
#: The Demo anomaly baseline: still learning (C38).
DEMO_ANOMALY_OBSERVED = 120
DEMO_ANOMALY_TARGET = 504
#: The least events the quiet host has.
QUIET_HOST_MIN_EVENTS = 3

SERVER_PREFIX = "srv-"
WORKSTATION_PREFIX = "ws-"

ReadEvents = Callable[[int, int], Awaitable[list[RawEvent]]]


# --------------------------------------------------------------------------- #
# The Demo routing context
# --------------------------------------------------------------------------- #
class _DemoShare:
    """The Demo events share: read from the Demo settings with the Demo's spend, which is $0 (its model
    is a deterministic mock), so it says what the Budget card says (it applies, with room) and never
    writes an audit row."""

    def __init__(self, prefs: Preferences) -> None:
        self._state = events_share_state(budget=prefs.budget, day_spent=0.0, month_spent=0.0)

    def invalidate(self) -> None:
        return None

    async def state(self) -> EventsShareState:
        return self._state

    async def note_reached(self, _state: EventsShareState) -> None:
        return None


@dataclass
class DemoRoutingContext(EventRoutingContext):
    """Deterministic routing readings for the Demo pipeline (C38). Reads nothing, costs nothing."""

    async def readings(self, cluster: Any, prefs: Preferences) -> SignalReadings:
        threshold = float(getattr(prefs.baseline, "modified_z_threshold", 3.5))
        anomaly = AnomalyReading(warm=False, modified_z=0.0, median=0.0, threshold=threshold,
                                 n=DEMO_ANOMALY_OBSERVED, target=DEMO_ANOMALY_TARGET)
        ioc = float(getattr(prefs.threat_context, "ioc_malicious_threshold", 50))
        addresses = 0
        try:
            entity_ip = _public_ip(cluster.entity.value) if cluster.entity is not None else None
            addresses = (1 if entity_ip else 0) + len(counterpart_addresses(cluster))
        except Exception:  # noqa: BLE001 - a count never breaks routing
            addresses = 0
        reputation = ReputationReading("read", addresses, 0, 0, ioc, None)
        return SignalReadings(anomaly=anomaly, reputation=reputation)

    def share_tracker(self, prefs: Preferences) -> Any:  # type: ignore[override]
        return _DemoShare(prefs)

    def asset_cooldown(self, signature: str, *, hours: int = 24) -> bool:
        return False

    def note_asset_forward(self, signature: str) -> None:
        return None

    async def note_share_reached(self, state: EventsShareState) -> None:
        return None


# --------------------------------------------------------------------------- #
# The three cases
# --------------------------------------------------------------------------- #
def _host_of(ev: RawEvent) -> str:
    name = ev.host or dotted_get(ev.source or {}, "host.name")
    return str(name).strip() if isinstance(name, str) else ""


def _is_process_start(ev: RawEvent) -> bool:
    src = ev.source or {}
    category = dotted_get(src, "event.category")
    kind = dotted_get(src, "event.type")
    categories = category if isinstance(category, list) else [category]
    kinds = kind if isinstance(kind, list) else [kind]
    return "process" in categories and "start" in kinds


def _declared_event(ev: RawEvent) -> bool:
    return bool(getattr(ev, "role_declared", False)) and getattr(ev, "index_role", "events") != "alerts"


def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc).isoformat()


def _case_id(signature: str) -> str:
    """A Demo case id (the ``demo-`` prefix the Demo write guard requires), stable per signature."""
    return "demo-evt-" + hashlib.sha256(f"demo-event-activity|{signature}".encode()).hexdigest()[:20]


def connector_reader(connector: Any, prefs: Preferences) -> ReadEvents:
    """The ``read_events`` the Demo seeds with: the Demo Elasticsearch connector's own poll read
    from ``start_ms`` (every feed, or the source's union scan without feeds), read only."""
    from ..models import Cursor

    async def _read(start_ms: int, _end_ms: int) -> list[RawEvent]:
        cursor = Cursor(timestamp_millis=int(start_ms))
        feeds = connector.feeds()
        if not feeds:
            return list((await connector.poll_scan(prefs, cursor, int(start_ms))).events)
        out: list[RawEvent] = []
        for feed in feeds:
            out.extend((await connector.poll_feed_scan(prefs, feed, cursor, int(start_ms))).events)
        return out

    return _read


def choose_hosts(events: list[RawEvent]) -> list[tuple[str, str]]:
    """``[(label, host)]`` for the busy server, the workstation and the quiet host (pure). A role with no
    qualifying host is left out. Ties break on the host name."""
    by_host: dict[str, list[RawEvent]] = {}
    for ev in events:
        host = _host_of(ev)
        if host:
            by_host.setdefault(host, []).append(ev)
    servers = {h: v for h, v in by_host.items() if h.casefold().startswith(SERVER_PREFIX)}
    stations = {h: v for h, v in by_host.items() if h.casefold().startswith(WORKSTATION_PREFIX)}
    out: list[tuple[str, str]] = []
    busy = min(servers, key=lambda h: (-len(servers[h]), h)) if servers else None
    if busy:
        out.append(("busy_server", busy))
    starts = {h: sum(1 for ev in v if _is_process_start(ev)) for h, v in stations.items()}
    starts = {h: n for h, n in starts.items() if n > 0}
    if starts:
        out.append(("workstation", min(starts, key=lambda h: (-starts[h], h))))
    quiet_pool = {h: v for h, v in servers.items() if h != busy and len(v) >= QUIET_HOST_MIN_EVENTS}
    if quiet_pool:
        out.append(("quiet_host", min(quiet_pool, key=lambda h: (len(quiet_pool[h]), h))))
    return out


async def build_demo_event_activity(
    read_events: ReadEvents, now_millis: int, prefs: Preferences, *,
    context: EventRoutingContext | None = None,
) -> list[Case]:
    """The three Demo Event activity cases (module doc). Never raises: a failed read gives []."""
    from ..agents.pipeline import machine_case_title
    from .risk import compute_risk, compute_routing_risk
    from .risk_explain import explain_risk

    start = int(now_millis) - DEMO_EVENT_WINDOW_MS
    try:
        read = await read_events(start, int(now_millis))
    except Exception as exc:  # noqa: BLE001 - the Demo seeds without these cases
        logger.warning("Demo event activity read failed: %s", exc)
        return []
    events = [ev for ev in read or [] if _declared_event(ev) and start <= int(ev.timestamp_millis or 0) <= now_millis]
    ctx = context or DemoRoutingContext()
    from .correlation import cluster_for_entity

    out: list[Case] = []
    for label, host in choose_hosts(events):
        members = sorted((ev for ev in events if _host_of(ev) == host),
                         key=lambda ev: (int(ev.timestamp_millis or 0), ev.index, ev.id))
        # The trigger reason correlation records for this entity's events (the primary rule's count,
        # window and severity range), as on a case the pipeline correlated.
        cluster = cluster_for_entity(EntityType.HOST, host, members, prefs)
        try:
            readings = await ctx.readings(cluster, prefs)
            score = compute_routing_risk(cluster, prefs, reputation=None).total
            decision = route_decision(cluster, prefs, routing_score=score, readings=readings,
                                      asset_cooldown=None)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Demo event activity routing failed for %s: %s", label, exc)
            continue
        if decision.forward or decision.gate != "no_signal":
            # A signal (or the volume gate) would send this entity to an investigation: not Event activity.
            logger.info("Demo event activity: the %s entity routes to %s; not seeded", label, decision.gate)
            continue
        breakdown = compute_risk(cluster, prefs, 0.0)
        # Created when the Demo builds it (the pipeline stamps a new case with the instant it creates
        # it, never its first event's time): after every other seeded case, so the case numbers the
        # second ``number_seeded_cases`` call gives still read in creation order. The first event's
        # time stays ``first_seen_millis``.
        created_ms = int(now_millis)
        first_ms = int(cluster.first_seen_millis or members[0].timestamp_millis or created_ms)
        breakdown.inputs = explain_risk(cluster, prefs, 0.0, reputation_source="not_looked_up",
                                        scored_at=_iso(created_ms))
        merge = merge_members(None, cluster)
        created = _iso(created_ms)
        case = Case(
            case_id=_case_id(cluster.signature),
            cluster_signature=cluster.signature,
            created_at=created,
            updated_at=created,
            source_surface=SourceSurface.AUTOMATED_SCAN,
            origin_surface=SourceSurface.AUTOMATED_SCAN,
            rule_ids=sorted(set(cluster.rule_values)),
            entity=cluster.entity,
            source_id=cluster.source_id,
            source_name=cluster.source_name,
            **member_fields(merge),
            origin_role="event",
            routing=routing_record(decision, now_ms=int(now_millis)),
            first_seen_millis=first_ms,
            risk_score=breakdown.total,
            risk_breakdown=breakdown,
            verdict=None,
            status=CaseStatus.OPEN,
            title=machine_case_title(cluster)[:200],
            summary=candidate_summary(NO_SIGNAL_REASON),
            awaiting_reason=NO_SIGNAL_REASON,
            history=[event_activity_entry(created, "entered")],
            trigger_reason=cluster.trigger_reason,
            retrieval_history_status="available",
            retrieval_observation_status="not_measured",
            tags=["demo"],
            # Round 21 (R21-RBS, RBS-D6): the selection facts of its member events, as the
            # pipeline records them on an Event activity case it registers.
            selection_facts=_selection_facts(cluster, members, created),
        )
        out.append(case)
    return out


def _selection_facts(cluster: Any, members: list[Any], recorded_at: str) -> Any:
    """The selection facts of an Event activity case's member events (Round 21, R21-RBS), or an
    empty recorded object when they cannot be read, never ``None``."""
    from ..models import CaseSelectionFacts
    from .runbook_select import extract_selection_facts

    try:
        try:
            primary = cluster.primary_rule()
        except Exception:  # noqa: BLE001 - a malformed cluster has no primary rule
            primary = None
        values = [*(cluster.rule_values or []), *([primary] if primary else [])]
        return extract_selection_facts(members, rule_values=values, recorded_at=recorded_at)
    except Exception as exc:  # noqa: BLE001 - facts never block the Demo seed
        logger.warning("Demo event activity selection facts not extracted: %s", exc)
        return CaseSelectionFacts(recorded_at=recorded_at)
