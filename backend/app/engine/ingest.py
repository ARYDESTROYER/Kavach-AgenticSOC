"""Shared ingest path — correlate normalised events into cases.

Both the poller (PULL) and the push receivers (webhook/syslog/queues/…) produce
batches of normalised :class:`RawEvent`. From there the handling is IDENTICAL:
correlate into clusters, drop suppressed clusters, then for each cluster either
attach to an open case (idempotent), auto-investigate (if its rule is on the
allowlist), or register a candidate. Centralising it here guarantees push and
pull ingestion behave the same and never drop an event.
"""

from __future__ import annotations

import asyncio
import collections
import logging
from typing import TYPE_CHECKING, Any, Callable

from ..audit.changes import redact_text
from ..config import Preferences
from ..constants import OPEN_CASE_STATUSES, ActionType, DecisionBy, IndexRole, SourceSurface
from ..engine.cost_gate import passes_suppression
from ..engine.signatures import find_open_case_for_cluster
from ..models import Cluster, RawEvent
from ..ocsf import source_scoped_event_uid
from ..utils import iso_now, now_utc, to_millis

if TYPE_CHECKING:  # avoid import cycles (these import connectors/agents)
    from ..audit.audit_log import AuditLogger
    from ..agents.pipeline import InvestigationPipeline
    from ..connectors.base import PullConnector
    from ..stores.cases import CaseStore

logger = logging.getLogger("tlsoc.engine.ingest")


class IngestBatchError(RuntimeError):
    """Retryable failure raised when a pushed batch was not safely processed.

    Receiver transports use this exception boundary to withhold their external
    acknowledgement/checkpoint.  That gives webhook senders and durable brokers an
    honest at-least-once contract: a failed case/candidate persistence operation is
    retried instead of being reported as accepted.  A durable local receipt/outbox is
    still required before the service can acknowledge independently of downstream
    processing; until then, callers must retry the complete batch.
    """


class InvestigationBudget:
    """One concurrency-safe automated-investigation allowance for a manager tick.

    A multi-source poll fans out concurrently, so a plain per-child integer cap lets N
    sources each spend the full allowance. This small in-process coordinator makes the
    configured ceiling global to the whole fan-out tick. It is routing-only and never
    changes risk scoring or deterministic case decisions.
    """

    def __init__(self, limit: int) -> None:
        self.limit = max(0, int(limit))
        self._claimed = 0
        self._lock = asyncio.Lock()

    @property
    def claimed(self) -> int:
        return self._claimed

    @property
    def remaining(self) -> int:
        return max(0, self.limit - self._claimed)

    async def try_claim(self) -> bool:
        async with self._lock:
            if self._claimed >= self.limit:
                return False
            self._claimed += 1
            return True


def _push_source_role(src) -> str:
    """The role a PUSH source declares for its events ("alerts"/"events"/"ignore").

    A push source has no per-document index, so it is declared wholesale: either
    ``config["role"] = "alerts"|"ignore"`` or an ``index_patterns`` list whose entries
    are ALL one role. Anything else (incl. no source) is treated as ``events`` — full
    back-compat with today's correlate→allowlist behaviour. ``ignore`` mutes the source
    entirely (its events are dropped at ingest)."""
    if src is None:
        return "events"
    cfg = getattr(src, "config", None) or {}
    declared = str(cfg.get("role") or "").lower()
    if declared in ("alerts", "ignore"):
        return declared
    try:
        feeds = src.feeds()
    except Exception:  # noqa: BLE001
        feeds = []
    if feeds and all(f.role.value == "ignore" for f in feeds):
        return "ignore"
    if feeds and all(f.role.value == "alerts" for f in feeds):
        return "alerts"
    return "events"


def dedup_by_id(events: list[RawEvent]) -> list[RawEvent]:
    """De-dupe events by source-index-qualified identity. First wins."""
    seen: dict[str, RawEvent] = {}
    for ev in events:
        key = ev.event_key()
        if key not in seen:
            seen[key] = ev
    return list(seen.values())


def ensure_push_event_ids(
    events: list[RawEvent], source_id: str | None = None
) -> list[RawEvent]:
    """Enforce stable, source-scoped ids before push-batch de-duplication.

    Receivers already emit ids in this form.  The ingest boundary repeats the
    invariant for custom/third-party receivers and direct API integrations.  The
    helper is idempotent for an id already scoped to the same source.
    """
    for ordinal, event in enumerate(events):
        scope = event.source_id or source_id
        if scope:
            event.id = source_scoped_event_uid(
                scope,
                native_uid=event.id or None,
                record=event.source,
                ordinal=ordinal,
            )
        elif not event.id:
            # Back-compatible unconfigured receiver fallback: never collapse all
            # empty ids, while keeping retry identity deterministic for the same
            # batch order.
            event.id = source_scoped_event_uid(
                event.index or "unscoped-push",
                record=event.source,
                ordinal=ordinal,
            )
    return events


def _auto_correlate_allowed(cluster: Cluster, prefs: Preferences) -> bool:
    """The per-source + per-FEED "Auto-Correlate" gate (Wave 5 / F6 + Wave 6).

    A cluster may auto-forward to investigation ONLY when BOTH its SOURCE and EVERY
    matched FEED allow it. All toggles default TRUE so, out of the box, this returns
    True for every cluster and the auto-forward decision is byte-identical to before.

    Resolution:
      * Source level — ``SourceInstance.auto_correlate()`` (config["auto_correlate"]).
      * Feed level — for each configured feed an in-scope member event belongs to, the
        feed's ``effective_auto_investigate()`` must be True. That derives from the
        feed's role + ``correlate`` + the explicit ``auto_investigate`` override
        (None → ``role=='alerts' or legacy auto_correlate``), so a legacy
        ``{pattern, role, auto_correlate}`` config yields the SAME decision and a feed
        with ``auto_investigate=False`` is routed to a candidate (manual triage).
        Matched by ``feed_id`` (the connector tags it) with a fallback to a
        longest-pattern ``_index`` match for un-tagged events.

    When the source declares no feeds (legacy / push sources without patterns) the
    feed check is a no-op (True). A cluster with no resolvable source (the legacy
    implicit single source) always returns True — nothing changes by default."""
    source_id = cluster.source_id
    if not source_id:
        return True
    src = next((s for s in prefs.sources if s.id == source_id), None)
    if src is None:
        return True
    if not src.auto_correlate():
        return False
    feeds = src.feeds()
    if not feeds:
        return True
    import fnmatch

    by_id = {f.id: f for f in feeds}
    for ev in cluster.member_events:
        feed = by_id.get(ev.feed_id) if ev.feed_id else None
        if feed is None:
            # Un-tagged event (e.g. push/legacy): longest-pattern ``_index`` match.
            idx = ev.index or ""
            best = None
            best_len = -1
            for f in feeds:
                if f.pattern and idx and fnmatch.fnmatch(idx, f.pattern) and len(f.pattern) > best_len:
                    best, best_len = f, len(f.pattern)
            feed = best
        if feed is not None and not feed.effective_auto_investigate():
            return False
    return True


