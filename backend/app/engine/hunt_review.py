"""The daily event review's random review and telemetry check (Round 20, HUNT SPEC 4.12.5,
REV-03, HUNT-D9, HUNT-D38, HUNT-D42).

Pure: the run (``engine/hunt_run.py``) makes the four reads of slot 4 per source (the seeded
``sample``, the ``rarity_history`` of the sampled values, the failure-then-success
``sequence`` and the ``hour_of_week`` read of the top 20 entities) and hands their results
here. This module derives the seed, picks the values and entities each later read needs,
scores every sampled event from the one table of ``engine/hunt_scoring.py``, and computes the
telemetry: the fill rate of each stratum, a fill drop against the previous scheduled run,
clock skew, late data and silent feeds.

Nothing here reads a log, calls a model or touches a case (#1, #3, #6); every value it
handles came from a read and stays data (#9): sentences are built in code and quote a value
only as data.
"""

from __future__ import annotations

import hashlib
import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import tzinfo
from typing import Any

from . import hunt_scoring as sc
from .hunt_primitives import RARITY_FIELDS, as_ms, event_ref, local_hour_of_week

#: The fields a stratum's category should carry (4.12.5 step 6); every event also carries
#: ``event.dataset`` or ``event.module``, counted as ``event.dataset``.
FILL_FIELDS: dict[str, tuple[str, ...]] = {
    "authentication": ("user.name", "source.ip", "event.outcome"),
    "network": ("source.ip", "destination.ip", "destination.port"),
    "process": ("host.name", "process.name"),
}
DATASET_FIELD = "event.dataset"
#: A stratum's fill rate needs this many sampled events (else ``None``).
FILL_MIN_SAMPLED = 10
#: A drop of this many points (as a share) against the previous run is a finding.
FILL_DROP = 0.20
#: An event stamped this far after the read is clock skew.
CLOCK_SKEW_MS = 5 * 60_000
#: ``event.ingested`` minus ``@timestamp`` above this at the 95th percentile is late data.
LATE_DATA_MS = 3_600_000
#: The failure-then-success window (4.12.5 step 5b).
FAIL_THEN_SUCCESS_MS = 30 * 60_000
#: The most account names the sequence read restricts to.
MAX_SEQUENCE_USERS = 100
#: The entities the hour-of-week read covers.
HOUR_ENTITIES = 20
#: The fields an event's value is compared with the indicators on (identity fields only).
INDICATOR_FIELDS: tuple[str, ...] = ("source.ip", "destination.ip", "user.name", "host.name",
                                     "dns.question.name", "url.domain")
#: The most telemetry findings a report keeps (the model bound).
MAX_FINDINGS = 50


# --------------------------------------------------------------------------- #
# The seed (HUNT-D42)
# --------------------------------------------------------------------------- #
def review_seed(salt: str, *, source_id: str, generation: int | None = None, reviewed_date: str | None = None,
                run_id: str | None = None) -> int:
    """The draw seed of one source: ``salt|generation|reviewed date|source`` for a scheduled
    run, ``salt|run id|source`` for a manual one, masked to 31 bits."""
    raw = f"{salt}|{run_id}|{source_id}" if run_id else f"{salt}|{generation}|{reviewed_date}|{source_id}"
    return int(hashlib.sha256(raw.encode("utf-8")).hexdigest()[:8], 16) & 0x7FFFFFFF


def run_seed(salt: str, *, generation: int | None = None, reviewed_date: str | None = None,
             run_id: str | None = None) -> str:
    """The run's seed for tie-breaks and the review sample (never served)."""
    raw = f"{salt}|{run_id}" if run_id else f"{salt}|{generation}|{reviewed_date}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------- #
# Sampled rows
# --------------------------------------------------------------------------- #
@dataclass
class SampledRow:
    """One sampled event: its source, reference, time, stratum and identity fields."""

    source_id: str
    index: str
    id: str
    at_ms: int | None
    stratum: tuple[str, str, str]
    doc: Mapping[str, Any]

    @property
    def stratum_key(self) -> str:
        return "|".join(self.stratum)

    @property
    def ref(self) -> dict[str, Any]:
        return event_ref(self.source_id, self.index, self.id, self.at_ms)

    @property
    def entity(self) -> sc.EntityRef | None:
        return sc.entity_of(self.doc)


