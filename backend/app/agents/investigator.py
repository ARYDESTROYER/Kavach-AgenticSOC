"""Investigator role — the ReAct loop (Section 6.4).

One strong generalist gathers evidence via read-only tools, reasons, and produces
a draft verdict, which the formatter then shapes. Per-case caps (tool calls,
tokens, kill switch) bound the loop so a malformed alert cannot cause runaway
spend (Section 6.3 #4). ANY failure returns NEEDS_HUMAN — never a dropped alert
(Section 6.7).
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, replace
from typing import Any, Iterable, Mapping

from ..audit.audit_log import AuditLogger
from ..audit.changes import redact_text
from ..config import Preferences, runbook_guidance_budget
from ..constants import (
    INVESTIGATOR_OPENING_TOOL,
    READ_CLASS_INVESTIGATION,
    ActionType,
    Role,
    ToolTier,
    Verdict,
)
from ..engine.cost_gate import CaseBudget
from ..engine.precedent import PrecedentSignal
from ..engine.runbook_match import MatchableRunbook, describe_explanation
from ..engine.runbook_model import MAX_RUNBOOK_PROMPT_CHARS, render_runbook_prompt
from ..engine.runbook_select import (
    Selection,
    SelectionInput,
    context_from_prefs,
    describe_selection,
    known_tags,
    select,
    selection_input_from_cluster,
)
from ..llm.gateway import BudgetBlocked, GatewayError, LLMGateway, UsageReceipt
from ..models import (
    CaseSelectionFacts,
    Cluster,
    EnrichmentResult,
    MatchExplanation,
    MemoryEntry,
    RagChunk,
    SelectionRecord,
    VerdictResult,
)
from ..tools.base import ToolRegistry
from ..utils import extract_json, truncate
from .common import coerce_verdict, entity_kql
from .formatter import Formatter
from .personas import AgentPersona
from .investigator_logs import OPENING_HEADING, digest_needed, run_v1_es_query
from .prompts import (
    build_investigator_system,
    fence_block,
    render_cluster,
    tool_defs_text,
)

logger = logging.getLogger("tlsoc.agents.investigator")


# --------------------------------------------------------------------------- #
# Runbook guidance (Round 14 SPEC §4.10.4, §4.10.9)
#
# Before each investigation the deterministic matcher (``engine.runbook_match``,
# $0, no model call, #6) chooses the runbook whose investigator rendering enters the
# TRUSTED ``<<<RUNBOOK>>>`` block. Only matchable versions are ever offered: the
# built-ins, and the live (Published) version of each operator runbook; never a
# draft, a version in review, a retired runbook or AI text (D39, #9). The guidance
# can only inform the investigator: the close or escalate decision stays with
# ``case_manager.decide()`` (#3), which never reads it.
#
# Only a specific match (tier 1 or higher) guides the investigator. The fallback (an
# ``always`` runbook, tier 0, Generic incident by default) matches every case, so as
# trusted guidance it shifted the verdict mix of every investigation away from
# FALSE_POSITIVE. It is still chosen and recorded, and it still attaches to a case
# that needs a person, but it gives the investigator no block and no retrieval
# queries (``RunbookGuidance.selected`` is False).
# --------------------------------------------------------------------------- #
#: A runbook matched on its criteria (tier 1 to 3).
GUIDANCE_MATCHED = "matched"
#: Nothing else matched, so the Generic incident fallback was chosen (tier 0, D33). It
#: is a checklist for people: the investigator is not given it.
GUIDANCE_FALLBACK = "fallback"
#: No runbook matched (and the fallback is off or absent).
GUIDANCE_NO_MATCH = "no_match"
#: Round 21 (R21-RBS): the selection method chose a runbook without the confidence to guide
#: the agent (a ``people_only`` pick, RBS-D3). It is named and attached for people only; the
#: investigator is not given it. Rules never makes such a pick.
GUIDANCE_PEOPLE_ONLY = "people_only"
#: ``runbooks.investigator_guidance`` is off.
GUIDANCE_OFF = "guidance_off"
#: ``runbooks.enabled`` is off.
GUIDANCE_RUNBOOKS_OFF = "runbooks_off"
#: The operator library could not be read, so no runbook was offered (fail closed: a
#: built-in an operator copy replaces must never stand in for that copy).
GUIDANCE_LIBRARY_UNAVAILABLE = "library_unavailable"
#: The library was read, but choosing among its runbooks failed (a matcher or
#: rendering error), so no runbook was offered. Kept apart from
#: :data:`GUIDANCE_LIBRARY_UNAVAILABLE` so the audit trail says what happened (#2).
GUIDANCE_SELECTION_FAILED = "selection_failed"
#: The winner's rendering is over the investigator guidance limit in force
#: (``runbooks.investigator_guidance_max_chars``, Round 17; 6,000 by default, at least
#: the 3,000 of :data:`MAX_RUNBOOK_PROMPT_CHARS`). Such a version can be published, and
#: people run it; the investigator is never given it, neither whole nor cut, so the
#: prompt never truncates (§4.10.9) and partial guidance can never stand in for the
#: whole (a later step's escalate line overriding an earlier benign one). The editor's
#: meter and the library say so.
GUIDANCE_OVER_BUDGET = "over_budget"

_GUIDANCE_SENTENCES: dict[str, str] = {
    GUIDANCE_NO_MATCH: "No runbook matched this case.",
    GUIDANCE_OFF: "Investigator guidance from runbooks is turned off in Settings.",
    GUIDANCE_RUNBOOKS_OFF: "Runbooks are turned off in Settings.",
    GUIDANCE_LIBRARY_UNAVAILABLE: (
        "The runbook library could not be read, so no runbook guided this investigation."
    ),
    GUIDANCE_SELECTION_FAILED: (
        "Runbook matching failed, so no runbook guided this investigation."
    ),
}


def over_budget_sentence(budget: int) -> str:
    """Why an over-budget runbook was not used, naming the limit in force (built at run
    time from the setting, never at import)."""
    return (
        f"The matching runbook's investigator guidance is over the {int(budget):,} "
        f"character limit set in Settings, so it was not used."
    )


#: Appended to the fallback's match sentence: why the investigator did not receive it.
FALLBACK_NOT_GIVEN_SENTENCE = "It is a checklist for people and is not given to the investigator."


@dataclass(frozen=True)
class RunbookGuidance:
    """The runbook the investigator is given for one cluster, and why.

    ``text`` is the investigator rendering (``runbook_model.render_runbook_prompt``)
    of the chosen version, within the budget, or ``None`` when no runbook guides this
    investigation (``status`` says why). ``runbook_id`` and ``version`` are set
    whenever a runbook was matched, also when it was not used (``over_budget``, or the
    ``fallback``, which is never given to the investigator), so the audit trail names
    it."""

    status: str
    runbook_id: str | None = None
    version: int | None = None
    title: str = ""
    origin: str = ""
    text: str | None = None
    explanation: MatchExplanation | None = None
    tied: int = 0
    retrieval_queries: tuple[str, ...] = ()
    prompt_chars: int = 0
    #: The investigator guidance limit the selection used (the setting in force).
    prompt_budget: int = MAX_RUNBOOK_PROMPT_CHARS
    #: Round 21 (R21-RBS): the selection method that ran and the posture of its pick
    #: (``guides_agent``, ``people_only``, ``fallback`` or ``none``), and its bounded record
    #: (``None`` when no selection ran: runbooks or guidance off, the library unreadable).
    method: str = "rules"
    posture: str = "none"
    selection: SelectionRecord | None = None
    #: The selection's own sentence (``describe_selection``), for a ``people_only`` pick.
    selection_reason: str = ""

    @classmethod
    def none(cls, status: str) -> "RunbookGuidance":
        return cls(status=status)

    @property
    def selected(self) -> bool:
        """True when a runbook's guidance goes into the investigator prompt."""
        return bool(self.runbook_id) and self.text is not None

    @property
    def audit_outcome(self) -> str:
        """The ``outcome`` of the ``runbook.selected`` audit row: ``failure`` when the
        library could not be read or matching failed, ``partial`` when a runbook
        matched but its guidance was not used, otherwise ``success`` (a match, the
        fallback, no match, or guidance turned off are all a selection that ran)."""
        if self.status in (GUIDANCE_LIBRARY_UNAVAILABLE, GUIDANCE_SELECTION_FAILED):
            return "failure"
        if self.status == GUIDANCE_OVER_BUDGET:
            return "partial"
        return "success"

    @property
    def label(self) -> str:
        """``<id> v<n>``, or ``none``."""
        if not self.runbook_id:
            return "none"
        return f"{self.runbook_id} v{self.version}" if self.version else self.runbook_id

    @property
    def reason(self) -> str:
        """One plain sentence: why this runbook (or none) guides the investigation."""
        if self.status == GUIDANCE_MATCHED:
            return describe_explanation(self.explanation, tied=self.tied)
        if self.status == GUIDANCE_FALLBACK:
            return (
                f"{describe_explanation(self.explanation, tied=self.tied)} "
                f"{FALLBACK_NOT_GIVEN_SENTENCE}"
            )
        if self.status == GUIDANCE_OVER_BUDGET:
            return over_budget_sentence(self.prompt_budget)
        if self.status == GUIDANCE_PEOPLE_ONLY:
            return self.selection_reason or describe_explanation(self.explanation, tied=self.tied)
        return _GUIDANCE_SENTENCES.get(self.status, _GUIDANCE_SENTENCES[GUIDANCE_NO_MATCH])

    def selection_payload(self) -> dict[str, Any] | None:
        """The ``runbook_selection`` object of the ``runbook.selected`` audit row (the
        case rationale and the timeline read it), or ``None`` when nothing matched."""
        if not self.runbook_id:
            return None
        return {
            "id": self.runbook_id,
            "version": self.version,
            "title": self.title,
            "origin": self.origin,
            "status": self.status,
            "used": self.selected,
            "reason": self.reason,
            "tier": self.explanation.tier if self.explanation is not None else None,
            "explanation": (
                self.explanation.model_dump(mode="json") if self.explanation is not None else None
            ),
            "tied": self.tied,
            "prompt_chars": self.prompt_chars,
            "prompt_budget": self.prompt_budget,
            # Round 21 (R21-RBS SPEC 5.4): what the selection did and why.
            **({"selection": self.selection.model_dump(mode="json")} if self.selection is not None else {}),
        }


