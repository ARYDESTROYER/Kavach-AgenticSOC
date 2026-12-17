"""The daily event review's read plan and source readiness (Round 20, HUNT SPEC 4.8.2).

One read is one primitive call against one source (HUNT-D7). The plan reserves, per
readable source, the fixed slots' reads and leaves the rest of ``max_reads_per_run`` to the
two library hunts:

| Slot | Method | Reads per source |
|---|---|---|
| 1 | Indicator sweep | one per kind group with something to sweep (0 to 3) |
| 2 | First-seen pairs | 2 |
| 3 | Rare values | 1 |
| 4 | Random review | 4 |
| 5, 6 | Library hunts | what remains, at most 10 each |
| 7 | Lead triage | 4 per triaged lead, only when on |

``needed = sources x (groups + 2 + 1 + 4) + (top_k x 4 when lead triage is on)``; a plan
whose ``needed`` passes the cap is refused (``422 hunt_plan_over_cap``) naming the first slot
that does not fit. Pure apart from :func:`readiness`, which reads the stored source test
reports (metadata, never a log read).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from ..models_hunts import HuntPlanReads, HuntSourceReadiness

#: Reads one source takes for each fixed slot (HUNT SPEC 4.8.2).
FIXED_READS: dict[str, int] = {"first_seen": 2, "rare": 1, "random": 4}
#: The kind groups slot 1 sweeps: addresses; users and hosts (watchlist only); domains,
#: hashes and URLs.
INDICATOR_GROUPS: dict[str, tuple[str, ...]] = {
    "addresses": ("ip",), "accounts": ("user", "host"), "artefacts": ("domain", "hash", "url"),
}
MAX_GROUPS = len(INDICATOR_GROUPS)
#: Reads a lead takes in lead triage (the member re-read and three investigator reads).
TRIAGE_READS_PER_LEAD = 4
#: The most reads one library hunt may take.
LIBRARY_MAX_READS = 10
#: Plain names of the slots for the over-cap sentence (HUNT SPEC 4.6).
SLOT_WORDS: dict[str, str] = {
    "indicators": "the indicator sweep", "first_seen": "first-seen pairs", "rare": "rare values",
    "random": "the random review", "lead_triage": "lead triage", "library_1": "the first library hunt",
    "library_2": "the second library hunt",
}
#: How recent a passing source test must be to turn the review on (HUNT SPEC 4.5).
TEST_MAX_AGE = timedelta(days=7)
TEST_PASSING = ("ready", "warnings")
OVER_CAP_SENTENCE = ("The plan needs {n} reads for {slot} and the methods before it, more than the {cap} "
                     "allowed per run. Turn a method off, choose fewer sources or raise the read limit.")
NOT_READY_SENTENCE = "{source} has no passing source test in the last 7 days. Test it first."
TIME_LIMIT_SENTENCE = "The run may stop at its {n} minute limit before every read is made."


def groups_of(kinds: Iterable[str]) -> int:
    """How many kind groups ``kinds`` (watchlist and case indicator kinds) touch."""
    wanted = {str(k) for k in kinds}
    return sum(1 for members in INDICATOR_GROUPS.values() if wanted & set(members))


def compute(plan: Any, sources: int, *, indicator_groups: int | None = None) -> HuntPlanReads:
    """The read plan of ``plan`` (a ``HuntingConfig``) over ``sources`` readable sources.

    ``indicator_groups`` is how many kind groups slot 1 has to sweep; ``None`` (a preview or
    the enable check, before the true-positive cases are read) assumes every group, so a
    plan that fits then fits at every run."""
    slots = plan.slots
    groups = MAX_GROUPS if indicator_groups is None else max(0, min(MAX_GROUPS, int(indicator_groups)))
    per_source: dict[str, int] = {}
    order: list[tuple[str, int]] = []
    if slots.indicators:
        order.append(("indicators", sources * groups))
    if slots.first_seen:
        order.append(("first_seen", sources * FIXED_READS["first_seen"]))
    if slots.rare:
        order.append(("rare", sources * FIXED_READS["rare"]))
    if slots.random_review:
        order.append(("random", sources * FIXED_READS["random"]))
    if slots.lead_triage:
        order.append(("lead_triage", plan.lead_triage_top_k * TRIAGE_READS_PER_LEAD))
    cap = int(plan.max_reads_per_run)
    reserved: dict[str, int] = {}
    running = 0
    over: str | None = None
    for name, reads in order:
        running += reads
        reserved[name] = reads
        if over is None and running > cap:
            over = name
    per = sum(r for n, r in order if n != "lead_triage") // sources if sources else 0
    per_source = {"each": per} if sources else {}
    worst = round(cap * int(plan.read_deadline_seconds) / 60.0, 1)
    return HuntPlanReads(
        fits=over is None, cap=cap, reserved=reserved, per_source=per_source,
        library_remaining=max(0, cap - running) if slots.library else 0, over_cap_slot=over, needed=running,
        worst_case_minutes=worst, may_hit_time_limit=worst > int(plan.max_minutes_per_run),
    )


def per_source(reads: HuntPlanReads, source_ids: Sequence[str]) -> dict[str, int]:
    """``reads.per_source`` keyed by each readable source id."""
    each = int(reads.per_source.get("each", 0))
    return {sid: each for sid in source_ids}


def over_cap_sentence(reads: HuntPlanReads) -> str:
    return OVER_CAP_SENTENCE.format(n=reads.needed, slot=SLOT_WORDS.get(reads.over_cap_slot or "", "a method"),
                                    cap=reads.cap)


def library_plan(remaining: int, hunts: Sequence[tuple[str, int]], *, sources: int, slots: int) -> list[
        tuple[str, int, bool]]:
    """Which of the rotation's top ``hunts`` (``(id, reads_per_source)``) fit what remains:
    ``[(hunt_id, reads, fits)]`` for at most ``slots`` hunts in rotation order. A hunt whose
    declared reads do not fit reads "Not run: read limit"."""
    out: list[tuple[str, int, bool]] = []
    left = max(0, int(remaining))
    for hunt_id, reads_per_source in list(hunts)[:max(0, slots)]:
        need = int(reads_per_source) * max(1, sources)
        fits = need <= min(LIBRARY_MAX_READS, left)
        out.append((hunt_id, need, fits))
        if fits:
            left -= need
    return out


# --------------------------------------------------------------------------- #
# Source readiness (the enable check, the schedule's readiness rows)
# --------------------------------------------------------------------------- #
@dataclass
class SourceReady:
    source_id: str
    name: str
    readable: bool
    tested: bool
    reasons: list[str]

    @property
    def ready(self) -> bool:
        return self.readable and self.tested

    def view(self, *, with_names: bool) -> HuntSourceReadiness:
        return HuntSourceReadiness(source_id=self.source_id, name=self.name if with_names else None,
                                   ready=self.ready, reasons=list(self.reasons) if with_names else [])


def static_readiness(prefs: Any, source_id: str) -> tuple[bool, list[str], str]:
    """``(readable, reasons, name)`` of a selected source from its configuration alone
    (HUNT-D3, HUNT-D37): an Elasticsearch source declaring an Events feed, or a push source
    declaring events, is readable; the reasons use ``hunt_targets``' readiness wording."""
    from ..constants import SourceType
    from .hunt_targets import NOT_ELASTICSEARCH_REVIEW, readiness_sentence
    from .record_kind import feed_record_kind, push_source_kind

    src = prefs.source_by_id(source_id) if hasattr(prefs, "source_by_id") else None
    if src is None:
        return False, ["Not reviewed: this source was deleted."], str(source_id)
    name = str(src.display_name or src.id)
    try:
        from ..connectors.registry import get_registry

        receiver = bool(get_registry().is_receiver(src.source_type))
    except Exception:  # noqa: BLE001 - an unknown type reads as not readable
        receiver = False
    if receiver:
        kind = push_source_kind(src)
        if kind != "event":
            return False, [readiness_sentence("no_event_feed", name) or ""], name
        return True, [readiness_sentence("push_ring", name) or ""], name
    if getattr(src.source_type, "value", str(src.source_type)) != SourceType.ELASTICSEARCH.value:
        return False, [NOT_ELASTICSEARCH_REVIEW], name
    kinds: set[str] = set()
    for feed in src.feeds():
        try:
            kinds.add(feed_record_kind(feed))
        except ValueError:
            continue
    if "event" not in kinds:
        return False, [readiness_sentence("no_event_feed", name) or ""], name
    return True, [], name


