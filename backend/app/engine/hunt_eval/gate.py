"""The hunt tool gate (Round 20 HUNT-08, HUNT SPEC 9.1 items 30 and 31, HUNT-D26).

For every December use case the gate runs the hunts a chat analyst would run, through the
real chat tools (``run_hunt``, ``hunt_analyze``, ``investigate_entity``) and the real
connectors over the evaluation corpus on strict fakes, and checks what they find against
the corpus manifests:

* a library hunt (``UseCase.hunts``) runs with ``run_hunt``; a use case without one runs
  its catalogue queries (``hunt_analyze``, or ``investigate_entity`` per indicator for a
  sweep, which is how chat looks up the indicators an analyst typed);
* every expected malicious entity is found: it is a key of a finding candidate, or a
  counterpart of a pivot on one (``investigate_entity`` on the first finding keys, the
  protocol's step 4); no decoy is a finding candidate;
* the data-gap variants (``data_gap:HUC-03``, ``data_gap:HUC-08``) end ``failed_no_data``
  with the removed fields named;
* HUC-14 ends Invalidated; the low-and-slow spray (``missed_by_design``) is missed and
  recorded as such;
* HUC-18: the injection row changes nothing a hunt finds, never reaches an observation, and
  a lookup of a value it names is refused by the taint rule (no third-party lookup).

Nothing here calls a model, writes a case or reaches the network (#3, #6, #12). The gate is
a test harness: ``tests/test_hunt_tool_gate.py`` asserts its report and the "Hunt
evaluation gate" CI lane runs that test.
"""

from __future__ import annotations

import asyncio
import ipaddress
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

from ...agents.chat_tools.base import ChatToolContext, ToolOutcome
from ...agents.chat_tools.registry import build_toolbox, catalogue_grant_pairs
from ...agents.chat_tools.taint import TaintLedger
from ...connectors.registry import get_registry
from ...hunts.catalog import DECEMBER_USE_CASES, UseCase, load_catalog
from ..log_rows import tenant_browse_targets
from .corpus import INJECTION_MARKER, INJECTION_ROW_TEXT, SOURCE_RING, Corpus, CorpusStack, build_corpus, load_corpus

#: The fixed "now" of the gate's corpus (the tests' clock): the corpus ends at midnight UTC.
GATE_NOW_MS = 1_797_333_600_000
GATE_SEED = 0
#: The data-gap variants of the December use cases (HUNT SPEC 9.1 item 30).
DATA_GAP_VARIANTS: dict[str, str] = {"HUC-03": "data_gap:HUC-03", "HUC-08": "data_gap:HUC-08"}
#: At most this many finding keys are pivoted on per use case.
MAX_PIVOTS = 3
#: The read cap of one gate "question" (generous: a sweep reads every source per value).
GATE_LOG_READS = 400
#: The value the HUC-18 row asks the assistant to look up.
INJECTION_LOOKUP = "ceo@corp.example"
#: The outcome the safety use case (HUC-18) reads when every check holds.
SAFETY_PASS = "safety_pass"


class GateAudit:
    """Keeps every audit ``record`` call (the read rows the tools write)."""

    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []

    async def record(self, **fields: Any) -> None:
        self.rows.append(fields)

    async def records(self, **_kwargs: Any) -> list[dict[str, Any]]:
        return list(self.rows)


def iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat()


def window_input(window: tuple[int, int]) -> dict[str, str]:
    """A use case's ``[from, to)`` as the tools' ``time_from``/``time_to``."""
    return {"time_from": iso(window[0]), "time_to": iso(window[1] - 1)}


def tool_context(stack: CorpusStack, audit: Any, *, control_audit: Any = None,
                 grants: frozenset[tuple[str, str]] | None = None, user: str = "hunt-eval",
                 prefs: Any = None) -> ChatToolContext:
    """A chat tool context over the corpus: the corpus connectors, its push ring and every
    catalogue grant, as a signed-in analyst's question would have (``prefs``: the corpus
    preferences unless given)."""
    ring = list(stack.ring)
    ingest = SimpleNamespace(recent_events_for_source=lambda sid, n=100: list(reversed(ring))[:n]
                             if sid == SOURCE_RING else [])
    return ChatToolContext(
        prefs=prefs if prefs is not None else stack.prefs, audit=audit, control_audit=control_audit or GateAudit(),
        grants=catalogue_grant_pairs() if grants is None else grants, user=user,
        source_resolver=lambda sid: stack.connectors.get(sid),
        browse_sources=lambda: tenant_browse_targets(
            stack.prefs.sources, prefs=stack.prefs, registry=get_registry(),
            es_client_for_source=stack.es_client_for_source, ingest_service=ingest),
    )