def guidance_from_selection(selection: Selection, prefs: Preferences) -> RunbookGuidance:
    """The investigator guidance of a selection (Round 21, R21-RBS). Only a ``guides_agent``
    pick is given to the investigator, and only when its rendering fits the guidance limit in
    force (``over_budget`` otherwise). The fallback and a ``people_only`` pick are named and
    explained but never given (no text, no retrieval queries). Under Rules this is exactly the
    guidance ``select_investigator_runbook`` gave before Round 21."""
    winner, explanation, record = selection.winner, selection.explanation, selection.record
    common = {"method": selection.method, "posture": selection.posture, "selection": record}
    if winner is None or explanation is None or selection.posture == "none":
        return RunbookGuidance(status=GUIDANCE_NO_MATCH, **common)
    named = {
        "runbook_id": winner.id,
        "version": winner.version,
        "title": winner.title,
        "origin": winner.origin,
        "explanation": explanation,
        "tied": selection.tied,
    }
    if selection.posture == "fallback":
        # The fallback: recorded on the ``runbook.selected`` row (``used`` false) so the case
        # says which runbook people get, but no prompt text and no ``runbook:1..n`` retrieval
        # groups reach the investigator.
        return RunbookGuidance(status=GUIDANCE_FALLBACK, **named, **common)
    if selection.posture == "people_only":
        return RunbookGuidance(status=GUIDANCE_PEOPLE_ONLY, **named, **common,
                               selection_reason=describe_selection(selection))
    text = render_runbook_prompt(winner.definition, winner.version)
    budget = runbook_guidance_budget(prefs)
    base = RunbookGuidance(
        status=GUIDANCE_MATCHED,
        **named,
        **common,
        retrieval_queries=tuple(
            q.strip() for q in (winner.definition.retrieval_queries or []) if str(q).strip()
        ),
        prompt_chars=len(text),
        prompt_budget=budget,
    )
    if len(text) > budget:
        logger.warning(
            "Runbook %s v%s renders %d characters for the investigator (limit %d); "
            "it is not used", winner.id, winner.version, len(text), budget,
        )
        return replace(base, status=GUIDANCE_OVER_BUDGET)
    return replace(base, text=text)