def rows_of(source_id: str, rows: Iterable[Mapping[str, Any]]) -> list[SampledRow]:
    out: list[SampledRow] = []
    for r in rows:
        stratum = r.get("stratum") or ["other", "", ""]
        label = tuple(str(x or "") for x in list(stratum)[:3])
        while len(label) < 3:
            label = (*label, "")
        out.append(SampledRow(str(source_id), str(r.get("index") or ""), str(r.get("id") or ""),
                              r.get("at_ms"), (label[0], label[1], label[2]),
                              r.get("source") if isinstance(r.get("source"), Mapping) else {}))
    return out


def rarity_values(rows: Sequence[SampledRow]) -> dict[str, list[str]]:
    """The sampled values of each fixed rarity field (at most 100 each)."""
    out: dict[str, list[str]] = {}
    for f in RARITY_FIELDS:
        vals = [v for r in rows if (v := sc.text_of(sc.dotted(r.doc, f))) is not None]
        if vals:
            out[f] = list(dict.fromkeys(vals))[:100]
    return out


def auth_users(rows: Sequence[SampledRow]) -> list[str]:
    """The sampled authentication entities (account names) the sequence read restricts to."""
    names: list[str] = []
    for r in rows:
        ent = r.entity
        if ent is not None and ent.kind == "user" and sc.categories(r.doc) & sc.ACCOUNT_CATEGORIES:
            names.append(ent.value)
    return list(dict.fromkeys(names))[:MAX_SEQUENCE_USERS]


# --------------------------------------------------------------------------- #
# Scoring the sample (4.12.5 step 5)
# --------------------------------------------------------------------------- #
@dataclass
class ReviewInputs:
    """What scores a sampled event, from the reads of this run and its earlier slots."""

    #: ``{value (lower case): sentence}`` of the watchlist and external case indicators.
    indicators: Mapping[str, str] = field(default_factory=dict)
    #: ``{account: success pair?}`` of the uncut first-seen pairs of slot 2.
    first_seen_users: Mapping[str, bool] = field(default_factory=dict)
    #: ``{source_id: RarityHistory extra}`` (``fields`` and ``complete``).
    rarity: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)
    #: ``{source_id: set of accounts}`` with a failure then a success within 30 minutes.
    fail_then_success: Mapping[str, set[str]] = field(default_factory=dict)
    #: ``{source_id: HourOfWeek extra}`` (``entities``, ``complete``).
    hours: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)
    #: ``{(kind, value): label}``: "Entity has an open case" or "Entity had case {n}".
    case_labels: Mapping[tuple[str, str], str] = field(default_factory=dict)
    zone: tzinfo | None = None
    history_days: int = 14


def indicator_component(doc: Mapping[str, Any], indicators: Mapping[str, str]) -> sc.Component | None:
    for f in INDICATOR_FIELDS:
        value = sc.text_of(sc.dotted(doc, f))
        if value is None:
            continue
        sentence = indicators.get(value.lower())
        if sentence:
            return sc.Component("indicator", sc.POINTS["indicator"], sentence)
    return None


def _rarity(row: SampledRow, extra: Mapping[str, Any] | None, days: int) -> sc.Component | None:
    if not extra:
        return None
    complete = bool(extra.get("complete"))
    fields = extra.get("fields") if isinstance(extra.get("fields"), Mapping) else {}
    best: sc.Component | None = None
    for f in RARITY_FIELDS:
        value = sc.text_of(sc.dotted(row.doc, f))
        held = fields.get(f) if isinstance(fields, Mapping) else None
        if value is None or not isinstance(held, Mapping):
            continue
        counts = held.get("counts") if isinstance(held.get("counts"), Mapping) else {}
        comp = sc.rarity_component(f, int(counts.get(value, 0) or 0), int(held.get("total") or 0),
                                   complete=complete, days=days)
        if comp is not None and (best is None or comp.points > best.points):
            best = comp
    return best