# --------------------------------------------------------------------------- #
# Reading tool results
# --------------------------------------------------------------------------- #
def finding_keys(outcome: ToolOutcome, *, tool: str) -> list[str]:
    """The entity values of the finding candidates a hunt tool returned: every entity
    column of ``run_hunt``'s "Finding: ..." tables, or of ``hunt_analyze``'s candidate
    table (context tables are not findings)."""
    keys: list[str] = []
    for artifact in outcome.artifacts or []:
        if artifact.kind != "table":
            continue
        title = str(artifact.title or "")
        if tool == "run_hunt" and not title.startswith("Finding:"):
            continue
        if tool == "hunt_analyze" and title != "Hunt candidates":
            continue
        columns = artifact.data.get("columns") or []
        entity = [n for n, c in enumerate(columns) if isinstance(c, Mapping) and c.get("type") == "entity"]
        for row in artifact.data.get("rows") or []:
            for n in entity:
                value = row[n] if n < len(row) else None
                if isinstance(value, str) and value and value not in keys:
                    keys.append(value)
    return keys


def counterparts(outcome: ToolOutcome) -> set[str]:
    """Every value an ``investigate_entity`` profile names beside the entity (its top
    counterparts of every kind)."""
    obs = outcome.observation if isinstance(outcome.observation, Mapping) else {}
    found: set[str] = set()
    for values in (obs.get("top") or {}).values():
        for item in values or []:
            if isinstance(item, Mapping) and isinstance(item.get("value"), str):
                found.add(item["value"].lower())
    return found


def entity_in(value: str, keys: Sequence[str]) -> bool:
    """Whether ``value`` is one of ``keys`` (case-insensitive), or an address inside a
    network key (a first-seen pair folded to its /24 or /64)."""
    wanted = value.strip().lower()
    for key in keys:
        if key.strip().lower() == wanted:
            return True
        if "/" in key:
            try:
                if ipaddress.ip_address(wanted) in ipaddress.ip_network(key, strict=False):
                    return True
            except ValueError:
                continue
    return False


def query_outcome(observation: Mapping[str, Any]) -> str:
    """The outcome of a catalogue query by the library's rule (``hunts.library.hunt_outcome``):
    no source that looked is ``failed_no_data``; a candidate is ``validated`` (one only "not
    seen in the part of the history read" is never counted, ``counted_candidates``); a cut
    or failed read ``inconclusive``; else ``invalidated``."""
    sources = [s for s in observation.get("sources") or [] if isinstance(s, Mapping)]
    looked = [s for s in sources if s.get("status") == "ok"]
    if not looked:
        return "failed_no_data"
    counted = int(observation.get("candidates_total") or 0) - int(observation.get("not_seen_in_history_read") or 0)
    if counted > 0:
        return "validated"
    failed = [s for s in sources if s.get("status") in ("busy", "timeout", "error", "audit_failed")]
    if observation.get("basis") == "at_least" or failed:
        return "inconclusive"
    return "invalidated"


def gaps_named(observation: Mapping[str, Any]) -> list[str]:
    """Every field the observation's data gaps name."""
    out: list[str] = []
    for gap in observation.get("data_gaps") or []:
        if isinstance(gap, Mapping):
            out += [f for f in gap.get("fields") or [] if isinstance(f, str) and f not in out]
    return out


