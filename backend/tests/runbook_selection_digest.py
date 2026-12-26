"""The golden outputs of runbook selection (SIGNOFF I13, RBS D-20). A test helper, never shipped.

I13 lets the selection code get faster on one condition: no output changes. This helper runs
the selection code over a fixed set of inputs and turns every output into one canonical stream
of records, so that a SHA-256 over the stream, computed once from the code as it stood at the
round's sign-off (``08248fa4``) and pinned in ``tests/test_round21_selection_identity.py``, says
whether anything moved. The inputs:

* every scenario of the selection corpus: the tune split, the first holdout and the second, on
  the built-in catalogue, under several settings;
* the CI performance catalogue (the 12 built-ins and 200 synthetic runbooks) and its 120 inputs
  (``tests/test_round21_selection_perf.py``);
* catalogues and inputs drawn from a seeded random generator, which reach every Applies when
  criterion, rule name patterns, ties, duplicate ids, pending facts, the after-the-verdict basis
  and a recorded AI choice;
* Settings Compare (``api.routes_runbook_selection.compare_cases``) and the match preview's loop
  (``engine.runbook_catalog._match_preview_cases``) over stored cases.

A record holds the pick, its tier, posture and score, the explanation, the selection record,
the ranked candidates in order, the shortlist, the sentence a person reads, Rules' whole match
result, the AI paths (every answer and every failure), the fact sheet and the shortlist rows the
prompt would carry, Compare's rows and the match preview's counts and lists. The encoding keeps
types apart (a tuple from a list, an integer from a float) and keeps the order of every list and
mapping, so a value equal only after a conversion still counts as a change.

The engine is a parameter (:class:`Engine`) so a differential check can run two builds of the
selection code side by side and name the first record that differs.
"""

from __future__ import annotations

import hashlib
import json
import random
import sys
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import Any, Callable, Iterable, Iterator, Sequence

from pydantic import BaseModel

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

#: The commit whose selection code produced the pinned digest (SIGNOFF I13).
FROZEN_AT = "08248fa4"
DIGEST_SCHEMA = 1
RANDOM_SEED = 2113
RANDOM_CATALOGUES = 24
RANDOM_INPUTS_PER_CATALOGUE = 12
RANDOM_CASES = 80
PERF_CASES = 120
PREVIEW_PERF_CASES = 20
PREVIEW_RANDOM_CASES = 40


@dataclass(frozen=True)
class Engine:
    """One build of the selection code: the matcher and selector modules, Settings Compare's
    fold and the match preview's loop."""

    match: Any
    select: Any
    compare_cases: Callable[..., Any]
    match_preview_cases: Callable[..., Any]


def current_engine() -> Engine:
    from app.api import routes_runbook_selection as routes
    from app.engine import runbook_catalog, runbook_match, runbook_select

    return Engine(
        match=runbook_match,
        select=runbook_select,
        compare_cases=routes.compare_cases,
        match_preview_cases=runbook_catalog._match_preview_cases,
    )  # noqa: SLF001


# --------------------------------------------------------------------------- #
# Encoding
# --------------------------------------------------------------------------- #
def strict(value: Any) -> Any:
    """``value`` as JSON that keeps what plain JSON loses: a tuple apart from a list, a set,
    a mapping's order, an enum and a model's set fields."""
    if value is None or isinstance(value, (bool, str)):
        return value
    if isinstance(value, Enum):
        return {"enum": type(value).__name__, "value": strict(value.value)}
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, tuple):
        return {"tuple": [strict(v) for v in value]}
    if isinstance(value, list):
        return [strict(v) for v in value]
    if isinstance(value, (set, frozenset)):
        items = [strict(v) for v in value]
        return {"set": sorted(items, key=lambda v: json.dumps(v, sort_keys=True))}
    if isinstance(value, dict):
        return {"dict": [[strict(k), strict(v)] for k, v in value.items()]}
    if isinstance(value, BaseModel):
        return {
            "model": type(value).__name__,
            "set": sorted(value.model_fields_set),
            "fields": strict(value.model_dump()),
        }
    raise TypeError(f"cannot encode {type(value).__name__}")


