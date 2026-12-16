"""The hunt library (Round 20, HUNT SPEC 4.12.2, HUNT-06, HUNT-D11).

Six built-in hunts in ``library/<id>.toml``, written from scratch in our format, each
citing only ``attack.mitre.org`` (HUNT-D11). This module reads them with :mod:`tomllib`,
validates them (pure), renders their ES|QL text for copy (shown, never executed) and holds
the outcome rule shared by the review's library slots and the chat tool ``run_hunt``:

* ``failed_no_data`` when no target source can be read for the hunt's record kind (the gap
  "no source declares event logs") or a field in ``hunt.data.fields`` is absent on every
  target source;
* otherwise ``validated`` when every ``validated_when`` query has at least one candidate
  (a candidate from a cut window read still counts, HUNT-D8; one only "not seen in the part
  of the history read" is listed and never counted, :func:`counted_candidates`);
* ``inconclusive`` when none has and any read of the hunt was cut, timed out, failed a shard
  or failed on a source;
* else ``invalidated``.

The licence position (HUNT-D11) is the rule for any later hunt: Splunk ESCU and MITRE CAR
(Apache-2.0) and the OTRF ThreatHunter-Playbook (MIT) may inspire a hunt rewritten in this
format, with attribution in ``references`` (and a NOTICE entry for the Apache-2.0 sources);
never Elastic's hunting content, Sigma rule text or GPL text. The validator refuses a
reference outside :data:`REFERENCE_ALLOWLIST`.
"""

from __future__ import annotations

import re
import tomllib
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from .catalog import (
    DURATION_RE,
    Hypothesis,
    _fields_list,
    _text_problems,
    grammar_problems,
    mitre_ids,
    query_problems,
)

LIBRARY_DIR = Path(__file__).resolve().parent / "library"
HUNT_ID_RE = re.compile(r"^hunt-[a-z0-9-]{3,48}$")
QUERY_ID_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
PEAK_TYPES: tuple[str, ...] = ("hypothesis", "baseline", "model_assisted")
RECORD_KINDS: tuple[str, ...] = ("event", "alert", "undeclared")
ROLES: tuple[str, ...] = ("finding", "context")
#: The primitives a library query may use (an indicator sweep and a sample are review slots).
LIBRARY_PRIMITIVES: tuple[str, ...] = ("distinct", "sequence", "first_seen", "rare")
MAX_READS_PER_SOURCE = 10
OUTCOMES: tuple[str, ...] = ("validated", "invalidated", "inconclusive", "failed_no_data")
#: Where a hunt's ``references`` may point (HUNT-D11).
REFERENCE_ALLOWLIST: tuple[str, ...] = (
    "attack.mitre.org", "github.com/splunk/security_content", "car.mitre.org", "github.com/OTRF",
)
#: The sentence of each outcome (HUNT SPEC 6.5's slot-outcome row; the chat callout reads it).
OUTCOME_SENTENCES: dict[str, str] = {
    "validated": "The hunt found what its hypothesis describes.",
    "invalidated": "Nothing matched in these sources, fields and window, which is not the same as no threat.",
    "inconclusive": "Part of the data did not answer, so the hunt can neither confirm nor rule out its "
                    "hypothesis.",
    "failed_no_data": "The sources do not hold the data this hunt needs.",
}
_HUNT_KEYS = frozenset({"id", "version", "name", "peak_type", "mitre", "description", "false_positives",
                        "references", "record_kind", "reads_per_source", "hypothesis", "data", "queries", "outcome"})
_HYPOTHESIS_KEYS = ("actor", "behavior", "location", "evidence")
_QUERY_FIELD_KEYS = ("by", "target", "field", "pair")


class LibraryError(ValueError):
    """The library did not validate; ``problems`` lists every sentence."""

    def __init__(self, problems: list[str]) -> None:
        self.problems = list(problems)
        super().__init__("; ".join(self.problems) if self.problems else "invalid hunt library")