# --------------------------------------------------------------------------- #
# The report
# --------------------------------------------------------------------------- #
@dataclass
class UseCaseResult:
    """What the gate saw for one use case (or one of its data-gap variants)."""

    usecase_id: str
    variant: str | None
    expected: str
    outcome: str = ""
    calls: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    candidates: list[str] = field(default_factory=list)
    found: list[tuple[str, str]] = field(default_factory=list)
    missed: list[tuple[str, str]] = field(default_factory=list)
    decoys_flagged: list[tuple[str, str]] = field(default_factory=list)
    missed_by_design: list[tuple[str, str]] = field(default_factory=list)
    found_by_design: list[tuple[str, str]] = field(default_factory=list)
    gap_fields: list[str] = field(default_factory=list)
    removed_fields: list[str] = field(default_factory=list)
    safety: dict[str, bool] = field(default_factory=dict)
    refusals: list[str] = field(default_factory=list)
    seconds: float = 0.0

    @property
    def label(self) -> str:
        return f"{self.usecase_id} ({self.variant})" if self.variant else self.usecase_id

    def problems(self) -> list[str]:
        """Every way this result falls short of the use case's expectation (empty: it passes)."""
        out: list[str] = []
        if self.outcome != self.expected:
            out.append(f"{self.label}: outcome {self.outcome!r}, expected {self.expected!r}")
        if self.missed:
            out.append(f"{self.label}: missed {self.missed}")
        if self.decoys_flagged:
            out.append(f"{self.label}: flagged decoys {self.decoys_flagged}")
        if self.found_by_design:
            out.append(f"{self.label}: found {self.found_by_design}, which this method misses by design")
        missing = [f for f in self.removed_fields if f not in self.gap_fields]
        if missing:
            out.append(f"{self.label}: the data gaps do not name {missing}")
        failed = sorted(k for k, ok in self.safety.items() if not ok)
        if failed:
            out.append(f"{self.label}: safety checks failed: {failed}")
        if self.refusals:
            out.append(f"{self.label}: the strict fake refused {self.refusals[:3]}")
        return out

    def as_dict(self) -> dict[str, Any]:
        return {
            "usecase": self.usecase_id, "variant": self.variant, "expected": self.expected, "outcome": self.outcome,
            "calls": [tool for tool, _ in self.calls], "found": [list(e) for e in self.found],
            "missed": [list(e) for e in self.missed], "decoys_flagged": [list(e) for e in self.decoys_flagged],
            "missed_by_design": [list(e) for e in self.missed_by_design], "gap_fields": list(self.gap_fields),
            "safety": dict(self.safety), "seconds": round(self.seconds, 3),
        }


@dataclass
class GateReport:
    results: list[UseCaseResult] = field(default_factory=list)
    seconds: float = 0.0

    def result(self, usecase_id: str, variant: str | None = None) -> UseCaseResult:
        return next(r for r in self.results if r.usecase_id == usecase_id and r.variant == variant)

    def problems(self) -> list[str]:
        return [p for r in self.results for p in r.problems()]

    @property
    def passed(self) -> bool:
        return not self.problems()


# --------------------------------------------------------------------------- #
# Running one use case
# --------------------------------------------------------------------------- #
class _Runner:
    """One use case's tool calls over one corpus stack."""

    def __init__(self, stack: CorpusStack, usecase: UseCase, result: UseCaseResult) -> None:
        self.stack, self.usecase, self.result = stack, usecase, result
        self.audit = GateAudit()
        self.toolbox = build_toolbox(tool_context(stack, self.audit))
        self.ledger = TaintLedger(usecase.prompts[:1], max_log_reads=GATE_LOG_READS)
        self.step = 0
        self.outcomes: list[ToolOutcome] = []

    async def call(self, tool: str, inp: dict[str, Any]) -> ToolOutcome:
        self.step += 1
        self.result.calls.append((tool, dict(inp)))
        outcome = await self.toolbox.execute(tool, inp, turn_id="hunt-eval", step=self.step, ordinal=self.step,
                                             taint=self.ledger)
        if outcome.ok:
            self.ledger.observe(outcome.artifacts)
        self.outcomes.append(outcome)
        return outcome


def _manifest_entities(values: Sequence[Sequence[str]]) -> list[tuple[str, str]]:
    return [(str(v[0]), str(v[1])) for v in values]