def _runbook(item: Any) -> Any:
    if item is None:
        return None
    return [item.id, item.version, item.origin, item.published_at]


def _evaluation(ev: Any) -> Any:
    if ev is None:
        return None
    return {
        "matched": strict(ev.matched),
        "missed": strict(ev.missed),
        "pending": strict(ev.pending),
        "matches": ev.matches,
        "tier": ev.tier,
    }


def _match_result(result: Any) -> Any:
    if result is None:
        return None
    return {
        "winner": _runbook(result.winner),
        "explanation": strict(result.explanation),
        "candidates": [
            [_runbook(c.runbook), _evaluation(c.evaluation), strict(c.explanation), c.tier]
            for c in result.candidates
        ],
        "tied": strict(result.tied),
    }


def _selection(engine: Engine, sel: Any) -> Any:
    rs = engine.select
    return {
        "method": sel.method,
        "winner": _runbook(sel.winner),
        "explanation": strict(sel.explanation),
        "posture": sel.posture,
        "tier": sel.tier,
        "tied": sel.tied,
        "record": strict(sel.record),
        "ranked": [
            [_runbook(p.runbook), p.tier, p.score, strict(p.explanation)] for p in sel.ranked
        ],
        "shortlist": [_runbook(item) for item in sel.shortlist],
        "needs_model": sel.needs_model,
        "match_result": _match_result(sel.match_result),
        "sentence": rs.describe_selection(sel),
    }


def _planned(engine: Engine, selection: Any, planner: Any, inputs: Any) -> Any:
    """AI picks' close call answered by ``planner`` through the engine's own parse and fallback
    chain (as ``runbook_selection_eval.gate.planned`` does with the shipped engine)."""
    rs = engine.select
    ids = [item.id for item in selection.shortlist]
    text = planner.answer(ids, list(inputs.rule_names))
    try:
        choice, confidence, reason = rs.parse_ai_answer(text, ids)
    except rs.AiCallFailed as exc:
        return rs.ai_failure_selection(selection, exc.reason)
    return rs.apply_ai_answer(
        selection, choice=choice, confidence=confidence, reason=reason, model="planner"
    )


def _ai_paths(engine: Engine, sel: Any, inputs: Any) -> Any:
    """Every answer and failure of a close call, the prompt's inputs and the recorded choice."""
    from app.engine.runbook_selection_eval.planner import (
        AdversarialPlanner,
        NonePlanner,
        ScriptedPlanner,
    )

    rs = engine.select
    if not sel.needs_model:
        return None
    prep = rs.selection_prepared(sel)
    out: dict[str, Any] = {
        "fact_sheet": strict(
            rs.fact_sheet(inputs, config=prep.config if prep is not None else None)
        ),
        "rows": strict(rs.shortlist_rows(sel)),
        "planned": [
            _selection(engine, _planned(engine, sel, p, inputs))
            for p in (ScriptedPlanner(), NonePlanner(), AdversarialPlanner())
        ],
        "failures": [
            _selection(engine, rs.ai_failure_selection(sel, code, model="m", tokens_used=7))
            for code in rs.AI_FAILURE_CODES
        ],
        "answers": [],
    }
    ids = [item.id for item in sel.shortlist]
    for choice in [*ids, None]:
        for confidence in ("high", "low", "odd"):
            answered = rs.apply_ai_answer(sel, choice=choice, confidence=confidence, reason="r")
            out["answers"].append(
                [
                    choice,
                    confidence,
                    _selection(engine, answered),
                    strict(rs.recorded_ai_choice(answered, at="2026-12-24T00:00:00Z")),
                ]
            )
    try:
        rs.apply_ai_answer(sel, choice="not-on-the-shortlist", confidence="high", reason="r")
        out["invalid"] = "accepted"
    except ValueError as exc:
        out["invalid"] = str(exc)
    return out


def _own(engine: Engine, items: Iterable[Any]) -> tuple[Any, ...]:
    """``items`` as the engine's own ``MatchableRunbook`` (the shared catalogue builders make the
    shipped class; a differential check runs another build of it)."""
    cls = engine.match.MatchableRunbook
    return tuple(
        item
        if type(item) is cls
        else cls(
            id=item.id,
            version=item.version,
            definition=item.definition,
            origin=item.origin,
            published_at=item.published_at,
        )
        for item in items
    )