def test_passing(report: Any, now: datetime) -> bool:
    """A stored source test of Ready or Works with warnings within the last 7 days."""
    if report is None or str(getattr(report, "overall", "")) not in TEST_PASSING:
        return False
    try:
        finished = datetime.fromisoformat(str(report.finished_at).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return False
    if finished.tzinfo is None:
        finished = finished.replace(tzinfo=timezone.utc)
    return now - finished <= TEST_MAX_AGE


async def readiness(state: Any, prefs: Any, source_ids: Sequence[str], *, now: datetime) -> list[SourceReady]:
    """Each selected source's readiness: readable by its configuration, and a passing source
    test within 7 days. Reads the stored test reports only."""
    from ..stores.source_tests import source_test_store_for

    store = source_test_store_for(state.kv)
    out: list[SourceReady] = []
    for sid in source_ids:
        readable, reasons, name = static_readiness(prefs, sid)
        try:
            report = await store.report(sid)
        except Exception:  # noqa: BLE001 - an unreadable report is not a passing one
            report = None
        tested = test_passing(report, now)
        if not tested:
            reasons = [*reasons, NOT_READY_SENTENCE.format(source=name)]
        out.append(SourceReady(source_id=str(sid), name=name, readable=readable, tested=tested,
                               reasons=[r for r in reasons if r]))
    return out


def last_tests(reports: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    """``{source_id: {overall, finished_at}}`` of stored test reports (for a report's scope)."""
    return {sid: {"overall": str(getattr(r, "overall", "")), "finished_at": getattr(r, "finished_at", None)}
            for sid, r in reports.items() if r is not None}


__all__ = [
    "FIXED_READS", "INDICATOR_GROUPS", "LIBRARY_MAX_READS", "MAX_GROUPS", "NOT_READY_SENTENCE",
    "OVER_CAP_SENTENCE", "SLOT_WORDS", "SourceReady", "TIME_LIMIT_SENTENCE", "TRIAGE_READS_PER_LEAD", "compute",
    "groups_of", "last_tests", "library_plan", "over_cap_sentence", "per_source", "readiness", "static_readiness",
    "test_passing",
]
