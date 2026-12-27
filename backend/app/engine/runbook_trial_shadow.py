"""Runbook trials: the separate investigation (Round 17).

A trial measures one in-review runbook version on real traffic without ever acting on
it. After a live investigation is decided and saved, the pipeline hands this module an
immutable :class:`TrialSnapshot` of the run (``agents/pipeline._maybe_trial_shadow``).
:class:`TrialShadowService` then decides, in a tracked background task, whether one
active trial samples the case; when it does it writes a pending record and runs the
case again in a SEPARATE investigation on an isolated stack whose runbook catalog has
the trial version as if it were Published. The result is recorded beside the live run's
outcome so the statistics (``engine/runbook_trial_stats.py``) can compare them.

What the separate investigation shares with the live one, and what it never touches:

* the live read-only log connector, wrapped so relative windows are anchored to the
  live run's start (#1; critique 11), the live enrichment through the same cache (#8),
  the operator memory snapshot the live run used, and the production retrieval corpus
  through a READ-ONLY view that leaves out the trialled runbook's own Published chunks
  (critique 12: the trial version's text reaches the investigator through its runbook
  block, never mixed with the incumbent's chunks);
* its own throwaway Elasticsearch, case store, audit logger and event bus: nothing it
  writes reaches the live case, its trace, its history, its usage view or the queue
  (#3). Its case id is minted by the isolated run (``shadow.shadow_case_id``);
* the one gateway (#6): a :class:`TrialGateway` over a ledger that tags every row with
  the ``runbook_trial`` surface, gated before every call (embeddings included) by the
  tenant budget, the trials' own daily spend cap and the budget headroom (critique 16);
* the process investigation gate, taken ONCE by the isolated pipeline at background
  priority (critique 4), so ingest work always wins and a cap of 1 cannot deadlock.

Every outcome is detected explicitly (critique 17): a spend refusal (``spend_cap``,
``headroom``, ``budget``), the kill switch, the time cap, a model or pipeline failure,
and a winner other than the trial version (``trial_lost_match``) are each recorded as
such and left out of the test, never scored as "left for a person". Every action is
audited append-only (#2): one ``runbook.trial_shadow_run`` row per separate
investigation and one ``runbook.trial_shadow_step`` row per tool step (critique 10),
neither naming the live case or carrying a verdict, and log-derived values stay fenced
exactly as in a live run (#9). ``decide()`` is reached only offline through
``replay.scoring.offline_decision`` and through the isolated stack's own ``apply()``.
"""

from __future__ import annotations

import asyncio
import copy
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Iterable, Mapping, Sequence

from ..audit.audit_log import AuditLogger
from ..constants import (
    CASE_PIPELINE_USAGE_ROLES,
    RUNBOOK_TRIAL_ACTOR,
    RUNBOOK_TRIAL_LEDGER_SURFACE,
    ActionType,
    CaseStatus,
    DecisionBy,
    SourceSurface,
)
from ..es.fake import InMemoryESClient
from ..llm.gateway import BudgetBlocked, GatewayError, LLMGateway, _accepts_keyword
from ..models import (
    AuditTarget,
    RunbookTrialIncumbent,
    RunbookTrialLiveArm,
    RunbookTrialLookupCounts,
    RunbookTrialMeta,
    RunbookTrialRecord,
    RunbookTrialShadowArm,
)
from ..realtime import EventBus
from ..stores.usage import UsageStore
from ..tools.rag import parse_runbook_document_id
from ..tools.vectorstore import VectorStore
from ..utils import relative_to_millis
from . import investigator_mode_trial as MT
from . import runbook_trial as RT
from .replay.scoring import offline_decision
from .replay.stack import DualUsageStore, IsolatedCaseStore, _estimate, _FrozenMemory, _FrozenRagService

logger = logging.getLogger("tlsoc.engine.runbook_trial_shadow")

#: The tag every case of a separate investigation carries in its isolated store.
SHADOW_TAG = "runbook-trial"
#: The most durable ``runbook.trial_shadow_step`` rows one separate investigation
#: writes (the ReAct loop is bounded by ``caps.max_tool_calls`` anyway).
MAX_STEP_ROWS = 64
#: Seconds of slack over ``caps.timeout_seconds`` before the worker gives up on a
#: separate investigation (the isolated pipeline enforces the cap itself first).
TIMEOUT_SLACK_S = 30.0
#: Round 20 (LOGS SPEC 5.9): the most durable ``runbook.trial_shadow_read`` rows one separate
#: investigation writes (one per source read, before the send); past it a read is refused.
MAX_READ_ROWS = 100
TRIAL_READ_BOUND = "Not read: the trial's audit bound is reached."
#: How long a "no active trial" answer is trusted before the store is read again, so a
#: live investigation never pays for a store read while no trial runs.
IDLE_RECHECK_S = 60.0


def trial_target(trial: RunbookTrialMeta) -> AuditTarget:
    """The audit target of a trial's durable rows: the runbook, or (Round 20, LOGS SPEC 5.9)
    the Investigator log access setting for the mode comparison."""
    if MT.is_mode_trial(trial):
        return MT.target()
    return AuditTarget(type="runbook", id=trial.runbook_id, label=trial.runbook_id)


# --------------------------------------------------------------------------- #
# The snapshot the pipeline hands over
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class TrialSnapshot:
    """Everything one live run hands to the trials, immutable and held in memory only
    (the cluster is a deep copy and is never stored). Built by the pipeline after the
    live case is decided and saved; nothing here is read by ``decide()``."""

    case_id: str
    case_number: str
    cluster: Any
    enrichment: Any
    persona_id: str
    memory_entries: tuple[Any, ...]
    prefs: Any
    source_surface: str
    #: The live run's EFFECTIVE read-only log connector (the pipeline's default source
    #: already resolved), or None for a push-only source with no read tool.
    query_source: Any
    started_at: datetime
    seconds: float
    cost_usd: float
    first_investigation: bool
    live_eligible: bool
    consultation_path: str | None
    runbook_consulted: bool | None
    #: The guidance the live run had: ``{runbook_id, version, status}`` or None.
    incumbent: Mapping[str, Any] | None
    #: The case's tags as the live selection saw them (None for a new case).
    selection_tags: tuple[str, ...] | None
    severity: str | None
    source_types: Mapping[str, str]
    #: The decided live case as saved (a deep copy, for the action, the lookups and
    #: the blind review request).
    live_case: Any
    #: Which stack produced it (the Demo stack runs its own trials).
    demo: bool = False
    #: Round 19: the live investigation's run id (its audit rows carry it), for the
    #: live arm's tool counts.
    run_id: str | None = None
    #: Round 20 (LOGS-D15, SPEC 5.9): the live run's ``investigator_logs.mode``; a runbook trial's
    #: separate investigation runs in it (a v2 live run is compared with a v2 separate run).
    investigator_mode: str = "v1"


def live_action(case: Any) -> str:
    """What Agentic SOC did with the live case: ``close`` (the agent closed it),
    ``escalate`` or ``person``."""
    status = getattr(getattr(case, "status", None), "value", getattr(case, "status", None))
    if str(status) == CaseStatus.CLOSED.value and getattr(case, "decision_by", None) == DecisionBy.AGENT:
        return "close"
    if str(status) == CaseStatus.ESCALATED.value:
        return "escalate"
    return "person"


def offline_action(verdict: Any, confidence: float, risk_score: float, prefs: Any) -> str | None:
    """What ``decide()`` run offline on a verdict, confidence and risk score gives
    (``replay.scoring.offline_decision``, read-only): ``close``, ``escalate`` or
    ``person``; ``None`` without a verdict."""
    if verdict is None:
        return None
    projection, closes = offline_decision(verdict, float(confidence or 0.0), float(risk_score or 0.0), prefs)
    if closes:
        return "close"
    if projection.get("escalate"):
        return "escalate"
    return "person"


# --------------------------------------------------------------------------- #
# Isolation primitives
# --------------------------------------------------------------------------- #
class AnchoredLogSource:
    """The live read-only log connector with relative windows anchored to the live
    run's start (critique 11): ``now-24h`` in a separate investigation that runs later
    from the queue reads the same window the live run read, never newer events. Only
    the read calls the investigator's query tool makes are exposed; the delegate is the
    connector on the read-only client (#1)."""

    def __init__(self, delegate: Any, anchor: datetime) -> None:
        self._delegate = delegate
        self._anchor = anchor if anchor.tzinfo else anchor.replace(tzinfo=timezone.utc)
        self.connector_id = getattr(delegate, "connector_id", "live")
        self.source_type = getattr(delegate, "source_type", None)
        self.config = getattr(delegate, "config", {})

    def _anchored(self, expr: str | None, default: str) -> str:
        millis = relative_to_millis(expr if expr is not None else default, now=self._anchor)
        return datetime.fromtimestamp(millis / 1000.0, tz=timezone.utc).isoformat()

    async def search(self, prefs: Any, query: Any) -> Any:
        anchored = query.model_copy(update={
            "time_from": self._anchored(getattr(query, "time_from", None), "now-24h"),
            "time_to": self._anchored(getattr(query, "time_to", None), "now"),
        })
        return await self._delegate.search(prefs, anchored)

    async def fetch_by_ids(self, prefs: Any, ids: list[str], size: int) -> Any:
        return await self._delegate.fetch_by_ids(prefs, ids, size)

    async def ping(self) -> bool:
        return True

    @property
    def announces_sends(self) -> bool:
        """Round 20 (LOGS-D4): the delegate announces each send, so v1's reads are audited by the
        callback; a delegate that cannot announce gets the investigator's own pre-send row."""
        return bool(getattr(self._delegate, "announces_sends", False))


def _anchor_expr(expr: Any, anchor: datetime) -> Any:
    """A relative window expression (``now``, ``now-24h``) as an ISO instant anchored at ``anchor``;
    an ISO instant (the adapter's windows, LOGS-D8) or anything else is kept as it is."""
    if not isinstance(expr, str) or not expr.strip().lower().startswith("now"):
        return expr
    try:
        millis = relative_to_millis(expr, now=anchor)
    except Exception:  # noqa: BLE001 - the read keeps its own expression
        return expr
    return datetime.fromtimestamp(millis / 1000.0, tz=timezone.utc).isoformat()


def _anchored_query(query: Any, anchor: datetime) -> Any:
    try:
        return query.model_copy(update={
            "time_from": _anchor_expr(getattr(query, "time_from", None), anchor),
            "time_to": _anchor_expr(getattr(query, "time_to", None), anchor),
        })
    except Exception:  # noqa: BLE001
        return query


class AnchoredConnector:
    """A live pull connector seen by a v2 separate investigation (LOGS SPEC 5.9): every attribute
    is the delegate's (the read-only client, #1), and a relative window expression of a search or
    an aggregate is anchored at the live run's start (defence in depth: the adapter already
    passes absolute instants, LOGS-D8)."""

    def __init__(self, delegate: Any, anchor: datetime) -> None:
        object.__setattr__(self, "_delegate", delegate)
        object.__setattr__(self, "_anchor", anchor if anchor.tzinfo else anchor.replace(tzinfo=timezone.utc))

    def __getattr__(self, name: str) -> Any:
        return getattr(object.__getattribute__(self, "_delegate"), name)

    async def search(self, prefs: Any, query: Any) -> Any:
        return await self._delegate.search(prefs, _anchored_query(query, self._anchor))

    async def aggregate(self, prefs: Any, query: Any, *args: Any, **kwargs: Any) -> Any:
        return await self._delegate.aggregate(prefs, _anchored_query(query, self._anchor), *args, **kwargs)


