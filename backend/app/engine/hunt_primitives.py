"""The hunting primitives: pure request builders and folders (Round 20, HUNT SPEC 4.12.4,
HUNT-05, HUNT-D7, HUNT-D8, HUNT-D46).

One primitive call against one source is one READ (HUNT-D7). A read may send several
requests (composite pages, and for ``sequence``, ``first_seen``, ``rare`` and ``sample`` a
bounded later phase whose body is built only from the earlier phases' keys, never from new
input), never more than :data:`MAX_REQUESTS_PER_READ` and never more than the primitive's own
budget:

=================  =========================================================  ===========
Primitive          Phases                                                      Requests
=================  =========================================================  ===========
``distinct``       composite pages, then a ``terms`` ordered by cardinality    10 + 1
                   when the composite stops at 10,000 buckets (one key field)
``sequence``       composite pages, then ``top_hits`` checks in batches of 25   6 + 4
``first_seen``     composite pages, history ``filters`` of exact pairs,         4 + 6 + 1
                   prevalence
``rare``           composite pages, history ``terms`` with ``include``          3 + 1
``sample``         strata counts, the seeded draw (``random_score``)            2 + 1
``sweep``          one ``filters`` request per group of values                  4
``rarity_history`` one request                                                  1
``hour_of_week``   one request (at most 20 x 336 = 6,720 buckets)               1
=================  =========================================================  ===========

Each primitive's :meth:`Primitive.plan` is a generator: it yields a :class:`HuntRequest`
and receives the :class:`Reply` the reader got for it, so this module performs no I/O; the
read driver (``engine/hunt_reader.py``) sends every body through
``ElasticConnector._send_logs``. :meth:`Primitive.run_python` answers the same question over
a push ring's held events, except the history reads a ring cannot hold
(:class:`NotSearchable`).

Cut reads (HUNT-D8): a window request that timed out, failed a shard or hit a cap makes the
read's basis "at least" (candidates found still count); a history request that was cut
leaves its candidates "not seen in the part of the history read" (note
``not_seen_in_history_read``), which are never new or rare. Every value read is untrusted
log data (#9): keys are kept as data and bound as JSON values, never parsed as query text.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import math
import random
from collections import defaultdict
from collections.abc import Callable, Generator, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone, tzinfo
from typing import Any

from ..connectors.elastic import response_is_complete
from ..connectors.filter_grammar import count_leaves
from .time_windows import zone_for

# --------------------------------------------------------------------------- #
# Bounds
# --------------------------------------------------------------------------- #
MAX_REQUESTS_PER_READ = 12
MINUTE_MS = 60_000
HOUR_MS = 3_600_000
DAY_MS = 86_400_000
COMPOSITE_PAGE = 1_000
PRECISION_THRESHOLD = 3_000
DISTINCT_PAGES = 10
DISTINCT_RANK_SIZE = 500
DISTINCT_RANK_SHARD_SIZE = 2_500
SEQUENCE_PAGES = 6
SEQUENCE_KEYS = 100
SEQUENCE_BATCH = 25
SEQUENCE_HITS = 50
FIRST_SEEN_PAGES = 4
FIRST_SEEN_PAIRS_PER_REQUEST = 500
FIRST_SEEN_HISTORY_REQUESTS = 6
PREVALENCE_VALUES = 200
RARE_PAGES = 3
RARE_HISTORY_VALUES = 200
RARE_SHARE = 0.001
SAMPLE_PAGES = 2
SAMPLE_PER_STRATUM = 20
SAMPLE_OVER = 1_000_000
SAMPLE_TARGET = 100_000
SWEEP_REQUESTS = 4
SWEEP_LEAVES = 1_000
SWEEP_HITS = 3
RARITY_VALUES = 100
RARITY_FIELDS: tuple[str, ...] = ("process.name", "dns.question.name", "user_agent.original")
HOUR_ENTITIES = 20
HOUR_DAYS = 14
MAX_CANDIDATES = 500
#: What a sampled or matched row carries to a model (identity fields only, #7).
SAMPLE_SOURCE_FIELDS: tuple[str, ...] = (
    "@timestamp", "source.ip", "destination.ip", "destination.port", "user.name", "host.name",
    "event.category", "event.action", "event.outcome", "event.dataset", "event.module", "process.name",
    "dns.question.name", "url.domain", "url.path", "user_agent.original",
)
#: What the daily review's sample keeps (the identity fields and ``event.ingested`` for its
#: late-data check, HUNT SPEC 4.12.5 step 6; the review never sends a row to a model).
REVIEW_SOURCE_FIELDS: tuple[str, ...] = (*SAMPLE_SOURCE_FIELDS, "event.ingested")
NOT_SEEN_IN_HISTORY_READ = "not_seen_in_history_read"
#: The sentence a cut history read's candidate carries (HUNT-D8).
NOT_SEEN_SENTENCE = "not seen in the part of the history read"
RING_HISTORY_SENTENCE = "keeps only its newest 500 events, so it cannot answer a history read"
#: The per-primitive request budgets (HUNT SPEC 4.12.4), each at most 12.
BUDGETS: dict[str, int] = {
    "distinct": DISTINCT_PAGES + 1,
    "sequence": SEQUENCE_PAGES + SEQUENCE_KEYS // SEQUENCE_BATCH,
    "first_seen": FIRST_SEEN_PAGES + FIRST_SEEN_HISTORY_REQUESTS + 1,
    "rare": RARE_PAGES + 1,
    "sample": SAMPLE_PAGES + 1,
    "sweep": SWEEP_REQUESTS,
    "rarity_history": 1,
    "hour_of_week": 1,
}
assert all(v <= MAX_REQUESTS_PER_READ for v in BUDGETS.values())


class NotSearchable(Exception):
    """This source cannot answer the primitive (a push ring asked for history): no count,
    never a zero."""

    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(reason)


# --------------------------------------------------------------------------- #
# Requests, replies and results
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class HuntRequest:
    """One request body of a read. ``phase`` names it (``window``, ``ranked``, ``check``,
    ``history``, ``prevalence``, ``strata``, ``draw``, ``sweep``); ``history`` marks a
    request whose cut leaves its candidates "not seen in the part of the history read"."""

    phase: str
    body: dict[str, Any]
    history: bool = False


@dataclass(frozen=True)
class Reply:
    """What the reader got for one request: the answer (``{}`` when none came), whether it
    answered from all of its data, and whether it failed (an error or the read's deadline)."""

    body: Mapping[str, Any]
    complete: bool = True
    failed: bool = False

    @classmethod
    def of(cls, resp: Any) -> "Reply":
        body = resp if isinstance(resp, Mapping) else {}
        return cls(body=body, complete=response_is_complete(body))

    @classmethod
    def failure(cls) -> "Reply":
        return cls(body={}, complete=False, failed=True)

    @property
    def ok(self) -> bool:
        return not self.failed

    def aggs(self) -> Mapping[str, Any]:
        out = self.body.get("aggregations") if isinstance(self.body, Mapping) else None
        return out if isinstance(out, Mapping) else {}


@dataclass
class Candidate:
    """One code-computed hunt candidate: its key (field to value), counts and references."""

    key: dict[str, str]
    count: int = 0
    distinct: int | None = None
    first_ms: int | None = None
    last_ms: int | None = None
    refs: list[dict[str, Any]] = field(default_factory=list)
    detail: dict[str, Any] = field(default_factory=dict)
    note: str | None = None
    approximate: bool = False
    raw_key: dict[str, Any] = field(default_factory=dict, repr=False)

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"key": dict(self.key), "count": int(self.count)}
        if self.distinct is not None:
            out["distinct"] = int(self.distinct)
        if self.first_ms is not None:
            out["first"] = iso_ms(self.first_ms)
        if self.last_ms is not None:
            out["last"] = iso_ms(self.last_ms)
        if self.detail:
            out.update({k: v for k, v in self.detail.items() if k not in out})
        if self.note:
            out["note"] = self.note
        if self.approximate:
            out["approximate"] = True
        return out


@dataclass
class PrimitiveResult:
    """What one read found. ``window_cut`` and ``history_cut`` follow HUNT-D8; ``rows`` are
    the documents a read returned (a sample, a sequence check), ``kinds`` the record kind
    counts of the window population when the read could split them."""

    primitive: str
    candidates: list[Candidate] = field(default_factory=list)
    possible: int = 0
    window_total: int | None = None
    window_cut: bool = False
    history_cut: bool = False
    capped: bool = False
    requests: int = 0
    notes: list[str] = field(default_factory=list)
    rows: list[dict[str, Any]] = field(default_factory=list)
    kinds: dict[str, int] | None = None
    history_from_ms: int | None = None
    extra: dict[str, Any] = field(default_factory=dict)
    nothing: str | None = None

    @property
    def basis(self) -> str:
        return "at_least" if (self.window_cut or self.history_cut or self.capped) else "exact"

    @property
    def cut(self) -> bool:
        return self.window_cut or self.history_cut or self.capped

    def note(self, text: str) -> None:
        if text and text not in self.notes:
            self.notes.append(text)


