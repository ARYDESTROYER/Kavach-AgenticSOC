"""``investigate_entity`` and ``log_fields`` (Round 18, LOGQ SPEC §5).

``investigate_entity`` answers "investigate all logs from 203.0.113.7" in ONE call, so
the headline question never depends on a model issuing four lookups correctly: per
source one aggregate (the total, first and last seen, the role split "matched as", a
role timeline and the counterparts: destination and source addresses, ports, users,
hosts, domains, URL paths, processes, outcomes, actions, rules) and one table search
of the newest events, plus the related cases from the case store. The entity is
matched on every role field of its kind (:mod:`app.connectors.entity_fields`),
natively on the Elasticsearch family and in Python elsewhere.

``log_fields`` lists a source's fields (``_field_caps`` on the read-only client,
cached) with their type family and, on request, how many events in the window hold a
value, so "no hits" can be told apart from "no data".

Both read the log surface through the connector layer only (read-only key, #1), call
no model (#6), hand the model aggregates and at most five sample rows of nine identity
keys (#7), keep every log value fenced as tool output and ``source`` provenance (#9:
a value seen only in logs never becomes evidence the taint ledger lets leave the
deployment), and are audited one ``ES_QUERY`` row per source read (#2).
"""

from __future__ import annotations

import asyncio
import logging
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, ClassVar, Literal

from pydantic import Field, field_validator

from ...connectors.base import MATCHED_AS_FIELD, RECORD_KIND_FIELD, AuditWriteFailed, QueryRendering, StructuredQuery
from ...engine.record_kind import kinds_sentence, normalise_kind_filter
from ...connectors.entity_fields import LABEL_WORDS, EntityMatch, validate_entity, value_matches
from ...engine.log_rows import BrowseTarget, capture_renderings, is_simulator
from ...engine.source_read_limiter import SourceBusy
from .base import Artifact, ChatTool, ChatToolContext, ToolOutcome
from .common import (
    ToolInput,
    Window,
    case_list_item,
    column,
    fmt_int,
    kpi,
    none_if_blank,
    parse_input,
    resolve_window,
    text,
    visible_text,
    window_input,
)
from .logs import (
    ENTITY_WIDE_WINDOW,
    QUERY_TEXT_CHARS,
    ENTITY_WORDS,
    GROUP_TITLES,
    SearchLogsInput,
    _aggregate_source_timeout,
    _cell,
    _close,
    _effective,
    _entity_fields_of,
    _matches_buffer,
    _maybe_await,
    _Plan,
    _public_row,
    _rule_search,
    _stats_from_rows,
    count_phrase,
    group_title,
    observation_noun,
    record_kind_categories,
    _strip_private,
    _target_read,
    aggregate_timeout_ms,
    auto_interval,
    browse_row,
    bucket_axis,
    claim_log_reads,
    compiles_rule_identity,
    entity_observation,
    entity_source_entry,
    entity_unsearchable,
    entity_window,
    event_columns,
    event_row,
    mark_widened,
    may_widen,
    plan_sources,
    query_artifact,
    read_record,
    resolve_source,
    search_timeout_ms,
    seen_bounds,
    shows_query,
    BUSY_SENTENCE,
    connector_announces,
    connector_metered,
    refusal_status,
    scoped_read,
    table_cell,
    RECORD_KIND_WORDS,
    kind_index_any,
    kinds_for_group,
    plan_record_kinds,
    unavailable_text,
    widened_note,
)
from .stats import AGGREGATE_TOOL_TIMEOUT_S

logger = logging.getLogger("tlsoc.agents.chat_tools.log_entity")

#: The counterparts one entity profile counts (fixed logical names, LOGQ SPEC §4).
COUNTERPARTS: tuple[str, ...] = (
    "dest_ip", "src_ip_any", "dest_port", "user", "host", "domain", "url_path", "process", "outcome",
    "action", "rule",
)
_PROFILE_GROUPS: tuple[str, ...] = (MATCHED_AS_FIELD, *COUNTERPARTS)
#: The counterpart groups that hold values of an entity's own kind (the entity is left
#: out of them: it is not its own counterpart).
_OWN_KIND_GROUPS: dict[str, tuple[str, ...]] = {
    "ip": ("dest_ip", "src_ip_any"), "user": ("user",), "host": ("host",), "domain": ("domain",),
}
_SAMPLE_SCAN = 200
_SAMPLE_ROWS = 5
_RELATED_CASES = 5
_TIMELINE_ROLES = 4