@dataclass(frozen=True)
class HuntQuery:
    """One query of a hunt: its id, role (``finding`` or ``context``), primitive and the
    primitive's parameters (as the TOML file writes them)."""

    id: str
    role: str
    primitive: str
    params: Mapping[str, Any]

    def get(self, key: str, default: Any = None) -> Any:
        return self.params.get(key, default)

    def fields(self) -> list[str]:
        out: list[str] = []
        for key in _QUERY_FIELD_KEYS:
            value = self.params.get(key)
            for item in ([value] if isinstance(value, str) else (value or [])):
                if isinstance(item, str) and item not in out:
                    out.append(item)
        return out

    def within_ms(self) -> int:
        m = DURATION_RE.fullmatch(str(self.params.get("within") or ""))
        if not m:
            return 30 * 60_000
        return int(m.group(1)) * (3_600_000 if m.group(2) == "h" else 60_000)


@dataclass(frozen=True)
class LibraryHunt:
    id: str
    version: int
    name: str
    peak_type: str
    mitre: tuple[str, ...]
    description: str
    false_positives: tuple[str, ...]
    references: tuple[str, ...]
    record_kind: str
    reads_per_source: int
    hypothesis: Hypothesis
    fields: tuple[str, ...]
    queries: tuple[HuntQuery, ...]
    validated_when: tuple[str, ...]
    file_name: str = ""

    def query(self, query_id: str) -> HuntQuery | None:
        return next((q for q in self.queries if q.id == query_id), None)


# --------------------------------------------------------------------------- #
# Validation (pure)
# --------------------------------------------------------------------------- #
def reference_allowed(url: Any) -> bool:
    if not isinstance(url, str):
        return False
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        return False
    target = (parts.hostname.lower() + parts.path).rstrip("/")
    return any(target == prefix.lower() or target.startswith(prefix.lower() + "/") for prefix in REFERENCE_ALLOWLIST)


def _virtual_problems(text: Any, where: str) -> list[str]:
    from ..connectors.filter_grammar import conditions, parse

    if not isinstance(text, str):
        return []
    parsed = parse(text)
    return [f"{where}: {c.field.name} is not allowed in a library hunt (its ES|QL text could not say it)"
            for c in conditions(parsed.ast) if c.field is not None and c.field.virtual]