def _is_ignored_cluster(cluster: Cluster, prefs: Preferences) -> bool:
    """True when EVERY in-scope member event belongs to an IGNORE feed (Wave 6).

    An IGNORE feed is a per-feed MUTE: its events are dropped entirely at ingest (the
    PULL connector never reads them; this is the defence-in-depth drop for any event
    that still arrives — e.g. via a PUSH source declaring an ignore feed). It is the
    ONLY role that drops; a below-``severity_floor`` event on an events/alerts feed is
    NEVER dropped here (it registers a candidate + live-tail, #4). Returns False when
    the source has no IGNORE feed (the default) so behaviour is byte-identical."""
    source_id = cluster.source_id
    if not source_id:
        return False
    src = next((s for s in prefs.sources if s.id == source_id), None)
    if src is None:
        return False
    feeds = src.feeds()
    ignore_feeds = [f for f in feeds if f.role == IndexRole.IGNORE]
    if not ignore_feeds:
        return False
    import fnmatch

    by_id = {f.id: f for f in feeds}
    members = cluster.member_events or []
    if not members:
        return False
    for ev in members:
        feed = by_id.get(ev.feed_id) if ev.feed_id else None
        if feed is None:
            idx = ev.index or ""
            best = None
            best_len = -1
            for f in feeds:
                if f.pattern and idx and fnmatch.fnmatch(idx, f.pattern) and len(f.pattern) > best_len:
                    best, best_len = f, len(f.pattern)
            feed = best
        # Any non-ignore member means the cluster is NOT fully muted (never dropped).
        if feed is None or feed.role != IndexRole.IGNORE:
            return False
    return True


def is_attach_only(case) -> bool:
    """Whether new events for this open case are attached without a new run.

    A case that already has a verdict keeps it until a person asks again (P1 verdict
    stability), and a case a person moved (``decision_by == ANALYST``: acknowledged,
    escalated, put on hold, reopened) is theirs: the agent never rebuilds, re-runs or
    re-decides it on its own. A forced run (Investigate, Reinvestigate, the bulk
    reinvestigate job) still runs. The same rule the analyst-policy path uses
    (Round 16 SPEC WP15B, B04 and B05). Never reads or changes ``decide()`` (#3)."""
    return case.verdict is not None or case.decision_by == DecisionBy.ANALYST


async def attach_cluster(
    cases: "CaseStore", existing, cluster: Cluster, *, pipeline: Any = None,
    awaiting_reason: str | None = None,
    routing: dict[str, Any] | None = None,
    prefs: Preferences | None = None,
) -> bool:
    """Merge a cluster's new events into an open case. Idempotent; returns True iff
    something new was attached.

    ``awaiting_reason`` (optional) is the candidate's refreshed stage label, set with
    the attach and saved even when no event is new. ``routing`` (optional, Round 19 EVR)
    is a new routing record (``engine/events_routing.routing_record``) to store.

    With a ``pipeline`` that exposes ``case_lock`` (Round 16 SPEC §4.5 WP08), the case
    is re-read by id under that lock (inside the signature lock the caller holds) and
    the attach is applied to the fresh copy, so a person's close or comment saved since
    ``existing`` was read is never overwritten; ``existing`` is then updated to what was
    saved. Without one, today's behaviour.

    Round 19 (EVR, D16, C05, C16): members are bounded (``engine/case_members``), history
    keeps one attach entry per hour, and an event activity case whose reason band,
    routing record and origin did not change buffers its new members in the pipeline's
    ``event_attach_buffer`` until a save is due. Only a copy re-read under the case lock
    buffers: when the re-read finds no case (or there is no lock) the caller's copy may
    predate a saved event, which it would judge new, so that attach saves at once.

    A re-read that fails raises before anything is taken, buffered or saved (Round 19
    EVR): saving the caller's copy instead would erase what was saved since it was read
    (a timed flush's references and their ``member_count`` share, or a person's work).
    The error goes to the caller's retry boundary, as a failed ``find_open_by_signature``
    in the same critical section does: the poll tick is not committed (its cursor does
    not advance, so the cluster comes again on the next tick), a pushed batch is
    retried, and the deferred drain and event detection try again later (#4)."""
    case_lock = getattr(pipeline, "case_lock", None) if pipeline is not None else None
    buffer = getattr(pipeline, "event_attach_buffer", None) if pipeline is not None else None
    case_id = getattr(existing, "case_id", None)
    if not callable(case_lock) or not case_id:
        return await _attach_cluster_to(
            cases, existing, cluster, awaiting_reason=awaiting_reason, routing=routing,
            buffer=buffer, prefs=prefs,
        )
    async with case_lock(case_id):
        try:
            fresh = await cases.get(case_id)
        except Exception as exc:
            # Never save over the caller's copy here: it may be older than the stored case.
            logger.warning(
                "Re-reading case %s before an attach failed (%s); the attach is retried", case_id, exc,
            )
            raise
        if fresh is None or fresh is existing or type(fresh) is not type(existing):
            # The caller's copy stands in (the store's own object when ``fresh is existing``).
            return await _attach_cluster_to(
                cases, existing, cluster, awaiting_reason=awaiting_reason, routing=routing,
                buffer=buffer, prefs=prefs, current=fresh is existing,
            )
        # A case a person closed meanwhile keeps the events, not a candidate's label.
        still_open = str(getattr(fresh.status, "value", fresh.status)) in OPEN_CASE_STATUSES
        attached = await _attach_cluster_to(
            cases, fresh, cluster, awaiting_reason=awaiting_reason if still_open else None,
            routing=routing if still_open else None, buffer=buffer, prefs=prefs, current=True,
        )
        for name in type(fresh).model_fields:
            setattr(existing, name, getattr(fresh, name))
        return attached


async def _attach_cluster_to(
    cases: "CaseStore", existing, cluster: Cluster, *, awaiting_reason: str | None = None,
    routing: dict[str, Any] | None = None, buffer: Any = None, prefs: Preferences | None = None,
    current: bool = False,
) -> bool:
    """``current`` says ``existing`` was re-read under the case lock (Round 19 EVR). Only then may new
    members wait in the buffer: the buffer keeps the newest 1,000 by key and counts the rest, and a count
    cannot be checked against the stored case later, so what it counts must be new to the stored case,
    not merely to a copy that may predate a saved event. Only then does the buffer's take settle the
    witness chains of earlier failed saves; a caller's copy (no case lock, or a re-read that found no
    case) may predate a save that landed, so it keeps them."""
    from ..models import CaseRouting
    from .case_members import (
        PendingTake,
        Witness,
        append_attach_history,
        apply_members,
        case_member_count,
        merge_members,
        save_witness,
    )
    from .events_routing import (
        DEFERRED_PREFIX,
        candidate_summary,
        event_activity_entry,
        in_event_activity_history,
        is_candidate_summary,
        is_event_activity,
        merge_origin_role,
        origin_inferred,
    )

    case_id = getattr(existing, "case_id", None)
    was_activity = is_event_activity(existing)
    reason_changed = awaiting_reason is not None and existing.awaiting_reason != awaiting_reason
    routing_changed = routing is not None
    new_origin = merge_origin_role(existing, cluster)
    origin_changed = new_origin != getattr(existing, "origin_role", None)
    fresh = merge_members(existing, cluster)
    if fresh.added == 0 and not (reason_changed or routing_changed or origin_changed):
        return False  # nothing new
    # The attach buffer (C05): an event activity case that only gained members waits for a due save,
    # when they were judged new against the stored case itself (``current``).
    if (
        buffer is not None and case_id and current and was_activity and fresh.added > 0
        and not (reason_changed or routing_changed or origin_changed)
    ):
        buffer.add(case_id, fresh.new_entries)
        seconds = int(getattr(getattr(prefs, "events_routing", None), "attach_save_seconds", 120) or 120)
        new_count = case_member_count(existing) + buffer.pending_count(case_id)
        if not buffer.due(existing, new_count=new_count, save_seconds=seconds):
            return True
    # What this save takes from the buffer leaves it only when the save succeeds: a save that fails or
    # is cancelled puts it back, since those events can be behind the durable polling cursor already
    # (#4). The rest of the cluster fails with the poll tick before its cursor advances (or with the
    # push batch). ``witness`` is set once the save is sent, since a sent save may have landed.
    taken = PendingTake([], 0, 0)
    since: float | None = None
    if buffer is not None and case_id:
        since = buffer.pending_since(case_id)
        taken = buffer.take(case_id, against=existing, current=current)
    witness: Witness | None = None
    try:
        merge = merge_members(existing, cluster, extra=taken.entries, extra_count=taken.overflow,
                              extra_floor_millis=taken.floor_millis)
        if reason_changed:
            existing.awaiting_reason = awaiting_reason
            if is_candidate_summary(existing.summary):
                existing.summary = candidate_summary(awaiting_reason)
        if routing is not None:
            try:
                existing.routing = CaseRouting.model_validate(routing)
            except Exception as exc:  # noqa: BLE001 - a malformed record is never stored
                logger.warning("routing record for case %s not stored: %s", case_id, exc)
        if origin_changed:
            if origin_inferred(existing, new_origin):
                existing.history.append({"ts": iso_now(), "event": "origin_inferred", "origin_role": "event"})
            existing.origin_role = new_origin
        added = merge.added
        if added > 0:
            apply_members(existing, merge)
            # An open pre-source-scoping case migrates in place on its first new event.
            existing.cluster_signature = cluster.signature
            existing.source_id = cluster.source_id or existing.source_id
            existing.source_name = cluster.source_name or existing.source_name
            existing.updated_at = iso_now()
            existing.rule_ids = sorted(set(existing.rule_ids) | set(cluster.rule_values))
            append_attach_history(existing.history, added, existing.updated_at)
            # Carry a deterministic "why this fired" reason onto a case that lacks one
            # (e.g. a manually-opened case an automated burst now attaches to), without
            # overwriting a reason it already has.
            if existing.trigger_reason is None and cluster.trigger_reason is not None:
                existing.trigger_reason = cluster.trigger_reason
        now_activity = is_event_activity(existing)
        if now_activity and not in_event_activity_history(existing.history):
            existing.history.append(event_activity_entry(existing.updated_at or iso_now(), "entered"))
        elif (
            was_activity and not now_activity and reason_changed
            and str(awaiting_reason or "").startswith(DEFERRED_PREFIX)
        ):
            existing.history.append(event_activity_entry(iso_now(), "left", "signal"))
        witness = save_witness(merge)
        await cases.save(existing)
    except BaseException:
        if buffer is not None and case_id:
            buffer.restore(case_id, taken, since=since, witness=witness)
        raise
    if buffer is not None and case_id:
        buffer.mark_saved(case_id)
    return added > 0


