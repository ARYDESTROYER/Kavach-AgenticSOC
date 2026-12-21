"""The daily event review's lead scoring and lead identity (Round 20, HUNT SPEC 4.8.3,
4.8.4, 4.12.5 step 5, HUNT-D9, HUNT-D10, HUNT-D38, HUNT-D40, HUNT-D44).

Pure: no I/O, no clock, no model. Every point a lead carries comes from one table
(:data:`POINTS`), with a code-built ``detail`` sentence the lead's Explain shows; a log value
never becomes a sentence's wording beyond being quoted as data (#9).

* **The entity** of a sampled event (HUNT-D38): chosen from its category, so an outside
  scanner is never the lead of a web-tier scan (:func:`entity_of`).
* **Lead identity** (HUNT-D44): ``lead_key`` is the first 16 hex characters of SHA-256 of
  ``kind|value|pair kind|pair value``, an address in a first-seen pair compared as its /24
  or /64 range, so one entity and pair found by several methods is one lead.
* **Points** (4.8.4): ``indicator`` 40, ``first_seen`` 25 (+10 ``first_seen_success``),
  ``rarity`` up to 20, ``library`` 30, ``fail_then_success`` 15, ``outside_hours`` 10 and
  ``busy`` 15. A candidate whose history read was cut scores 0 for every component the
  history feeds (HUNT-D8).
* **Caps** (4.8.4): per method, at most 5 random-review leads per stratum, 3 leads per entity
  and 40 in all; remaining ties break by a hash of the run seed and the lead key. Slot 2's
  cap takes its two pair kinds in turn (HUNT2-R9, :func:`interleave_findings`).
"""

from __future__ import annotations

import hashlib
import ipaddress
import math
import statistics
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

#: The points of each component (HUNT SPEC 4.8.4; ``rarity`` is the most it can reach).
POINTS: dict[str, int] = {
    "indicator": 40, "first_seen": 25, "first_seen_success": 10, "rarity": 20, "library": 30,
    "fail_then_success": 15, "outside_hours": 10, "busy": 15,
}
#: The components the history feeds (0 when the history read was cut, HUNT-D8).
HISTORY_COMPONENTS: frozenset[str] = frozenset({"first_seen", "first_seen_success", "rarity", "outside_hours",
                                                "busy"})
#: The components known before the hour-of-week read (the pre-rank, 4.12.5 step 5c).
PRE_RANK_COMPONENTS: tuple[str, ...] = ("indicator", "first_seen", "first_seen_success", "rarity",
                                         "fail_then_success")