def anchored_log_tool_context(factory: Any, anchor: datetime) -> Any:
    """The trial stack's tool-context factory (LOGS SPEC 5.9): the env's factory (the tenant's, or
    the Demo stack's), every eligible pull connector the resolver answers wrapped in
    :class:`AnchoredConnector` and every browse target's readers anchored the same way. A Demo
    simulator (a memory read) is left as it is."""
    from dataclasses import replace as _replace

    from ..engine.log_rows import BrowseTarget, is_simulator

    async def wrapped(cluster: Any, prefs: Any, *, case_id: Any, origin_source_id: Any, options: Any) -> Any:
        ctx = await factory(cluster, prefs, case_id=case_id, origin_source_id=origin_source_id, options=options)
        resolver = ctx.source_resolver

        def anchored_resolver(source_id: str) -> Any:
            result = resolver(source_id) if resolver is not None else None
            if isinstance(result, tuple) and result and result[0] is not None and not is_simulator(result[0]):
                return (AnchoredConnector(result[0], anchor), *result[1:])
            return result

        def target(t: Any) -> Any:
            read, filtered = t.read, t.filtered

            async def anchored_read(sq: Any) -> Any:
                return await read(_anchored_query(sq, anchor))

            async def anchored_filtered(sq: Any, log_filter: Any) -> Any:
                return await filtered(_anchored_query(sq, anchor), log_filter)

            return BrowseTarget(t.source_id, t.source_name, t.mode, anchored_read, scale_max=t.scale_max,
                                filtered=anchored_filtered if filtered is not None else None,
                                announces=t.announces, simulated=t.simulated)

        browse = ctx.browse_sources
        from ..agents.investigator_logs import EligibleTargets

        eligible = [target(t) for t in (getattr(browse, "eligible", None) or [])]
        targets = EligibleTargets(eligible, getattr(browse, "not_read", None) or (), getattr(browse, "note", None))
        log_source = ctx.log_source
        if log_source is not None and not is_simulator(log_source):
            log_source = AnchoredConnector(log_source, anchor)
        return _replace(ctx, source_resolver=anchored_resolver, browse_sources=targets, log_source=log_source)

    return wrapped


class TrialVectorView(VectorStore):
    """A READ-ONLY view of the production retrieval corpus for a separate investigation
    (critique 12). Searches the production store, leaves out every Published chunk of
    the trialled runbook (its incumbent version's text must not mix with the trial
    version's guidance), and refuses every write, so a separate investigation never
    changes the corpus or triggers a reprojection. The trial version's own retrieval
    chunks are not added: that needs embedding spend, and the fidelity limit is
    stated on the trial page."""

    def __init__(self, inner: VectorStore, *, exclude_runbook_id: str) -> None:
        self._inner = inner
        self._exclude = str(exclude_runbook_id or "")

    def _kept(self, chunk: Any) -> bool:
        parsed = parse_runbook_document_id((getattr(chunk, "metadata", None) or {}).get("document_id"))
        return parsed is None or parsed[0] != self._exclude

    async def add(self, chunks: list[Any]) -> None:
        return None

    async def search(self, query_vector: list[float], top_k: int) -> list[tuple[Any, float]]:
        results = await self._inner.search(query_vector, top_k)
        return [(chunk, score) for chunk, score in results if self._kept(chunk)]

    async def count(self) -> int:
        return await self._inner.count()

    async def clear(self) -> None:
        return None

    async def embedding_space(self) -> tuple[str, int] | None:
        return await self._inner.embedding_space()

    async def list_documents(self) -> list[dict[str, Any]]:
        return await self._inner.list_documents()

    async def list_chunks(self, document_id: str) -> list[Any]:
        return await self._inner.list_chunks(document_id)

    async def list_all_chunks(self) -> list[Any]:
        return await self._inner.list_all_chunks()

    async def delete_document(self, document_id: str) -> int:
        return 0

    async def stats(self) -> dict[str, Any]:
        return await self._inner.stats()


class TrialSpendGuard:
    """The pre-flight of one separate investigation's calls (critique 16): the trials'
    spend today on the ``runbook_trial`` surface plus the call's estimate against
    ``daily_spend_usd`` (the budget's UTC day), and the headroom rule against the daily
    and monthly budget. ``tripped`` latches the first refusal (``spend_cap``,
    ``headroom`` or ``budget``, the tenant gate's own block)."""

    def __init__(self, *, budget_gate: Any, settings: Any) -> None:
        self._gate = budget_gate
        self._settings = settings
        self.tripped: str | None = None

    def trip(self, reason: str) -> None:
        if self.tripped is None:
            self.tripped = reason

    async def block_reason(self, estimate: float) -> str | None:
        """Why a call of ``estimate`` dollars may not start now, or None (reads the
        ledger; fail-open reads count $0 as the budget gate does)."""
        gate = self._gate
        trial_spent = day_spent = month_spent = 0.0
        budget = None
        if gate is not None:
            try:
                trial_spent = float(await gate.surface_spend_today(RUNBOOK_TRIAL_LEDGER_SURFACE))
            except Exception:  # noqa: BLE001 - a read failure is not evidence of spend
                trial_spent = 0.0
            try:
                status = await gate.status()
                day_spent = float((status.get("daily") or {}).get("spent") or 0.0)
                month_spent = float((status.get("monthly") or {}).get("spent") or 0.0)
            except Exception:  # noqa: BLE001
                day_spent = month_spent = 0.0
            try:
                budget = gate._budget()  # noqa: SLF001 - the gate's own config read
            except Exception:  # noqa: BLE001
                budget = None
        return RT.spend_block(
            trial_spent_today=trial_spent, day_spent=day_spent, month_spent=month_spent,
            estimate=estimate, budget=budget,
            daily_spend_usd=float(getattr(self._settings, "daily_spend_usd", 1.0)),
            budget_headroom=float(getattr(self._settings, "budget_headroom", 0.8)),
        )

    async def authorize(self, estimate: float) -> bool:
        if self.tripped is not None:
            return False
        reason = await self.block_reason(estimate)
        if reason is not None:
            self.trip(reason)
            return False
        return True


class TrialBudgetGate:
    """The gateway-shaped pre-flight of a separate investigation: the tenant budget gate
    first (trial spend is inside the daily AI budget, never exempt), then the trial
    guard, so a refusal stops the call before the provider and before any ledger row."""

    def __init__(self, tenant_gate: Any, guard: TrialSpendGuard) -> None:
        self._tenant = tenant_gate
        self._guard = guard

    async def check(
        self, *, prompt_chars: int = 0, max_tokens: int = 0, model: str = "",
        overlay: tuple[float, float] | None = None, exclude_surfaces: Sequence[str] = (),
    ) -> dict[str, Any]:
        if self._tenant is not None:
            extra: dict[str, Any] = {}
            if exclude_surfaces and _accepts_keyword(self._tenant.check, "exclude_surfaces"):
                extra["exclude_surfaces"] = tuple(exclude_surfaces)
            try:
                decision = await self._tenant.check(
                    prompt_chars=prompt_chars, max_tokens=max_tokens, model=model, overlay=overlay, **extra,
                )
            except Exception as exc:  # noqa: BLE001 - the tenant gate is fail-open
                logger.warning("trial tenant budget check failed (%s); continuing", exc)
                decision = None
            if decision is not None and decision.get("action") == "block":
                self._guard.trip("budget")
                return decision
        estimate = _estimate(prompt_chars, max_tokens, model, overlay)
        if not await self._guard.authorize(estimate):
            return {"action": "block", "reason": f"runbook trial spend refused ({self._guard.tripped})"}
        return {"action": "allow"}