def _selection_records(
    engine: Engine,
    key: str,
    inputs: Any,
    catalogue: Sequence[Any],
    config: Any,
    *,
    fallback: bool = True,
    ai: bool = True,
) -> Iterator[tuple[str, Any]]:
    rs = engine.select
    for method in rs.SELECTION_METHODS:
        ctx = rs.SelectionContext(config=config, fallback=fallback, method=method)
        sel = rs.select(inputs, catalogue, ctx)
        yield f"{key}:{method}", _selection(engine, sel)
        if method == "ai_shortlist" and ai:
            yield f"{key}:{method}:ai", _ai_paths(engine, sel, inputs)
    ctx = rs.SelectionContext(config=config, fallback=fallback)
    yield (
        f"{key}:all",
        {m: _selection(engine, s) for m, s in rs.select_all(inputs, catalogue, ctx).items()},
    )
    yield f"{key}:suggest", [_runbook(item) for item in rs.suggestion_pool(inputs, catalogue, ctx)]


# --------------------------------------------------------------------------- #
# Inputs
# --------------------------------------------------------------------------- #
def _configs() -> list[tuple[str, Any]]:
    from app.config import RunbookSelectionConfig

    return [
        ("default", RunbookSelectionConfig()),
        (
            "low_bar",
            RunbookSelectionConfig(min_score=0.20, similar_min_score=1.0, similar_margin=0.05),
        ),
        (
            "high_bar",
            RunbookSelectionConfig(
                min_score=0.90, similar_min_score=10.0, similar_margin=0.70, ai_shortlist_size=2
            ),
        ),
        (
            "every_call",
            RunbookSelectionConfig(ai_close_calls_only=False, use_source_techniques=False),
        ),
    ]


def corpus_records(engine: Engine) -> Iterator[tuple[str, Any]]:
    from app.engine.runbook_selection_eval import corpus, gate

    rm = engine.match
    catalogue = _own(engine, gate.builtin_catalogue())
    configs = _configs()
    for split in ("tune", "holdout", "holdout2"):
        for scenario in corpus.scenarios_of(split):
            inputs = corpus.scenario_selection_input(scenario)
            key = f"corpus:{split}:{scenario.id}"
            for fallback in (True, False):
                yield (
                    f"{key}:match:{fallback}",
                    _match_result(rm.match(inputs.facts, catalogue, fallback=fallback)),
                )
            for name, config in configs:
                yield from _selection_records(
                    engine, f"{key}:{name}", inputs, catalogue, config, ai=name == "default"
                )
            yield from _selection_records(
                engine,
                f"{key}:nofallback",
                inputs,
                catalogue,
                configs[0][1],
                fallback=False,
                ai=False,
            )


def _perf_module() -> Any:
    from tests import test_round21_selection_perf as perf

    return perf


def perf_records(engine: Engine) -> Iterator[tuple[str, Any]]:
    from app.config import RunbookSelectionConfig

    perf = _perf_module()
    catalogue = _own(engine, perf._catalogue())  # noqa: SLF001
    config = RunbookSelectionConfig()
    for index, inputs in enumerate(perf._inputs(120)):  # noqa: SLF001
        yield from _selection_records(engine, f"perf:{index}", inputs, catalogue, config)