#: A sampled event that scores at least this is a candidate (lead or not).
CANDIDATE_POINTS = 10
#: ``busy``: at least this many non-failure events in the hour, and this many times the median.
BUSY_MIN_EVENTS = 50
BUSY_FACTOR = 10
#: The caps of one run (4.8.4).
PER_STRATUM = 5
PER_ENTITY = 3
MAX_LEADS = 40
#: The leads a person is asked to grade (the review sample, 5.4).
REVIEW_SAMPLE = 3
#: The method families of a suppression (HUNT SPEC 4.8.3).
FIXED_FAMILIES: tuple[str, ...] = ("indicators", "first_seen", "rare", "random")
#: The categories whose entity is the account, then the host (HUNT-D38).
ACCOUNT_CATEGORIES = frozenset({"authentication", "iam"})
HOST_CATEGORIES = frozenset({"process", "file", "registry", "driver", "library", "package"})
NETWORK_CATEGORIES = frozenset({"network", "web"})
#: The longest detail sentence of a component (the model bound).
DETAIL_CHARS = 120
#: The documentation ranges an address is never "internal" in (HUNT-D38).
_DOC_NETWORKS = tuple(ipaddress.ip_network(n) for n in (
    "192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "198.18.0.0/15", "2001:db8::/32"))


# --------------------------------------------------------------------------- #
# Values
# --------------------------------------------------------------------------- #
def first_value(value: Any) -> Any:
    """The first scalar of a value that may be a list."""
    if isinstance(value, (list, tuple)):
        for item in value:
            if item not in (None, "", []):
                return item
        return None
    return value


def text_of(value: Any) -> str | None:
    value = first_value(value)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def dotted(doc: Mapping[str, Any] | None, path: str) -> Any:
    """``doc[path]`` flat or nested (a sampled row's ``source`` is flat)."""
    if not isinstance(doc, Mapping):
        return None
    if path in doc:
        return doc[path]
    node: Any = doc
    for part in path.split("."):
        if not isinstance(node, Mapping) or part not in node:
            return None
        node = node[part]
    return node


def is_internal(value: Any) -> bool:
    """RFC 1918, loopback and link-local addresses, never a documentation range
    (``engine/threat_context.py``'s rule, HUNT-D38)."""
    text = text_of(value)
    if text is None:
        return False
    try:
        addr = ipaddress.ip_address(text)
    except ValueError:
        return False
    for net in _DOC_NETWORKS:
        try:
            if addr in net:
                return False
        except TypeError:
            continue
    return bool(addr.is_private or addr.is_loopback or addr.is_link_local)


def network_of(value: Any) -> str | None:
    """An address as its /24 (IPv4) or /64 (IPv6) range."""
    text = text_of(value)
    if text is None:
        return None
    try:
        addr = ipaddress.ip_address(text)
    except ValueError:
        try:
            return str(ipaddress.ip_network(text, strict=False))
        except ValueError:
            return None
    prefix = 24 if addr.version == 4 else 64
    return str(ipaddress.ip_network(f"{addr}/{prefix}", strict=False))


def categories(doc: Mapping[str, Any] | None) -> set[str]:
    raw = dotted(doc, "event.category")
    items = raw if isinstance(raw, (list, tuple)) else [raw]
    return {str(c).strip().lower() for c in items if c not in (None, "")}


# --------------------------------------------------------------------------- #
# The entity of a sampled event (HUNT-D38)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class EntityRef:
    """One entity: its kind (``user``, ``host``, ``ip``, ...), the field it was read from
    and its value."""

    kind: str
    field: str
    value: str

    @property
    def key(self) -> tuple[str, str]:
        return (self.kind, self.value)


def entity_of(doc: Mapping[str, Any] | None) -> EntityRef | None:
    """The one entity a sampled event stands for (HUNT-D38), else ``None``."""
    cats = categories(doc)
    user = text_of(dotted(doc, "user.name"))
    host = text_of(dotted(doc, "host.name"))
    sip = text_of(dotted(doc, "source.ip"))
    internal = sip is not None and is_internal(sip)

    def as_user() -> EntityRef | None:
        return EntityRef("user", "user.name", user) if user else None

    def as_host() -> EntityRef | None:
        return EntityRef("host", "host.name", host) if host else None

    def as_ip() -> EntityRef | None:
        return EntityRef("ip", "source.ip", sip) if sip and internal else None

    if cats & ACCOUNT_CATEGORIES:
        return as_user() or as_ip()
    if cats & HOST_CATEGORIES:
        return as_host()
    if "network" in cats and text_of(dotted(doc, "dns.question.name")):
        return as_host() or as_ip()
    if cats & NETWORK_CATEGORIES or sip:
        if sip and internal:
            return as_ip()
        if sip:
            return as_host()
        return as_host() or as_user()
    return as_host() or as_user()


# --------------------------------------------------------------------------- #
# Lead identity (HUNT-D44)
# --------------------------------------------------------------------------- #
def lead_key(kind: str, value: str, pair_kind: str | None = None, pair_value: str | None = None) -> str:
    """The first 16 hex characters of SHA-256 of ``kind|value|pair kind|pair value``."""
    raw = f"{kind}|{value}|{pair_kind or ''}|{pair_value or ''}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def tie_hash(seed: str, key: str) -> str:
    """The tie-break of two leads (a hash of the run seed and the lead key)."""
    return hashlib.sha256(f"{seed}|{key}".encode()).hexdigest()


def kind_of_field(path: str) -> str:
    """The entity kind a field's value is (``value`` with the field named when it is none)."""
    p = str(path or "").lower()
    if p.endswith("user.name") or p == "user":
        return "user"
    if p.endswith("host.name") or p.endswith("host.hostname") or p == "host":
        return "host"
    if p == "ip" or p.endswith(".ip") or p.endswith("_ip"):
        return "ip"
    if p.endswith("dns.question.name") or p.endswith(".domain") or p == "domain":
        return "domain"
    if "hash" in p:
        return "hash"
    if p in ("url.full", "url.original"):
        return "url"
    return "value"


# --------------------------------------------------------------------------- #
# Components
# --------------------------------------------------------------------------- #
@dataclass
class Component:
    name: str
    points: int
    detail: str = ""

    def as_dict(self) -> dict[str, Any]:
        return {"name": self.name, "points": int(self.points), "detail": self.detail[:DETAIL_CHARS]}


def rarity_points(count: int, total: int, *, complete: bool) -> int:
    """``min(20, 5 x -log10(share))``, 20 when absent from a history read that was not cut, 0
    when the history read was cut (HUNT-D8)."""
    if not complete:
        return 0
    if count <= 0:
        return POINTS["rarity"]
    if total <= 0:
        return 0
    share = count / total
    if share >= 1:
        return 0
    return int(min(POINTS["rarity"], math.floor(5 * -math.log10(share))))


def rarity_component(field_name: str, count: int, total: int, *, complete: bool, days: int) -> Component | None:
    points = rarity_points(count, total, complete=complete)
    if points <= 0:
        return None
    if count <= 0:
        detail = f"Its {field_name} was not seen in {days} days of history."
    else:
        detail = f"Its {field_name} is {count} of {total} history values."
    return Component("rarity", points, detail)


def hour_counts(entry: Mapping[str, Any] | None, weekday: int, hour: int) -> dict[str, int]:
    """``{local date: non-failure events}`` of one entity at one hour of week."""
    hours = (entry or {}).get("hours") if isinstance(entry, Mapping) else None
    got = (hours or {}).get(f"{weekday}:{hour}") if isinstance(hours, Mapping) else None
    return {str(k): int(v) for k, v in (got or {}).items()} if isinstance(got, Mapping) else {}


def outside_hours(entry: Mapping[str, Any] | None, weekday: int, hour: int, day: str) -> bool:
    """No non-failure events for the entity at that hour of week in the history, the event's
    own date left out."""
    counts = hour_counts(entry, weekday, hour)
    return not any(v > 0 for d, v in counts.items() if d != day)


def busy(entry: Mapping[str, Any] | None, weekday: int, hour: int, day: str, *, history_days: int = 14) -> bool:
    """The entity's non-failure events in that local hour on the event's date are at least 10
    times the median of the same hour of week on the other days of the history (a day without
    events counts 0) and at least 50 (HUNT-D9)."""
    counts = hour_counts(entry, weekday, hour)
    today = counts.get(day, 0)
    if today < BUSY_MIN_EVENTS:
        return False
    others = [v for d, v in counts.items() if d != day]
    # The other dates of the same weekday the history holds (one in 14 days); a missing one is 0.
    expected = max(1, int(history_days) // 7 - 1)
    others += [0] * max(0, expected - len(others))
    return today >= BUSY_FACTOR * statistics.median(others)


@dataclass
class Score:
    components: list[Component] = field(default_factory=list)

    def add(self, comp: Component | None) -> None:
        if comp is None or comp.points <= 0:
            return
        for i, held in enumerate(self.components):
            if held.name == comp.name:
                if comp.points > held.points:
                    self.components[i] = comp
                return
        self.components.append(comp)

    def has(self, name: str) -> bool:
        return any(c.name == name for c in self.components)

    @property
    def total(self) -> int:
        return min(200, sum(int(c.points) for c in self.components))

    def known(self) -> int:
        return sum(int(c.points) for c in self.components if c.name in PRE_RANK_COMPONENTS)

    def as_dict(self) -> dict[str, Any]:
        order = {n: i for i, n in enumerate(POINTS)}
        comps = sorted(self.components, key=lambda c: order.get(c.name, 99))
        return {"total": self.total, "components": [c.as_dict() for c in comps]}


# --------------------------------------------------------------------------- #
# Findings, merging and caps
# --------------------------------------------------------------------------- #
@dataclass
class Finding:
    """One method's finding about one entity (and pair), before merging (HUNT-D44)."""

    method: str
    family: str
    slot: int
    entity: dict[str, Any]
    pair: dict[str, Any] | None = None
    score: Score = field(default_factory=Score)
    refs: list[dict[str, Any]] = field(default_factory=list)
    event_total: int = 0
    basis: str = "exact"
    labels: list[str] = field(default_factory=list)
    stratum: str | None = None
    #: The slot's own order (a smaller tuple ranks first); the score breaks ties above it.
    rank: tuple[Any, ...] = ()

    @property
    def key(self) -> str:
        pair = self.pair or {}
        return lead_key(str(self.entity.get("kind")), str(self.entity.get("value")),
                        pair.get("kind"), pair.get("value"))

    @property
    def entity_key(self) -> tuple[str, str]:
        return (str(self.entity.get("kind")), str(self.entity.get("value")))


def family_of(method: str) -> str:
    return method if method in FIXED_FAMILIES else "library"


def order_findings(findings: Sequence[Finding], seed: str) -> list[Finding]:
    """A slot's findings best first: its own rank, then the score, then the hash tie-break."""
    return sorted(findings, key=lambda f: (f.rank, -f.score.total, tie_hash(seed, f.key)))


def interleave_findings(findings: Sequence[Finding], seed: str) -> list[Finding]:
    """A slot's findings in round robin over their kinds (HUNT2-R9, slot 2's pair kinds): the
    kind is the first element of ``rank`` (a pair kind's place in HUNT-D10's order), the kinds
    take turns in that order, and within a kind the findings keep :func:`order_findings`'s
    order (prevalence, then the hash). So no pair kind starves another under the slot's cap,
    as ``precedent.stratified_selection`` keeps one rule from starving the rest."""
    groups: dict[Any, list[Finding]] = {}
    for f in order_findings(findings, seed):
        groups.setdefault(f.rank[0] if f.rank else 0, []).append(f)
    queues = [groups[k] for k in sorted(groups)]
    out: list[Finding] = []
    turn = 0
    while any(queues):
        for queue in queues:
            if turn < len(queue):
                out.append(queue[turn])
        turn += 1
        queues = [q for q in queues if turn < len(q)]
    return out


def cap_slot(findings: Sequence[Finding], cap: int, seed: str, *, per_stratum: int | None = None,
             floor: int | None = None, interleave: bool = False) -> list[Finding]:
    """At most ``cap`` of one method's findings (and ``per_stratum`` of one stratum, and only
    those reaching ``floor`` points, for the random review). ``interleave`` takes the findings
    in round robin over their kinds (:func:`interleave_findings`, slot 2)."""
    out: list[Finding] = []
    strata: dict[str, int] = {}
    ordered = interleave_findings(findings, seed) if interleave else order_findings(findings, seed)
    for f in ordered:
        if len(out) >= max(0, cap):
            break
        if floor is not None and f.score.total < floor:
            continue
        if per_stratum is not None and f.stratum is not None:
            if strata.get(f.stratum, 0) >= per_stratum:
                continue
            strata[f.stratum] = strata.get(f.stratum, 0) + 1
        out.append(f)
    return out


@dataclass
class Lead:
    key: str
    entity: dict[str, Any]
    pair: dict[str, Any] | None
    methods: list[str] = field(default_factory=list)
    score: Score = field(default_factory=Score)
    refs: list[dict[str, Any]] = field(default_factory=list)
    event_total: int = 0
    basis: str = "exact"
    labels: list[str] = field(default_factory=list)
    slots: set[int] = field(default_factory=set)

    @property
    def entity_key(self) -> tuple[str, str]:
        return (str(self.entity.get("kind")), str(self.entity.get("value")))


def merge(findings: Iterable[Finding]) -> list[Lead]:
    """One lead per key, every method listed, components merged (the highest of each)."""
    leads: dict[str, Lead] = {}
    for f in findings:
        lead = leads.get(f.key)
        if lead is None:
            lead = Lead(f.key, dict(f.entity), dict(f.pair) if f.pair else None)
            leads[f.key] = lead
        if f.method not in lead.methods:
            lead.methods.append(f.method)
        for comp in f.score.components:
            lead.score.add(comp)
        seen = {(r.get("source_id"), r.get("index"), r.get("id")) for r in lead.refs}
        for ref in f.refs:
            k = (ref.get("source_id"), ref.get("index"), ref.get("id"))
            if k not in seen:
                lead.refs.append(dict(ref))
                seen.add(k)
        lead.event_total = max(lead.event_total, int(f.event_total or 0))
        if f.basis != "exact":
            lead.basis = "at_least"
        for label in f.labels:
            if label not in lead.labels:
                lead.labels.append(label)
        lead.slots.add(f.slot)
    return list(leads.values())


def cap_run(leads: Sequence[Lead], seed: str, *, per_entity: int = PER_ENTITY, total: int = MAX_LEADS) -> list[Lead]:
    """At most ``per_entity`` leads of one entity and ``total`` in all, best score first."""
    ordered = sorted(leads, key=lambda lead: (-lead.score.total, tie_hash(seed, lead.key)))
    out: list[Lead] = []
    per: dict[tuple[str, str], int] = {}
    for lead in ordered:
        if len(out) >= total:
            break
        if per.get(lead.entity_key, 0) >= per_entity:
            continue
        per[lead.entity_key] = per.get(lead.entity_key, 0) + 1
        out.append(lead)
    return out


def review_sample(keys: Iterable[str], run_seed: str, n: int = REVIEW_SAMPLE) -> list[str]:
    """The leads a person is asked to grade: the ``n`` smallest SHA-256 of ``seed|key``."""
    return sorted(keys, key=lambda k: hashlib.sha256(f"{run_seed}|{k}".encode()).hexdigest())[:max(0, n)]


def pre_rank(entities: Mapping[tuple[str, str], tuple[int, int]], seed: str, limit: int = 20) -> list[tuple[str, str]]:
    """The top entities for the hour-of-week read: by the points known before it, then the
    number of sampled events (a burst fills its stratum), then the hash tie-break."""
    ordered = sorted(entities.items(),
                     key=lambda kv: (-kv[1][0], -kv[1][1], tie_hash(seed, f"{kv[0][0]}|{kv[0][1]}")))
    return [k for k, _v in ordered[:max(0, limit)]]


__all__ = [
    "BUSY_FACTOR", "BUSY_MIN_EVENTS", "CANDIDATE_POINTS", "Component", "EntityRef", "FIXED_FAMILIES", "Finding",
    "HISTORY_COMPONENTS", "Lead", "MAX_LEADS", "PER_ENTITY", "PER_STRATUM", "POINTS", "PRE_RANK_COMPONENTS",
    "REVIEW_SAMPLE", "Score", "busy", "cap_run", "cap_slot", "categories", "dotted", "entity_of", "family_of",
    "first_value", "hour_counts", "interleave_findings", "is_internal", "kind_of_field", "lead_key", "merge",
    "network_of",
    "order_findings", "outside_hours", "pre_rank", "rarity_component", "rarity_points", "review_sample",
    "text_of", "tie_hash",
]