class TrialGateway(LLMGateway):
    """The real gateway for a separate investigation: the trial guard also gates every
    embedding call, and every model error is latched (``failed``, or ``budget`` for a
    budget refusal) so the record is excluded instead of scored."""

    def __init__(self, *args: Any, guard: TrialSpendGuard | None = None, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._guard = guard
        self.errors: list[str] = []

    async def complete(self, *args: Any, **kwargs: Any):  # noqa: ANN201
        try:
            return await super().complete(*args, **kwargs)
        except BudgetBlocked:
            self.errors.append("budget")
            raise
        except GatewayError:
            self.errors.append("failed")
            raise

    async def embed_with_provenance(self, texts, model_cfg, *, surface="rag", case_id=None, **kwargs):  # noqa: ANN001,ANN201
        if self._guard is not None:
            estimate = _estimate(
                sum(len(str(text)) for text in texts), 0, model_cfg.model,
                await self._effective_price_tuple(model_cfg.model),
            )
            if not await self._guard.authorize(estimate):
                self.errors.append("budget")
                raise GatewayError("runbook trial spend refused before an embedding call")
        try:
            return await super().embed_with_provenance(texts, model_cfg, surface=surface, case_id=case_id, **kwargs)
        except GatewayError:
            self.errors.append("failed")
            raise


@dataclass
class ShadowObservation:
    """What the isolated audit trail said about one separate investigation."""

    error_rows: int = 0
    timed_out: bool = False
    selected_id: str | None = None
    selected_version: int | None = None
    selection_status: str | None = None
    selected_used: bool = False
    consultation_path: str | None = None
    runbook_consulted: bool | None = None
    steps: int = 0
    #: Round 19: every tool call by kind (``runbook_trial.tool_kind``), also beyond the
    #: :data:`MAX_STEP_ROWS` durable rows.
    tools: dict[str, int] = field(default_factory=dict)


class ShadowAuditLogger(AuditLogger):
    """The isolated audit logger of a separate investigation. Every row lands on the
    throwaway ES (the investigation's own trace, discarded with the stack), and each
    row is observed so the outcome is detected explicitly. Every tool step also writes
    one bounded durable ``runbook.trial_shadow_step`` row to the real append-only audit
    (critique 10): the tool, a hash of its query (never the query text, #9), the status;
    no case id and no verdict."""

    def __init__(self, es: Any, *, durable: Any, trial: RunbookTrialMeta, record_id: str) -> None:
        super().__init__(es)
        self._durable = durable
        self._trial = trial
        self._record_id = record_id
        self.observed = ShadowObservation()
        #: Round 20 (LOGS SPEC 5.9): durable ``runbook.trial_shadow_read`` rows written so far.
        self.read_rows = 0

    def _observe(self, fields: Mapping[str, Any]) -> None:
        action_type = getattr(fields.get("action_type"), "value", fields.get("action_type"))
        action = str(fields.get("action") or "")
        actor = str(fields.get("actor") or "")
        tool_input = fields.get("tool_input")
        if action_type == ActionType.TOOL_CALL.value:
            kind = RT.tool_kind(fields.get("tool_name"))
            self.observed.tools[kind] = int(self.observed.tools.get(kind, 0)) + 1
        if action_type == ActionType.ERROR.value:
            self.observed.error_rows += 1
            summary = str(fields.get("result_summary") or "")
            if actor == "pipeline" and "timed out" in summary:
                self.observed.timed_out = True
        if action == "runbook.selected" and isinstance(tool_input, Mapping):
            selection = tool_input.get("runbook_selection") or {}
            if isinstance(selection, Mapping):
                self.observed.selected_id = str(selection.get("id") or "") or None
                version = selection.get("version")
                self.observed.selected_version = int(version) if isinstance(version, int) else None
                self.observed.selected_used = bool(selection.get("used"))
            self.observed.selection_status = str(tool_input.get("runbook_status") or "") or None
        if actor == "procedure_provenance" and isinstance(tool_input, Mapping):
            self.observed.consultation_path = str(tool_input.get("consultation_path") or "") or None
            if tool_input.get("time_capped"):
                # The case time budget stopped the separate investigation (the hard cap,
                # or the investigator's cooperative stop on a request slice).
                self.observed.timed_out = True
            runbook = tool_input.get("runbook")
            if isinstance(runbook, Mapping):
                self.observed.runbook_consulted = bool(runbook.get("consulted"))

    async def _durable_step(self, fields: Mapping[str, Any]) -> None:
        action_type = getattr(fields.get("action_type"), "value", fields.get("action_type"))
        if action_type != ActionType.TOOL_CALL.value or self._durable is None:
            return
        if self.observed.steps >= MAX_STEP_ROWS:
            return
        self.observed.steps += 1
        tool = str(fields.get("tool_name") or "tool")
        outcome = str(fields.get("outcome") or "success")
        query = fields.get("query_text") if fields.get("query_text") is not None else fields.get("tool_input")
        try:
            await self._durable.record(
                action_type=ActionType.TOOL_CALL, surface=RUNBOOK_TRIAL_LEDGER_SURFACE,
                actor=RUNBOOK_TRIAL_ACTOR, actor_type="agent", action="runbook.trial_shadow_step",
                outcome=outcome if outcome in ("success", "failure", "denied", "partial") else "success",
                case_id=None, tool_name=tool[:64],
                target=trial_target(self._trial),
                tool_input={
                    "trial_id": self._trial.trial_id,
                    **RT.trial_step_fields(record_id=self._record_id, tool=tool, query=query,
                                           status=outcome, rows=None),
                },
                result_summary=f"runbook trial shadow step record={self._record_id} tool={tool[:64]} status={outcome}",
            )
        except Exception as exc:  # noqa: BLE001 - the step row is best effort, like every audit write
            logger.warning("runbook trial step row not written: %s", exc)

    async def record(self, **fields: Any) -> None:  # type: ignore[override]
        self._observe(fields)
        await super().record(**fields)
        await self._durable_step(fields)

    async def record_strict(self, **fields: Any) -> None:  # type: ignore[override]
        await self._durable_read(fields)
        self._observe(fields)
        await super().record_strict(**fields)
        await self._durable_step(fields)

    async def _durable_read(self, fields: Mapping[str, Any]) -> None:
        """Round 20 (LOGS SPEC 5.9, R20-D5): before a separate investigation's read is sent, one
        durable ``runbook.trial_shadow_read`` row on the real append-only audit, written strictly:
        the source, a SHA-256 of the query (never its text, #9), the window and the read id; no case
        id. At most :data:`MAX_READ_ROWS`; past it, and when the write fails, the read is refused
        (``AuditWriteFailed``: nothing is sent)."""
        from ..connectors.base import AuditWriteFailed

        action_type = getattr(fields.get("action_type"), "value", fields.get("action_type"))
        tool_input = fields.get("tool_input")
        if action_type != ActionType.ES_QUERY.value or not isinstance(tool_input, Mapping) \
                or tool_input.get("status") != "sent" or self._durable is None:
            return
        if self.read_rows >= MAX_READ_ROWS:
            raise AuditWriteFailed(TRIAL_READ_BOUND)
        write = getattr(self._durable, "record_strict", None) or self._durable.record
        query = fields.get("query_text")
        try:
            await write(
                action_type=ActionType.ES_QUERY, surface=RUNBOOK_TRIAL_LEDGER_SURFACE,
                actor=RUNBOOK_TRIAL_ACTOR, actor_type="agent", action="runbook.trial_shadow_read",
                outcome="unknown", case_id=None, source_id=fields.get("source_id"),
                tool_name=str(fields.get("tool_name") or "log_read")[:64],
                target=trial_target(self._trial),
                tool_input={
                    "trial_id": self._trial.trial_id, "record_id": self._record_id,
                    "read_id": str(tool_input.get("read_id") or "")[:16],
                    "query_sha": RT.query_fingerprint(query) if query else None,
                    "window_from": tool_input.get("window_from"), "window_to": tool_input.get("window_to"),
                    "read_class": tool_input.get("read_class"),
                },
                result_summary=(f"runbook trial read record={self._record_id} "
                                f"read={str(tool_input.get('read_id') or '')[:16]}"),
            )
        except Exception as exc:  # noqa: BLE001 - nothing is sent without its row
            logger.warning("runbook trial read row not written: %s", exc)
            raise AuditWriteFailed(AuditWriteFailed.sentence) from exc
        self.read_rows += 1


# --------------------------------------------------------------------------- #
# The environment one service runs in (the real stack, or the Demo stack)
# --------------------------------------------------------------------------- #
@dataclass
class TrialEnv:
    """The collaborators of one :class:`TrialShadowService`, each read when used so a
    rebuild of the application's stores is followed. ``current`` says whether this
    environment is still the active one: the real service pauses while Demo Mode is on,
    and the Demo service stops when its Demo stack is replaced."""

    store: Callable[[], Any]
    library: Callable[[], Any]
    catalog: Callable[[], Awaitable[Any]]
    audit: Callable[[], Any]
    usage: Callable[[], Any]
    cases: Callable[[], Any]
    review_store: Callable[[], Any]
    bus: Callable[[], Any]
    inbox: Callable[[], Any]
    secrets: Callable[[], Any]
    cache: Callable[[], Any]
    rag: Callable[[], Any]
    budget_gate: Callable[[], Any]
    investigation_gate: Callable[[], Any]
    spawn: Callable[..., Any]
    current: Callable[[], bool]
    #: Builds the gateway of one separate investigation over its tagged ledger.
    gateway_factory: Callable[[Any, TrialSpendGuard | None, Any], LLMGateway]
    #: Runs one read-only lookup for the dry run (``runbook_runs.execute_lookup``
    #: bound to the stack), or None to skip the dry run.
    lookup: Callable[[Any, Any, list[Any]], Awaitable[Any]] | None = None
    demo: bool = False
    #: What a username could read of a trial now (the person who started a trial gets
    #: its Inbox notices), given whether the runbook has a public version:
    #: :data:`RECIPIENT_READS`, :data:`RECIPIENT_SCOPED` or :data:`RECIPIENT_NO_ACCESS`;
    #: it raises when that cannot be read. No check wired counts as no access (fail
    #: closed).
    recipient_access: Callable[[str, bool], Awaitable[str]] | None = None
    #: Round 20 (LOGS-D24, SPEC 5.9): the investigator's tool-context factory of this environment
    #: (the real env: the tenant factory; the Demo env: the Demo stack's), for v2 separate
    #: investigations. None: a v2 separate investigation reads the live run's one source.
    log_tool_context: Any = None
    #: Round 20 (LOGS SPEC 5.9): the live settings now (the mode comparison ends ``mode_changed``
    #: once they read ``v2``); None reads the live run's own settings from its snapshot.
    prefs: Callable[[], Any] | None = None
    #: Round 20 (LOGS SPEC 5.9): what a username could read of the mode comparison now
    #: (``settings:read`` and ``cases:read``, and row-level data scope): :data:`RECIPIENT_READS`,
    #: :data:`RECIPIENT_SCOPED` or :data:`RECIPIENT_NO_ACCESS`. None counts as no access.
    mode_recipient_access: Callable[[str], Awaitable[str]] | None = None


# --------------------------------------------------------------------------- #
# The stack of one separate investigation
# --------------------------------------------------------------------------- #
@dataclass
class ShadowJob:
    """One sampled case waiting for its separate investigation."""

    snapshot: TrialSnapshot
    trial: RunbookTrialMeta
    record_id: str
    definition: Any
    replaces: str | None
    origin: str
    generation: int
    page: int | None = None
    #: Round 20 (LOGS SPEC 5.9): the mode comparison's pinned guidance, the live run's
    #: incumbent version as a matchable entry (None when the live run had none).
    guidance: Any = None


@dataclass(frozen=True)
class SelectionPin:
    """Round 21 (R21-RBS 5.8): the live run's pick the mode comparison's separate
    investigation is given: the incumbent version as a matchable entry, and the method and
    posture the live run chose it with (``TrialSnapshot.incumbent``)."""

    entry: Any
    method: str
    posture: str


def selection_pin(job: "ShadowJob") -> SelectionPin | None:
    """The :class:`SelectionPin` of a mode comparison job, or ``None`` when the live run had
    no guidance to pin."""
    if job.guidance is None:
        return None
    incumbent = job.snapshot.incumbent or {}
    return SelectionPin(entry=job.guidance,
                        method=str(incumbent.get("selection_method") or "rules"),
                        posture=str(incumbent.get("posture") or "guides_agent"))


class TrialStack:
    """One fully isolated investigation environment for one separate investigation,
    built on the replay stack's primitives (critique 13: the isolated run mints its own
    case id, recorded as ``shadow_case_id``)."""

    def __init__(self, *, env: TrialEnv, job: ShadowJob, gateway: LLMGateway) -> None:
        snap = job.snapshot
        self.job = job
        # Round 20 (LOGS-D15): a runbook trial's separate investigation runs in the live run's
        # mode; the mode comparison's runs in v2 (the mode it trials, SPEC 5.9).
        mode = "v2" if MT.is_mode_trial(job.trial) else getattr(snap, "investigator_mode", "v1")
        self.prefs = _with_mode(snap.prefs, mode)
        self.es = InMemoryESClient()
        self.event_bus = EventBus(history_per_topic=0)
        self.cases = IsolatedCaseStore(self.es, (SHADOW_TAG, f"trial:{job.trial.trial_id[-12:]}"))
        self.audit = ShadowAuditLogger(self.es, durable=env.audit(), trial=job.trial, record_id=job.record_id)
        production = env.rag()
        inner_store = getattr(production, "store", None)
        view = TrialVectorView(inner_store, exclude_runbook_id=job.trial.runbook_id) if inner_store is not None else None
        self.rag = _FrozenRagService(gateway, self.prefs, store=view, cases=None)
        # The production service's precedent exclusions (an in-memory set), so a
        # precedent people excluded never reaches the separate investigation either.
        excluded = getattr(production, "_excluded_cases", None)
        if isinstance(excluded, frozenset):
            self.rag._excluded_cases = excluded  # noqa: SLF001 - same harness owner
        self.memory = _FrozenMemory(list(snap.memory_entries))
        self.source = (
            AnchoredLogSource(snap.query_source, snap.started_at) if snap.query_source is not None else None
        )
        self._catalog_provider = (self._pinned_catalog(job) if MT.is_mode_trial(job.trial)
                                  else self._as_published_catalog(env, job))
        from ..agents.pipeline import InvestigationPipeline

        self.pipeline = InvestigationPipeline(
            self.es, env.secrets(), env.cache(), gateway, self.rag, self.cases, self.audit,
            source=self.source, memory=self.memory,
            # The as-if-published catalog, read when the separate investigation selects
            # its runbook; no attacher, automation, notifier, case numbers, fixture
            # capture, review sample or trial hook: a separate investigation never
            # writes anything outside its stack, and never starts another one.
            runbook_catalog=self._catalog_provider, runbook_attacher=None,
            tuning_store=None, seq_store=None, notifier=None, automation=None,
            event_bus=self.event_bus,
            # The shared process gate, taken once by the isolated pipeline itself at
            # background priority (critique 4): the worker holds no permit of its own.
            investigation_gate=env.investigation_gate(),
            # Round 20 (LOGS SPEC 5.9): v2 reads through the env's factory, anchored.
            log_tool_context=(anchored_log_tool_context(env.log_tool_context, snap.started_at)
                              if getattr(env, "log_tool_context", None) is not None else None),
            # Round 21 (R21-RBS, RBS-D7): a separate investigation never asks the model to choose
            # a runbook (AI picks runs its code path), and the mode comparison's is pinned to the
            # live run's guidance, so its two arms differ in their log access only.
            runbook_selection_model=False,
            runbook_selection_pin=(selection_pin(job) if MT.is_mode_trial(job.trial) else None),
        )
        # Trial reads take the limiter's lowest class (LOGS-D6), v1 and v2 alike.
        from ..constants import READ_CLASS_REVIEW

        self.pipeline.log_read_class = READ_CLASS_REVIEW

    @staticmethod
    def _pinned_catalog(job: ShadowJob) -> Callable[[], Awaitable[tuple[Any, ...]]]:
        """Round 20 (LOGS SPEC 5.9): the mode comparison's catalog, only the live run's own
        guidance version (or nothing), so the two arms differ in their log access only."""
        entries = (job.guidance,) if job.guidance is not None else ()

        async def provider() -> tuple[Any, ...]:
            return entries

        return provider

    @staticmethod
    def _as_published_catalog(env: TrialEnv, job: ShadowJob) -> Callable[[], Awaitable[tuple[Any, ...]]]:
        async def provider() -> tuple[Any, ...]:
            catalog = await env.catalog()
            entries = getattr(catalog, "matchable", catalog)
            entry = RT.trial_matchable(
                job.trial.runbook_id, job.trial.version, job.definition,
                started_at=job.trial.started_at, origin=job.origin,
            )
            return RT.as_published_catalog(entries, entry, replaces=job.replaces)

        return provider

    async def investigate(self) -> Any:
        snap = self.job.snapshot
        try:
            surface = SourceSurface(snap.source_surface)
        except ValueError:
            surface = SourceSurface.AUTOMATED_SCAN
        return await self.pipeline.investigate_cluster(
            copy.deepcopy(snap.cluster), surface, self.prefs,
            force=True, query_source=self.source, investigation_priority="background",
        )

    async def aclose(self) -> None:
        try:
            self.es.docs.clear()
            self.es.alias_to_index.clear()
            self.event_bus.clear()
        except Exception as exc:  # noqa: BLE001 - teardown never masks a result
            logger.warning("runbook trial stack purge degraded: %s", exc)


# --------------------------------------------------------------------------- #
# The service
# --------------------------------------------------------------------------- #
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _with_mode(prefs: Any, mode: str) -> Any:
    """``prefs`` with ``investigator_logs.mode`` set to ``mode`` (a copy; the live prefs are
    never changed)."""
    logs = getattr(prefs, "investigator_logs", None)
    if logs is None or mode not in ("v1", "v2") or getattr(logs, "mode", None) == mode:
        return prefs
    return prefs.model_copy(update={"investigator_logs": logs.model_copy(update={"mode": mode})})


def _trial_timeout(prefs: Any) -> float:
    """The worker's give-up bound before slack: the arm's ``investigation_caps().timeout_seconds``."""
    reader = getattr(prefs, "investigation_caps", None)
    caps = reader() if callable(reader) else getattr(prefs, "caps", None)
    return float(getattr(caps, "timeout_seconds", 120) or 120)


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _day(moment: datetime, prefs: Any) -> str:
    from .auto_close_review import operator_day, operator_zone

    return operator_day(moment, operator_zone(prefs))


def _settings(prefs: Any) -> Any:
    runbooks = getattr(prefs, "runbooks", None)
    return getattr(runbooks, "trial", None)


def _trials_enabled(prefs: Any) -> bool:
    runbooks = getattr(prefs, "runbooks", None)
    trial = _settings(prefs)
    return bool(
        runbooks is not None and getattr(runbooks, "enabled", True)
        and getattr(runbooks, "investigator_guidance", True)
        and trial is not None and getattr(trial, "enabled", True)
    )


def mode_trials_enabled(prefs: Any) -> bool:
    """Round 20 (LOGS SPEC 5.9): the mode comparison pauses only with
    ``runbooks.trial.enabled`` off (it needs no runbook, so the runbook switches do not
    apply to it)."""
    trial = _settings(prefs)
    return bool(trial is not None and getattr(trial, "enabled", True))


@dataclass
class _Candidate:
    trial: RunbookTrialMeta
    definition: Any
    replaces: str | None
    origin: str
    tier: int | None
    #: Round 20 (LOGS SPEC 5.9): a skip decided before the sampling rules (the mode
    #: comparison's ``investigator_mode``).
    skip: str | None = None


class TrialShadowService:
    """The pipeline's ``trial_shadow`` hook and the worker of separate investigations
    for one environment (the real stack, or the Demo stack).

    Calling the service with a :class:`TrialSnapshot` never blocks or raises into the
    live path: it spawns one tracked task (``state.spawn_mutation_task``) that decides
    the sample, writes the pending record, runs the separate investigation (one at a
    time in the process) and records the result. :meth:`cancel_all` (a cases or factory
    reset) cancels every such task and drops their writes (critique 18);
    :meth:`sweep_lost` marks the records a restart lost."""

    def __init__(self, env: TrialEnv) -> None:
        self.env = env
        self._tasks: set[asyncio.Task[Any]] = set()
        self._run_lock = asyncio.Lock()
        #: Serialises deciding a sample, from reading the day's counts to writing the
        #: pending record, so the caps and the queue bound hold when several live runs
        #: finish together (no model work happens under it).
        self._decide_lock = asyncio.Lock()
        self._generation = 0
        self._pending = 0
        self._idle_until = 0.0

    # -- the hook ------------------------------------------------------------- #
    def wants_snapshot(self) -> bool:
        """Cheap: False while this environment is not the active one, or while the
        store recently answered that no trial runs (re-read every
        :data:`IDLE_RECHECK_S`), so a live run builds no snapshot then."""
        try:
            if not self.env.current():
                return False
        except Exception:  # noqa: BLE001
            return False
        return time.monotonic() >= self._idle_until

    def note_trials_changed(self) -> None:
        """A trial started or ended (the routes call this): read the store again."""
        self._idle_until = 0.0

    def __call__(self, snapshot: TrialSnapshot) -> None:
        coro = self.consider(snapshot)
        try:
            task = self.env.spawn(coro, name=f"runbook-trial:{snapshot.case_id[:40]}")
        except Exception as exc:  # noqa: BLE001 - a closed mutation fence (a reset)
            coro.close()
            logger.info("runbook trial sampling skipped for %s: %s", snapshot.case_id[:80], exc)
            return
        if isinstance(task, asyncio.Task):
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)

    async def cancel_all(self) -> int:
        """Cancel every queued and running separate investigation and drop their
        writes (a cases or factory reset clears the trial store right after). Returns
        how many tasks were cancelled."""
        self._generation += 1
        self._idle_until = 0.0
        tasks = [t for t in self._tasks if not t.done()]
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._pending = 0
        return len(tasks)

    async def drain(self) -> None:
        """Wait for every task this service started (tests and shutdown)."""
        while True:
            tasks = [t for t in self._tasks if not t.done()]
            if not tasks:
                return
            await asyncio.gather(*tasks, return_exceptions=True)

    def _live(self, generation: int) -> bool:
        try:
            return generation == self._generation and bool(self.env.current())
        except Exception:  # noqa: BLE001
            return False

    def _reset_since(self, generation: int) -> bool:
        """A cases or factory reset ran since ``generation`` (the store is being
        cleared), or this is the Demo service and its Demo stack is no longer the active
        one (its store is discarded with it): the work is dropped, never recorded."""
        if generation != self._generation:
            return True
        if self.env.demo:
            try:
                return not bool(self.env.current())
            except Exception:  # noqa: BLE001
                return True
        return False

    # -- deciding the sample ---------------------------------------------------- #
    async def consider(self, snapshot: TrialSnapshot) -> RunbookTrialRecord | None:
        """Decide whether one active trial samples this live run and, when one does,
        record it and run its separate investigation. Never raises (logged)."""
        from ..agents.pipeline import detach_run_context

        detach_run_context()
        generation = self._generation
        try:
            if not self._live(generation):
                return None
            store = self.env.store()
            trials = await store.active_trials()
            if not trials:
                self._idle_until = time.monotonic() + IDLE_RECHECK_S
                return None
            async with self._decide_lock:
                job = await self._decide(store, trials, snapshot, generation)
            if job is None:
                return None
            return await self._run(store, job)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - a trial never affects the case path
            logger.warning("runbook trial work for %s failed: %s", snapshot.case_id[:80], exc)
            return None

    def _live_prefs(self, snapshot: TrialSnapshot) -> Any:
        """The live settings now (Round 20: the mode comparison's end reads them), else the
        live run's own."""
        reader = getattr(self.env, "prefs", None)
        if reader is not None:
            try:
                prefs = reader()
                if prefs is not None:
                    return prefs
            except Exception:  # noqa: BLE001 - the snapshot's settings stand in
                pass
        return snapshot.prefs

    async def _candidates(self, trials: Iterable[RunbookTrialMeta], snapshot: TrialSnapshot) -> list[_Candidate]:
        """Every active trial whose version would be this case's investigator runbook,
        each with its tier. A trial whose version is no longer in review with the pinned
        hash ends here (the self-healing end on read)."""
        from .runbook_catalog import stored_hash
        from .runbook_match import case_facts_from_cluster

        library = self.env.library()
        catalog = await self.env.catalog()
        entries = tuple(getattr(catalog, "matchable", catalog) or ())
        facts = case_facts_from_cluster(
            snapshot.cluster, severity=snapshot.severity, source_types=dict(snapshot.source_types),
        )
        if snapshot.selection_tags is not None:
            from dataclasses import replace as dc_replace

            from ..agents.investigator import _known_tags

            # Exactly as the live selection read them (``select_investigator_runbook``).
            facts = dc_replace(facts, tags=_known_tags(snapshot.selection_tags))
        fallback = bool(getattr(getattr(snapshot.prefs, "runbooks", None), "fallback", True))
        # Round 21 (R21-RBS 5.8): the live method ends a runbook trial recorded under another
        # (the read-time backstop; never in the Demo, whose synthetic trial no method ends), and
        # the population follows the snapshot's method on the cluster's selection facts.
        from .runbook_select import context_from_prefs, selection_input_from_cluster

        live_method = None if self.env.demo else context_from_prefs(self._live_prefs(snapshot)).effective_method
        context = context_from_prefs(snapshot.prefs)
        selection_inputs = None
        if context.effective_method != "rules":
            try:
                # The facts the live selection read (the pipeline's ``_selection_read``): the
                # live case carries this run's extraction, or the stored facts when the
                # cluster had no member events (review RBS-A8).
                from ..models import CaseSelectionFacts

                live_facts = getattr(snapshot.live_case, "selection_facts", None)
                read_facts = (live_facts.model_copy(update={"ai_choice": None, "guidance": None}, deep=True)
                              if isinstance(live_facts, CaseSelectionFacts) else None)
                selection_inputs = selection_input_from_cluster(
                    snapshot.cluster, snapshot.prefs, severity=snapshot.severity,
                    source_types=dict(snapshot.source_types),
                    tags=list(snapshot.selection_tags) if snapshot.selection_tags is not None else None,
                    selection_facts=read_facts,
                )
            except Exception:  # noqa: BLE001 - facts alone, as Rules reads them
                selection_inputs = None
        out: list[_Candidate] = []
        for trial in trials:
            if MT.is_mode_trial(trial):
                # Round 20 (LOGS SPEC 5.9): handled before the library read and the
                # self-healing end on read. The comparison ends once the live settings read
                # v2; otherwise it is a candidate for every live run, ranked after every
                # runbook trial, and a live run that did not run in v1 is a skip.
                live_prefs = self._live_prefs(snapshot)
                if MT.should_end(trial, live_prefs):
                    await MT.end_if_mode_changed(self.env.store(), trial, live_prefs, at=_iso(_now()), env=self.env)
                    continue
                skip = None if str(getattr(snapshot, "investigator_mode", "v1") or "v1") == "v1" \
                    else MT.SKIP_INVESTIGATOR_MODE
                out.append(_Candidate(trial=trial, definition=None, replaces=None, origin="operator",
                                      tier=MT.MODE_TRIAL_TIER, skip=skip))
                continue
            try:
                record = await library.get(trial.runbook_id)
            except Exception:  # noqa: BLE001 - a runbook that cannot be read samples nothing
                continue
            doc = getattr(record, "runbook", None)
            in_review = getattr(doc, "in_review", None) if doc is not None else None
            live = getattr(doc, "live", None) if doc is not None else None
            ended = RT.end_on_read(
                trial,
                in_review_version=getattr(in_review, "version", None),
                in_review_hash=stored_hash(in_review) if in_review is not None else None,
                live_version=getattr(live, "version", None),
                live_hash=stored_hash(live) if live is not None else None,
                at=_iso(_now()),
                selection_method=live_method,
            )
            if ended is not None:
                try:
                    await self.env.store().end(trial.runbook_id, ended)
                except Exception as exc:  # noqa: BLE001
                    logger.info("runbook trial self-healing end skipped: %s", exc)
                continue
            if in_review is None:
                continue
            entry = RT.trial_matchable(trial.runbook_id, trial.version, in_review.definition,
                                       started_at=trial.started_at, origin=getattr(doc, "origin", "operator"))
            as_published = RT.as_published_catalog(entries, entry, replaces=getattr(doc, "replaces", None))
            population = RT.population_match(facts, as_published, runbook_id=trial.runbook_id,
                                             version=trial.version, fallback=fallback,
                                             selection=context if selection_inputs is not None else None,
                                             inputs=selection_inputs)
            if population.in_population:
                out.append(_Candidate(trial=trial, definition=in_review.definition,
                                      replaces=getattr(doc, "replaces", None),
                                      origin=getattr(doc, "origin", "operator"), tier=population.tier))
        # The trial whose version ranks first wins the case (one separate investigation
        # per live case): the strongest match, then the trial started first.
        out.sort(key=lambda c: (-(c.tier or 0), c.trial.started_at or "", c.trial.trial_id))
        return out

    async def _decide(self, store: Any, trials: list[RunbookTrialMeta], snapshot: TrialSnapshot,
                      generation: int) -> ShadowJob | None:
        candidates = await self._candidates(trials, snapshot)
        if not candidates:
            return None
        now = _now()
        prefs = snapshot.prefs
        settings = _settings(prefs)
        day = _day(now, prefs)
        yesterday = _day(now - timedelta(days=1), prefs)
        day_doc = await store.load_day(day)
        y_doc = await store.load_day(yesterday)
        enabled = _trials_enabled(prefs)
        spend_reason: str | None = None
        guard = TrialSpendGuard(budget_gate=None if self.env.demo else self.env.budget_gate(), settings=settings)
        if not self.env.demo:
            spend_reason = await guard.block_reason(0.0)
        global_cap = int(getattr(settings, "max_shadow_runs_per_day", 100) or 100)
        decisions: dict[str, RT.SampleDecision] = {}
        winner: _Candidate | None = None
        identical_case = RT.identical_by_construction(snapshot.consultation_path)
        for cand in candidates:
            trial = cand.trial
            started_day = _day(RT._parse(trial.started_at) or now, prefs)  # noqa: SLF001
            matched_yesterday = None if started_day >= day else y_doc.population(trial.trial_id)
            rate = RT.sample_rate_for(trial.settings, matched_yesterday)
            shadows_today = int((day_doc.trials.get(trial.trial_id) or {}).get("shadows", 0) or 0)
            records_full = await store.records_full(trial.trial_id)
            if cand.skip:
                decisions[trial.trial_id] = RT.SampleDecision(
                    sampled=False, reason=cand.skip, score=RT.trial_score(trial.trial_id, snapshot.case_id), rate=rate)
                if records_full and trial.phase == "collecting":
                    await self._mark_complete(store, trial)
                continue
            decision = RT.sample_decision(
                trial=trial, case_id=snapshot.case_id, now=now,
                trials_enabled=mode_trials_enabled(prefs) if MT.is_mode_trial(trial) else enabled,
                first_investigation=snapshot.first_investigation, live_eligible=snapshot.live_eligible,
                # Rank order: a later trial loses the case only to one that sampled it.
                in_population=True, already_recorded=False, other_trial_won=winner is not None,
                records_full=records_full, rate=rate, trial_today=shadows_today,
                global_today=int(day_doc.shadows), global_cap=global_cap,
                spend_block=spend_reason, queue_full=self._pending >= RT.SHADOW_QUEUE_MAX,
            )
            if (not decision.sampled and identical_case and decision.reason in ("cap_trial", "cap_global",
                                                                                 "spend_cap", "headroom",
                                                                                 "queue_full")):
                # A pair the runbook could not change costs nothing, needs no separate
                # investigation and is never written as a record (only counted), so
                # the caps, the spend rules and the queue never apply to it.
                decision = RT.SampleDecision(sampled=True, reason="sampled", score=decision.score, rate=rate)
            if (decision.sampled and not identical_case
                    and await self._already_recorded(store, trial.trial_id, snapshot.case_id)):
                decision = RT.SampleDecision(sampled=False, reason="already_recorded",
                                             score=decision.score, rate=rate)
            decisions[trial.trial_id] = decision
            if decision.sampled and winner is None:
                winner = cand
            if records_full and trial.phase == "collecting":
                await self._mark_complete(store, trial)

        if not self._live(generation):
            return None
        identical = winner is not None and identical_case

        def change_day(doc: Any) -> Any:
            for cand in candidates:
                entry = doc.trial(cand.trial.trial_id)
                entry["population"] = int(entry.get("population", 0)) + 1
                decision = decisions[cand.trial.trial_id]
                if decision.sampled:
                    entry["sampled"] = int(entry.get("sampled", 0)) + 1
                    if identical:
                        entry["identical"] = int(entry.get("identical", 0) or 0) + 1
                    else:
                        entry["shadows"] = int(entry.get("shadows", 0) or 0) + 1
                else:
                    skipped = entry.setdefault("skipped", {})
                    skipped[decision.reason] = int(skipped.get(decision.reason, 0)) + 1
                    if decision.reason == "cap_trial":
                        entry["cap_reached"] = True
            if winner is not None and not identical:
                doc.shadows = int(doc.shadows) + 1
            return doc

        await store.update_day(day, change_day)
        for cand in candidates:
            decision = decisions[cand.trial.trial_id]
            first_cap = decision.reason == "cap_trial" and not bool(
                (day_doc.trials.get(cand.trial.trial_id) or {}).get("cap_reached"))
            same = identical and winner is not None and cand.trial.trial_id == winner.trial.trial_id
            await store.update_current(cand.trial.runbook_id, cand.trial.trial_id,
                                       lambda meta, d=decision, cap=first_cap, i=same: _count(meta, d, cap,
                                                                                              identical=i))
        if winner is None or identical:
            # An identical pair is counted above and never written as a record, so it
            # can neither fill the record bound nor end a trial's sampling.
            return None
        return await self._write_pending(store, winner, decisions[winner.trial.trial_id], snapshot, generation,
                                         now=now, day=day)

    async def _already_recorded(self, store: Any, trial_id: str, case_id: str) -> bool:
        try:
            return any(r.case_id == case_id for r in await store.records(trial_id))
        except Exception:  # noqa: BLE001 - an unreadable page samples nothing more
            return True

    async def _write_pending(self, store: Any, cand: _Candidate, decision: RT.SampleDecision,
                             snapshot: TrialSnapshot, generation: int, *, now: datetime,
                             day: str) -> ShadowJob | None:
        live = snapshot.live_case
        incumbent = snapshot.incumbent
        record = RunbookTrialRecord(
            record_id=RT.new_record_id(), trial_id=cand.trial.trial_id, case_id=snapshot.case_id,
            case_number=str(snapshot.case_number or "")[:RT.TRIAL_CASE_NUMBER_MAX_CHARS], sampled_at=_iso(now),
            day=day, rate=float(decision.rate), score=float(decision.score),
            rule=_rule_of(live)[:256], tier=cand.tier,
            severity=(str(snapshot.severity)[:RT.TRIAL_SEVERITY_MAX_CHARS] or None) if snapshot.severity else None,
            source_id=str(getattr(live, "source_id", None) or "")[:RT.TRIAL_SOURCE_ID_MAX_CHARS] or None,
            entity_kind=_entity_kind(live),
            incumbent=(RunbookTrialIncumbent(
                runbook_id=str(incumbent.get("runbook_id") or ""), version=incumbent.get("version"),
                status=str(incumbent.get("status") or ""),
            ) if incumbent and incumbent.get("runbook_id") else None),
            live=_live_arm(snapshot),
            shadow=RunbookTrialShadowArm(status="pending"),
        )
        if not self._live(generation):
            return None
        page = await store.append_record(record)
        if page is None:
            await self._mark_complete(store, cand.trial)
            return None
        await store.update_current(cand.trial.runbook_id, cand.trial.trial_id, _count_recorded)
        self._pending += 1
        return ShadowJob(snapshot=snapshot, trial=cand.trial, record_id=record.record_id,
                         definition=cand.definition, replaces=cand.replaces, origin=cand.origin,
                         generation=generation, page=page)

    async def _mark_complete(self, store: Any, trial: RunbookTrialMeta) -> None:
        def change(meta: RunbookTrialMeta) -> RunbookTrialMeta | None:
            if meta.phase != "collecting":
                return None
            return meta.model_copy(update={"phase": "complete"})

        try:
            saved = await store.update_current(trial.runbook_id, trial.trial_id, change)
        except Exception as exc:  # noqa: BLE001
            logger.info("runbook trial completion not recorded: %s", exc)
            return
        if saved is not None:
            await notify_complete(self.env, saved)

    # -- running a separate investigation --------------------------------------- #
    async def _run(self, store: Any, job: ShadowJob) -> RunbookTrialRecord | None:
        try:
            async with self._run_lock:
                if self._reset_since(job.generation):
                    return None
                if not self._live(job.generation):
                    # Demo Mode turned on while the case waited: real trials pause, so
                    # it is left out under a stated reason instead of staying pending.
                    return await self._finish(store, job, shadow=None, excluded="demo_paused",
                                              calls=0, tokens=0, cost=0.0)
                return await self._run_one(store, job)
        finally:
            self._pending = max(0, self._pending - 1)

    async def _run_one(self, store: Any, job: ShadowJob) -> RunbookTrialRecord | None:
        current = await store.current(job.trial.runbook_id)
        if current is None or current.trial_id != job.trial.trial_id or current.phase == "ended":
            return await self._finish(store, job, shadow=None, excluded="trial_ended", calls=0, tokens=0, cost=0.0)
        if MT.is_mode_trial(job.trial):
            # Round 20 (LOGS SPEC 5.9): the separate investigation gets the live run's own
            # guidance version, or the pair is excluded (it could not isolate the mode).
            try:
                job.guidance = await MT.resolve_incumbent(
                    catalog=await self.env.catalog(), library=self.env.library(), incumbent=job.snapshot.incumbent)
            except Exception as exc:  # noqa: BLE001 - GuidanceUnavailable and any read failure
                logger.info("investigator log comparison guidance not read: %s", exc)
                return await self._finish(store, job, shadow=None, excluded=MT.EXCLUDED_GUIDANCE,
                                          calls=0, tokens=0, cost=0.0)
        settings = _settings(job.snapshot.prefs)
        guard = None if self.env.demo else TrialSpendGuard(budget_gate=self.env.budget_gate(), settings=settings)
        mirror = UsageStore(InMemoryESClient())
        usage = DualUsageStore(self.env.usage(), mirror, job.record_id, surface=RUNBOOK_TRIAL_LEDGER_SURFACE)
        gateway = self.env.gateway_factory(usage, guard, self.env.budget_gate() if not self.env.demo else None)
        stack = TrialStack(env=self.env, job=job, gateway=gateway)
        started = time.monotonic()
        case = None
        crashed = False
        # Round 20 (LOGS-D14): the arm's own time cap (a v2 arm is not abandoned at v1's time).
        timeout = _trial_timeout(stack.prefs)
        try:
            case = await asyncio.wait_for(stack.investigate(), timeout=timeout + TIMEOUT_SLACK_S)
        except asyncio.CancelledError:
            raise
        except asyncio.TimeoutError:
            stack.audit.observed.timed_out = True
        except Exception as exc:  # noqa: BLE001 - recorded as failed, never raised into anything
            logger.warning("runbook trial separate investigation failed: %s", exc)
            crashed = True
        finally:
            await stack.aclose()
        seconds = round(time.monotonic() - started, 3)
        try:
            summary = await mirror.summary(window_hours=24 * 30)
        except Exception:  # noqa: BLE001
            summary = {}
        cost = float(summary.get("total_cost", 0.0) or 0.0)
        tokens = int(summary.get("total_tokens", 0) or 0)
        calls = int(summary.get("call_count", 0) or 0)
        try:
            usage_rows = list(await mirror.records(limit=1000))
        except Exception:  # noqa: BLE001 - the spend breakdown degrades alone
            usage_rows = []
        if self._reset_since(job.generation):
            return None
        obs = stack.audit.observed
        status, excluded = classify(
            case=case, crashed=crashed, observed=obs, gateway_errors=getattr(gateway, "errors", []),
            guard_tripped=(guard.tripped if guard is not None else None), trial=job.trial,
            guidance=job.guidance,
        )
        if not self._live(job.generation):
            # Demo Mode turned on while it ran: the result is left out, and the summary
            # row still carries its spend (#2), so no model call goes unaudited.
            excluded = "demo_paused"
        verdict = _verdict(case) if case is not None else None
        shadow = RunbookTrialShadowArm(
            status=status,  # type: ignore[arg-type]
            shadow_case_id=str(getattr(case, "case_id", "") or "") or None,
            verdict=verdict,
            confidence=float(getattr(case, "confidence", 0.0) or 0.0) if case is not None else 0.0,
            risk_score=float(getattr(case, "risk_score", 0.0) or 0.0) if case is not None else 0.0,
            action=(offline_action(getattr(case, "verdict", None), getattr(case, "confidence", 0.0),
                                   getattr(case, "risk_score", 0.0), job.snapshot.prefs)
                    if case is not None and status == "ok" else None),
            cost_usd=round(cost, 6), calls=RT.clamp_count(calls),
            tokens=RT.clamp_count(tokens, RT.TRIAL_TOKENS_MAX), seconds=seconds,
            runbook_consulted=obs.runbook_consulted,
            consultation_path=(str(obs.consultation_path)[:RT.TRIAL_PATH_MAX_CHARS] if obs.consultation_path else None),
            retrieval_observation_status=(
                str(getattr(case, "retrieval_observation_status", "") or "") or None if case is not None else None
            ),
            tools=RT.clamp_tools(obs.tools) or {},
        )
        return await self._finish(store, job, shadow=shadow, excluded=excluded, calls=calls, tokens=tokens,
                                  cost=cost, usage_rows=usage_rows)

    async def _finish(self, store: Any, job: ShadowJob, *, shadow: RunbookTrialShadowArm | None,
                      excluded: str | None, calls: int, tokens: int, cost: float,
                      usage_rows: Sequence[Mapping[str, Any]] = ()) -> RunbookTrialRecord | None:
        """Audit the separate investigation (#2), then make its result visible on the
        record, run the Lookup dry run and ask for a blind review when the arms
        disagree on a case the live path closed."""
        snap = job.snapshot
        settings = job.trial.settings
        outcome = "excluded" if excluded else ("failed" if shadow is not None and shadow.status in (
            "failed", "timeout", "budget", "kill_switch") else "recorded")
        reason = excluded or (shadow.status if shadow is not None and outcome == "failed" else None)
        audit = self.env.audit()
        try:
            await audit.record(
                action_type=ActionType.RUNBOOK, surface=RUNBOOK_TRIAL_LEDGER_SURFACE,
                actor=RUNBOOK_TRIAL_ACTOR, actor_type="agent", action="runbook.trial_shadow_run",
                outcome="success" if outcome == "recorded" else ("partial" if outcome == "excluded" else "failure"),
                case_id=None,
                target=trial_target(job.trial),
                tool_input=RT.trial_shadow_fields(
                    trial_id=job.trial.trial_id, version=job.trial.version, record_id=job.record_id,
                    case_ref=snap.case_number or job.record_id, outcome=outcome, reason=reason,
                ),
                result_summary=RT.trial_shadow_summary(record_id=job.record_id, outcome=outcome, calls=calls,
                                                       tokens=tokens, cost_usd=cost),
            )
        except Exception as exc:  # noqa: BLE001 - best effort, like every agent audit row
            logger.warning("runbook trial summary row not written: %s", exc)
        lookups = None
        step_statuses: dict[str, str] = {}
        if (shadow is not None and excluded is None and shadow.status == "ok" and settings.lookup_dry_run
                and live_action(snap.live_case) != "close"):
            lookups, step_statuses = await self._lookup_dry_run(job)
        # Round 19: the live arm's calls, tokens and tool kinds, read once the ledger and
        # the audit have settled (after the separate investigation).
        live_calls, live_tokens = await self._live_usage(snap)
        live_tools = await self._live_tools(snap)
        review_id = None
        if (shadow is not None and excluded is None and shadow.status == "ok" and settings.disagreement_review
                and live_action(snap.live_case) == "close" and shadow.action and shadow.action != "close"):
            review_id = await self._request_review(job)

        def change(record: RunbookTrialRecord) -> RunbookTrialRecord:
            update: dict[str, Any] = {
                "live": record.live.model_copy(update={
                    "calls": live_calls, "tokens": live_tokens, "tools": live_tools,
                }),
            }
            if shadow is not None:
                update["shadow"] = shadow
            else:
                update["shadow"] = record.shadow.model_copy(update={"status": "failed"})
            if excluded:
                update["excluded"] = True
                update["exclusion_reason"] = excluded
            if lookups is not None:
                update["lookups"] = lookups
            if review_id:
                update["review_id"] = review_id
            return record.model_copy(update=update)

        saved = await store.update_record(job.trial.trial_id, job.record_id, change, page_hint=job.page)
        spend = _spend_update(cost=cost, usage_rows=usage_rows, step_statuses=step_statuses,
                              definition=job.definition)
        await store.update_current(
            job.trial.runbook_id, job.trial.trial_id,
            lambda meta, r=excluded: _count_spend(_count_excluded(meta, r) if r else meta, spend),
        )
        await self._refresh_reading(store, job.trial, snap.prefs)
        if review_id:
            day = _day(_now(), snap.prefs)

            def bump(doc: Any) -> Any:
                doc.reviews = int(doc.reviews) + 1
                return doc

            await store.update_day(day, bump)
        if await store.records_full(job.trial.trial_id):
            await self._mark_complete(store, job.trial)
        return saved

    async def _refresh_reading(self, store: Any, trial: RunbookTrialMeta, prefs: Any) -> None:
        """Store the paired count and the reading on the running trial when a record got
        its result, so the library row and the governance strip show them without anyone
        opening the Trial view first. Never raises (the view still computes them)."""
        from . import runbook_trial_stats as stats

        try:
            now = _now()
            records = await store.records(trial.trial_id)
            expiry = int(getattr(getattr(prefs, "auto_close_review", None), "expiry_days", 7) or 7)
            labels = await read_labels(self.env.cases(), self.env.review_store(), [r.case_id for r in records],
                                       now=now, expiry_days=expiry)
            current = await store.current(trial.runbook_id)
            if current is None or current.trial_id != trial.trial_id or current.phase == "ended":
                return
            if not stats.labels_complete(labels):
                # Labels read while the cases or the review ledger could not be read: a
                # reading built on them is never stored; the next refresh or the Trial
                # view computes it.
                return
            figures = stats.figures(current, records, labels, now=now, include_cost=False)
            reading = figures.reading.reading
            paired = int(figures.disagreements.paired)
            await record_day_snapshot(store, current, figures, now=now, day=_day(now, prefs))
            if reading == current.last_reading and paired == current.last_paired:
                return

            def change(meta: RunbookTrialMeta) -> RunbookTrialMeta:
                return meta.model_copy(update={"last_reading": reading, "last_paired": paired,
                                               "reading_at": _iso(now)})

            await store.update_current(trial.runbook_id, trial.trial_id, change)
        except Exception as exc:  # noqa: BLE001 - the view still computes the reading
            logger.info("runbook trial reading not refreshed: %s", exc)

    async def _lookup_dry_run(self, job: ShadowJob) -> tuple[RunbookTrialLookupCounts | None, dict[str, str]]:
        """The trial version's ``on_attach`` lookups, run read-only on a sampled case the
        live path sent to a person, keeping counts by status only (never results, #7,
        #9), and (Round 19) each step id's status. No model call."""
        runner = self.env.lookup
        if runner is None:
            return None, {}
        # ``phases`` are plain phase ids; the steps sit in one ordered list.
        steps = [s for s in (getattr(job.definition, "steps", None) or [])
                 if getattr(s, "kind", "") == "lookup" and getattr(s, "lookup", None) is not None
                 and getattr(s.lookup, "run", "") == "on_attach"]
        if not steps:
            return None, {}
        counts = RunbookTrialLookupCounts()
        statuses: dict[str, str] = {}
        events = list(getattr(job.snapshot.cluster, "member_events", None) or [])
        for step in steps:
            if not self._live(job.generation):
                return None, {}
            rows: int | None = None
            try:
                result = await runner(job.snapshot.live_case, step.lookup, events)
                status = str(getattr(result, "status", "error") or "error")
                count = getattr(result, "count", None)
                rows = int(count) if isinstance(count, int) else None
            except Exception:  # noqa: BLE001 - a dry run never fails the record
                status = "error"
            if status not in ("ok", "empty", "partial", "error", "not_applicable"):
                status = "error"
            setattr(counts, status, getattr(counts, status) + 1)
            statuses[str(getattr(step, "id", "") or "")] = status
            await self._lookup_row(job, step.lookup, status=status, rows=rows)
        return counts, statuses

    async def _live_usage(self, snap: TrialSnapshot) -> tuple[int | None, int | None]:
        """The live run's model calls and tokens (SPEC 4.6.2, deviation D-b): the ledger
        has no run id, so the case's rows on the live run's surface, of the pipeline
        roles, inside the run's time window stand in, reconciled with the run's recorded
        cost; ``(None, None)`` ("not recorded") when they do not add up or the ledger
        cannot be read."""
        try:
            rows = await self.env.usage().records_for_case(snap.case_id, 500)
        except Exception:  # noqa: BLE001 - not recorded, never guessed
            return None, None
        return live_usage_join(rows, surface=snap.source_surface, started_at=snap.started_at,
                               seconds=snap.seconds, cost_usd=snap.cost_usd)

    async def _live_tools(self, snap: TrialSnapshot) -> dict[str, int] | None:
        """The live run's tool calls by kind, from its audit rows (``run_id``), or None
        without a run id or a row read."""
        if not snap.run_id:
            return None
        try:
            rows = await self.env.audit().records_for_case(snap.case_id)
        except Exception:  # noqa: BLE001
            return None
        if not rows:
            return None
        counts: dict[str, int] = {}
        for row in rows:
            if not isinstance(row, Mapping) or row.get("run_id") != snap.run_id:
                continue
            kind = getattr(row.get("action_type"), "value", row.get("action_type"))
            if kind != ActionType.TOOL_CALL.value:
                continue
            name = RT.tool_kind(row.get("tool_name"))
            counts[name] = counts.get(name, 0) + 1
        return RT.clamp_tools(counts) or {}

    async def _lookup_row(self, job: ShadowJob, template: Any, *, status: str, rows: int | None) -> None:
        """One durable ``runbook.trial_shadow_step`` row per dry-run lookup on the real
        append-only audit (#2): the dry run reads production logs, cases and enrichment,
        so each read leaves a trace. Ids, the tool, a hash of the publisher's template,
        the status and the row count; never the bound parameters or the results (#9),
        and never the live case."""
        tool = str(getattr(template, "tool", "") or "lookup")[:48]
        try:
            template_ref = template.model_dump(mode="json") if hasattr(template, "model_dump") else template
        except Exception:  # noqa: BLE001
            template_ref = tool
        try:
            await self.env.audit().record(
                action_type=ActionType.TOOL_CALL, surface=RUNBOOK_TRIAL_LEDGER_SURFACE,
                actor=RUNBOOK_TRIAL_ACTOR, actor_type="agent", action="runbook.trial_shadow_step",
                outcome="success" if status in ("ok", "empty", "not_applicable") else (
                    "partial" if status == "partial" else "failure"),
                case_id=None, tool_name=f"lookup:{tool}",
                target=trial_target(job.trial),
                tool_input={
                    "trial_id": job.trial.trial_id, "dry_run": True,
                    **RT.trial_step_fields(record_id=job.record_id, tool=f"lookup:{tool}", query=template_ref,
                                           status=status, rows=rows),
                },
                result_summary=(f"runbook trial lookup dry run record={job.record_id} tool={tool} "
                                f"status={status} rows={rows if rows is not None else 'none'}"),
            )
        except Exception as exc:  # noqa: BLE001 - best effort, like every agent audit row
            logger.warning("runbook trial lookup row not written: %s", exc)

    async def _request_review(self, job: ShadowJob) -> str | None:
        """A blind review request through the auto-close review queue for a case the
        live path closed and the trial would not have (critiques 6 and 7): the case is
        read again (a person may have reopened it) and never written."""
        from .auto_close_review import request_trial_review

        try:
            case = await self.env.cases().get(job.snapshot.case_id)
        except Exception:  # noqa: BLE001
            case = None
        if case is None:
            return None
        cap = int(getattr(_settings(job.snapshot.prefs), "max_disagreement_reviews_per_day", 5) or 0)
        return await request_trial_review(
            store=self.env.review_store(), audit=self.env.audit(), bus=self.env.bus(), case=case,
            prefs=job.snapshot.prefs, cap=cap,
        )

    # -- restart ---------------------------------------------------------------- #
    async def sweep_lost(self) -> int:
        """At startup: every record still waiting for its separate investigation is
        excluded as ``lost_on_restart`` (the queue is process-local; a lost record is
        counted, never silently dropped). Returns how many."""
        total = 0
        try:
            store = self.env.store()
            for trial in await store.active_trials():
                marked = await store.sweep_pending(trial.trial_id, reason="lost_on_restart")
                if marked:
                    total += marked
                    await store.update_current(
                        trial.runbook_id, trial.trial_id,
                        lambda meta, n=marked: _count_excluded(meta, "lost_on_restart", n),
                    )
        except Exception as exc:  # noqa: BLE001 - startup never fails on this
            logger.warning("runbook trial restart sweep skipped: %s", exc)
        return total