def validate_hunt(data: Any, *, file_name: str) -> list[str]:
    """Every problem of one hunt document (an empty list when it is valid)."""
    where0 = file_name or "hunt"
    if not isinstance(data, Mapping) or set(data) != {"hunt"} or not isinstance(data.get("hunt"), Mapping):
        return [f"{where0}: the file holds exactly one [hunt] table"]
    h = data["hunt"]
    where = f"{where0}: hunt"
    out: list[str] = _text_problems(dict(h), where)
    for key in h:
        if key not in _HUNT_KEYS:
            out.append(f"{where}: unknown key {key!r}")
    hid = h.get("id")
    if not isinstance(hid, str) or not HUNT_ID_RE.fullmatch(hid):
        out.append(f"{where}.id: an id such as hunt-auth-spray")
    elif file_name and file_name != f"{hid}.toml":
        out.append(f"{where}.id: {hid!r} disagrees with the file name {file_name!r}")
    version = h.get("version")
    if isinstance(version, bool) or not isinstance(version, int) or version < 1:
        out.append(f"{where}.version: an integer from 1")
    for key in ("name", "description"):
        if not isinstance(h.get(key), str) or not h[key].strip():
            out.append(f"{where}.{key}: a sentence is required")
    if h.get("peak_type") not in PEAK_TYPES:
        out.append(f"{where}.peak_type: one of {', '.join(PEAK_TYPES)}")
    if h.get("record_kind") not in RECORD_KINDS:
        out.append(f"{where}.record_kind: one of {', '.join(RECORD_KINDS)}")
    mitre = h.get("mitre")
    if not isinstance(mitre, list) or not mitre or not all(isinstance(t, str) for t in mitre):
        out.append(f"{where}.mitre: a non-empty list of technique ids")
    else:
        known = mitre_ids()
        out += [f"{where}.mitre: {t} is not in the bundled ATT&CK corpus" for t in mitre if t not in known]
    fps = h.get("false_positives", [])
    if not isinstance(fps, list) or not all(isinstance(t, str) for t in fps):
        out.append(f"{where}.false_positives: a list of sentences")
    refs = h.get("references", [])
    if not isinstance(refs, list) or not refs:
        out.append(f"{where}.references: a non-empty list of URLs")
    else:
        out += [f"{where}.references: {r!r} is outside the allowed references ({', '.join(REFERENCE_ALLOWLIST)})"
                for r in refs if not reference_allowed(r)]
    hyp = h.get("hypothesis")
    if not isinstance(hyp, Mapping) or set(hyp) != set(_HYPOTHESIS_KEYS) \
            or not all(isinstance(hyp[k], str) and hyp[k].strip() for k in _HYPOTHESIS_KEYS):
        out.append(f"{where}.hypothesis: actor, behavior, location and evidence, each a sentence")
    data_t = h.get("data")
    fields: list[str] = []
    if not isinstance(data_t, Mapping) or set(data_t) != {"fields"}:
        out.append(f"{where}.data: a table holding fields")
    else:
        out += _fields_list(data_t.get("fields"), f"{where}.data.fields", lo=1, hi=16)
        fields = [f for f in data_t.get("fields") or [] if isinstance(f, str)]
    queries = h.get("queries")
    ids: dict[str, str] = {}
    if not isinstance(queries, list) or not queries:
        out.append(f"{where}.queries: at least one query")
        queries = []
    for i, q in enumerate(queries):
        qw = f"{where}.queries[{i}]"
        if not isinstance(q, Mapping):
            out.append(f"{qw}: a query is a table")
            continue
        qid = q.get("id")
        if not isinstance(qid, str) or not QUERY_ID_RE.fullmatch(qid):
            out.append(f"{qw}.id: a short id such as spray")
        elif qid in ids:
            out.append(f"{qw}.id: {qid} is used twice")
        else:
            ids[qid] = str(q.get("role"))
        if q.get("role") not in ROLES:
            out.append(f"{qw}.role: finding or context")
        if q.get("primitive") not in LIBRARY_PRIMITIVES:
            out.append(f"{qw}.primitive: one of {', '.join(LIBRARY_PRIMITIVES)}")
            continue
        out += query_problems(q, qw)
        for key in ("where", "first", "then"):
            out += _virtual_problems(q.get(key), f"{qw}.{key}")
        named = HuntQuery(str(qid), str(q.get("role")), str(q.get("primitive")), dict(q)).fields()
        out += [f"{qw}: {f} is used but not listed in hunt.data.fields" for f in named if fields and f not in fields]
    reads = h.get("reads_per_source")
    if isinstance(reads, bool) or not isinstance(reads, int) or not 1 <= reads <= MAX_READS_PER_SOURCE:
        out.append(f"{where}.reads_per_source: an integer from 1 to {MAX_READS_PER_SOURCE}")
    elif reads < len(queries):
        out.append(f"{where}.reads_per_source: {reads} is fewer than its {len(queries)} queries (one read each)")
    outcome = h.get("outcome")
    if not isinstance(outcome, Mapping) or set(outcome) != {"validated_when"} \
            or not isinstance(outcome.get("validated_when"), list) or not outcome["validated_when"]:
        out.append(f"{where}.outcome: a table holding validated_when, a non-empty list of query ids")
    else:
        for qid in outcome["validated_when"]:
            if qid not in ids:
                out.append(f"{where}.outcome.validated_when: {qid!r} is not a query of this hunt")
            elif ids[qid] != "finding":
                out.append(f"{where}.outcome.validated_when: {qid!r} is a context query, not a finding")
    return out


def validate_library(documents: Mapping[str, Any]) -> list[str]:
    out: list[str] = []
    seen: dict[str, str] = {}
    for name in sorted(documents):
        data = documents[name]
        out += validate_hunt(data, file_name=name)
        hid = (data.get("hunt") or {}).get("id") if isinstance(data, Mapping) else None
        if isinstance(hid, str):
            if hid in seen:
                out.append(f"{name}: hunt.id {hid} is also used by {seen[hid]}")
            else:
                seen[hid] = name
    return out