def _hour_entry(extra: Mapping[str, Any] | None, ent: sc.EntityRef) -> Mapping[str, Any] | None:
    for entry in (extra or {}).get("entities") or []:
        if isinstance(entry, Mapping) and entry.get("field") == ent.field and str(entry.get("value")) == ent.value:
            return entry
    return None


def unseen_in_cut_history(row: SampledRow, inputs: ReviewInputs) -> bool:
    """An event with a rarity field value the cut history read did not hold: "not seen in
    the part of the history read", listed as a candidate and never a lead (HUNT-D8)."""
    extra = inputs.rarity.get(row.source_id)
    if not extra or extra.get("complete"):
        return False
    fields = extra.get("fields") if isinstance(extra.get("fields"), Mapping) else {}
    for f in RARITY_FIELDS:
        value = sc.text_of(sc.dotted(row.doc, f))
        held = fields.get(f) if isinstance(fields, Mapping) else None
        if value is not None and isinstance(held, Mapping):
            counts = held.get("counts") if isinstance(held.get("counts"), Mapping) else {}
            if int(counts.get(value, 0) or 0) == 0:
                return True
    return False


def history_cut(row: SampledRow, inputs: ReviewInputs) -> bool:
    """Whether a history read this event's scoring needs was cut (HUNT-D8)."""
    rare = inputs.rarity.get(row.source_id)
    hours = inputs.hours.get(row.source_id)
    return bool((rare and not rare.get("complete")) or (hours and not hours.get("complete")))


def score_row(row: SampledRow, inputs: ReviewInputs, *, with_hours: bool = True) -> sc.Score:
    """One sampled event's score from the table (4.8.4). ``with_hours`` False leaves out the
    hour-of-week components (the pre-rank)."""
    score = sc.Score()
    score.add(indicator_component(row.doc, inputs.indicators))
    score.add(_rarity(row, inputs.rarity.get(row.source_id), inputs.history_days))
    ent = row.entity
    if ent is None:
        return score
    if ent.kind == "user" and ent.value in inputs.first_seen_users:
        score.add(sc.Component("first_seen", sc.POINTS["first_seen"],
                               f"This account had a pair not seen in {inputs.history_days} days of history."))
        if inputs.first_seen_users[ent.value]:
            score.add(sc.Component("first_seen_success", sc.POINTS["first_seen_success"],
                                   "The new pair is a successful sign-in."))
    if ent.kind == "user" and ent.value in inputs.fail_then_success.get(row.source_id, set()):
        score.add(sc.Component("fail_then_success", sc.POINTS["fail_then_success"],
                               "A failed then a successful sign-in within 30 minutes."))
    if not with_hours or row.at_ms is None or inputs.zone is None:
        return score
    extra = inputs.hours.get(row.source_id)
    if not extra or not extra.get("complete"):
        return score
    entry = _hour_entry(extra, ent)
    if entry is None:
        return score
    weekday, hour, day = local_hour_of_week(int(row.at_ms), inputs.zone)
    if sc.outside_hours(entry, weekday, hour, day):
        score.add(sc.Component("outside_hours", sc.POINTS["outside_hours"],
                               "No events for this entity at this hour of the week in 14 days."))
    if sc.busy(entry, weekday, hour, day):
        score.add(sc.Component("busy", sc.POINTS["busy"],
                               "At least 10 times its usual events at this hour of the week, and at least 50."))
    return score


def top_entities(rows: Sequence[SampledRow], inputs: ReviewInputs, seed: str,
                 limit: int = HOUR_ENTITIES) -> list[sc.EntityRef]:
    """The entities the hour-of-week read covers (4.12.5 step 5c)."""
    stats: dict[tuple[str, str], tuple[int, int]] = {}
    refs: dict[tuple[str, str], sc.EntityRef] = {}
    for r in rows:
        ent = r.entity
        if ent is None:
            continue
        known = score_row(r, inputs, with_hours=False).known()
        best, count = stats.get(ent.key, (0, 0))
        stats[ent.key] = (max(best, known), count + 1)
        refs.setdefault(ent.key, ent)
    return [refs[k] for k in sc.pre_rank(stats, seed, limit)]