# --------------------------------------------------------------------------- #
# People's labels, read now
# --------------------------------------------------------------------------- #
async def read_labels(cases_store: Any, review_store: Any, case_ids: Iterable[str], *, now: datetime,
                      expiry_days: int) -> dict[str, Any]:
    """People's labels for the trial's cases, read now (a later or corrected
    classification counts): one bounded bulk case read in chunks of 500, and each case's
    auto-close review state from the review ledger. A case the store does not hold stays
    absent. A case whose chunk could not be read is not absent: its label is unknown
    (``stats.CaseLabel(review=stats.REVIEW_UNKNOWN)``: open as far as anyone can tell, so
    blinded and waiting). When the ledger cannot be read, every review state is
    ``stats.REVIEW_UNKNOWN``, never "no review": a closed, unclassified case may have a
    blind review pending, so it stays blinded and waiting (review finding F2). Either
    way ``stats.labels_complete`` says the labels are incomplete, so no reading is built
    or stored on them. Shared by the trial view and the reading refresh."""
    from . import runbook_trial_stats as stats

    ids = list(dict.fromkeys(cid for cid in case_ids if cid))
    if not ids:
        return {}
    cases: dict[str, Any] = {}
    unread: set[str] = set()
    for start in range(0, len(ids), 500):
        chunk = ids[start:start + 500]
        try:
            cases.update(await cases_store.get_many(chunk))
        except Exception as exc:  # noqa: BLE001 - unread cases read as unknown, never as absent
            logger.warning("runbook trial case labels not read: %s", exc)
            unread.update(chunk)
    ledger = None
    ledger_unread = False
    try:
        ledger = await review_store.load() if review_store is not None else None
    except Exception as exc:  # noqa: BLE001 - review states degrade to unknown, never to none
        logger.warning("runbook trial review states not read: %s", exc)
        ledger, ledger_unread = None, True
    out: dict[str, Any] = {}
    for case_id in ids:
        case = cases.get(case_id)
        if case is None:
            if case_id in unread:
                # Not read, so not known to be absent: a label may exist or arrive.
                out[case_id] = stats.CaseLabel(review=stats.REVIEW_UNKNOWN)
            continue
        review = stats.REVIEW_UNKNOWN if ledger_unread else None
        classification = None
        if ledger is not None:
            entry = ledger.entry_for_case(case_id)
            if entry is not None:
                review = entry.state_at(now, int(expiry_days))
                classification = str(getattr(entry, "classification", "") or "") or None
        out[case_id] = stats.label_from_case(case, review=review, review_classification=classification)
    return out


