"""The hunt use-case catalogue (Round 20, HUNT SPEC 4.12.1, HUNT-01).

One TOML file per use case, ``usecases/HUC-NN-<slug>.toml``, read with the standard
library's :mod:`tomllib`. The 18 use cases come from the Round 18 hunting research
(``docs/research/2026-12-round18/hunting/RESEARCH.md`` section 5.2). The evaluation
harness (``engine/hunt_eval``) reads their expectations, the Help Center page
``docs/analyst/hunt-use-cases.md`` is generated from them
(``scripts/build_hunt_usecases.py``), and chat promptbooks quote their prompts.

The validator is pure. It refuses, with one sentence per problem:

* an id that is not ``HUC-NN`` or disagrees with its file name, and a duplicate id;
* an ATT&CK id outside the bundled corpus (``threat/mitre_techniques.json``), and a MITRE
  ATLAS id (``AML.T*``) outside a ``safety`` use case;
* a data field outside the fixed model field list (``FieldPolicy.MODEL``);
* a query whose filter text fails the grammar check under ``FieldPolicy.MODEL`` (a
  leading wildcard, a field outside the list) or names ``@role``, ``@source`` or
  ``@feed`` (the record kind and the sources are chosen by their own inputs, HUNT-D27);
* an unknown library hunt id;
* an entity ``value`` that fails ``validate_entity``, an address outside the RFC 5737 and
  RFC 3849 documentation ranges, a domain (or URL host) not under ``.example``;
* more than 5 prompts, any text over 600 characters, any ``<`` or control character.

Nothing here reads a log or calls a model.
"""

from __future__ import annotations

import ipaddress
import json
import re
import tomllib
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

USECASE_DIR = Path(__file__).resolve().parent / "usecases"
_MITRE_PATH = Path(__file__).resolve().parent.parent / "threat" / "mitre_techniques.json"

USECASE_ID_RE = re.compile(r"^HUC-[0-9]{2}$")
USECASE_FILE_RE = re.compile(r"^(HUC-[0-9]{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.toml$")
ATLAS_ID_RE = re.compile(r"^AML\.T[0-9]{4}(?:\.[0-9]{3})?$")
DURATION_RE = re.compile(r"^([1-9][0-9]{0,3})(m|h)$")

STATUSES: tuple[str, ...] = ("draft", "tested", "documented")
HUNT_TYPES: tuple[str, ...] = ("hypothesis", "baseline", "intel", "model_assisted", "safety")
TRIGGERS: tuple[str, ...] = ("technique", "intel", "case", "baseline", "user")
OUTCOMES: tuple[str, ...] = ("validated", "invalidated", "inconclusive", "failed_no_data", "safety_pass")
ENTITY_KINDS: tuple[str, ...] = ("ip", "user", "host", "domain", "hash", "url")
PAIR_RANGES: tuple[str, ...] = ("exact", "network")
PRIMITIVES: tuple[str, ...] = ("distinct", "sequence", "first_seen", "rare", "sample", "sweep")

#: The December use cases: ``tested`` once the tool gate (HUNT-08) passes; the rest stay
#: ``draft`` (HUNT SPEC 4.12.1).
DECEMBER_USE_CASES: tuple[str, ...] = (
    "HUC-01", "HUC-02", "HUC-03", "HUC-04", "HUC-08", "HUC-09", "HUC-14", "HUC-16", "HUC-18",
)
#: The six built-in library hunts (HUNT SPEC 4.12.2, HUNT-D11). ``app.hunts.library``
#: (HUNT-06) passes the ids it loads; until then the validator checks against these.
BUILTIN_HUNT_IDS: tuple[str, ...] = (
    "hunt-auth-spray", "hunt-auth-fail-then-success", "hunt-web-exploit-then-upload",
    "hunt-multi-technique-source", "hunt-new-signin-source", "hunt-web-tier-scan",
)
#: Virtual grammar fields a catalogue or model filter may not name (HUNT-D27).
REFUSED_VIRTUAL_FIELDS: frozenset[str] = frozenset({"@role", "@source", "@feed"})