@dataclass
class ReviewOutcome:
    candidates: list[dict[str, Any]] = field(default_factory=list)
    findings: list[sc.Finding] = field(default_factory=list)


def score_sample(rows: Sequence[SampledRow], inputs: ReviewInputs, *, seed: str) -> ReviewOutcome:
    """Every sampled event scored: the candidates (total at least 10) and one random-review
    finding per entity (its best event; leads need the floor, applied by the caps)."""
    out = ReviewOutcome()
    best: dict[tuple[str, str], sc.Finding] = {}
    for r in rows:
        score = score_row(r, inputs)
        unseen = unseen_in_cut_history(r, inputs)
        if score.total >= sc.CANDIDATE_POINTS or unseen:
            out.candidates.append({
                "ref": r.ref, "total": score.total,
                "components": [{"name": c.name, "points": c.points} for c in score.components],
                "note": "not_seen_in_history_read" if unseen else None,
            })
        ent = r.entity
        if ent is None or score.total <= 0:
            continue
        label = inputs.case_labels.get(ent.key)
        held = best.get(ent.key)
        if held is None:
            held = sc.Finding("random", "random", 4, {"kind": ent.kind, "value": ent.value, "field": ent.field},
                              score=score, refs=[r.ref], event_total=1, stratum=r.stratum_key,
                              labels=[label] if label else [])
            best[ent.key] = held
            continue
        held.event_total += 1
        if len(held.refs) < 5:
            held.refs.append(r.ref)
        if score.total > held.score.total:
            held.score, held.stratum = score, r.stratum_key
    out.candidates.sort(key=lambda c: (-int(c["total"]), str(c["ref"].get("id"))))
    out.findings = list(best.values())
    return out


# --------------------------------------------------------------------------- #
# Telemetry (4.12.5 step 6)
# --------------------------------------------------------------------------- #
def _category(rows: Sequence[SampledRow]) -> str | None:
    counts: dict[str, int] = {}
    for r in rows:
        for c in sc.categories(r.doc):
            if c in FILL_FIELDS:
                counts[c] = counts.get(c, 0) + 1
    if not counts:
        return None
    return sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]


def _present(doc: Mapping[str, Any], f: str) -> bool:
    if f == DATASET_FIELD:
        return sc.text_of(sc.dotted(doc, "event.dataset")) is not None or \
            sc.text_of(sc.dotted(doc, "event.module")) is not None
    return sc.text_of(sc.dotted(doc, f)) is not None


def fill_rates(rows: Sequence[SampledRow]) -> dict[str, float] | None:
    """The fill rate (0 to 1) of the fields the stratum's category should carry, at most 4
    fields, ``None`` under 10 sampled events."""
    if len(rows) < FILL_MIN_SAMPLED:
        return None
    cat = _category(rows)
    wanted = [*(FILL_FIELDS.get(cat or "", ())), DATASET_FIELD][:4]
    return {f: round(sum(1 for r in rows if _present(r.doc, f)) / len(rows), 3) for f in wanted}


def strata_with_fill(strata: Sequence[Mapping[str, Any]], rows: Sequence[SampledRow]) -> list[dict[str, Any]]:
    """The sample's strata of one source (``Sample`` extra) with their fill rates."""
    by_key: dict[str, list[SampledRow]] = {}
    for r in rows:
        by_key.setdefault(r.stratum_key, []).append(r)
    out: list[dict[str, Any]] = []
    for s in strata:
        key = "|".join(str(s.get(k) or "") for k in ("feed", "dataset", "outcome"))
        out.append({"feed": str(s.get("feed") or "other")[:128], "dataset": str(s.get("dataset") or "")[:64],
                    "outcome": str(s.get("outcome") or "")[:32], "count": int(s.get("count") or 0),
                    "count_basis": str(s.get("count_basis") or "exact"), "sampled": len(by_key.get(key, [])),
                    "fill": fill_rates(by_key.get(key, []))})
    return out