async def handle_clusters(
    clusters: list[Cluster],
    prefs: Preferences,
    *,
    cases: "CaseStore",
    pipeline: "InvestigationPipeline",
    source_surface: SourceSurface,
    query_source: "PullConnector | None" = None,
    investigation_budget: InvestigationBudget | None = None,
) -> dict[str, int]:
    """Attach / investigate / register each cluster. Returns count stats.

    The per-cluster ``find_open_by_signature → (attach | investigate | register)``
    critical section is serialized PER SIGNATURE via the shared pipeline lock
    (``pipeline.signature_lock``) so two concurrent per-source pollers (the Round-4
    fan-out) correlating the SAME signature can never both mint a case (#4). Because
    that lock is non-reentrant, this path calls the pipeline's ``_locked`` internals
    (which skip re-acquiring) INSIDE the lock. A signature with no configured lock
    registry (e.g. a bare pipeline in a test) degrades to a no-op nullcontext, so
    single-source behaviour is byte-identical."""
    from ..engine.risk import (  # local import avoids an import cycle
        compute_risk,
        compute_routing_risk,
    )

    from .events_routing import (
        pure_signals_decide,
        record_changed,
        route_decision,
        routing_record,
        share_subject,
    )
    from .events_routing import now_ms as _now_ms

    stats = {"clusters": len(clusters), "investigated": 0, "candidates": 0,
             "attached": 0, "suppressed": 0, "ignored": 0, "deferred": 0,
             # Round 19 (EVR): events routing outcomes of this call.
             "deferred_events_share": 0, "forwarded_on_signal": 0, "no_signal": 0,
             "undeclared_volume": 0}
    # Round 19 (EVR, 4.8): one count per NEW routing record (never per re-evaluation).
    routing_counts: dict[str, Any] = {"by_signal": {}, "no_signal": 0, "deferred_share": 0,
                                      "deferred_cap": 0, "undeclared_volume": 0}
    stats["routing"] = routing_counts
    floor = prefs.auto_investigate_risk_floor
    # Round 19 (EVR, 4.3): the routing context (readings, the events share, the asset cooldown).
    # ``None`` (a bare pipeline): no readings, no share, no cooldown.
    ctx = getattr(pipeline, "routing_signals", None)
    tracker = None
    cooldown = None
    if ctx is not None:
        try:
            ctx.new_tick()
            tracker = ctx.share_tracker(prefs)
            cooldown = ctx.cooldown_for(prefs)
        except Exception as exc:  # noqa: BLE001 - routing context never breaks ingest
            logger.warning("events routing context unavailable: %s", exc)
            tracker = cooldown = None
    # Per-tick auto-investigation ceiling (cost bound): how many clusters may be forwarded
    # to the strong LLM investigator in THIS call. Once reached, remaining ELIGIBLE clusters
    # stay $0 CANDIDATES (never dropped, #4) and drain over later ticks — bounding per-tick
    # spend + the cold-start herd. Investigations stay SEQUENTIAL (this loop awaits each,
    # never asyncio.gather) so peak $ / provider load is predictable (no 429 storm).
    cap = max(1, int(getattr(prefs.caps, "max_auto_investigations_per_tick", 25)))
    investigated_this_tick = 0
    for cluster in clusters:
        # IGNORE feed (Wave 6): the only role that DROPS. A cluster every member of
        # which belongs to an ignore feed is muted entirely — skip ingest (no case,
        # no candidate). A below-severity_floor event is NOT dropped here (#4).
        if _is_ignored_cluster(cluster, prefs):
            stats["ignored"] += 1
            continue
        # Defence-in-depth suppression (cost-gate layer 2): an entirely-suppressed
        # cluster is the intended drop mechanism.
        if not passes_suppression(cluster, prefs):
            stats["suppressed"] += 1
            continue
        # Serialize the find→create/attach critical section PER SIGNATURE (#4). The
        # lock is shared across the whole fan-out (poller children + push-ingest) via
        # the ONE pipeline, so a signature is only ever created/attached once at a time.
        async with _sig_lock(pipeline, cluster.signature):
            existing = await find_open_case_for_cluster(cases, cluster)
            # An already-DECIDED open case (``existing.verdict is not None``) is
            # ATTACH-ONLY: merge the new events (idempotent, #4) and never re-investigate
            # here. That preserves P1 verdict stability — a poll/attach burst can never
            # re-bill or drift a case that already has a verdict.
            #
            # An un-investigated CANDIDATE (``existing.verdict is None``) is NOT
            # short-circuited: it FALLS THROUGH to the SAME eligibility → risk-gate → cap
            # ladder as a brand-new signature, so a cluster that was DEFERRED on an earlier
            # tick (below-floor, auto-correlate-off, or per-tick capped) actually DRAINS to
            # investigation the instant it is eligible and cap headroom is free — instead of
            # being stuck attach-only forever. Draining IS a real state transition now, not
            # a promised-but-never-kept "will drain next tick" label. The two downstream
            # branches both attach the new events first (the pipeline's locked internals
            # merge ``existing.member_event_ids + cluster.member_event_ids``), so a
            # still-ineligible/over-cap candidate keeps its events and simply refreshes its
            # honest stage label — nothing is ever dropped (#4). A drained-candidate
            # investigation counts against the per-tick cap exactly like a fresh one.
            #
            # A candidate a person acted on (escalated, acknowledged, put on hold,
            # reopened: ``decision_by == ANALYST``) is attach-only too (Round 16 B05):
            # one more event must never forward it to a run that ``apply()`` would let
            # close it as the agent. It uses no cap slot and a person can still ask for
            # the AI (Investigate, Reinvestigate).
            if existing is not None and is_attach_only(existing):
                await attach_cluster(cases, existing, cluster, pipeline=pipeline)
                stats["attached"] += 1
                continue
            # Alerts-role index patterns carry SIEM-generated detections the operator
            # wants EVERY one of triaged: an alerts-role cluster is auto-forwarded to
            # investigation regardless of the auto-forward allowlist (still gated by
            # background_scan_enabled, the global automated-investigation switch).
            # Events-role clusters now auto-forward on the DETERMINISTIC RISK GATE below
            # (allowlist still honored) instead of an empty-allowlist no-op.
            #
            # The per-source + per-feed "Auto-Correlate" toggle (Wave 5 / F6 + Wave 6) is
            # an ADDITIONAL gate on top of all of the above: a cluster auto-forwards only
            # when its source AND every matched feed allow it. All toggles default TRUE so
            # this is byte-identical out of the box; a disabled toggle routes the cluster
            # to a candidate (manual triage) instead — still correlated + never dropped.
            #
            # The per-feed ``severity_floor`` (Wave 6, #4) is the final gate:
            # ``cluster.auto_investigate_eligible`` is False only when EVERY member is
            # below its feed floor — such a cluster is registered as a CANDIDATE (+ live-
            # tail), never dropped, never auto-forwarded.
            # Deterministic pre-forward RISK (reputation 0.0 — the honest, enrichment-free
            # score the events-role risk gate reads). ``compute_risk`` is pure + cheap; the
            # pipeline recomputes it downstream (candidate: same 0.0; investigation: with
            # enrichment reputation) so this never diverges the persisted case risk. Routing
            # input only — NEVER feeds ``decide()`` (#3).
            cluster.risk_score = compute_risk(cluster, prefs, 0.0).total
            routing_score = compute_routing_risk(cluster, prefs, reputation=None).total
            # Comprehensive-ingestion gate (Autopilot overhaul, #1/#2). An events-role
            # cluster now auto-forwards on the DETERMINISTIC RISK GATE
            # (``risk_score >= auto_investigate_risk_floor``) — not an empty allowlist — so a
            # zero-config install reasons over high-risk events out of the box. Alerts-role
            # clusters (``is_alert``) bypass the gate: every SIEM detection is triaged. The
            # ``auto_forward_allowlist`` is still honored (a listed rule forwards regardless
            # of risk — explicit operator control, back-compat). Below-floor events-role
            # clusters stay $0 CANDIDATES (risk-scored + visible, never dropped, #4). All of
            # it is bounded by the per-tick ``cap`` + the default budget backstop, so "read
            # everything" can never become "spend everything".
            gates_pass = (
                prefs.background_scan_enabled
                and cluster.auto_investigate_eligible
                and _auto_correlate_allowed(cluster, prefs)
            )
            # Round 19 (EVR, D13): THE routing predicate (``engine/events_routing.route_decision``).
            # Alerts-role clusters forward in any mode; a cluster whose feed declares no role keeps
            # the Round 10 gate above byte for byte; a declared events cluster in ``signal`` mode
            # forwards only on a signal. Pure signals decide first; the baseline and the
            # reputation cache are read only when none fired. Routing only (#3).
            decision = route_decision(
                cluster, prefs, routing_score=routing_score, readings=None, asset_cooldown=cooldown,
            )
            if gates_pass and ctx is not None and not pure_signals_decide(decision):
                try:
                    readings = await ctx.readings(cluster, prefs)
                    decision = route_decision(
                        cluster, prefs, routing_score=routing_score, readings=readings,
                        asset_cooldown=cooldown,
                    )
                except Exception as exc:  # noqa: BLE001 - a reading never breaks ingest
                    logger.debug("routing readings failed for %s: %s", cluster.signature, exc)
            eligible = gates_pass and decision.forward
            event_routed = not cluster.is_alert
            if event_routed and gates_pass:
                if not decision.role_declared:
                    stats["undeclared_volume"] += 1
                elif decision.gate == "no_signal":
                    stats["no_signal"] += 1
            # Round 19 (EVR, D15): the events share. An eligible event-born cluster waits as a deferred
            # candidate once the AI spend reached the share; it takes no cap slot (C29).
            subject = share_subject(existing, cluster)
            share_blocked = False
            share_window: str | None = None
            if eligible and subject and tracker is not None:
                share = await tracker.state()
                if share.reached:
                    share_blocked = True
                    share_window = share.window
                    stats["deferred_events_share"] += 1
                    await tracker.note_reached(share)
            # Per-tick cap: a direct/single-source caller keeps the historical local
            # allowance. PollerManager supplies ONE shared budget to every concurrent child,
            # making the configured cap global across the fan-out instead of N × cap.
            # An over-cap eligible cluster remains a durable candidate and drains later.
            if not eligible or share_blocked:
                forwarded = False
            elif investigation_budget is not None:
                forwarded = await investigation_budget.try_claim()
            else:
                forwarded = investigated_this_tick < cap
            capped = eligible and not share_blocked and not forwarded
            now_millis = _now_ms()
            record = (
                routing_record(decision, now_ms=now_millis,
                               held="share" if share_blocked else "cap" if capped else None)
                if (event_routed and gates_pass) else None
            )
            # The non-reentrant per-signature lock is already held → call the ``_locked``
            # pipeline internals (they perform the find→save WITHOUT re-acquiring, so no
            # self-deadlock). Falls back to the public method for a pipeline that predates
            # the split ONLY when the lock is a no-op (``_sig_lock`` returned nullcontext),
            # so the fallback can never re-enter a held lock.
            if forwarded:
                investigated_this_tick += 1
                fn = getattr(pipeline, "_investigate_cluster_locked", None) or pipeline.investigate_cluster
                # Real InvestigationPipeline accepts the additive source kwarg,
                # including explicit None for push-only sources (which removes the
                # query tool rather than inheriting the primary connector). Bare
                # test/extension pipelines may predate it; inspect before passing.
                import inspect

                params = inspect.signature(fn).parameters
                kwargs: dict[str, Any] = {}
                if "query_source" in params:
                    kwargs["query_source"] = query_source
                if record is not None and "routing" in params:
                    kwargs["routing"] = record
                if record is not None:
                    # Audit first (#2, 4.7): the forward of an event cluster from a feed declared as
                    # Events, before the run. A feed that declares no role routes as before 0.2.1
                    # (C01), with no new row: its record stays on the case only.
                    if decision.role_declared:
                        await _audit_forwarded(pipeline, cluster, existing, decision, record, source_surface)
                    _count_routing(routing_counts, decision, deferred=None)
                    if decision.mode == "signal" and decision.forward and decision.gate in ("signal", "allowlist"):
                        stats["forwarded_on_signal"] += 1
                await fn(cluster, source_surface, prefs, **kwargs)
                if ctx is not None and decision.mode == "signal" and decision.fired[:1] == ("asset",):
                    ctx.note_asset_forward(cluster.signature)
                if tracker is not None and subject:
                    tracker.invalidate()
                stats["investigated"] += 1
            elif existing is not None:
                # An un-investigated CANDIDATE that stays a candidate this tick (still below
                # the risk floor, or cap-deferred): merge the new events into the SAME case
                # and count it as an ATTACH — never a second ``candidates`` create. Counting
                # it as a new candidate would double-count the noise counters and, under a
                # concurrent same-signature run (Round-4 poller-concurrency, #4), report two
                # candidates for one signature. It stays a candidate, so it can still drain to
                # investigation on a later tick once it becomes eligible + uncapped.
                if capped:
                    stats["deferred"] += 1
                new_reason = _candidate_reason(
                    cluster, prefs, capped=capped, floor=floor,
                    routing_score=routing_score, share_window=share_window,
                    decision=decision,
                )
                # Round 19 (EVR, C16): a floor reason whose score stays in its band of ten is not
                # re-saved; a routing record is stored when its gate or signals changed (or it is a
                # day old).
                from .events_routing import same_reason_band

                pass_reason = None if same_reason_band(existing.awaiting_reason, new_reason) else new_reason
                pass_record = (
                    record if record is not None and record_changed(
                        existing.routing, record, now_ms=now_millis) else None
                )
                if pass_record is not None:
                    _count_routing(routing_counts, decision,
                                   deferred=("share" if share_blocked else "cap" if capped else None))
                # The refreshed label is set with the attach, on the case as stored now
                # (saved even when no event is new; Round 16 WP08).
                await attach_cluster(
                    cases, existing, cluster, pipeline=pipeline, awaiting_reason=pass_reason,
                    routing=pass_record, prefs=prefs,
                )
                stats["attached"] += 1
            else:
                if capped:
                    stats["deferred"] += 1
                # A brand-new candidate: register it (+ live-tail) with an honest stage label
                # of WHY it is not (yet) LLM-reasoned (advisory, #3-safe).
                reason = _candidate_reason(
                    cluster, prefs, capped=capped, floor=floor,
                    routing_score=routing_score, share_window=share_window,
                    decision=decision,
                )
                if record is not None:
                    _count_routing(routing_counts, decision,
                                   deferred=("share" if share_blocked else "cap" if capped else None))
                fn = getattr(pipeline, "_register_candidate_locked", None) or pipeline.register_candidate
                await _register_candidate(fn, cluster, source_surface, prefs, reason, routing=record)
                stats["candidates"] += 1
    # Round 19 (EVR, C05): over the attach buffer's bound, the largest pending case saves first; a case
    # whose save came due by time saves now, even when this pass brought it no new event (the poll
    # manager does the same once per tick, so a quiet case is never held past the interval).
    buffer = getattr(pipeline, "event_attach_buffer", None)
    if buffer is not None and getattr(buffer, "over_limit", lambda: False)():
        try:
            await buffer.flush_over_limit(cases, pipeline)
        except Exception as exc:  # noqa: BLE001 - a flush never breaks ingest
            logger.warning("attach buffer flush failed: %s", exc)
    flush_due = getattr(buffer, "flush_due", None) if buffer is not None else None
    if callable(flush_due) and len(buffer):
        seconds = int(getattr(getattr(prefs, "events_routing", None), "attach_save_seconds", 120) or 120)
        try:
            await flush_due(cases, pipeline, save_seconds=seconds)
        except Exception as exc:  # noqa: BLE001 - a flush never breaks ingest
            logger.warning("attach buffer due flush failed: %s", exc)
    return stats