# --------------------------------------------------------------------------- #
# Pure helpers
# --------------------------------------------------------------------------- #
def classify(*, case: Any, crashed: bool, observed: ShadowObservation, gateway_errors: Sequence[str],
             guard_tripped: str | None, trial: RunbookTrialMeta, guidance: Any = None) -> tuple[str, str | None]:
    """``(shadow status, exclusion reason)`` of one separate investigation, each failure
    mode detected explicitly (critique 17) and never scored as "left for a person". Round 20
    (LOGS SPEC 5.9): for the mode comparison the separate investigation must have selected the
    live run's own guidance (``guidance``, or nothing), else it is ``guidance_unavailable``."""
    if guard_tripped in ("spend_cap", "headroom"):
        return "budget", guard_tripped
    if guard_tripped == "budget" or "budget" in gateway_errors:
        return "budget", None
    if observed.consultation_path == "kill_switch":
        return "kill_switch", None
    if observed.timed_out:
        return "timeout", None
    if crashed or case is None or observed.error_rows or gateway_errors or getattr(case, "error", None):
        return "failed", None
    if MT.is_mode_trial(trial):
        if not MT.guidance_matches(observed.selected_id, observed.selected_version, guidance):
            return "ok", MT.EXCLUDED_GUIDANCE
        return "ok", None
    if (observed.selected_id != trial.runbook_id or observed.selected_version != int(trial.version)
            or not observed.selected_used):
        return "ok", "trial_lost_match"
    return "ok", None