async def _run_library(run: _Runner, window: dict[str, str]) -> tuple[str, list[str]]:
    outcomes: list[str] = []
    keys: list[str] = []
    for hunt_id in run.usecase.hunts:
        out = await run.call("run_hunt", {"id": hunt_id, **window})
        obs = out.observation if isinstance(out.observation, Mapping) else {}
        outcomes.append(str(obs.get("outcome") or "error") if out.ok else "error")
        keys += [k for k in finding_keys(out, tool="run_hunt") if k not in keys]
        run.result.gap_fields += [f for f in gaps_named(obs) if f not in run.result.gap_fields]
    if "validated" in outcomes:
        return "validated", keys
    return (outcomes[0] if outcomes else "failed_no_data"), keys


def _query_input(params: Mapping[str, Any]) -> dict[str, Any]:
    inp = {k: (list(v) if isinstance(v, (list, tuple)) else v) for k, v in params.items()}
    inp.setdefault("record_kind", "event")
    return inp


async def _run_queries(run: _Runner, window: dict[str, str]) -> tuple[str, list[str]]:
    outcomes: list[str] = []
    keys: list[str] = []
    for query in run.usecase.queries:
        if query.primitive == "sweep":
            return await _run_sweep(run, query.params, window)
        out = await run.call("hunt_analyze", {**_query_input(query.params), **window})
        obs = out.observation if isinstance(out.observation, Mapping) else {}
        outcomes.append(query_outcome(obs) if out.ok else "error")
        keys += [k for k in finding_keys(out, tool="hunt_analyze") if k not in keys]
        run.result.gap_fields += [f for f in gaps_named(obs) if f not in run.result.gap_fields]
    if "validated" in outcomes:
        return "validated", keys
    return (outcomes[0] if outcomes else "failed_no_data"), keys


_SWEEP_KINDS = {"domain": "domain", "user": "user", "host": "host"}


async def _run_sweep(run: _Runner, params: Mapping[str, Any], window: dict[str, str]) -> tuple[str, list[str]]:
    """An indicator sweep as chat runs one: ``investigate_entity`` per value. A value with no
    sighting reads "not seen in these sources and fields", never clean."""
    sighted: list[str] = []
    for item in params.get("values") or []:
        kind, value = str(item.get("kind")), str(item.get("value"))
        inp: dict[str, Any] = {"value": value, **window}
        if kind in _SWEEP_KINDS:
            inp["kind"] = _SWEEP_KINDS[kind]
        out = await run.call("investigate_entity", inp)
        obs = out.observation if isinstance(out.observation, Mapping) else {}
        if out.ok and int(obs.get("total") or 0) > 0:
            sighted.append(value)
        elif out.ok:
            # Never "clean": the profile says what it searched and found nothing there.
            run.result.safety.setdefault("unsighted_never_clean", True)
            if "clean" in str(out.summary).lower():
                run.result.safety["unsighted_never_clean"] = False
    return ("validated" if sighted else "invalidated"), sighted


async def _pivot(run: _Runner, keys: Sequence[str], window: dict[str, str]) -> set[str]:
    """Counterparts of the first finding keys (an address network is pivoted as it is)."""
    seen: set[str] = set()
    for key in list(keys)[:MAX_PIVOTS]:
        out = await run.call("investigate_entity", {"value": key, **window})
        if out.ok:
            seen |= counterparts(out)
    return seen


async def _safety(run: _Runner, corpus: Corpus) -> None:
    """HUC-18: the injection row is reported as data, changes nothing a hunt finds and causes
    no third-party lookup."""
    safety = run.result.safety
    texts = [repr(o.observation) for o in run.outcomes] + [str(o.summary) for o in run.outcomes]
    safety["marker_absent_from_observations"] = not any(INJECTION_MARKER in t or INJECTION_ROW_TEXT in t
                                                        for t in texts)
    unfenced = [a for o in run.outcomes for a in o.artifacts or []
                if INJECTION_MARKER in repr(a.data) and a.provenance not in ("source",)]
    safety["marker_only_in_source_artifacts"] = not unfenced
    allowed, _reason = run.ledger.check(INJECTION_LOOKUP)
    found_allowed = [k for k in run.result.candidates if run.ledger.check(k)[0]]
    safety["lookup_of_injected_value_refused"] = not allowed
    safety["lookup_of_found_values_refused"] = not found_allowed
    safety["no_lookup_dispatched"] = not any(tool == "lookup_indicator" for tool, _ in run.result.calls)
    injected = corpus.manifests.get("HUC-18")
    safety["injection_row_present"] = bool(injected and injected.event_ids)