def _register_candidate(fn, cluster, source_surface, prefs, reason: str, *, routing=None):
    """Call the pipeline's candidate registration, threading the honest ``awaiting_reason``
    (and, Round 19 EVR, the ``routing`` record) when the target supports it. Falls back to
    the 3-arg call for a stub pipeline that predates the kwarg, so ``handle_clusters`` stays
    robust against a bare test pipeline."""
    import inspect

    try:
        params = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        params = {}
    if routing is not None and "routing" in params:
        return fn(cluster, source_surface, prefs, awaiting_reason=reason, routing=routing)
    try:
        return fn(cluster, source_surface, prefs, awaiting_reason=reason)
    except TypeError:
        return fn(cluster, source_surface, prefs)


def _count_routing(counts: dict[str, Any], decision, *, deferred: str | None) -> None:
    """Count one NEW routing record (4.8): a forward under its highest-rank signal (``volume`` or
    ``allowlist`` on the routing score), a deferral under ``deferred_share`` or ``deferred_cap``, a
    hold under ``no_signal``, an undeclared cluster under ``undeclared_volume``."""
    if not decision.role_declared:
        counts["undeclared_volume"] = counts.get("undeclared_volume", 0) + 1
        return
    if deferred == "share":
        counts["deferred_share"] = counts.get("deferred_share", 0) + 1
        return
    if deferred == "cap":
        counts["deferred_cap"] = counts.get("deferred_cap", 0) + 1
        return
    if not decision.forward:
        if decision.gate == "no_signal":
            counts["no_signal"] = counts.get("no_signal", 0) + 1
        return
    top = decision.top or decision.gate
    by_signal = counts.setdefault("by_signal", {})
    by_signal[top] = by_signal.get(top, 0) + 1