def select_investigator_runbook(
    cluster: Cluster,
    prefs: Preferences,
    catalog: Iterable[MatchableRunbook] | None,
    *,
    severity: str | None = None,
    source_types: Mapping[str, str] | None = None,
    tags: Iterable[Any] | None = None,
    selection_facts: CaseSelectionFacts | None = None,
    method: str | None = "rules",
) -> RunbookGuidance:
    """Choose the runbook that guides the investigation of ``cluster`` (pure, $0).

    ``catalog`` is the matchable catalog (``RunbookCatalog.matchable``: the built-ins
    no Published operator copy replaces, plus every live operator version), or
    ``None`` when the library could not be read. ``severity`` is the cluster's
    severity band and ``source_types`` maps source ids to their types, both from the
    caller's live settings. ``tags`` are the tags of the case being investigated
    again (an empty list means it has none); ``None``, for a cluster that has no case
    yet, leaves them pending. Before an investigation the verdict and status are not
    known yet, and a cluster carries no technique, so those criteria are pending
    (``runbook_match``): a runbook that names rules is chosen on its rules, and the
    rest is checked again when the case is evaluated after the verdict (D43).

    When the winner is the fallback (tier 0), it is named and explained but not given
    to the investigator (``status`` ``fallback``, ``text`` ``None``, no retrieval
    queries): a checklist that matches every case is not evidence about this one. It
    still attaches to the case after the verdict, for people (``auto_attach``).

    Round 21 (R21-RBS): the choice goes through ``engine.runbook_select.select``
    (``selection_facts`` are the cluster's, extracted from its member events when not given)
    and :func:`guidance_from_selection`. ``method`` is the selection method to run (Rules by
    default); ``None`` reads the stored ``runbooks.selection.mode``. Only a ``guides_agent``
    pick reaches the prompt; this path never calls a model (AI picks' close call is the
    pipeline's: :func:`investigator_selection`, then ``engine.runbook_select.ask_model``)."""
    stop, selection, _inputs = investigator_selection(
        cluster, prefs, catalog, severity=severity, source_types=source_types, tags=tags,
        selection_facts=selection_facts, method=method,
    )
    if stop is not None:
        return stop
    assert selection is not None
    return guidance_from_selection(selection, prefs)