_RULES = (
    "sshd",
    "Mail-Auth",
    "mail_auth",
    "identity_signin",
    "impossible_travel",
    "suricata",
    "postfix",
    "web_auth",
    "acme.vpn.fail",
    "ACME VPN Fail",
    "acme_vpn_fail",
    "nginx",
    "edr",
    "dns_tunneling",
    "vendor_dns_9",
    "Vendor DNS 9",
    "winlogon",
    "  ",
    "cloud_iam_anomaly",
    "risky",
    "pattern-literal",
)
_PATTERNS = (
    "pattern:*vpn*",
    "pattern:acme?vpn*",
    "pattern:*",
    "pattern:vendor*dns*",
    "pattern:mail*",
    "pattern:  *tunnel*  ",
    "pattern:ab",
)
_TECHNIQUES = (
    "T1110",
    "T1110.003",
    "T1078",
    "T1078.004",
    "T1059.001",
    "T1071",
    "T1071.004",
    "T1048",
    "T1486",
    "T1566",
    "T1190",
    "T1046",
    "T1021.001",
    "T1552",
    "T1595",
    "t1110",
    "T9999",
    "x",
)
_KINDS = ("ip", "user", "host", "domain", "hash", "url")
_SEVERITIES = ("info", "low", "medium", "high", "critical")
_SOURCES = ("src-a", "src-b", "type:splunk", "type:wazuh", " src-c ", "type:elasticsearch")
_STATUSES = ("needs_human", "closed", " open ", "investigating")
_TAGS = ("VPN", "phish ", "noise", "Priority")
_WORDS = (
    "login",
    "password",
    "spray",
    "vpn",
    "token",
    "beacon",
    "dns",
    "tunnel",
    "privilege",
    "mailbox",
    "shell",
    "web",
    "scanner",
    "lateral",
    "kerberos",
    "ransom",
    "cloud",
    "secret",
    "phish",
    "link",
    "the",
    "accounts",
    "processes",
)
_PUBLISHED = (
    None,
    "2026-12-01T00:00:00Z",
    "2026-11-01T10:00:00+00:00",
    "2026-12-01T00:00:00",
    "bad",
)


def _sample(rnd: random.Random, pool: Sequence[Any], low: int, high: int) -> list[Any]:
    return rnd.sample(list(pool), rnd.randint(low, min(high, len(pool))))


def _random_definition(rnd: random.Random, index: int) -> Any:
    from app.models import AppliesWhen, RunbookDefinition, RunbookStep

    aw: dict[str, Any] = {}
    if rnd.random() < 0.8:
        aw["rule_ids"] = _sample(rnd, _RULES, 1, 4) + (
            _sample(rnd, _PATTERNS, 1, 2) if rnd.random() < 0.3 else []
        )
    if rnd.random() < 0.4:
        aw["mitre"] = _sample(rnd, _TECHNIQUES, 1, 3)
    if rnd.random() < 0.5:
        aw["entity_types"] = _sample(rnd, _KINDS, 1, 3)
    if rnd.random() < 0.25:
        aw["severity_at_least"] = rnd.choice(_SEVERITIES)
    if rnd.random() < 0.2:
        aw["sources"] = _sample(rnd, _SOURCES, 1, 2)
    if rnd.random() < 0.12:
        aw["verdicts"] = _sample(rnd, ("TRUE_POSITIVE", "FALSE_POSITIVE", "NEEDS_HUMAN"), 1, 2)
    if rnd.random() < 0.12:
        aw["statuses"] = _sample(rnd, _STATUSES, 1, 2)
    if rnd.random() < 0.15:
        aw["any_tags"] = _sample(rnd, _TAGS, 1, 2)
    if rnd.random() < 0.15:
        aw["min_event_count"] = rnd.choice((1, 3, 10))
    if rnd.random() < 0.04:
        aw = {"always": True}
    words = _sample(rnd, _WORDS, 3, 7)
    return RunbookDefinition(
        id=f"rnd-{index:03d}",
        title=" ".join(words[:3]).capitalize(),
        summary=" ".join(words),
        use_when=f"Use when {' and '.join(words[1:4])} are seen.",
        retrieval_queries=[" ".join(words[2:5])] if rnd.random() < 0.5 else [],
        mitre=_sample(rnd, _TECHNIQUES, 0, 2),
        applies_when=AppliesWhen(**aw),
        priority=rnd.choice((10, 50, 50, 80, 90, 0)),
        phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )


def _random_catalogue(engine: Engine, rnd: random.Random, index: int) -> tuple[Any, ...]:
    from app.engine.runbook_selection_eval import gate

    rm = engine.match
    builtins = [item for item in _own(engine, gate.builtin_catalogue()) if rnd.random() < 0.7]
    operators = []
    for i in range(rnd.randint(4, 45)):
        definition = _random_definition(rnd, index * 100 + i)
        operators.append(
            rm.MatchableRunbook(
                id=definition.id,
                version=rnd.randint(1, 3),
                definition=definition,
                origin=rnd.choice(("operator", "imported")),
                published_at=rnd.choice(_PUBLISHED),
            )
        )
    if rnd.random() < 0.5:
        return rm.matchable_catalog(builtins, operators)
    # A raw catalogue, as a test may hand the selector: duplicate ids and any order.
    raw = [*builtins, *operators]
    if operators and rnd.random() < 0.6:
        twin = rnd.choice(operators)
        raw.append(
            rm.MatchableRunbook(
                id=twin.id,
                version=twin.version + 1,
                definition=_random_definition(rnd, 999),
                origin="operator",
                published_at=rnd.choice(_PUBLISHED),
            )
        )
    rnd.shuffle(raw)
    return tuple(raw)


def _random_input(engine: Engine, rnd: random.Random, catalogue: Sequence[Any]) -> Any:
    from app.models import RecordedAiChoice

    rm, rs = engine.match, engine.select
    rule_values = tuple(dict.fromkeys(v.strip() for v in _sample(rnd, _RULES, 0, 3) if v.strip()))
    known = rnd.random() < 0.5
    sources = tuple(s.strip() for s in _sample(rnd, ("src-a", "src-b", "src-c", "src-z"), 0, 2))
    facts = rm.CaseFacts(
        rule_values=rule_values,
        entity_types=frozenset(_sample(rnd, _KINDS, 0, 2)),
        severity=rnd.choice((None, *_SEVERITIES)),
        source_ids=sources,
        source_types=None
        if rnd.random() < 0.3
        else tuple(_sample(rnd, ("splunk", "wazuh", "elasticsearch"), 0, 2)),
        verdict=rnd.choice(("TRUE_POSITIVE", "FALSE_POSITIVE", "NEEDS_HUMAN")) if known else None,
        status=rnd.choice(("needs_human", "closed", "open")) if known else None,
        tags=tuple(_sample(rnd, ("vpn", "PHISH", "other"), 0, 2))
        if known or rnd.random() < 0.3
        else None,
        event_count=rnd.choice((None, 1, 5, 20)),
        mitre=tuple(_sample(rnd, _TECHNIQUES, 0, 3)) if known or rnd.random() < 0.3 else None,
    )
    basis = rs.BASIS_AFTER if known and rnd.random() < 0.7 else rs.BASIS_BEFORE
    choice = None
    if basis == rs.BASIS_AFTER and catalogue and rnd.random() < 0.5:
        picked = rnd.choice([*catalogue, None])
        choice = RecordedAiChoice(
            runbook_id=picked.id if picked is not None else None,
            confidence=rnd.choice(("high", "medium", "low")),
        )
    names = [" ".join(_sample(rnd, _WORDS, 2, 5)) for _ in range(rnd.randint(0, 2))]
    return rs.SelectionInput(
        facts=facts,
        basis=basis,
        rule_names=tuple(names),
        source_techniques=tuple(
            t for t in (rm.technique_id(v) for v in _sample(rnd, _TECHNIQUES, 0, 3)) if t
        ),
        operator_techniques=tuple(
            t for t in (rm.technique_id(v) for v in _sample(rnd, _TECHNIQUES, 0, 2)) if t
        ),
        operator_descriptions=tuple(
            " ".join(_sample(rnd, _WORDS, 2, 4)) for _ in range(rnd.randint(0, 1))
        ),
        model_techniques=tuple(
            t for t in (rm.technique_id(v) for v in _sample(rnd, _TECHNIQUES, 0, 2)) if t
        ),
        ai_choice=choice,
        facts_recorded=rnd.random() < 0.85,
        primary_rule=rule_values[0] if rule_values else None,
    )