# --------------------------------------------------------------------------- #
# Values
# --------------------------------------------------------------------------- #
def iso_ms(ms: int | float | None) -> str:
    if ms is None:
        return ""
    return datetime.fromtimestamp(int(ms) / 1000.0, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def key_text(value: Any) -> str:
    """A key as text: integral numbers without ``.0``, booleans in lower case."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def as_ms(value: Any) -> int | None:
    """An aggregation value or a document's time as epoch milliseconds."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value) if math.isfinite(value) else None
    if isinstance(value, str):
        from ..utils import parse_es_timestamp

        dt = parse_es_timestamp(value)
        return int(dt.timestamp() * 1000) if dt is not None else None
    return None


def dotted(doc: Any, path: str) -> Any:
    if not isinstance(doc, Mapping):
        return None
    if path in doc:
        return doc[path]
    cur: Any = doc
    for part in path.split("."):
        if isinstance(cur, Mapping) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def scalars(doc: Any, path: str) -> list[Any]:
    raw = dotted(doc, path)
    items = raw if isinstance(raw, list) else [raw]
    out: list[Any] = []
    for item in items:
        if item is None or isinstance(item, (dict, list)) or item == "":
            continue
        if item not in out:
            out.append(item)
    return out


def network_of(value: Any) -> str | None:
    """An address as its /24 (IPv4) or /64 (IPv6) range; ``None`` when it is not one."""
    try:
        addr = ipaddress.ip_address(str(value).strip())
    except ValueError:
        return None
    prefix = 24 if addr.version == 4 else 64
    return str(ipaddress.ip_network(f"{addr}/{prefix}", strict=False))


def _sorted_body(body: Mapping[str, Any]) -> str:
    return json.dumps(body, sort_keys=True, separators=(",", ":"), default=str)


def body_sha256(body: Mapping[str, Any]) -> str:
    return hashlib.sha256(_sorted_body(body).encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------- #
# The scope every request of one read filters on
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class Scope:
    """One native read's common filters, built by the reader per source: the window
    ``[from_ms, to_ms)`` on ``time_field``, the record kind's indices, the compiled ``where``
    and the source's carve-outs (``filters``), what is left out (``must_not``: the review's
    ``event.kind`` alert and signal), and the indices of each kind (``kind_split``) the first
    window request counts the population by."""

    from_ms: int
    to_ms: int
    time_field: str = "@timestamp"
    filters: tuple[dict[str, Any], ...] = ()
    must_not: tuple[dict[str, Any], ...] = ()
    kind_split: Mapping[str, Sequence[str]] | None = None
    #: ``index -> feed id`` (the strata of ``sample``); ``other`` when an index has no feed.
    feed_of: Callable[[str], str] | None = None
    source_id: str = ""

    def range(self, from_ms: int | None = None, to_ms: int | None = None) -> dict[str, Any]:
        return {"range": {self.time_field: {"gte": int(self.from_ms if from_ms is None else from_ms),
                                            "lt": int(self.to_ms if to_ms is None else to_ms),
                                            "format": "epoch_millis"}}}

    def query(self, *, from_ms: int | None = None, to_ms: int | None = None,
              extra: Sequence[dict[str, Any]] = ()) -> dict[str, Any]:
        bool_q: dict[str, Any] = {"filter": [self.range(from_ms, to_ms), *self.filters, *extra]}
        if self.must_not:
            bool_q["must_not"] = list(self.must_not)
        return {"bool": bool_q}

    def kinds_agg(self) -> dict[str, Any] | None:
        split = {k: list(v) for k, v in (self.kind_split or {}).items() if v}
        if len(split) < 2:
            return None
        return {"filters": {"filters": {k: {"terms": {"_index": v}} for k, v in split.items()}}}

    def first_body(self, body: dict[str, Any]) -> dict[str, Any]:
        """The first window request also counts the population (and by kind)."""
        body["track_total_hits"] = True
        agg = self.kinds_agg()
        if agg is not None:
            body.setdefault("aggs", {})["kinds"] = agg
        return body


def read_kinds(reply: Reply, scope: Scope) -> dict[str, int] | None:
    split = scope.kind_split or {}
    buckets = (reply.aggs().get("kinds") or {}).get("buckets") if reply.ok else None
    if isinstance(buckets, Mapping):
        return {k: int((buckets.get(k) or {}).get("doc_count") or 0) for k in split if split.get(k)}
    single = [k for k, v in split.items() if v]
    total = hits_total(reply)
    if len(single) == 1 and total is not None:
        return {single[0]: total}
    return None


def hits_total(reply: Reply) -> int | None:
    hits = reply.body.get("hits") if isinstance(reply.body, Mapping) else None
    total = hits.get("total") if isinstance(hits, Mapping) else None
    if isinstance(total, Mapping):
        try:
            return int(total.get("value") or 0)
        except (TypeError, ValueError):
            return None
    if isinstance(total, int):
        return total
    return None


@dataclass
class HeldEvent:
    """One event a push ring holds, as the Python paths read it: its document, time, index,
    id and record kind (and the identity values the grammar's Python form reads)."""

    source: Mapping[str, Any]
    timestamp_millis: int
    index: str = ""
    id: str = ""
    record_kind: str = "undeclared"
    index_role: str | None = None
    feed_id: str = ""
    severity: float | None = None
    ip: str | None = None
    user: str | None = None
    host: str | None = None
    score: float | None = None


@dataclass(frozen=True)
class RingScope:
    """A ring read's matchers (each ``None``: everything) and its window."""

    from_ms: int
    to_ms: int
    where: Callable[[HeldEvent], bool] | None = None
    first: Callable[[HeldEvent], bool] | None = None
    then: Callable[[HeldEvent], bool] | None = None
    source_id: str = ""

    def in_window(self, ev: HeldEvent, *, lookback_ms: int = 0) -> bool:
        return self.from_ms - lookback_ms <= ev.timestamp_millis < self.to_ms

    def kept(self, events: Sequence[HeldEvent], *, lookback_ms: int = 0) -> list[HeldEvent]:
        return [ev for ev in events if self.in_window(ev, lookback_ms=lookback_ms)
                and (self.where is None or self.where(ev))]


def event_ref(source_id: str, index: Any, doc_id: Any, at_ms: int | None) -> dict[str, Any]:
    return {"source_id": str(source_id or ""), "index": str(index or ""), "id": str(doc_id or ""),
            "at": iso_ms(at_ms) if at_ms is not None else None}


def hit_row(hit: Mapping[str, Any], time_field: str = "@timestamp",
            fields: Sequence[str] = SAMPLE_SOURCE_FIELDS) -> dict[str, Any]:
    """A ``top_hits`` hit as a row: its index, id, score, time and identity fields."""
    src = hit.get("_source") if isinstance(hit.get("_source"), Mapping) else {}
    return {"index": str(hit.get("_index") or ""), "id": str(hit.get("_id") or ""),
            "score": hit.get("_score"), "at_ms": as_ms(dotted(src, time_field)),
            "source": {k: v for k in fields if (v := dotted(src, k)) is not None}}


def held_row(ev: HeldEvent, fields: Sequence[str] = SAMPLE_SOURCE_FIELDS) -> dict[str, Any]:
    return {"index": ev.index, "id": ev.id, "score": ev.score, "at_ms": ev.timestamp_millis,
            "record_kind": ev.record_kind,
            "source": {k: v for k in fields if (v := dotted(ev.source, k)) is not None}}


def _composite(sources: Sequence[tuple[str, str]], *, size: int = COMPOSITE_PAGE, after: Any = None,
               missing: bool = False) -> dict[str, Any]:
    spec: dict[str, Any] = {"size": int(size), "sources": [
        {name: {"terms": {"field": path, **({"missing_bucket": True} if missing and path != "_index" else {})}}}
        for name, path in sources]}
    if after:
        spec["after"] = dict(after)
    return spec


def _buckets(agg: Any) -> list[Mapping[str, Any]]:
    if not isinstance(agg, Mapping):
        return []
    buckets = agg.get("buckets")
    return [b for b in buckets if isinstance(b, Mapping)] if isinstance(buckets, list) else []


def _value(agg: Any) -> Any:
    return agg.get("value") if isinstance(agg, Mapping) else None


# --------------------------------------------------------------------------- #
# The primitive base
# --------------------------------------------------------------------------- #
class Primitive:
    """A hunting primitive. ``plan`` yields requests and receives replies; ``run_python``
    answers over held ring events. ``result`` is filled by either."""

    name: str = ""
    phases: tuple[str, ...] = ()
    #: Whether a push ring can answer it in Python (the history reads cannot).
    ring_ok: bool = False

    def __init__(self) -> None:
        self.result = PrimitiveResult(primitive=self.name)

    @property
    def budget(self) -> int:
        return BUDGETS[self.name]

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:  # pragma: no cover - abstract
        raise NotImplementedError

    def run_python(self, events: Sequence[HeldEvent], scope: RingScope) -> None:
        raise NotSearchable(RING_HISTORY_SENTENCE)

    # Shared helpers --------------------------------------------------------
    def _window_reply(self, reply: Reply) -> bool:
        """Note a window reply; False when it failed (the read stops)."""
        if not reply.ok:
            self.result.window_cut = True
            self.result.note("a request of this read did not answer, so its figures are a lower bound")
            return False
        if not reply.complete:
            self.result.window_cut = True
            self.result.note("part of the data did not answer (a timed-out search or a failed shard), so the "
                             "figures are a lower bound")
        return True

    def _first_reply(self, reply: Reply, scope: Scope) -> None:
        self.result.window_total = hits_total(reply)
        self.result.kinds = read_kinds(reply, scope)

    def _history_reply(self, reply: Reply) -> bool:
        if not reply.ok or not reply.complete:
            self.result.history_cut = True
            self.result.note("part of the history did not answer, so a value not found there is only not seen in "
                             "the part of the history read")
        return reply.ok


def _pages(make_body: Callable[[Any], dict[str, Any]], max_pages: int, agg_name: str, prim: Primitive,
           scope: Scope, *, first: bool = True) -> Generator[HuntRequest, Reply, list[Mapping[str, Any]]]:
    """Composite pages (``size`` 1,000) until a short page or ``max_pages``; a full last page
    marks the read capped (HUNT-D8)."""
    out: list[Mapping[str, Any]] = []
    after = None
    for page in range(max_pages):
        body = make_body(after)
        if page == 0 and first:
            scope.first_body(body)
        reply = yield HuntRequest("window", body)
        if page == 0 and first:
            prim._first_reply(reply, scope)
        if not prim._window_reply(reply):
            return out
        agg = reply.aggs().get(agg_name)
        buckets = _buckets(agg)
        out.extend(buckets)
        size = int(((body.get("aggs") or {}).get(agg_name) or {}).get("composite", {}).get("size") or COMPOSITE_PAGE)
        after = agg.get("after_key") if isinstance(agg, Mapping) else None
        if len(buckets) < size or not after:
            return out
    prim.result.capped = True
    prim.result.note(f"the read stopped at {max_pages * COMPOSITE_PAGE:,} groups, so there may be more")
    return out


def _raw_key(bucket: Mapping[str, Any], names: Sequence[str]) -> dict[str, Any]:
    key = bucket.get("key") if isinstance(bucket.get("key"), Mapping) else {}
    return {n: key.get(n) for n in names}


def _key_of(raw: Mapping[str, Any], fields: Sequence[str], names: Sequence[str]) -> dict[str, str]:
    return {f: key_text(raw.get(n)) for f, n in zip(fields, names)}


def _key_names(fields: Sequence[str]) -> list[str]:
    return [f"k{i}" for i in range(len(fields))]


def _python_keys(ev: HeldEvent, fields: Sequence[str]) -> list[tuple[Any, ...]]:
    combos: list[tuple[Any, ...]] = [()]
    for f in fields:
        values = scalars(ev.source, f)
        if not values:
            return []
        combos = [c + (v,) for c in combos for v in values]
    return list(dict.fromkeys(combos))


def _top(candidates: list[Candidate], key: Callable[[Candidate], Any]) -> list[Candidate]:
    return sorted(candidates, key=key)[:MAX_CANDIDATES]


def _key_sort(c: Candidate) -> tuple[str, ...]:
    return tuple(c.key.values())


# --------------------------------------------------------------------------- #
# distinct
# --------------------------------------------------------------------------- #
class Distinct(Primitive):
    """Keys (one or two fields) with at least ``min_distinct`` distinct values of ``target``
    and ``min_count`` events. ``cardinality`` at ``precision_threshold`` 3,000 is near exact
    below it and labelled approximate above (HUNT-D8)."""

    name = "distinct"
    phases = ("window", "ranked")
    ring_ok = True

    def __init__(self, by: Sequence[str], target: str, *, min_distinct: int = 2, min_count: int = 1) -> None:
        super().__init__()
        self.by = list(by)
        self.target = target
        self.min_distinct = int(min_distinct)
        self.min_count = int(min_count)

    def _subaggs(self, time_field: str) -> dict[str, Any]:
        return {"distinct": {"cardinality": {"field": self.target, "precision_threshold": PRECISION_THRESHOLD}},
                "first": {"min": {"field": time_field}}, "last": {"max": {"field": time_field}}}

    def window_body(self, scope: Scope, after: Any = None) -> dict[str, Any]:
        names = _key_names(self.by)
        return {"size": 0, "query": scope.query(), "aggs": {"keys": {
            "composite": _composite(list(zip(names, self.by)), after=after),
            "aggs": self._subaggs(scope.time_field)}}}

    def ranked_body(self, scope: Scope) -> dict[str, Any]:
        return {"size": 0, "query": scope.query(), "aggs": {"ranked": {
            "terms": {"field": self.by[0], "size": DISTINCT_RANK_SIZE, "shard_size": DISTINCT_RANK_SHARD_SIZE,
                      "order": [{"distinct": "desc"}]},
            "aggs": self._subaggs(scope.time_field)}}}

    def _candidate(self, key: dict[str, str], raw: dict[str, Any], count: int, distinct: int,
                   first: Any, last: Any, *, approximate: bool = False) -> Candidate | None:
        if distinct < self.min_distinct or count < self.min_count:
            return None
        return Candidate(key=key, count=count, distinct=distinct, first_ms=as_ms(first), last_ms=as_ms(last),
                         approximate=approximate or distinct >= PRECISION_THRESHOLD, raw_key=raw)

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        names = _key_names(self.by)
        buckets = yield from _pages(lambda after: self.window_body(scope, after), DISTINCT_PAGES, "keys", self,
                                    scope)
        found: dict[tuple[str, ...], Candidate] = {}
        for b in buckets:
            raw = _raw_key(b, names)
            key = _key_of(raw, self.by, names)
            cand = self._candidate(key, raw, int(b.get("doc_count") or 0), int(_value(b.get("distinct")) or 0),
                                   _value(b.get("first")), _value(b.get("last")))
            if cand is not None:
                found[tuple(key.values())] = cand
        self.result.possible = len(buckets)
        if self.result.capped and len(self.by) == 1:
            reply = yield HuntRequest("ranked", self.ranked_body(scope))
            if self._window_reply(reply):
                for b in _buckets(reply.aggs().get("ranked")):
                    raw = {names[0]: b.get("key")}
                    key = _key_of(raw, self.by, names)
                    if tuple(key.values()) in found:
                        continue
                    cand = self._candidate(key, raw, int(b.get("doc_count") or 0),
                                           int(_value(b.get("distinct")) or 0), _value(b.get("first")),
                                           _value(b.get("last")), approximate=True)
                    if cand is not None:
                        found[tuple(key.values())] = cand
                self.result.note("the keys past the read's limit were ranked by their distinct count, an "
                                 "approximate ranking")
        self.result.candidates = _top(list(found.values()), lambda c: (-(c.distinct or 0), -c.count, _key_sort(c)))

    def run_python(self, events: Sequence[HeldEvent], scope: RingScope) -> None:
        groups: dict[tuple[Any, ...], list[HeldEvent]] = defaultdict(list)
        kept = scope.kept(events)
        for ev in kept:
            for combo in _python_keys(ev, self.by):
                groups[combo].append(ev)
        self.result.window_total = len(kept)
        out: list[Candidate] = []
        for combo, evs in groups.items():
            values = {key_text(v) for ev in evs for v in scalars(ev.source, self.target)}
            key = {f: key_text(v) for f, v in zip(self.by, combo)}
            cand = self._candidate(key, dict(zip(_key_names(self.by), combo)), len(evs), len(values),
                                   min(e.timestamp_millis for e in evs), max(e.timestamp_millis for e in evs))
            if cand is not None:
                out.append(cand)
        self.result.possible = len(groups)
        self.result.candidates = _top(out, lambda c: (-(c.distinct or 0), -c.count, _key_sort(c)))


# --------------------------------------------------------------------------- #
# sequence
# --------------------------------------------------------------------------- #
def sequence_match(firsts: Sequence[int], thens: Sequence[int], within_ms: int, min_first: int, *,
                   not_before_ms: int | None = None) -> tuple[int, int] | None:
    """``(first, then)`` instants of the earliest "A then B within W" (some ``then`` at or
    after at least ``min_first`` ``first`` events no more than ``within_ms`` before it), or
    ``None``. ``not_before_ms``: the ``then`` must fall at or after it (the window start)."""
    fs = sorted(int(f) for f in firsts)
    for t in sorted(int(x) for x in thens):
        if not_before_ms is not None and t < not_before_ms:
            continue
        inside = [f for f in fs if t - within_ms <= f <= t]
        if len(inside) >= max(1, int(min_first)):
            return inside[-1], t
    return None


class SequencePrimitive(Primitive):
    """Keys with a ``first`` event then a ``then`` event within ``within``: phase 1 finds
    keys with a possible order (``min`` and ``max`` of the time per condition), phase 2 reads
    the times of at most 50 events of each condition for at most 100 keys and checks the order
    in Python (a key with more events reads "checked the first 50", an "at least" result)."""

    name = "sequence"
    phases = ("window", "check")
    ring_ok = True

    def __init__(self, by: Sequence[str], first: dict[str, Any] | None, then: dict[str, Any] | None, *,
                 within_ms: int, min_first: int = 1, lookback_ms: int = 0) -> None:
        super().__init__()
        self.by = list(by)
        self.first = first or {"match_all": {}}
        self.then = then or {"match_all": {}}
        self.within_ms = int(within_ms)
        self.min_first = max(1, int(min_first))
        self.lookback_ms = max(0, int(lookback_ms))

    def _either(self) -> dict[str, Any]:
        return {"bool": {"should": [self.first, self.then], "minimum_should_match": 1}}

    def window_body(self, scope: Scope, after: Any = None) -> dict[str, Any]:
        names = _key_names(self.by)
        ts = scope.time_field
        span = {"min": {"min": {"field": ts}}, "max": {"max": {"field": ts}}}
        return {"size": 0, "query": scope.query(from_ms=scope.from_ms - self.lookback_ms, extra=[self._either()]),
                "aggs": {"keys": {"composite": _composite(list(zip(names, self.by)), after=after), "aggs": {
                    "first": {"filter": self.first, "aggs": dict(span)},
                    "then": {"filter": self.then, "aggs": dict(span)}}}}}

    def check_body(self, scope: Scope, keys: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        names = _key_names(self.by)
        should = [{"bool": {"filter": [{"term": {f: raw[n]}} for f, n in zip(self.by, names)]}} for raw in keys]
        hits = {"top_hits": {"size": SEQUENCE_HITS, "sort": [{scope.time_field: "asc"}],
                             "_source": {"includes": [scope.time_field, *[f for f in SAMPLE_SOURCE_FIELDS
                                                                          if f != scope.time_field]]}}}
        return {"size": 0, "query": scope.query(from_ms=scope.from_ms - self.lookback_ms, extra=[
            self._either(), {"bool": {"should": should, "minimum_should_match": 1}}]),
            "aggs": {"keys": {"composite": _composite(list(zip(names, self.by)), size=SEQUENCE_BATCH), "aggs": {
                "first": {"filter": self.first, "aggs": {"hits": hits}},
                "then": {"filter": self.then, "aggs": {"hits": hits}}}}}}

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        names = _key_names(self.by)
        buckets = yield from _pages(lambda after: self.window_body(scope, after), SEQUENCE_PAGES, "keys", self,
                                    scope)
        possible: list[tuple[Mapping[str, Any], int]] = []
        for b in buckets:
            first, then = b.get("first") or {}, b.get("then") or {}
            fcount, tcount = int(first.get("doc_count") or 0), int(then.get("doc_count") or 0)
            fmin, tmax = as_ms(_value(first.get("min"))), as_ms(_value(then.get("max")))
            if fcount >= self.min_first and tcount >= 1 and fmin is not None and tmax is not None and tmax >= fmin:
                possible.append((_raw_key(b, names), fcount + tcount))
        self.result.possible = len(possible)
        possible.sort(key=lambda p: (-p[1], tuple(key_text(v) for v in p[0].values())))
        if len(possible) > SEQUENCE_KEYS:
            self.result.capped = True
            self.result.note(f"{len(possible):,} keys could hold the order; the first {SEQUENCE_KEYS} were checked")
        found: list[Candidate] = []
        for start in range(0, min(len(possible), SEQUENCE_KEYS), SEQUENCE_BATCH):
            batch = [raw for raw, _n in possible[start:start + SEQUENCE_BATCH]]
            reply = yield HuntRequest("check", self.check_body(scope, batch))
            if not self._window_reply(reply):
                break
            for b in _buckets(reply.aggs().get("keys")):
                cand = self._check_bucket(b, names, scope)
                if cand is not None:
                    found.append(cand)
        self.result.candidates = _top(found, lambda c: (-c.count, _key_sort(c)))

    def _check_bucket(self, b: Mapping[str, Any], names: Sequence[str], scope: Scope) -> Candidate | None:
        raw = _raw_key(b, names)
        rows: dict[str, list[dict[str, Any]]] = {}
        totals: dict[str, int] = {}
        for part in ("first", "then"):
            agg = b.get(part) or {}
            totals[part] = int(agg.get("doc_count") or 0)
            hits = ((agg.get("hits") or {}).get("hits") or {}).get("hits") or []
            rows[part] = [hit_row(h, scope.time_field) for h in hits if isinstance(h, Mapping)]
        firsts = [r["at_ms"] for r in rows["first"] if r["at_ms"] is not None]
        thens = [r["at_ms"] for r in rows["then"] if r["at_ms"] is not None]
        partial = totals["first"] > SEQUENCE_HITS or totals["then"] > SEQUENCE_HITS
        if partial:
            self.result.capped = True
            self.result.note(f"a key with more than {SEQUENCE_HITS} events of a condition was checked on its first "
                             f"{SEQUENCE_HITS}")
        matched = sequence_match(firsts, thens, self.within_ms, self.min_first, not_before_ms=scope.from_ms)
        if matched is None:
            return None
        f_at, t_at = matched
        refs = [event_ref(scope.source_id, r["index"], r["id"], r["at_ms"]) for part, at in (("first", f_at),
                                                                                              ("then", t_at))
                for r in rows[part] if r["at_ms"] == at][:2]
        self.result.rows.extend(r for part in ("first", "then") for r in rows[part] if r["at_ms"] in (f_at, t_at))
        return Candidate(key=_key_of(raw, self.by, names), count=totals["first"] + totals["then"],
                         first_ms=min(firsts) if firsts else None, last_ms=max(thens) if thens else None,
                         refs=refs, raw_key=raw, approximate=partial,
                         detail={"firsts": totals["first"], "thens": totals["then"], "first_at": iso_ms(f_at),
                                 "then_at": iso_ms(t_at), **({"checked_first": SEQUENCE_HITS} if partial else {})})

    def run_python(self, events: Sequence[HeldEvent], scope: RingScope) -> None:
        kept = scope.kept(events, lookback_ms=self.lookback_ms)
        groups: dict[tuple[Any, ...], dict[str, list[HeldEvent]]] = defaultdict(lambda: {"first": [], "then": []})
        for ev in kept:
            is_first = scope.first is None or scope.first(ev)
            is_then = scope.then is None or scope.then(ev)
            if not (is_first or is_then):
                continue
            for combo in _python_keys(ev, self.by):
                if is_first:
                    groups[combo]["first"].append(ev)
                if is_then:
                    groups[combo]["then"].append(ev)
        self.result.window_total = len(kept)
        out: list[Candidate] = []
        for combo, parts in groups.items():
            matched = sequence_match([e.timestamp_millis for e in parts["first"]],
                                     [e.timestamp_millis for e in parts["then"]], self.within_ms, self.min_first,
                                     not_before_ms=scope.from_ms)
            if matched is None:
                continue
            f_at, t_at = matched
            refs = [event_ref(scope.source_id, e.index, e.id, e.timestamp_millis)
                    for part, at in (("first", f_at), ("then", t_at)) for e in parts[part]
                    if e.timestamp_millis == at][:2]
            out.append(Candidate(
                key={f: key_text(v) for f, v in zip(self.by, combo)},
                count=len(parts["first"]) + len(parts["then"]),
                first_ms=min(e.timestamp_millis for e in parts["first"]),
                last_ms=max(e.timestamp_millis for e in parts["then"]), refs=refs,
                raw_key=dict(zip(_key_names(self.by), combo)),
                detail={"firsts": len(parts["first"]), "thens": len(parts["then"]), "first_at": iso_ms(f_at),
                        "then_at": iso_ms(t_at)}))
        self.result.possible = len(groups)
        self.result.candidates = _top(out, lambda c: (-c.count, _key_sort(c)))



# --------------------------------------------------------------------------- #
# first_seen
# --------------------------------------------------------------------------- #
def _is_ip_path(path: str) -> bool:
    return path == "ip" or path.endswith(".ip")


#: Said when ``pair_range`` ``network`` meets an address field the source does not map as ``ip``.
NOT_IP_TYPED_NOTE = ("{fields} is not mapped as an address on this source, so its pairs compare exact values, "
                     "not ranges")


class FirstSeen(Primitive):
    """Pairs (two fields) in the window that the history ``[start - history_days, start)``
    does not hold. With ``pair_range`` ``network`` an address in the pair compares as its /24
    or /64 range (HUNT-D10). The history check is a ``filters`` aggregation of exact pairs,
    at most 500 a request, which a bucket cap cannot cut (HUNT-D46); the prevalence request
    counts, for each second value, the distinct first values its history holds.

    ``field_types`` (field to its mapping family, ``FieldCap.family``, from the source's field
    capabilities): a range is a CIDR ``term``, which Elasticsearch applies as a range only on
    an ``ip`` field (on a ``keyword`` field it matches the literal text, so every pair would
    read as new). A pair field is folded only when it is typed ``ip``; one typed otherwise
    compares exact values, said in a note. A field whose type is not known (no capabilities)
    is folded when its name is an address field (``ip`` or ``*.ip``), as in ECS."""

    name = "first_seen"
    phases = ("window", "history", "prevalence")

    def __init__(self, pair: Sequence[str], *, pair_range: str = "exact", history_days: int = 14,
                 field_types: Mapping[str, str | None] | None = None) -> None:
        super().__init__()
        self.pair = list(pair)[:2]
        self.pair_range = pair_range if pair_range in ("exact", "network") else "exact"
        self.history_days = max(1, int(history_days))
        self.field_types = dict(field_types or {})

    def folds(self, path: str) -> bool:
        """Whether one pair member compares as its range (``pair_range`` ``network``)."""
        if self.pair_range != "network":
            return False
        family = self.field_types.get(path)
        if family is not None:
            return family == "ip"
        return _is_ip_path(path)

    def _fold(self, path: str, value: Any) -> tuple[str, Any]:
        """``(key text, term value)`` of one pair member: an address as its range when asked."""
        if self.folds(path):
            net = network_of(value)
            if net is not None:
                return net, net
        return key_text(value), value

    def window_body(self, scope: Scope, after: Any = None) -> dict[str, Any]:
        names = _key_names(self.pair)
        ts = scope.time_field
        return {"size": 0, "query": scope.query(), "aggs": {"keys": {
            "composite": _composite(list(zip(names, self.pair)), after=after),
            "aggs": {"first": {"min": {"field": ts}}, "last": {"max": {"field": ts}}}}}}

    def history_from(self, scope: Scope) -> int:
        return scope.from_ms - self.history_days * DAY_MS

    def history_body(self, scope: Scope, pairs: Sequence[tuple[Any, Any]], offset: int,
                     *, earliest: bool) -> dict[str, Any]:
        named = {f"p{offset + i}": {"bool": {"filter": [{"term": {self.pair[0]: a}}, {"term": {self.pair[1]: b}}]}}
                 for i, (a, b) in enumerate(pairs)}
        body: dict[str, Any] = {"size": 0, "query": scope.query(from_ms=self.history_from(scope), to_ms=scope.from_ms),
                                "aggs": {"pairs": {"filters": {"filters": named}}}}
        if earliest:
            body["aggs"]["earliest"] = {"min": {"field": scope.time_field}}
        return body

    def prevalence_body(self, scope: Scope, seconds: Sequence[Any]) -> dict[str, Any]:
        named = {f"v{i}": {"term": {self.pair[1]: v}} for i, v in enumerate(seconds)}
        return {"size": 0, "query": scope.query(from_ms=self.history_from(scope), to_ms=scope.from_ms),
                "aggs": {"seconds": {"filters": {"filters": named}, "aggs": {
                    "firsts": {"cardinality": {"field": self.pair[0], "precision_threshold": PRECISION_THRESHOLD}}}}}}

    def _history_days(self, scope: Scope, earliest: Any) -> None:
        ms = as_ms(earliest)
        self.result.history_from_ms = ms
        if ms is None:
            days = 0
        else:
            days = min(self.history_days, max(0, math.ceil((scope.from_ms - ms) / DAY_MS)))
        self.result.extra["history_days_available"] = days
        if days < self.history_days:
            self.result.note(f"History: {days} days (the source keeps no older events)")

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        names = _key_names(self.pair)
        unfolded = [f for f in self.pair if self.pair_range == "network" and _is_ip_path(f) and not self.folds(f)]
        if unfolded:
            self.result.note(NOT_IP_TYPED_NOTE.format(fields=", ".join(unfolded)))
        buckets = yield from _pages(lambda after: self.window_body(scope, after), FIRST_SEEN_PAGES, "keys", self,
                                    scope)
        pairs: dict[tuple[str, str], dict[str, Any]] = {}
        for b in buckets:
            raw = _raw_key(b, names)
            (ka, va), (kb, vb) = self._fold(self.pair[0], raw[names[0]]), self._fold(self.pair[1], raw[names[1]])
            held = pairs.setdefault((ka, kb), {"terms": (va, vb), "count": 0, "first": None, "last": None})
            held["count"] += int(b.get("doc_count") or 0)
            for part, pick in (("first", min), ("last", max)):
                ms = as_ms(_value(b.get(part)))
                if ms is not None:
                    held[part] = ms if held[part] is None else pick(held[part], ms)
        self.result.possible = len(pairs)
        ordered = sorted(pairs)
        limit = FIRST_SEEN_PAIRS_PER_REQUEST * FIRST_SEEN_HISTORY_REQUESTS
        if len(ordered) > limit:
            self.result.history_cut = True
            self.result.note(f"{len(ordered):,} pairs were in the window; the history of the first {limit:,} was read")
        seen: dict[tuple[str, str], bool | None] = {}
        for i, start in enumerate(range(0, min(len(ordered), limit), FIRST_SEEN_PAIRS_PER_REQUEST)):
            chunk = ordered[start:start + FIRST_SEEN_PAIRS_PER_REQUEST]
            reply = yield HuntRequest("history", self.history_body(
                scope, [pairs[k]["terms"] for k in chunk], start, earliest=i == 0), history=True)
            ok = self._history_reply(reply)
            if i == 0 and ok:
                self._history_days(scope, _value(reply.aggs().get("earliest")))
            buckets_by_name = (reply.aggs().get("pairs") or {}).get("buckets") if ok else None
            complete = ok and reply.complete
            for j, k in enumerate(chunk):
                count = int(((buckets_by_name or {}).get(f"p{start + j}") or {}).get("doc_count") or 0) \
                    if isinstance(buckets_by_name, Mapping) else 0
                seen[k] = True if count > 0 else (False if complete else None)
            if not ok:
                break
        if not ordered:
            # No pair in the window: the history is not read; its length is not known.
            self.result.extra["history_days_available"] = None
        candidates: list[Candidate] = []
        for k in ordered:
            state = seen.get(k, None)
            if state is True:
                continue
            if k not in seen:
                continue
            held = pairs[k]
            cand = Candidate(key={self.pair[0]: k[0], self.pair[1]: k[1]}, count=held["count"],
                             first_ms=held["first"], last_ms=held["last"],
                             raw_key={"a": held["terms"][0], "b": held["terms"][1]})
            if state is None:
                cand.note = NOT_SEEN_IN_HISTORY_READ
            candidates.append(cand)
        real = [c for c in candidates if c.note is None]
        seconds = list(dict.fromkeys(c.raw_key["b"] for c in real))[:PREVALENCE_VALUES]
        if seconds:
            reply = yield HuntRequest("prevalence", self.prevalence_body(scope, seconds), history=True)
            if self._history_reply(reply):
                got = (reply.aggs().get("seconds") or {}).get("buckets") or {}
                for i, v in enumerate(seconds):
                    bucket = got.get(f"v{i}") if isinstance(got, Mapping) else None
                    prevalence = int(_value((bucket or {}).get("firsts")) or 0) if bucket else None
                    for c in real:
                        if c.raw_key["b"] == v:
                            c.detail["prevalence"] = prevalence
        self.result.candidates = _top(candidates, lambda c: (
            c.note is not None, c.detail.get("prevalence") if c.detail.get("prevalence") is not None else 10 ** 9,
            _key_sort(c)))


# --------------------------------------------------------------------------- #
# rare
# --------------------------------------------------------------------------- #
class Rare(Primitive):
    """Values of ``field`` seen on at most ``max_hosts`` hosts in the window whose share of
    the field's history is under 0.1% (or absent), in a history read that was not cut."""

    name = "rare"
    phases = ("window", "history")

    def __init__(self, field_name: str, *, max_hosts: int = 2, history_days: int = 14,
                 host_field: str = "host.name") -> None:
        super().__init__()
        self.field = field_name
        self.max_hosts = max(1, int(max_hosts))
        self.history_days = max(1, int(history_days))
        self.host_field = host_field

    def window_body(self, scope: Scope, after: Any = None) -> dict[str, Any]:
        ts = scope.time_field
        return {"size": 0, "query": scope.query(), "aggs": {"keys": {
            "composite": _composite([("k0", self.field)], after=after),
            "aggs": {"hosts": {"cardinality": {"field": self.host_field, "precision_threshold": PRECISION_THRESHOLD}},
                     "first": {"min": {"field": ts}}, "last": {"max": {"field": ts}}}}}}

    def history_body(self, scope: Scope, values: Sequence[Any]) -> dict[str, Any]:
        start = scope.from_ms - self.history_days * DAY_MS
        return {"size": 0, "query": scope.query(from_ms=start, to_ms=scope.from_ms),
                "aggs": {"values": {"terms": {"field": self.field, "include": list(values),
                                              "size": max(1, len(values))}},
                         "total": {"value_count": {"field": self.field}},
                         "earliest": {"min": {"field": scope.time_field}}}}

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        buckets = yield from _pages(lambda after: self.window_body(scope, after), RARE_PAGES, "keys", self, scope)
        pool: list[Candidate] = []
        for b in buckets:
            hosts = int(_value(b.get("hosts")) or 0)
            if hosts > self.max_hosts:
                continue
            raw = _raw_key(b, ["k0"])
            pool.append(Candidate(key={self.field: key_text(raw["k0"])}, count=int(b.get("doc_count") or 0),
                                  first_ms=as_ms(_value(b.get("first"))), last_ms=as_ms(_value(b.get("last"))),
                                  raw_key=raw, detail={"hosts": hosts}))
        self.result.possible = len(buckets)
        pool.sort(key=lambda c: (c.count, c.detail["hosts"], _key_sort(c)))
        if len(pool) > RARE_HISTORY_VALUES:
            self.result.capped = True
            self.result.note(f"{len(pool):,} values were on few hosts; the history of the {RARE_HISTORY_VALUES} "
                             "least seen was read")
        checked = pool[:RARE_HISTORY_VALUES]
        if not checked:
            return
        reply = yield HuntRequest("history", self.history_body(scope, [c.raw_key["k0"] for c in checked]),
                                  history=True)
        ok = self._history_reply(reply)
        aggs = reply.aggs() if ok else {}
        total = int(_value(aggs.get("total")) or 0)
        counts = {key_text(b.get("key")): int(b.get("doc_count") or 0) for b in _buckets(aggs.get("values"))}
        if ok:
            earliest = as_ms(_value(aggs.get("earliest")))
            self.result.history_from_ms = earliest
            days = 0 if earliest is None else min(self.history_days,
                                                   max(0, math.ceil((scope.from_ms - earliest) / DAY_MS)))
            self.result.extra["history_days_available"] = days
            if days < self.history_days:
                self.result.note(f"History: {days} days (the source keeps no older events)")
        complete = ok and reply.complete
        out: list[Candidate] = []
        for c in checked:
            seen = counts.get(c.key[self.field], 0)
            share = (seen / total) if total else 0.0
            c.detail["history_count"] = seen
            c.detail["history_total"] = total
            c.detail["share"] = round(share, 6)
            if not complete:
                if seen == 0:
                    c.note = NOT_SEEN_IN_HISTORY_READ
                    out.append(c)
                continue
            if seen == 0 or share < RARE_SHARE:
                out.append(c)
        self.result.candidates = _top(out, lambda c: (c.note is not None, c.detail.get("share", 0), c.count,
                                                      _key_sort(c)))


# --------------------------------------------------------------------------- #
# sample (strata, allocation and the seeded draw)
# --------------------------------------------------------------------------- #
@dataclass
class Stratum:
    feed: str
    dataset: str
    outcome: str
    count: int
    keys: list[tuple[Any, Any, Any]] = field(default_factory=list)
    allocated: int = 0
    count_basis: str = "exact"

    @property
    def label(self) -> tuple[str, str, str]:
        return (self.feed, self.dataset, self.outcome)


def merge_strata(strata: list[Stratum], limit: int) -> list[Stratum]:
    """At most ``limit`` strata: the smallest are merged into one ``other`` stratum."""
    limit = max(1, int(limit))
    if len(strata) <= limit:
        return strata
    ordered = sorted(strata, key=lambda s: (-s.count, s.label))
    kept, rest = ordered[: limit - 1], ordered[limit - 1:]
    other = Stratum("other", "other", "other", sum(s.count for s in rest),
                    [k for s in rest for k in s.keys])
    return kept + [other]


def largest_remainder(total: int, weights: Mapping[str, float]) -> dict[str, int]:
    """``total`` split by ``weights`` with the largest remainder method (ties by name)."""
    names = sorted(weights)
    whole = sum(max(0.0, weights[n]) for n in names)
    if total <= 0 or whole <= 0:
        return {n: 0 for n in names}
    exact = {n: total * max(0.0, weights[n]) / whole for n in names}
    out = {n: int(math.floor(exact[n])) for n in names}
    left = total - sum(out.values())
    for n in sorted(names, key=lambda n: (-(exact[n] - out[n]), n))[:left]:
        out[n] += 1
    return out


def allocate(strata: list[Stratum], n: int, *, per_stratum: int = SAMPLE_PER_STRATUM) -> int:
    """HUNT SPEC 4.12.5 step 3 within one source: each stratum first gets ``min(3, N_s)``,
    the rest by ``sqrt(N_s)``, at most ``per_stratum`` each, the excess to strata under the
    cap in at most three passes. Returns the actual total allocated."""
    for s in strata:
        s.allocated = min(3, s.count)
    left = max(0, int(n) - sum(s.allocated for s in strata))
    for _pass in range(4):
        if left <= 0:
            break
        open_ = {f"{i}": math.sqrt(s.count) for i, s in enumerate(strata)
                 if s.allocated < min(per_stratum, s.count)}
        if not open_:
            break
        share = largest_remainder(left, open_)
        moved = 0
        for key, extra in share.items():
            s = strata[int(key)]
            room = min(per_stratum, s.count) - s.allocated
            take = min(room, extra)
            s.allocated += take
            moved += take
        left -= moved
        if moved == 0:
            break
    return sum(s.allocated for s in strata)


def split_sources(n: int, counts: Mapping[str, int]) -> dict[str, int]:
    """Sources share ``n`` by the square root of their window counts (largest remainder)."""
    return largest_remainder(int(n), {k: math.sqrt(max(0, int(v))) for k, v in counts.items()})


class Sample(Primitive):
    """A seeded, stratified random sample of the window's events: phase 1 counts the strata
    (index folded to its feed, ``event.dataset`` or ``event.module``, ``event.outcome``),
    phase 2 draws with ``function_score`` ``random_score`` on ``_seq_no`` (``boost_mode``
    ``replace``: the window is a filter, which scores 0, so the default ``multiply`` would
    give every document 0) and a ``top_hits`` per stratum, trimmed in Python to the
    allocation. A window over 1,000,000 events draws inside ``random_sampler`` (estimates)."""

    name = "sample"
    phases = ("strata", "draw")
    ring_ok = True

    def __init__(self, n: int, seed: int, *, dataset_field: str = "event.dataset",
                 per_stratum: int = SAMPLE_PER_STRATUM,
                 source_fields: Sequence[str] = SAMPLE_SOURCE_FIELDS) -> None:
        super().__init__()
        self.n = max(1, int(n))
        self.seed = int(seed) & 0x7FFFFFFF
        self.dataset_field = dataset_field
        self.per_stratum = max(1, int(per_stratum))
        self.source_fields = tuple(source_fields)

    def _sources(self) -> list[tuple[str, str]]:
        return [("index", "_index"), ("dataset", self.dataset_field), ("outcome", "event.outcome")]

    def strata_body(self, scope: Scope, after: Any = None) -> dict[str, Any]:
        return {"size": 0, "query": scope.query(), "aggs": {"strata": {
            "composite": _composite(self._sources(), after=after, missing=True)}}}

    def draw_body(self, scope: Scope, size: int, *, probability: float | None = None) -> dict[str, Any]:
        hits = {"top_hits": {"size": self.per_stratum, "sort": [{"_score": "desc"}],
                             "_source": {"includes": list(self.source_fields)}}}
        strata = {"composite": _composite(self._sources(), size=max(1, min(COMPOSITE_PAGE, size)), missing=True),
                  "aggs": {"hits": hits}}
        aggs: dict[str, Any] = {"strata": strata}
        if probability is not None:
            aggs = {"sampled": {"random_sampler": {"probability": probability, "seed": self.seed},
                                "aggs": {"strata": strata}}}
        return {"size": 0, "query": {"function_score": {
            "query": scope.query(),
            "functions": [{"random_score": {"seed": self.seed, "field": "_seq_no"}}],
            "boost_mode": "replace"}}, "aggs": aggs}

    def _strata(self, buckets: Sequence[Mapping[str, Any]], feed_of: Callable[[str], str] | None) -> list[Stratum]:
        held: dict[tuple[str, str, str], Stratum] = {}
        for b in buckets:
            raw = _raw_key(b, ["index", "dataset", "outcome"])
            index = key_text(raw["index"]) if raw["index"] is not None else ""
            feed = (feed_of(index) if feed_of is not None else "other") or "other"
            dataset = key_text(raw["dataset"])[:64] if raw["dataset"] is not None else ""
            outcome = key_text(raw["outcome"])[:32] if raw["outcome"] is not None else ""
            s = held.setdefault((feed, dataset, outcome), Stratum(feed, dataset, outcome, 0))
            s.count += int(b.get("doc_count") or 0)
            s.keys.append((raw["index"], raw["dataset"], raw["outcome"]))
        return list(held.values())

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        buckets = yield from _pages(lambda after: self.strata_body(scope, after), SAMPLE_PAGES, "strata", self, scope)
        strata = merge_strata(self._strata(buckets, scope.feed_of), max(1, self.n // 3))
        actual = allocate(strata, self.n, per_stratum=self.per_stratum)
        total = sum(s.count for s in strata)
        probability = None
        if any(s.count > SAMPLE_OVER for s in strata):
            probability = min(0.5, SAMPLE_TARGET / max(1, total))
            for s in strata:
                s.count_basis = "estimate"
            self.result.note("a stratum held over 1,000,000 events, so the draw ran on a random subset and its "
                             "counts are estimates")
        self.result.extra.update({"n_target": self.n, "n_allocated": actual, "seed": self.seed,
                                  "strata": [self._stratum_dict(s) for s in strata]})
        self.result.possible = total
        if actual == 0:
            return
        reply = yield HuntRequest("draw", self.draw_body(scope, len(buckets), probability=probability))
        if not self._window_reply(reply):
            return
        aggs = reply.aggs()
        source = (aggs.get("sampled") or {}) if probability is not None else aggs
        by_key: dict[tuple[Any, Any, Any], list[dict[str, Any]]] = {}
        for b in _buckets(source.get("strata")):
            raw = _raw_key(b, ["index", "dataset", "outcome"])
            hits = ((b.get("hits") or {}).get("hits") or {}).get("hits") or []
            by_key[(raw["index"], raw["dataset"], raw["outcome"])] = [
                hit_row(h, scope.time_field, self.source_fields) for h in hits if isinstance(h, Mapping)]
        drawn: list[dict[str, Any]] = []
        for s in strata:
            pool = [r for k in s.keys for r in by_key.get(k, [])]
            pool.sort(key=lambda r: (-(r.get("score") or 0.0), r["index"], r["id"]))
            for r in pool[: s.allocated]:
                drawn.append({**r, "stratum": list(s.label)})
        self.result.rows = drawn
        self.result.extra["n_actual"] = len(drawn)

    @staticmethod
    def _stratum_dict(s: Stratum) -> dict[str, Any]:
        return {"feed": s.feed, "dataset": s.dataset, "outcome": s.outcome, "count": s.count,
                "count_basis": s.count_basis, "sampled": s.allocated}

    def run_python(self, events: Sequence[HeldEvent], scope: RingScope) -> None:
        kept = scope.kept(events)
        groups: dict[tuple[str, str, str], list[HeldEvent]] = defaultdict(list)
        for ev in kept:
            dataset = scalars(ev.source, self.dataset_field)
            outcome = scalars(ev.source, "event.outcome")
            groups[("ring", key_text(dataset[0])[:64] if dataset else "",
                    key_text(outcome[0])[:32] if outcome else "")].append(ev)
        strata = [Stratum(f, d, o, len(evs), [(f, d, o)]) for (f, d, o), evs in groups.items()]
        strata = merge_strata(strata, max(1, self.n // 3))
        actual = allocate(strata, self.n, per_stratum=self.per_stratum)
        rng = random.Random(self.seed)
        drawn: list[dict[str, Any]] = []
        for s in sorted(strata, key=lambda s: s.label):
            pool = sorted((ev for k in s.keys for ev in groups.get(k, [])), key=lambda e: (e.timestamp_millis, e.id))
            for ev in rng.sample(pool, min(s.allocated, len(pool))):
                drawn.append({**held_row(ev, self.source_fields), "stratum": list(s.label)})
        self.result.window_total = len(kept)
        self.result.possible = len(kept)
        self.result.rows = drawn
        self.result.extra.update({"n_target": self.n, "n_allocated": actual, "n_actual": len(drawn),
                                  "seed": self.seed, "strata": [self._stratum_dict(s) for s in strata]})


# --------------------------------------------------------------------------- #
# sweep (slot 1)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class SweepValue:
    """One indicator to sweep: its key, its compiled clause over every role field of its kind
    (``EntityClause.clause``, typed from field capabilities) and, for a ring, a matcher."""

    key: str
    clause: dict[str, Any]
    matcher: Callable[[HeldEvent], bool] | None = None


class Sweep(Primitive):
    """Indicator values on every role field of their kind: one ``filters`` aggregation per
    group of values (each holding ``top_hits`` size 3, newest first, and a count), at most 4
    requests of at most 1,000 compiled leaves across the query and the aggregations."""

    name = "sweep"
    phases = ("sweep",)
    ring_ok = True

    def __init__(self, values: Sequence[SweepValue]) -> None:
        super().__init__()
        self.values = list(values)

    def groups(self, scope: Scope) -> tuple[list[list[SweepValue]], list[SweepValue]]:
        base = count_leaves(scope.query())
        groups: list[list[SweepValue]] = []
        current: list[SweepValue] = []
        used = base
        for v in self.values:
            cost = 2 * max(1, count_leaves(v.clause))
            if current and used + cost > SWEEP_LEAVES:
                groups.append(current)
                current, used = [], base
            current.append(v)
            used += cost
        if current:
            groups.append(current)
        kept = groups[:SWEEP_REQUESTS]
        left = [v for g in groups[SWEEP_REQUESTS:] for v in g]
        return kept, left

    def sweep_body(self, scope: Scope, group: Sequence[SweepValue], offset: int) -> dict[str, Any]:
        named = {f"v{offset + i}": v.clause for i, v in enumerate(group)}
        return {"size": 0, "query": scope.query(extra=[{"bool": {"should": [v.clause for v in group],
                                                                 "minimum_should_match": 1}}]),
                "aggs": {"values": {"filters": {"filters": named}, "aggs": {"newest": {"top_hits": {
                    "size": SWEEP_HITS, "sort": [{scope.time_field: "desc"}],
                    "_source": {"includes": list(SAMPLE_SOURCE_FIELDS)}}}}}}}

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        groups, left = self.groups(scope)
        if left:
            self.result.capped = True
            self.result.note(f"{len(left)} values did not fit the read's {SWEEP_REQUESTS} requests and were not swept")
        offset = 0
        found: list[Candidate] = []
        for i, group in enumerate(groups):
            body = self.sweep_body(scope, group, offset)
            if i == 0:
                scope.first_body(body)
            reply = yield HuntRequest("sweep", body)
            if i == 0:
                self._first_reply(reply, scope)
            if not self._window_reply(reply):
                break
            got = (reply.aggs().get("values") or {}).get("buckets") or {}
            for j, v in enumerate(group):
                bucket = got.get(f"v{offset + j}") if isinstance(got, Mapping) else None
                count = int((bucket or {}).get("doc_count") or 0)
                if count <= 0:
                    continue
                hits = (((bucket or {}).get("newest") or {}).get("hits") or {}).get("hits") or []
                rows = [hit_row(h, scope.time_field) for h in hits if isinstance(h, Mapping)]
                self.result.rows.extend(rows)
                latest = max((r["at_ms"] for r in rows if r["at_ms"] is not None), default=None)
                refs = [event_ref(scope.source_id, r["index"], r["id"], r["at_ms"]) for r in rows]
                found.append(Candidate(key={"value": v.key}, count=count, last_ms=latest, refs=refs))
            offset += len(group)
        self.result.possible = len(self.values)
        self.result.candidates = _top(found, lambda c: (-c.count, _key_sort(c)))

    def run_python(self, events: Sequence[HeldEvent], scope: RingScope) -> None:
        kept = scope.kept(events)
        found: list[Candidate] = []
        for v in self.values:
            if v.matcher is None:
                continue
            hits = sorted((ev for ev in kept if v.matcher(ev)), key=lambda e: -e.timestamp_millis)
            if not hits:
                continue
            found.append(Candidate(key={"value": v.key}, count=len(hits), last_ms=hits[0].timestamp_millis,
                                   refs=[event_ref(scope.source_id, e.index, e.id, e.timestamp_millis)
                                         for e in hits[:SWEEP_HITS]]))
            self.result.rows.extend(held_row(e) for e in hits[:SWEEP_HITS])
        self.result.window_total = len(kept)
        self.result.possible = len(self.values)
        self.result.candidates = _top(found, lambda c: (-c.count, _key_sort(c)))


# --------------------------------------------------------------------------- #
# rarity_history and hour_of_week (slot 4, scoring reads)
# --------------------------------------------------------------------------- #
class RarityHistory(Primitive):
    """One request: per fixed field, the history count of each sampled value (at most 100,
    a ``terms`` with ``include``) and the field's history total (``value_count``)."""

    name = "rarity_history"
    phases = ("history",)

    def __init__(self, values: Mapping[str, Sequence[Any]], *, history_days: int = 14) -> None:
        super().__init__()
        self.values = {f: list(dict.fromkeys(values.get(f) or []))[:RARITY_VALUES] for f in RARITY_FIELDS
                       if values.get(f)}
        self.history_days = max(1, int(history_days))

    def history_body(self, scope: Scope) -> dict[str, Any]:
        aggs: dict[str, Any] = {}
        for i, (f, values) in enumerate(self.values.items()):
            aggs[f"f{i}"] = {"terms": {"field": f, "include": values, "size": max(1, len(values))}}
            aggs[f"f{i}_total"] = {"value_count": {"field": f}}
        start = scope.from_ms - self.history_days * DAY_MS
        return {"size": 0, "query": scope.query(from_ms=start, to_ms=scope.from_ms), "aggs": aggs}

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        if not self.values:
            return
        reply = yield HuntRequest("history", self.history_body(scope), history=True)
        ok = self._history_reply(reply)
        out: dict[str, Any] = {}
        aggs = reply.aggs() if ok else {}
        for i, (f, values) in enumerate(self.values.items()):
            counts = {key_text(b.get("key")): int(b.get("doc_count") or 0) for b in _buckets(aggs.get(f"f{i}"))}
            out[f] = {"total": int(_value(aggs.get(f"f{i}_total")) or 0),
                      "counts": {key_text(v): counts.get(key_text(v), 0) for v in values}}
        self.result.extra["fields"] = out
        self.result.extra["complete"] = ok and reply.complete


def local_hour_of_week(ms: int, zone: tzinfo) -> tuple[int, int, str]:
    """``(weekday 0 to 6 from Monday, hour 0 to 23, local date)`` of an instant in a zone."""
    dt = datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc).astimezone(zone)
    return dt.weekday(), dt.hour, dt.date().isoformat()


class HourOfWeek(Primitive):
    """One request: a ``filters`` aggregation with one filter per entity (at most 20) on its
    entity field and ``NOT event.outcome:failure`` (a scan or a spray is never busy), each with
    an hourly ``date_histogram`` (``calendar_interval`` 1h) in the schedule's zone over 14
    days, at most 20 x 336 = 6,720 buckets (HUNT-D46); folded to the 168 hours of the week in
    Python."""

    name = "hour_of_week"
    phases = ("history",)

    def __init__(self, entities: Sequence[tuple[str, Any]], *, zone: str = "UTC", days: int = HOUR_DAYS) -> None:
        super().__init__()
        self.entities = list(dict.fromkeys((f, v) for f, v in entities))[:HOUR_ENTITIES]
        self.zone = zone or "UTC"
        self.days = max(1, min(int(days), HOUR_DAYS))

    def history_body(self, scope: Scope) -> dict[str, Any]:
        named = {f"e{i}": {"bool": {"filter": [{"term": {f: v}}],
                                    "must_not": [{"term": {"event.outcome": "failure"}}]}}
                 for i, (f, v) in enumerate(self.entities)}
        return {"size": 0, "query": scope.query(from_ms=scope.to_ms - self.days * DAY_MS, to_ms=scope.to_ms),
                "aggs": {"entities": {"filters": {"filters": named}, "aggs": {"hours": {"date_histogram": {
                    "field": scope.time_field, "calendar_interval": "1h", "time_zone": self.zone,
                    "min_doc_count": 1}}}}}}

    @staticmethod
    def bucket_bound(entities: int, days: int = HOUR_DAYS) -> int:
        return int(entities) * int(days) * 24

    def plan(self, scope: Scope) -> Generator[HuntRequest, Reply, None]:
        if not self.entities:
            return
        reply = yield HuntRequest("history", self.history_body(scope), history=True)
        ok = self._history_reply(reply)
        got = (reply.aggs().get("entities") or {}).get("buckets") if ok else None
        zone, _name = zone_for(self.zone)
        out: list[dict[str, Any]] = []
        buckets_seen = 0
        for i, (f, v) in enumerate(self.entities):
            bucket = got.get(f"e{i}") if isinstance(got, Mapping) else None
            hours: dict[str, dict[str, int]] = defaultdict(dict)
            for h in _buckets((bucket or {}).get("hours")):
                ms = as_ms(h.get("key"))
                if ms is None:
                    continue
                buckets_seen += 1
                weekday, hour, day = local_hour_of_week(ms, zone)
                hours[f"{weekday}:{hour}"][day] = hours[f"{weekday}:{hour}"].get(day, 0) + int(h.get("doc_count") or 0)
            out.append({"field": f, "value": key_text(v), "hours": {k: dict(d) for k, d in hours.items()}})
        self.result.extra.update({"entities": out, "zone": self.zone, "buckets": buckets_seen,
                                  "complete": ok and reply.complete})


# --------------------------------------------------------------------------- #
# Driving a plan without I/O (tests and the probe use it)
# --------------------------------------------------------------------------- #
def run_plan(primitive: Primitive, scope: Scope, answer: Callable[[HuntRequest], Reply],
             *, budget: int | None = None) -> PrimitiveResult:
    """Drive ``primitive.plan`` with a synchronous ``answer`` (a test double), honouring the
    request budget. The async reader (``engine/hunt_reader.py``) is the production driver."""
    limit = min(MAX_REQUESTS_PER_READ, budget if budget is not None else primitive.budget)
    gen = primitive.plan(scope)
    try:
        request = next(gen)
    except StopIteration:
        return primitive.result
    while True:
        if primitive.result.requests >= limit:
            primitive.result.capped = True
            primitive.result.note("the read reached its request budget")
            gen.close()
            break
        primitive.result.requests += 1
        try:
            request = gen.send(answer(request))
        except StopIteration:
            break
    return primitive.result


__all__ = [
    "BUDGETS", "MAX_REQUESTS_PER_READ", "NOT_IP_TYPED_NOTE", "NOT_SEEN_IN_HISTORY_READ", "NOT_SEEN_SENTENCE",
    "RARITY_FIELDS", "REVIEW_SOURCE_FIELDS",
    "RING_HISTORY_SENTENCE", "SAMPLE_SOURCE_FIELDS", "Candidate", "Distinct", "FirstSeen", "HeldEvent",
    "HourOfWeek", "HuntRequest", "NotSearchable", "Primitive", "PrimitiveResult", "Rare", "RarityHistory",
    "Reply", "RingScope", "Sample", "Scope", "SequencePrimitive", "Stratum", "Sweep", "SweepValue", "allocate",
    "as_ms", "body_sha256", "event_ref", "iso_ms", "key_text", "largest_remainder", "local_hour_of_week",
    "merge_strata", "network_of", "run_plan", "sequence_match", "split_sources",
]
