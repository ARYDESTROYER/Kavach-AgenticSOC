"""Strict mode, a clock and sampling support for the in-memory Elasticsearch fake.

Round 20 (HUNT SPEC 4.12.7, HUNT-10). The hunting primitives build request bodies the
fake answered wrongly or not at all: a ``function_score`` with ``random_score`` matched
nothing, ``top_hits``, ``random_sampler``, ``sum`` and the ``filter`` aggregation were
dropped silently, ``_index`` and ``_id`` gave no composite bucket and a ``now-1d`` range
bound matched everything. This module holds the evaluators the fake calls at its
dispatch points (:mod:`app.es.fake`), and the strict check.

Two modes (HUNT-D5):

* ``InMemoryESClient(strict=True)`` checks every request body before it answers and
  raises :class:`UnsupportedFakeQuery` for any query key, aggregation key, aggregation
  option, composite source, sort clause or range bound it does not implement, so a test
  can never pass on a part of a body the fake ignored. Every HUNT test, the evaluation
  corpus, the tool gate and the investigator corpus lane construct the fake this way.
* The default (``strict=False``) keeps the behaviour the rest of the suite and the
  production paths rely on (the default state backend, the Demo sources, the trial and
  replay stacks): an unknown key is still dropped or matches nothing, ``sum`` is still
  not computed (``stores/usage`` detects that and scans), and the new evaluators answer
  only the bodies that use them.

The clock (``clock``: a callable answering epoch seconds, as :func:`time.time` does)
resolves ``now``, ``now-Nd/h/m/s`` and ``now/d`` in range bounds, in UTC, only when one is
passed. Without a clock a ``now`` bound is skipped as before (lenient) or refused
(strict). Everything here is pure: it reads documents and a request body and writes
nothing.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

__all__ = [
    "STRICT_AGGREGATION_KEYS",
    "STRICT_COMPOSITE_SOURCES",
    "STRICT_QUERY_KEYS",
    "RowMeta",
    "UnsupportedFakeQuery",
    "has_function_score",
    "query_score",
    "random_score_value",
    "resolve_body_now",
    "resolve_now_bound",
    "sampler_keeps",
    "sort_names",
    "validate_body",
]


class UnsupportedFakeQuery(RuntimeError):
    """A request body uses something the strict in-memory fake does not implement.

    ``path`` names the place in the body (``query.bool.filter[0].regexp``,
    ``aggs.by_user.terms.missing``), so a failing test says exactly what to support or
    what not to send."""

    def __init__(self, path: str, detail: str = "") -> None:
        self.path = path
        self.detail = detail
        message = f"the strict in-memory Elasticsearch fake does not support {path}"
        super().__init__(f"{message}: {detail}" if detail else message)


@dataclass(frozen=True)
class RowMeta:
    """What a matched document carries besides its source: its index, id, score (``None``
    when the query computes none) and per-index sequence number."""

    index: str
    id: str
    score: float | None
    seq_no: int


# --------------------------------------------------------------------------- #
# The strict feature table (HUNT SPEC 4.12.7). The test asserts every entry answers in
# strict mode and that anything else raises.
# --------------------------------------------------------------------------- #
#: Query clauses: the spec's table plus the clauses the fake already implemented before
#: Round 20 and the connectors send (``ids``, ``match``, ``match_phrase``, ``wildcard``,
#: ``prefix``, ``multi_match``, ``query_string`` in its simple ``field:value AND ...``
#: form, ``match_none``), so the investigator corpus lane reads through the real
#: connector on strict fakes.
STRICT_QUERY_KEYS: frozenset[str] = frozenset({
    "bool", "term", "terms", "range", "exists", "match_all", "function_score",
    "ids", "match", "match_phrase", "wildcard", "prefix", "multi_match", "query_string", "match_none",
})
STRICT_AGGREGATION_KEYS: frozenset[str] = frozenset({
    "terms", "composite", "cardinality", "value_count", "min", "max", "sum", "date_histogram",
    "filter", "filters", "top_hits", "random_sampler",
})
#: Composite sources: ``terms`` on any field (``_index`` and ``_id`` included) and
#: ``date_histogram``.
STRICT_COMPOSITE_SOURCES: frozenset[str] = frozenset({"terms", "date_histogram"})

_BODY_KEYS = frozenset({
    "query", "aggs", "aggregations", "size", "from", "sort", "_source", "track_total_hits",
    "search_after", "pit", "timeout",
})
_BOOL_KEYS = frozenset({"filter", "must", "must_not", "should", "minimum_should_match", "boost", "_name"})
_RANGE_OPS = ("gte", "gt", "lte", "lt")
_RANGE_KEYS = frozenset({*_RANGE_OPS, "format", "time_zone", "boost"})
#: Range ``format`` values the fake reads (it parses ISO-8601 text and epoch numbers).
_RANGE_FORMATS = frozenset({
    "epoch_millis", "strict_date_optional_time", "date_optional_time", "strict_date_time",
    "date_time", "strict_date_optional_time||epoch_millis", "date_optional_time||epoch_millis",
})
_UTC_ZONES = frozenset({"UTC", "Z", "+00:00", "Etc/UTC", "GMT"})
_SORT_OPTIONS = frozenset({"order", "missing", "unmapped_type", "format", "numeric_type"})
_SUB_KEYS = frozenset({"aggs", "aggregations"})
_AGG_OPTIONS: dict[str, frozenset[str]] = {
    "terms": frozenset({"field", "size", "include", "order", "shard_size", "min_doc_count"}),
    "composite": frozenset({"sources", "size", "after"}),
    "cardinality": frozenset({"field", "precision_threshold"}),
    "value_count": frozenset({"field"}),
    "min": frozenset({"field", "format"}),
    "max": frozenset({"field", "format"}),
    "sum": frozenset({"field", "format"}),
    "date_histogram": frozenset({"field", "calendar_interval", "fixed_interval", "time_zone",
                                 "min_doc_count", "format"}),
    "filters": frozenset({"filters"}),
    "top_hits": frozenset({"size", "from", "sort", "_source"}),
    "random_sampler": frozenset({"probability", "seed"}),
}
_CALENDAR_SPELLINGS = frozenset({
    "minute", "1m", "hour", "1h", "day", "1d", "week", "1w", "month", "1M", "quarter", "1q", "year", "1y",
})
_FIXED_RE = re.compile(r"^\d+(ms|s|m|h|d)$")
#: ``now``, then any ``+N``/``-N`` of s, m, h or d, then an optional rounding to one.
_NOW_RE = re.compile(r"^now((?:[+-]\d+[smhd])*)(?:/([smhd]))?$")
_UNIT_MS = {"s": 1_000, "m": 60_000, "h": 3_600_000, "d": 86_400_000}
#: A ``query_string`` clause strict mode reads: one field and one plain value, neither
#: starting with ``-`` or ``+`` (Lucene's prohibit and require prefixes), with none of
#: the query syntax's reserved characters in it.
_QS_CLAUSE_RE = re.compile(r"^[A-Za-z0-9_@.][A-Za-z0-9_@.\-]*:[^\s:()\"*?\\+\-=<>!{}\[\]^~/&|][^\s:()\"*?\\+=<>!{}\[\]^~/&|]*$")


def _raise(path: str, detail: str = "") -> None:
    raise UnsupportedFakeQuery(path, detail)


def _clause_list(value: Any, path: str) -> list[Any]:
    if not isinstance(value, list):
        _raise(path, "a bool clause list must be a JSON array in the fake")
    return value


def _one_field(spec: Any, path: str) -> tuple[str, Any]:
    if not isinstance(spec, dict):
        _raise(path, "expected an object with one field")
    fields = [k for k in spec if k not in ("boost", "_name")]
    if len(fields) != 1:
        _raise(path, "expected exactly one field")
    return fields[0], spec[fields[0]]


def _check_now(text: str, op: str, path: str, has_clock: bool) -> None:
    if not has_clock:
        _raise(path, "a now bound needs a clock (InMemoryESClient(clock=...))")
    if _NOW_RE.fullmatch(text) is None:
        _raise(path, f"date math {text!r} (supported: now, now-Nd/h/m/s, now/d)")


def _check_bound(value: Any, op: str, path: str, has_clock: bool) -> None:
    from ..utils import parse_es_timestamp

    if isinstance(value, bool):
        _raise(path, "a boolean range bound")
    if isinstance(value, (int, float)):
        return
    if not isinstance(value, str):
        _raise(path, "an unreadable range bound")
    text = value.strip()
    if text.startswith("now"):
        _check_now(text, op, path, has_clock)
        return
    if "||" in text:
        _raise(path, "anchored date math")
    try:
        float(text)
        return
    except ValueError:
        pass
    if parse_es_timestamp(text) is None:
        _raise(path, f"an unreadable range bound {text!r}")


def _check_query(query: Any, path: str, has_clock: bool) -> None:
    if not isinstance(query, dict):
        _raise(path, "a query clause must be an object")
    if not query:
        return
    if len(query) != 1:
        _raise(path, "a query clause holds exactly one key")
    (key, spec), = query.items()
    here = f"{path}.{key}"
    if key not in STRICT_QUERY_KEYS:
        _raise(here)
    if key == "match_all" or key == "match_none":
        if spec and set(spec) - {"boost", "_name"}:
            _raise(here, "options")
        return
    if key == "bool":
        if not isinstance(spec, dict):
            _raise(here, "bool must be an object")
        for name, value in spec.items():
            if name not in _BOOL_KEYS:
                _raise(f"{here}.{name}")
            if name in ("filter", "must", "must_not", "should"):
                for i, clause in enumerate(_clause_list(value, f"{here}.{name}")):
                    _check_query(clause, f"{here}.{name}[{i}]", has_clock)
            elif name == "minimum_should_match" and not isinstance(value, int):
                _raise(f"{here}.{name}", "only an integer is supported")
        return
    if key == "term":
        field, value = _one_field(spec, here)
        if isinstance(value, dict) and set(value) - {"value", "case_insensitive", "boost"}:
            _raise(f"{here}.{field}", "options")
        return
    if key == "terms":
        field, values = _one_field(spec, here)
        if not isinstance(values, list):
            _raise(f"{here}.{field}", "a terms lookup (only a value list is supported)")
        return
    if key == "range":
        field, bounds = _one_field(spec, here)
        if not isinstance(bounds, dict):
            _raise(f"{here}.{field}", "bounds must be an object")
        for name, value in bounds.items():
            if name not in _RANGE_KEYS:
                _raise(f"{here}.{field}.{name}")
            if name in _RANGE_OPS:
                _check_bound(value, name, f"{here}.{field}.{name}", has_clock)
            elif name == "format" and str(value) not in _RANGE_FORMATS:
                _raise(f"{here}.{field}.format", f"format {value!r}")
            elif name == "time_zone" and str(value) not in _UTC_ZONES:
                _raise(f"{here}.{field}.time_zone", "only UTC is supported")
        return
    if key == "exists":
        if not isinstance(spec, dict) or set(spec) - {"field", "boost", "_name"} or "field" not in spec:
            _raise(here, "expected {field}")
        return
    if key == "ids":
        if not isinstance(spec, dict) or set(spec) - {"values", "boost", "_name"} \
                or not isinstance(spec.get("values"), list):
            _raise(here, "expected {values: [...]}")
        return
    if key in ("match", "match_phrase"):
        field, value = _one_field(spec, here)
        if isinstance(value, dict) and set(value) - {"query"}:
            _raise(f"{here}.{field}", "options other than query")
        return
    if key == "wildcard":
        field, value = _one_field(spec, here)
        if isinstance(value, dict) and set(value) - {"value", "wildcard", "case_insensitive", "boost"}:
            _raise(f"{here}.{field}", "options")
        return
    if key == "prefix":
        field, value = _one_field(spec, here)
        if isinstance(value, dict) and set(value) - {"value", "case_insensitive", "boost"}:
            _raise(f"{here}.{field}", "options")
        return
    if key == "multi_match":
        if not isinstance(spec, dict) or set(spec) - {"query", "fields", "lenient", "type", "boost", "_name"}:
            _raise(here, "options")
        if spec.get("type", "best_fields") not in ("best_fields", "phrase"):
            _raise(f"{here}.type", f"type {spec.get('type')!r}")
        return
    if key == "query_string":
        if not isinstance(spec, dict) or set(spec) - {"query"}:
            _raise(here, "options")
        _check_query_string(str(spec.get("query", "")), here)
        return
    if key == "function_score":
        _check_function_score(spec, here, has_clock)


def _check_query_string(text: str, path: str) -> None:
    """Strict mode accepts only what the fake and Elasticsearch read alike:
    ``field:value`` clauses joined by an explicit upper-case ``AND``.

    The fake ANDs clauses joined by bare spaces, where Elasticsearch's
    ``default_operator`` is OR; it reads a lower-case ``and`` as AND, where Elasticsearch
    reads a search word; it searches a bare word only in ``message``, where Elasticsearch
    searches every field; and it matches an empty query to everything. Each of those,
    and OR, NOT, brackets, quotes, patterns and the other reserved characters, is
    refused."""
    words = [w for w in re.split(r"\s+", text.strip()) if w]
    if not words:
        _raise(path, "an empty query")
    for i, word in enumerate(words):
        if i % 2:
            if word != "AND":
                _raise(path, f"{word!r} where an explicit AND must join two clauses")
            continue
        if word in ("AND", "OR", "NOT", "and", "or", "not", "||", "&&", "!"):
            _raise(path, f"the operator {word!r}")
        if _QS_CLAUSE_RE.fullmatch(word) is None:
            _raise(path, f"the term {word!r} (only field:value)")
    if len(words) % 2 == 0:
        _raise(path, f"a trailing {words[-1]!r}")


def _check_function_score(spec: Any, path: str, has_clock: bool) -> None:
    if not isinstance(spec, dict):
        _raise(path, "function_score must be an object")
    allowed = {"query", "functions", "random_score", "boost_mode", "score_mode", "boost"}
    for name in spec:
        if name not in allowed:
            _raise(f"{path}.{name}")
    if "query" in spec:
        _check_query(spec["query"], f"{path}.query", has_clock)
    functions = spec.get("functions")
    shorthand = spec.get("random_score")
    if functions is not None and shorthand is not None:
        _raise(path, "both functions and random_score")
    if functions is None and shorthand is None:
        _raise(path, "no function (only random_score is supported)")
    if functions is not None:
        if not isinstance(functions, list) or len(functions) != 1:
            _raise(f"{path}.functions", "exactly one function is supported")
        fn = functions[0]
        if not isinstance(fn, dict) or set(fn) - {"random_score", "weight"} or "random_score" not in fn:
            _raise(f"{path}.functions[0]", "only random_score (with an optional weight)")
        shorthand = fn["random_score"]
    if not isinstance(shorthand, dict) or set(shorthand) - {"seed", "field"}:
        _raise(f"{path}.random_score", "options other than seed and field")
    if spec.get("boost_mode", "multiply") not in ("multiply", "replace"):
        _raise(f"{path}.boost_mode", f"boost_mode {spec.get('boost_mode')!r}")
    if spec.get("score_mode", "multiply") not in ("multiply", "replace", "first", "sum", "max", "min", "avg"):
        _raise(f"{path}.score_mode", f"score_mode {spec.get('score_mode')!r}")


def _check_sort(sort: Any, path: str) -> None:
    items = sort if isinstance(sort, list) else [sort]
    for i, item in enumerate(items):
        here = f"{path}[{i}]"
        if isinstance(item, str):
            if item.startswith("_") and item not in ("_score", "_seq_no", "_id", "_doc", "_shard_doc"):
                _raise(here, f"sort by {item!r}")
            continue
        if not isinstance(item, dict) or len(item) != 1:
            _raise(here, "a sort clause holds one field")
        (field, spec), = item.items()
        if field.startswith("_") and field not in ("_score", "_seq_no", "_id", "_doc", "_shard_doc"):
            _raise(f"{here}.{field}", f"sort by {field!r}")
        if isinstance(spec, str):
            if spec not in ("asc", "desc"):
                _raise(f"{here}.{field}", f"order {spec!r}")
            continue
        if not isinstance(spec, dict):
            _raise(f"{here}.{field}", "sort options must be an object")
        for name in spec:
            if name not in _SORT_OPTIONS:
                _raise(f"{here}.{field}.{name}")
        if spec.get("order", "asc") not in ("asc", "desc"):
            _raise(f"{here}.{field}.order", f"order {spec.get('order')!r}")
        if spec.get("missing", "_last") not in ("_last", "_first"):
            _raise(f"{here}.{field}.missing", "only _last or _first")


def _check_source(spec: Any, path: str) -> None:
    if spec is None or isinstance(spec, (bool, str)):
        return
    if isinstance(spec, list) and all(isinstance(x, str) for x in spec):
        return
    if isinstance(spec, dict) and not set(spec) - {"includes", "excludes", "include", "exclude"}:
        return
    _raise(path, "an unsupported _source filter")


def _check_composite_source(item: Any, path: str) -> None:
    if not isinstance(item, dict) or len(item) != 1:
        _raise(path, "a composite source holds one named source")
    (name, spec), = item.items()
    here = f"{path}.{name}"
    if not isinstance(spec, dict) or len(spec) != 1:
        _raise(here, "a composite source holds one type")
    (kind, opts), = spec.items()
    if kind not in STRICT_COMPOSITE_SOURCES:
        _raise(f"{here}.{kind}")
    if not isinstance(opts, dict) or "field" not in opts:
        _raise(f"{here}.{kind}", "a field is required")
    allowed = {"field", "missing_bucket", "order"} if kind == "terms" else \
        {"field", "missing_bucket", "order", "calendar_interval", "fixed_interval", "time_zone"}
    for opt in opts:
        if opt not in allowed:
            _raise(f"{here}.{kind}.{opt}")
    if opts.get("order", "asc") != "asc":
        _raise(f"{here}.{kind}.order", "only ascending composite order")
    if kind == "date_histogram":
        _check_histogram_interval(opts, f"{here}.{kind}")


def _check_histogram_interval(opts: Mapping[str, Any], path: str) -> None:
    calendar, fixed = opts.get("calendar_interval"), opts.get("fixed_interval")
    if (calendar is None) == (fixed is None):
        _raise(path, "exactly one of calendar_interval and fixed_interval")
    if calendar is not None and str(calendar) not in _CALENDAR_SPELLINGS:
        _raise(f"{path}.calendar_interval", f"interval {calendar!r}")
    if fixed is not None and _FIXED_RE.fullmatch(str(fixed)) is None:
        _raise(f"{path}.fixed_interval", f"interval {fixed!r}")
    zone = opts.get("time_zone")
    if fixed is not None and zone is not None and str(zone) not in _UTC_ZONES:
        # Elasticsearch rounds a fixed interval in local time (a 1d bucket starts at
        # local midnight); the fake's fixed widths are UTC arithmetic.
        _raise(f"{path}.time_zone", "a fixed_interval is bucketed in UTC only")


def _check_aggs(aggs: Any, path: str, has_clock: bool) -> None:
    if not isinstance(aggs, dict):
        _raise(path, "aggregations must be an object")
    for name, body in aggs.items():
        here = f"{path}.{name}"
        if not isinstance(body, dict):
            _raise(here, "an aggregation must be an object")
        kinds = [k for k in body if k not in _SUB_KEYS]
        if len(kinds) != 1:
            _raise(here, "an aggregation holds exactly one type")
        kind = kinds[0]
        if kind not in STRICT_AGGREGATION_KEYS:
            _raise(f"{here}.{kind}")
        spec = body[kind]
        if kind == "filter":
            _check_query(spec, f"{here}.filter", has_clock)
        else:
            if not isinstance(spec, dict):
                _raise(f"{here}.{kind}", "options must be an object")
            for opt in spec:
                if opt not in _AGG_OPTIONS[kind]:
                    _raise(f"{here}.{kind}.{opt}")
            _check_agg_options(kind, spec, f"{here}.{kind}", has_clock)
        for sub in _SUB_KEYS:
            if sub in body:
                if kind in ("top_hits", "cardinality", "value_count", "min", "max", "sum"):
                    _raise(f"{here}.{sub}", f"sub-aggregations under {kind}")
                _check_aggs(body[sub], f"{here}.{sub}", has_clock)


def _check_agg_options(kind: str, spec: Mapping[str, Any], path: str, has_clock: bool) -> None:
    if kind in ("terms", "cardinality", "value_count", "min", "max", "sum") and "field" not in spec:
        _raise(path, "a field is required")
    if kind == "terms":
        include = spec.get("include")
        if include is not None and not isinstance(include, list):
            _raise(f"{path}.include", "only a value list (not a pattern or partition)")
        if "min_doc_count" in spec and (not isinstance(spec["min_doc_count"], int) or spec["min_doc_count"] < 1):
            _raise(f"{path}.min_doc_count", "only 1 or more")
        if "order" in spec:
            orders = spec["order"] if isinstance(spec["order"], list) else [spec["order"]]
            for i, order in enumerate(orders):
                if not isinstance(order, dict) or len(order) != 1:
                    _raise(f"{path}.order[{i}]", "one criterion per entry")
                (_key, direction), = order.items()
                if direction not in ("asc", "desc"):
                    _raise(f"{path}.order[{i}]", f"direction {direction!r}")
    elif kind == "composite":
        sources = spec.get("sources")
        if not isinstance(sources, list) or not sources:
            _raise(f"{path}.sources", "a non-empty list")
        for i, item in enumerate(sources):
            _check_composite_source(item, f"{path}.sources[{i}]")
    elif kind == "date_histogram":
        if "field" not in spec:
            _raise(path, "a field is required")
        _check_histogram_interval(spec, path)
        if spec.get("min_doc_count", 1) not in (0, 1):
            _raise(f"{path}.min_doc_count", "only 0 or 1")
    elif kind == "filters":
        named = spec.get("filters")
        if not isinstance(named, dict):
            _raise(f"{path}.filters", "only named (keyed) filters")
        for key, query in named.items():
            _check_query(query, f"{path}.filters.{key}", has_clock)
    elif kind == "top_hits":
        if "sort" in spec:
            _check_sort(spec["sort"], f"{path}.sort")
        if "_source" in spec:
            _check_source(spec["_source"], f"{path}._source")
    elif kind == "random_sampler":
        probability = spec.get("probability")
        if not isinstance(probability, (int, float)) or isinstance(probability, bool) \
                or not (0 < float(probability) <= 0.5 or float(probability) == 1.0):
            _raise(f"{path}.probability", "a probability above 0 and at most 0.5, or exactly 1")
        if "seed" in spec and not isinstance(spec["seed"], int):
            _raise(f"{path}.seed", "an integer seed")


def validate_body(body: Mapping[str, Any], *, has_clock: bool) -> None:
    """Raise :class:`UnsupportedFakeQuery` when ``body`` uses anything the strict fake
    does not implement (the strict feature table above). Returns ``None`` otherwise."""
    if not isinstance(body, Mapping):
        _raise("body", "a request body must be an object")
    for key in body:
        if key not in _BODY_KEYS:
            _raise(key)
    if "query" in body:
        _check_query(body["query"], "query", has_clock)
    if "sort" in body:
        _check_sort(body["sort"], "sort")
    if "_source" in body:
        _check_source(body["_source"], "_source")
    for key in ("aggs", "aggregations"):
        if key in body:
            _check_aggs(body[key], key, has_clock)
    track = body.get("track_total_hits")
    if track is not None and not isinstance(track, (bool, int)):
        _raise("track_total_hits", "a boolean or an integer")


# --------------------------------------------------------------------------- #
# The clock: ``now`` in range bounds
# --------------------------------------------------------------------------- #
def resolve_now_bound(text: str, op: str, now_ms: int) -> int | None:
    """``now`` date math as epoch millis (UTC), rounded as Elasticsearch rounds for the
    operator: ``gte`` and ``lt`` round down to the start of the unit, ``gt`` and ``lte``
    round up to its last millisecond. ``None`` when ``text`` is not supported date math."""
    m = _NOW_RE.fullmatch(text.strip())
    if m is None:
        return None
    value = int(now_ms)
    for sign, amount, unit in re.findall(r"([+-])(\d+)([smhd])", m.group(1) or ""):
        delta = int(amount) * _UNIT_MS[unit]
        value = value + delta if sign == "+" else value - delta
    unit = m.group(2)
    if unit:
        size = _UNIT_MS[unit]
        start = value - value % size
        value = start if op in ("gte", "lt") else start + size - 1
    return value


def _resolve_query(query: Any, now_ms: int) -> Any:
    if not isinstance(query, dict) or len(query) != 1:
        return query
    (key, spec), = query.items()
    if key == "bool" and isinstance(spec, dict):
        out = dict(spec)
        for name in ("filter", "must", "must_not", "should"):
            if isinstance(spec.get(name), list):
                out[name] = [_resolve_query(c, now_ms) for c in spec[name]]
        return {"bool": out}
    if key == "range" and isinstance(spec, dict):
        out_spec: dict[str, Any] = {}
        for field, bounds in spec.items():
            if not isinstance(bounds, dict):
                out_spec[field] = bounds
                continue
            fixed = dict(bounds)
            for op in _RANGE_OPS:
                value = bounds.get(op)
                if isinstance(value, str) and value.strip().startswith("now"):
                    resolved = resolve_now_bound(value, op, now_ms)
                    if resolved is not None:
                        fixed[op] = resolved
            out_spec[field] = fixed
        return {"range": out_spec}
    if key == "function_score" and isinstance(spec, dict) and "query" in spec:
        return {"function_score": {**spec, "query": _resolve_query(spec["query"], now_ms)}}
    return query


def _resolve_aggs(aggs: Any, now_ms: int) -> Any:
    if not isinstance(aggs, dict):
        return aggs
    out: dict[str, Any] = {}
    for name, body in aggs.items():
        if not isinstance(body, dict):
            out[name] = body
            continue
        fixed = dict(body)
        if "filter" in body:
            fixed["filter"] = _resolve_query(body["filter"], now_ms)
        if isinstance(body.get("filters"), dict) and isinstance(body["filters"].get("filters"), dict):
            fixed["filters"] = {**body["filters"], "filters": {
                k: _resolve_query(q, now_ms) for k, q in body["filters"]["filters"].items()}}
        for sub in _SUB_KEYS:
            if sub in body:
                fixed[sub] = _resolve_aggs(body[sub], now_ms)
        out[name] = fixed
    return out


def resolve_body_now(body: Mapping[str, Any], now_ms: int) -> dict[str, Any]:
    """A copy of ``body`` whose range bounds written as ``now`` date math are epoch
    millis read from ``now_ms`` (the query and every query inside an aggregation)."""
    out = dict(body)
    if "query" in body:
        out["query"] = _resolve_query(body["query"], now_ms)
    for key in _SUB_KEYS:
        if key in body:
            out[key] = _resolve_aggs(body[key], now_ms)
    return out


# --------------------------------------------------------------------------- #
# Scores
# --------------------------------------------------------------------------- #
def has_function_score(query: Any) -> bool:
    """Whether ``query`` holds a ``function_score`` anywhere (only then are scores
    computed; every other search keeps ``_score: null`` and insertion order)."""
    if not isinstance(query, dict):
        return False
    for key, spec in query.items():
        if key == "function_score":
            return True
        if key == "bool" and isinstance(spec, dict):
            for name in ("must", "should", "filter", "must_not"):
                clauses = spec.get(name)
                if isinstance(clauses, list) and any(has_function_score(c) for c in clauses):
                    return True
    return False


def random_score_value(seed: Any, index: str, key: Any) -> float:
    """The fake's ``random_score``: the first 8 bytes of SHA-256(``seed:index:key``) over
    2^64, in ``[0, 1)``. ``key`` is the ``_seq_no`` (or the named field's value)."""
    digest = hashlib.sha256(f"{seed}:{index}:{key}".encode()).digest()
    return int.from_bytes(digest[:8], "big") / float(1 << 64)


def query_score(
    query: Any, doc_id: str, src: Mapping[str, Any], index: str, seq_no: int,
    matches: Callable[[Any, str, Any, str], bool],
) -> float:
    """The score of a matching document, as Elasticsearch scores it.

    ``function_score`` with ``random_score`` gives its random value (times ``weight``);
    ``boost_mode`` ``replace`` keeps that value, while ``multiply`` (Elasticsearch's
    default) multiplies it by the inner query's score. A ``bool`` sums the scores of its
    matching ``must`` and ``should`` clauses, so one holding only ``filter`` (or
    ``must_not``) clauses scores 0, and ``multiply`` over it gives every document 0, as
    on a real cluster: a seeded draw over a filter window must send ``replace``. An
    empty ``bool`` is ``match_all`` (1); any other clause scores 1 (a constant-score
    stand-in, which keeps the order a random value sets)."""
    if not isinstance(query, dict) or not query:
        return 1.0
    (key, spec), = list(query.items())[:1]
    if key == "function_score" and isinstance(spec, dict):
        inner_query = spec.get("query") or {"match_all": {}}
        inner = query_score(inner_query, doc_id, src, index, seq_no, matches)
        functions = spec.get("functions")
        fn = functions[0] if isinstance(functions, list) and functions else {"random_score": spec.get("random_score")}
        rs = fn.get("random_score") or {}
        seed = rs.get("seed", 0)
        field = rs.get("field", "_seq_no")
        if field in (None, "_seq_no"):
            key_value: Any = seq_no
        elif field == "_id":
            key_value = doc_id
        else:
            from ..utils import dotted_get

            key_value = dotted_get(src, field)
        value = random_score_value(seed, index, key_value) * float(fn.get("weight", 1.0) or 1.0)
        if spec.get("boost_mode", "multiply") == "replace":
            return value
        # No substitute for a 0 inner score: Elasticsearch multiplies it through.
        return value * inner
    if key == "bool" and isinstance(spec, dict):
        if not any(spec.get(name) for name in ("must", "should", "filter", "must_not")):
            return 1.0  # an empty bool is match_all
        total = 0.0
        for name in ("must", "should"):
            for clause in spec.get(name) or []:
                if matches(clause, doc_id, src, index):
                    total += query_score(clause, doc_id, src, index, seq_no, matches)
        return total
    if key == "match_all":
        return 1.0
    return 1.0


def sort_names(sort: Any) -> set[str]:
    """The field names a sort spec names (bare strings and one-key objects)."""
    names: set[str] = set()
    for item in sort if isinstance(sort, list) else ([sort] if sort else []):
        if isinstance(item, str):
            names.add(item)
        elif isinstance(item, dict):
            names.update(item)
    return names


# --------------------------------------------------------------------------- #
# random_sampler
# --------------------------------------------------------------------------- #
def sampler_keeps(seed: Any, index: str, doc_id: str, probability: float) -> bool:
    """The fake's ``random_sampler`` draw: a document is kept when a hash of the seed,
    its index and its id falls under ``probability`` (every document at 1)."""
    if probability >= 1.0:
        return True
    digest = hashlib.sha256(f"sampler:{seed}:{index}:{doc_id}".encode()).digest()
    return int.from_bytes(digest[:8], "big") / float(1 << 64) < probability


def scale_counts(result: Any, factor: float, spec: Mapping[str, Any]) -> Any:
    """Scale the counts of a sampled aggregation answer by ``factor`` (1 / probability),
    rounded, as Elasticsearch reports estimates: every bucket ``doc_count``, a ``terms``
    ``sum_other_doc_count`` and a ``value_count`` value. Cardinality, min, max, sum and
    ``top_hits`` are left as computed over the sample. ``spec`` is the aggregation body
    the answer came from, so a ``value`` is scaled only for a ``value_count``."""
    if not isinstance(result, dict) or not isinstance(spec, Mapping):
        return result
    out = dict(result)
    for name, body in spec.items():
        answer = result.get(name)
        if not isinstance(answer, dict) or not isinstance(body, Mapping):
            continue
        sub = body.get("aggs") or body.get("aggregations") or {}
        fixed = dict(answer)
        if "value_count" in body and isinstance(answer.get("value"), (int, float)):
            fixed["value"] = round(answer["value"] * factor)
        if "filter" in body:
            fixed["doc_count"] = round(int(answer.get("doc_count") or 0) * factor)
            fixed = scale_counts(fixed, factor, sub)
        buckets = answer.get("buckets")
        if isinstance(buckets, list):
            fixed["buckets"] = [
                scale_counts({**b, "doc_count": round(int(b.get("doc_count") or 0) * factor)}, factor, sub)
                for b in buckets
            ]
        elif isinstance(buckets, dict):
            fixed["buckets"] = {
                k: scale_counts({**b, "doc_count": round(int(b.get("doc_count") or 0) * factor)}, factor, sub)
                for k, b in buckets.items()
            }
        if isinstance(answer.get("sum_other_doc_count"), int):
            fixed["sum_other_doc_count"] = round(answer["sum_other_doc_count"] * factor)
        out[name] = fixed
    return out