# --------------------------------------------------------------------------- #
# investigate_entity
# --------------------------------------------------------------------------- #
class InvestigateEntityInput(ToolInput):
    value: str = Field(min_length=1, max_length=2048)
    kind: str | None = Field(default=None, max_length=16)
    role: str | None = Field(default=None, max_length=16)
    window: str | dict[str, Any] | None = None
    time_from: str | None = Field(default=None, max_length=40)
    time_to: str | None = Field(default=None, max_length=40)
    source_id: str | None = Field(default=None, max_length=128)
    all_sources: bool | None = None
    top_n: int = Field(default=5, ge=1, le=10)
    size: int = Field(default=50, ge=1, le=200)
    # Round 20 (LOGS SPEC 4.8): only alerts, only event logs, or only records whose feed
    # declares no role (``any``: no filter). ``kind`` stays the entity's kind.
    record_kind: Literal["alert", "event", "undeclared"] | None = None

    @field_validator("record_kind", mode="before")
    @classmethod
    def _record_kind(cls, value: Any) -> Any:
        return normalise_kind_filter(none_if_blank(value))

    @field_validator("value", "kind", "role", "time_from", "time_to", "source_id", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            value = str(value)
        return none_if_blank(value)

    @field_validator("window", mode="before")
    @classmethod
    def _window(cls, value: Any) -> Any:
        return window_input(value)

    @field_validator("all_sources", mode="before")
    @classmethod
    def _blank_scalar(cls, value: Any) -> Any:
        return none_if_blank(value)

    # The Logs view of this call (``common.logs_console_view``) reads the entity the
    # way it reads the log tools' inputs.
    @property
    def entity(self) -> str:
        return self.value

    @property
    def entity_kind(self) -> str | None:
        return self.kind

    @property
    def entity_role(self) -> str | None:
        return self.role

    def as_search(self) -> SearchLogsInput:
        """The same entity and window as the log tools' input (their readers take it)."""
        return SearchLogsInput(entity=self.value, entity_kind=self.kind, entity_role=self.role,
                               window=self.window, time_from=self.time_from, time_to=self.time_to,
                               size=self.size, record_kind=self.record_kind)


@dataclass
class _Profile:
    """One source's part of an entity profile."""

    name: str
    source_id: str | None = None
    status: str = "ok"                      # ok | error | timeout
    mode: str = "search"
    native: bool = False
    exact: bool = False
    total: int | None = None
    total_exact: bool = True
    sampled: int = 0
    first_seen: str | None = None
    last_seen: str | None = None
    groups: dict[str, Counter] = field(default_factory=dict)
    unavailable: dict[str, str] = field(default_factory=dict)
    over_time: Counter = field(default_factory=Counter)
    by_role: dict[str, Counter] = field(default_factory=dict)
    rows: list[dict[str, Any]] = field(default_factory=list)
    rendering: Any = None
    #: The read record begun before the send (the query the connector sent), and why a
    #: source that could not search the entity at all was left out (Round 18).
    sent: dict[str, Any] | None = None
    reason: str | None = None
    #: Round 20 (LOGS SPEC 4.8): the profile's records by kind and how they were counted.
    record_kinds: dict[str, int] | None = None
    record_kinds_basis: str | None = None


def _refused_profile(name: str, exc: BaseException) -> "_Profile":
    """Round 20: a source whose read was refused before the send (the limiter, the audit write)."""
    status = refusal_status(exc) or "error"
    profile = _Profile(name=name, status=status)
    profile.reason = BUSY_SENTENCE if status == "busy" else AuditWriteFailed.sentence
    return profile


def _profile_from_aggregate(name: str, agg: Any) -> _Profile:
    profile = _Profile(name=name, native=True, exact=True, total=int(agg.total or 0))
    profile.unavailable = dict(getattr(agg, "unavailable", None) or {})
    for logical in _PROFILE_GROUPS:
        if logical in profile.unavailable:
            continue
        profile.groups[logical] = Counter({b.key: int(b.count) for b in agg.groups.get(logical, [])})
    profile.over_time = Counter({b.key: int(b.count) for b in agg.over_time})
    if agg.matrix:
        profile.by_role = {label: Counter({b.key: int(b.count) for b in buckets})
                           for label, buckets in agg.matrix.items()}
    profile.first_seen, profile.last_seen = agg.first_seen, agg.last_seen
    profile.rendering = agg.rendering
    return profile


def _profile_from_rows(name: str, rows: list[dict[str, Any]], total: int | None, total_exact: bool,
                       window: Window, interval: str, top_n: int, mode: str = "search") -> _Profile:
    stats = _stats_from_rows(name, rows, total, list(_PROFILE_GROUPS), interval, mode=mode, top_n=top_n,
                             total_exact=total_exact, tz=window.tz)
    profile = _Profile(name=name, mode=mode, exact=stats.exact, total=stats.total, total_exact=stats.total_exact,
                       sampled=len(rows), first_seen=stats.first_seen, last_seen=stats.last_seen,
                       groups=stats.groups, unavailable=stats.unavailable, over_time=stats.over_time,
                       by_role=stats.matrix)
    return profile


class InvestigateEntityTool(ChatTool):
    name: ClassVar[str] = "investigate_entity"
    label: ClassVar[str] = "Investigated an entity"
    running_label: ClassVar[str] = "Investigating an entity"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "Connected log sources"
    # One aggregate per source over days of a busy address: the long budget (Stop
    # still cancels it at once).
    timeout_s: ClassVar[float] = AGGREGATE_TOOL_TIMEOUT_S
    signature: ClassVar[str] = (
        "investigate_entity(value, kind?=ip|user|host|domain|hash|url, role?=any|source|destination, "
        "record_kind?=alert|event|undeclared, window? "
        "(default 7 days, widened once to 30 when nothing matched), source_id?, all_sources?, top_n?=5 (<=10), "
        "size?=50 (<=200)) -- every event holding the value in any role field: total, first and last seen, "
        "matched as, counterparts, timeline, newest events, related cases"
    )
    display_keys: ClassVar[tuple[str, ...]] = (
        "value", "kind", "role", "record_kind", "window", "time_from", "time_to", "source_id", "all_sources",
        "top_n", "size",
    )

    def display_params(self, inp: dict[str, Any]) -> dict[str, Any]:
        params = dict(inp) if isinstance(inp, dict) else {}
        if isinstance(params.get("window"), dict):
            params["window"] = "..".join(str(v) for v in params["window"].values())[:80]
        return super().display_params(params)

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        args, error = parse_input(InvestigateEntityInput, inp)
        if error is not None:
            return error
        match = validate_entity(args.kind, args.value, args.role or "any")
        if isinstance(match, str):
            return ToolOutcome.failure(match)
        window = entity_window(ctx, args, match)
        if isinstance(window, str):
            return ToolOutcome.failure(window)
        plan = await plan_sources(ctx, args.source_id, args.all_sources)
        if isinstance(plan, ToolOutcome):
            return plan
        try:
            # Round 20 (LOGS SPEC 4.8): a source with no records of the asked kind is never read.
            answered_kind = await plan_record_kinds(ctx, plan, args.record_kind, window)
            if answered_kind is not None:
                return answered_kind
            reads = 1 if plan.mode == "single" else len(plan.targets)
            refused = claim_log_reads(reads)
            if refused is not None:
                return refused
            profiles = await self._profiles(ctx, args, match, window, plan)
            widened: str | None = None
            earlier: list[dict[str, Any]] = []
            answered = [p for p in profiles if p.status == "ok"]
            if (may_widen(window, match) and answered and len(answered) == len(profiles)
                    and sum(int(p.total or 0) + len(p.rows) for p in answered) == 0
                    and all(p.total_exact for p in answered)):
                if claim_log_reads(reads) is None:
                    wide = resolve_window(ctx, window=ENTITY_WIDE_WINDOW)
                    if not isinstance(wide, str):
                        # The narrow reads stay audited beside the wide ones (#2).
                        earlier = _profile_reads(profiles, window)
                        widened, window = widened_note(window, wide), wide
                        profiles = await self._profiles(ctx, args, match, window, plan)
                else:
                    plan.notes.append("not widened to the last 30 days: the per-question read limit is reached")
            related = await self._related(ctx, match)
            return self._outcome(ctx, args, match, window, plan, profiles, related, widened, earlier=earlier)
        finally:
            await _close(plan)

    # -- reading ------------------------------------------------------------- #
    async def _profiles(self, ctx: ChatToolContext, args: InvestigateEntityInput, match: EntityMatch,
                        window: Window, plan: _Plan) -> list[_Profile]:
        if plan.mode == "single":
            source_id = plan.source_id or getattr(plan.connector, "connector_id", None)
            sink: dict[str, dict[str, Any]] = {}
            try:
                async with scoped_read(source_id, plan.name, window, metered=connector_metered(plan.connector),
                                       announce_id=getattr(plan.connector, "connector_id", None) or source_id,
                                       sink=sink, announces=connector_announces(plan.connector)):
                    try:
                        profile = await self._connector_profile(ctx, plan.connector, plan.name, args, match,
                                                                window)
                    except (SourceBusy, AuditWriteFailed):
                        raise
                    except Exception as exc:  # noqa: BLE001 (a failed source, stated and audited)
                        logger.warning("investigate_entity read failed on %s: %s", plan.name, exc)
                        profile = _Profile(name=plan.name, status="error")
            except (SourceBusy, AuditWriteFailed) as exc:
                profile = _refused_profile(plan.name, exc)
            profile.source_id = source_id
            profile.sent = sink.get(str(source_id))
            _mark_unsearchable(profile, match)
            return [profile]
        timeout = _aggregate_source_timeout(ctx)
        sent_reads: dict[str, dict[str, Any]] = {}

        async def one(target: BrowseTarget) -> _Profile:
            if target.mode == "search" and ctx.source_resolver is not None:
                resolved = await resolve_source(ctx, target.source_id)
                if resolved is not None:
                    conn, _name, closer = resolved
                    try:
                        if compiles_rule_identity(conn) and callable(getattr(conn, "aggregate", None)):
                            profile = await self._connector_profile(ctx, conn, target.source_name, args, match,
                                                                    window)
                            profile.source_id = target.source_id
                            return profile
                    finally:
                        if closer is not None:
                            try:
                                await _maybe_await(closer())
                            except Exception:  # noqa: BLE001
                                pass
            return await self._target_profile(ctx, target, args, match, window)

        async def started(target: BrowseTarget) -> _Profile:
            # Begun before the send, so a source that never answers is audited too; the read
            # record and its permit (Round 20) are opened before the source's own timer.
            async with scoped_read(target.source_id, target.source_name, window, metered=target.metered,
                                   sink=sent_reads, announces=target.announces):
                return await asyncio.wait_for(one(target), timeout=timeout)

        async def guarded(target: BrowseTarget) -> _Profile:
            try:
                return await started(target)
            except (SourceBusy, AuditWriteFailed) as exc:
                refused = _refused_profile(target.source_name, exc)
                refused.source_id, refused.mode = target.source_id, target.mode
                return refused
            except asyncio.TimeoutError:
                return _Profile(name=target.source_name, source_id=target.source_id, status="timeout",
                                mode=target.mode)
            except Exception as exc:  # noqa: BLE001 (partial success, #11)
                logger.warning("investigate_entity read failed for %s: %s", target.source_id, exc)
                return _Profile(name=target.source_name, source_id=target.source_id, status="error",
                                mode=target.mode)

        with capture_renderings() as captured:
            profiles = list(await asyncio.gather(*(guarded(t) for t in plan.targets)))
        for profile in profiles:
            held = captured.get(str(profile.source_id or ""))
            if profile.rendering is None and held is not None:
                profile.rendering = held.get("rendering")
            profile.sent = sent_reads.get(str(profile.source_id or ""))
            _mark_unsearchable(profile, match)
        return profiles

    async def _connector_profile(self, ctx: ChatToolContext, conn: Any, name: str, args: InvestigateEntityInput,
                                 match: EntityMatch, window: Window) -> _Profile:
        """One connector's profile: natively (one aggregate plus one table search) when
        it compiles the entity, else its newest events matched here."""
        sargs = args.as_search()
        interval = auto_interval(window)
        prefs = _effective(conn, ctx.prefs)
        fields = _entity_fields_of(conn, prefs, match)
        overlay_of = getattr(conn, "aggregate_overlay", None)
        overlay = overlay_of() if callable(overlay_of) else None
        source_id = getattr(conn, "connector_id", None)
        native = compiles_rule_identity(conn) and callable(getattr(conn, "aggregate", None))
        agg = None
        kinds = None
        if native:
            from ...connectors.elastic import LogFilterQuery

            index_any = await kind_index_any(ctx, conn, sargs, window)
            # Round 20 (LOGS SPEC 4.8): a mixed source's profile counts its records by kind in
            # the same aggregate (no extra request).
            kinds = await kinds_for_group(ctx, conn, (RECORD_KIND_FIELD,), window)
            groups = list(_PROFILE_GROUPS)
            if kinds is not None and len(kinds.kinds()) > 1 and args.record_kind is None:
                groups.append(RECORD_KIND_FIELD)
            query = LogFilterQuery(entity_any=match, time_from=window.time_from, time_to=window.time_to, size=0,
                                   timeout_ms=aggregate_timeout_ms(ctx), index_any=index_any)
            try:
                agg = await conn.aggregate(ctx.prefs, query, groups, interval, args.top_n,
                                           time_zone=window.tz, bounds=True, record_kind_indices=kinds)
            except TypeError:
                agg = await conn.aggregate(ctx.prefs, query, list(_PROFILE_GROUPS), interval, args.top_n)
            except (SourceBusy, AuditWriteFailed):
                raise
            except Exception as exc:  # noqa: BLE001 (the sample path stands in)
                logger.info("entity aggregate on %s failed: %s", name, exc)
                agg = None
        searched = await _rule_search(ctx, conn, sargs, window, size=args.size if agg is not None else _SAMPLE_SCAN,
                                      name=name, match=match, timeout_ms=search_timeout_ms(ctx))
        rows = [event_row(ev, name, match=match, fields=fields, source_id=source_id, overlay=overlay,
                          message_field=getattr(prefs, "message_field", None), simulated=is_simulator(conn))
                for ev in searched.events]
        if agg is not None:
            profile = _profile_from_aggregate(name, agg)
            split = agg.groups.get(RECORD_KIND_FIELD) if isinstance(getattr(agg, "groups", None), dict) else None
            if split:
                profile.record_kinds = {b.key: int(b.count) for b in split}
                profile.record_kinds_basis = "exact"
            elif args.record_kind is not None:
                profile.record_kinds, profile.record_kinds_basis = {args.record_kind: profile.total or 0}, "exact"
            elif kinds is not None and kinds.single_kind() is not None and kinds.fetched_at_ms:
                profile.record_kinds = {kinds.single_kind(): profile.total or 0}
                profile.record_kinds_basis = "exact"
        else:
            profile = _profile_from_rows(name, rows, searched.total, searched.total_exact, window, interval,
                                         args.top_n)
            profile.rendering = searched.result.rendering
            profile.native = native
        if profile.record_kinds is None and rows:
            counted = Counter(str(r.get("record_kind") or "undeclared") for r in rows)
            profile.record_kinds, profile.record_kinds_basis = dict(counted), "rows"
        profile.rows = rows[: args.size]
        return profile

    async def _target_profile(self, ctx: ChatToolContext, target: BrowseTarget, args: InvestigateEntityInput,
                              match: EntityMatch, window: Window) -> _Profile:
        """A source read through its browse reader (a push ring, a Demo adapter): its
        newest events in the window that hold the entity, stated as a sample."""
        sargs = args.as_search()
        raw_rows, total, exact = await _target_read(target, sargs, window, size=_SAMPLE_SCAN, match=match,
                                                    timeout_ms=search_timeout_ms(ctx))
        for raw in raw_rows:
            # The provenance the fan-out wrapper stamps on every row (``log_rows.fan_out``):
            # this read bypasses it, and the row's Source cell and its View event
            # reference come from it.
            raw["source_id"], raw["source_name"] = target.source_id, target.source_name
        rows = [browse_row(r, match=match) for r in raw_rows]
        if target.mode == "buffer":
            rows = [r for r in rows if _matches_buffer(r, sargs, window, match=None if target.filtered else match)]
            total, exact = None, False
        profile = _profile_from_rows(target.source_name, rows, total, exact, window, auto_interval(window),
                                     args.top_n, mode=target.mode)
        profile.source_id = target.source_id
        profile.rows = rows[: args.size]
        return profile

    async def _related(self, ctx: ChatToolContext, match: EntityMatch) -> dict[str, Any]:
        """The cases about this exact value (the case store, never a log read), when the
        caller may read cases."""
        if ctx.cases is None:
            return {"available": False, "reason": "no case store"}
        if not ctx.has("cases", "read"):
            return {"available": False, "reason": "reading cases needs cases:read"}
        try:
            page, count, exact = await ctx.cases.list_window(entity_value=match.value, limit=_RELATED_CASES)
        except Exception as exc:  # noqa: BLE001 (the log profile still stands)
            logger.info("investigate_entity related cases failed: %s", exc)
            return {"available": False, "reason": "the case store did not answer"}
        return {"available": True, "cases": list(page), "count": int(count), "exact": bool(exact)}

    # -- the answer ---------------------------------------------------------- #
    def _outcome(self, ctx: ChatToolContext, args: InvestigateEntityInput, match: EntityMatch, window: Window,
                 plan: _Plan, profiles: list[_Profile], related: dict[str, Any], widened: str | None, *,
                 earlier: list[dict[str, Any]] | None = None) -> ToolOutcome:
        answered = [p for p in profiles if p.status == "ok"]
        # One audited read per source per window read (#2): the narrow reads of a
        # widened call first, then this window's, answered or not.
        reads = list(earlier or []) + (mark_widened(_profile_reads(profiles, window)) if widened
                                       else _profile_reads(profiles, window))
        if not answered:
            reasons = sorted({p.reason for p in profiles if p.reason})
            failed = ToolOutcome.failure(
                f"Not searched: {reasons[0]}"
                if len(reasons) == 1 and all(p.status == "not_searchable" for p in profiles)
                else "No log source answered the investigation")
            failed.reads = reads
            return failed
        rows = sorted((r for p in answered for r in p.rows), key=lambda r: r.get("ts") or "", reverse=True)
        rows = rows[: args.size]
        total_known = all(p.total is not None and p.total_exact for p in answered)
        total = sum(max(int(p.total), len(p.rows)) if p.total is not None else len(p.rows) for p in answered)
        all_exact = all(p.exact for p in answered)
        basis = "exact" if all_exact else "newest_n"
        # Round 18: first seen only from a read that counted every matching event (an
        # aggregate's min, or a read that held the whole window); never from a sample.
        seen = seen_bounds([(p.first_seen, p.last_seen, p.exact) for p in answered], window)
        first_seen, last_seen = seen.get("first_seen"), seen.get("last_seen")
        groups: dict[str, Counter] = {g: Counter() for g in _PROFILE_GROUPS}
        for p in answered:
            for g in _PROFILE_GROUPS:
                groups[g].update(p.groups.get(g, Counter()))
        # Counterparts are the OTHER values in the matching events: the entity itself
        # (or an address its network covers) is left out of the groups of its own kind,
        # which "Matched as" already counts.
        for g in _OWN_KIND_GROUPS.get(match.kind, ()):
            for key in [k for k in groups[g] if value_matches(match, k)]:
                del groups[g][key]
        # A counterpart no answering source has values for, with the sources' own reason
        # (not in the source, or a field it records that no matching event holds).
        unavailable = {g: unavailable_text([p.unavailable.get(g) or (_NO_VALUE if p.exact else _NO_VALUE_READ)
                                            for p in answered])
                       for g in _PROFILE_GROUPS
                       if all(g in p.unavailable or not p.groups.get(g) for p in answered)}
        roles = groups[MATCHED_AS_FIELD]
        interval = auto_interval(window)
        observed: Counter = Counter()
        by_role: dict[str, Counter] = {}
        for p in answered:
            observed.update(p.over_time)
            for label, counts in p.by_role.items():
                by_role.setdefault(label, Counter()).update(counts)
        axis = bucket_axis(window, interval, list(observed))
        event_refs = [r.get("_event_ref") for r in rows]
        multi = plan.mode == "fanout" and len(profiles) > 1

        # What the model reads: aggregates, at most five rows of nine identity keys (#7).
        sample = [_public_row(r, entity=True) for r in rows[:_SAMPLE_ROWS]]
        _strip_private(rows)
        top = {g: [{"value": text(k, 200), "count": v}
                   for k, v in sorted(groups[g].items(), key=lambda kv: (-kv[1], kv[0]))[: args.top_n]]
               for g in COUNTERPARTS if g not in unavailable and groups[g]}
        observation: dict[str, Any] = {
            "entity": entity_observation(match),
            "window": window.label,
            "window_clamped_to_request": window.clamped,
            "total": total,
            "total_is_lower_bound": not total_known,
            "basis": basis,
            "first_seen": first_seen,
            "last_seen": last_seen,
            "first_last_seen_within": window.label,
            **({"first_seen_note": seen["first_seen_note"]} if seen.get("first_seen_note") else {}),
            "matched_as": {LABEL_WORDS.get(k, k): v for k, v in roles.most_common()},
            "matched_as_note": ("one record can hold the value in more than one role, so these counts overlap "
                                "and do not add up to the total"),
            "top": top,
            "returned": len(rows),
            "sample_rows": sample,
            "sources": [
                {**entity_source_entry(p.name, p.rendering, native=p.native, match=match),
                 "status": p.status, "mode": p.mode,
                 "basis": "exact" if p.exact else ("newest_n" if p.status == "ok" else None),
                 "total": p.total if p.status == "ok" else None,
                 "total_is_lower_bound": p.status == "ok" and p.total is not None and not p.total_exact,
                 **({"reason": p.reason} if p.reason else {}),
                 **({"record_kinds": p.record_kinds, "record_kinds_basis": p.record_kinds_basis}
                    if p.status == "ok" and p.record_kinds else {})}
                for p in profiles
            ] + [dict(e) for e in plan.kind_skipped],
        }
        kind_total: Counter = Counter()
        kind_exact = True
        for p in answered:
            if p.record_kinds:
                kind_total.update(p.record_kinds)
                kind_exact = kind_exact and p.record_kinds_basis == "exact"
            elif p.total:
                # A source that found records but counted none by kind: the counts by kind
                # cover less than the total, so they are not exact.
                kind_exact = False
        if kind_total:
            observation["record_kinds"] = {k: kind_total[k] for k in RECORD_KIND_WORDS if kind_total.get(k)}
            observation["record_kinds_basis"] = "exact" if kind_exact else "rows"
            observation["record_kinds_sentence"] = kinds_sentence(observation["record_kinds"])
        if args.record_kind is not None:
            observation["record_kind"] = args.record_kind
        if unavailable:
            observation["not_available"] = {g: r for g, r in unavailable.items() if g != MATCHED_AS_FIELD}
        if widened:
            observation["widened"] = widened
        if related.get("available"):
            cases = related.get("cases") or []
            observation["related_cases"] = {
                "count": related.get("count", len(cases)),
                "case_numbers": [text(getattr(c, "case_number", None) or getattr(c, "case_id", ""), 64)
                                 for c in cases[:_RELATED_CASES]],
            }
        else:
            observation["related_cases"] = {"available": False, "reason": related.get("reason")}
        if plan.notes:
            observation["notes"] = list(plan.notes)
        if total == 0 and not widened and window.source != "default":
            observation["suggestions"] = [{"label": "Last 30 days", "tool": self.name,
                                           "input": {"value": match.value, "kind": match.kind,
                                                     "window": ENTITY_WIDE_WINDOW}}]

        artifacts: list[Artifact] = []
        # Round 20 (CHATUI Q9, decided): the profile counts records of every kind, so its count is
        # "Records" and its table "Matching records" in every case (alerts are never called events).
        facts = [{"label": "Window", "value": window.label}]
        if seen.get("first_seen_note") and last_seen:
            facts.append({"label": "First seen", "value": "not known (sources read from their newest records)"})
        if roles:
            facts.append({"label": "Matched as",
                          "value": ", ".join(f"{LABEL_WORDS.get(k, k)} {fmt_int(v)}" for k, v in roles.most_common())})
        artifacts.append(Artifact(
            id="a1", kind="entity", title="Entity", title_trusted=True,
            data={"entity": {"kind": match.kind, "value": match.value},
                  "counts": [kpi("events", "Records", total, context=window.label, bound=not total_known),
                             kpi("sources", "Sources answered", len(answered), context=f"of {len(profiles)}")],
                  "first_seen": first_seen, "last_seen": last_seen, "facts": facts},
            provenance="source", untrusted_labels=True, basis=basis, window=window.label,
        ))
        if roles:
            pairs = roles.most_common()
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="categories", title=GROUP_TITLES[MATCHED_AS_FIELD],
                title_trusted=True,
                data={"labels": [LABEL_WORDS.get(k, k) for k, _v in pairs], "values": [v for _k, v in pairs],
                      "unit": "count", "dimension": "Matched as", "other": 0, "overlapping": True},
                provenance="source", basis=basis, window=window.label,
            ))
        # Round 20 (CHATUI review X6, R20-D4): what the profile counted, in one plural noun, for the
        # titles that name it ("Records by outcome", the role timeline) and the step summary: a kind
        # filter's own noun, else the one kind every matching record is of when the counts by kind
        # cover the whole total, else "records" (alerts and event logs alike, or a feed that
        # declares no role).
        noun = observation_noun(observation)
        for g in COUNTERPARTS:
            if g in unavailable or not groups[g]:
                continue
            pairs = sorted(groups[g].items(), key=lambda kv: (-kv[1], kv[0]))
            kept = pairs[: args.top_n]
            rest = sum(v for _k, v in pairs[args.top_n:])
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="categories", title=group_title(g, noun), title_trusted=True,
                data={"labels": [visible_text(k, 200) or "(empty)" for k, _v in kept], "values": [v for _k, v in kept],
                      "unit": "count", "dimension": _DIMENSIONS.get(g, g), "other": rest},
                provenance="source", untrusted_labels=True,
                basis="sample" if (len(answered) > 1 and rest) else basis, truncated=rest > 0, window=window.label,
            ))
        kinds = observation.get("record_kinds") or {}
        if args.record_kind is None and sum(1 for v in kinds.values() if v) > 1:
            # Round 20 (CHATUI request 5): the counts by kind the profile computed, as the same
            # "Records by kind" block log_stats draws, when the records hold more than one kind.
            # After the counterparts, so their order among the categories blocks is unchanged.
            counted = sum(int(v) for v in kinds.values() if isinstance(v, int))
            covers = total_known and counted == total
            kind_exact = observation.get("record_kinds_basis") == "exact" and covers
            # When the counts by kind cover fewer records than the Records figure beside them,
            # the caption says how many they cover, so the two never read as one total that
            # does not add up (review LOGS2-X10).
            caption = (None if covers else
                       f"Counted in {fmt_int(counted)} of the {fmt_int(total)} records" if total_known else
                       f"Counted in {fmt_int(counted)} of at least {fmt_int(total)} records")
            by_kind = record_kind_categories(
                kinds, artifact_id=f"a{len(artifacts) + 1}", basis="exact" if kind_exact else "sample",
                window=window.label, basis_caption=caption)
            if by_kind is not None:
                artifacts.append(by_kind)
        if len(axis) >= 2 and by_role:
            ranked = [label for label, _n in roles.most_common(_TIMELINE_ROLES) if label in by_role]
            series = [{"key": label, "label": LABEL_WORDS.get(label, label),
                       "values": [int(by_role[label].get(t, 0)) for t in axis]} for label in ranked]
            if series:
                artifacts.append(Artifact(
                    id=f"a{len(artifacts) + 1}", kind="series", title=f"{noun.capitalize()} over time by role", title_trusted=True,
                    data={"x": axis, "unit": "count", "bucket": interval, "series": series,
                          "last_in_progress": window.time_to == "now", "overlapping": True, "rebin": False},
                    provenance="source", basis=basis, window=window.label,
                ))
        columns = event_columns(multi=multi, entity=True)
        keys = [c["key"] for c in columns]
        table: dict[str, Any] = {"columns": columns, "rows": [[table_cell(r, k) for k in keys] for r in rows]}
        if any(ref is not None for ref in event_refs):
            table["event_refs"] = event_refs
        complete = total_known and total == len(rows)
        artifacts.append(Artifact(
            id=f"a{len(artifacts) + 1}", kind="table", title="Matching records", title_trusted=True, data=table,
            provenance="source", untrusted_labels=True, basis="exact" if complete else "newest_n",
            total=total if total_known else None, truncated=not complete, window=window.label,
        ))
        current = reads[len(earlier or []):]
        for p, read in zip(profiles, current):
            # A source that matched the value in its newest events ran no query holding
            # it: no Copy query block (its source line says so).
            if p.status == "ok" and p.rendering is not None and shows_query(p.rendering, match):
                artifacts.append(query_artifact(f"a{len(artifacts) + 1}", read, p.rendering, window,
                                                record_kind=args.record_kind))
        if related.get("available") and related.get("cases"):
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="case_list", title="Related cases", title_trusted=True,
                data={"items": [case_list_item(c, ctx.prefs) for c in related["cases"][:_RELATED_CASES]]},
                provenance="code", total=int(related.get("count") or 0),
                truncated=int(related.get("count") or 0) > len(related["cases"][:_RELATED_CASES]),
            ))

        where = f"across {len(answered)} of {len(profiles)} sources" if plan.mode == "fanout" else "in 1 source"
        summary = (f"{count_phrase(total, noun, exact=total_known)} matched {ENTITY_WORDS[match.kind]} {where} "
                   f"({window.label})")
        if widened:
            summary += "; widened from the last 7 days"
        coverage_parts = []
        if not all_exact:
            coverage_parts.append("some sources were sampled from their newest records")
        if len(profiles) > 1 or profiles[0].status != "ok":
            coverage_parts.append(f"{len(answered)} of {len(profiles)} sources answered")
        return ToolOutcome(
            ok=True, summary=summary, untrusted_params={"value": match.value},
            observation=observation, artifacts=artifacts,
            query=current[0]["query"] if len(current) == 1 else None,
            rows=len(rows), basis=basis, coverage="; ".join(coverage_parts) or None,
            sources=[p.name for p in profiles], reads=reads,
        )