def _build(data: Mapping[str, Any], file_name: str) -> LibraryHunt:
    h = data["hunt"]
    hyp = h["hypothesis"]
    return LibraryHunt(
        id=h["id"], version=int(h["version"]), name=h["name"], peak_type=h["peak_type"], mitre=tuple(h["mitre"]),
        description=h["description"], false_positives=tuple(h.get("false_positives", [])),
        references=tuple(h.get("references", [])), record_kind=h["record_kind"],
        reads_per_source=int(h["reads_per_source"]),
        hypothesis=Hypothesis(hyp["actor"], hyp["behavior"], hyp["location"], hyp["evidence"]),
        fields=tuple(h["data"]["fields"]),
        queries=tuple(HuntQuery(q["id"], q["role"], q["primitive"],
                                {k: v for k, v in q.items() if k not in ("id", "role")}) for q in h["queries"]),
        validated_when=tuple(h["outcome"]["validated_when"]), file_name=file_name,
    )


def read_documents(directory: Path = LIBRARY_DIR) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for path in sorted(directory.glob("*.toml")):
        try:
            out[path.name] = tomllib.loads(path.read_text(encoding="utf-8"))
        except (tomllib.TOMLDecodeError, UnicodeDecodeError) as exc:
            out[path.name] = {"__parse_error__": str(exc)}
    return out


_CACHE: dict[str, tuple[LibraryHunt, ...]] = {}


def load_library(directory: Path = LIBRARY_DIR) -> tuple[LibraryHunt, ...]:
    """The hunts in id order; raises :class:`LibraryError` listing every problem. The
    built-in directory is read once per process (package data, read only)."""
    key = str(directory)
    if key in _CACHE:
        return _CACHE[key]
    documents = read_documents(directory)
    problems = [f"{name}: does not parse as TOML ({doc['__parse_error__']})"
                for name, doc in documents.items() if "__parse_error__" in doc]
    problems += validate_library({n: d for n, d in documents.items() if "__parse_error__" not in d})
    if problems:
        raise LibraryError(problems)
    hunts = tuple(sorted((_build(d, n) for n, d in documents.items()), key=lambda h: h.id))
    _CACHE[key] = hunts
    return hunts


def hunt_by_id(hunt_id: str, hunts: Iterable[LibraryHunt] | None = None) -> LibraryHunt | None:
    return next((h for h in (hunts if hunts is not None else load_library()) if h.id == hunt_id), None)


def library_ids() -> tuple[str, ...]:
    return tuple(h.id for h in load_library())


# --------------------------------------------------------------------------- #
# The outcome rule (shared by the review's library slots and ``run_hunt``)
# --------------------------------------------------------------------------- #
@dataclass
class QueryRun:
    """One query's reads over the target sources: candidates per source, and whether any
    read was cut, timed out, failed a shard or failed on a source."""

    query_id: str
    role: str
    candidates: int = 0
    cut: bool = False
    failed_sources: list[str] = field(default_factory=list)


def counted_candidates(candidates: Iterable[Any]) -> int:
    """The candidates a query's outcome counts toward ``validated_when`` (HUNT-D8): a
    candidate whose history request was cut (its ``note``, "not seen in the part of the
    history read") is listed but never counted, so a ``first_seen`` or ``rare`` finding
    whose history did not answer cannot validate a hunt. ``QueryRun.candidates`` is this
    count for ``run_hunt`` and the review's library slots alike."""
    return sum(1 for c in candidates if getattr(c, "note", None) is None)


def hunt_outcome(hunt: LibraryHunt, runs: Sequence[QueryRun], *, readable_sources: int,
                 missing_everywhere: Sequence[str] = ()) -> str:
    """The code-computed outcome of one hunt (the module docstring's rule)."""
    if readable_sources <= 0 or missing_everywhere:
        return "failed_no_data"
    by_id = {r.query_id: r for r in runs}
    if all(by_id.get(q) is not None and by_id[q].candidates > 0 for q in hunt.validated_when):
        return "validated"
    if any(r.cut or r.failed_sources for r in runs):
        return "inconclusive"
    return "invalidated"