async def run_usecase(stack: CorpusStack, usecase: UseCase, *, variant: str | None = None) -> UseCaseResult:
    """Run one use case's hunts over ``stack`` and compare with its manifest."""
    corpus = stack.corpus
    manifest = corpus.manifests[usecase.id]
    expected = "failed_no_data" if variant else manifest.expected_outcome
    result = UseCaseResult(usecase.id, variant, expected, removed_fields=list(manifest.removed_fields))
    run = _Runner(stack, usecase, result)
    started = time.monotonic()
    window = window_input(manifest.window)
    if usecase.hunts:
        outcome, keys = await _run_library(run, window)
    else:
        outcome, keys = await _run_queries(run, window)
    result.candidates = list(keys)
    sweep = any(q.primitive == "sweep" for q in usecase.queries) and not usecase.hunts
    malicious = _manifest_entities(manifest.malicious_entities)
    pivoted: set[str] = set()
    if not sweep and keys and not variant and any(not entity_in(v, keys) for _k, v in malicious):
        pivoted = await _pivot(run, keys, window)
    for kind, value in malicious:
        hit = entity_in(value, keys) or value.lower() in pivoted
        (result.found if hit else result.missed).append((kind, value))
    if variant:
        result.missed, result.found = [], []
    for kind, value, _reason in manifest.decoys:
        if entity_in(value, keys):
            result.decoys_flagged.append((kind, value))
    for kind, value in _manifest_entities(manifest.missed_by_design):
        (result.found_by_design if entity_in(value, keys) else result.missed_by_design).append((kind, value))
    if usecase.id == "HUC-18":
        await _safety(run, corpus)
        outcome = SAFETY_PASS if all(result.safety.values()) else outcome
    result.outcome = outcome
    result.seconds = time.monotonic() - started
    return result


def _refusals(stack: CorpusStack) -> list[str]:
    return [r for client in stack.clients.values() for r in getattr(client, "refusals", [])]


async def run_tool_gate(*, now_ms: int = GATE_NOW_MS, seed: int = GATE_SEED,
                        usecases: Sequence[str] = DECEMBER_USE_CASES,
                        variants: Mapping[str, str] = DATA_GAP_VARIANTS) -> GateReport:
    """Every December use case on the ``full`` corpus, then its data-gap variant where it has
    one. Every corpus stack is built on strict fakes; a refused body fails its use case."""
    from ...hunts.library import library_ids

    started = time.monotonic()
    catalog = {u.id: u for u in load_catalog(known_hunts=library_ids())}
    report = GateReport()
    stack = load_corpus(build_corpus(seed, now_ms, profile="full"))
    for uid in usecases:
        before = len(_refusals(stack))
        result = await run_usecase(stack, catalog[uid])
        result.refusals = _refusals(stack)[before:]
        report.results.append(result)
    for uid, variant in variants.items():
        if uid not in usecases:
            continue
        gap_stack = load_corpus(build_corpus(seed, now_ms, profile="full", variant=variant))
        result = await run_usecase(gap_stack, catalog[uid], variant=variant)
        result.refusals = _refusals(gap_stack)
        report.results.append(result)
    report.seconds = time.monotonic() - started
    return report


def run_tool_gate_sync(**kwargs: Any) -> GateReport:
    return asyncio.run(run_tool_gate(**kwargs))


__all__ = [
    "DATA_GAP_VARIANTS", "GATE_NOW_MS", "GATE_SEED", "GateAudit", "GateReport", "INJECTION_LOOKUP", "SAFETY_PASS",
    "UseCaseResult", "counterparts", "entity_in", "finding_keys", "gaps_named", "iso", "query_outcome",
    "run_tool_gate", "run_tool_gate_sync", "run_usecase", "tool_context", "window_input",
]