def _profile_reads(profiles: list[_Profile], window: Window) -> list[dict[str, Any]]:
    """One audited read per source of one window, answered or not (#2)."""
    return [read_record(p.source_id, p.name, p.rendering, p.total, p.exact and p.total_exact,
                        window=window, status=p.status, sent=p.sent)
            for p in profiles]


def _mark_unsearchable(profile: _Profile, match: EntityMatch) -> None:
    """A source whose native clause could search no field for the entity is left out of
    the profile with its reason: its zero is "no data", not "no hits"."""
    if profile.status != "ok" or not profile.native:
        return
    reason = entity_unsearchable(profile.rendering, match)
    if reason:
        profile.status, profile.reason = "not_searchable", reason


#: A counterpart with no value: in every matching event (an exact read), or in the
#: events a sampled source read (the reasons ``logs.unavailable_text`` words).
_NO_VALUE = "no value in any matching event"
_NO_VALUE_READ = "no value in the sampled events"


_DIMENSIONS: dict[str, str] = {
    "dest_ip": "Destination IP", "src_ip_any": "Source IP", "dest_port": "Destination port", "user": "User",
    "host": "Host", "domain": "Domain", "url_path": "URL path", "process": "Process", "outcome": "Outcome",
    "action": "Action", "rule": "Rule",
}