def investigator_selection(
    cluster: Cluster,
    prefs: Preferences,
    catalog: Iterable[MatchableRunbook] | None,
    *,
    severity: str | None = None,
    source_types: Mapping[str, str] | None = None,
    tags: Iterable[Any] | None = None,
    selection_facts: CaseSelectionFacts | None = None,
    method: str | None = "rules",
) -> tuple[RunbookGuidance | None, Selection | None, SelectionInput | None]:
    """The code path of :func:`select_investigator_runbook` (pure, $0): ``(guidance, None,
    None)`` when no selection runs (runbooks or guidance off, the library unreadable), else
    ``(None, selection, inputs)``. The pipeline uses it to ask the model on AI picks' close call
    (``selection.needs_model``) before it turns the selection into guidance."""
    cfg = getattr(prefs, "runbooks", None)
    if cfg is not None and not getattr(cfg, "enabled", True):
        return RunbookGuidance.none(GUIDANCE_RUNBOOKS_OFF), None, None
    if cfg is not None and not getattr(cfg, "investigator_guidance", True):
        return RunbookGuidance.none(GUIDANCE_OFF), None, None
    if catalog is None:
        return RunbookGuidance.none(GUIDANCE_LIBRARY_UNAVAILABLE), None, None
    # Round 21 (R21-RBS): the one selector, on its code path.
    inputs = selection_input_from_cluster(
        cluster, prefs, severity=severity, source_types=source_types, tags=tags,
        selection_facts=selection_facts,
    )
    return None, select(inputs, tuple(catalog), context_from_prefs(prefs, method=method)), inputs


def _known_tags(tags: Iterable[Any]) -> tuple[str, ...]:
    """The case's tags as the matcher reads them (``engine.runbook_select.known_tags``)."""
    return known_tags(tags)


def _context_summary(
    enrichment: EnrichmentResult | None,
    rag_chunks: list[RagChunk] | None,
    memory: list[MemoryEntry] | None,
    precedent: PrecedentSignal | None = None,
    runbook: RunbookGuidance | None = None,
) -> str:
    """Compose a concise, human-readable summary of the context INJECTED into the
    investigation — the explainability backbone (the case-rationale "why").

    Captures, for the trace/rationale: the operator MEMORY facts consulted, the RAG
    knowledge retrieved (each chunk's ``source`` + a short snippet, e.g.
    "[runbook] internal scanner benign…"), and the IP enrichment (reputation /
    malicious / country). These are SUMMARIES — short snippets only, never raw
    attacker payloads — so the trace stays auditable without leaking unfenced data
    (#9). The whole string is bounded by the AuditLogger's truncate."""
    parts: list[str] = []

    if runbook is not None and runbook.selected:
        parts.append(f"runbook: {runbook.label}")

    facts = [m for m in (memory or []) if (m.text or "").strip()]
    if facts:
        sample = "; ".join(truncate(m.text, 80) for m in facts[:5])
        parts.append(f"memory({len(facts)}): {sample}")

    chunks = rag_chunks or []
    if chunks:
        knis = "; ".join(f"[{ch.source}] {truncate(ch.text, 80)}" for ch in chunks[:5])
        parts.append(f"knowledge({len(chunks)}): {knis}")

    if enrichment is not None:
        parts.append(
            f"enrichment: reputation={enrichment.reputation_score} "
            f"malicious={enrichment.is_malicious} country={enrichment.country}"
        )

    # The precedent status is recorded whether or not it qualified, so the trace can
    # show WHY promotion did not apply (insufficient / conflicting / not retrieved)
    # instead of leaving its absence unexplained.
    if precedent is not None and precedent.status not in ("disabled", "not_applicable"):
        parts.append(
            f"precedent({precedent.status}): "
            f"fp={precedent.confirmed_false_positive} tp={precedent.confirmed_true_positive} "
            f"retrieved={precedent.retrieved_matching}"
        )

    return " | ".join(parts) if parts else "no injected context"