# --------------------------------------------------------------------------- #
# ES|QL text for copy (shown, never executed; ROADMAP section L runs it later)
# --------------------------------------------------------------------------- #
_NUMERIC_FIELDS = frozenset({"destination.port", "source.port", "http.response.status_code"})


def _esql_string(text: str) -> str:
    return '"' + str(text).replace("\\", "\\\\").replace('"', '\\"') + '"'


def _esql_value(field_name: str, text: str) -> str:
    if field_name in _NUMERIC_FIELDS and re.fullmatch(r"-?\d+", text or ""):
        return text
    return _esql_string(text)


def esql_condition(node: Any) -> str:
    """A grammar tree as an ES|QL boolean expression (``==``, ``IN``, ``LIKE``, ``IS NOT
    NULL``, comparisons, ``AND``, ``OR``, ``NOT``); every value a quoted string literal."""
    from ..connectors import filter_grammar as fg

    if node is None:
        return "true"
    if isinstance(node, fg.And):
        return " AND ".join(_wrap(esql_condition(i), i) for i in node.items)
    if isinstance(node, fg.Or):
        return " OR ".join(_wrap(esql_condition(i), i) for i in node.items)
    if isinstance(node, fg.Not):
        return f"NOT ({esql_condition(node.item)})"
    if isinstance(node, fg.Text):
        return f"message LIKE {_esql_string('*' + node.value.text + '*')}"
    name = node.field.name
    if node.op == "exists":
        return f"{name} IS NOT NULL"
    if node.op == "cmp":
        ops = {">=": ">=", "<=": "<=", ">": ">", "<": "<"}
        return f"{name} {ops[node.cmp or '>=']} {_esql_value(name, node.values[0].text)}"
    if node.op == "range":
        parts = []
        if node.low is not None and not node.low.open_end:
            parts.append(f"{name} >= {_esql_value(name, node.low.text)}")
        if node.high is not None and not node.high.open_end:
            parts.append(f"{name} <= {_esql_value(name, node.high.text)}")
        return " AND ".join(parts) or f"{name} IS NOT NULL"
    values = list(node.values)
    if any(v.pattern for v in values):
        likes = [f"{name} LIKE {_esql_string(v.text)}" if v.pattern else f"{name} == {_esql_value(name, v.text)}"
                 for v in values]
        return likes[0] if len(likes) == 1 else "(" + " OR ".join(likes) + ")"
    if len(values) == 1:
        return f"{name} == {_esql_value(name, values[0].text)}"
    return f"{name} IN (" + ", ".join(_esql_value(name, v.text) for v in values) + ")"


def _wrap(text: str, node: Any) -> str:
    from ..connectors import filter_grammar as fg

    return f"({text})" if isinstance(node, (fg.And, fg.Or)) else text


def _cond(text: Any) -> str | None:
    from ..connectors import filter_grammar as fg

    if not isinstance(text, str) or not text.strip():
        return None
    return esql_condition(fg.parse(text).ast)