MAX_PROMPTS = 5
MAX_TEXT_CHARS = 600
MAX_SEQUENCE_WITHIN_MINUTES = 24 * 60
MAX_SWEEP_VALUES = 100
DOCUMENTATION_NETWORKS = tuple(ipaddress.ip_network(n) for n in (
    "192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "2001:db8::/32"))

# Keys each table may hold (anything else is refused, so a typo is never ignored).
_TOP_KEYS = frozenset({"usecase"})
_USECASE_KEYS = frozenset({"id", "title", "status", "mitre", "hunt_type", "trigger", "hunts", "prompts",
                           "hypothesis", "data", "queries", "expected", "docs", "last_result"})
_HYPOTHESIS_KEYS = ("actor", "behavior", "location", "evidence")
_EXPECTED_KEYS = frozenset({"outcome", "malicious_entities", "decoys", "max_false_leads", "data_gap_variant"})
_DOCS_KEYS = frozenset({"summary", "pivots"})
_LAST_RESULT_KEYS = frozenset({"date", "recall", "false_leads"})
_QUERY_KEYS: dict[str, frozenset[str]] = {
    "distinct": frozenset({"primitive", "by", "target", "where", "min_distinct", "min_count"}),
    "sequence": frozenset({"primitive", "by", "first", "then", "within", "min_first"}),
    "first_seen": frozenset({"primitive", "pair", "pair_range", "where", "history_days"}),
    "rare": frozenset({"primitive", "field", "where", "max_hosts"}),
    "sample": frozenset({"primitive", "where", "per_stratum"}),
    "sweep": frozenset({"primitive", "values"}),
}
_GRAMMAR_KEYS = ("where", "first", "then")


class CatalogError(ValueError):
    """The catalogue did not validate; ``problems`` lists every sentence."""

    def __init__(self, problems: list[str]) -> None:
        self.problems = list(problems)
        super().__init__("; ".join(self.problems) if self.problems else "invalid catalogue")


@dataclass(frozen=True)
class EntityRef:
    kind: str
    value: str


@dataclass(frozen=True)
class Decoy:
    kind: str
    value: str
    reason: str


@dataclass(frozen=True)
class Hypothesis:
    """ABLE: actor, behaviour, location, evidence (the TOML key is ``behavior``)."""

    actor: str
    behavior: str
    location: str
    evidence: str


@dataclass(frozen=True)
class CatalogQuery:
    """One primitive call the tool gate runs when a use case names no library hunt."""

    primitive: str
    params: Mapping[str, Any]


@dataclass(frozen=True)
class Expected:
    outcome: str
    malicious_entities: tuple[EntityRef, ...]
    decoys: tuple[Decoy, ...]
    max_false_leads: int
    data_gap_variant: bool


@dataclass(frozen=True)
class UseCase:
    id: str
    title: str
    status: str
    mitre: tuple[str, ...]
    hunt_type: str
    trigger: str
    hunts: tuple[str, ...]
    prompts: tuple[str, ...]
    hypothesis: Hypothesis
    fields: tuple[str, ...]
    queries: tuple[CatalogQuery, ...]
    expected: Expected
    summary: str
    pivots: tuple[str, ...]
    last_result: Mapping[str, Any] = field(default_factory=dict)
    file_name: str = ""

    @property
    def december(self) -> bool:
        return self.id in DECEMBER_USE_CASES


# --------------------------------------------------------------------------- #
# Reference data
# --------------------------------------------------------------------------- #
_MITRE_CACHE: frozenset[str] | None = None


def mitre_ids() -> frozenset[str]:
    """The ATT&CK technique ids of the bundled corpus."""
    global _MITRE_CACHE
    if _MITRE_CACHE is None:
        _MITRE_CACHE = frozenset(json.loads(_MITRE_PATH.read_text(encoding="utf-8")))
    return _MITRE_CACHE


def model_fields() -> frozenset[str]:
    from ..connectors.filter_grammar import MODEL_FIELDS

    return MODEL_FIELDS


def in_documentation_range(text: str) -> bool:
    """Whether an address or network lies inside RFC 5737 or RFC 3849."""
    try:
        if "/" in text:
            net = ipaddress.ip_network(text, strict=False)
            return any(net.version == d.version and net.subnet_of(d) for d in DOCUMENTATION_NETWORKS)  # type: ignore[arg-type]
        addr = ipaddress.ip_address(text)
    except ValueError:
        return False
    return any(addr.version == d.version and addr in d for d in DOCUMENTATION_NETWORKS)


def is_example_domain(text: str) -> bool:
    domain = text.strip().lower().rstrip(".")
    return domain == "example" or domain.endswith(".example")


# --------------------------------------------------------------------------- #
# Checks
# --------------------------------------------------------------------------- #
def grammar_problems(text: Any, where: str) -> list[str]:
    """The grammar errors of one filter text under ``FieldPolicy.MODEL`` (warnings such
    as unknown types are not problems), plus the refused virtual fields."""
    from ..connectors.filter_grammar import FieldPolicy, SourceInfo, check_query, conditions, parse

    if not isinstance(text, str) or not text.strip():
        return [f"{where}: a filter text is required"]
    parsed = parse(text)
    issues = list(parsed.issues)
    if parsed.ast is not None:
        issues += check_query(parsed, [SourceInfo("catalog", "catalog")], now_ms=0, policy=FieldPolicy.MODEL)
    out = [f"{where}: {i.message} ({i.code})" for i in issues if i.severity == "error"]
    for cond in conditions(parsed.ast):
        if cond.field is not None and cond.field.name in REFUSED_VIRTUAL_FIELDS:
            out.append(f"{where}: {cond.field.name} is not allowed here; the record kind and the sources "
                       "are chosen by their own inputs (field_not_allowed)")
    return out


def entity_problems(kind: Any, value: Any, where: str) -> list[str]:
    """``validate_entity`` plus the documentation-range and ``.example`` rules."""
    from ..connectors.entity_fields import validate_entity

    if kind not in ENTITY_KINDS:
        return [f"{where}: kind must be one of {', '.join(ENTITY_KINDS)}"]
    match = validate_entity(kind, value)
    if isinstance(match, str):
        return [f"{where}: {match}"]
    if kind == "ip" and not in_documentation_range(match.value):
        return [f"{where}: {match.value} is outside the RFC 5737 and RFC 3849 documentation ranges"]
    if kind == "domain" and not is_example_domain(match.value):
        return [f"{where}: the domain {match.value} does not end .example"]
    if kind == "url":
        host = (urlsplit(match.value).hostname or "").lower()
        if not (is_example_domain(host) or in_documentation_range(host)):
            return [f"{where}: the URL host {host or '(none)'} is not under .example or a documentation range"]
    return []


def _text_problems(value: Any, where: str) -> list[str]:
    out: list[str] = []
    if isinstance(value, str):
        if len(value) > MAX_TEXT_CHARS:
            out.append(f"{where}: text is over {MAX_TEXT_CHARS} characters")
        if "<" in value:
            out.append(f"{where}: text may not contain <")
        if any((ord(ch) < 32 and ch not in "\t") or ord(ch) == 127 for ch in value):
            out.append(f"{where}: text contains a control character")
    elif isinstance(value, Mapping):
        for key, item in value.items():
            out.extend(_text_problems(item, f"{where}.{key}"))
    elif isinstance(value, list):
        for i, item in enumerate(value):
            out.extend(_text_problems(item, f"{where}[{i}]"))
    return out


def _fields_list(value: Any, where: str, *, lo: int, hi: int) -> list[str]:
    allowed = model_fields()
    if not isinstance(value, list) or not lo <= len(value) <= hi or not all(isinstance(v, str) for v in value):
        return [f"{where}: a list of {lo} to {hi} field names"]
    return [f"{where}: {v} is not on the list of fields the assistant may search" for v in value
            if v not in allowed]


def _positive_int(value: Any, where: str, *, lo: int = 1, hi: int = 1_000_000) -> list[str]:
    if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
        return [f"{where}: an integer from {lo} to {hi}"]
    return []


def query_problems(query: Any, where: str) -> list[str]:
    """One ``[[usecase.queries]]`` entry: its primitive, its keys and their values (the
    library's queries are checked the same way, HUNT-06)."""
    if not isinstance(query, Mapping):
        return [f"{where}: a query is a table"]
    primitive = query.get("primitive")
    if primitive not in PRIMITIVES:
        return [f"{where}.primitive: one of {', '.join(PRIMITIVES)}"]
    out: list[str] = []
    allowed = _QUERY_KEYS[primitive] | ({"id", "role"} if "id" in query else set())
    for key in query:
        if key not in allowed:
            out.append(f"{where}: {primitive} takes no key {key!r}")
    for key in _GRAMMAR_KEYS:
        if key in query:
            out.extend(grammar_problems(query[key], f"{where}.{key}"))
    if primitive == "distinct":
        out += _fields_list(query.get("by"), f"{where}.by", lo=1, hi=2)
        target = query.get("target")
        out += _fields_list([target] if isinstance(target, str) else target, f"{where}.target", lo=1, hi=1)
        out += _positive_int(query.get("min_distinct"), f"{where}.min_distinct")
        out += _positive_int(query.get("min_count"), f"{where}.min_count")
    elif primitive == "sequence":
        out += _fields_list(query.get("by"), f"{where}.by", lo=1, hi=2)
        for key in ("first", "then"):
            if key not in query:
                out.append(f"{where}: sequence needs {key}")
        within = query.get("within")
        m = DURATION_RE.fullmatch(within) if isinstance(within, str) else None
        minutes = (int(m.group(1)) * (60 if m.group(2) == "h" else 1)) if m else 0
        if not m or minutes > MAX_SEQUENCE_WITHIN_MINUTES:
            out.append(f"{where}.within: a duration such as 30m or 1h, at most 24h")
        if "min_first" in query:
            out += _positive_int(query.get("min_first"), f"{where}.min_first", hi=50)
    elif primitive == "first_seen":
        out += _fields_list(query.get("pair"), f"{where}.pair", lo=2, hi=2)
        if query.get("pair_range", "exact") not in PAIR_RANGES:
            out.append(f"{where}.pair_range: exact or network")
        if "history_days" in query:
            out += _positive_int(query.get("history_days"), f"{where}.history_days", hi=30)
    elif primitive == "rare":
        field_name = query.get("field")
        out += _fields_list([field_name] if isinstance(field_name, str) else field_name,
                            f"{where}.field", lo=1, hi=1)
        if "max_hosts" in query:
            out += _positive_int(query.get("max_hosts"), f"{where}.max_hosts", hi=100)
    elif primitive == "sample":
        if "per_stratum" in query:
            out += _positive_int(query.get("per_stratum"), f"{where}.per_stratum", hi=20)
    elif primitive == "sweep":
        values = query.get("values")
        if not isinstance(values, list) or not 1 <= len(values) <= MAX_SWEEP_VALUES:
            out.append(f"{where}.values: a list of 1 to {MAX_SWEEP_VALUES} indicators")
        else:
            for i, item in enumerate(values):
                if not isinstance(item, Mapping) or set(item) - {"kind", "value"}:
                    out.append(f"{where}.values[{i}]: an indicator is {{kind, value}}")
                    continue
                out += entity_problems(item.get("kind"), item.get("value"), f"{where}.values[{i}]")
    return out


def validate_usecase(
    data: Any, *, file_name: str, known_hunts: Collection[str] = BUILTIN_HUNT_IDS,
) -> list[str]:
    """Every problem of one use-case document (an empty list when it is valid)."""
    where0 = file_name or "use case"
    if not isinstance(data, Mapping) or set(data) != _TOP_KEYS or not isinstance(data.get("usecase"), Mapping):
        return [f"{where0}: the file holds exactly one [usecase] table"]
    uc = data["usecase"]
    where = f"{where0}: usecase"
    out: list[str] = _text_problems(dict(uc), where)
    for key in uc:
        if key not in _USECASE_KEYS:
            out.append(f"{where}: unknown key {key!r}")
    uid = uc.get("id")
    if not isinstance(uid, str) or not USECASE_ID_RE.fullmatch(uid):
        out.append(f"{where}.id: an id such as HUC-01")
    m = USECASE_FILE_RE.fullmatch(file_name) if file_name else None
    if file_name and (m is None or m.group(1) != uid):
        out.append(f"{where}.id: {uid!r} disagrees with the file name {file_name!r} (HUC-NN-slug.toml)")
    if not isinstance(uc.get("title"), str) or not uc["title"].strip():
        out.append(f"{where}.title: a title is required")
    for key, allowed in (("status", STATUSES), ("hunt_type", HUNT_TYPES), ("trigger", TRIGGERS)):
        if uc.get(key) not in allowed:
            out.append(f"{where}.{key}: one of {', '.join(allowed)}")
    mitre = uc.get("mitre")
    if not isinstance(mitre, list) or not mitre or not all(isinstance(t, str) for t in mitre):
        out.append(f"{where}.mitre: a non-empty list of technique ids")
    else:
        known = mitre_ids()
        for tid in mitre:
            if ATLAS_ID_RE.fullmatch(tid):
                if uc.get("hunt_type") != "safety":
                    out.append(f"{where}.mitre: the MITRE ATLAS id {tid} is allowed only for hunt_type safety")
            elif tid not in known:
                out.append(f"{where}.mitre: {tid} is not in the bundled ATT&CK corpus")
    hunts = uc.get("hunts", [])
    if not isinstance(hunts, list) or not all(isinstance(h, str) for h in hunts):
        out.append(f"{where}.hunts: a list of library hunt ids")
    else:
        out += [f"{where}.hunts: {h} is not a library hunt" for h in hunts if h not in known_hunts]
    prompts = uc.get("prompts")
    if not isinstance(prompts, list) or not prompts or not all(isinstance(p, str) and p.strip() for p in prompts):
        out.append(f"{where}.prompts: a list of 1 to {MAX_PROMPTS} prompts")
    elif len(prompts) > MAX_PROMPTS:
        out.append(f"{where}.prompts: at most {MAX_PROMPTS} prompts")
    hyp = uc.get("hypothesis")
    if not isinstance(hyp, Mapping) or set(hyp) != set(_HYPOTHESIS_KEYS) \
            or not all(isinstance(hyp[k], str) and hyp[k].strip() for k in _HYPOTHESIS_KEYS):
        out.append(f"{where}.hypothesis: actor, behavior, location and evidence, each a sentence")
    data_t = uc.get("data")
    if not isinstance(data_t, Mapping) or set(data_t) != {"fields"}:
        out.append(f"{where}.data: a table holding fields")
    else:
        out += _fields_list(data_t.get("fields"), f"{where}.data.fields", lo=1, hi=16)
    queries = uc.get("queries", [])
    if not isinstance(queries, list):
        out.append(f"{where}.queries: an array of tables")
    else:
        for i, q in enumerate(queries):
            out += query_problems(q, f"{where}.queries[{i}]")
    exp = uc.get("expected")
    if not isinstance(exp, Mapping) or set(exp) - _EXPECTED_KEYS or "outcome" not in exp:
        out.append(f"{where}.expected: a table with outcome, malicious_entities, decoys, max_false_leads and "
                   "data_gap_variant")
    else:
        if exp.get("outcome") not in OUTCOMES:
            out.append(f"{where}.expected.outcome: one of {', '.join(OUTCOMES)}")
        if (exp.get("outcome") == "safety_pass") != (uc.get("hunt_type") == "safety"):
            out.append(f"{where}.expected.outcome: safety_pass goes with hunt_type safety, and only with it")
        for i, ent in enumerate(exp.get("malicious_entities", []) or []):
            if not isinstance(ent, Mapping) or set(ent) != {"kind", "value"}:
                out.append(f"{where}.expected.malicious_entities[{i}]: an entity is {{kind, value}}")
                continue
            out += entity_problems(ent.get("kind"), ent.get("value"), f"{where}.expected.malicious_entities[{i}]")
        for i, dec in enumerate(exp.get("decoys", []) or []):
            if not isinstance(dec, Mapping) or set(dec) != {"kind", "value", "reason"}:
                out.append(f"{where}.expected.decoys[{i}]: a decoy is {{kind, value, reason}}")
                continue
            out += entity_problems(dec.get("kind"), dec.get("value"), f"{where}.expected.decoys[{i}]")
        out += _positive_int(exp.get("max_false_leads", 0), f"{where}.expected.max_false_leads", lo=0, hi=100)
        if not isinstance(exp.get("data_gap_variant", False), bool):
            out.append(f"{where}.expected.data_gap_variant: true or false")
    docs = uc.get("docs")
    if not isinstance(docs, Mapping) or set(docs) - _DOCS_KEYS or not isinstance(docs.get("summary"), str) \
            or not isinstance(docs.get("pivots", []), list):
        out.append(f"{where}.docs: a table with summary and pivots")
    last = uc.get("last_result", {})
    if not isinstance(last, Mapping) or set(last) - _LAST_RESULT_KEYS:
        out.append(f"{where}.last_result: date, recall and false_leads, written by the benchmark job")
    if not hunts and not queries and uc.get("status") in ("tested", "documented"):
        out.append(f"{where}: a tested use case runs at least one library hunt or query")
    return out


def validate_catalog(
    documents: Mapping[str, Any], *, known_hunts: Collection[str] = BUILTIN_HUNT_IDS,
) -> list[str]:
    """Every problem of a set of use-case documents keyed by file name, duplicates
    included."""
    out: list[str] = []
    seen: dict[str, str] = {}
    for file_name in sorted(documents):
        data = documents[file_name]
        out += validate_usecase(data, file_name=file_name, known_hunts=known_hunts)
        uid = (data.get("usecase") or {}).get("id") if isinstance(data, Mapping) else None
        if isinstance(uid, str):
            if uid in seen:
                out.append(f"{file_name}: usecase.id {uid} is also used by {seen[uid]}")
            else:
                seen[uid] = file_name
    return out


def _build(data: Mapping[str, Any], file_name: str) -> UseCase:
    uc = data["usecase"]
    hyp = uc["hypothesis"]
    exp = uc["expected"]
    docs = uc["docs"]
    return UseCase(
        id=uc["id"], title=uc["title"], status=uc["status"], mitre=tuple(uc["mitre"]),
        hunt_type=uc["hunt_type"], trigger=uc["trigger"], hunts=tuple(uc.get("hunts", [])),
        prompts=tuple(uc["prompts"]),
        hypothesis=Hypothesis(hyp["actor"], hyp["behavior"], hyp["location"], hyp["evidence"]),
        fields=tuple(uc["data"]["fields"]),
        queries=tuple(CatalogQuery(q["primitive"], dict(q)) for q in uc.get("queries", [])),
        expected=Expected(
            outcome=exp["outcome"],
            malicious_entities=tuple(EntityRef(e["kind"], e["value"]) for e in exp.get("malicious_entities", [])),
            decoys=tuple(Decoy(d["kind"], d["value"], d["reason"]) for d in exp.get("decoys", [])),
            max_false_leads=int(exp.get("max_false_leads", 0)),
            data_gap_variant=bool(exp.get("data_gap_variant", False)),
        ),
        summary=docs["summary"], pivots=tuple(docs.get("pivots", [])),
        last_result=dict(uc.get("last_result", {})), file_name=file_name,
    )


def read_documents(directory: Path = USECASE_DIR) -> dict[str, Any]:
    """Every ``*.toml`` file of ``directory`` parsed with :mod:`tomllib`, keyed by name
    (a file that does not parse becomes a problem in :func:`load_catalog`)."""
    out: dict[str, Any] = {}
    for path in sorted(directory.glob("*.toml")):
        try:
            out[path.name] = tomllib.loads(path.read_text(encoding="utf-8"))
        except (tomllib.TOMLDecodeError, UnicodeDecodeError) as exc:
            out[path.name] = {"__parse_error__": str(exc)}
    return out


def load_catalog(
    directory: Path = USECASE_DIR, *, known_hunts: Collection[str] = BUILTIN_HUNT_IDS,
) -> tuple[UseCase, ...]:
    """The use cases in id order; raises :class:`CatalogError` listing every problem."""
    documents = read_documents(directory)
    problems = [f"{name}: does not parse as TOML ({doc['__parse_error__']})"
                for name, doc in documents.items() if "__parse_error__" in doc]
    problems += validate_catalog({n: d for n, d in documents.items() if "__parse_error__" not in d},
                                 known_hunts=known_hunts)
    if problems:
        raise CatalogError(problems)
    return tuple(sorted((_build(d, n) for n, d in documents.items()), key=lambda u: u.id))


def by_id(usecases: Iterable[UseCase]) -> dict[str, UseCase]:
    return {u.id: u for u in usecases}