def _verdict(case: Any) -> str | None:
    value = getattr(case, "verdict", None)
    value = getattr(value, "value", value)
    return str(value) if value else None


def _rule_of(case: Any) -> str:
    try:
        from .precedent import case_rule_identity

        return str(case_rule_identity(case) or "")
    except Exception:  # noqa: BLE001
        return ""


def _live_arm(snapshot: TrialSnapshot) -> RunbookTrialLiveArm:
    case = snapshot.live_case
    verdict = getattr(case, "verdict", None)
    status = getattr(getattr(case, "status", None), "value", getattr(case, "status", None))
    return RunbookTrialLiveArm(
        verdict=_verdict(case),
        confidence=float(getattr(case, "confidence", 0.0) or 0.0),
        risk_score=float(getattr(case, "risk_score", 0.0) or 0.0),
        status=str(status or ""),
        action=live_action(case),  # type: ignore[arg-type]
        offline_action=offline_action(verdict, getattr(case, "confidence", 0.0),
                                      getattr(case, "risk_score", 0.0), snapshot.prefs),  # type: ignore[arg-type]
        cost_usd=round(float(snapshot.cost_usd or 0.0), 6),
        seconds=round(float(snapshot.seconds), 3) if snapshot.seconds is not None else None,
        runbook_consulted=snapshot.runbook_consulted,
        consultation_path=snapshot.consultation_path,
    )