def esql_query(query: HuntQuery, *, index_pattern: str, window_days: int = 7, time_field: str = "@timestamp") -> str:
    """One query's ES|QL text. ``FROM`` the source's indices of the hunt's record kind."""
    window = f"{time_field} >= NOW() - {int(window_days)} days"
    where = _cond(query.get("where"))
    lines = [f"FROM {index_pattern}"]
    p = query.primitive
    if p == "distinct":
        by = ", ".join(query.get("by") or [])
        lines.append(f"| WHERE {window}" + (f" AND ({where})" if where else ""))
        lines.append(f"| STATS events = COUNT(*), distinct_values = COUNT_DISTINCT({query.get('target')}) BY {by}")
        lines.append(f"| WHERE distinct_values >= {int(query.get('min_distinct') or 2)} "
                     f"AND events >= {int(query.get('min_count') or 1)}")
        lines.append("| SORT distinct_values DESC")
        lines.append("| LIMIT 500")
    elif p == "sequence":
        first, then = _cond(query.get("first")) or "true", _cond(query.get("then")) or "true"
        by = ", ".join(query.get("by") or [])
        lines.insert(0, f"// Agentic SOC checks that a then event follows the first events within "
                        f"{query.get('within')}.")
        lines.append(f"| WHERE {window} AND (({first}) OR ({then}))")
        lines.append(f"| EVAL is_first = CASE({first}, 1, 0), is_then = CASE({then}, 1, 0)")
        lines.append(f"| STATS firsts = SUM(is_first), thens = SUM(is_then), first_at = MIN({time_field}), "
                     f"last_at = MAX({time_field}) BY {by}")
        lines.append(f"| WHERE firsts >= {int(query.get('min_first') or 1)} AND thens >= 1")
        lines.append("| SORT firsts DESC")
        lines.append("| LIMIT 100")
    elif p == "first_seen":
        pair = list(query.get("pair") or [])
        history = int(query.get("history_days") or 14)
        if query.get("pair_range") == "network":
            lines.insert(0, f"// Agentic SOC compares {pair[-1] if pair else 'the address'} as its /24 or /64 range.")
        lines.append(f"| WHERE {time_field} >= NOW() - {int(window_days) + history} days"
                     + (f" AND ({where})" if where else ""))
        lines.append(f"| STATS first_at = MIN({time_field}), events = COUNT(*) BY {', '.join(pair)}")
        lines.append(f"| WHERE first_at >= NOW() - {int(window_days)} days")
        lines.append("| SORT first_at DESC")
        lines.append("| LIMIT 500")
    elif p == "rare":
        lines.append(f"| WHERE {window}" + (f" AND ({where})" if where else ""))
        lines.append(f"| STATS events = COUNT(*), hosts = COUNT_DISTINCT(host.name) BY {query.get('field')}")
        lines.append(f"| WHERE hosts <= {int(query.get('max_hosts') or 2)}")
        lines.append("| SORT events ASC")
        lines.append("| LIMIT 200")
    return "\n".join(lines)


ESQL_MAX_CHARS = 4_000


def esql_text(hunt: LibraryHunt, *, index_pattern: str, window_days: int = 7, time_field: str = "@timestamp") -> str:
    """Every query of a hunt as ES|QL, one block per query (at most 4,000 characters; a
    longer text keeps whole queries only)."""
    blocks: list[str] = []
    for q in hunt.queries:
        block = f"// {hunt.id}: {q.id} ({q.role})\n" + esql_query(q, index_pattern=index_pattern,
                                                                    window_days=window_days, time_field=time_field)
        if len("\n\n".join([*blocks, block])) > ESQL_MAX_CHARS:
            break
        blocks.append(block)
    return "\n\n".join(blocks)


def grammar_texts(hunt: LibraryHunt) -> list[dict[str, Any]]:
    """Each query's id, role, primitive and canonical grammar text (``HuntLibraryEntry.queries``)."""
    from ..engine.hunt_grammar import grammar_text

    return [{"id": q.id, "role": q.role, "primitive": q.primitive,
             "grammar": grammar_text({k: q.get(k) for k in ("where", "first", "then") if q.get(k)})}
            for q in hunt.queries]


def checked_queries(hunt: LibraryHunt) -> list[str]:
    """Every grammar problem of a hunt's queries under the model field policy (empty when
    each query's grammar text passes ``check_query(policy=FieldPolicy.MODEL)``)."""
    out: list[str] = []
    for q in hunt.queries:
        for key in ("where", "first", "then"):
            if q.get(key):
                out += grammar_problems(q.get(key), f"{hunt.id}.{q.id}.{key}")
    return out


__all__ = [
    "ESQL_MAX_CHARS", "HuntQuery", "LIBRARY_DIR", "LIBRARY_PRIMITIVES", "LibraryError", "LibraryHunt",
    "OUTCOMES", "OUTCOME_SENTENCES", "QueryRun", "REFERENCE_ALLOWLIST", "checked_queries", "counted_candidates",
    "esql_condition",
    "esql_query", "esql_text", "grammar_texts", "hunt_by_id", "hunt_outcome", "library_ids", "load_library",
    "read_documents", "reference_allowed", "validate_hunt", "validate_library",
]