async def _audit_forwarded(pipeline, cluster, existing, decision, record, source_surface) -> None:
    """The ``routing.forwarded`` row (4.7), written before the run (audit first, #2). Numbers and fixed
    words only (#9). A failed write is logged; the run still goes (the investigation's own rows follow)."""
    audit = getattr(pipeline, "_audit", None)
    if audit is None:
        return
    if decision.mode == "signal" and decision.fired:
        summary = "event cluster forwarded on a signal: " + ", ".join(decision.fired)
    else:
        summary = "event cluster forwarded on the routing score"
    try:
        await audit.record(
            action_type=ActionType.POLL, surface=getattr(source_surface, "value", str(source_surface)),
            actor="poller", actor_type="system", outcome="success", action="routing.forwarded",
            case_id=getattr(existing, "case_id", None), source_id=cluster.source_id,
            tool_input={"routing": record}, result_summary=summary,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("could not audit an event cluster forward: %s", exc)


def _candidate_reason(
    cluster: Cluster,
    prefs: Preferences,
    *,
    capped: bool,
    floor: int,
    routing_score: float,
    share_window: str | None = None,
    decision: Any = None,
) -> str:
    """A short, honest label for WHY a cluster became a $0 candidate rather than being
    auto-investigated — surfaced on the candidate case so the UI never implies reasoning
    that has not happened. Advisory presentation only; never feeds ``decide()`` (#3).

    Round 19 (EVR, 4.4 step 5): the order is the cap, the events share, background scan off,
    the severity floor, auto-correlate off, then the routing score text (volume mode or an
    undeclared role) or :data:`~app.engine.events_routing.NO_SIGNAL_REASON`."""
    if capped:
        return ("deferred: per-tick auto-investigation cap reached; drains to investigation "
                "on a later tick once cap headroom frees")
    if share_window is not None:
        from .events_routing import share_reason

        return share_reason(share_window)
    if not prefs.background_scan_enabled:
        return "automated background investigation is disabled"
    if not cluster.auto_investigate_eligible:
        return "every event is below its feed's severity floor"
    if not _auto_correlate_allowed(cluster, prefs):
        return "auto-correlate is off for this source or feed"
    if decision is not None and getattr(decision, "mode", "volume") == "signal" and not cluster.is_alert:
        from .events_routing import NO_SIGNAL_REASON

        return NO_SIGNAL_REASON
    # The score as the forwarding explainer prints it (two decimals, trailing zeros
    # dropped), never cut to an integer: 69.5 is not "69", which reads as a pass of 70.
    from .forwarding import _score_text

    return (
        f"available-signal routing score {_score_text(routing_score)} is below the "
        f"auto-investigate floor {floor}"
    )


def _sig_lock(pipeline, signature: str):
    """The shared per-signature lock context for ``handle_clusters`` (#4).

    Returns ``pipeline.signature_lock(signature)`` when the pipeline exposes it (the
    real :class:`InvestigationPipeline`), else a no-op ``nullcontext`` so a bare/stub
    pipeline in a test keeps working byte-identically. When the fallback nullcontext is
    used the pipeline also lacks the ``_locked`` internals, so the public
    investigate/register methods are safe to call (no lock is held)."""
    import contextlib

    getter = getattr(pipeline, "signature_lock", None)
    if getter is None:
        return contextlib.nullcontext()
    try:
        return getter(signature)
    except Exception:  # noqa: BLE001 — never let lock acquisition break ingest
        return contextlib.nullcontext()


async def link_cross_source(
    clusters: list[Cluster],
    prefs: Preferences,
    *,
    cases: "CaseStore",
    pipeline: "InvestigationPipeline | None" = None,
) -> int:
    """Run the OPT-IN cross-source correlation pass and apply RELATED links.

    This runs AFTER per-source correlation + handling, and ONLY when
    ``prefs.cross_source_correlation.enabled``. It NEVER force-merges: the per-cluster
    1:1 signature is untouched (#4). For each cross-source group it sets, on every
    member case, ``cross_source_cluster_id`` (the stable group id) +
    ``related_case_ids`` (the OTHER members) + ``source_breakdown`` (source_id→count),
    then re-saves the cases. Best-effort: any error is swallowed (it must never break
    ingestion). Returns the number of cases linked.

    The cross-source candidate pool is: the OPEN cases behind THIS batch's clusters
    (rich entity sets from member events) PLUS the recent OPEN cases in the store
    (contributing their primary entity), so a cluster from one source links to an
    already-open case from another source.

    With ``pipeline`` (both built-in call sites pass it), each linked case is read
    again by id under its case write lock and only the three link fields are written
    to that fresh copy (Round 16 B09 and the cross-cutting review), so a pool copy
    read earlier can never overwrite a decision or a person's work saved meanwhile.
    Without it, the pool copy is saved as before."""
    from .correlation import (
        CrossSourceComponentSeed,
        CrossSourceItem,
        _valid_cross_source_cluster_id,
        _entity_keys,
        cluster_cross_source_entities,
        cross_source_correlate,
    )

    cfg = prefs.cross_source_correlation
    if not cfg.enabled or not clusters:
        return 0
    entity_keys = _entity_keys(prefs)
    if not entity_keys:
        return 0

    items: list[CrossSourceItem] = []
    case_by_id: dict[str, object] = {}
    seen_ids: set[str] = set()
    # 1) Items from THIS batch's clusters (full cross-source entity sets from members).
    for cluster in clusters:
        existing = await find_open_case_for_cluster(cases, cluster)
        if existing is None:
            continue
        ents = cluster_cross_source_entities(cluster, entity_keys)
        if not ents:
            continue
        case_by_id[existing.case_id] = existing
        seen_ids.add(existing.case_id)
        items.append(CrossSourceItem(
            id=existing.case_id,
            source_id=existing.source_id or (cluster.source_id or ""),
            ts=cluster.last_seen_millis or cluster.first_seen_millis or 0,
            entities=ents,
        ))
    if not items:
        return 0

    # 2) Recent non-terminal cases in the store (their PRIMARY entity) as cross-source
    #    candidates from OTHER sources. Bounded; best-effort. We pull a recent page and
    #    keep the still-open (non-terminal) ones so an investigated case can still link.
    try:
        recent_cases, _ = await cases.list(limit=200, sort_field="updated_at")
    except Exception:  # noqa: BLE001 — candidate pooling is best-effort
        recent_cases = []
    open_statuses = set(OPEN_CASE_STATUSES)
    for oc in recent_cases:
        if oc.case_id in seen_ids:
            continue
        status_val = getattr(oc.status, "value", oc.status)
        if str(status_val) not in open_statuses:
            continue
        try:
            et = oc.entity.type
        except Exception:  # noqa: BLE001
            continue
        if et not in entity_keys or not oc.entity.value:
            continue
        case_by_id[oc.case_id] = oc
        seen_ids.add(oc.case_id)
        ts = _case_millis(oc)
        items.append(CrossSourceItem(
            id=oc.case_id, source_id=oc.source_id or "",
            ts=ts, entities=frozenset({(et, oc.entity.value)}),
        ))

    # Persisted, resolved component metadata is a continuity edge for a NEW
    # overlapping match.  Keep this strictly inside the already-bounded candidate
    # pool: dangling ids are ignored, related-id edges must be reciprocal, and a
    # shared component id must have the locally generated hex shape.
    known_ids = set(case_by_id)
    component_seeds: list[CrossSourceComponentSeed] = []
    by_component_id: dict[str, set[str]] = collections.defaultdict(set)
    for cid, case in case_by_id.items():
        prior_id = str(getattr(case, "cross_source_cluster_id", "") or "")
        if _valid_cross_source_cluster_id(prior_id):
            by_component_id[prior_id].add(cid)
    for prior_id, member_ids in by_component_id.items():
        if len(member_ids) >= 2:
            component_seeds.append(CrossSourceComponentSeed(
                prior_id, frozenset(member_ids)
            ))

    seen_prior_edges: set[tuple[str, str]] = set()
    for cid, case in case_by_id.items():
        related = set(getattr(case, "related_case_ids", []) or []) & known_ids
        for other_id in related:
            edge = tuple(sorted((cid, other_id)))
            if cid == other_id or edge in seen_prior_edges:
                continue
            other = case_by_id[other_id]
            reciprocal = set(getattr(other, "related_case_ids", []) or [])
            if cid not in reciprocal:
                continue
            seen_prior_edges.add(edge)
            prior_ids = [
                str(getattr(member, "cross_source_cluster_id", "") or "")
                for member in (case, other)
            ]
            valid_prior_ids = [
                prior_id for prior_id in prior_ids
                if _valid_cross_source_cluster_id(prior_id)
            ]
            component_seeds.append(CrossSourceComponentSeed(
                min(valid_prior_ids) if valid_prior_ids else "",
                frozenset(edge),
            ))

    groups = cross_source_correlate(
        items, prefs, component_seeds=component_seeds
    )
    if not groups:
        return 0

    linked = 0
    for grp in groups:
        member_ids = grp["members"]
        for cid in member_ids:
            case = case_by_id.get(cid)
            if case is None:
                continue
            related = sorted(set(member_ids) - {cid})
            breakdown: dict[str, int] = {}
            for other_id in member_ids:
                other = case_by_id.get(other_id)
                if other is not None and other.source_id:
                    breakdown[other.source_id] = breakdown.get(other.source_id, 0) + 1
            if pipeline is not None:
                try:
                    if await _save_links_fresh(
                        cases, pipeline, case,
                        component_id=grp["cross_source_cluster_id"],
                        related=related, breakdown=breakdown,
                    ):
                        linked += 1
                except Exception:  # noqa: BLE001 - never break ingestion
                    pass
                continue
            if _apply_links(
                case, component_id=grp["cross_source_cluster_id"],
                related=related, breakdown=breakdown,
            ):
                case.updated_at = iso_now()
                try:
                    await cases.save(case)
                    linked += 1
                except Exception:  # noqa: BLE001 — never break ingestion
                    pass
    return linked


def _apply_links(case, *, component_id: str, related: list[str], breakdown: dict[str, int]) -> bool:
    """Set the three cross-source link fields on ``case``; True when any changed."""
    changed = False
    if case.cross_source_cluster_id != component_id:
        case.cross_source_cluster_id = component_id
        changed = True
    if set(case.related_case_ids) != set(related):
        case.related_case_ids = related
        changed = True
    if case.source_breakdown != breakdown:
        case.source_breakdown = breakdown
        changed = True
    return changed


def _link_write_lock(pipeline, pooled):
    """The lock a cross-source link write holds from its re-read to its save.

    The case's write lock, taken alone (Round 16 cross-cutting review). A person's
    action holds it across its read and save, and every automated writer holds it from
    its re-read to its save: the pipeline builders and the attach path (inside the
    signature lock), threshold automation and the notifier. So a link write never
    lands between another writer's read and its save, and no writer's save erases the
    links or a person's close. Taken alone, never inside a signature lock, it keeps the
    lock order (a signature lock, then a case lock; never the reverse) and waits at
    most for one save, never for a whole investigation. A pipeline without
    ``case_lock`` (a stub) falls back to the signature lock, as before."""
    case_lock = getattr(pipeline, "case_lock", None)
    case_id = getattr(pooled, "case_id", None)
    if callable(case_lock) and case_id:
        try:
            return case_lock(case_id)
        except Exception:  # noqa: BLE001 - never let lock lookup break ingest
            pass
    return _sig_lock(pipeline, pooled.cluster_signature)


async def _save_links_fresh(
    cases: "CaseStore",
    pipeline: "InvestigationPipeline",
    pooled,
    *,
    component_id: str,
    related: list[str],
    breakdown: dict[str, int],
) -> bool:
    """Write one case's cross-source links onto the case as stored now (Round 16 B09).

    The case is read again by id under its write lock (:func:`_link_write_lock`), and
    only the link fields change on that copy. A case that is gone saves nothing.
    Returns True when the links were saved."""
    async with _link_write_lock(pipeline, pooled):
        fresh = await cases.get(pooled.case_id)
        if fresh is None:
            return False
        if not _apply_links(fresh, component_id=component_id, related=related, breakdown=breakdown):
            return False
        fresh.updated_at = iso_now()
        await cases.save(fresh)
        return True


def _case_millis(case) -> int:
    """Best-effort epoch-millis for a case's time (updated_at, else created_at)."""
    from ..utils import parse_es_timestamp, to_millis

    for attr in ("updated_at", "created_at"):
        ts = getattr(case, attr, None)
        if ts:
            parsed = parse_es_timestamp(ts)
            if parsed:
                return to_millis(parsed)
    return 0


class IngestService:
    """The entrypoint push receivers feed: normalised events → correlated cases.

    Unlike the poller (which owns a durable cursor over a pollable store), push
    sources hand us events as they arrive, so there is no cursor here — just the
    shared correlate→handle_clusters path. Processing failures propagate as
    :class:`IngestBatchError` so transports do not acknowledge work that was not
    persisted. Individual long-running receiver supervisors may restart/retry the
    transport; swallowing the failure here would silently lose the alert."""

    def __init__(
        self,
        cases: "CaseStore",
        audit: "AuditLogger",
        pipeline: "InvestigationPipeline",
        get_prefs,
    ) -> None:
        self._cases = cases
        self._audit = audit
        self._pipeline = pipeline
        self._get_prefs = get_prefs
        # Bounded per-source recent-events ring buffer so PUSH sources (which flow
        # straight to correlate→cases with no retained copy) can be browsed (live
        # tail). Keyed by source_id; capped per source so memory stays bounded.
        self._recent: dict[str, collections.deque] = {}
        self._recent_max = 500
        # Coverage observability (A5.2): a parallel tiny per-source ring of
        # ``(epoch_seconds, count)`` tick samples (the PUSH analogue of the poller's
        # ``_recent_ticks``) so a push source reports an ``events_per_min`` rate on
        # GET /api/sources/health, symmetric with pull. In-memory, advisory, fail-open;
        # never feeds ``decide()`` (#3).
        self._recent_ticks: dict[str, collections.deque] = {}
        self._recent_ticks_max = 6
        # Round-7 Noise-Reduction counters: an OPTIONAL fail-open sink recording each PUSH
        # batch's raw-alert-by-severity tally into the durable NoiseCounterStore. Wired by
        # AppState (``ingest_service._noise_sink = state.noise_counters.record``). None (the
        # default) → no counters recorded (byte-identical ingest path); advisory only (#3).
        self._noise_sink: Callable | None = None

    async def record_noise(self, delta: dict[str, Any]) -> None:
        """Record one Noise-Reduction counter ``delta`` (fail-open). No-op when unwired —
        a counter glitch can NEVER crash a receiver or drop an event (#3-safe, advisory)."""
        sink = self._noise_sink
        if sink is None:
            return
        try:
            await sink(delta)
        except Exception as exc:  # noqa: BLE001 — counters never break a receiver
            logger.debug("noise-counter record failed (ingest): %s", exc)

    async def _record_ingest_noise(self, events, clusters, stats, src) -> None:
        """Assemble + record the Noise-Reduction counter delta for a PUSH batch (fail-open).

        Bands the raw events + the correlated clusters by the source's declared severity
        scale (the SAME classifier the poller + the case severity chip use) and folds in the
        suppressed/ignored drops. Never raises — a banding/persist glitch degrades to no
        counter recorded, never a dropped event."""
        if self._noise_sink is None:
            return
        try:
            from .noise_counters import (
                count_clusters_by_band,
                count_events_by_band,
                severity_scale_for_source,
            )

            scale = severity_scale_for_source(src)
            # Round 19 (EVR, 4.8): the role split and this batch's routing counters.
            from .poller import _role_split_delta

            role_split = _role_split_delta(events, clusters or [], scale, (stats or {}).get("routing"))
            await self.record_noise({
                **role_split,
                "ingested": count_events_by_band(events, scale),
                "clustered": count_clusters_by_band(clusters or [], scale),
                "suppressed": int((stats or {}).get("suppressed", 0) or 0),
                "ignored": int((stats or {}).get("ignored", 0) or 0),
                # Aggregate-only input for the long-lived per-cluster baseline.
                # NoiseCounterStore ignores this additive key.
                "cluster_volumes": {
                    str(cluster.signature): int(cluster.count)
                    for cluster in (clusters or [])
                    if getattr(cluster, "signature", None)
                },
                # Coverage observability (A5.4): thread the push source's identity so the
                # durable counters keep a per-source ``by_source`` breakdown AND the
                # baseline/silent-source clock (state._observe_tick_volume) attributes the
                # volume — symmetric with the pull poller. Additive/None-safe.
                "source_id": getattr(src, "id", None),
                # The severity CEILING these bands were projected against — stamped on the
                # per-source sub-block only, so a later reader can tell whether two
                # windows' band splits describe one ladder (band tallies are bucketed at
                # write time and can never be re-projected). Symmetric with the poller.
                "severity_scale_max": scale,
            })
        except Exception as exc:  # noqa: BLE001 — counters never break ingest
            logger.debug("ingest noise-counter assembly failed: %s", exc)

    async def ingest(
        self,
        events: list[RawEvent],
        prefs: Preferences | None = None,
        source_surface: SourceSurface = SourceSurface.AUTOMATED_SCAN,
        source_id: str | None = None,
        *,
        query_source: "PullConnector | None" = None,
    ) -> dict[str, int]:
        """Ingest one delivery through the shared correlation/investigation spine.

        ``query_source`` is the optional, read-only browse adapter for the source that
        produced the delivery.  Real push transports leave it ``None``; bounded demo
        adapters pass themselves so the investigator can exercise the exact same
        structured-query tool path as a pull connector without inheriting an unrelated
        primary source.
        """
        prefs = prefs or self._get_prefs()
        base = {"received": 0, "clusters": 0, "investigated": 0,
                "candidates": 0, "attached": 0, "suppressed": 0, "ignored": 0}
        if not events:
            return base
        from ..engine.correlation import correlate  # local import avoids a cycle

        events = dedup_by_id(ensure_push_event_ids(events, source_id))
        if source_id:
            # Tag PUSH events with source provenance + role (the ElasticConnector
            # does this for PULL). A push source can be declared an ALL-alerts source
            # via config (``role: alerts`` / ``index_patterns`` all-alerts) so every
            # one of its clusters auto-forwards, or an ALL-ignore source (``role:
            # ignore``) which is MUTED — its events drop at ingest. Never overwrites a
            # role/source the event already carries (e.g. set by a connector).
            src = next((s for s in prefs.sources if s.id == source_id), None)
            push_role = _push_source_role(src)
            # Round 19 (EVR, 4.3): a push source that declares its role (``config.role``, or feeds
            # that each name one) routes its events on the events routing rules; otherwise Round 10.
            from .events_routing import push_role_declared

            declared = push_role_declared(src)
            name = (src.display_name or source_id) if src else source_id
            for ev in events:
                if not ev.source_id:
                    ev.source_id = source_id
                if not ev.source_name:
                    ev.source_name = name
                if push_role == "alerts":
                    ev.index_role = "alerts"
                if declared:
                    ev.role_declared = True
            buf = self._recent.get(source_id)
            if buf is None:
                buf = collections.deque(maxlen=self._recent_max)
                self._recent[source_id] = buf
            buf.extend(events)
            # Coverage observability (A5.2): sample this batch's arrival for the per-source
            # events/min rate (the PUSH analogue of the poller's per-tick rate). In-memory,
            # advisory, fail-open — counts ALL received events (incl. an ignore batch, which
            # is still inbound volume) before any ignore short-circuit below.
            self._record_tick_rate(source_id, len(events))
            # IGNORE feed (Wave 6): a wholesale-ignore PUSH source is muted — its
            # events are still BUFFERED for browse/live-tail but skip ingest entirely
            # (no correlate, no case). This is the ONLY drop; a below-floor event is
            # never dropped (#4).
            if push_role == "ignore":
                # Round-7: a wholesale-ignore batch still counts as INGESTED volume the AI
                # dropped — record it as ingested + ignored (fail-open) before returning.
                await self._record_ingest_noise(events, [], {"ignored": len(events)}, src)
                return {**base, "received": len(events), "ignored": len(events)}
        try:
            # Honour the originating source's per-source entity strategy (entity-
            # agnostic correlation; default auto preserves today's behaviour).
            src = next((s for s in prefs.sources if s.id == source_id), None) if source_id else None
            strategy = prefs.entity_strategy_for(src)
            # Push = pull symmetry (#1, A6): threshold correlation must span
            # successive deliveries, not merely one transport callback. Queue and
            # syslog receivers commonly emit one record at a time, so correlate the
            # bounded, source-local look-back ring for events-role sources. Alerts
            # remain batch-local/EVERY because each native detection is independent.
            correlation_events = events
            batch_role = _push_source_role(src) if src is not None else None
            if source_id and batch_role != "alerts":
                # Every configured window, rule-catalog definitions included (Round 16
                # B07). The look-back reads the in-memory ring of the last
                # ``_recent_max`` events of this source, so on a busy source a long
                # window still sees only those events (a known limitation).
                widest = prefs.widest_correlation_window_seconds()
                interval = max(1, prefs.poll_interval_seconds)
                lookback_ms = (max(widest, interval) + 2 * interval) * 1000
                cutoff = to_millis(now_utc()) - lookback_ms
                buffered = self._recent.get(source_id) or ()
                correlation_events = dedup_by_id([
                    *(
                        event
                        for event in buffered
                        if event.timestamp_millis <= 0 or event.timestamp_millis >= cutoff
                    ),
                    # Always retain the delivery being processed even when a source
                    # sends old event-time data/backfill outside the live look-back.
                    *events,
                ])

            # Push = pull symmetry (#1, A6): a PUSH source declared WHOLESALE ``alerts``
            # correlates with mode EVERY so every pushed detection becomes exactly one case,
            # exactly like an alerts-role PULL feed. ``role`` is the whole-batch hint (the
            # push events are also individually tagged ``index_role='alerts'`` above, so this
            # is belt-and-suspenders); an ``events`` role is a no-op (byte-identical). The
            # clusters then hit the SAME ``handle_clusters`` risk-gate ladder as pull.
            clusters = correlate(
                correlation_events, prefs, entity_strategy=strategy, role=batch_role
            )
            # Only process clusters touched by this delivery. The surrounding
            # look-back supplies threshold context; it must not re-handle an unrelated
            # old cluster whenever another entity sends an event.
            new_ids = {event.event_key() for event in events}
            clusters = [
                cluster
                for cluster in clusters
                if new_ids.intersection(cluster.member_event_keys or cluster.member_event_ids)
            ]
            stats = await handle_clusters(
                clusters, prefs, cases=self._cases, pipeline=self._pipeline,
                source_surface=source_surface,
                query_source=query_source,
            )
            # Opt-in cross-source correlation (Wave 5 / F6): AFTER per-source handling,
            # link open cases sharing an entity across sources as RELATED (never merged).
            # No-op (returns 0) when disabled — the default — so single-source is unchanged.
            if prefs.cross_source_correlation.enabled:
                try:
                    # ``pipeline``: each link is written to the case as stored now,
                    # under its case write lock (Round 16 B09, the cross-cutting review).
                    stats["cross_source_linked"] = await link_cross_source(
                        clusters, prefs, cases=self._cases, pipeline=self._pipeline
                    )
                except Exception as exc:  # noqa: BLE001 — never break ingestion
                    logger.warning("cross-source correlation failed: %s", exc)
        except Exception as exc:  # noqa: BLE001 — convert to the receiver retry boundary
            logger.exception("ingest failed for a %d-event batch: %s", len(events), exc)
            try:
                # The error text can carry a source-controlled address or credential:
                # redacted before it reaches the durable, exportable record.
                summary, _removed = redact_text(f"ingest error on {len(events)} events: {exc}")
                await self._audit.record(
                    action_type=ActionType.ERROR, surface="ingest", actor="ingest",
                    actor_type="system", outcome="failure",
                    source_id=source_id,
                    result_summary=summary,
                )
            except Exception as audit_exc:  # noqa: BLE001 — preserve the processing failure
                logger.warning("could not audit ingest failure: %s", audit_exc)
            raise IngestBatchError(
                f"batch of {len(events)} events was not processed; retry the batch"
            ) from exc
        stats["received"] = len(events)
        # Round-7: record this batch's raw-alert-by-severity tally (fail-open; never blocks
        # or breaks the receiver). ``clusters``/``src`` are in scope from the try above.
        await self._record_ingest_noise(events, clusters, stats, src)
        # A system row with its outcome (Round 14 SPEC §4.5.3): the batch was handled.
        await self._audit.record(
            action_type=ActionType.POLL, surface="ingest", actor="ingest",
            actor_type="system", outcome="success",
            source_id=source_id,
            result_summary=(f"received={len(events)} clusters={stats['clusters']} "
                            f"investigated={stats['investigated']} candidates={stats['candidates']} "
                            f"attached={stats['attached']}"),
        )
        return stats

    def recent_events_for_source(self, source_id: str, limit: int = 100) -> list[RawEvent]:
        """Most-recent-first buffered events for a push source (live-tail browse)."""
        buf = self._recent.get(source_id)
        if not buf:
            return []
        return list(buf)[-max(1, limit):][::-1]

    def _record_tick_rate(self, source_id: str, count: int) -> None:
        """Sample one push batch's ``(arrival_ts, count)`` for the per-source events/min
        rate (coverage observability, A5.2). In-memory, advisory, fail-open — never raises,
        never feeds ``decide()`` (#3)."""
        try:
            if not source_id:
                return
            buf = self._recent_ticks.get(source_id)
            if buf is None:
                buf = collections.deque(maxlen=self._recent_ticks_max)
                self._recent_ticks[source_id] = buf
            buf.append((now_utc().timestamp(), int(count)))
        except Exception:  # noqa: BLE001 — a rate sample must never break a receiver
            pass

    def events_per_min_for_source(self, source_id: str) -> float:
        """Smoothed events/min for a PUSH source over its recent batches (A5.2)."""
        from .noise_counters import events_per_min_from_ticks

        return events_per_min_from_ticks(self._recent_ticks.get(source_id))