def _entity_kind(case: Any) -> str | None:
    entity = getattr(case, "entity", None)
    kind = getattr(getattr(entity, "type", None), "value", getattr(entity, "type", None))
    return str(kind)[:RT.TRIAL_ENTITY_KIND_MAX_CHARS] if kind else None


def _ts(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


#: The slack after the live run's measured duration in which its last ledger row lands.
LIVE_USAGE_SLACK_S = 5.0


def live_usage_join(rows: Iterable[Mapping[str, Any]], *, surface: str, started_at: Any, seconds: float,
                    cost_usd: float) -> tuple[int | None, int | None]:
    """The live run's calls and tokens from one case's ledger rows (pure, SPEC 4.6.2):
    rows on ``surface``, of the pipeline roles, with ``ts`` in ``[started_at,
    started_at + seconds + 5 s]``, kept only when their cost adds up to the run's
    recorded ``cost_usd`` (else ``(None, None)``)."""
    start = _ts(started_at)
    if start is None:
        return None, None
    end = start + timedelta(seconds=float(seconds or 0.0) + LIVE_USAGE_SLACK_S)
    calls = tokens = 0
    cost = 0.0
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        if str(row.get("surface") or "") != str(surface or ""):
            continue
        if str(row.get("role") or "") not in CASE_PIPELINE_USAGE_ROLES:
            continue
        moment = _ts(row.get("ts"))
        if moment is None or moment < start or moment > end:
            continue
        calls += 1
        tokens += int(row.get("total_tokens") or 0)
        cost += float(row.get("cost") or 0.0)
    recorded = float(cost_usd or 0.0)
    if abs(cost - recorded) > max(1e-6, 1e-4 * recorded):
        return None, None
    return RT.clamp_count(calls), RT.clamp_count(tokens, RT.TRIAL_TOKENS_MAX)


@dataclass(frozen=True)
class _SpendUpdate:
    cost: float
    models: dict[str, tuple[int, int, float]]
    roles: dict[str, tuple[int, int, float]]
    #: Counter key (a step id, or ``other``) to the statuses to add.
    steps: dict[str, list[str]]


def _spend_update(*, cost: float, usage_rows: Sequence[Mapping[str, Any]], step_statuses: Mapping[str, str],
                  definition: Any) -> _SpendUpdate:
    """What one separate investigation adds to the trial's spend counters: its cost,
    its calls, tokens and cost by model and by role (from its own ledger rows), and the
    Lookup dry run status of each step (the first 12 Lookup steps in step order by id,
    the rest under ``other``)."""
    models: dict[str, list[float]] = {}
    roles: dict[str, list[float]] = {}
    for row in usage_rows:
        if not isinstance(row, Mapping):
            continue
        tokens = int(row.get("total_tokens") or 0)
        amount = float(row.get("cost") or 0.0)
        for bucket, name in ((models, row.get("model")), (roles, row.get("role"))):
            key = str(name or "unknown")[:RT.TRIAL_SPEND_NAME_MAX_CHARS]
            cell = bucket.setdefault(key, [0, 0, 0.0])
            cell[0] += 1
            cell[1] += tokens
            cell[2] += amount
    named = set(lookup_step_ids(definition)[:RT.TRIAL_LOOKUP_STEPS_MAX])
    steps: dict[str, list[str]] = {}
    for step_id, status in step_statuses.items():
        steps.setdefault(step_id if step_id in named else RT.TRIAL_TOOL_OTHER, []).append(status)
    return _SpendUpdate(
        cost=max(0.0, float(cost or 0.0)),
        models={k: (int(v[0]), int(v[1]), float(v[2])) for k, v in models.items()},
        roles={k: (int(v[0]), int(v[1]), float(v[2])) for k, v in roles.items()},
        steps=steps,
    )


def lookup_step_ids(definition: Any) -> list[str]:
    """The Lookup steps of a version, in step order."""
    return [str(getattr(s, "id", "") or "") for s in (getattr(definition, "steps", None) or [])
            if getattr(s, "kind", "") == "lookup"]


def _count_spend(meta: RunbookTrialMeta, update: _SpendUpdate) -> RunbookTrialMeta:
    """Fold one separate investigation's spend into the trial's counters (models
    beyond :data:`runbook_trial.TRIAL_SPEND_NAMES_MAX` fold into ``other``)."""
    from ..models import RunbookTrialSpendCell

    counters = meta.counters.model_copy(deep=True)
    counters.spend_usd = round(float(counters.spend_usd or 0.0) + update.cost, 6)

    def fold(bucket: dict[str, Any], rows: Mapping[str, tuple[int, int, float]], cap: int | None) -> None:
        for name, (calls, tokens, cost) in rows.items():
            key = name
            if cap is not None and key not in bucket and len([k for k in bucket if k != RT.TRIAL_TOOL_OTHER]) >= cap:
                key = RT.TRIAL_TOOL_OTHER
            cell = bucket.get(key) or RunbookTrialSpendCell()
            bucket[key] = RunbookTrialSpendCell(
                calls=RT.clamp_count(cell.calls + calls, 10 ** 9),
                tokens=RT.clamp_count(cell.tokens + tokens, 10 ** 12),
                cost_usd=round(float(cell.cost_usd) + float(cost), 6),
            )

    fold(counters.models, update.models, RT.TRIAL_SPEND_NAMES_MAX)
    fold(counters.roles, update.roles, None)
    for key, statuses in update.steps.items():
        cell = {name: int((counters.lookup_steps.get(key) or {}).get(name, 0) or 0)
                for name in ("ok", "empty", "partial", "error", "not_applicable")}
        for status in statuses:
            if status in cell:
                cell[status] += 1
        counters.lookup_steps[key] = cell
    return meta.model_copy(update={"counters": counters})


def day_snapshot(figures: Any) -> dict[str, Any]:
    """The reading snapshot a day document keeps for one trial (without its time)."""
    return {
        "paired": int(figures.disagreements.paired), "b": int(figures.test.b), "c": int(figures.test.c),
        "reading": figures.reading.reading,
    }


async def record_day_snapshot(store: Any, trial: RunbookTrialMeta, figures: Any, *, now: datetime,
                              day: str) -> None:
    """Upsert today's reading snapshot of ``trial`` in its day document, only when it
    differs from the stored one (the last write of the day wins). Best effort: a
    failure leaves a gap in the series."""
    snap = day_snapshot(figures)
    try:
        current = await store.load_day(day)
        stored = (current.trials.get(trial.trial_id) or {}).get("snap")
        if isinstance(stored, Mapping) and {k: stored.get(k) for k in snap} == snap:
            return

        def change(doc: Any) -> Any:
            entry = doc.trial(trial.trial_id)
            entry["snap"] = {"at": _iso(now), **snap}
            return doc

        await store.update_day(day, change)
    except Exception as exc:  # noqa: BLE001 - a gap in the series, never an error
        logger.info("runbook trial day snapshot not stored: %s", exc)


def _count(meta: RunbookTrialMeta, decision: RT.SampleDecision, first_cap: bool, *,
           identical: bool = False) -> RunbookTrialMeta:
    counters = meta.counters.model_copy(deep=True)
    counters.population += 1
    if decision.sampled:
        counters.sampled += 1
        if identical:
            counters.identical += 1
    else:
        counters.skipped[decision.reason] = int(counters.skipped.get(decision.reason, 0)) + 1
    if first_cap:
        counters.cap_days += 1
    return meta.model_copy(update={"counters": counters})


def _count_recorded(meta: RunbookTrialMeta) -> RunbookTrialMeta:
    counters = meta.counters.model_copy(deep=True)
    counters.recorded += 1
    return meta.model_copy(update={"counters": counters})


def _count_excluded(meta: RunbookTrialMeta, reason: str, n: int = 1) -> RunbookTrialMeta:
    counters = meta.counters.model_copy(deep=True)
    counters.excluded[reason] = int(counters.excluded.get(reason, 0)) + int(n)
    return meta.model_copy(update={"counters": counters})


# --------------------------------------------------------------------------- #
# Inbox notices (spec 4.8): the person who started the trial
# --------------------------------------------------------------------------- #
async def _notify(env: TrialEnv, trial: RunbookTrialMeta, *, title: str, body: str, event: str) -> bool:
    from ..constants import NotificationCategory
    from ..models import InAppNotification

    recipient = str(trial.started_by or "").strip()
    if not recipient:
        return False
    try:
        await env.inbox().append(InAppNotification(
            recipient=recipient, category=NotificationCategory.SYSTEM.value, title=title, body=body,
            url=MT.SETTINGS_URL if MT.is_mode_trial(trial) else f"/runbooks/{trial.runbook_id}",
            ref={"kind": "runbook_trial", "trial_id": trial.trial_id, "event": event},
        ))
    except Exception as exc:  # noqa: BLE001 - a notice never affects a trial
        logger.info("runbook trial notice not delivered: %s", exc)
        return False
    try:
        env.bus().publish("notifications", "inapp", {"category": NotificationCategory.SYSTEM.value},
                          audience=[recipient])
    except Exception:  # noqa: BLE001
        pass
    return True


#: What the person who started a trial could read of it now, for its Inbox notices:
#: the Trial view; nothing, because row-level data scope applies to them; nothing,
#: because the account is gone or lacks the view's grants.
RECIPIENT_READS = "reads"
RECIPIENT_SCOPED = "scoped"
RECIPIENT_NO_ACCESS = "no_access"
_RECIPIENT_ANSWERS = (RECIPIENT_READS, RECIPIENT_SCOPED, RECIPIENT_NO_ACCESS)


async def _has_public_version(env: TrialEnv, runbook_id: str) -> bool | None:
    """Whether the runbook was ever published (a live or a retired version), as the
    Trial view's ``404`` rule reads it, or ``None`` when the library holds no such
    runbook (the view answers ``404`` to everyone). Raises when the library cannot be
    read."""
    from ..stores.runbook_library import index_row_for
    from .runbook_model import builtin_runbook

    if builtin_runbook(runbook_id) is not None:
        return True
    record = await env.library().get(runbook_id)
    if record is None:
        return None
    row = index_row_for(record.runbook, record.revision)
    return row.live_version is not None or bool(row.retired)


async def _recipient_access(env: TrialEnv, trial: RunbookTrialMeta, recipient: str) -> str | None:
    """What the notice's recipient could read of the trial now, with the checks of
    ``GET /api/runbooks/{id}/trial``: :data:`RECIPIENT_READS` when they could open the
    Trial view; :data:`RECIPIENT_SCOPED` or :data:`RECIPIENT_NO_ACCESS` when they could
    not, so a notice never names its figures or invites a read. ``None`` when it
    cannot be read right now (the account, its grants or the runbook): the caller then
    sends nothing and leaves the notice unhandled, so the next read of the trial tries
    again. No check wired counts as no access (fail closed)."""
    if MT.is_mode_trial(trial):
        # Round 20 (LOGS SPEC 5.9): the comparison is a setting's evidence: no runbook to read,
        # and the recipient check is the comparison route's (settings:read and cases:read).
        mode_check = getattr(env, "mode_recipient_access", None)
        if mode_check is None:
            return RECIPIENT_NO_ACCESS
        try:
            answer = await mode_check(recipient)
        except Exception as exc:  # noqa: BLE001 - unknown, never guessed: retried later
            logger.info("investigator log comparison notice recipient access not read: %s", exc)
            return None
        return answer if answer in _RECIPIENT_ANSWERS else RECIPIENT_NO_ACCESS
    check = env.recipient_access
    if check is None:
        return RECIPIENT_NO_ACCESS
    try:
        public = await _has_public_version(env, trial.runbook_id)
        if public is None:
            return RECIPIENT_NO_ACCESS
        answer = await check(recipient, public)
    except Exception as exc:  # noqa: BLE001 - unknown, never guessed: retried later
        logger.info("runbook trial notice recipient access not read: %s", exc)
        return None
    return answer if answer in _RECIPIENT_ANSWERS else RECIPIENT_NO_ACCESS


async def _mark_notified(env: TrialEnv, trial: RunbookTrialMeta, field: str) -> None:
    try:
        await env.store().update_current(
            trial.runbook_id, trial.trial_id, lambda meta: meta.model_copy(update={field: True}),
        )
    except Exception:  # noqa: BLE001
        pass


#: The "trial complete" notice for a starter who can open the Trial view.
COMPLETE_BODY = "Sampling has stopped. Open the runbook to read the trial and decide whether to publish it."
#: The "trial complete" notice for a starter under row-level data scope: no
#: invitation to read the trial, which that person cannot open, and no figure.
COMPLETE_BODY_SCOPED = ("Sampling has stopped. Trial figures are hidden while row-level data scope is on. "
                        "Open the runbook to publish the version with a reason, or to stop the trial.")
#: The "trial complete" notice for a starter whose account is gone, or who no longer
#: holds the grants the Trial view needs: no invitation and no figure.
COMPLETE_BODY_NO_ACCESS = "Sampling has stopped. Your current access does not include the trial's figures."


async def notify_complete(env: TrialEnv, trial: RunbookTrialMeta) -> None:
    """"Trial of {title} v{n} is complete", once, to the person who started it. A
    starter who could not open the Trial view gets :data:`COMPLETE_BODY_SCOPED` or
    :data:`COMPLETE_BODY_NO_ACCESS` instead of the invitation to read it. When what
    the starter may read cannot be read right now, nothing is sent and the notice stays
    unhandled, so the next read of the trial sends it."""
    if trial.notified_complete:
        return
    recipient = str(trial.started_by or "").strip()
    if not recipient:
        return
    access = await _recipient_access(env, trial, recipient)
    if access is None:
        return
    mode = MT.is_mode_trial(trial)
    body = ({RECIPIENT_READS: MT.COMPLETE_BODY, RECIPIENT_SCOPED: MT.COMPLETE_BODY_SCOPED}.get(
        access, MT.COMPLETE_BODY_NO_ACCESS) if mode else
        {RECIPIENT_READS: COMPLETE_BODY, RECIPIENT_SCOPED: COMPLETE_BODY_SCOPED}.get(access, COMPLETE_BODY_NO_ACCESS))
    sent = await _notify(
        env, trial, event="complete",
        title=MT.COMPLETE_TITLE if mode else f"Trial of {trial.runbook_id} v{trial.version} is complete",
        body=body,
    )
    if sent:
        await _mark_notified(env, trial, "notified_complete")


async def notify_missed_threat(env: TrialEnv, trial: RunbookTrialMeta) -> bool:
    """"Trial of {title} v{n} would have closed a confirmed threat", once. Sent only
    to a starter who could open the Trial view: it tells the reading (Trial behind) and
    that people confirmed a threat on one of its cases, and links to the view. For a
    starter under row-level data scope, or whose account is gone or lacks the view's
    grants, it is not sent and is marked handled, so it is never retried. When what the
    starter may read cannot be read right now, nothing is sent or marked, so the next
    read of the trial tries again. Returns whether the notice was sent (Round 19: the
    reading notice is then not sent in the same pass)."""
    if trial.notified_missed_threat:
        return False
    recipient = str(trial.started_by or "").strip()
    if not recipient:
        return False
    access = await _recipient_access(env, trial, recipient)
    if access is None:
        return False
    if access != RECIPIENT_READS:
        await _mark_notified(env, trial, "notified_missed_threat")
        return False
    mode = MT.is_mode_trial(trial)
    sent = await _notify(
        env, trial, event="missed_threat",
        title=(MT.MISSED_THREAT_TITLE if mode
               else f"Trial of {trial.runbook_id} v{trial.version} would have closed a confirmed threat"),
        body=(MT.MISSED_THREAT_BODY if mode else
              ("With this version, Agentic SOC would have closed a case that people confirmed as a "
               "threat. Open the runbook to read the trial.")),
    )
    if sent:
        await _mark_notified(env, trial, "notified_missed_threat")
    return bool(sent)


#: Round 19: the readings a reading notice is sent for, and how each is named.
READING_WORDS = {
    "trial_ahead": "Trial ahead", "trial_behind": "Trial behind", "no_clear_difference": "No clear difference",
}
READING_BODY = "Open the runbook to read why."


async def _mark_reading(env: TrialEnv, trial: RunbookTrialMeta, reading: str) -> None:
    try:
        await env.store().update_current(
            trial.runbook_id, trial.trial_id, lambda meta: meta.model_copy(update={"notified_reading": reading}),
        )
    except Exception:  # noqa: BLE001
        pass


async def notify_reading(env: TrialEnv, trial: RunbookTrialMeta, reading: str, *,
                         missed_threat_sent: bool = False) -> None:
    """Round 19 (SPEC 4.6.2): one Inbox notice to the starter when the stored reading
    moves into a decided one (Trial ahead, Trial behind, No clear difference) other than
    the one they were last told of, with the recipient check of the missed-threat
    notice: sent only to a starter who can open the Trial view; a scoped or no-access
    starter is never told, and the reading is marked handled. When the same pass sent
    the missed-threat notice, no reading notice is sent and ``trial_behind`` is
    recorded as told. No audit row (as the Round 17 notices)."""
    if reading not in READING_WORDS or reading == trial.notified_reading:
        return
    if missed_threat_sent:
        await _mark_reading(env, trial, "trial_behind")
        return
    recipient = str(trial.started_by or "").strip()
    if not recipient:
        return
    access = await _recipient_access(env, trial, recipient)
    if access is None:
        return
    if access != RECIPIENT_READS:
        await _mark_reading(env, trial, reading)
        return
    mode = MT.is_mode_trial(trial)
    sent = await _notify(
        env, trial, event="reading",
        title=(MT.READING_TITLE.format(words=MT.reading_words(reading)) if mode
               else f"Trial of {trial.runbook_id} v{trial.version} now reads {READING_WORDS[reading]}"),
        body=MT.READING_BODY if mode else READING_BODY,
    )
    if sent:
        await _mark_reading(env, trial, reading)


async def notify_mode_changed(env: TrialEnv, trial: RunbookTrialMeta) -> bool:
    """Round 20 (LOGS SPEC 5.9): the mode comparison ended ``mode_changed`` (investigations now
    read all sources). One notice to the starter who can still read the comparison or is scoped
    (it names no figure); none to a starter whose account is gone or lacks the grants. Returns
    whether it was sent. No audit row (as the other trial notices)."""
    recipient = str(trial.started_by or "").strip()
    if not recipient:
        return False
    access = await _recipient_access(env, trial, recipient)
    if access not in (RECIPIENT_READS, RECIPIENT_SCOPED):
        return False
    return await _notify(env, trial, event="mode_changed", title=MT.MODE_CHANGED_TITLE,
                         body=MT.MODE_CHANGED_BODY)


#: The Inbox notice of a trial a selection method change ended (SPEC 9.7).
SELECTION_CHANGED_TITLE = "Your runbook trial ended"


def selection_changed_body(title: str, version: int, old: str | None, new: str) -> str:
    from .runbook_select import METHOD_LABELS

    return (f"Your trial of {title}, version {int(version)}, ended because the runbook selection method "
            f"changed from {METHOD_LABELS.get(str(old), str(old or 'unknown'))} to "
            f"{METHOD_LABELS.get(str(new), str(new))}. Its reading so far is kept.")


async def notify_selection_changed(env: TrialEnv, trial: RunbookTrialMeta, *, title: str, old: str | None,
                                   new: str) -> bool:
    """Round 21 (R21-RBS 5.8): a change of the runbook selection method ended ``trial``. One
    notice to the starter, with the recipient check of :func:`notify_mode_changed`. Returns
    whether it was sent. No audit row (as the other trial notices)."""
    recipient = str(trial.started_by or "").strip()
    if not recipient:
        return False
    access = await _recipient_access(env, trial, recipient)
    if access not in (RECIPIENT_READS, RECIPIENT_SCOPED):
        return False
    return await _notify(env, trial, event="selection_changed", title=SELECTION_CHANGED_TITLE,
                         body=selection_changed_body(title, trial.version, old, new))


__all__ = [
    "SELECTION_CHANGED_TITLE", "notify_selection_changed", "selection_changed_body",
    "COMPLETE_BODY", "COMPLETE_BODY_NO_ACCESS", "COMPLETE_BODY_SCOPED", "IDLE_RECHECK_S", "MAX_STEP_ROWS",
    "READING_BODY", "READING_WORDS", "day_snapshot", "live_usage_join", "lookup_step_ids", "notify_reading",
    "record_day_snapshot",
    "RECIPIENT_NO_ACCESS", "RECIPIENT_READS", "RECIPIENT_SCOPED", "SHADOW_TAG", "AnchoredLogSource",
    "ShadowAuditLogger", "ShadowJob", "ShadowObservation", "TrialBudgetGate", "TrialEnv", "TrialGateway",
    "TrialShadowService", "TrialSnapshot", "TrialSpendGuard", "TrialStack", "TrialVectorView",
    "classify", "live_action", "notify_complete", "notify_missed_threat", "notify_mode_changed", "offline_action",
    "read_labels", "trial_target",
]