class Investigator:
    def __init__(
        self,
        gateway: LLMGateway,
        tools: ToolRegistry,
        audit: AuditLogger,
        formatter: Formatter,
    ) -> None:
        self._gateway = gateway
        self._tools = tools
        self._audit = audit
        self._formatter = formatter
        # Round 20 (LOGS-D20): the Demo simulators' source ids (their records are declared by
        # construction), and the read class of this stack's reads (LOGS-D6: ``review`` for a
        # trial's separate investigation). Set by the pipeline.
        self.simulated_source_ids: frozenset[str] = frozenset()
        self.read_class: str = READ_CLASS_INVESTIGATION
        # How many of the cluster's member events the first prompt shows as samples (None:
        # render_cluster's own default). HUNT's lead triage sets five (R20-D5): its member
        # re-read is one read, and the cluster keeps every event it returned for its counts.
        self.max_sample_events: int | None = None

    async def investigate(
        self,
        cluster: Cluster,
        enrichment: EnrichmentResult | None,
        rag_chunks: list[RagChunk] | None,
        prefs: Preferences,
        budget: CaseBudget,
        *,
        surface: str,
        case_id: str | None = None,
        persona: AgentPersona | None = None,
        runbook: RunbookGuidance | None = None,
        memory: list[MemoryEntry] | None = None,
        precedent: PrecedentSignal | None = None,
        cost_sink: list[float] | None = None,
        logs: Any = None,
    ) -> tuple[VerdictResult, float]:
        """Run the ReAct loop for one cluster. Round 20 (LOGS SPEC 5.2): ``logs`` (an
        ``agents.investigator_logs.LogAccessRun``) switches the run to investigator log access
        v2 whatever ``investigator_logs.mode`` says (HUNT's lead mode passes one too): the v2
        tools, the opening read, the digest rule and grounding. Without it, v1 as before, with
        every ``es_query`` read audited before it is sent (LOGS-D4)."""
        cost = 0.0

        def _account(value: float) -> None:
            """Mirror each REALISED gateway cost into the optional ``cost_sink`` the
            moment it lands, so an outer timeout that cancels this coroutine mid-ReAct
            can still reconcile ``Case.token_cost`` with the spend already on the
            ledger. ``sum(cost_sink contributions) == cost`` on the normal path — the
            sink never substitutes for the return value, it only RECORDS partials (#6:
            one ledger write per call is untouched)."""
            if cost_sink is not None:
                cost_sink.append(value)
        # Per-rule model selection (C3-6b): resolve via the cluster's primary rule;
        # identical to ``prefs.investigator_model``/``prefs.formatter_model`` when
        # no per-rule override exists.
        primary_rule = cluster.primary_rule()
        model_cfg = prefs.model_for_rule(Role.INVESTIGATOR, primary_rule)
        try:
            # Multi-agent roster: the assigned persona specialises the system prompt
            # (focus + methodology) without relaxing any read-only / fencing rule.
            addendum = persona.system_addendum if persona else ""
            registry = self._tools
            if logs is not None:
                # v2 (LOGS SPEC 4.10): the adapter's tools (every one ToolTier.SAFE) plus the
                # knowledge retrieval tool as it is; enrich only behind the egress allowlist.
                v2_tools = logs.tools(enrich=self._tools.get("enrich"))
                rag_tool = self._tools.get("rag_retrieve")
                registry = ToolRegistry(v2_tools + ([rag_tool] if rag_tool is not None else []))
            system = build_investigator_system(
                tool_defs_text(registry.definitions()), addendum,
                log_access=logs.prompt_values() if logs is not None else None,
            )
            # The active runbook (a Published version's investigator rendering, chosen
            # by the deterministic matcher) is injected as a distinct TRUSTED block,
            # separate from the fenced UNTRUSTED evidence. It can only guide; the
            # deterministic policy decides close/escalate (#3).
            runbook_text = runbook.text if runbook is not None and runbook.selected else None
            # Operator MEMORY (durable trusted facts) is injected as a DISTINCT block
            # ABOVE the untrusted evidence and BELOW the runbook. It can only INFORM;
            # the deterministic policy still decides close/escalate.
            # The code-computed analyst-precedent summary is injected as its OWN
            # TRUSTED block (only when the operator enabled promotion AND the signal
            # qualified). It is EVIDENCE, not authority: the deterministic policy still
            # decides close/escalate (#3).
            # The per-event evidence projection is resolved from the operator's
            # config for the sources that actually contributed to THIS cluster, so a
            # deployment whose alerts carry decision-relevant fields the ECS default
            # does not name can surface them without a code change.
            samples = {} if self.max_sample_events is None else {"max_events": self.max_sample_events}
            context = render_cluster(
                cluster, enrichment, rag_chunks, runbook=runbook_text, memory=memory,
                precedent=precedent,
                evidence_fields=prefs.evidence_fields_for(cluster.contributing_source_ids()),
                evidence_max_chars=prefs.evidence_budget_for(cluster.contributing_source_ids()),
                simulated_source_ids=self.simulated_source_ids,
                **samples,
            )
            # v2: the opening read runs before the first model step (5.3); its observation is
            # appended to the first user message, fenced, so the PROMPT row holds what the
            # model saw.
            opening = await logs.opening_read() if logs is not None else None
            first_user = _first_user_content(context, opening)
            messages = [
                {"role": "system", "content": system},
                {"role": "user", "content": first_user},
            ]
            await self._audit.record(
                action_type=ActionType.PROMPT, surface=surface, actor=Role.INVESTIGATOR.value,
                case_id=case_id, model=model_cfg.model,
                prompt_excerpt=context if logs is None else first_user.rsplit("\n\nBegin", 1)[0],
                result_summary=(
                    f"persona={persona.id if persona else 'generalist'} "
                    f"runbook={runbook.label if runbook is not None and runbook.selected else 'none'}"
                ),
            )

            # Explainability (the case-rationale "why"): one CONTEXT record capturing
            # the knowledge/memory/enrichment INJECTED into the investigation. The
            # human-readable summary goes in result_summary (visible in the trace);
            # a bounded, structured copy goes in tool_input so the rationale endpoint
            # can rebuild the panel without re-deriving from prose. Short snippets
            # only — never raw attacker payloads unfenced (#9).
            await self._audit.record(
                action_type=ActionType.CONTEXT, surface=surface, actor="context",
                case_id=case_id,
                result_summary=_context_summary(
                    enrichment, rag_chunks, memory, precedent, runbook
                ),
                tool_input={
                    "persona": (persona.id if persona else "generalist"),
                    # The runbook whose guidance THIS prompt carried (selection alone is
                    # recorded on the ``runbook.selected`` row; this row proves use).
                    "runbook": (
                        runbook.label if runbook is not None and runbook.selected else None
                    ),
                    "runbook_detail": (
                        {
                            "id": runbook.runbook_id,
                            "version": runbook.version,
                            "title": runbook.title,
                            "origin": runbook.origin,
                        }
                        if runbook is not None and runbook.selected
                        else None
                    ),
                    "memory": [truncate(m.text, 200) for m in (memory or []) if (m.text or "").strip()][:20],
                    "precedent": (precedent.as_dict() if precedent is not None else None),
                    "knowledge": [
                        {
                            "source": ch.source,
                            "snippet": truncate(ch.text, 200),
                            "score": ch.score,
                            "document_id": str(
                                (ch.metadata or {}).get("document_id")
                                or (ch.metadata or {}).get("doc_id")
                                or ""
                            )[:200],
                            "revision": (ch.metadata or {}).get("revision"),
                            "content_hash": str(
                                (ch.metadata or {}).get("content_hash") or ""
                            )[:128],
                            "query_groups": list(
                                (ch.metadata or {}).get("retrieval_query_groups") or []
                            )[:20],
                        }
                        for ch in (rag_chunks or [])[:20]
                    ],
                    "enrichment": (
                        {
                            "reputation_score": enrichment.reputation_score,
                            "is_malicious": enrichment.is_malicious,
                            "country": enrichment.country,
                        }
                        if enrichment is not None
                        else None
                    ),
                    # Round 20 (LOGS SPEC 5.2 step 3): v2's reads, window and sources.
                    **({"log_access": logs.log_access_block()} if logs is not None else {}),
                },
            )

            draft: VerdictResult | None = None
            reasoning = ""
            # Round 20 (LOGS-D14): the budget's own cap (v2 runs under investigation_caps()).
            max_steps = budget.max_tool_calls + 3
            # v2's tool observations by message index, for the digest rule (5.2 step 5).
            tool_messages: list[list[Any]] = []
            opening_digested = False
            v1_reads = 0

            for _step in range(max_steps):
                # Token/tool/kill-switch caps AND the case TIME budget. The time check
                # stops the loop COOPERATIVELY — before the outer ``asyncio.wait_for`` in
                # the pipeline would cancel this coroutine outright, and before the slice
                # left would be too short for a request that could actually finish.
                #
                # For a run that would have exceeded the case cap anyway the decision is
                # unchanged (the draft is still None, so it is the same NEEDS_HUMAN a
                # hard cancellation produces) and what it buys is that the accumulated
                # reasoning reaches the VERDICT audit row and the spend lands on the
                # normal return path. It is NOT a no-op in general: stopping earlier than
                # the cap ends a run that might have reached a verdict, which is why the
                # reserve is a small fraction of the case rather than a whole per-request
                # slice, and why the viability floor is measured from this case's own
                # completed calls instead of guessed.
                if budget.exceeded() or budget.time_exhausted():
                    reasoning += f"\n[capped] {budget.capped_reason}"
                    break
                if logs is not None and digest_needed(
                    messages, tokens_used=budget.tokens, max_tokens=getattr(budget, "max_tokens", 0) or 0,
                ):
                    opening_digested = _apply_digest(
                        messages, tool_messages, logs, context, opening, opening_digested)
                # Bound THIS request by the configured per-request timeout, itself bounded
                # by the case time actually left. ``None`` == nothing configured and no
                # deadline stamped, i.e. the pre-change behaviour (the provider client's
                # own timeout is then the only bound).
                request_timeout = budget.request_timeout()
                request_started = budget.request_started()
                # Filled by the gateway with what it ledgers for THIS request — also
                # when we stop waiting for it. An abandoned request carries a real
                # estimated cost (SPEC §6.3) that ``wait_for`` never hands back, and
                # without it ``Case.token_cost`` would sit below the ledger (#6).
                receipt = UsageReceipt()
                try:
                    call = self._gateway.complete(
                        Role.INVESTIGATOR, messages, model_cfg,
                        surface=surface, case_id=case_id, usage_receipt=receipt,
                    )
                    if request_timeout is None:
                        res = await call
                    else:
                        res = await asyncio.wait_for(call, timeout=request_timeout)
                    # How long a COMPLETED request took on this deployment. It is the
                    # budget's only evidence for refusing to dispatch a later request
                    # under a slice that demonstrably cannot hold one.
                    budget.note_request(request_started)
                except asyncio.TimeoutError:
                    # One request outran its slice of the case budget. Stop the loop the
                    # same cooperative way a cap does, so the partial reasoning survives.
                    # Its abandoned ledger row is accounted like any other call.
                    cost += receipt.cost
                    _account(receipt.cost)
                    reasoning += (
                        f"\n[capped] model request exceeded its "
                        f"{round(request_timeout or 0.0, 3)}s slice of the case time budget"
                    )
                    note_timeout = getattr(budget, "note_request_timeout", None)
                    if callable(note_timeout):
                        note_timeout()
                    break
                except asyncio.CancelledError:
                    # The pipeline's hard cap cancelled the whole flow mid-request. Put
                    # the abandoned row's cost in the sink before unwinding, so the
                    # pipeline's ``sum(cost_sink)`` still matches the ledger. A cancel
                    # that lands while the gateway is still writing a SUCCESSFUL call's
                    # row is covered too: the receipt is filled before that write and
                    # ``res.cost`` below was never reached, so nothing counts twice.
                    _account(receipt.cost)
                    raise
                except GatewayError as exc:
                    # Name the CLASS of provider fault (an expired key, an exhausted
                    # quota) rather than only the raw message, so the operator-visible
                    # reason distinguishes a credential problem from a slow model.
                    failure_class = getattr(exc, "failure_class", "") or ""
                    logger.warning(
                        "Investigator model error (class=%s): %s; failing to human",
                        failure_class or "unclassified", exc,
                    )
                    detail = f" [{failure_class}]" if failure_class else ""
                    # A failed blocking call is ledgered at 0; account whatever the row
                    # holds anyway, so this stays true if a failure ever carries spend.
                    cost += receipt.cost
                    _account(receipt.cost)
                    # The model call failed after its prompt row was written: record
                    # the failure, so the audit log's Failed filter finds it (#2).
                    await self._audit.record(
                        action_type=ActionType.ERROR, surface=surface,
                        actor=Role.INVESTIGATOR.value, case_id=case_id, model=model_cfg.model,
                        # The AI budget refusing the call is a policy refusal, not a fault.
                        outcome="denied" if isinstance(exc, BudgetBlocked) else "failure",
                        result_summary=truncate(redact_text(
                            f"investigator model error{detail}: {exc}; routed to a person"
                        )[0], 1000),
                    )
                    return (
                        # The reason becomes the case's recommended action, which every
                        # case reader sees: redacted as the audit row is.
                        _fail_to_human(
                            redact_text(f"investigator model error{detail}: {exc}")[0],
                            cluster,
                            prefs,
                        ),
                        cost,
                    )

                cost += res.cost
                _account(res.cost)  # leaf: this ReAct gateway call is now on the ledger
                budget.add_tokens(res.prompt_tokens, res.completion_tokens)
                obj = extract_json(res.text)

                if not obj or "action" not in obj:
                    messages.append({"role": "assistant", "content": res.text})
                    messages.append({"role": "user", "content": "Respond with ONLY a valid JSON action object."})
                    continue

                action = obj.get("action")
                if action == "final":
                    reasoning = str(obj.get("reasoning", ""))
                    draft = coerce_verdict(obj.get("verdict") or {})
                    break

                if action == "tool":
                    if not budget.can_call_tool():
                        reasoning += f"\n[capped] {budget.capped_reason}"
                        break
                    name = str(obj.get("tool", ""))
                    tool = registry.get(name)
                    budget.record_tool_call()
                    if tool is None:
                        messages.append({"role": "assistant", "content": res.text})
                        messages.append({"role": "user",
                                         "content": f"Unknown tool '{name}'. Available: {registry.names()}"})
                        continue
                    # Capability firewall (#3 generalised): an autonomous agent may
                    # only call SAFE/MANAGED tools. Outward/irreversible tools must be
                    # PROPOSED for human approval, never executed here; forbidden tools
                    # are hard-blocked. Every built-in tool is SAFE today, so this is
                    # defense-in-depth that activates the moment a write tool is added.
                    if tool.tier in (ToolTier.FORBIDDEN, ToolTier.REQUIRES_APPROVAL):
                        await self._audit.record(
                            action_type=ActionType.DECISION, surface=surface,
                            actor=Role.INVESTIGATOR.value, case_id=case_id, tool_name=name,
                            # The capability firewall refused the call (#3).
                            outcome="denied",
                            result_summary=f"tool '{name}' blocked by tier={tool.tier.value}",
                        )
                        messages.append({"role": "assistant", "content": res.text})
                        guidance = (
                            f"Tool '{name}' is FORBIDDEN for autonomous use; do not call it."
                            if tool.tier == ToolTier.FORBIDDEN
                            else (
                                f"Tool '{name}' requires human approval and was NOT executed. "
                                "Describe the action in 'recommended_action' for an analyst instead."
                            )
                        )
                        messages.append({"role": "user", "content": guidance})
                        continue
                    tool_input = obj.get("input") or {}
                    if logs is None and name == "es_query":
                        # Round 20 (LOGS-D4): v1's read, audited before it is sent.
                        v1_reads += 1
                        tr = await run_v1_es_query(
                            tool, tool_input, audit=self._audit, surface=surface, case_id=case_id,
                            read_id=f"R{v1_reads}", read_class=self.read_class, budget=budget,
                        )
                    else:
                        tr = await tool.run(**tool_input)
                    log_reads = (tr.meta or {}).get("log_reads") if isinstance(tr.meta, dict) else None
                    row_input = (
                        {**tool_input, "log_reads": list(log_reads)}
                        if log_reads is not None and isinstance(tool_input, dict) else tool_input
                    )
                    await self._audit.record(
                        action_type=ActionType.TOOL_CALL, surface=surface,
                        actor=Role.INVESTIGATOR.value, case_id=case_id,
                        tool_name=name, tool_input=row_input,
                        tool_output_summary=tr.summary, query_text=tr.query,
                        outcome="success" if tr.ok else "failure",
                    )
                    observation = {"ok": tr.ok, "summary": tr.summary, "data": tr.data, "error": tr.error}
                    messages.append({"role": "assistant", "content": res.text})
                    if logs is not None:
                        tool_messages.append([len(messages), name, observation, False])
                    messages.append({
                        "role": "user",
                        "content": (
                            f"Tool '{name}' result:\n"
                            # fence_block, NOT the per-value fence(): the observation is a
                            # multi-KB structured tool result, and fence()'s 600-char cap
                            # silently starved the strong model of the evidence it just
                            # fetched (audit #20). Per-leaf marker-scrubbed + a generous cap.
                            f"{fence_block(observation, source='tool', tool=name)}"
                        ),
                    })
                    continue

                messages.append({"role": "user", "content": "Use action 'tool' or 'final' only."})

            # The model reached its own verdict, or the run stopped short (a cap, a
            # request over its time slice, no final answer) and the verdict is the
            # safe NEEDS_HUMAN fallback: the verdict row says which (``partial``).
            concluded = draft is not None
            if draft is None:
                draft = _fail_to_human(
                    "Investigation inconclusive or capped; routing to human.", cluster, prefs
                )

            verdict, fcost = await self._formatter.format(
                draft, reasoning, prefs, surface=surface, case_id=case_id,
                model_cfg=prefs.model_for_rule(Role.FORMATTER, primary_rule),
            )
            cost += fcost
            _account(fcost)  # leaf: the formatter gateway call is now on the ledger
            grounding: dict[str, Any] | None = None
            if logs is not None:
                # Round 20 (LOGS SPEC 5.7, LOGS-D30): citations grounded by code; a verdict whose
                # cited evidence did not hold up goes to a person (never decide(), #3).
                verdict = logs.ground(verdict, cluster)
                grounding = {
                    "ungrounded": logs.ungrounded, "reads_used": logs.reads_used,
                    "grounding_fail_safe": logs.fail_safe,
                }
            elif not verdict.reproduce_query:
                verdict.reproduce_query = entity_kql(cluster, prefs)

            # Carry the reasoning onto the VERDICT record (the investigator's own analysis
            # prose, not attacker-controlled log data). ``result_summary`` keeps a compact
            # 600-char excerpt for the one-line trace; the FULLER reasoning is stashed in
            # ``tool_input`` (NOT clipped by the audit layer) so the Timeline can show it
            # in full behind a "show more".
            reasoning_excerpt = truncate(reasoning, 600) if reasoning else ""
            reasoning_full = truncate(reasoning, 4000) if reasoning else ""
            await self._audit.record(
                action_type=ActionType.VERDICT, surface=surface, actor=Role.INVESTIGATOR.value,
                case_id=case_id, model=model_cfg.model,
                outcome="success" if concluded else "partial",
                result_summary=(
                    f"verdict={verdict.verdict.value} confidence={verdict.confidence}"
                    + (f" reasoning={reasoning_excerpt}" if reasoning_excerpt else "")
                ),
                tool_input=(
                    {**({"reasoning": reasoning_full} if reasoning_full else {}), **(grounding or {})}
                    or None
                ),
            )
            return verdict, cost
        except Exception as exc:  # noqa: BLE001 — never drop an alert
            logger.exception("Investigator crashed; failing to human")
            await self._audit.record(
                action_type=ActionType.ERROR, surface=surface, actor=Role.INVESTIGATOR.value,
                case_id=case_id, outcome="failure",
                # Any exception, so its text can carry an address or a credential.
                result_summary=truncate(redact_text(f"investigator crash: {exc}")[0], 1000),
            )
            return _fail_to_human(redact_text(f"investigator error: {exc}")[0], cluster, prefs), cost