def random_records(engine: Engine) -> Iterator[tuple[str, Any]]:
    rm = engine.match
    rnd = random.Random(RANDOM_SEED)
    configs = _configs()
    for c in range(RANDOM_CATALOGUES):
        catalogue = _random_catalogue(engine, rnd, c)
        yield f"random:{c}:catalogue", [_runbook(item) for item in catalogue]
        for i in range(RANDOM_INPUTS_PER_CATALOGUE):
            inputs = _random_input(engine, rnd, catalogue)
            key = f"random:{c}:{i}"
            for fallback in (True, False):
                yield (
                    f"{key}:match:{fallback}",
                    _match_result(rm.match(inputs.facts, catalogue, fallback=fallback)),
                )
            yield (
                f"{key}:evaluate",
                [
                    [
                        _evaluation(ev := rm.evaluate(inputs.facts, item.definition)),
                        rm.is_near_miss(ev),
                        strict(rm.near_misses(inputs.facts, item)),
                        rm.describe_explanation(ev.explanation(), tied=2),
                    ]
                    for item in catalogue
                ],
            )
            name, config = configs[(c + i) % len(configs)]
            yield from _selection_records(
                engine, f"{key}:{name}", inputs, catalogue, config, fallback=bool((c + i) % 5)
            )


def _random_cases(rnd: random.Random, count: int) -> list[Any]:
    from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
    from app.models import Case, CaseSelectionFacts, Entity, RecordedAiChoice

    types = (
        EntityType.IP,
        EntityType.USER,
        EntityType.HOST,
        EntityType.DOMAIN,
        EntityType.FILE_HASH,
    )
    statuses = (CaseStatus.NEEDS_HUMAN, CaseStatus.CLOSED, CaseStatus.OPEN)
    out = []
    for i in range(count):
        facts = None
        if rnd.random() < 0.8:
            facts = CaseSelectionFacts(
                recorded_at="2026-12-20T00:00:00Z" if rnd.random() < 0.85 else "",
                rule_names=[" ".join(_sample(rnd, _WORDS, 2, 4))],
                source_techniques=[t for t in _sample(rnd, _TECHNIQUES, 0, 3) if t.startswith("T")],
                ai_choice=(
                    RecordedAiChoice(
                        runbook_id=rnd.choice(
                            (None, "brute-force-password-spray", "compromised-account")
                        ),
                        confidence="medium",
                    )
                    if rnd.random() < 0.3
                    else None
                ),
            )
        out.append(
            Case(
                case_id=f"rcase-{i:04d}",
                cluster_signature=f"sig-{i}",
                source_surface=SourceSurface.INVESTIGATE,
                rule_ids=[v.strip() for v in _sample(rnd, _RULES, 1, 2) if v.strip()],
                entity=Entity(type=rnd.choice(types), value=f"value-{i}"),
                status=rnd.choice(statuses),
                verdict=rnd.choice((None, *Verdict)),
                tags=_sample(rnd, ("vpn", "PHISH", "other"), 0, 2),
                mitre=[t for t in _sample(rnd, _TECHNIQUES, 0, 2) if t.startswith("T")],
                source_id=rnd.choice((None, "src-a", "src-b")),
                member_count=rnd.choice((0, 1, 4, 30)),
                severity_band=rnd.choice((None, *_SEVERITIES)),
                created_at="2026-12-22T00:00:00Z",
                title=f"Random case {i}",
                case_number=f"CASE-{i:04d}",
                selection_facts=facts,
            )
        )
    return out


def _prefs_variants() -> list[tuple[str, Any]]:
    from app.config import Preferences, RuleDefinition, RuleMatch, SourceInstance
    from app.constants import SourceType

    plain = Preferences()
    rich = Preferences(
        sources=[
            SourceInstance(id="src-a", source_type=SourceType("splunk")),
            SourceInstance(id="src-b", source_type=SourceType("wazuh")),
        ],
        rule_catalog=[
            RuleDefinition(
                name="acme.vpn.fail",
                match=RuleMatch(field="rule.id", op="equals", value="1"),
                mitre=["T1110.003", "bad"],
                description="Password spray against the VPN gateway",
            ),
            RuleDefinition(
                name="vendor_dns_9",
                match=RuleMatch(field="rule.id", op="equals", value="2"),
                mitre=["T1071.004"],
                description="DNS tunnel beacon",
            ),
            RuleDefinition(
                name="sshd",
                enabled=False,
                match=RuleMatch(field="rule.id", op="equals", value="3"),
                mitre=["T1021.004"],
                description="ignored",
            ),
        ],
    )
    return [("plain", plain), ("rich", rich)]