def fill_drops(source_id: str, source_name: str, now: Sequence[Mapping[str, Any]],
               before: Sequence[Mapping[str, Any]] | None) -> list[dict[str, Any]]:
    """A drop of 20 points or more against the same stratum of the previous scheduled run,
    both with at least 10 sampled events."""
    if not before:
        return []
    held = {(s.get("feed"), s.get("dataset"), s.get("outcome")): s for s in before if isinstance(s, Mapping)}
    out: list[dict[str, Any]] = []
    for s in now:
        prev = held.get((s.get("feed"), s.get("dataset"), s.get("outcome")))
        if not prev or not s.get("fill") or not prev.get("fill"):
            continue
        if int(s.get("sampled") or 0) < FILL_MIN_SAMPLED or int(prev.get("sampled") or 0) < FILL_MIN_SAMPLED:
            continue
        for f, rate in (s.get("fill") or {}).items():
            old = (prev.get("fill") or {}).get(f)
            if old is None or rate is None or float(old) - float(rate) < FILL_DROP:
                continue
            out.append({
                "kind": "fill_drop", "source_id": source_id, "feed": str(s.get("feed") or "")[:128], "field": f,
                "before": round(float(old), 3), "now": round(float(rate), 3), "sampled": int(s.get("sampled") or 0),
                "sentence": (f"{f} is filled in {round(float(rate) * 100)}% of the sampled events of "
                             f"{source_name}, down from {round(float(old) * 100)}% in the previous review.")[:300],
            })
    return out


def clock_and_lateness(source_id: str, source_name: str, rows: Sequence[SampledRow], *,
                       read_ms: int) -> list[dict[str, Any]]:
    """``clock_skew``: sampled events stamped more than 5 minutes after the read;
    ``late_data``: ``event.ingested`` minus ``@timestamp`` above 1 hour at the 95th percentile."""
    out: list[dict[str, Any]] = []
    ahead = [r for r in rows if r.at_ms is not None and int(r.at_ms) > read_ms + CLOCK_SKEW_MS]
    if ahead:
        out.append({"kind": "clock_skew", "source_id": source_id, "sampled": len(rows),
                    "now": float(len(ahead)),
                    "sentence": (f"{len(ahead)} sampled events of {source_name} are stamped more than 5 minutes "
                                 "after they were read: the source's clock may be ahead.")[:300]})
    lags: list[int] = []
    for r in rows:
        got = as_ms(sc.first_value(sc.dotted(r.doc, "event.ingested")))
        if got is not None and r.at_ms is not None:
            lags.append(int(got) - int(r.at_ms))
    if len(lags) >= FILL_MIN_SAMPLED:
        lags.sort()
        p95 = lags[min(len(lags) - 1, int(math.ceil(0.95 * len(lags))) - 1)]
        if p95 > LATE_DATA_MS:
            out.append({"kind": "late_data", "source_id": source_id, "sampled": len(lags),
                        "now": round(p95 / 60_000, 1),
                        "sentence": (f"Events of {source_name} arrive late: at the 95th percentile "
                                     f"{round(p95 / 60_000)} minutes after they happened.")[:300]})
    return out


def silent_feed(source_id: str, source_name: str) -> dict[str, Any]:
    return {"kind": "silent_feed", "source_id": source_id, "sampled": 0,
            "sentence": f"{source_name} has sent no events for longer than usual."[:300]}


__all__ = [
    "CLOCK_SKEW_MS", "DATASET_FIELD", "FAIL_THEN_SUCCESS_MS", "FILL_DROP", "FILL_FIELDS", "FILL_MIN_SAMPLED",
    "HOUR_ENTITIES", "INDICATOR_FIELDS", "LATE_DATA_MS", "MAX_FINDINGS", "MAX_SEQUENCE_USERS", "ReviewInputs",
    "ReviewOutcome", "SampledRow", "auth_users", "clock_and_lateness", "fill_drops", "fill_rates",
    "history_cut", "indicator_component", "rarity_values", "review_seed", "rows_of", "run_seed", "score_row",
    "score_sample", "silent_feed", "strata_with_fill", "top_entities", "unseen_in_cut_history",
]