def _first_user_content(context: str, opening: Mapping[str, Any] | None) -> str:
    """The first user message: the cluster context and, in v2, the opening read under its own
    heading inside ``fence_block`` (UNTRUSTED data, #9), before the instruction to begin."""
    parts = [context]
    if opening is not None:
        parts.append(f"{OPENING_HEADING}\n{fence_block(opening, source='tool', tool=INVESTIGATOR_OPENING_TOOL)}")
    return "\n\n".join(parts) + "\n\nBegin the investigation. Respond with JSON only."


def _apply_digest(messages: list[dict[str, Any]], tool_messages: list[list[Any]], logs: Any, context: str,
                  opening: Mapping[str, Any] | None, opening_digested: bool) -> bool:
    """The digest rule (LOGS SPEC 5.2 step 5): every tool observation except the newest two, and
    the opening read block, are replaced by their digests (refs stay citable). Returns whether
    the opening read is now digested."""
    for entry in tool_messages[:-2]:
        index, name, observation, done = entry
        if done or not isinstance(observation, dict) or not isinstance(observation.get("data"), dict):
            continue
        short = {**observation, "data": logs.digest(observation["data"])}
        messages[index]["content"] = (
            f"Tool '{name}' result:\n{fence_block(short, source='tool', tool=name)}"
        )
        entry[3] = True
    if opening is not None and not opening_digested and len(messages) > 1:
        messages[1]["content"] = _first_user_content(context, logs.digest(opening))
        return True
    return opening_digested


def _fail_to_human(reason: str, cluster: Cluster, prefs: Preferences) -> VerdictResult:
    return VerdictResult(
        verdict=Verdict.NEEDS_HUMAN,
        confidence=0.0,
        recommended_action=truncate(reason, 400),
        reproduce_query=entity_kql(cluster, prefs),
    )