def compare_records(engine: Engine) -> Iterator[tuple[str, Any]]:
    perf = _perf_module()
    rnd = random.Random(RANDOM_SEED + 1)
    perf_catalogue = _own(engine, perf._catalogue())  # noqa: SLF001
    perf_cases = perf._cases(PERF_CASES)  # noqa: SLF001
    random_catalogue = _random_catalogue(engine, rnd, 77)
    random_cases = _random_cases(rnd, RANDOM_CASES)
    for prefs_name, prefs in _prefs_variants():
        for cases_name, cases, catalogue in (
            ("perf", perf_cases, perf_catalogue),
            ("random", random_cases, random_catalogue),
        ):
            out, close_rules = engine.compare_cases(cases, catalogue, prefs)
            yield f"compare:{prefs_name}:{cases_name}", [strict(out), strict(close_rules)]


def preview_records(engine: Engine) -> Iterator[tuple[str, Any]]:
    from app.config import RunbookSelectionConfig
    from app.models import AppliesWhen, RunbookDefinition, RunbookStep

    rm, rs = engine.match, engine.select
    perf = _perf_module()
    rnd = random.Random(RANDOM_SEED + 2)
    catalogue = _random_catalogue(engine, rnd, 55)
    stored = perf._cases(PREVIEW_PERF_CASES)  # noqa: SLF001
    cases = [*stored, *_random_cases(rnd, PREVIEW_RANDOM_CASES)]
    acme = RunbookDefinition(
        id="acme-preview",
        title="Acme preview",
        summary="Login password spray triage.",
        applies_when=AppliesWhen(mitre=["T1110"]),
        phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )
    strong = RunbookDefinition(
        id="acme-strong",
        title="Acme VPN spray",
        summary="VPN password spray, login failures.",
        applies_when=AppliesWhen(
            rule_ids=["acme_vpn_fail", "pattern:*vpn*", "sshd"], entity_types=["ip", "user"]
        ),
        priority=95,
        phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )
    near = RunbookDefinition(
        id="acme-near",
        title="Acme mail",
        summary="Mail authentication failures.",
        applies_when=AppliesWhen(
            rule_ids=["mail_auth", "postfix"], entity_types=["domain"], severity_at_least="high"
        ),
        priority=60,
        phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )
    for prefs_name, prefs in _prefs_variants():
        for definition in (acme, strong, near):
            overlay = rm.MatchableRunbook(
                id=definition.id,
                version=1,
                definition=definition,
                origin="operator",
                published_at="2026-12-24T00:00:00Z",
            )
            entries = (*[item for item in catalogue if item.id != definition.id], overlay)
            for fallback in (True, False):
                contexts: list[tuple[str, Any]] = [("rules", None)]
                contexts += [
                    (
                        m,
                        rs.SelectionContext(
                            config=RunbookSelectionConfig(), fallback=fallback, method=m
                        ),
                    )
                    for m in rs.SELECTION_METHODS
                ]
                for name, context in contexts:
                    out = engine.match_preview_cases(
                        cases, entries, definition, prefs=prefs, fallback=fallback, context=context
                    )
                    yield f"preview:{prefs_name}:{definition.id}:{fallback}:{name}", strict(out)


def records(engine: Engine | None = None) -> Iterator[tuple[str, Any]]:
    """Every record, in a fixed order."""
    engine = engine or current_engine()
    yield from corpus_records(engine)
    yield from perf_records(engine)
    yield from random_records(engine)
    yield from compare_records(engine)
    yield from preview_records(engine)


def line(key: str, value: Any) -> str:
    return json.dumps([key, value], ensure_ascii=False, separators=(",", ":"), allow_nan=True)


def digest(items: Iterable[tuple[str, Any]] | None = None) -> tuple[str, int]:
    """The SHA-256 over every record's line and the number of records."""
    sha = hashlib.sha256()
    count = 0
    for key, value in records() if items is None else items:
        sha.update(line(key, value).encode("utf-8"))
        sha.update(b"\n")
        count += 1
    return sha.hexdigest(), count


if __name__ == "__main__":  # pragma: no cover - a maintainer's check
    value, total = digest()
    print(f"{value} {total}")