# --------------------------------------------------------------------------- #
# log_fields
# --------------------------------------------------------------------------- #
FieldType = Literal["ip", "keyword", "text", "number", "date", "boolean", "mixed", "other"]
_MAX_FIELDS = 200
_MAX_OBSERVED_FIELDS = 60
_MAX_EXISTS = 20


class LogFieldsInput(ToolInput):
    source_id: str | None = Field(default=None, max_length=128)
    all_sources: bool | None = None
    contains: str | None = Field(default=None, max_length=64)
    type: FieldType | None = None
    exists: bool = False
    window: str | dict[str, Any] | None = None
    time_from: str | None = Field(default=None, max_length=40)
    time_to: str | None = Field(default=None, max_length=40)
    limit: int = Field(default=100, ge=1, le=_MAX_FIELDS)

    @field_validator("source_id", "contains", "time_from", "time_to", "type", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        return none_if_blank(value)

    @field_validator("window", mode="before")
    @classmethod
    def _window(cls, value: Any) -> Any:
        return window_input(value)

    @field_validator("all_sources", "exists", mode="before")
    @classmethod
    def _blank_scalar(cls, value: Any) -> Any:
        value = none_if_blank(value)
        return False if value is None else value


def _family_of(value: Any) -> str:
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    return "keyword"


@dataclass
class _Fields:
    name: str
    source_id: str | None = None
    status: str = "ok"
    basis: str = "mapping"                 # mapping | sample
    listed: list[dict[str, Any]] = field(default_factory=list)
    total_fields: int = 0
    events: int | None = None
    presence_complete: bool = True
    #: What this source read, for the audit (Round 18): its field capabilities request
    #: and, with ``exists``, the counted fields and window; or the sampled search.
    rendering: Any = None
    sent: dict[str, Any] | None = None


class LogFieldsTool(ChatTool):
    name: ClassVar[str] = "log_fields"
    label: ClassVar[str] = "Listed log fields"
    running_label: ClassVar[str] = "Listing log fields"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "Connected log sources"
    signature: ClassVar[str] = (
        "log_fields(source_id?, all_sources?, contains?, type?=ip|keyword|text|number|date|boolean|mixed|other, "
        "exists?, window? (default 7 days), limit?=100 (<=200)) -- a source's fields and types; exists adds the "
        "events holding each (<=20): tells no data from no hits"
    )
    display_keys: ClassVar[tuple[str, ...]] = (
        "source_id", "all_sources", "contains", "type", "exists", "window", "time_from", "time_to", "limit",
    )

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        args, error = parse_input(LogFieldsInput, inp)
        if error is not None:
            return error
        window = resolve_window(ctx, window=args.window, time_from=args.time_from, time_to=args.time_to,
                                default="now-7d")
        if isinstance(window, str):
            return ToolOutcome.failure(window)
        plan = await plan_sources(ctx, args.source_id, args.all_sources)
        if isinstance(plan, ToolOutcome):
            return plan
        reads = 1 if plan.mode == "single" else len(plan.targets)
        try:
            refused = claim_log_reads(reads)
            if refused is not None:
                return refused
            if plan.mode == "single":
                source_id = plan.source_id or getattr(plan.connector, "connector_id", None)
                sink: dict[str, dict[str, Any]] = {}
                try:
                    async with scoped_read(source_id, plan.name, window,
                                           metered=connector_metered(plan.connector),
                                           announce_id=getattr(plan.connector, "connector_id", None) or source_id,
                                           sink=sink, announces=connector_announces(plan.connector)):
                        try:
                            one = await self._connector_fields(ctx, plan.connector, plan.name, args, window)
                        except (SourceBusy, AuditWriteFailed):
                            raise
                        except Exception as exc:  # noqa: BLE001 (a failed source, stated and audited)
                            logger.warning("log_fields read failed on %s: %s", plan.name, exc)
                            one = _Fields(name=plan.name, status="error")
                except (SourceBusy, AuditWriteFailed) as exc:
                    one = _Fields(name=plan.name, status=refusal_status(exc) or "error")
                one.source_id, one.sent = source_id, sink.get(str(source_id))
                listed = [one]
            else:
                listed = await self._fanout(ctx, plan, args, window)
        finally:
            await _close(plan)
        return self._outcome(args, window, plan, listed)

    async def _connector_fields(self, ctx: ChatToolContext, conn: Any, name: str, args: LogFieldsInput,
                                window: Window) -> _Fields:
        reader = getattr(conn, "field_capabilities", None)
        if not callable(reader):
            rows = []
            try:
                result = await conn.search(ctx.prefs, StructuredQuery(
                    time_from=window.time_from, time_to=window.time_to, size=_SAMPLE_SCAN,
                    timeout_ms=search_timeout_ms(ctx)))
                rows = [{"_raw": getattr(ev, "source", None) or {}} for ev in result.events]
            except Exception as exc:  # noqa: BLE001
                logger.info("log_fields sample on %s failed: %s", name, exc)
                return _Fields(name=name, status="error")
            sampled = self._sampled(name, rows, args)
            sampled.rendering = getattr(result, "rendering", None)
            return sampled
        data_view = getattr(_effective(conn, ctx.prefs), "data_view_pattern", None) or "*"
        caps_request = QueryRendering(query=f"GET {data_view}/_field_caps?fields=*", language="dsl")
        caps = await reader(ctx.prefs, None)
        if caps is None:
            return _Fields(name=name, status="error", rendering=caps_request)
        entries = []
        for path, cap in sorted(caps.items()):
            parent = path.rsplit(".", 1)[0] if path.endswith(".keyword") else None
            if parent is not None and parent in caps:
                continue  # a text field's exact-value twin is reported on its parent
            family = cap.family
            if args.type is not None and family != args.type:
                continue
            if args.contains and args.contains.lower() not in path.lower():
                continue
            entries.append({"field": path, "type": family, "searchable": cap.searchable,
                            "aggregatable": cap.aggregatable or f"{path}.keyword" in caps})
        out = _Fields(name=name, listed=entries[: args.limit], total_fields=len(entries), rendering=caps_request)
        if args.exists and out.listed:
            presence = getattr(conn, "field_presence", None)
            if callable(presence):
                names = [e["field"] for e in out.listed[:_MAX_EXISTS]]
                # The audited read names the counted fields and the window too (one
                # ``size: 0`` search with one ``exists`` bucket per field).
                out.rendering = QueryRendering(
                    query=text(f"{caps_request.query}\nGET {data_view}/_search size 0, {window.label}: events "
                               f"with a value in {', '.join(names)}", QUERY_TEXT_CHARS),
                    language="dsl")
                held = await presence(ctx.prefs, StructuredQuery(time_from=window.time_from, time_to=window.time_to,
                                                                 size=0, timeout_ms=aggregate_timeout_ms(ctx)), names)
                if held is not None:
                    total, counts, complete = held
                    out.events, out.presence_complete = total, complete
                    for entry in out.listed:
                        if entry["field"] in counts:
                            entry["events_with_value"] = counts[entry["field"]]
        return out

    def _sampled(self, name: str, rows: list[dict[str, Any]], args: LogFieldsInput) -> _Fields:
        """Fields seen in the newest events of a source with no mapping to read."""
        from ...es.fake import _flatten

        seen: dict[str, Counter] = {}
        present: Counter = Counter()
        for row in rows:
            doc = row.get("_raw") if isinstance(row.get("_raw"), dict) else {}
            paths = set()
            for path, value in _flatten(doc):
                seen.setdefault(path, Counter())[_family_of(value)] += 1
                paths.add(path)
            present.update(paths)
        entries = []
        for path in sorted(seen):
            families = seen[path]
            family = next(iter(families)) if len(families) == 1 else "mixed"
            if args.type is not None and family != args.type:
                continue
            if args.contains and args.contains.lower() not in path.lower():
                continue
            entry: dict[str, Any] = {"field": path, "type": family, "searchable": None, "aggregatable": None}
            if args.exists:
                entry["events_with_value"] = present[path]
            entries.append(entry)
        return _Fields(name=name, basis="sample", listed=entries[: args.limit], total_fields=len(entries),
                       events=len(rows) if args.exists else None, presence_complete=False)

    async def _fanout(self, ctx: ChatToolContext, plan: _Plan, args: LogFieldsInput, window: Window) -> list[_Fields]:
        async def one(target: BrowseTarget) -> _Fields:
            if target.mode == "search" and ctx.source_resolver is not None:
                resolved = await resolve_source(ctx, target.source_id)
                if resolved is not None:
                    conn, _name, closer = resolved
                    try:
                        if callable(getattr(conn, "field_capabilities", None)):
                            out = await self._connector_fields(ctx, conn, target.source_name, args, window)
                            out.source_id = target.source_id
                            return out
                    finally:
                        if closer is not None:
                            try:
                                await _maybe_await(closer())
                            except Exception:  # noqa: BLE001
                                pass
            rows, _total = await target.read(StructuredQuery(time_from=window.time_from, time_to=window.time_to,
                                                             size=_SAMPLE_SCAN, timeout_ms=search_timeout_ms(ctx)))
            out = self._sampled(target.source_name, rows, args)
            out.source_id = target.source_id
            return out

        sent: dict[str, dict[str, Any]] = {}

        async def started(target: BrowseTarget) -> _Fields:
            # Begun before the send, so a source that never answers is audited too (Round 20:
            # with its permit, before the source's own timer).
            async with scoped_read(target.source_id, target.source_name, window, metered=target.metered,
                                   sink=sent, announces=target.announces):
                return await asyncio.wait_for(one(target), timeout=_aggregate_source_timeout(ctx))

        async def guarded(target: BrowseTarget) -> _Fields:
            try:
                return await started(target)
            except (SourceBusy, AuditWriteFailed) as exc:
                return _Fields(name=target.source_name, source_id=target.source_id,
                               status=refusal_status(exc) or "error")
            except asyncio.TimeoutError:
                return _Fields(name=target.source_name, source_id=target.source_id, status="timeout")
            except Exception as exc:  # noqa: BLE001
                logger.warning("log_fields read failed for %s: %s", target.source_id, exc)
                return _Fields(name=target.source_name, source_id=target.source_id, status="error")

        listed = list(await asyncio.gather(*(guarded(t) for t in plan.targets)))
        for item in listed:
            item.sent = sent.get(str(item.source_id or ""))
        return listed

    def _outcome(self, args: LogFieldsInput, window: Window, plan: _Plan, listed: list[_Fields]) -> ToolOutcome:
        answered = [f for f in listed if f.status == "ok"]
        # One audited read per source, answered or not, naming what it read (#2).
        reads = [read_record(f.source_id, f.name, f.rendering, None, f.basis == "mapping", window=window,
                             status=f.status, sent=f.sent) for f in listed]
        if not answered:
            failed = ToolOutcome.failure("No log source answered the field read")
            failed.reads = reads
            return failed
        multi = len(listed) > 1
        columns = []
        if multi:
            columns.append(column("source", "Source", untrusted=True))
        columns += [column("field", "Field", "code", untrusted=True), column("type", "Type"),
                    column("searchable", "Searchable"), column("aggregatable", "Aggregatable")]
        if args.exists:
            # Round 20 (CHATUI review X6): records of every kind, never called events.
            columns.append(column("events_with_value", "Records with a value", "number", align="right"))
        keys = [c["key"] for c in columns]
        rows = []
        for f in answered:
            for entry in f.listed:
                cells = {**entry, "source": f.name}
                rows.append([_cell(cells.get(k)) for k in keys])
        observation: dict[str, Any] = {
            "window": window.label if args.exists else None,
            "filters": {k: v for k, v in (("contains", args.contains), ("type", args.type)) if v is not None},
            "sources": [
                {"name": text(f.name, 120), "status": f.status, "basis": f.basis, "fields_total": f.total_fields,
                 "events_in_window": f.events,
                 "counts_are_lower_bounds": (not f.presence_complete) if f.events is not None else None,
                 "fields": [{k: (text(v, 200) if isinstance(v, str) else v) for k, v in e.items()}
                            for e in f.listed[:_MAX_OBSERVED_FIELDS]],
                 "fields_cut": max(0, len(f.listed) - _MAX_OBSERVED_FIELDS)}
                for f in listed
            ],
            "note": ("field names come from the logs; a field with no events in the window means no data for it "
                     "there, not that a search for a value missed"),
        }
        if plan.notes:
            observation["notes"] = list(plan.notes)
        total_fields = sum(f.total_fields for f in answered)
        artifact = Artifact(
            id="a1", kind="table", title="Fields", title_trusted=True,
            data={"columns": columns, "rows": rows[:200]}, provenance="source", untrusted_labels=True,
            basis="exact" if all(f.basis == "mapping" for f in answered) else "sample",
            total=total_fields, truncated=len(rows) > 200 or any(f.total_fields > len(f.listed) for f in answered),
            window=window.label if args.exists else None,
        )
        where = f"in {len(answered)} of {len(listed)} sources" if multi else "in 1 source"
        summary = f"{fmt_int(total_fields)} fields {where}"
        if args.exists:
            summary += f" with record counts ({window.label})"
        return ToolOutcome(ok=True, summary=summary, observation=observation, artifacts=[artifact],
                           untrusted_params={k: str(v) for k, v in (("contains", args.contains),) if v},
                           rows=len(rows), basis=artifact.basis, sources=[f.name for f in listed], reads=reads)


__all__ = [
    "COUNTERPARTS",
    "InvestigateEntityInput",
    "InvestigateEntityTool",
    "LogFieldsInput",
    "LogFieldsTool",
]
