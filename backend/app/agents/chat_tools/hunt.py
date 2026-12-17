"""Hunting tools: ``hunt_analyze``, ``run_hunt``, ``hunt_library`` and ``hunt_reports`` (Round 20,
HUNT SPEC 4.10.1, 5.5, HUNT-05, HUNT-06, HUNT-D14).

A model chooses a primitive, its fields and, optionally, filter conditions in the
restricted filter grammar (``where``, ``first``, ``then``, checked under
``FieldPolicy.MODEL``); code builds every request body (``engine/hunt_primitives.py``) and
sends it through ``ElasticConnector._send_logs`` (``engine/hunt_reader.py``). The tools read
Elasticsearch sources natively and push sources from their ring (HUNT-D37); anything else is
``not_searchable`` with the reason, never a zero.

Reads (HUNT-D2, LOGS-D7): one primitive call against one source is one read. Each read is
claimed on the question's read cap (``claim_log_reads``), opened with LOGS' ``scoped_read``
(the read record and the limiter permit under chat's class), and its ``ES_QUERY`` row is
written by chat's ``before_send`` callback before its first request; the end-of-call row
names the same ``read_id`` (``ToolOutcome.reads``).

Record kinds (HUNT-D3, R20-D4): ``hunt_analyze`` reads any kind by default and says which;
``run_hunt`` reads the hunt's own kind (``auto``) on the sources that declare it and, only
when none does, the records whose feed declares no role, labelled so.

What a model sees (#7, #9): counts, the top candidates and at most five sample rows, every
value inside the fenced observation. The tables are ``source`` provenance, so a value found
in logs never becomes evidence a third-party lookup may send (the taint rule, unchanged).
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any, ClassVar, Literal

from pydantic import Field, field_validator

from ...connectors import filter_grammar as fg
from ...connectors.base import AuditWriteFailed
from ...engine import hunt_primitives as hp
from ...engine.hunt_grammar import CheckedConditions, check_conditions
from ...engine.hunt_reader import ReadOptions, ReadResult, read_native, read_ring
from ...engine.hunt_targets import (
    EVENT_ONLY_SENTENCE,
    FALLBACK_SENTENCE,
    NO_EVENT_SOURCE_GAP,
    RING_EMPTY_WINDOW_SENTENCE,
    HuntSource,
    apply_kind,
    chat_sources,
    compile_context,
    entity_clauses,
    prepare_native,
)
from ...engine.record_kind import kinds_sentence, normalise_kind_filter
from ...engine.source_read_limiter import SourceBusy
from .base import Artifact, ChatTool, ChatToolContext, ToolOutcome
from .common import (
    ToolInput,
    Window,
    column,
    current_call,
    fmt_int,
    none_if_blank,
    parse_input,
    resolve_window,
    text,
    window_input,
)
from .logs import claim_log_reads, query_artifact, read_record, scoped_read

logger = logging.getLogger("tlsoc.agents.chat_tools.hunt")

#: The fields a hunt may group by, count or pair (the model field list less the time).
HUNT_FIELDS: frozenset[str] = frozenset(fg.MODEL_FIELDS - {"@timestamp"})
DEFAULT_WINDOW = "now-7d"
MAX_WINDOW_DAYS = 30
MAX_WITHIN_MINUTES = 24 * 60
OBSERVATION_CANDIDATES = 20
SAMPLE_ROWS = 5
TABLE_ROWS = 200
DEFAULT_LIMIT = 20
PRIMITIVE_NAMES: tuple[str, ...] = ("distinct", "sequence", "first_seen", "rare", "sample")
#: The primitives with a history read, which a push ring cannot answer (HUNT SPEC 4.12.4).
RING_HISTORY_PRIMITIVES: frozenset[str] = frozenset({"first_seen", "rare"})
WINDOW_TOO_LONG = f"Invalid input: a hunt reads at most {MAX_WINDOW_DAYS} days; choose a shorter window"
FIELD_LIST_HINT = "a field from the hunt field list (log_fields shows a source's fields)"


# --------------------------------------------------------------------------- #
# Shared reading
# --------------------------------------------------------------------------- #
def _duration_ms(value: Any) -> int | None:
    """``30m``, ``1h``, ``90s`` or a number of minutes as milliseconds (``None`` when not one)."""
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return int(float(value) * 60_000)
    raw = str(value).strip().lower()
    for suffix, factor in (("ms", 1), ("s", 1_000), ("m", 60_000), ("h", 3_600_000), ("d", 86_400_000)):
        if raw.endswith(suffix):
            number = raw[: -len(suffix)].strip()
            try:
                return int(float(number) * factor)
            except ValueError:
                return None
    try:
        return int(float(raw) * 60_000)
    except ValueError:
        return None


def _window_ms(window: Window) -> tuple[int, int]:
    return int(window.start.timestamp() * 1000), int(window.end.timestamp() * 1000) + 1


def _call_seed(source_id: str) -> int:
    call = current_call()
    turn = getattr(call, "turn_id", "") or "chat"
    step = getattr(call, "step", None)
    digest = hashlib.sha256(f"hunt-sample|{turn}|{step}|{source_id}".encode()).hexdigest()
    return int(digest[:8], 16) & 0x7FFFFFFF


@dataclass
class _Prepared:
    """One source ready (or not) to read: its compiled conditions and scopes."""

    source: HuntSource
    clauses: dict[str, dict[str, Any] | None] = field(default_factory=dict)
    kql: str | None = None
    matchers: dict[str, Callable[[Any], bool] | None] = field(default_factory=dict)


@dataclass
class _Plan:
    window: Window
    sources: list[HuntSource]
    prepared: list[_Prepared]
    conditions: CheckedConditions
    notes: list[str] = field(default_factory=list)
    closers: Any = None
    now_ms: int = 0
    kind: str | None = None
    fallback: bool = False

    @property
    def readable(self) -> list[_Prepared]:
        return [p for p in self.prepared if p.source.ready]


async def _plan(ctx: ChatToolContext, *, window: Window, source_id: str | None, all_sources: bool | None,
                texts: Mapping[str, Any]) -> _Plan | ToolOutcome:
    """Resolve and prepare the sources (metadata only: field capabilities and index lists),
    then check the condition texts against them. No log is read here."""
    planned = await chat_sources(ctx, source_id, all_sources)
    if isinstance(planned, ToolOutcome):
        return planned
    from_ms, to_ms = _window_ms(window)
    now_ms = to_ms
    for src in planned.sources:
        if src.mode == "native" and src.ready:
            await prepare_native(src, ctx.prefs, window_end_ms=to_ms)
        elif src.mode == "ring":
            src.prefs = ctx.prefs
    infos = [s.info() for s in planned.sources if s.ready and s.mode in ("native", "ring")]
    checked = check_conditions(texts, infos or [fg.SourceInfo("none")], now_ms)
    if isinstance(checked, str):
        await planned.close()
        failed = ToolOutcome.failure(_issue_codes(checked))
        failed.observation = {"problem": text(checked, 600)}
        return failed
    return _Plan(window=window, sources=planned.sources, prepared=[], conditions=checked, notes=list(planned.notes),
                 closers=planned, now_ms=now_ms)


def _issue_codes(sentence: str) -> str:
    """The engine line of a refused filter: the input and the problem codes only (the full
    messages go to the fenced observation)."""
    import re

    head = sentence.split(":", 2)
    name = head[1].strip() if len(head) > 1 else "where"
    codes = sorted(set(re.findall(r"\(([a-z_]+)\)", sentence)))
    return f"Invalid input: {name} ({', '.join(codes) or 'not a valid filter'}); the observation says why"


async def _compile_sources(plan: _Plan) -> None:
    """Compile the checked conditions for each readable source (a condition that cannot
    match on a source, a field it lacks, leaves it unread as a data gap)."""
    filters = [(k, f) for k, f in plan.conditions.items()]
    matches = [m for _k, f in filters for m in f.entity_matches()]
    for src in plan.sources:
        prepared = _Prepared(src)
        plan.prepared.append(prepared)
        if not src.ready:
            continue
        if src.mode == "native":
            ctx = compile_context(src, await entity_clauses(src, matches), plan.now_ms)
            kqls = list(src.kql_filters())
            pair: list[str] = []
            for key, f in filters:
                compiled = f.compile(ctx)
                if compiled.matches_nothing:
                    src.mark("not_searchable", f"{key}: {compiled.skipped_reason or fg.NOTHING_REASON}")
                    break
                prepared.clauses[key] = compiled.clause
                if compiled.kql and compiled.kql != "*":
                    (kqls if key == "where" else pair).append(compiled.kql)
            if pair:
                kqls.append(" or ".join(f"({k})" for k in pair))
            prepared.kql = " and ".join(f"({k})" if " or " in k else k for k in kqls) or "*"
        else:
            ring_ctx = compile_context(src, {}, plan.now_ms)
            for key, f in filters:
                prepared.matchers[key] = (lambda ev, f=f: f.matches(ring_ctx, ev))


def _scope(p: _Prepared, plan: _Plan) -> hp.Scope:
    src = p.source
    from_ms, to_ms = _window_ms(plan.window)
    filters = list(src.base_filters())
    if p.clauses.get("where") is not None:
        filters.append(p.clauses["where"])
    time_field = getattr(src.prefs, "time_field", None) or "@timestamp"
    return hp.Scope(from_ms=from_ms, to_ms=to_ms, time_field=time_field, filters=tuple(filters),
                    must_not=tuple(src.must_not()), kind_split=src.kind_split(), feed_of=src.feed_of,
                    source_id=src.source_id)


def _ring_scope(p: _Prepared, plan: _Plan) -> hp.RingScope:
    from_ms, to_ms = _window_ms(plan.window)
    kind = plan.kind
    where = p.matchers.get("where")

    def keep(ev: Any) -> bool:
        if kind is not None and getattr(ev, "record_kind", None) != kind:
            return False
        return where is None or bool(where(ev))

    return hp.RingScope(from_ms=from_ms, to_ms=to_ms, where=keep, first=p.matchers.get("first"),
                        then=p.matchers.get("then"), source_id=p.source.source_id)


async def _read_all(plan: _Plan, make: Callable[[_Prepared], hp.Primitive], *,
                    lookback_ms: int = 0, ring_fields: Sequence[str] = ()) -> list[tuple[_Prepared, ReadResult]]:
    """One read per readable source, concurrently, each its own ``scoped_read``. A push
    ring's events are checked for ``ring_fields`` once read (its fields are not known
    before): none of them is a data gap, as for an Elasticsearch source without them."""
    sent: dict[str, dict[str, Any]] = {}

    async def one(p: _Prepared) -> tuple[_Prepared, ReadResult]:
        src = p.source
        prim = make(p)
        try:
            if src.mode == "native":
                async with scoped_read(src.source_id, src.name, plan.window, metered=True, announce_id=src.source_id,
                                       sink=sent, announces=True):
                    return p, await read_native(src.conn, src.prefs.data_view_pattern, prim, _scope(p, plan),
                                                source_id=src.source_id, source_name=src.name,
                                                opts=ReadOptions(kql=p.kql))
            async with scoped_read(src.source_id, src.name, plan.window, metered=False, sink=sent, announces=True):
                return p, await read_ring(src.ring_reader, prim, _ring_scope(p, plan), source_id=src.source_id,
                                          source_name=src.name, lookback_ms=lookback_ms, fields=ring_fields)
        except (SourceBusy, AuditWriteFailed) as exc:
            refused = ReadResult(src.source_id, src.name, src.mode, record=sent.get(src.source_id) or {})
            refused.status = "busy" if isinstance(exc, SourceBusy) else "audit_failed"
            refused.reason = "Not read: the source was busy." if isinstance(exc, SourceBusy) else exc.sentence
            return p, refused
        except Exception as exc:  # noqa: BLE001 - one source degrades alone (#11)
            logger.warning("hunt read of %s failed: %s", src.source_id, type(exc).__name__)
            failed = ReadResult(src.source_id, src.name, src.mode, status="error", reason="Not read: the source "
                                "did not answer.", record=sent.get(src.source_id) or {})
            return p, failed

    return list(await asyncio.gather(*(one(p) for p in plan.readable)))


def _audit_reads(reads: Sequence[tuple[_Prepared, ReadResult]], window: Window) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for p, r in reads:
        status = {"ok": "ok", "busy": "busy", "audit_failed": "audit_failed", "timeout": "timeout",
                  "not_searchable": "not_searchable"}.get(r.status, "error")
        total = r.result.window_total if r.result is not None else None
        exact = bool(r.result is not None and r.result.basis == "exact")
        out.append(read_record(p.source.source_id, p.source.name, None, total, exact, window=window, status=status,
                               sent=r.record))
    return out


def _source_entry(src: HuntSource, read: ReadResult | None) -> dict[str, Any]:
    entry: dict[str, Any] = {"name": text(src.name, 120), "mode": src.mode}
    if read is None:
        entry["status"] = "ok" if src.status == "zero" else src.status
        if src.status == "zero":
            entry["total"] = 0
            entry["basis"] = "exact"
        if src.reason:
            entry["reason"] = text(src.reason, 300)
        return entry
    entry["status"] = read.status
    if read.reason:
        entry["reason"] = text(read.reason, 300)
    if read.result is not None:
        res = read.result
        entry["basis"] = res.basis
        entry["requests"] = read.requests
        if res.window_total is not None:
            entry["events_in_window"] = res.window_total
        kinds = _kinds_of(src, read)
        if kinds:
            entry["record_kinds"] = kinds
        days = res.extra.get("history_days_available")
        if days is not None:
            entry["history_days_available"] = days
    return entry


def _kinds_of(src: HuntSource, read: ReadResult) -> dict[str, int] | None:
    res = read.result
    if res is None:
        return None
    if res.kinds:
        return {k: v for k, v in res.kinds.items() if v}
    if src.mode == "ring" and res.window_total is not None:
        return {src.ring_kind: res.window_total} if res.window_total else {}
    return None


def kinds_line(counts: Mapping[str, int], *, fallback: bool = False) -> str:
    """The sentence every hunt observation carries (HUNT-D3)."""
    if fallback:
        return FALLBACK_SENTENCE
    held = {k: v for k, v in counts.items() if v}
    if held and set(held) == {"event"}:
        return EVENT_ONLY_SENTENCE
    if not held:
        return "This hunt read no records."
    return f"This hunt read {kinds_sentence(held)}."


def _merge_kinds(reads: Sequence[tuple[_Prepared, ReadResult]]) -> dict[str, int]:
    merged: dict[str, int] = {}
    for p, r in reads:
        for k, v in (_kinds_of(p.source, r) or {}).items():
            merged[k] = merged.get(k, 0) + int(v)
    return merged


def _widest_kinds(reads: Sequence[tuple[_Prepared, ReadResult]]) -> dict[str, dict[str, Any]]:
    """Per source read more than once (``run_hunt``'s queries), its widest population: the
    most of each record kind, and the most events in the window, that any one of its reads
    counted. The queries of one hunt read overlapping populations of the same window, so
    their counts are never added; each figure is a lower bound of what the hunt read."""
    out: dict[str, dict[str, Any]] = {}
    for p, r in reads:
        if r.result is None:
            continue
        held = out.setdefault(p.source.source_id, {"kinds": {}, "events": None})
        for k, v in (_kinds_of(p.source, r) or {}).items():
            held["kinds"][k] = max(int(held["kinds"].get(k, 0)), int(v))
        total = r.result.window_total
        if total is not None:
            held["events"] = total if held["events"] is None else max(int(held["events"]), int(total))
    return out


def _sum_kinds(per_source: Iterable[Mapping[str, Any]]) -> dict[str, int]:
    merged: dict[str, int] = {}
    for held in per_source:
        for k, v in (held.get("kinds") or {}).items():
            merged[k] = merged.get(k, 0) + int(v)
    return merged


def _widest_entry(entry: dict[str, Any], held: Mapping[str, Any] | None) -> dict[str, Any]:
    """A source entry whose figures are its widest population (:func:`_widest_kinds`), so
    the entries add up to the observation's ``record_kinds``."""
    if held is None or "basis" not in entry:
        return entry
    if held.get("kinds"):
        entry["record_kinds"] = dict(held["kinds"])
    if held.get("events") is not None:
        entry["events_in_window"] = held["events"]
    return entry


def _sample_rows(reads: Sequence[tuple[_Prepared, ReadResult]], limit: int = SAMPLE_ROWS) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for p, r in reads:
        if r.result is None:
            continue
        for row in r.result.rows:
            out.append(_row_view(p.source, row))
            if len(out) >= limit:
                return out
    return out


def _row_view(src: HuntSource, row: Mapping[str, Any]) -> dict[str, Any]:
    doc = row.get("source") or {}
    kind = row.get("record_kind") or src.kind_of_index(str(row.get("index") or ""))

    def first(path: str) -> Any:
        value = doc.get(path)
        if isinstance(value, list):
            value = value[0] if value else None
        return value

    return {"ts": hp.iso_ms(row.get("at_ms")), "source": text(src.name, 120), "record_kind": kind,
            "ip": text(first("source.ip"), 120) or None, "dest_ip": text(first("destination.ip"), 120) or None,
            "user": text(first("user.name"), 200) or None, "host": text(first("host.name"), 200) or None,
            "action": text(first("event.action"), 120) or None, "outcome": text(first("event.outcome"), 40) or None,
            "category": text(first("event.category"), 40) or None}


def _noun(n: int, one: str) -> str:
    """``n`` with its noun ("1 candidate", "1,204 candidates")."""
    return f"{fmt_int(n)} {one if n == 1 else one + 's'}"


def _candidate_view(src: HuntSource, cand: hp.Candidate) -> dict[str, Any]:
    out = {"source": text(src.name, 120)}
    out.update({text(k, 80): text(v, 256) for k, v in cand.key.items()})
    data = cand.as_dict()
    data.pop("key", None)
    for k, v in data.items():
        out[k] = text(v, 200) if isinstance(v, str) else v
    return out


def _ref_of(src: HuntSource, cand: hp.Candidate) -> dict[str, Any] | None:
    for ref in cand.refs:
        if ref.get("id"):
            out = {"source_id": src.source_id, "id": str(ref["id"])}
            if ref.get("index"):
                out["index"] = str(ref["index"])
            return out
    return None


def _candidates_table(rows: Sequence[tuple[HuntSource, hp.Candidate]], key_fields: Sequence[str], *,
                      distinct: bool, title: str, window: Window, basis: str | None, aid: str = "a1") -> Artifact:
    columns = [column("source", "Source", untrusted=True)]
    columns += [column(f"k{i}", f, "entity", untrusted=True) for i, f in enumerate(key_fields)]
    columns.append(column("count", "Events", "number", align="right"))
    if distinct:
        columns.append(column("distinct", "Distinct", "number", align="right"))
    columns += [column("first", "First", "time"), column("last", "Last", "time"), column("note", "Note")]
    table_rows: list[list[Any]] = []
    refs: list[Any] = []
    for src, cand in rows[:TABLE_ROWS]:
        values = list(cand.key.values())
        row = [text(src.name, 120)] + [text(values[i] if i < len(values) else "", 256) for i in range(len(key_fields))]
        row.append(int(cand.count))
        if distinct:
            row.append(int(cand.distinct or 0))
        row += [hp.iso_ms(cand.first_ms) or None, hp.iso_ms(cand.last_ms) or None,
                hp.NOT_SEEN_SENTENCE if cand.note else ("approximate" if cand.approximate else None)]
        table_rows.append(row)
        refs.append(_ref_of(src, cand))
    data: dict[str, Any] = {"columns": columns, "rows": table_rows}
    if any(r is not None for r in refs):
        data["event_refs"] = refs
    return Artifact(id=aid, kind="table", title=title, title_trusted=True, data=data, provenance="source",
                    untrusted_labels=True, basis=basis, total=len(rows), truncated=len(rows) > TABLE_ROWS,
                    window=window.label)


def _top_categories(rows: Sequence[tuple[HuntSource, hp.Candidate]], *, distinct: bool, window: Window,
                    aid: str, limit: int) -> Artifact | None:
    if not rows:
        return None
    picked = rows[: max(1, min(limit, 20))]
    labels = [" / ".join(text(v, 120) for v in cand.key.values()) for _src, cand in picked]
    values = [int((cand.distinct or 0) if distinct else cand.count) for _src, cand in picked]
    return Artifact(id=aid, kind="categories", title="Top candidates", title_trusted=True,
                    data={"labels": labels, "values": values, "unit": "count",
                          "dimension": "Distinct values" if distinct else "Events"},
                    provenance="source", untrusted_labels=True, total=len(rows), truncated=len(rows) > len(picked),
                    window=window.label)


def _query_artifacts(reads: Sequence[tuple[_Prepared, ReadResult]], window: Window, start: int,
                     record_kind: str | None) -> list[Artifact]:
    out: list[Artifact] = []
    for p, r in reads:
        if r.status != "ok" or r.mode != "native" or r.first_body is None:
            continue
        rendering = SimpleNamespace(query=r.kql or "*", language="kuery", dsl=r.first_body)
        read = {"source_id": p.source.source_id, "source_name": p.source.name,
                "hits": r.result.window_total if r.result is not None else None,
                "exact": bool(r.result is not None and r.result.basis == "exact")}
        out.append(query_artifact(f"a{start + len(out)}", read, rendering, window, record_kind=record_kind))
    return out


def _not_read_outcome(plan: _Plan, *, sentence: str) -> ToolOutcome:
    entries = [_source_entry(s, None) for s in plan.sources]
    reasons = sorted({str(s.reason) for s in plan.sources if s.reason})
    failed = ToolOutcome.failure(sentence if not reasons else f"{sentence}: {reasons[0]}"
                                 if len(reasons) == 1 else sentence)
    failed.observation = {"window": plan.window.label, "sources": entries}
    return failed


def _condition_fields(conditions: CheckedConditions) -> list[str]:
    """The real (not virtual) fields the checked condition texts name."""
    out: list[str] = []
    for _key, flt in conditions.items():
        for cond in fg.conditions(flt.ast):
            name = getattr(cond.field, "name", None) if cond.field is not None else None
            if name and not getattr(cond.field, "virtual", False) and name not in out:
                out.append(name)
    return out


def _gap_entry(src: HuntSource, read: ReadResult | None, fields: Sequence[str]) -> dict[str, Any] | None:
    """A data gap for one source (``{source, fields}``): an Elasticsearch source without a
    needed field, or a push ring whose events in the window hold none of them (``fields``
    empty: it held no event of the window)."""
    if read is not None and read.data_gap:
        held_none = read.reason == RING_EMPTY_WINDOW_SENTENCE
        return {"source": text(src.name, 120), "fields": [] if held_none else read.missing[:8]}
    if read is None and src.status == "not_searchable" and src.mode == "native":
        missing = src.missing(fields)
        if missing:
            return {"source": text(src.name, 120), "fields": missing[:8]}
    return None


def _add_gap(gaps: list[dict[str, Any]], entry: dict[str, Any] | None) -> None:
    if entry is None:
        return
    for gap in gaps:
        if gap.get("source") == entry["source"] and not gap.get("gap"):
            gap["fields"] = list(dict.fromkeys([*gap.get("fields", []), *entry["fields"]]))[:8]
            return
    gaps.append(entry)


# --------------------------------------------------------------------------- #
# hunt_analyze
# --------------------------------------------------------------------------- #
class HuntAnalyzeInput(ToolInput):
    primitive: Literal["distinct", "sequence", "first_seen", "rare", "sample"]
    by: list[str] = Field(default_factory=list, max_length=2)
    pair: list[str] = Field(default_factory=list, max_length=2)
    target: str | None = Field(default=None, max_length=200)
    field: str | None = Field(default=None, max_length=200)
    where: str | None = Field(default=None, max_length=fg.LOG_QUERY_MAX_CHARS)
    first: str | None = Field(default=None, max_length=fg.LOG_QUERY_MAX_CHARS)
    then: str | None = Field(default=None, max_length=fg.LOG_QUERY_MAX_CHARS)
    within: str | int | float | None = None
    min_first: int = Field(default=1, ge=1, le=1_000)
    min_distinct: int = Field(default=2, ge=2, le=1_000)
    min_count: int = Field(default=1, ge=1, le=100_000)
    max_hosts: int = Field(default=2, ge=1, le=5)
    pair_range: Literal["exact", "network"] = "exact"
    window: str | dict[str, Any] | None = None
    time_from: str | None = Field(default=None, max_length=40)
    time_to: str | None = Field(default=None, max_length=40)
    history_days: int = Field(default=14, ge=1, le=30)
    record_kind: Literal["any", "event", "alert", "undeclared"] = "any"
    source_id: str | None = Field(default=None, max_length=128)
    all_sources: bool | None = None
    limit: int = Field(default=DEFAULT_LIMIT, ge=1, le=100)

    @field_validator("by", "pair", mode="before")
    @classmethod
    def _fields(cls, value: Any) -> Any:
        if value in (None, "", []):
            return []
        if isinstance(value, str):
            return [v.strip() for v in value.split(",") if v.strip()]
        return value

    @field_validator("target", "field", "where", "first", "then", "time_from", "time_to", "source_id", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        return none_if_blank(value)

    @field_validator("window", mode="before")
    @classmethod
    def _window(cls, value: Any) -> Any:
        return window_input(value)

    @field_validator("record_kind", mode="before")
    @classmethod
    def _kind(cls, value: Any) -> Any:
        value = none_if_blank(value)
        if value is None:
            return "any"
        normalised = normalise_kind_filter(value)
        return "any" if normalised is None else normalised

    def fields_used(self) -> list[str]:
        out = list(self.by) + list(self.pair)
        out += [f for f in (self.target, self.field) if f]
        return out


def _check_args(args: HuntAnalyzeInput) -> str | None:
    """The engine sentence of an input the primitive cannot take (``None`` when fine)."""
    bad = [k for k, values in (("by", args.by), ("pair", args.pair), ("target", [args.target] if args.target else []),
                               ("field", [args.field] if args.field else []))
           if any(v not in HUNT_FIELDS for v in values)]
    if bad:
        return f"Invalid input: check {', '.join(bad)} ({FIELD_LIST_HINT})"
    p = args.primitive
    if p == "distinct" and (not 1 <= len(args.by) <= 2 or not args.target):
        return "Invalid input: distinct needs by (one or two fields) and target"
    if p == "sequence":
        if not 1 <= len(args.by) <= 2 or not args.first or not args.then:
            return "Invalid input: sequence needs by (one or two fields), first and then"
        within = _duration_ms(args.within if args.within is not None else "30m")
        if within is None or not 0 < within <= MAX_WITHIN_MINUTES * 60_000:
            return "Invalid input: check within (a duration such as 30m or 1h, at most 24h)"
    if p == "first_seen" and len(args.pair or args.by) != 2:
        return "Invalid input: first_seen needs pair (two fields, such as user.name and source.ip)"
    if p == "rare" and not args.field:
        return "Invalid input: rare needs field"
    if p != "sequence" and (args.first or args.then):
        return "Invalid input: first and then are inputs of sequence only"
    return None


def _field_families(src: HuntSource, fields: Sequence[str]) -> dict[str, str | None]:
    """Each field's mapping family on a native source (``ip``, ``keyword``, ``mixed``...,
    from its field capabilities), ``None`` when not known (a ring, or no capabilities):
    ``first_seen`` folds an address to its range only on an ``ip`` field."""
    caps = src.caps if src.mode == "native" else None
    out: dict[str, str | None] = {}
    for name in fields:
        cap = caps.get(name) if isinstance(caps, Mapping) else None
        out[str(name)] = getattr(cap, "family", None) if cap is not None else None
    return out


def _make_primitive(args: HuntAnalyzeInput, p: _Prepared) -> hp.Primitive:
    kind = args.primitive
    if kind == "distinct":
        return hp.Distinct(args.by, str(args.target), min_distinct=args.min_distinct, min_count=args.min_count)
    if kind == "sequence":
        return hp.SequencePrimitive(args.by, p.clauses.get("first"), p.clauses.get("then"),
                                    within_ms=_duration_ms(args.within if args.within is not None else "30m") or 0,
                                    min_first=args.min_first)
    if kind == "first_seen":
        pair = args.pair or args.by
        return hp.FirstSeen(pair, pair_range=args.pair_range, history_days=args.history_days,
                            field_types=_field_families(p.source, pair))
    if kind == "rare":
        return hp.Rare(str(args.field), max_hosts=args.max_hosts, history_days=args.history_days)
    dataset = "event.dataset"
    if p.source.has_field("event.dataset") is False and p.source.has_field("event.module"):
        dataset = "event.module"
    return hp.Sample(args.limit, _call_seed(p.source.source_id), dataset_field=dataset)


class HuntAnalyzeTool(ChatTool):
    name: ClassVar[str] = "hunt_analyze"
    label: ClassVar[str] = "Ran a hunt analysis"
    running_label: ClassVar[str] = "Running a hunt analysis"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "Connected log sources"
    signature: ClassVar[str] = (
        "hunt_analyze(primitive=distinct|sequence|first_seen|rare|sample, by?, target?, field?, where?, first?, "
        "then?, within?, min_first?, min_distinct?, min_count?, max_hosts?, pair_range?, window? or "
        "time_from?/time_to? (default 7 days, at most 30), history_days?=14, "
        "record_kind?=any|event|alert|undeclared, source_id?, all_sources?, limit?=20) -- code-computed hunt "
        "candidates with the record kinds read: counts, top entities and up to 5 sample rows"
    )
    display_keys: ClassVar[tuple[str, ...]] = (
        "primitive", "by", "pair", "target", "field", "where", "first", "then", "within", "record_kind", "window",
        "source_id", "all_sources",
    )

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        args, error = parse_input(HuntAnalyzeInput, inp)
        if error is not None:
            return error
        problem = _check_args(args)
        if problem is not None:
            return ToolOutcome.failure(problem)
        window = resolve_window(ctx, window=args.window, time_from=args.time_from, time_to=args.time_to,
                                default=DEFAULT_WINDOW)
        if isinstance(window, str):
            return ToolOutcome.failure(window)
        if window.span_days > MAX_WINDOW_DAYS + 0.01:
            return ToolOutcome.failure(WINDOW_TOO_LONG)
        texts = {"where": args.where, "first": args.first, "then": args.then}
        plan = await _plan(ctx, window=window, source_id=args.source_id, all_sources=args.all_sources, texts=texts)
        if isinstance(plan, ToolOutcome):
            return plan
        try:
            kind = None if args.record_kind == "any" else args.record_kind
            plan.kind = kind
            for src in plan.sources:
                apply_kind(src, kind)
                missing = src.missing(args.fields_used())
                if src.ready and missing:
                    src.mark("not_searchable", "this source has no field " + ", ".join(missing))
                if src.ready and src.mode == "ring" and args.primitive in RING_HISTORY_PRIMITIVES:
                    src.mark("not_searchable", hp.RING_HISTORY_SENTENCE)
            await _compile_sources(plan)
            if not plan.readable:
                return _not_read_outcome(plan, sentence="Not searched")
            refused = claim_log_reads(len(plan.readable))
            if refused is not None:
                return refused
            needed = [*args.fields_used(), *_condition_fields(plan.conditions)]
            reads = await _read_all(plan, lambda p: _make_primitive(args, p), ring_fields=needed)
            return self._outcome(args, plan, reads, needed)
        finally:
            await plan.closers.close()

    def _outcome(self, args: HuntAnalyzeInput, plan: _Plan, reads: list[tuple[_Prepared, ReadResult]],
                 needed: Sequence[str] = ()) -> ToolOutcome:
        window = plan.window
        by_source = {p.source.source_id: r for p, r in reads}
        answered = [(p, r) for p, r in reads if r.result is not None and r.status == "ok"]
        rows: list[tuple[HuntSource, hp.Candidate]] = [(p.source, c) for p, r in answered for c in r.result.candidates]
        primitive = args.primitive
        if primitive == "distinct":
            rows.sort(key=lambda sc: (-(sc[1].distinct or 0), -sc[1].count))
        elif primitive in ("first_seen",):
            rows.sort(key=lambda sc: (sc[1].note is not None, sc[1].detail.get("prevalence") or 0))
        elif primitive == "rare":
            rows.sort(key=lambda sc: (sc[1].note is not None, sc[1].detail.get("share", 0), sc[1].count))
        else:
            rows.sort(key=lambda sc: -sc[1].count)
        # A source that was read but did not answer (busy, refused, timed out, failed) makes
        # every figure a lower bound, as in run_hunt; a data gap or a source that cannot
        # answer this primitive did not look, so it does not (HUNT-D8).
        unanswered = [r for _p, r in reads if r.status not in ("ok", "not_searchable")]
        basis = "at_least" if any(r.result.cut for _p, r in answered) or unanswered else "exact"
        counts = _merge_kinds(answered)
        observation: dict[str, Any] = {
            "primitive": primitive, "window": window.label,
            "conditions": text(plan.conditions.text(), 2_000) or None,
            "record_kind": args.record_kind, "record_kinds": counts,
            "record_kinds_sentence": kinds_line(counts), "basis": basis,
            "candidates_total": len(rows),
            "candidates": [_candidate_view(s, c) for s, c in rows[: min(OBSERVATION_CANDIDATES, args.limit)]],
            "sources": [_source_entry(s, by_source.get(s.source_id)) for s in plan.sources],
        }
        noted = sum(1 for _s, c in rows if c.note is not None)
        if noted:
            # Candidates whose history request was cut: listed, never a finding (HUNT-D8).
            observation["not_seen_in_history_read"] = noted
        gaps: list[dict[str, Any]] = []
        for src in plan.sources:
            _add_gap(gaps, _gap_entry(src, by_source.get(src.source_id), needed))
        if gaps:
            observation["data_gaps"] = gaps[:8]
        notes = list(plan.notes)
        for _p, r in answered:
            notes += [n for n in r.result.notes if n not in notes]
        if primitive == "sample":
            observation["samples"] = _sample_rows(answered)
            observation["sampled"] = sum(len(r.result.rows) for _p, r in answered)
        else:
            samples = _sample_rows(answered)
            if samples:
                observation["samples"] = samples
        if not rows and primitive != "sample":
            notes.append("no candidates means nothing matched in these sources, fields and window, never no threat")
        if notes:
            observation["notes"] = notes[:12]
        warnings = [w.message for w in plan.conditions.warnings][:4]
        if warnings:
            observation["filter_notes"] = [text(w, 300) for w in warnings]
        key_fields = list(rows[0][1].key) if rows else (args.pair or args.by or ([args.field] if args.field else []))
        artifacts: list[Artifact] = []
        if primitive == "sample":
            artifacts.append(self._sample_table(answered, window))
        else:
            artifacts.append(_candidates_table(rows, key_fields, distinct=primitive == "distinct",
                                               title="Hunt candidates", window=window,
                                               basis="exact" if basis == "exact" else None))
            top = _top_categories(rows, distinct=primitive == "distinct", window=window, aid="a2", limit=args.limit)
            if top is not None:
                artifacts.append(top)
        artifacts += _query_artifacts(reads, window, len(artifacts) + 1,
                                      None if args.record_kind == "any" else args.record_kind)
        read_n = sum(1 for _p, r in reads if r.status == "ok")
        if primitive == "sample":
            summary = (f"{_noun(observation['sampled'], 'event')} sampled from {read_n} of "
                       f"{_noun(len(plan.sources), 'source')}")
        else:
            summary = f"{_noun(len(rows), 'candidate')} from {read_n} of {_noun(len(plan.sources), 'source')}"
        summary += f" ({window.label})"
        if basis != "exact":
            summary += "; at least (part of the data did not answer)"
        return ToolOutcome(
            ok=True, summary=summary, observation=observation, artifacts=artifacts,
            query=None, rows=len(rows), basis=("sample" if primitive == "sample" else
                                               ("exact" if basis == "exact" else None)),
            coverage=f"{read_n} of {len(plan.sources)} sources read",
            sources=[s.name for s in plan.sources], reads=_audit_reads(reads, window),
        )

    @staticmethod
    def _sample_table(answered: Sequence[tuple[_Prepared, ReadResult]], window: Window) -> Artifact:
        columns = [column("ts", "Time", "time"), column("record_kind", "Kind"),
                   column("source", "Source", untrusted=True), column("ip", "Source IP", "entity", untrusted=True),
                   column("user", "User", "entity", untrusted=True), column("host", "Host", "entity", untrusted=True),
                   column("action", "Action", untrusted=True), column("outcome", "Outcome", untrusted=True),
                   column("stratum", "Stratum", untrusted=True)]
        rows: list[list[Any]] = []
        refs: list[Any] = []
        for p, r in answered:
            for row in r.result.rows[:TABLE_ROWS]:
                view = _row_view(p.source, row)
                stratum = " / ".join(str(s) for s in row.get("stratum") or [] if s)
                rows.append([view["ts"], view["record_kind"], view["source"], view["ip"], view["user"],
                             view["host"], view["action"], view["outcome"], text(stratum, 160) or None])
                refs.append({"source_id": p.source.source_id, "id": str(row.get("id") or ""),
                             **({"index": str(row["index"])} if row.get("index") else {})}
                            if row.get("id") else None)
        data: dict[str, Any] = {"columns": columns, "rows": rows[:TABLE_ROWS]}
        if any(r is not None for r in refs):
            data["event_refs"] = refs[:TABLE_ROWS]
        return Artifact(id="a1", kind="table", title="Sampled events", title_trusted=True, data=data,
                        provenance="source", untrusted_labels=True, basis="sample", total=len(rows),
                        truncated=len(rows) > TABLE_ROWS, window=window.label)


# --------------------------------------------------------------------------- #
# run_hunt
# --------------------------------------------------------------------------- #
class RunHuntInput(ToolInput):
    id: str = Field(max_length=64)
    window: str | dict[str, Any] | None = None
    time_from: str | None = Field(default=None, max_length=40)
    time_to: str | None = Field(default=None, max_length=40)
    record_kind: Literal["auto", "any", "event", "alert", "undeclared"] = "auto"
    source_id: str | None = Field(default=None, max_length=128)
    all_sources: bool | None = None

    @field_validator("time_from", "time_to", "source_id", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        return none_if_blank(value)

    @field_validator("window", mode="before")
    @classmethod
    def _window(cls, value: Any) -> Any:
        return window_input(value)

    @field_validator("record_kind", mode="before")
    @classmethod
    def _kind(cls, value: Any) -> Any:
        value = none_if_blank(value)
        if value is None or (isinstance(value, str) and value.strip().lower() == "auto"):
            return "auto"
        normalised = normalise_kind_filter(value)
        return "any" if normalised is None else normalised


def _query_primitive(query: Any, p: _Prepared) -> hp.Primitive:
    prim = query.primitive
    if prim == "distinct":
        return hp.Distinct(query.get("by") or [], str(query.get("target")),
                           min_distinct=int(query.get("min_distinct") or 2), min_count=int(query.get("min_count") or 1))
    if prim == "sequence":
        return hp.SequencePrimitive(query.get("by") or [], p.clauses.get("first"), p.clauses.get("then"),
                                    within_ms=query.within_ms(), min_first=int(query.get("min_first") or 1))
    if prim == "first_seen":
        pair = query.get("pair") or []
        return hp.FirstSeen(pair, pair_range=str(query.get("pair_range") or "exact"),
                            history_days=int(query.get("history_days") or 14),
                            field_types=_field_families(p.source, pair))
    return hp.Rare(str(query.get("field")), max_hosts=int(query.get("max_hosts") or 2))


class RunHuntTool(ChatTool):
    name: ClassVar[str] = "run_hunt"
    label: ClassVar[str] = "Ran a library hunt"
    running_label: ClassVar[str] = "Running a library hunt"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "Connected log sources"
    signature: ClassVar[str] = (
        "run_hunt(id, window?, record_kind?=auto|event|alert|undeclared|any, source_id?, all_sources?) -- runs "
        "one library hunt: its outcome, candidates per query, the record kinds read, data gaps and the native "
        "queries"
    )
    display_keys: ClassVar[tuple[str, ...]] = ("id", "window", "record_kind", "source_id", "all_sources")

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        from ...hunts.library import hunt_by_id

        args, error = parse_input(RunHuntInput, inp)
        if error is not None:
            return error
        hunt = hunt_by_id(str(args.id).strip())
        if hunt is None:
            return ToolOutcome.failure("Unknown hunt: hunt_library lists the hunts")
        window = resolve_window(ctx, window=args.window, time_from=args.time_from, time_to=args.time_to,
                                default=DEFAULT_WINDOW)
        if isinstance(window, str):
            return ToolOutcome.failure(window)
        if window.span_days > MAX_WINDOW_DAYS + 0.01:
            return ToolOutcome.failure(WINDOW_TOO_LONG)
        plan = await _plan(ctx, window=window, source_id=args.source_id, all_sources=args.all_sources, texts={})
        if isinstance(plan, ToolOutcome):
            return plan
        try:
            return await self._run(ctx, args, hunt, plan)
        finally:
            await plan.closers.close()

    def _choose_kind(self, args: RunHuntInput, hunt: Any, plan: _Plan) -> tuple[str | None, bool, str | None]:
        """``(kind read, fallback, gap)`` (HUNT-D3)."""
        ready = [s for s in plan.sources if s.ready]
        if args.record_kind == "any":
            return None, False, None
        if args.record_kind != "auto":
            kind = args.record_kind
            if not any(s.declares(kind) for s in ready):
                return kind, False, _gap_sentence(kind)
            return kind, False, None
        kind = hunt.record_kind
        if any(s.declares(kind) for s in ready):
            return kind, False, None
        if any(s.declares("undeclared") for s in ready):
            return "undeclared", True, None
        return kind, False, _gap_sentence(kind)

    async def _run(self, ctx: ChatToolContext, args: RunHuntInput, hunt: Any, plan: _Plan) -> ToolOutcome:
        from ...hunts.library import (
            OUTCOME_SENTENCES,
            QueryRun,
            counted_candidates,
            esql_text,
            hunt_outcome,
        )

        kind, fallback, gap = self._choose_kind(args, hunt, plan)
        plan.kind, plan.fallback = kind, fallback
        data_gaps: list[dict[str, Any]] = []
        if gap is not None:
            for s in plan.sources:
                if s.ready:
                    s.mark("not_searchable", gap)
        for src in plan.sources:
            apply_kind(src, kind)
            missing = src.missing(hunt.fields)
            if src.ready and missing:
                src.mark("not_searchable", "this source has no field " + ", ".join(missing))
                data_gaps.append({"source": text(src.name, 120), "fields": missing[:8]})
        readable = [s for s in plan.sources if s.ready]
        if gap is not None:
            data_gaps.insert(0, {"source": "all sources", "fields": [], "gap": gap})
        if not readable:
            outcome = "failed_no_data"
            return self._result(hunt, plan, [], [], outcome, OUTCOME_SENTENCES, data_gaps, kind, esql_text)
        # A push ring is never read for a history query (it could not answer one).
        reads_needed = sum(1 for q in hunt.queries for s in readable
                           if not (s.mode == "ring" and q.primitive in RING_HISTORY_PRIMITIVES))
        refused = claim_log_reads(reads_needed)
        if refused is not None:
            return refused
        all_reads: list[tuple[_Prepared, ReadResult]] = []
        ring_gaps: set[str] = set()
        #: Per source, the queries it could not answer at all (a push ring asked for a
        #: history read, HUNT SPEC 4.12.4): never a failed read, never a source that looked.
        unable: dict[str, int] = {}
        runs: list[QueryRun] = []
        per_query: list[tuple[Any, list[tuple[_Prepared, ReadResult]]]] = []
        for query in hunt.queries:
            texts = {k: query.get(k) for k in ("where", "first", "then") if query.get(k)}
            infos = [s.info() for s in readable]
            checked = check_conditions(texts, infos, plan.now_ms)
            if isinstance(checked, str):
                runs.append(QueryRun(query.id, query.role, cut=True, failed_sources=[s.source_id for s in readable]))
                continue
            qplan = _Plan(window=plan.window, sources=[_copy_source(s) for s in plan.sources], prepared=[],
                          conditions=checked, now_ms=plan.now_ms, kind=kind, fallback=fallback)
            for s in qplan.sources:
                missing = s.missing(query.fields())
                if s.ready and missing:
                    s.mark("not_searchable", "this source has no field " + ", ".join(missing))
                if s.ready and s.mode == "ring" and query.primitive in RING_HISTORY_PRIMITIVES:
                    # A ring keeps only its newest 500 events: it is not read for a history.
                    s.mark("not_searchable", hp.RING_HISTORY_SENTENCE)
                    unable[s.source_id] = unable.get(s.source_id, 0) + 1
            await _compile_sources(qplan)
            needed = [*query.fields(), *_condition_fields(checked)]
            reads = await _read_all(qplan, lambda p, q=query: _query_primitive(q, p), ring_fields=needed) \
                if qplan.readable else []
            all_reads += reads
            per_query.append((query, reads))
            for p, r in reads:
                if r.data_gap:
                    # A push ring that holds no data this query needs: a data gap, never a
                    # failed read, and not a source that looked (PUSH-01).
                    ring_gaps.add(p.source.source_id)
                    _add_gap(data_gaps, _gap_entry(p.source, r, needed))
                elif r.status == "not_searchable":
                    unable[p.source.source_id] = unable.get(p.source.source_id, 0) + 1
            # A read that could not look (a data gap, or a source that cannot answer this
            # primitive) is neither a source that looked nor a failed read.
            looked = [(p, r) for p, r in reads if r.status != "not_searchable"]
            answered = [r for _p, r in looked if r.result is not None and r.status == "ok"]
            runs.append(QueryRun(
                query.id, query.role, candidates=sum(counted_candidates(r.result.candidates) for r in answered),
                cut=any(r.result.cut for r in answered) or len(answered) < len(looked),
                failed_sources=[r.source_id for _p, r in looked if r.status != "ok"]))
        # A source that could answer none of the hunt's queries is not one the hunt could read.
        cannot = {sid for sid, n in unable.items() if n >= len(hunt.queries)}
        for src in plan.sources:
            if src.source_id in cannot and src.ready:
                src.mark("not_searchable", hp.RING_HISTORY_SENTENCE)
                _add_gap(data_gaps, {"source": text(src.name, 120), "fields": []})
        outcome = hunt_outcome(hunt, runs, readable_sources=len([s for s in readable
                                                                 if s.source_id not in ring_gaps | cannot]))
        return self._result(hunt, plan, per_query, all_reads, outcome, OUTCOME_SENTENCES, data_gaps, kind, esql_text)

    def _result(self, hunt: Any, plan: _Plan, per_query: list[tuple[Any, list[tuple[_Prepared, ReadResult]]]],
                all_reads: list[tuple[_Prepared, ReadResult]], outcome: str, sentences: Mapping[str, str],
                data_gaps: list[dict[str, Any]], kind: str | None, esql_text: Any) -> ToolOutcome:
        window = plan.window
        widest = _widest_kinds(all_reads)
        counts = _sum_kinds(widest.values())
        queries: list[dict[str, Any]] = []
        artifacts: list[Artifact] = []
        for query, reads in per_query:
            answered = [(p, r) for p, r in reads if r.result is not None and r.status == "ok"]
            looked = [r for _p, r in reads if r.status != "not_searchable"]
            rows = [(p.source, c) for p, r in answered for c in r.result.candidates]
            rows.sort(key=lambda sc: (sc[1].note is not None, -(sc[1].distinct or 0), -sc[1].count))
            entry: dict[str, Any] = {
                "id": query.id, "role": query.role, "primitive": query.primitive,
                "candidates_total": len(rows),
                "basis": "at_least" if any(r.result.cut for _p, r in answered) or len(answered) < len(looked)
                else "exact",
                "top": [_candidate_view(s, c) for s, c in rows[:SAMPLE_ROWS]],
            }
            noted = sum(1 for _s, c in rows if c.note is not None)
            if noted:
                # Listed, never counted toward the outcome (HUNT-D8).
                entry["not_seen_in_history_read"] = noted
            queries.append(entry)
            if rows or query.role == "finding":
                artifacts.append(_candidates_table(
                    rows, list(rows[0][1].key) if rows else query.fields()[:2],
                    distinct=query.primitive == "distinct",
                    title=f"{'Finding' if query.role == 'finding' else 'Context'}: {query.id}", window=window,
                    basis=None, aid=f"a{len(artifacts) + 1}"))
        # Every query's native query per source, the findings first: the query an outcome
        # rests on always has its block (HUNT SPEC 4.10.1 "the native queries").
        ordered = sorted(per_query, key=lambda qr: qr[0].role != "finding")
        for query, reads in ordered:
            made = _query_artifacts(reads, window, len(artifacts) + 1, kind)
            for artifact in made:
                artifact.title = f"Query: {query.id}"
            artifacts += made
        esql_source = next((p for _q, reads in ordered for p, r in reads if r.mode == "native"), None)
        if esql_source is not None:
            pattern = _kind_pattern(esql_source.source, kind) or esql_source.source.prefs.data_view_pattern
            days = max(1, round(window.span_days))
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="query", title="ES|QL", title_trusted=True,
                data={"language": "esql", "query": esql_text(hunt, index_pattern=pattern, window_days=days),
                      "source_name": text(esql_source.source.name, 120), "source_id": esql_source.source.source_id},
                provenance="code", window=window.label))
        observation: dict[str, Any] = {
            "hunt_id": hunt.id, "name": hunt.name, "outcome": outcome, "outcome_sentence": sentences[outcome],
            "hypothesis": {"actor": hunt.hypothesis.actor, "behavior": hunt.hypothesis.behavior,
                           "location": hunt.hypothesis.location, "evidence": hunt.hypothesis.evidence},
            "mitre": list(hunt.mitre), "window": window.label, "record_kind": kind or "any",
            "record_kinds": counts, "record_kinds_sentence": kinds_line(counts, fallback=plan.fallback),
            "queries": queries, "data_gaps": data_gaps,
            "sources": [_widest_entry(_source_entry(s, next((r for p, r in all_reads
                                                              if p.source.source_id == s.source_id), None)),
                                      widest.get(s.source_id))
                        for s in plan.sources],
        }
        if outcome == "invalidated":
            observation["notes"] = ["no candidates means nothing matched in these sources, fields and window, never "
                                    "no threat"]
        read_n = len({r.source_id for _p, r in all_reads if r.status == "ok"})
        summary = (f"hunt {hunt.id}: {outcome}; {_noun(sum(q['candidates_total'] for q in queries), 'candidate')} "
                   f"from {read_n} of {_noun(len(plan.sources), 'source')} ({window.label})")
        return ToolOutcome(
            ok=True, summary=summary, observation=observation, artifacts=artifacts, rows=len(queries),
            basis="exact" if all(q["basis"] == "exact" for q in queries) and queries else None,
            coverage=f"{read_n} of {len(plan.sources)} sources read", sources=[s.name for s in plan.sources],
            reads=_audit_reads(all_reads, window),
        )


def _gap_sentence(kind: str) -> str:
    return {"event": NO_EVENT_SOURCE_GAP, "alert": "no source declares alerts",
            "undeclared": "no source holds records whose feed declares no role"}.get(kind, NO_EVENT_SOURCE_GAP)


def _copy_source(src: HuntSource) -> HuntSource:
    from dataclasses import replace

    return replace(src)


def _kind_pattern(src: HuntSource, kind: str | None) -> str | None:
    """The source's feed patterns of one record kind (the ES|QL ``FROM``), else ``None``."""
    if kind is None or not src.feeds:
        return None
    wanted = {"event": "events", "alert": "alerts"}.get(kind)
    if wanted is None:
        return None
    patterns = [str(f.pattern) for f in src.feeds
                if getattr(getattr(f, "role", None), "value", str(getattr(f, "role", ""))) == wanted
                and (kind != "event" or "role" in (getattr(f, "model_fields_set", None) or set()))]
    return ",".join(patterns) or None


# --------------------------------------------------------------------------- #
# hunt_library
# --------------------------------------------------------------------------- #
class HuntLibraryInput(ToolInput):
    id: str | None = Field(default=None, max_length=64)

    @field_validator("id", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        return none_if_blank(value)


class HuntLibraryTool(ChatTool):
    name: ClassVar[str] = "hunt_library"
    label: ClassVar[str] = "Listed the hunt library"
    running_label: ClassVar[str] = "Listing the hunt library"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "The built-in hunt library"
    signature: ClassVar[str] = (
        "hunt_library(id?) -- the built-in hunts: hypothesis, ATT&CK, fields needed and readiness per source"
    )
    display_keys: ClassVar[tuple[str, ...]] = ("id",)

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        from ...hunts.library import esql_text, grammar_texts, hunt_by_id, load_library

        args, error = parse_input(HuntLibraryInput, inp)
        if error is not None:
            return error
        hunts = list(load_library())
        if args.id is not None:
            one = hunt_by_id(args.id, hunts)
            if one is None:
                return ToolOutcome.failure("Unknown hunt: hunt_library without an id lists the hunts")
            hunts = [one]
        planned = await chat_sources(ctx, None, True)
        sources: list[HuntSource] = []
        if not isinstance(planned, ToolOutcome):
            sources = planned.sources
            try:
                for src in sources:
                    if src.mode == "native" and src.ready:
                        await prepare_native(src, ctx.prefs)
            finally:
                await planned.close()
        rows: list[list[Any]] = []
        entries: list[dict[str, Any]] = []
        for h in hunts:
            readiness = []
            for src in sources:
                if not src.ready:
                    readiness.append({"source": text(src.name, 120), "ready": False, "reason": text(src.reason, 200)})
                    continue
                missing = src.missing(h.fields)
                known = src.mode == "native" and src.caps is not None
                readiness.append({"source": text(src.name, 120), "ready": not missing if known else None,
                                  **({"missing_fields": missing} if missing else {}),
                                  **({} if known else {"reason": "checked when the hunt reads it"}),
                                  "declares_kind": src.declares(h.record_kind)})
            ready_on = [r["source"] for r in readiness if r.get("ready")]
            entry: dict[str, Any] = {
                "id": h.id, "name": h.name, "peak_type": h.peak_type, "mitre": list(h.mitre),
                "record_kind": h.record_kind, "fields": list(h.fields), "reads_per_source": h.reads_per_source,
                "description": h.description,
                "hypothesis": {"actor": h.hypothesis.actor, "behavior": h.hypothesis.behavior,
                               "location": h.hypothesis.location, "evidence": h.hypothesis.evidence},
                "queries": grammar_texts(h), "readiness": readiness,
            }
            if args.id is not None:
                entry["false_positives"] = list(h.false_positives)
                entry["references"] = list(h.references)
            entries.append(entry)
            rows.append([h.id, h.name, ", ".join(h.mitre), h.record_kind, ", ".join(ready_on) or None])
        artifacts = [Artifact(
            id="a1", kind="table", title="Hunt library", title_trusted=True,
            data={"columns": [column("id", "Hunt"), column("name", "Name"), column("mitre", "ATT&CK"),
                              column("record_kind", "Reads"), column("ready", "Ready on", untrusted=True)],
                  "rows": rows}, provenance="code", total=len(rows))]
        if args.id is not None:
            native = next((s for s in sources if s.mode == "native" and s.ready and s.prefs is not None), None)
            pattern = (_kind_pattern(native, hunts[0].record_kind) or native.prefs.data_view_pattern) if native \
                else "logs-*"
            artifacts.append(Artifact(
                id="a2", kind="query", title="ES|QL", title_trusted=True,
                data={"language": "esql", "query": esql_text(hunts[0], index_pattern=pattern),
                      **({"source_name": text(native.name, 120), "source_id": native.source_id} if native else {})},
                provenance="code"))
        summary = _noun(len(entries), "hunt") if args.id is None else f"hunt {entries[0]['id']}"
        return ToolOutcome(ok=True, summary=summary, observation={"hunts": entries}, artifacts=artifacts,
                           rows=len(entries))


# --------------------------------------------------------------------------- #
# hunt_reports (HUNT-D14): the daily event review's reports and leads, no log read
# --------------------------------------------------------------------------- #
#: The most leads one ``hunt_reports`` answer lists (the report keeps at most 40).
REPORT_LEADS = 40
#: The report kinds the morning review reads first: a scheduled run (the Demo's seeded ones).
MORNING_KINDS: tuple[str, ...] = ("scheduled", "demo")
NO_REVIEW = "The daily event review has no report yet. Turn it on in Hunts, Schedule, or run it once now."
SLOT_WORDS: dict[str, str] = {"validated": "found something", "invalidated": "found nothing",
                              "inconclusive": "could not decide", "failed_no_data": "had no data",
                              "not_run": "did not run"}
#: Slot 7 (lead triage, REV-08) writes notes, not an outcome (HUNT SPEC 4.12.5b).
TRIAGE_SLOT_WORDS: dict[str, str] = {"validated": "wrote a note on each lead it read",
                                     "inconclusive": "wrote notes on some leads", "invalidated": "had no lead to read",
                                     "not_run": "did not run"}


#: The Hunts page's words for a method (``webui/src/soc/hunts/text.ts`` ``METHOD_WORDS``), so one
#: method has one name in chat and on the page (review of the Round 20 integration, DEMO-5, DOC-3,
#: CX-4); a library hunt's id reads as its title. ``tests/test_hunt_chat_words.py`` compares the two.
METHOD_WORDS: dict[str, str] = {
    "indicators": "Indicator sweep", "first_seen": "First-seen pairs", "rare": "Rare values",
    "random": "Random review", "library": "Library hunt", "lead_triage": "Lead triage",
}
#: The Hunts page's words for an entity kind (``text.ts`` ``ENTITY_KIND_WORDS``).
ENTITY_KIND_WORDS: dict[str, str] = {
    "ip": "Address", "user": "User", "host": "Host", "domain": "Domain", "hash": "Hash", "url": "URL",
    "network": "Network", "value": "Value",
}
_WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def method_word(method: Any) -> str:
    """A lead's method or a slot's hunt in the page's words: a fixed method's word, a library
    hunt's title, else the value as given."""
    key = str(method or "")
    if key in METHOD_WORDS:
        return METHOD_WORDS[key]
    try:
        from ...hunts.library import hunt_by_id

        hunt = hunt_by_id(key) if key.startswith("hunt-") else None
    except Exception:  # noqa: BLE001 - the library unread, the id stands
        hunt = None
    return str(hunt.name) if hunt is not None else key


def entity_kind_word(kind: Any) -> str:
    """An entity kind in the page's words ("Address" for ``ip``)."""
    key = str(kind or "")
    return ENTITY_KIND_WORDS.get(key, key)


def review_day(date: Any) -> str:
    """A reviewed day as the Hunts page names it ("Tuesday 15 Dec 2026"; ``weekdayDay``), the text
    as given when it is not a date."""
    raw = str(date or "")
    try:
        from datetime import date as _date

        day = _date.fromisoformat(raw[:10])
    except ValueError:
        return raw
    return f"{_WEEKDAYS[day.weekday()]} {day.day} {_MONTHS[day.month - 1]} {day.year}"


class HuntReportsInput(ToolInput):
    kind: Literal["latest", "report", "leads"] = "latest"
    run_id: str | None = Field(default=None, pattern=r"^hunt-[0-9a-f]{12}$")
    date: str | None = Field(default=None, pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

    @field_validator("kind", "run_id", "date", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        return none_if_blank(value)


def _entity_text(item: Any) -> str | None:
    if not isinstance(item, Mapping):
        return None
    value = str(item.get("value") or "")
    return f"{entity_kind_word(item.get('kind'))} {value}" if value else None


def _lead_view(lead: Mapping[str, Any]) -> dict[str, Any]:
    """A lead as the model sees it: counts, methods and entity values (data), never an AI note."""
    entity = lead.get("entity") or {}
    pair = lead.get("pair") or None
    return {
        "lead_id": lead.get("lead_id"), "entity": {"kind": entity.get("kind"), "value": text(entity.get("value"), 256)},
        **({"pair": {"kind": pair.get("kind"), "value": text(pair.get("value"), 256)}} if isinstance(pair, Mapping)
           else {}),
        "methods": list(lead.get("methods") or [])[:6],
        "methods_words": [method_word(m) for m in list(lead.get("methods") or [])[:6]],
        "score": int((lead.get("score") or {}).get("total") or
                                                                       lead.get("score_total") or 0),
        "new": bool(lead.get("new")), "review_sample": bool(lead.get("review_sample")),
        "event_total": int(lead.get("event_total") or 0),
        **({"state": lead.get("state")} if lead.get("state") else {}),
        **({"grade": lead.get("grade")} if lead.get("grade") else {}),
    }


def _leads_table(leads: Sequence[Mapping[str, Any]], title: str) -> Artifact:
    """The leads as a ``source`` provenance table: their values come from logs, so none may
    license a third-party lookup (the taint rule)."""
    rows = [[_entity_text(x.get("entity")), _entity_text(x.get("pair")),
             ", ".join(method_word(m) for m in x.get("methods") or []),
             int((x.get("score") or {}).get("total") or x.get("score_total") or 0),
             "New today" if x.get("new") else "Seen before", int(x.get("event_total") or 0)]
            for x in leads[:REPORT_LEADS]]
    return Artifact(id="a1", kind="table", title=title, title_trusted=True, provenance="source", total=len(leads),
                    data={"columns": [column("entity", "Entity", untrusted=True), column("pair", "With", untrusted=True),
                                      column("methods", "Found by"), column("score", "Score", "number"),
                                      column("new", "New"), column("events", "Events", "number")],
                          "rows": rows})


class HuntReportsTool(ChatTool):
    name: ClassVar[str] = "hunt_reports"
    label: ClassVar[str] = "Read the daily event review"
    running_label: ClassVar[str] = "Reading the daily event review"
    scope: ClassVar[str] = "platform"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("hunts", "read"),)
    data_source: ClassVar[str] = "The daily event review's reports (no log read)"
    signature: ClassVar[str] = (
        "hunt_reports(kind=latest|report|leads, run_id?, date?) -- the daily event review's reports and leads "
        "(no log read)"
    )
    display_keys: ClassVar[tuple[str, ...]] = ("kind", "run_id", "date")

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        from ...stores.hunts import HuntStoreUnavailable, leads_key, report_payload

        args, error = parse_input(HuntReportsInput, inp)
        if error is not None:
            return error
        provider = getattr(ctx, "hunts", None)
        if provider is None:
            return ToolOutcome.failure("The daily event review is not available here.")
        try:
            store = await provider()
            index = await store.read("index")
            summaries = [r for r in index.get("rows") or [] if isinstance(r, dict)]
            if args.kind == "leads":
                reviewed = args.date or next((str(r.get("reviewed_date")) for r in summaries), None)
                if reviewed is None:
                    return ToolOutcome(ok=True, summary="no report yet", observation={"note": NO_REVIEW}, rows=0)
                day = await store.read(leads_key(reviewed))
                rows = [r for r in day.get("rows") or [] if isinstance(r, dict)]
                rows.sort(key=lambda r: (-int(r.get("score_total") or 0), str(r.get("lead_id"))))
                run_id = next((str(r.get("run_id")) for r in summaries
                               if str(r.get("reviewed_date")) == reviewed and r.get("run_id")), None)
                observation = {"reviewed_date": reviewed, "leads": [_lead_view(r) for r in rows[:REPORT_LEADS]],
                               "more_in_reports": int(day.get("more_in_reports") or 0),
                               # Review of the Round 20 integration (CX-5): the Hunts page's address
                               # keys are tab, run and lead (``router.tsx``), never a day.
                               "link": f"#/hunts?tab=leads&run={run_id}" if run_id else "#/hunts?tab=leads"}
                table = _leads_table(rows, f"Leads of {review_day(reviewed)}")
                if run_id:
                    table.data["open_in"] = {"page": "hunts", "opts": {"tab": "leads", "run": run_id}}
                return ToolOutcome(ok=True, summary=f"{_noun(len(rows), 'lead')} of {reviewed}",
                                   observation=observation, artifacts=[table], rows=len(rows),
                                   console_links=["page:hunts.leads"])
            summary_row = None
            if args.kind == "report":
                if not args.run_id:
                    return ToolOutcome.failure("Invalid input: kind=report needs a run_id from hunt_reports")
                summary_row = next((r for r in summaries if r.get("run_id") == args.run_id), None)
            else:
                pool = [r for r in summaries if r.get("state") != "running"]
                summary_row = next((r for r in pool if r.get("kind") in MORNING_KINDS), None) or \
                    next(iter(pool), None)
            if summary_row is None:
                note = NO_REVIEW if args.kind == "latest" else "This report is no longer kept."
                return ToolOutcome(ok=True, summary="no report", observation={"note": note}, rows=0)
            found = await store.read_report(str(summary_row.get("run_id")))
        except HuntStoreUnavailable:
            return ToolOutcome.failure("The daily event review's store cannot be read right now.")
        if found is None:
            return ToolOutcome(ok=True, summary="no report", observation={"note": "This report is no longer kept."},
                               rows=0)
        report = report_payload(*found)
        leads = [x for x in report.get("leads") or [] if isinstance(x, dict)]
        slots = [{"slot": s.get("slot"), "method": s.get("hunt_id") or s.get("method"),
                  # Review of the Round 20 integration (CX-4): the page's name for the slot (a
                  # library hunt's title), beside the id the model reads.
                  "method_words": method_word(s.get("hunt_id")) if s.get("hunt_id") else str(s.get("method") or ""),
                  "outcome": s.get("outcome"),
                  "outcome_words": (TRIAGE_SLOT_WORDS if s.get("slot") == 7 else SLOT_WORDS).get(
                      str(s.get("outcome")), str(s.get("outcome"))),
                  **({"not_run_reason": s.get("not_run_reason")} if s.get("not_run_reason") else {}),
                  "reads": s.get("reads"), "leads": s.get("leads")} for s in report.get("slots") or []]
        observation = {
            "report": {k: report.get(k) for k in ("run_id", "kind", "reviewed_date", "fire_date", "zone", "state",
                                                  "failure_code", "history_days")},
            "window": report.get("window"), "leads_total": len(leads),
            "new_leads": sum(1 for x in leads if x.get("new")), "data_problems": int(summary_row.get("data_problems")
                                                                                       or 0),
            "telemetry": [{"kind": t.get("kind"), "sentence": t.get("sentence")} for t in report.get("telemetry") or []
                          ][:10],
            "slots": slots, "leads": [_lead_view(x) for x in leads[:REPORT_LEADS]],
            "reads_used": (report.get("reads") or {}).get("used"),
            "link": f"#/hunts?run={report.get('run_id')}",
            "note": "Leads are things to look at, not findings. No leads means nothing matched, never no threat.",
        }
        zone = str(report.get("zone") or "UTC")
        table = _leads_table(leads, f"Daily event review of {review_day(report.get('reviewed_date'))} ({zone})")
        run_id = str(report.get("run_id") or "")
        if run_id:
            # Review of the Round 20 integration (CX-5): "Open in Hunts" opens this report.
            table.data["open_in"] = {"page": "hunts", "opts": {"run": run_id}}
        artifacts = [table]
        artifacts.append(Artifact(
            id="a2", kind="table", title="Methods", title_trusted=True, provenance="code", total=len(slots),
            data={"columns": [column("slot", "Slot", "number"), column("method", "Method"),
                              column("outcome", "Outcome"), column("reads", "Reads", "number"),
                              column("leads", "Leads", "number")],
                  "rows": [[s["slot"], s["method_words"], s["outcome_words"], s["reads"], s["leads"]]
                           for s in slots]}))
        summary = f"review of {report.get('reviewed_date')}: {_noun(len(leads), 'lead')}"
        # Review of the Round 20 integration (CX-5, DOC-4): the answer links the Hunts page.
        return ToolOutcome(ok=True, summary=summary, observation=observation, artifacts=artifacts, rows=len(leads),
                           console_links=["page:hunts"])


def run_hunt_outcome(observation: Mapping[str, Any]) -> dict[str, str] | None:
    """The code outcome a ``run_hunt`` observation states (``{hunt_id, state}``), for HUNT-07's
    comparison of the model's stated state with code's (item 7 reads it)."""
    hunt_id, state = observation.get("hunt_id"), observation.get("outcome")
    if isinstance(hunt_id, str) and state in ("validated", "invalidated", "inconclusive", "failed_no_data"):
        return {"hunt_id": hunt_id, "state": str(state)}
    return None


__all__ = [
    "ENTITY_KIND_WORDS", "HUNT_FIELDS", "HuntAnalyzeInput", "HuntAnalyzeTool", "HuntLibraryTool", "HuntReportsTool",
    "METHOD_WORDS", "RunHuntInput", "RunHuntTool",
    "entity_kind_word", "kinds_line", "method_word", "review_day", "run_hunt_outcome",
]
