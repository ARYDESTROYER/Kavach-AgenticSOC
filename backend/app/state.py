"""Application state — the dependency-injection hub and lifecycle owner.

``AppState.create`` builds every component; in production it wires the real ES
client + real LLM gateway, and in tests it accepts an injected ES client and
provider overrides so the entire app runs in-process with no network.

``_wire`` is the single place all ES-derived components are (re)constructed, so a
wizard-driven credential change can re-point the whole graph at a fresh ES client
without a restart.
"""

from __future__ import annotations

import asyncio
import copy
import hashlib
import logging
import secrets as stdlib_secrets
from datetime import datetime, timezone
from typing import Any, Callable

from .agents.chat import ChatEngine
from .agents.overview import OverviewService
from .agents.pipeline import InvestigationPipeline
from .agents.standup import StandupService
from .audit.audit_log import AuditLogger
from .cache import Cache
from .config import EnrichmentConfig, Preferences, Secrets
from .engine import runtime_health
from .engine.ingest import IngestService
from .engine.mutation_gate import MutationAdmissionGate
from .engine.release_discovery import ReleaseDiscoveryService
from .es.base import BaseESClient
from .es.indices import bootstrap_indices
from .llm.gateway import LLMGateway
from .llm.provider_health import ProviderHealth
from .llm.providers import BaseProvider
from .stores.cases import CaseStore
from .stores.config_store import ConfigStore
from .stores.cursor_store import CursorStore
from .stores.usage import UsageStore
from .tools.rag import RagService

logger = logging.getLogger("tlsoc.state")

_ES_SECRET_FIELDS = {"es_api_key", "es_mgmt_api_key", "es_url", "es_ca_cert", "es_verify_certs"}

# How long closing mutation admission waits for cancelled chat turns to unwind
# (abort their reservation, close their source client) before the reset drains.
_CHAT_TURN_CANCEL_TIMEOUT_S = 10.0

# How many real cases investigated while Demo Mode is on keep their post-investigation
# runbook attachment until Demo Mode ends (Round 14 SPEC §4.10.4). Past it the oldest
# is dropped (logged); that case is attached by its next status, tag or verdict change.
_RUNBOOK_ATTACH_DEFERRED_MAX = 5_000


class _ChatTurnAwareMutationGate(MutationAdmissionGate):
    """The factory-reset admission gate, plus chat turns (chat revamp SPEC §6.1(b)).

    A running chat turn holds ``admit()`` for its whole lifetime (it can outlive the
    HTTP request that started it), so the reset's drain would otherwise wait for every
    in-flight turn and time out. Closing admission therefore cancels every registered
    turn FIRST; a reset-cancelled turn aborts its reservation and persists nothing."""

    def __init__(self, on_close: Callable[[], Any]) -> None:
        super().__init__()
        self._on_close = on_close

    async def close(self, owner: str) -> None:
        await super().close(owner)
        try:
            await self._on_close()
        except Exception as exc:  # noqa: BLE001 -- the drain still bounds the reset
            logger.warning("cancelling chat turns on reset failed (%s)", type(exc).__name__)


def _limiter_health(source_id: str) -> dict:
    """Round 20 (LOGS SPEC 4.4): one source's read limiter health entry (process-local)."""
    from .engine.source_read_limiter import LIMITER

    return LIMITER.health_entry(source_id)


class AppState:
    def __init__(
        self,
        secrets: Secrets,
        es: BaseESClient,
        provider_overrides: dict[str, BaseProvider] | None = None,
    ) -> None:
        self.secrets = secrets
        self.es = es
        self.prefs = Preferences()
        self.cache = Cache(secrets.redis_url)
        # Read-only public GitHub release metadata discovery. This service owns only
        # an in-process TTL cache; it has no Git/deployment/process mutation surface.
        self.release_discovery = ReleaseDiscoveryService()
        self._provider_overrides = provider_overrides
        self._receivers: list = []
        self._receiver_tasks: list = []
        # Background receiver runtime is started only with the production poller.
        # Source CRUD may happen in test/demo states created with
        # ``start_poller=False``; those states must not unexpectedly bind sockets or
        # start broker clients.  In a normal runtime, CRUD calls reconcile the live
        # receiver set immediately through this gate.
        self._receivers_enabled = False
        # Async SQL engine for the SQL state backend (None on the ES backend).
        # Built lazily in _build_state_backend and disposed on shutdown.
        self._sql_engine = None
        # A per-source ES client OWNED by this AppState (built when the primary
        # source carries its own ES connection/TLS overrides); closed on rewire +
        # shutdown. None means the primary uses the shared global client.
        self._owned_log_client = None
        # Demo Mode (Wave 5): a SEPARATE, throwaway store stack + live simulator,
        # built ONLY while demo is engaged. None == demo off (the default). The
        # "active store" properties below switch every read/write store onto this
        # stack so REAL cases are hidden + isolated; disable GC's it + the real
        # state returns intact.
        self._demo = None
        # Real cases the real pipeline investigated while Demo Mode was on (Round 14
        # SPEC §4.10.4): their post-investigation runbook attachment waits until Demo
        # Mode ends, because the run engine binds the ACTIVE stack. Insertion-ordered
        # ids (oldest first), bounded by ``_RUNBOOK_ATTACH_DEFERRED_MAX``, drained once
        # Demo Mode is off (``_drain_deferred_runbook_attachments``). Process-local.
        self._runbook_attach_deferred: dict[str, None] = {}
        self._runbook_attach_drain: asyncio.Task[Any] | None = None
        # Bumped on every Demo switch (enable, disable; a reset is both): a cache filled
        # by a build compares it before and after, so even a switch there and back
        # within one build (the run id the same both times) is seen (``demo_generation``).
        self._demo_generation = 0
        self._demo_sim = None
        # Serialize enable/reset/disable as one lifecycle transaction. Without this,
        # concurrent enables can each create a live ticker before the later request
        # overwrites the only reachable handle, leaking an orphan simulator.
        self._demo_lifecycle_lock = asyncio.Lock()
        # Seeded/manual demo actions share one non-started simulator so explicit ticks
        # and incident-trigger cooldowns retain deterministic logical time. Live mode
        # uses ``_demo_sim`` instead. Both are throwaway and stopped on disable.
        self._demo_incident_sim = None
        # Round-4 Wave-3: the lazily-built batch service is memoised here; _wire()
        # clears it so a credential/store rebuild re-binds it to the fresh gateway/store.
        self._batch_service = None
        self._job_runner = None
        # Round-4 Wave-4: the gated background schedulers (threshold-tuner / campaign /
        # batch-jobs). Started in startup() (behind start_poller), cancelled in
        # shutdown(). Tuning observation and campaign grouping are default ON; async
        # Batch remains opt-in. Every loop still checks its live Preferences gate before
        # doing work.
        self._scheduler_tasks: list[asyncio.Task] = []
        self._scheduler_running = False
        # Terminal updater outcomes are durable in the host-side supervisor, but
        # the browser that initiated an update may disappear while this backend is
        # being replaced.  A separate reconciler replays the supervisor's bounded
        # public completion feed into our append-only audit after restart.  It is
        # intentionally outside the feature schedulers: audit recovery must run
        # even when setup is incomplete, polling is disabled, or the kill switch
        # is engaged.
        self._update_audit_task: asyncio.Task | None = None
        self._update_audit_running = False
        # Operator-visible worker health. A scheduler is not "healthy" merely
        # because its asyncio task exists: each pass records attempt, confirmed
        # success, failure, and processed count so silent/false-success loops are
        # diagnosable. This is runtime telemetry only; campaign/tuner stores retain
        # their durable last-success anchors across restarts.
        self._scheduler_health: dict[str, dict[str, Any]] = {
            name: {
                "last_attempt_at": "",
                "last_success_at": "",
                "last_error": "",
                "processed": 0,
            }
            for name in (
                "threshold_tuner",
                "campaign_correlation",
                "baseline_producer",
                "batch_jobs",
                # Round 20 (HUNT SPEC 4.9.3): the daily event review's schedule loop.
                "daily_event_review",
            )
        }
        # The single, long-lived streaming baseline model behind the EVENT-feed detection
        # funnel (Wave-4). Warmed from baseline_store on first use; None until built. It
        # holds per-(signature, bucket) sketches in memory so the funnel's anomaly pass
        # improves across polls. Rebuilt on _wire() (fresh prefs/store handles).
        self._funnel_baseline = None
        # Autopilot overhaul (A4): the long-lived REALTIME baseline PRODUCER — a SEPARATE
        # engine from the funnel one, fed every tick with per-cluster + per-source ingest
        # volume so the baseline learns from day one (advisory anomaly + silent-source /
        # flood detection). Warmed from baseline_store on first use; rebuilt on _wire().
        self._realtime_baseline = None
        # Per-source last-event wall clock (v0 flat silent-source check — works BEFORE the
        # baseline warm-up). Kept across _wire() rebuilds so a source edit never resets a
        # source's silence clock. Advisory only — never feeds decide() (#3).
        self._source_last_event: dict[str, datetime] = {}
        # Per-source count of NON-EMPTY observed ticks (how many times this source actually
        # delivered events). Kept across _wire() rebuilds like _source_last_event. Gates the
        # silent-source check (B3): only an ESTABLISHED source — one with a genuine activity
        # history — earns the raised long-quiet tolerance; a barely-seen / just-started
        # source keeps the conservative cold-start flat window. Advisory only — never feeds
        # decide() (#3).
        self._source_event_ticks: dict[str, int] = {}
        # Aggregate LLM/embedding provider health (consecutive auth/quota/transport
        # failures per provider). Kept across _wire() rebuilds — a credential change
        # rebuilds the gateway, and a failure run that reset on every rebuild could
        # never cross its threshold, which is precisely the outage this must catch.
        # Advisory only — never feeds decide() (#3), and it writes no ledger row (#6).
        self._provider_health = ProviderHealth()
        # Serialize preference writes. ``config_store.save`` is a full-document replace
        # with no CAS, and ``update_prefs`` assigns ``self.prefs`` outside any lock, so
        # two concurrent writers (e.g. an operator source edit racing the nightly
        # threshold-tuner's bounded-knob write) can interleave their save/assign and lose
        # an update — the symptom being a source rename that "did not persist". This lock
        # makes each write atomic, and ``mutate_prefs`` runs the read-modify-write under
        # it so a caller's edit is applied against the freshest prefs. Created in __init__
        # (not _wire) so it is a single stable lock across credential-driven rewires.
        self._prefs_lock = asyncio.Lock()
        from .engine.investigation_gate import InvestigationGate

        self.investigation_gate = InvestigationGate()
        # Round 16 (SPEC §4.5 WP08): which AI investigations are queued or running, in
        # memory only (frames on the process bus, never the Demo one), and the per-case
        # write locks the real and Demo pipelines share with a person's case actions.
        # Built here (not in _wire) so a credential-driven rebuild keeps both.
        from .agents.pipeline import CaseLocks
        from .engine.investigation_registry import InvestigationRegistry
        from .realtime import get_event_bus

        self.investigation_registry = InvestigationRegistry(
            get_event_bus, on_finished=self._investigation_finished,
        )
        self.case_locks = CaseLocks()
        # Process-local registry of running chat turns (chat revamp SPEC §6.1(b)):
        # strong references to each turn task, per-user/global concurrency admission
        # and Stop. Built lazily by ``chat_turns``.
        self._chat_turns = None
        # Process-local half of the factory-reset write fence. The durable Jobs and
        # Batch documents protect claims/submissions across replicas; this gate drains
        # already-admitted unsafe HTTP requests in the supported single-process runtime.
        # Closing it also cancels running chat turns (they hold admission themselves).
        self.mutation_gate = _ChatTurnAwareMutationGate(self.cancel_chat_turns)
        # Detached notification/automation work can outlive the request that spawned
        # it. Keep every tenant-writing task reachable so factory reset can cancel and
        # await it after closing HTTP admission and before clearing state.
        self._mutation_tasks: set[asyncio.Task[Any]] = set()
        # BaseSettings folds environment values into mutable dicts. Capture their boot
        # value once so reset removes runtime UI additions without erasing environment-
        # supplied connector/SSO/notification credentials.
        self._runtime_secret_fields = frozenset(
            {
                # UI-set model and embedding credentials.
                # The read-only log-surface key is tenant/source authority; restore
                # its boot value while preserving the active management URL/key and
                # state backend that own this reset transaction.
                "es_api_key",
                "openai_api_key",
                "anthropic_api_key",
                "litellm_api_key",
                "azure_openai_api_key",
                "aws_access_key_id",
                "aws_secret_access_key",
                "aws_session_token",
                "vertex_api_key",
                "embedding_api_key",
                # Every provider field mutable through routes_enrichment.
                "abuseipdb_api_key",
                "virustotal_api_key",
                "greynoise_api_key",
                "shodan_api_key",
                "censys_api_id",
                "censys_api_secret",
                "binaryedge_api_key",
                "ipinfo_token",
                "otx_api_key",
                "pulsedive_api_key",
                "spur_api_key",
                "xforce_api_key",
                "xforce_api_password",
                "urlscan_api_key",
                "hibp_api_key",
                "honeypot_access_key",
                "abusech_auth_key",
                # Runtime maps managed by source/SSO/notification routes.
                "connector_secrets",
                "sso_client_secrets",
                "notification_secrets",
            }
        )
        self._boot_runtime_secrets = {
            field: copy.deepcopy(getattr(secrets, field))
            for field in self._runtime_secret_fields
        }
        # Continuation cursors for privileged portable exports are signed with a
        # purpose-separated server key.  A configured auth JWT secret makes the
        # key stable across replicas/restarts; the no-secret development profile
        # gets an unpredictable process-lifetime key instead.  The raw key is never
        # serialized or exposed through an API.
        cursor_seed = (
            secrets.auth_jwt_secret.encode("utf-8")
            if secrets.auth_jwt_secret
            else stdlib_secrets.token_bytes(48)
        )
        self._export_cursor_signing_key = hashlib.sha256(
            b"agentic-soc:portable-export-cursor:v2\x00" + cursor_seed
        ).digest()
        self._wire()

    # ------------------------------------------------------------------ #
    # Active-store indirection (Demo Mode, Wave 5).
    #
    # Every READ/WRITE endpoint reaches its store via these properties, NOT the raw
    # ``_real_*`` attributes. When demo is engaged (``self._demo`` is set) they
    # transparently return the throwaway demo stack, so the cases list / metrics /
    # overview / cost / standup / browse all serve DEMO data and the REAL cases are
    # hidden — without a single ``if demo`` in any route. When demo is off, the real
    # store is returned, byte-for-byte as before. A WRITE-GUARD asserts no demo row
    # can reach the real store (and vice-versa); see ``_write_guard``.
    # ------------------------------------------------------------------ #
    @property
    def demo_active(self) -> bool:
        return self._demo is not None

    @property
    def demo_run_id(self) -> str | None:
        """The active Demo run's identity (its ``run_id``), or None when Demo is off.
        Every enable and every reset builds a new stack under a new run id, so a cache
        of answers read from the demo-swapped stores keys on this, never on
        :attr:`demo_active` alone: another run's answer is never served."""
        demo = self._demo
        if demo is None:
            return None
        return str(getattr(demo, "run_id", "") or "") or f"stack-{id(demo):x}"

    @property
    def demo_generation(self) -> int:
        """How many Demo switches (enable, disable) this process has seen. A cache
        that stores what a build read reads this before the build and stores the answer
        only when it is unchanged afterwards: :attr:`demo_run_id` alone cannot tell a
        build that Demo was enabled and disabled again while it ran (None both times)."""
        return self._demo_generation

    def spawn_mutation_task(self, coro, *, name: str | None = None) -> asyncio.Task[Any]:
        """Spawn one tracked tenant-writing task, rejecting work after admission closes."""

        if self.mutation_gate.closed:
            close = getattr(coro, "close", None)
            if callable(close):
                close()
            raise RuntimeError("factory reset mutation fence is closed")
        task = asyncio.create_task(coro, name=name)
        self._mutation_tasks.add(task)
        task.add_done_callback(self._mutation_tasks.discard)
        return task

    async def cancel_mutation_tasks(self) -> int:
        """Cancel and await every detached tenant writer registered before reset.

        Then forget every tracked AI investigation and case lock (Round 16 WP08): a
        cancelled spawned run has ended its handle, and nothing writes a case now."""

        cancelled = 0
        while self._mutation_tasks:
            tasks = list(self._mutation_tasks)
            cancelled += len(tasks)
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
        self.investigation_registry.clear()
        self.case_locks.clear()
        return cancelled

    # ------------------------------------------------------------------ #
    # Round 16 (SPEC §4.5 WP08, D10): AI investigation runs. The registry is memory
    # only; the Demo stack holds its own while Demo Mode is on.
    # ------------------------------------------------------------------ #
    @property
    def investigations(self):
        """The AI investigation registry for the active real/Demo boundary (SPEC §3.2):
        ``GET /api/investigations/active`` answers from the Demo stack's own registry
        while Demo Mode is on."""
        demo = self._demo
        if demo is not None:
            registry = getattr(demo, "investigation_registry", None)
            if registry is not None:
                return registry
        return self.investigation_registry

    def case_lock(self, case_id: str) -> asyncio.Lock:
        """The per-case write lock a person's case action holds across its read and
        save (shared with the pipelines, which take it only inside a signature lock)."""
        return self.case_locks.lock(case_id)

    def _investigation_finished(self, handle, *, demo=None) -> None:
        """The registry's finish hook (SPEC §4.5 WP08, D10): the Inbox notices of a
        finished run, written by a tracked task so the run never waits on them and a
        factory reset can cancel them. Only a manual run's requester and a person whose
        close the run replaced get one; job and automatic runs get no item. Never
        raises."""
        coro = None
        try:
            manual = handle.trigger == "manual" and bool(handle.requested_by)
            if not handle.case_id or not (manual or handle.close_replaced):
                return
            coro = self._write_investigation_notices(handle, demo)
            self.spawn_mutation_task(coro, name=f"investigation-notices:{handle.run_id}")
        except Exception as exc:  # noqa: BLE001 (a notice never touches a run)
            if coro is not None:
                coro.close()
            logger.debug("investigation finish notices skipped: %s", exc)

    async def _write_investigation_notices(self, handle, demo=None) -> int:
        """Write the finish notices of one run into the stores of the stack that ran it
        (the Demo stack's own Inbox, audit and bus while it is the active one). Copy is
        built from enums only (#7, #9). The ``case.close_replaced`` row is written
        before the Inbox item it explains (#2). Returns the items delivered."""
        from .constants import ActionType, NotificationCategory
        from .models import InAppNotification
        from .realtime import get_event_bus

        if demo is not None:
            inbox, audit, cases, bus = demo.inbox, demo.audit, demo.cases, demo.event_bus
        else:
            inbox, audit, cases, bus = self._real_inbox, self._real_audit, self._real_cases, get_event_bus()
        case_id = str(handle.case_id)
        label = case_id
        try:
            stored = await cases.get(case_id)
            label = str(getattr(stored, "case_number", "") or "") or case_id
        except Exception:  # noqa: BLE001 - the id stands in for the number
            pass
        notes: list[InAppNotification] = []
        replaced = handle.close_replaced if isinstance(handle.close_replaced, dict) else None
        replaced_by = str((replaced or {}).get("by") or "").strip()
        if replaced and replaced_by:
            try:
                await audit.record_strict(
                    action_type=ActionType.DECISION, surface="case", actor="pipeline",
                    actor_type="system", outcome="success", case_id=case_id,
                    action="case.close_replaced", run_id=handle.run_id,
                    result_summary=(
                        f"an AI investigation replaced the close by {replaced_by}: "
                        f"{replaced.get('from_status')} -> {replaced.get('to_status')}"
                    ),
                    tool_input={
                        "run_id": handle.run_id, "closed_by": replaced_by,
                        "from_status": replaced.get("from_status"),
                        "to_status": replaced.get("to_status"),
                    },
                )
            except Exception as exc:  # noqa: BLE001 - no row, no notice
                logger.warning("case.close_replaced audit failed for %s: %s", case_id, exc)
                replaced_by = ""
            if replaced_by and await self._inbox_category_allows(
                replaced_by, NotificationCategory.ASSIGNMENT.value,
            ):
                notes.append(InAppNotification(
                    recipient=replaced_by,
                    category=NotificationCategory.ASSIGNMENT.value,
                    title=f"An AI investigation replaced your close of case {label}",
                    body=(
                        "It was already running when you closed the case. It finished with "
                        f"the verdict {_ai_verdict_words(handle.verdict_after)} and set the "
                        f"status to {_ai_status_words(handle.status_after)}. Your disposition "
                        "and note are kept."
                    ),
                    case_id=case_id, url=f"/cases/{case_id}",
                    ref={"kind": "investigation", "run_id": handle.run_id, "event": "close_replaced"},
                ))
        requester = str(handle.requested_by or "").strip()
        if (
            handle.trigger == "manual" and requester
            and requester.lower() != replaced_by.lower()
            and await self._inbox_category_allows(requester, NotificationCategory.SYSTEM.value)
        ):
            notes.append(InAppNotification(
                recipient=requester,
                category=NotificationCategory.SYSTEM.value,
                title=f"AI investigation finished on case {label}",
                body=_ai_finish_body(handle),
                case_id=case_id, url=f"/cases/{case_id}",
                ref={"kind": "investigation", "run_id": handle.run_id},
            ))
        delivered = 0
        for note in notes:
            try:
                await inbox.append(note)
            except Exception as exc:  # noqa: BLE001
                logger.warning("investigation notice for %s failed: %s", note.recipient, exc)
                continue
            delivered += 1
            try:
                await audit.record(
                    action_type=ActionType.INAPP_NOTIFY, surface="investigation",
                    actor="pipeline", actor_type="system", outcome="success", case_id=case_id,
                    result_summary=f"investigation_{handle.outcome or 'finished'} -> {note.recipient}",
                )
            except Exception:  # noqa: BLE001
                pass
            try:
                bus.publish(
                    "notifications", "inapp", {"category": note.category, "case_id": case_id},
                    audience=[note.recipient],
                )
            except Exception:  # noqa: BLE001
                pass
        return delivered

    async def _inbox_category_allows(self, user: str, category: str) -> bool:
        """False when ``user`` switched ``category`` off in their Inbox preferences (the
        rule of ``routes_auto_close_review._inapp_allows``). A read failure delivers."""
        store = getattr(self, "notif_prefs", None)
        if store is None:
            return True
        try:
            pref = await store.get(user)
            entry = (getattr(pref, "categories", {}) or {}).get(category)
        except Exception:  # noqa: BLE001
            return True
        return not (isinstance(entry, dict) and entry.get("enabled") is False)

    def restore_environment_runtime_secrets(self) -> dict[str, int]:
        """Drop tenant runtime overlays while preserving deployment/boot values.

        State backend/management connection, auth/JWT, Redis, artifact and updater
        wiring are deliberately outside this allowlist; changing them mid-run would
        move the reset worker and durable receipt to a different authority surface.
        """

        restored: dict[str, int] = {}
        for field, boot_value in self._boot_runtime_secrets.items():
            current = getattr(self.secrets, field)
            if isinstance(current, dict) and isinstance(boot_value, dict):
                restored[field] = max(0, len(current) - len(boot_value))
            else:
                restored[field] = int(current != boot_value)
            setattr(self.secrets, field, copy.deepcopy(boot_value))
        self.gateway.reset_providers()
        return restored

    async def factory_recovery_bootstrap_allowed(self) -> bool:
        """Whether an empty identity store may bootstrap while a reset is degraded."""

        if not self.mutation_gate.degraded:
            return False
        try:
            if not await self.jobs.factory_recovery_fence_matches(
                self.mutation_gate.owner
            ):
                return False
            getter = getattr(self.kv, "get_strict", None) or self.kv.get
            from .constants import USERS_KEY, USERS_NS

            doc = await getter(USERS_NS, USERS_KEY)
            entries = doc.get("entries", []) if isinstance(doc, dict) else []
            return not entries
        except Exception:  # fail closed on identity-store uncertainty
            return False

    async def recover_factory_mutation_gate(self) -> str:
        """Rehydrate the process-local safe-stop from the durable Jobs fence.

        Called after the state backend schema is reachable but before tenant seeding,
        reconciliation, or any producer starts. A real owner is returned for tests
        and startup logging; an unreadable/corrupt registry raises so startup can
        install an opaque, non-recoverable safe-stop rather than fail open.
        """

        owner = await self.jobs.factory_fence_owner()
        if not owner:
            return ""
        await self.mutation_gate.close(owner)
        await self.mutation_gate.mark_degraded(owner)
        return owner

    # ------------------------------------------------------------------ #
    # Public accessors for the REAL (never demo-swapped) collaborators + KV.
    #
    # Round 5 (Coupling-F / G8): the multi-source poller, the reset engine, and the
    # tuning/rules/reset routers reach the REAL store side directly (even under demo
    # mode a poll/reset/rule-write always operates on the real backend — never the
    # throwaway demo store). These name-stable public properties are the ONE seam those
    # collaborators depend on (the :class:`app.engine.poller_manager.PollerHost` /
    # :class:`app.engine.reset.ResetHost` Protocols), so they no longer reach into the
    # ``_real_*``/``_kv`` privates. Behaviour is byte-identical — same objects, just a
    # documented public surface + a decoupling firewall. The demo-aware ``cases``/
    # ``audit``/``pipeline`` accessors above still swap; these deliberately DO NOT.
    # ------------------------------------------------------------------ #
    @property
    def real_cases(self):
        """The REAL case store (never the demo-swapped one)."""
        return self._real_cases

    @property
    def real_audit(self):
        """The REAL append-only audit logger (never the demo-swapped one)."""
        return self._real_audit

    @property
    def real_pipeline(self):
        """The REAL investigation pipeline (never the demo-swapped one)."""
        return self._real_pipeline

    @property
    def real_ingest_service(self):
        """The REAL push/queue ingest service (never the demo-swapped one)."""
        return self._real_ingest_service

    @property
    def real_memory(self):
        return self._real_memory

    @property
    def real_proposals(self):
        return self._real_proposals

    @property
    def real_tuning_store(self):
        return self._real_tuning_store

    @property
    def export_cursor_signing_key(self) -> bytes:
        """Process-private HMAC key for portable-export continuation state."""
        return self._export_cursor_signing_key

    @property
    def real_campaign_store(self):
        return self._real_campaign_store

    @property
    def real_baseline_store(self):
        return self._real_baseline_store

    @property
    def real_batch_job_store(self):
        return self._real_batch_job_store

    @property
    def real_inbox(self):
        return self._real_inbox

    @property
    def real_chat_conversations(self):
        """The REAL Workspace history store, whatever Demo Mode shows (a deleted
        account's history is purged from it, Round 12 final review L1)."""
        return self._real_chat_conversations

    @property
    def real_reports(self):
        """The REAL report store (None while the reports package is unavailable)."""
        store = getattr(self, "_real_reports", None)
        if store is None:
            store = self._real_reports = self._build_reports(self._kv)
        return store

    @property
    def jobs(self):
        return self._jobs

    @property
    def job_runner(self):
        return self._job_runner

    @property
    def kv(self):
        """The shared KV doc store backing every KV-over-KVStore store (public alias
        for the historically-private ``_kv``)."""
        return self._kv

    @property
    def hunt_store(self):
        """Round 20 (HUNT SPEC 4.8): the daily event review's ``hunts`` documents, always
        over the REAL KV (the review never runs on the Demo stack)."""
        from .stores.hunts import hunt_store_for

        return hunt_store_for(self._kv)

    @property
    def oidc_state(self):
        """The single-use OIDC ``state``-token store (Round 5 / Coupling-F) — the
        public seam the SSO routes use to stash/consume the Authorization-Code state
        instead of reaching into ``_kv``. Built lazily over the shared KV; rebound on a
        ``_wire()`` KV rebuild."""
        store = getattr(self, "_oidc_state_store", None)
        kv = getattr(self, "_kv", None)
        if store is None or getattr(store, "_kv", None) is not kv:
            from .auth.oidc import OidcStateStore

            store = OidcStateStore(kv)
            self._oidc_state_store = store
        return store

    # ------------------------------------------------------------------ #
    # Round 14 runbooks (SPEC §4.10.6, §3.5). Built lazily over the shared KV and
    # rebound when ``_wire()`` swaps the KV, like ``oidc_state``.
    # ------------------------------------------------------------------ #
    @property
    def runbook_library(self):
        """The operator runbook LIBRARY (``stores.runbook_library``): always the REAL
        store. The Demo pipeline and matcher read it (D45), and while Demo Mode is on
        every write is refused (``409 runbook_demo_readonly``)."""
        store = getattr(self, "_runbook_library_store", None)
        kv = getattr(self, "_kv", None)
        if store is None or store.kv is not kv:
            from .stores.runbook_library import RunbookLibraryStore

            store = RunbookLibraryStore(kv, read_only=lambda: self._demo is not None)
            self._runbook_library_store = store
        return store

    @property
    def runbook_library_view(self):
        """The runbook library as the library and detail routes read it: the real
        library, plus the Demo-only runbooks the active Demo stack holds in memory (Round
        17, critique 5: the Demo trial's runbook, never written to the library). Reads
        only; every write goes to :attr:`runbook_library`, which refuses it in Demo Mode."""
        real = self.runbook_library
        demo = self._demo
        extra = getattr(demo, "demo_runbooks", None) if demo is not None else None
        if not extra:
            return real
        from .engine.demo_runbook_trial import DemoRunbookLibraryView

        return DemoRunbookLibraryView(real, extra)

    @property
    def real_runbook_runs(self):
        """The REAL per-case run store (``stores.runbook_runs``), whatever Demo Mode
        shows (the cases reset clears it)."""
        store = getattr(self, "_real_runbook_runs_store", None)
        kv = getattr(self, "_kv", None)
        if store is None or store.kv is not kv:
            from .stores.runbook_runs import RunbookRunStore

            store = RunbookRunStore(kv)
            self._real_runbook_runs_store = store
        return store

    @property
    def runbook_runs(self):
        """Per-case runs for the active real/Demo boundary (SPEC §3.5): Demo cases have
        Demo runs, stored on the Demo stack's own KV and gone when Demo Mode ends. A
        Demo stack that does not build its own run store gets one over its KV."""
        demo = self._demo
        if demo is None:
            return self.real_runbook_runs
        store = getattr(demo, "runbook_runs", None)
        if store is not None:
            return store
        cached = getattr(self, "_demo_runbook_runs", None)
        if cached is not None and cached[0] is demo:
            return cached[1]
        from .stores.runbook_runs import RunbookRunStore

        store = RunbookRunStore(demo.kv)
        self._demo_runbook_runs = (demo, store)
        return store

    # ------------------------------------------------------------------ #
    # Round 15 auto-close review (SPEC D6.3, D6.4, §3.2). The ledger is built lazily
    # over the shared KV and rebound when ``_wire()`` swaps the KV; Demo Mode has its
    # own ledger on the Demo stack's KV.
    # ------------------------------------------------------------------ #
    @property
    def real_auto_close_review(self):
        """The REAL auto-close review ledger (``stores.auto_close_review``), whatever
        Demo Mode shows (the cases reset clears it)."""
        store = getattr(self, "_real_auto_close_review_store", None)
        kv = getattr(self, "_kv", None)
        if store is None or store.kv is not kv:
            from .stores.auto_close_review import AutoCloseReviewStore

            store = AutoCloseReviewStore(kv)
            self._real_auto_close_review_store = store
        return store

    @property
    def auto_close_review(self):
        """The auto-close review ledger for the active real/Demo boundary (SPEC §3.2):
        Demo cases are sampled and reviewed in the Demo stack's ledger."""
        demo = self._demo
        if demo is None:
            return self.real_auto_close_review
        store = getattr(demo, "auto_close_review", None)
        if store is not None:
            return store
        cached = getattr(self, "_demo_auto_close_review", None)
        if cached is not None and cached[0] is demo:
            return cached[1]
        from .stores.auto_close_review import AutoCloseReviewStore

        store = AutoCloseReviewStore(demo.kv)
        self._demo_auto_close_review = (demo, store)
        return store

    # ------------------------------------------------------------------ #
    # Round 17 runbook trials. The store is built lazily over the shared KV and
    # rebound when ``_wire()`` swaps the KV; Demo Mode has its own store on the Demo
    # stack's KV (the real trials are never swapped out or written while Demo is on).
    # ------------------------------------------------------------------ #
    @property
    def real_runbook_trials(self):
        """The REAL runbook trial store (``stores.runbook_trials``), whatever Demo Mode
        shows (the cases reset clears it)."""
        store = getattr(self, "_real_runbook_trials_store", None)
        kv = getattr(self, "_kv", None)
        if store is None or store.kv is not kv:
            from .stores.runbook_trials import RunbookTrialStore

            store = RunbookTrialStore(kv)
            self._real_runbook_trials_store = store
        return store

    @property
    def runbook_trials(self):
        """The runbook trial store for the active real/Demo boundary: Demo trials live
        on the Demo stack's own KV and are gone when Demo Mode ends."""
        demo = self._demo
        if demo is None:
            return self.real_runbook_trials
        store = getattr(demo, "runbook_trials", None)
        if store is not None:
            return store
        cached = getattr(self, "_demo_runbook_trials", None)
        if cached is not None and cached[0] is demo:
            return cached[1]
        from .stores.runbook_trials import RunbookTrialStore

        store = RunbookTrialStore(demo.kv)
        self._demo_runbook_trials = (demo, store)
        return store

    @property
    def trial_shadows(self):
        """The runbook trial service of the active real/Demo boundary (the routes tell it
        when a trial starts or ends)."""
        demo = self._demo
        if demo is not None:
            service = getattr(demo, "trial_shadows", None)
            if service is not None:
                return service
        return self.real_trial_shadows

    @property
    def real_trial_shadows(self):
        """The REAL runbook trial service (``engine.runbook_trial_shadow``), built once:
        its collaborators are read when used, so a ``_wire()`` rebuild is followed. It
        pauses while Demo Mode is on (critique 5): a real separate investigation never
        runs, and nothing real is sampled, while the Console shows Demo data."""
        service = getattr(self, "_real_trial_shadows", None)
        if service is None:
            from .engine.runbook_trial_shadow import TrialEnv, TrialShadowService

            service = TrialShadowService(TrialEnv(
                store=lambda: self.real_runbook_trials,
                library=lambda: self.runbook_library,
                catalog=self._runbook_catalog,
                audit=lambda: self._real_audit,
                usage=lambda: self._real_usage_store,
                cases=lambda: self._real_cases,
                review_store=lambda: self.real_auto_close_review,
                bus=self._process_bus,
                inbox=lambda: self._real_inbox,
                secrets=lambda: self.secrets,
                cache=lambda: self.cache,
                rag=lambda: self.rag,
                budget_gate=lambda: self.budget_gate,
                investigation_gate=lambda: self.investigation_gate,
                spawn=self.spawn_mutation_task,
                current=lambda: self._demo is None,
                gateway_factory=self._trial_gateway,
                lookup=self._trial_lookup,
                demo=False,
                recipient_access=self._trial_recipient_access,
                log_tool_context=self.tenant_log_tool_context,
                # Round 20 (LOGS SPEC 5.9): the live settings (the mode comparison's end) and
                # its notice recipient check.
                prefs=lambda: self.prefs,
                mode_recipient_access=self._mode_trial_recipient_access,
            ))
            self._real_trial_shadows = service
        return service

    async def _mode_trial_recipient_access(self, username: str) -> str:
        """Round 20 (LOGS SPEC 5.9): what ``username`` could read of the investigator log access
        comparison now, for its Inbox notices: the checks of ``GET
        /api/investigator-logs/comparison`` (``settings:read`` and ``cases:read``, then
        row-level data scope), in that order, as :meth:`_trial_recipient_access` reads them.
        Answers ``reads``, ``no_access`` or ``scoped``; raises when the account or its grants
        cannot be read (the notice then waits for the next read)."""
        from .api.deps import access_view_for
        from .api.routes import _object_scoped_for

        auth = self.auth
        if not auth.is_enabled:
            return "reads"
        user = auth.principal(username)
        if user is None:
            return "no_access"
        view = await access_view_for(self, user)
        if not (view.allows("settings", "read") and view.allows("cases", "read")):
            return "no_access"
        return "scoped" if _object_scoped_for(self, user) else "reads"

    async def _trial_recipient_access(self, username: str, has_public_version: bool) -> str:
        """What ``username`` could read of a runbook trial now, for the trial's Inbox
        notices (``engine.runbook_trial_shadow``): the authorization checks ``GET
        /api/runbooks/{id}/trial`` applies (its grants, the never-published rule and
        row-level data scope), in that order, so a notice and the Trial view agree on
        who may read the figures. A pending forced password change, which the route also
        enforces, is not checked: it withholds no grant. The account is read as a signed-in request reads it, from the sign-in
        service's view of every account (the accounts set in the environment, such as
        the single admin, and the stored ones). Its grants come from the effective
        permission matrix with custom roles and their denies (``api.deps.access_view_for``,
        the core of every ``require_permission``): ``runbooks:read`` and ``cases:read``,
        and ``runbooks:manage`` or ``runbooks:publish`` for a runbook never published
        (``has_public_version`` false). Last, row-level data scope, with the rule ``GET
        /api/auth/me`` uses.

        Answers ``reads``; ``no_access`` for an account that cannot be resolved (unknown
        or disabled: fail closed) or that lacks those grants; ``scoped`` when row-level
        data scope applies. With sign-in off everyone reads, as the route allows. Raises
        when the account or its grants cannot be read: the notice then waits for the
        next read of the trial."""
        from .api.deps import access_view_for
        from .api.routes import _object_scoped_for
        from .engine.runbook_trial import trial_routes_visible

        auth = self.auth
        if not auth.is_enabled:
            return "reads"
        user = auth.principal(username)
        if user is None:
            return "no_access"
        view = await access_view_for(self, user)
        if not (view.allows("runbooks", "read") and view.allows("cases", "read")):
            return "no_access"
        can_see_unpublished = view.allows("runbooks", "manage") or view.allows("runbooks", "publish")
        if not trial_routes_visible(can_see_unpublished=can_see_unpublished,
                                    has_public_version=bool(has_public_version)):
            return "no_access"
        return "scoped" if _object_scoped_for(self, user) else "reads"

    @staticmethod
    def _process_bus():
        from .realtime import get_event_bus

        return get_event_bus()

    def _trial_gateway(self, usage, guard, tenant_gate):
        """The gateway of one real separate investigation: the real providers and
        prices, every row on the ``runbook_trial`` surface (``usage``), the tenant
        budget then the trial guard before every call. No provider health: a trial's
        failures never trip the live breaker (the replay rule)."""
        from .engine.runbook_trial_shadow import TrialBudgetGate, TrialGateway

        return TrialGateway(
            self.secrets, usage, self._provider_overrides, guard=guard,
            price_overlay=self.price_overlay,
            budget_gate=TrialBudgetGate(tenant_gate, guard) if guard is not None else tenant_gate,
            custom_models=self.custom_models,
            discounted_policy=lambda: self.prefs.batch,
        )

    async def _trial_lookup(self, case, template, events):
        """One read-only lookup of a trial's dry run (``runbook_runs.execute_lookup`` as
        the system runner, the case's own events): counts are kept, never results."""
        from .engine.runbook_runs import execute_lookup
        from .models import RUNBOOK_SYSTEM_RUNNER

        return await execute_lookup(self, case, template, ran_by=RUNBOOK_SYSTEM_RUNNER,
                                    events=events, load_events=False)

    def _demo_trial_shadows(self, demo_stack):
        """The Demo stack's runbook trial service (critique 5): the Demo store, Demo
        audit, ledger, Inbox and bus, the deterministic mock model ($0) and no lookups;
        it stops the moment the stack is no longer the active one, and the real
        library is only read."""
        from .engine.runbook_trial_shadow import TrialEnv, TrialGateway, TrialShadowService
        from .stores.runbook_trials import RunbookTrialStore

        if getattr(demo_stack, "runbook_trials", None) is None:
            demo_stack.runbook_trials = RunbookTrialStore(demo_stack.kv)

        def gateway(usage, guard, tenant_gate):  # noqa: ARG001 - Demo is $0, never gated
            provider = getattr(demo_stack, "_provider", None)
            overrides = {
                name: provider for name in (
                    "anthropic", "openai", "mock", "azure", "bedrock", "vertex", "openai_compatible",
                )
            } if provider is not None else {}
            return TrialGateway(self.secrets, usage, overrides, demo=True)

        return TrialShadowService(TrialEnv(
            store=lambda: demo_stack.runbook_trials,
            # The real library plus the Demo trial's runbook (critique 5), read only.
            library=lambda: self._demo_library_view(demo_stack),
            catalog=demo_stack.runbook_catalog,
            audit=lambda: demo_stack.audit,
            usage=lambda: demo_stack.usage_store,
            cases=lambda: demo_stack.cases,
            review_store=lambda: demo_stack.auto_close_review,
            bus=lambda: demo_stack.event_bus,
            inbox=lambda: demo_stack.inbox,
            secrets=lambda: self.secrets,
            cache=lambda: demo_stack._cache,  # noqa: SLF001 - same module owner
            rag=lambda: demo_stack.rag_service,
            budget_gate=lambda: None,
            investigation_gate=lambda: None,
            spawn=self.spawn_mutation_task,
            current=lambda: self._demo is demo_stack,
            gateway_factory=gateway,
            lookup=None,
            demo=True,
            recipient_access=self._trial_recipient_access,
            # Round 20 (LOGS-D24): the Demo stack's own factory (its sources only).
            log_tool_context=getattr(demo_stack, "log_tool_context", None),
        ))

    def _demo_library_view(self, demo_stack):
        """The runbook library ``demo_stack`` reads: the real library plus its Demo-only
        runbooks (the Demo trial's runbook), read only."""
        from .engine.demo_runbook_trial import DemoRunbookLibraryView

        return DemoRunbookLibraryView(self.runbook_library, getattr(demo_stack, "demo_runbooks", None) or {})

    async def _seed_demo_event_activity(self, demo_stack, now_ms: int) -> list:
        """Round 19 (EVR, SPEC section 6): the Demo Event activity cases, built directly from the Demo
        Elasticsearch source's records from feeds declared as Events (read only, through the
        connector's own poll read), numbered after the other seeded cases and saved in the Demo
        store. A corpus without such records seeds none. Never raises."""
        try:
            from .engine.demo_event_activity import (
                DemoRoutingContext,
                build_demo_event_activity,
                connector_reader,
            )

            elastic = getattr(demo_stack, "elastic", None)
            if elastic is None:
                return []
            dprefs = demo_stack._demo_prefs()  # noqa: SLF001 - same module owner
            context = getattr(demo_stack.pipeline, "routing_signals", None) or DemoRoutingContext()
            cases = await build_demo_event_activity(connector_reader(elastic.connector, dprefs), now_ms,
                                                    dprefs, context=context)
            if not cases:
                return []
            await demo_stack.number_seeded_cases(cases)
            for case in cases:
                self._write_guard(case, demo=True)
                await demo_stack.cases.save(case)
            return cases
        except Exception as exc:  # noqa: BLE001 - Demo Event activity never blocks enable
            logger.warning("demo event activity seeding failed: %s", exc)
            return []

    async def _seed_demo_runbook_trial(self, demo_stack, cases, seed: int, now_ms: int) -> int:
        """Seed the Demo runbook trial (Round 17, critique 5): the Demo copy of the
        scanning runbook held in memory on ``demo_stack``, and its trial and records in
        the Demo stack's own trial store, with a blind review asked through the Demo
        auto-close review for the disagreement it holds. Real trials are never read or
        written. Never raises."""
        try:
            from datetime import datetime as _dt
            from datetime import timezone as _tz

            from .engine.auto_close_review import request_trial_review
            from .engine.demo_runbook_trial import (
                DEMO_TRIAL_RUNBOOK_ID,
                demo_runbooks,
                seed_demo_runbook_trial,
            )

            dprefs = demo_stack._demo_prefs()  # noqa: SLF001 - same module owner
            now = _dt.fromtimestamp(now_ms / 1000, tz=_tz.utc)
            # Round 19: the runbook in trial and the two display-only runbooks (left out
            # of the Demo's published catalog by ``DemoRunbookLibraryView``).
            demo_stack.demo_runbooks = demo_runbooks(now)
            record = demo_stack.demo_runbooks[DEMO_TRIAL_RUNBOOK_ID]
            if getattr(demo_stack, "runbook_trials", None) is None:
                from .stores.runbook_trials import RunbookTrialStore

                demo_stack.runbook_trials = RunbookTrialStore(demo_stack.kv)

            async def review(case, when):
                return await request_trial_review(
                    store=demo_stack.auto_close_review, audit=demo_stack.audit, bus=None, case=case,
                    prefs=dprefs, cap=int(dprefs.runbooks.trial.max_disagreement_reviews_per_day), now=when,
                )

            return await seed_demo_runbook_trial(
                demo_stack.runbook_trials, cases, record=record, seed=seed, now_millis=now_ms,
                prefs=dprefs, review=review,
            )
        except Exception as exc:  # noqa: BLE001 - a seeded trial never blocks enable
            logger.warning("demo runbook trial seeding failed: %s", exc)
            return 0

    async def _seed_demo_inbox(self, demo_stack, cases, seed: int, now_ms: int) -> int:
        """Seed the Demo inbox (Round 19 UIX SPEC 4.4): up to four notifications per
        recipient (a system line, an assignment, a mention and an escalation on seeded
        cases) in the Demo stack's own inbox, never the real one. Recipients are the
        accounts (sorted by user name, at most 50) with auth on, else the shared
        ``default`` bucket. The mention is a real message on the case's thread, written
        first with what the thread route writes beside it (the post's audit row and the
        case's "commented" activity entry); without the message there is no mention
        notification. One ``fanout`` call writes the notifications, then one delivery
        row per mention notice written, as the route's mention fan-out audits them.
        Returns the number of notifications written. Never raises."""
        try:
            from .constants import ActionType, AuthorType, NotificationCategory
            from .engine.demo_inbox import build_demo_notifications, demo_mention_message
            from .models import CaseActivity
            from .utils import truncate

            if self.secrets.auth_enabled:
                users = await self.users.list()
                recipients = sorted({
                    str(u.username).strip().lower() for u in users if str(u.username).strip()
                })[:50]
            else:
                recipients = ["default"]
            if not recipients:
                return 0
            notes = build_demo_notifications(seed, now_ms, list(cases), recipients)
            message = demo_mention_message(seed, now_ms, list(cases), recipients)
            if message is not None:
                try:
                    await demo_stack.case_threads.append(message)
                except Exception as exc:  # noqa: BLE001 - no message, no mention
                    logger.warning("demo inbox mention message not written: %s", exc)
                    notes = [n for n in notes if n.category != NotificationCategory.MENTION.value]
                else:
                    try:
                        await demo_stack.audit.record_strict(
                            action_type=ActionType.THREAD_POST, ts=message.created_at, surface="case",
                            actor=message.author, actor_type="human", outcome="success",
                            case_id=message.case_id,
                            result_summary=f"thread post (human) mentions={len(message.mentions)}",
                        )
                    except Exception as exc:  # noqa: BLE001 - the row is best effort, as on the route
                        logger.warning("demo inbox mention audit row not written: %s", exc)
                    try:
                        await demo_stack.case_activity.append(CaseActivity(
                            case_id=message.case_id, kind="commented", actor=message.author,
                            ts=message.created_at, summary=truncate(message.body, 200),
                            ref={"message_id": message.id, "author_type": AuthorType.HUMAN.value},
                        ))
                    except Exception as exc:  # noqa: BLE001 - the entry is best effort, as on the route
                        logger.warning("demo inbox mention activity entry not written: %s", exc)
            if not notes:
                return 0
            pending = iter(notes)
            written = await demo_stack.inbox.fanout(
                [note.recipient for note in notes], lambda _recipient: next(pending),
            )
            if message is not None:
                # Each mention delivery is the system's, made for the poster, as on the route.
                for note in written:
                    if note.category != NotificationCategory.MENTION.value:
                        continue
                    try:
                        await demo_stack.audit.record_strict(
                            action_type=ActionType.INAPP_NOTIFY, ts=note.created_at, surface="case",
                            actor=message.author, actor_type="system", outcome="success",
                            case_id=message.case_id, result_summary=f"mention -> {note.recipient}",
                        )
                    except Exception as exc:  # noqa: BLE001 - the row is best effort, as on the route
                        logger.warning("demo inbox mention delivery row not written: %s", exc)
            return len(written)
        except Exception as exc:  # noqa: BLE001 - a seeded inbox never blocks enable
            logger.warning("demo inbox seeding failed: %s", exc)
            return 0

    async def _seed_demo_auto_close_reviews(self, demo_stack, cases, seed: int, now_ms: int) -> int:
        """Seed the Demo auto-close review sample (SPEC D6.13) into ``demo_stack``'s
        ledger, case store and audit, when the review is on. Never raises."""
        try:
            from .engine.auto_close_review import operator_zone
            from .engine.demo_generator import seed_demo_auto_close_reviews

            dprefs = demo_stack._demo_prefs()  # noqa: SLF001 - same module owner
            config = dprefs.auto_close_review
            if not config.enabled:
                return 0
            return await seed_demo_auto_close_reviews(
                demo_stack.auto_close_review, cases,
                save=demo_stack.cases.save, audit=demo_stack.audit,
                seed=seed, now_millis=now_ms, tz=operator_zone(dprefs),
                expiry_days=int(config.expiry_days),
            )
        except Exception as exc:  # noqa: BLE001 - a seeded review never blocks enable
            logger.warning("demo auto-close review seeding failed: %s", exc)
            return 0

    def _real_review_sampler(self):
        """The real pipeline's ``review_sampler`` (SPEC D6.3): the real ledger, the
        control audit and the process realtime bus, each read when a case is sampled so
        a ``_wire()`` rebuild is followed."""
        from .engine.auto_close_review import ReviewSampler
        from .realtime import get_event_bus

        return ReviewSampler(
            store=lambda: self.real_auto_close_review,
            audit=lambda: self._real_audit,
            bus=get_event_bus,
        )

    # ------------------------------------------------------------------ #
    # Round 15 WP4: screenshots on a case (SPEC D5.1 to D5.3, §3.2). Built lazily over
    # the shared KV and rebound when ``_wire()`` swaps it; Demo Mode serves the Demo
    # stack's own store (its own KV and the Demo caps).
    # ------------------------------------------------------------------ #
    def _case_files_in_memory(self) -> bool:
        """True when the real KV keeps its documents in process memory (the
        in-memory Elasticsearch fallback): screenshots then get the Demo caps."""
        if self._is_sql_backend():
            return False
        from .es.fake import InMemoryESClient

        return isinstance(getattr(self, "es", None), InMemoryESClient)

    @property
    def real_case_files(self):
        """The REAL screenshot store (``stores.case_files``), whatever Demo Mode shows
        (the cases reset clears it)."""
        store = getattr(self, "_real_case_files_store", None)
        kv = getattr(self, "_kv", None)
        if store is None or store.kv is not kv:
            from .stores.case_files import MEMORY_LIMITS, STANDARD_LIMITS, CaseFileStore

            limits = MEMORY_LIMITS if self._case_files_in_memory() else STANDARD_LIMITS
            store = CaseFileStore(kv, limits=limits)
            self._real_case_files_store = store
        return store

    @property
    def case_files(self):
        """Screenshots for the active real/Demo boundary (SPEC §3.2): Demo cases have
        Demo screenshots, on the Demo KV within the Demo caps, gone when Demo Mode
        ends."""
        demo = self._demo
        if demo is None:
            return self.real_case_files
        store = getattr(demo, "case_files", None)
        if store is not None:
            return store
        cached = getattr(self, "_demo_case_files", None)
        if cached is not None and cached[0] is demo:
            return cached[1]
        from .stores.case_files import MEMORY_LIMITS, CaseFileStore

        store = CaseFileStore(demo.kv, limits=MEMORY_LIMITS)
        self._demo_case_files = (demo, store)
        return store

    @property
    def legacy_procedures(self):
        """Read-only access to the retired procedure namespaces (one release): the
        runbook migration and the legacy export groups read them only through this
        (``stores.legacy_procedures``, which has no write method)."""
        from .stores.legacy_procedures import LegacyProcedureReader

        return LegacyProcedureReader(self._kv)

    async def _project_runbook_corpus(self, generation: str) -> bool:
        """Step 7 of the runbook migration (SPEC §4.10.17): the full Published-only RAG
        projection, every chunk tagged ``generation``. The RAG service supplies it
        (``RagService.project_runbook_corpus(generation=..., library=...)``); until a
        build has it, the projection stays pending and the next start resumes it."""
        project = getattr(getattr(self, "rag", None), "project_runbook_corpus", None)
        if not callable(project):
            return False
        result = await project(generation=generation, library=self.runbook_library)
        return result is not False

    async def run_runbook_migration(self, *, project_in_background: bool = False):
        """Convert the stored operator procedures into runbooks once (SPEC §4.10.17,
        E9), or resume an interrupted conversion or projection. Audited in the REAL
        control audit as the system actor ``runbook_migration``.

        :meth:`startup` passes ``project_in_background=True``: the conversion (steps 1
        to 6, at most 200 documents, no model call) runs inline, and the RAG
        reprojection (step 7, which embeds the whole Published corpus) runs as a
        tracked background task (:meth:`_start_runbook_projection`), so a slow or
        unreachable embedding provider never delays the API. Until it completes the
        retriever excludes untagged legacy runbook chunks (#9). A failure is logged by
        the caller and the next start resumes."""
        from .engine.runbook_migration import run_runbook_migration

        # The corpus side of the migration: ``runbook-library:`` ids replace the legacy
        # runbook ids on purpose. Recorded before any projection (idempotent, and never
        # over a newer build's marker), so neither this build nor an older or newer one
        # reads the replacement as corpus loss.
        record = getattr(getattr(self, "rag", None), "record_runbook_corpus_migration", None)
        if callable(record):
            await record()
        outcome = await run_runbook_migration(
            library=self.runbook_library,
            legacy=self.legacy_procedures,
            audit=self.control_audit,
            prefs=self.prefs,
            projector=self._project_runbook_corpus,
            project=not project_in_background,
        )
        if project_in_background and not outcome.projection_completed:
            self._start_runbook_projection()
        legacy_dir = getattr(getattr(self.prefs, "playbooks", None), "dir", None)
        if legacy_dir:
            logger.warning(
                "Preferences.playbooks.dir is set: its procedure files were converted into "
                "runbooks once, the setting is ignored from now on and can be removed."
            )
        return outcome

    def _start_runbook_projection(self) -> asyncio.Task[Any] | None:
        """Run the migration's pending RAG projection (step 7) as a tracked tenant
        writer: a factory reset or shutdown cancels it (``cancel_mutation_tasks``) and
        the next start resumes it from the marker. Returns the task, or ``None`` when
        writes are fenced (a reset is running) or one is already running."""
        running = getattr(self, "_runbook_projection_task", None)
        if running is not None and not running.done():
            return running
        from .engine.runbook_migration import resume_runbook_projection

        async def _project() -> bool:
            try:
                done = await resume_runbook_projection(
                    library=self.runbook_library, projector=self._project_runbook_corpus,
                )
            except Exception as exc:  # noqa: BLE001 - resumed at the next start
                logger.warning("Runbook RAG projection did not finish (%s); it resumes at the next start", exc)
                return False
            if done:
                logger.info("Runbook RAG projection completed")
            return done

        try:
            task = self.spawn_mutation_task(_project(), name="runbook-rag-projection")
        except RuntimeError as exc:
            logger.warning("Runbook RAG projection not started (%s); it resumes at the next start", exc)
            return None
        self._runbook_projection_task = task
        return task

    @property
    def cases(self):
        return self._demo.cases if self._demo is not None else self._real_cases

    @property
    def audit(self):
        return self._demo.audit if self._demo is not None else self._real_audit

    @property
    def execution_audit(self):
        """Audit trail for active cases/agents (demo-swapped with the workload)."""
        return self.audit

    @property
    def control_audit(self):
        """Durable audit trail for auth, RBAC, secrets, users and real settings."""
        return self._real_audit

    @property
    def demo_audit(self):
        """The Demo stack's audit store while Demo Mode is on, else None. The audit
        read API (Round 14 SPEC §4.5.5) reads it beside :attr:`control_audit`, so
        real sign-ins and settings changes show next to demo agent rows (D11)."""
        demo = self._demo
        return demo.audit if demo is not None else None

    @property
    def usage_store(self):
        return self._demo.usage_store if self._demo is not None else self._real_usage_store

    @property
    def memory(self):
        return self._demo.memory if self._demo is not None else self._real_memory

    @property
    def proposals(self):
        return self._demo.proposals if self._demo is not None else self._real_proposals

    @property
    def case_threads(self):
        return self._demo.case_threads if self._demo is not None else self._real_case_threads

    @property
    def chat_conversations(self):
        """Per-user Workspace history for the active real/demo state boundary."""
        return (
            self._demo.chat_conversations
            if self._demo is not None
            else self._real_chat_conversations
        )

    @property
    def case_activity(self):
        return self._demo.case_activity if self._demo is not None else self._real_case_activity

    @property
    def case_tasks(self):
        return self._demo.case_tasks if self._demo is not None else self._real_case_tasks

    @property
    def inbox(self):
        return self._demo.inbox if self._demo is not None else self._real_inbox

    @property
    def tuning_store(self):
        return self._demo.tuning_store if self._demo is not None else self._real_tuning_store

    @property
    def campaign_store(self):
        return self._demo.campaign_store if self._demo is not None else self._real_campaign_store

    @property
    def baseline_store(self):
        return self._demo.baseline_store if self._demo is not None else self._real_baseline_store

    @property
    def batch_job_store(self):
        """Active batch-job ledger; demo reads never expose durable tenant jobs."""
        return self._demo.batch_job_store if self._demo is not None else self._real_batch_job_store

    @property
    def shift_handoff(self):
        return self._demo.shift_handoff if self._demo is not None else self._real_shift_handoff

    @property
    def pipeline(self):
        return self._demo.pipeline if self._demo is not None else self._real_pipeline

    @property
    def execution_prefs(self) -> Preferences:
        """Prefs for whichever execution stack is currently active.

        Demo services must receive the sandbox copy, not the persisted tenant prefs:
        among other isolation controls it disables every network-backed enrichment
        provider while preserving the real configuration untouched.
        """
        return self._demo._demo_prefs() if self._demo is not None else self.prefs

    async def update_execution_prefs(self, prefs: Preferences) -> Preferences:
        """Persist normally, or keep the change inside the active demo sandbox."""
        if self._demo is not None:
            return await self._demo.update_execution_prefs(prefs)
        return await self.update_prefs(prefs)

    async def mutate_execution_prefs(
        self, mutate: Callable[[Preferences], Preferences]
    ) -> Preferences:
        """Read-modify-write the active execution preferences without stale appends.

        Real tenant writes use the existing strict persistence + application lock.
        Demo writes remain isolated inside the throwaway sandbox.
        """
        if self._demo is not None:
            return await self._demo.mutate_execution_prefs(mutate)
        return await self.mutate_prefs(mutate)

    @property
    def demo_selection_mode(self) -> str | None:
        """The runbook selection method a person chose while Demo Mode is on (Round 21,
        R21-RBS, SIGNOFF S6), held in the Demo run and never stored; ``None`` when Demo Mode is
        off or no method was chosen in it (the stored method is followed)."""
        if self._demo is None:
            return None
        return self._demo.selection_mode_held()

    def hold_demo_selection_mode(self, mode: str, *, run_id: str | None) -> bool:
        """Hold ``mode`` as the selection method of the Demo run ``run_id`` (Round 21, SIGNOFF
        S6). Nothing is held, and ``False`` returned, when that run is no longer the active one.
        The stored settings are never written."""
        demo = self._demo
        if demo is None or run_id is None or self.demo_run_id != run_id:
            return False
        demo.hold_selection_mode(mode)
        return True

    @property
    def enrichment_settings(self) -> EnrichmentConfig:
        """The enrichment settings the Settings page shows and edits, for the active
        stack (Round 14 SPEC §3.5, wro-01): the stored real settings, or while Demo
        Mode is on the Demo sandbox's own copy. Never :attr:`execution_prefs`' block,
        whose ``enabled`` is forced off in Demo Mode (an isolation control, not a
        setting), so a switch always shows the value its save changes."""
        if self._demo is not None:
            return self._demo.enrichment_settings()
        return self.prefs.enrichment

    async def mutate_enrichment_settings(
        self, mutate: Callable[[EnrichmentConfig], EnrichmentConfig]
    ) -> EnrichmentConfig:
        """Read-modify-write :attr:`enrichment_settings` for the active stack.

        Off Demo Mode the real settings are saved under the prefs lock (the same
        strict persistence as :meth:`mutate_prefs`); while Demo Mode is on the edit
        stays in the Demo sandbox and never reaches the real settings. ``mutate`` is
        a pure edit of the enrichment block (it returns a new model)."""
        if self._demo is not None:
            return await self._demo.mutate_enrichment_settings(mutate)
        saved = await self.mutate_prefs(
            lambda current: current.model_copy(update={"enrichment": mutate(current.enrichment)})
        )
        return saved.enrichment

    @property
    def ingest_service(self):
        return self._demo.ingest_service if self._demo is not None else self._real_ingest_service

    @property
    def standup_service(self):
        return self._demo.standup_service if self._demo is not None else self._real_standup_service

    @property
    def overview_service(self):
        return self._demo.overview_service if self._demo is not None else self._real_overview_service

    @property
    def chat_engine(self):
        # In demo, chat MUST use the demo-bound engine ($0 demo gateway + demo
        # audit/cases) so a chat turn spends no real $, writes no permanent real
        # audit rows, and an in-case chat reads the DEMO case store. Off demo, the
        # real engine — byte-for-byte as before.
        return self._demo.chat_engine if self._demo is not None else self._real_chat_engine

    # ------------------------------------------------------------------ #
    # Chat revamp wiring (SPEC §2, §5.1, §6.1, §9.1).
    # ------------------------------------------------------------------ #
    @property
    def chat_turns(self):
        """The process-local :class:`app.api.routes_chat.ChatTurnRegistry` (running
        turns, concurrency admission, Stop). Imported lazily: the registry lives with
        the chat routes, and this module must not import the HTTP layer at load."""
        registry = self._chat_turns
        if registry is None:
            from .api.routes_chat import ChatTurnRegistry

            registry = self._chat_turns = ChatTurnRegistry()
        return registry

    async def cancel_chat_turns(self) -> int:
        """Cancel every running chat turn and wait (bounded) for each to unwind:
        abort its reservation, persist nothing (factory reset, shutdown)."""
        registry = self._chat_turns
        if registry is None:
            return 0
        return await registry.cancel_all(timeout=_CHAT_TURN_CANCEL_TIMEOUT_S)

    @property
    def reports(self):
        """The chat report store for the active real/demo boundary (SPEC §9.1):
        ``stores.reports.ReportStore`` over the shared KV, or the demo stack's own
        store over the demo KV (purged when Demo Mode is disabled)."""
        if self._demo is not None:
            return self._demo.reports
        store = getattr(self, "_real_reports", None)
        if store is None:
            store = self._real_reports = self._build_reports(self._kv)
        return store

    @staticmethod
    def _build_reports(kv):
        """``ReportStore(kv)``, or None while the reports package is not installed
        (the property retries on the next access)."""
        try:
            from .stores.reports import ReportStore
        except ImportError:
            return None
        return ReportStore(kv)

    @property
    def source_read_limiter(self):
        """Round 20 (LOGS SPEC 4.4): the process's per-source read limiter
        (``engine.source_read_limiter.LIMITER``), configured from the live settings: the refill is
        ``caps.max_log_reads_per_minute_per_source`` and the capacity floor
        ``chat_agent.max_log_reads_per_turn``, both read at each acquire. HUNT and HEALTH read it
        here."""
        from .engine.source_read_limiter import LIMITER, configure

        if not getattr(self, "_source_read_limiter_configured", False):
            configure(self._limiter_rate, self._limiter_floor)
            self._source_read_limiter_configured = True
        return LIMITER

    @property
    def tenant_log_tool_context(self):
        """Round 20 (LOGS-D24, SPEC 4.10): the tenant tool-context factory of the investigator's log
        access v2 (``agents.investigator_logs.tenant_log_tool_context_factory``), built once. It
        reads the tenant objects (``prefs.sources``, ``_real_ingest_service``, ``_real_cases``,
        ``es_client_for_source``) when called, never ``demo_active``. HUNT's lead mode uses it."""
        factory = getattr(self, "_tenant_log_tool_context", None)
        if factory is None:
            from .agents.investigator_logs import tenant_log_tool_context_factory

            factory = tenant_log_tool_context_factory(self)
            self._tenant_log_tool_context = factory
        return factory

    def _limiter_rate(self) -> int:
        return int(self.prefs.caps.max_log_reads_per_minute_per_source)

    def _limiter_floor(self) -> int:
        return int(self.prefs.chat_agent.max_log_reads_per_turn)

    def chat_source_connector(self, source_id: str | None):
        """Resolve the chat request's selected source: ``(connector, owned_client,
        effective_id, effective_name)``. ``None`` connector = the default (primary)
        source. Raises :class:`ChatSourceUnavailable` (route: 422
        ``chat_source_unavailable``) for an explicit id that is unknown, disabled,
        receiver-only or cannot be built. Demo Mode resolves only demo adapters.

        Also the tool context's ``source_resolver``: a tool that names a source gets
        the same answer as the request, and closes ``owned_client`` after use."""
        if not source_id:
            if self.demo_active:
                from .engine.demo_sources import DEMO_SOURCE_SPECS

                spec = DEMO_SOURCE_SPECS["splunk"]
                return None, None, spec.source_id, spec.display_name
            primary = self.execution_prefs.primary_source()
            return (
                None,
                None,
                primary.id if primary is not None else None,
                (primary.display_name or primary.id) if primary is not None else "Primary source",
            )
        if self.demo_active:
            connector = self.demo_source_connector(source_id)
            if connector is None:
                raise ChatSourceUnavailable("The selected source is unavailable for chat.")
            row = next((r for r in self.demo_sources_overlay() if r.get("id") == source_id), {})
            return connector, None, source_id, str(row.get("display_name") or source_id)
        src = next((s for s in self.prefs.sources if s.id == source_id and s.enabled), None)
        if src is None:
            raise ChatSourceUnavailable("The selected source is unknown or disabled.")
        from .connectors.registry import get_registry

        if not get_registry().is_pull(src.source_type):
            raise ChatSourceUnavailable("The selected source does not provide a query surface.")
        try:
            from .connectors.elastic import ElasticConnector
            from .connectors.opensearch import OpenSearchConnector
            from .connectors.wazuh import WazuhConnector
            from .constants import SourceType

            es_client, owned = self.es_client_for_source(src)
            cfg = {**(src.config or {})}
            if src.display_name:
                cfg.setdefault("display_name", src.display_name)
            if src.source_type == SourceType.OPENSEARCH:
                conn = OpenSearchConnector(es_client, config=cfg, connector_id=src.id)
            elif src.source_type == SourceType.WAZUH:
                conn = WazuhConnector(es_client, config=cfg, connector_id=src.id)
            else:
                conn = ElasticConnector(es_client, config=cfg, connector_id=src.id)
        except Exception as exc:  # noqa: BLE001
            raise ChatSourceUnavailable(
                "The selected source could not be prepared for chat."
            ) from exc
        return conn, (es_client if owned else None), src.id, src.display_name or src.id

    def _chat_browse_targets(self, prefs: Preferences | None = None) -> list:
        """Every browse-capable source of the active tenant view (the chat
        ``search_logs`` all-sources fan-out). Lazy: no client is opened here."""
        from .engine.log_rows import demo_browse_targets, tenant_browse_targets

        if self.demo_active:
            return demo_browse_targets(
                self.demo_sources_overlay(), prefs=prefs or self.prefs,
                demo_source_connector=self.demo_source_connector,
            )
        from .connectors.registry import get_registry

        return tenant_browse_targets(
            self.prefs.sources, prefs=prefs or self.prefs, registry=get_registry(),
            es_client_for_source=self.es_client_for_source, ingest_service=self.ingest_service,
        )

    async def _chat_source_health_rows(self) -> list[dict]:
        """The ``GET /api/sources/health`` rows (demo overlay in Demo Mode)."""
        if self.demo_active:
            return self.demo_source_health_overlay()
        from .engine.source_health import sources_health_rows

        return await sources_health_rows(
            self.prefs,
            poller=getattr(self, "poller", None),
            silent_sources=getattr(self, "silent_sources", None),
            cursor_store=getattr(self, "cursor_store", None),
            ingest_service=getattr(self, "ingest_service", None),
            last_event_map=getattr(self, "_source_last_event", {}) or {},
        )

    async def chat_grants(self, request) -> frozenset[tuple[str, str]]:
        """The caller's grants over every pair a chat turn can need: the tool
        catalogue, the console map and the route-level grants (case comments,
        memory, model choice, cost). Resolved once, WITHOUT audit rows (SPEC §5.1).
        The first call of a process builds the tool catalogue and the Help Center index
        off the event loop (Round 13 polish PB3: a cold Case Manager chip read paid both
        on the loop, about 0.3 s); both are no-ops once built."""
        from .agents.chat_tools.registry import warm_catalogue
        from .api.deps import resolve_grants
        from .knowledge import warm_app_knowledge

        await warm_catalogue()
        await warm_app_knowledge()
        return await resolve_grants(request, chat_grant_pairs())

    async def build_chat_tool_context(
        self,
        request,
        body=None,
        *,
        grants: frozenset[tuple[str, str]] | None = None,
        prefs: Preferences | None = None,
        log_source: Any = None,
        source_id: str | None = None,
        case_id: str | None = None,
    ):
        """THE builder of a turn's :class:`~app.agents.chat_tools.base.ChatToolContext`
        (SPEC §2, §5.1), shared by every chat route and Demo Mode.

        Everything comes from the demo-switchable properties, so Demo Mode isolation is
        structural; the demo stack overlays only its extras
        (:meth:`DemoStack.chat_context_extras`). ``body`` is the ``ChatRequest`` (None
        for ``/chat/context``): its ``time_range`` and ``scopes`` bound every tool and
        can never be widened by a tool result (§4.8.4). ``grants`` are resolved here
        when the caller did not already resolve them. ``log_source``/``source_id`` are
        the request's explicitly selected source (None = the primary)."""
        from . import __version__
        from .agents.chat_tools.base import ChatToolContext
        from .agents.chat_tools.intel import bind_enrichment
        from .api.deps import current_username
        from .engine.case_cluster import bind_cluster_for_case

        if grants is None:
            grants = await self.chat_grants(request)
        prefs = prefs or self.execution_prefs
        engine = self.chat_engine
        effective_case = case_id
        if effective_case is None and body is not None:
            effective_case = body.case_id or (body.context.case_id if body.context else None)
        fields: dict[str, Any] = {
            "prefs": prefs,
            "cases": self.cases,
            "audit": self.execution_audit,
            "control_audit": self.control_audit,
            "usage": self.usage_store,
            "rag": getattr(engine, "_rag", None) or self.rag_service,
            "campaigns": self.campaign_store,
            "proposals": self.proposals,
            "tuning": self.tuning_store,
            "baseline": self.baseline_store,
            "noise": self.noise_counters,
            "standup": self.standup_service,
            "memory": self.memory,
            "log_source": log_source if log_source is not None else getattr(engine, "_source", None),
            "source_resolver": self.chat_source_connector,
            "browse_sources": lambda: self._chat_browse_targets(prefs),
            "enrich": bind_enrichment(
                prefs=prefs, secrets=self.secrets, cache=self.cache,
                registry=self.enrichment_registry,
            ),
            "budget_gate": self.budget_gate,
            "demo_active": self.demo_active,
            "grants": frozenset(grants),
            "case_id": effective_case or None,
            "user": current_username(request) or "default",
            "caller": current_username(request) or "",
            "time_range": getattr(body, "time_range", None),
            "context_time_range": _context_time_range(body),
            "app_version": __version__,
            "source_health_rows": self._chat_source_health_rows,
            "scheduler_health": self.scheduler_health,
            "cluster_for_case": bind_cluster_for_case(
                es=self.es, log_source=self.log_source, prefs=prefs,
                query_source_for=self.active_source_for_id,
            ),
            "secrets_status": self.secrets.configured_status,
            # Round 14: ``runbooks`` is the runbook LIBRARY (``list_runbooks`` reads its
            # ``published_catalog``); ``runbook_runs`` the ACTIVE run store (Demo runs in
            # Demo Mode) that ``get_case``'s runbook section reads.
            "runbooks": self.runbook_library,
            "runbook_runs": self.runbook_runs,
            "rule_versions": getattr(self, "rule_versions", None),
            # Round 20 (HUNT-D14): the daily event review's store of the ACTIVE view.
            "hunts": self.active_hunt_store,
            # Round 12 (P1-4): the caller's chat answer ratings, over the ACTIVE chat
            # KV (the demo stack's in Demo Mode), read as aggregates only.
            "chat_feedback": self._chat_feedback_store(),
            "scopes": frozenset(getattr(body, "scopes", None) or ()),
            "source_id": source_id or None,
        }
        if self._demo is not None:
            fields.update(self._demo.chat_context_extras(
                prefs=prefs, query_source_for=self.active_source_for_id,
            ))
        return ChatToolContext(**fields)

    async def active_hunt_store(self, wait: bool = True):
        """The daily event review's store of the ACTIVE view (Round 20, HUNT-D14): the Demo's
        seven computed reports while Demo Mode is on (``engine/demo_hunts.py``), else the real
        ``hunts`` store. ``wait=False`` never waits for the Demo's computation: ``None`` until it
        is done (the starters read it so), and it starts the computation in the background when
        Demo Mode's enable has not (DEMO-6)."""
        if self._demo is not None:
            from .engine import demo_hunts

            if wait:
                return await demo_hunts.demo_store(self)
            store = demo_hunts.computed_store(self)
            if store is None:
                demo_hunts.start_in_background(self)
            return store
        return self.hunt_store

    def _chat_feedback_store(self):
        """The chat feedback store over the ACTIVE chat KV (Round 12, P1-4), or None
        when it cannot be built (the tool then reports it as not measured)."""
        try:
            from .stores.chat_feedback import feedback_store_for

            return feedback_store_for(getattr(self.chat_conversations, "_kv", None) or self.kv)
        except Exception:  # noqa: BLE001 -- a missing store never fails a chat turn
            return None

    @property
    def chat_starters(self):
        """Round 13 (SPEC-chat §3.2.3): the caller-keyed chat starter state store over
        the ACTIVE chat KV (the demo stack's in Demo Mode, so Demo state stays in the
        sandbox). Presentation state only: family ids, opaque keys, counters, times."""
        from .stores.chat_starters import starters_store_for

        return starters_store_for(getattr(self.chat_conversations, "_kv", None) or self.kv)

    @property
    def rag_service(self):
        # In demo, the RAG service is the demo's SHARED (pipeline+chat) vector store so
        # the Knowledge surface reflects the demo corpus; off demo, the real service.
        return self._demo.rag_service if self._demo is not None else self.rag

    @property
    def noise_counters(self):
        # In demo, the Noise-Reduction funnel reads the DEMO counters so it reflects the
        # demo's ingested→clustered volume (the demo sink records into
        # ``DemoStack.noise_counters``); off demo, the real store — byte-identical.
        # The REAL poller/ingest sink always writes ``_real_noise_counters`` directly (see
        # ``_noise_and_baseline_sink``), so demo traffic never pollutes real counters and a
        # ``disable_demo`` purge of the demo store leaves real counters intact.
        return self._demo.noise_counters if self._demo is not None else self._real_noise_counters

    def _wire(self) -> None:
        es = self.es
        # OWN-state backend (Epoch A): cases/audit/usage/config/cursor live EITHER
        # in Elasticsearch (default) or a SQL database (sqlite/postgres). The
        # agent's read-only LOG surface always stays on the connector layer below.
        self._build_state_backend()
        # Round-3 Wave-2 (F9): construct the wave-1 KV stores BEFORE the gateway so the
        # operator PriceOverlayStore + a pre-flight BudgetGate are LIVE on every LLM
        # call. These stores depend only on self._kv (set in _build_state_backend just
        # above), so building them here is safe and they are NOT rebuilt later — the
        # later _build_wave1_stores() call below is removed in favour of this one.
        self._build_wave1_stores()
        # Round-4 Wave-3: the 4 KV stores (tuning ledger / campaign list /
        # anomaly-baseline sketch / batch-job registry) over the SAME shared KV. Tuning,
        # campaign, and baseline are enabled by current defaults; async Batch remains
        # opt-in. Built here so a live handle survives every _wire() rebuild (same
        # rationale as the Round-3 stores). Store construction itself performs no engine
        # work; Wave-4 schedulers start later and honour the live feature gates.
        self._build_round4_stores()
        # Round-5 (G7): per-user custom-dashboard store over the SAME shared KV — no new
        # index/table/migration. Built here so a live handle survives every _wire()
        # rebuild, exactly like the Round-3/4 stores. Advisory presentation state only
        # (#3-safe); never read by case_manager.decide().
        self._build_round5_stores()
        # Round-7: durable Noise-Reduction counter store over the SAME shared KV — no new
        # index/table/migration. Built here (BEFORE the poller/ingest service below) so its
        # ``record`` is available to wire as their fail-open counter sink, and so a live
        # handle survives every ``_wire()`` rebuild like the Round-3/4/5 stores. Advisory
        # presentation state only (#3-safe); never read by case_manager.decide().
        self._build_round7_stores()
        from .engine.jobs import JobRunner
        from .stores.jobs import JobStore

        self._jobs = JobStore(self._kv)
        if self._job_runner is None:
            self._job_runner = JobRunner(self, self._jobs)
        else:
            self._job_runner.state = self
            self._job_runner.store = self._jobs
        # Drop any memoised batch service so it re-binds to the freshly-built store +
        # gateway on the next access (a credential change rebuilds both).
        self._batch_service = None
        from .engine.budget import BudgetGate

        # Read-only pre-flight ceiling: reads the live BudgetConfig + usage ledger. A
        # block raises GatewayError → fail-to-human (never closes a case, #3). Demo/$0
        # calls bypass it inside the gateway. Fail-open on a ledger glitch.
        self.budget_gate = BudgetGate(
            get_budget=lambda: self.prefs.budget, usage_store=self._real_usage_store
        )
        self.gateway = LLMGateway(
            self.secrets, self._real_usage_store, self._provider_overrides,
            price_overlay=self.price_overlay, budget_gate=self.budget_gate,
            custom_models=self.custom_models,
            discounted_policy=lambda: self.prefs.batch,
            provider_health=self._provider_health,
            # The operator's circuit-breaker policy, read per call (like the discount
            # policy above) so a settings change takes effect without a rewire. Without
            # this the ``resilience`` block would be a fully persisted, schema-exposed,
            # Console-editable section that NOTHING reads: the tracker would run on its
            # mirrored defaults forever and ``/api/diagnostics/health`` would report a
            # policy the operator never configured. A default-constructed block is
            # byte-identical to those mirrored defaults and leaves ``enforce`` off, so
            # wiring it changes nothing for a deployment that never edits it (#5).
            resilience_policy=lambda: self.prefs.resilience,
        )
        # Auth service (Wave 2). Disabled unless secrets.auth_enabled — the no-auth
        # "old version" is the default. Building it is cheap and re-runs on rewire.
        from .auth.service import AuthService

        self.auth = AuthService(
            enabled=self.secrets.auth_enabled,
            jwt_secret=self.secrets.auth_jwt_secret or "",
            token_hours=self.secrets.auth_token_hours,
            users=self.secrets.auth_user_map(),
            admin_username=self.secrets.auth_admin_username,
            mfa_enforce_roles=list(getattr(getattr(self.prefs, "mfa", None), "enforce_for_roles", []) or []),
        )
        # Multi-USER store (Wave 1) over the SAME KV the MEMORY/PROPOSAL stores use
        # — no new index/table/migration. Seeded + folded into AuthService during
        # async startup() (and after user-mgmt mutations) via refresh_users().
        self.users = self._build_users()
        # Session registry (Wave 3) over the SAME shared KV — no new index/table.
        # Persisted so it survives _wire() rebuilds. The async revocation/expiry
        # check runs in the deps layer (require_auth) against this store; the per-user
        # token_version snapshot is folded into AuthService (set_session_versions).
        self.sessions = self._build_sessions()
        # Operator MEMORY store (durable trusted facts). Backed by the SAME KV the
        # config/cursor stores use for the active backend (SQL: SqlKVStore; ES: a
        # thin EsKVStore over the config index) — no new index/table/migration.
        self._real_memory = self._build_memory()
        # Frozen investigation fixtures for the replay harness. Over the SAME shared KV
        # as the MEMORY store — no new index/table/migration. It is written ONLY by the
        # observational capture sink below and read only by the replay job / its
        # read-only routes.
        self.replay_fixtures = self._build_replay_fixtures()
        # Agent-DRAFTED proposals awaiting human approval (HITL). Backed by the SAME
        # KV as the MEMORY store — no new index/table/migration.
        self._real_proposals = self._build_proposals()
        # Per-USER personal preferences (Wave 7: pervasive customization — saved
        # views, per-table column state, theme mode). Backed by the SAME KV as the
        # MEMORY store — keyed by user_id, 'default' bucket when auth is off, no new
        # index/table/migration. Merged ORG ← USER by the cascade resolver.
        self.user_prefs = self._build_user_prefs()
        # Round-3 Wave-1 collaboration / notification / RBAC / pricing / shift-handoff
        # stores. Each mirrors the user_prefs/memory/sessions template EXACTLY:
        # backend-agnostic over the SAME shared KV (no new index/table/migration),
        # read-modify-write, never raises (degrades to a safe default). They hold ONLY
        # collaboration/notification/observability/pricing data — NONE feeds the
        # deterministic case_manager.decide() (#3); every free-text field they persist
        # is PLAIN data the UI render-escapes (#9). Built here (after user_prefs) so a
        # live handle survives every _wire() rebuild, just like sessions/user_prefs.
        # NOTE (Round-3 Wave-2): _build_wave1_stores() is now called EARLY (just before
        # the LLM gateway, above) so the PriceOverlayStore + BudgetGate are live on every
        # LLM call. It is NOT re-called here — re-calling would mint a fresh PriceOverlay
        # handle the already-built gateway would not see.
        # Case-number sequence store (F7) over the SAME shared KV — no new index/table.
        self.case_seq = self._build_case_seq()
        self.rag = self._build_rag()
        # The agent's read-only log surface as a connector (source-agnostic). The
        # poller, the es_query tool (via pipeline/chat) read through this. Behaviour
        # is identical to the legacy direct-ES path; swapping the primary source
        # type later re-points the whole graph here.
        self.log_source = self._build_log_source()
        self._real_pipeline = InvestigationPipeline(
            es, self.secrets, self.cache, self.gateway, self.rag, self._real_cases, self._real_audit,
            source=self.log_source, memory=self._real_memory,
            tuning_store=self._real_tuning_store,
            seq_store=self.case_seq,
            # Round 5 (Coupling-F): the realtime EventBus is a module-global singleton
            # already available here, so inject it at construction (an optional ctor
            # kwarg) rather than the post-hoc setter it used to be. ``notifier`` +
            # ``automation`` still setter-inject BELOW because they depend on
            # collaborators built AFTER the pipeline — the _wire() ordering (#6) is
            # preserved; only this already-available collaborator moves to the ctor.
            event_bus=self.event_bus,
            investigation_gate=self.investigation_gate,
            investigation_registry=self.investigation_registry,
            case_locks=self.case_locks,
            mutation_task_spawner=self.spawn_mutation_task,
            # Forward fixture capture for the replay harness. Wired ONLY on the real
            # pipeline: demo traffic is synthetic and must never enter a replay corpus.
            fixture_sink=self.replay_fixtures.sink,
            # Round 14 (SPEC §4.10.4, §4.10.9): the matchable runbook catalog the
            # investigator's guidance is chosen from, and the post-investigation
            # attachment of the matching runbook to a case that needs a person.
            runbook_catalog=self._runbook_catalog,
            runbook_attacher=self._attach_runbook_to_real_case,
            # Round 20 (LOGS-D24): the investigator's tool context, bound to the TENANT objects
            # (never to the Demo switch): a real alert pushed while Demo Mode is on is
            # investigated against tenant sources and the real case store only.
            log_tool_context=self.tenant_log_tool_context,
        )
        # Round 19 (EVR, 4.4): what the events routing gate reads (the realtime baseline when
        # learning is on, the enrichment cache, the budget gate for the events share, the audit
        # for its once-a-day row). Read only; never a provider or model call.
        from .engine.events_routing import EventRoutingContext

        self._real_pipeline.routing_signals = EventRoutingContext(
            baseline=self._routing_baseline, cache=self.cache,
            budget_gate=lambda: self.budget_gate, audit=self._real_audit,
        )
        self._real_chat_engine = ChatEngine(
            es, self.gateway, self._real_audit, self._real_cases, self.rag,
            source=self.log_source, memory=self._real_memory, threads=self._real_case_threads,
        )
        self._real_standup_service = StandupService(
            es, self.gateway, self._real_audit,
            cases=self._real_cases, shift_handoff=self._real_shift_handoff,
        )
        self._real_overview_service = OverviewService(self.gateway, self.secrets, self.cache, self._real_audit)
        # Round 4: fan the poller out across EVERY enabled PULL source (not just the
        # primary). The PollerManager owns N per-source Pollers (the primary child
        # wraps ``self.log_source``; non-primary sources get their own #1-safe
        # per-source client + connector). It IS ``self.poller`` and preserves the
        # single Poller's external contract (start/stop/poll_once/_source/_attach).
        from .engine.poller_manager import PollerManager

        self.poller = PollerManager(self)
        # Shared ingest path for PUSH receivers (webhook/syslog/queues/…): the same
        # correlate → case path the poller uses.
        self._real_ingest_service = IngestService(
            self._real_cases, self._real_audit, self._real_pipeline, self.get_prefs
        )
        # Fire-and-forget outbound notifications (F5 / Wave 4). Built AFTER the case
        # stores so the case-creation pipeline + lifecycle routes can fire it post-save.
        # It never blocks or alters the case decision (#3).
        from .notifications.dispatch import NotificationService

        self.notifications = NotificationService(
            get_prefs=self.get_prefs, secrets=self.secrets, cache=self.cache, audit=self._real_audit,
            inbox=self._real_inbox, notif_prefs=self.notif_prefs,
            users=self.users, event_bus=self.event_bus,
        )
        # Let the pipeline reach the dispatcher (post-save, fire-and-forget hook).
        self._real_pipeline.notifier = self.notifications

        # Threshold automation (F10 / Wave 6): post-decision, #3-safe. It runs AFTER
        # apply()+save and may ONLY tag/recommend/notify/queue a re-investigation
        # (which re-runs decide())/open a HITL Proposal — never set status/close.
        from .engine.threshold_automation import ThresholdAutomation, bind_runbook_automation

        # Round 14 (SPEC §4.10.16): a ``run_playbook`` rule attaches a runbook.
        attach_runbook, migrated_procedures = bind_runbook_automation(self)
        self.automation = ThresholdAutomation(
            self._real_proposals, self._real_audit,
            notify=self._automation_notify,
            attach_runbook=attach_runbook,
            migrated_procedures=migrated_procedures,
        )
        self._real_pipeline.automation = self.automation
        # Round 15 (SPEC D6.3): the auto-close review sample, after every other
        # post-decision hook. Real cases, the real ledger and the control audit.
        self._real_pipeline.review_sampler = self._real_review_sampler()
        # Round 17: the runbook trials, after every other post-decision hook (a
        # snapshot of the decided run, handed to a tracked background task; #3).
        self._real_pipeline.trial_shadow = self.real_trial_shadows
        # (The realtime EventBus is now injected at pipeline CONSTRUCTION above — Round 5
        # Coupling-F — instead of this post-hoc setter. The bus is the module-global
        # singleton, best-effort + #3/#11-safe, and a no-op when realtime is off.)

        # Round-4 Wave-4: wire the EVENT-feed detection-funnel hook onto the poller so a
        # ``role=events`` feed is routed to the funnel (aggregate→rules→anomaly→batched
        # detection) INSTEAD OF the realtime correlate — but ONLY when batch + baseline
        # are BOTH enabled (checked live inside the poller). Default OFF → the poller
        # never calls the hook and the realtime path is byte-identical. Rebuilt on _wire()
        # (fresh baseline model). Best-effort — a rewire never breaks on this assignment.
        self._funnel_baseline = None
        # Autopilot overhaul (A4): reset the realtime baseline producer too so it re-warms
        # from the (possibly rebuilt) baseline_store on next observe. Cheap — it is lazily
        # rebuilt on first tick. The per-source silence clock (``_source_last_event``)
        # deliberately SURVIVES a rewire.
        self._realtime_baseline = None
        try:
            # Assign the hook DIRECTLY to the PRIMARY child so correctness does not depend
            # on a subsequent rebuild() running first (FINDING #8). The poller-concurrency
            # owner (H2) propagates the SAME ``_event_funnel`` attribute to ALL fan-out
            # children inside rebuild()/_build_child_for — the attribute name/contract is
            # kept stable so both edits compose.
            self.poller._primary._event_funnel = self._route_event_feed
        except Exception as exc:  # noqa: BLE001 — funnel wiring must never break a rewire
            logger.warning("event-funnel hook wiring failed (%s); routing disabled", exc)

        # Round-7: wire the Noise-Reduction counter sink onto BOTH ingest paths as SEPARATE
        # statements ALONGSIDE the EVENT-feed funnel above (P0 name-collision avoidance —
        # this never replaces ``_event_funnel``). ``PollerManager.set_noise_sink`` fans the
        # store's ``record`` out to EVERY child (primary + non-primary) and re-propagates it
        # on ``rebuild()`` (so a source edit keeps it wired — no re-attach needed); the push
        # ``IngestService`` records directly. Fail-open: the poll/ingest path is byte-identical
        # when the sink is unset, and a counter-wiring glitch never breaks a rewire.
        try:
            # Autopilot overhaul (A4): the sink is now a COMPOSITE — the durable
            # Noise-Reduction counters (Round-7) PLUS the realtime baseline producer
            # (per-source ingest volume for silent-source / flood detection). Both are
            # advisory + fail-open; the counter behaviour is byte-identical (the baseline
            # branch is a pure additive observer that never raises into the poll/ingest
            # path). ``noise_counters.record`` still receives the FULL payload unchanged.
            self.poller.set_noise_sink(self._noise_and_baseline_sink)
            self._real_ingest_service._noise_sink = self._noise_and_baseline_sink
        except Exception as exc:  # noqa: BLE001 — counter wiring must never break a rewire
            logger.warning("noise-counter sink wiring failed (%s); counters disabled", exc)

    async def _automation_notify(self, case, trigger: str) -> list[dict[str, Any]] | None:
        """Automation NOTIFY action → dispatch through the existing notification
        service. Returns the per-channel results (``[{"ok": bool, "detail": str,
        ...}]``) the action's audit outcome is read from
        (``ThresholdAutomation._maybe_notify``), or ``None`` when no notification
        service is wired. Never raises into the case path: the service's ``dispatch``
        catches every channel and dispatch failure itself.

        The in-app inbox copy is always one of the service's results, and it reports
        ``ok`` even when it was due for nobody (``"no recipients"``: no assignee, no
        mention, no subscribed role member). Such a copy went out to no one, so it is
        left out here, as a channel skipped inside its dedup window is: it never counts
        as a channel the notification was sent on, and a notify action whose only
        configured channel failed reads ``failure``, not ``partial``. The copy's own
        NOTIFICATION row is unchanged."""
        notifier = getattr(self, "notifications", None)
        if notifier is None:
            return None
        from .notifications.inapp import INAPP_NOT_DUE_DETAILS

        results = await notifier.dispatch(case, trigger)
        if not isinstance(results, list):
            return results
        # ``InAppChannel.send``'s own not-due details.
        return [
            r for r in results
            if not (isinstance(r, dict) and r.get("type") == "in_app"
                    and r.get("ok") is True and r.get("detail") in INAPP_NOT_DUE_DETAILS)
        ]

    # ------------------------------------------------------------------ #
    # Runbooks in the agent path (Round 14 SPEC §4.10.4, §4.10.9, §4.10.18)
    # ------------------------------------------------------------------ #
    async def _runbook_catalog(self):
        """The matchable runbook catalog both pipelines choose the investigator's
        guidance from: every built-in and the live version of every Published operator
        runbook, a built-in a Published copy replaces left out (``runbook_runs.
        load_catalog`` over the REAL library, which the Demo pipeline reads too, D45).
        The library view carries no Demo overlay hook, so the real pipeline never
        matches on Demo rule names; the Demo stack adds its overlay itself. A library
        read failure raises (the investigation then runs with no runbook)."""
        from types import SimpleNamespace

        from .engine.runbook_runs import load_catalog

        return await load_catalog(SimpleNamespace(runbook_library=self.runbook_library))

    def runbook_catalog_overlay(self, entries):
        """The matchable built-ins as the ACTIVE stack sees them: unchanged on the real
        stack, and with the Demo rule names mapped onto the built-ins that cover them
        while Demo Mode is on (``demo_runtime.overlay_demo_runbooks``), so a Demo case
        is matched to the runbook its storyline calls for. Read by the attachment
        path's catalog (``runbook_runs.load_catalog``) when it is given this state."""
        demo = self._demo
        if demo is None:
            return tuple(entries)
        from .engine.demo_runtime import overlay_demo_runbooks

        return overlay_demo_runbooks(entries)

    async def _attach_runbook_to_real_case(self, case) -> None:
        """The REAL pipeline's post-investigation attachment (SPEC §4.10.4). The run
        engine binds the ACTIVE stack's run store, audit and settings, so while Demo
        Mode is on a real case is not attached here (its run and audit row would land
        in the Demo stack and vanish with it). Its id is kept instead and the
        attachment runs when Demo Mode ends (``_drain_deferred_runbook_attachments``),
        against the case as it is stored then. Never raises."""
        if self._demo is not None:
            self._defer_runbook_attachment(str(getattr(case, "case_id", "") or ""))
            return
        from .engine.runbook_runs import reevaluate_case

        await reevaluate_case(self, case, trigger="investigation")

    def _defer_runbook_attachment(self, case_id: str) -> None:
        """Keep a real case's post-investigation attachment until Demo Mode ends.
        Bounded: past ``_RUNBOOK_ATTACH_DEFERRED_MAX`` ids the oldest is dropped (and
        logged); that case is attached by its next status, tag or verdict change."""
        if not case_id:
            return
        deferred = self._runbook_attach_deferred
        deferred.pop(case_id, None)
        deferred[case_id] = None
        while len(deferred) > _RUNBOOK_ATTACH_DEFERRED_MAX:
            dropped = next(iter(deferred))
            deferred.pop(dropped, None)
            logger.warning(
                "Runbook attachment for real case %s not kept: more than %d real cases "
                "were investigated while Demo Mode was on",
                dropped[:80], _RUNBOOK_ATTACH_DEFERRED_MAX,
            )
        logger.info(
            "Runbook attachment for real case %s deferred until Demo Mode ends",
            case_id[:80],
        )

    def _start_deferred_runbook_attachments(self) -> asyncio.Task[Any] | None:
        """Start attaching the real cases kept while Demo Mode was on (one tracked
        background task; a running drain picks up whatever is kept meanwhile). Not
        started while the factory-reset fence is closed: the ids stay kept, and the
        drain re-reads each case, so a case a reset removed is skipped."""
        if self._demo is not None or not self._runbook_attach_deferred:
            return None
        running = self._runbook_attach_drain
        if running is not None and not running.done():
            return running
        try:
            task = self.spawn_mutation_task(
                self._drain_deferred_runbook_attachments(), name="runbook-attach-after-demo",
            )
        except RuntimeError as exc:
            logger.info("Deferred runbook attachments not started: %s", exc)
            return None
        self._runbook_attach_drain = task
        return task

    async def _drain_deferred_runbook_attachments(self) -> None:
        """Attach the matching runbook to each real case kept while Demo Mode was on,
        oldest first, through the same engine call as the live trigger. Each case is
        read again from the real store, so the run engine re-checks it (a case
        closed or removed since gets nothing). Stops, keeping the rest, as soon as
        Demo Mode is on again. Never raises."""
        from .engine.runbook_runs import reevaluate_case

        deferred = self._runbook_attach_deferred
        while self._demo is None and deferred:
            case_id = next(iter(deferred))
            try:
                case = await self._real_cases.get(case_id)
            except Exception as exc:  # noqa: BLE001 (one unreadable case never stops the rest)
                logger.warning(
                    "Deferred runbook attachment for real case %s skipped: %s", case_id[:80], exc,
                )
                case = None
            if self._demo is not None:
                break  # Demo Mode is on again: this id stays kept for the next drain
            deferred.pop(case_id, None)
            if case is not None:
                await reevaluate_case(self, case, trigger="investigation")

    def _demo_runbook_attacher(self, demo_stack):
        """The Demo pipeline's post-investigation attachment, bound to ``demo_stack``:
        it attaches only while that stack is the active one, so a Demo investigation
        that finishes after Demo Mode ended (or was reset) writes nothing anywhere."""
        async def attach(case) -> None:
            if self._demo is not demo_stack:
                logger.info(
                    "Runbook attachment for Demo case %s dropped: that Demo stack is no longer active",
                    str(getattr(case, "case_id", ""))[:80],
                )
                return
            from .engine.runbook_runs import reevaluate_case

            await reevaluate_case(self, case, trigger="investigation")

        return attach

    async def _automation_cluster_for_case(self, case):
        """Rebuild a cluster for a stored case (read-only): the shared
        :func:`app.engine.case_cluster.cluster_for_case`, with the real stack's
        dependencies and stored reconstruction on (Round 16 B06).

        The deferred-candidate drain and the bulk reinvestigate job used to rebuild a
        push or deleted source's events with one timestamp and one rule, which
        saturated velocity, dropped diversity and changed the deterministic risk the
        decision reads; an aged-out pull case failed in the job while the route
        rebuilt it. Delegating gives the drain, the job and ``POST
        /api/cases/{id}/reinvestigate`` the same cluster, so the same stored case scores
        the same. ``self.prefs`` and ``self.poller.source_for_id`` (never the Demo
        switching accessors): both callers work on the real stack. Returns ``None``
        only when nothing can be rebuilt."""
        from .engine.case_cluster import cluster_for_case as engine_cluster_for_case

        query_source = (
            self.poller.source_for_id(case.source_id) if case.source_id else self.log_source
        )
        return await engine_cluster_for_case(
            case,
            es=self.es,
            log_source=self.log_source,
            prefs=self.prefs,
            query_source=query_source,
            allow_stored_reconstruction=True,
        )

    async def cluster_for_case(self, case):
        """Public PollerHost seam for durable deferred-candidate reconstruction."""
        return await self._automation_cluster_for_case(case)

    def _is_sql_backend(self) -> bool:
        return self.secrets.state_backend in ("sqlite", "postgres")

    def is_sql_backend(self) -> bool:
        """Public alias for :meth:`_is_sql_backend` — the ``ResetHost`` seam the reset
        engine uses to pick the SQL-truncate vs ES-delete clear path (Round 5)."""
        return self._is_sql_backend()

    @property
    def sql_engine(self):
        """The SQLAlchemy async engine when on a SQL state backend (else ``None``) —
        the ``ResetHost`` seam for the SQL-truncate reset path (Round 5)."""
        return self._sql_engine

    def _build_state_backend(self) -> None:
        """Wire the suite's OWN-state stores per ``secrets.state_backend``.

        Default (``elasticsearch``): the ES-backed stores over ``self.es``,
        exactly as before. SQL (``sqlite``/``postgres``): build (or reuse) an
        async SQLAlchemy engine from ``state_db_url`` and wire the Sql* repos.
        Either way the resulting attributes (usage_store/audit/cases/cursor_store/
        config_store) satisfy the same repository interfaces, so every downstream
        caller is unchanged. asyncpg/pgvector are imported lazily, only on the
        postgres path, so this method imports/runs on SQLite with no pg deps."""
        if self._is_sql_backend():
            from .stores.sql import (
                SqlAuditRepository,
                SqlCaseRepository,
                SqlConfigStore,
                SqlCursorStore,
                SqlKVStore,
                SqlUsageRepository,
                build_async_engine,
            )
            from .stores.sql.engine import resolve_db_url

            if self._sql_engine is None:
                url = resolve_db_url(self.secrets.state_backend, self.secrets.state_db_url)
                self._sql_engine = build_async_engine(url)
            engine = self._sql_engine
            kv = SqlKVStore(engine)
            self._kv = kv  # shared KV (also backs the operator MEMORY store)
            self._real_usage_store = SqlUsageRepository(engine)
            self._real_audit = SqlAuditRepository(engine)
            # Round 20 (HEALTH-D12): the Health page counts the real writer's rows only.
            self._real_audit.health_counter = runtime_health.AUDIT_COUNTER
            self._real_cases = SqlCaseRepository(engine)
            self.cursor_store = SqlCursorStore(kv)
            self.config_store = SqlConfigStore(kv)
            logger.info("OWN-state backend: SQL (%s)", self.secrets.state_backend)
            return
        es = self.es
        from .stores.memory import EsKVStore

        # ES backend has no generic KV table; a thin adapter over the config index
        # gives the MEMORY store the same get/put contract the SQL backend provides.
        self._kv = EsKVStore(es)
        self._real_usage_store = UsageStore(es)
        self._real_audit = AuditLogger(es)
        self._real_audit.health_counter = runtime_health.AUDIT_COUNTER
        self._real_cases = CaseStore(es)
        self.cursor_store = CursorStore(es)
        self.config_store = ConfigStore(es)

    def _build_memory(self):
        """Construct the operator MEMORY store over the active backend's KV. The KV
        is set in _build_state_backend, so this always has a valid handle."""
        from .stores.memory import MemoryStore

        return MemoryStore(self._kv)

    def _build_replay_fixtures(self):
        """Construct the replay fixture catalog over the active backend's KV."""
        from .engine.replay.fixtures import ReplayFixtureStore

        return ReplayFixtureStore(self._kv, self.get_prefs)

    def _build_proposals(self):
        """Construct the agent-PROPOSAL store over the active backend's KV (the same
        KV the MEMORY store uses — works on ES + SQL, no new index/table)."""
        from .stores.proposals import ProposalStore

        return ProposalStore(self._kv)

    def _build_user_prefs(self):
        """Construct the per-USER personal-preferences store (Wave 7) over the active
        backend's KV (the same KV the MEMORY/USER stores use — works on ES + SQL, no
        new index/table). Holds saved views, per-table column state, theme mode."""
        from .stores.user_prefs import UserPrefsStore

        return UserPrefsStore(self._kv)

    def _build_wave1_stores(self) -> None:
        """Construct the 8 Round-3 Wave-1 KV-backed stores over the active backend's KV
        (the SAME shared ``self._kv`` the MEMORY/USER/USER-PREFS stores use — works on
        ES + SQL, no new index/table/migration). Each takes only ``self._kv`` so it
        survives every ``_wire()`` rebuild. Called from ``_wire()`` after user_prefs.

        Keying contract for the route layer:
          * case_threads / case_activity / case_tasks — keyed by ``case.case_id``.
          * inbox / notif_prefs — keyed by user_id (None → the shared 'default'
            bucket via the bundled ``normalize_user_id`` when auth is off).
          * custom_roles / price_overlay — ORG-scoped (single 'default' bucket).
        None of these influences the close/escalate decision (#3); every free-text
        field they persist is PLAIN data the UI render-escapes (#9)."""
        from .stores.case_activity import CaseActivityStore
        from .stores.case_tasks import CaseTaskStore
        from .stores.case_thread import CaseThreadStore
        from .stores.chat_conversations import ChatConversationStore
        from .stores.custom_models import CustomModelStore
        from .stores.custom_roles import CustomRoleStore
        from .stores.inbox import InboxStore
        from .stores.notif_prefs import NotificationPrefsStore
        from .stores.price_overlay import PriceOverlayStore
        from .stores.shift_handoff import ShiftHandoffStore

        kv = self._kv
        # Collaboration (#4 collaboration surface beside the authoritative audit trail).
        self._real_case_threads = CaseThreadStore(kv)
        self._real_chat_conversations = ChatConversationStore(kv)
        self._real_case_activity = CaseActivityStore(kv)
        self._real_case_tasks = CaseTaskStore(kv)
        # In-app notification fan-out + per-user delivery prefs (#8).
        self._real_inbox = InboxStore(kv)
        self.notif_prefs = NotificationPrefsStore(kv)
        # Operator-defined RBAC roles (org-scoped); folded into effective_matrix().
        self.custom_roles = CustomRoleStore(kv)
        # Advisory price overlay for the LLM cost LEDGER (#6) — never alters routing.
        self.price_overlay = PriceOverlayStore(kv)
        # Operator-added self-hosted / LiteLLM (OpenAI-compatible) models registered at
        # RUNTIME from the UI. Built here (BEFORE the gateway, like price_overlay) so the
        # gateway can resolve a bare custom model id's base_url + $0 price on every call.
        # Plain config data only; never feeds decide() (#3).
        self.custom_models = CustomModelStore(kv)
        # Shift-handoff action items + acknowledgements (org-scoped).
        self._real_shift_handoff = ShiftHandoffStore(kv)
        # Chat reports (chat revamp SPEC §9.1) over the SAME shared KV: one document
        # per report plus a per-user index, no new index/table/migration. Rebuilt with
        # the KV so it never points at a stale backend.
        self._real_reports = self._build_reports(kv)

    def _build_round4_stores(self) -> None:
        """Construct the 4 Round-4 Wave-3 KV-backed stores over the active backend's KV
        (the SAME shared ``self._kv`` the Round-3 stores use — works on ES + SQL, no new
        index/table/migration). Each takes only ``self._kv`` so it survives every
        ``_wire()`` rebuild, exactly like ``_build_wave1_stores`` above.

        ALL FOUR ARE ADVISORY / PLUMBING and DEFAULT-OFF (their engines only run when the
        matching ``Preferences.{threshold_tuning,campaign,baseline,batch}.enabled`` flag
        is set — the schedulers + feed-routing + API are Wave 4, NOT wired here):
          * tuning_store    — the auto-tuning audit/rollback ledger (never writes a case).
          * campaign_store  — the cross-case campaign list (references case ids only, #4).
          * baseline_store  — the anomaly-baseline sketch state (pure math, #3-safe).
          * batch_job_store — durable async LLM batch-job tracking (exactly-once #6).
        None feeds the deterministic ``case_manager.decide()`` (#3); none recomputes a
        ``cluster_signature`` (#4)."""
        from .stores.baseline import BaselineStore
        from .stores.batch_jobs import BatchJobStore
        from .stores.campaigns import CampaignStore
        from .stores.tuning import TuningStore

        kv = self._kv
        self._real_tuning_store = TuningStore(kv)
        self._real_campaign_store = CampaignStore(kv)
        self._real_baseline_store = BaselineStore(kv)
        self._real_batch_job_store = BatchJobStore(kv)

    def _build_round5_stores(self) -> None:
        """Construct the Round-5 KV-backed stores over the active backend's KV (the SAME
        shared ``self._kv`` the Round-3/4 stores use — works on ES + SQL, no new
        index/table/migration). Each takes only ``self._kv`` so it survives every
        ``_wire()`` rebuild, exactly like ``_build_round4_stores`` above.

        * ``dashboards``   — G7 per-user custom-dashboard layouts (advisory presentation
                             state only).
        * ``rule_versions`` — G6 per-rule immutable version ledger + rollback (a
                             config-adjacent audit ledger; it never writes ``Preferences``
                             itself, never touches a case/verdict/signature, and NEVER
                             imports ``case_manager.decide()`` #3).

        NONE of these feeds the deterministic ``case_manager.decide()`` (#3); every
        dashboard/widget/rule name is PLAIN data the UI render-escapes (#9)."""
        from .stores.dashboards import DashboardStore
        from .stores.rule_versions import RuleVersionStore

        self.dashboards = DashboardStore(self._kv)
        self.rule_versions = RuleVersionStore(self._kv)

    def _build_round7_stores(self) -> None:
        """Construct the Round-7 KV-backed store over the active backend's KV (the SAME
        shared ``self._kv`` the Round-3/4/5 stores use — works on ES + SQL, no new
        index/table/migration). Built here so a live handle survives every ``_wire()``
        rebuild, exactly like ``_build_round5_stores`` above.

        * ``noise_counters`` — durable raw-alert-by-severity ingest counters backing the
          Noise-Reduction funnel ("total alerts by severity → what the AI reduced it to").

        ADVISORY accounting only: it NEVER feeds the deterministic ``case_manager.decide()``
        (#3), recomputes a ``cluster_signature`` (#4), or slows the poll/ingest path (its
        record path is fail-open)."""
        from .stores.noise_counters import NoiseCounterStore
        from .stores.precedent_exclusions import PrecedentExclusionStore
        from .stores.rag_corpus_migration import RagCorpusMigrationStore
        from .stores.rag_health import RagHealthStore

        self._real_noise_counters = NoiseCounterStore(self._kv)
        # Durable RAG projection-health record. ``RagService.last_projection`` is
        # in-process only, so the evidence of a corpus collapse died on restart —
        # which is the first thing an operator does when something looks wrong.
        self._rag_health = RagHealthStore(self._kv)
        # Durable, case-scoped precedent EXCLUSION markers. Without them a force-deleted
        # precedent is re-derived by the very next projection, so the operator's action
        # silently undid itself. Same single-KV-document pattern: no new index, no table,
        # no migration.
        self._precedent_exclusions = PrecedentExclusionStore(self._kv)
        # Intentional RAG corpus migration markers (one KV document per source), so a
        # deliberate source replacement is never read as corpus loss on either side of
        # an upgrade or a rollback.
        self._rag_corpus_migrations = RagCorpusMigrationStore(self._kv)

    @property
    def enrichment_registry(self):
        """The process-wide :class:`app.enrichment.registry.ProviderRegistry`
        singleton (lazy; static manifests, per-request instances). Exposed read-only
        for symmetry so routes can reach it via ``state.enrichment_registry`` without
        constructing or holding anything — it needs no secrets at construction."""
        from .enrichment import get_provider_registry

        return get_provider_registry()

    @property
    def event_bus(self):
        """The active in-process SSE transport.

        Real activity uses the process singleton. Demo activity uses its throwaway,
        history-free bus so live steps reach the presentation without leaving demo
        case ids in the real replay buffer.
        """
        if self._demo is not None:
            return self._demo.event_bus
        from .realtime import get_event_bus

        return get_event_bus()

    def active_source_for_id(self, source_id: str | None):
        """Resolve a query source from the active real or demo tenant view."""
        if self._demo is not None:
            return self.demo_source_connector(source_id or "demo-splunk")
        return self.poller.source_for_id(source_id) if source_id else self.log_source

    # ------------------------------------------------------------------ #
    # Round-4 Wave-3 services — LAZY, wired for Wave-4 to drive. Current defaults
    # enable tuning observation, campaign grouping, and baseline production; async
    # Batch remains opt-in.
    #
    # Each is a thin, constructable/lazy accessor over the Wave-3 KV stores +
    # engine modules. NOTHING here starts a scheduler loop, reroutes an EVENT feed,
    # or makes an LLM call at construction — they are inert until a Wave-4 caller
    # (a route or a nightly loop) explicitly invokes them, AND each engine itself
    # no-ops unless its ``Preferences.{threshold_tuning,campaign,baseline,batch}``
    # block is enabled. None imports ``case_manager`` / calls ``decide()`` (#3) or
    # recomputes a ``cluster_signature`` (#4).
    # ------------------------------------------------------------------ #
    @property
    def threshold_tuner(self):
        """The deterministic nightly threshold-tuning observer, exposed as a bound
        ``run_once`` callable Wave-4 schedules. It reads CLOSED cases + the live
        ``Preferences.threshold_tuning`` block (observation defaults ON; automatic
        writes remain OFF), writes only to the ``tuning_store`` ledger + the HITL
        Proposal queue, and persists an auto-applied config change only when explicitly
        enabled through ``update_prefs`` (config-writer only). It NEVER runs merely by
        constructing this accessor; a scheduler or route must invoke
        ``state.threshold_tuner(...)``.

        Signature mirrors ``engine.threshold_tuner.run_once`` with this AppState's
        stores/writer pre-bound: ``await state.threshold_tuner(prefs, cases, **kw)``."""
        from functools import partial

        from .engine.threshold_tuner import run_once as _run_once

        return partial(
            _run_once,
            proposals=self.proposals,
            audit=self.audit,
            tuning_store=self.tuning_store,
            write_prefs=self.update_execution_prefs,
            mutate_prefs=self.mutate_execution_prefs,
        )

    @property
    def campaign_correlator(self):
        """The deterministic cross-case CAMPAIGN pass, exposed as a bound
        ``correlate_campaigns`` callable Wave-4 schedules. It is a read-time aggregator
        over already-persisted cases (default ON via ``Preferences.campaign``; the
        Wave-4 caller still gates on it), upserted into ``campaign_store``. It NEVER
        investigates, mutates a case, calls an LLM (#6), or touches ``decide()`` (#3).

        Call as ``await state.campaign_correlator(cases, prefs)`` (pass ``cases=None``
        + this AppState's case store to page the trailing window)."""
        from functools import partial

        from .engine.campaigns import correlate_campaigns

        return partial(correlate_campaigns, cases_store=self.cases)

    def build_baseline_engine(self):
        """Construct a fresh streaming anomaly-BASELINE model from the live
        ``Preferences.baseline`` config (default ON). Pure math advisory PRODUCER — it
        holds per-(signature, bucket) sketches in memory and is warmed/flushed via the
        ``baseline_store`` snapshot/restore bridge by the Wave-4 caller. NOTHING runs at
        construction; #3/#4/#6-safe. A fresh instance per call (the caller owns warming
        it from ``baseline_store.snapshot()``)."""
        from .engine.baseline import BaselineEngine

        return BaselineEngine(getattr(self.prefs, "baseline", None))

    def build_batch_provider(self, name: str):
        """Construct a batch-inference provider (``anthropic`` | ``openai``) with this
        deployment's API key + any ``base_url`` override, for the Wave-4 batch service to
        submit/poll. Reads ``self.secrets`` live; makes NO network call at construction.
        Raises ``KeyError`` on an unknown provider name."""
        from .llm.batch import make_batch_provider

        key = ""
        base_url = None
        if name == "anthropic":
            key = self.secrets.anthropic_api_key or ""
        elif name == "openai":
            key = self.secrets.openai_api_key or ""
            base_url = getattr(self.secrets, "openai_base_url", None) or None
        return make_batch_provider(name, api_key=key, base_url=base_url)

    @property
    def batch_service(self):
        """The durable BATCH-inference service (submit / poll / process), lazily built
        over the REAL ``batch_job_store`` + the batch-provider factory + the ONE LLM gateway
        ledger (#6 — exactly one UsageDoc per result, deduped by ``custom_id``). Default
        OFF via ``Preferences.batch``; the Wave-4 caller gates + drives it. Nothing runs
        at boot; the service holds no open connections until ``submit``/``poll`` is
        called. Memoised on the AppState (rebuilt on ``_wire()`` since it references the
        rebuilt store/gateway)."""
        svc = getattr(self, "_batch_service", None)
        if svc is None:
            svc = _BatchJobService(
                # Batch submission/polling is an out-of-band production scheduler and
                # remains disabled while Demo Mode is active.  Keep the service pinned
                # to the durable store; demo read routes use the active property above
                # and therefore expose an isolated, empty job list.
                store=self.real_batch_job_store,
                gateway=self.gateway,
                make_provider=self.build_batch_provider,
                get_prefs=self.get_prefs,
                reenter=self._reenter_detections,
                state=self,
            )
            self._batch_service = svc
        return svc

    # ------------------------------------------------------------------ #
    # Round-4 Wave-4 — EVENT-feed detection-funnel driver + gated schedulers.
    # ------------------------------------------------------------------ #
    async def _route_event_feed(self, events: list, prefs: Preferences) -> bool:
        """Route one EVENT feed's batch through the detection funnel (Wave-4).

        The poller calls this ONLY when batch + baseline are both enabled (it gates
        before calling). We run the cheap-first funnel (aggregate→rules→anomaly) over a
        long-lived, warmed baseline model, turn the survivors into an aggregate-only,
        fenced BATCH request set (#7/#9), and SUBMIT it out-of-band to the batch service
        (the batch-jobs scheduler later polls + folds the confirmations back into the
        SAME correlate→pipeline path, #4). Returns ``True`` only after an explicit
        no-candidate outcome or a durable local Batch outbox write. Failures propagate
        to the Poller so the contributing cursor remains untouched and work retries."""
        if not events:
            return True
        import copy

        from .engine import event_detection as evdet

        # Stage baseline observations on a private clone. If provider validation or the
        # durable local outbox write fails, this clone is discarded: replay sees the
        # exact pre-tick baseline and cannot consume a candidate twice into history.
        current_baseline = await self._ensure_funnel_baseline()
        staged_baseline = copy.deepcopy(current_baseline)
        candidates = evdet.funnel(events, prefs, staged_baseline)
        if not candidates:
            self._funnel_baseline = staged_baseline
            await self._flush_funnel_baseline(
                staged_baseline, candidates, events, prefs
            )
            return True
        requests = evdet.build_batch(candidates, prefs)
        if not requests:
            self._funnel_baseline = staged_baseline
            await self._flush_funnel_baseline(
                staged_baseline, candidates, events, prefs
            )
            return True
        provider, model = evdet.target_for_funnel(prefs)
        # Persist survivors + requests to the LOCAL outbox before any provider call.
        serialised = {c.custom_id: evdet.candidate_to_json(c) for c in candidates}
        await self.batch_service.submit(provider, model, requests, candidates=serialised)
        # Publish/flush staged learning only after local outbox acceptance.
        self._funnel_baseline = staged_baseline
        await self._flush_funnel_baseline(
            staged_baseline, candidates, events, prefs
        )
        return True

    async def _reenter_detections(self, job, results) -> int:
        """Re-enter LLM-CONFIRMED event-detections into the SAME pipeline path (#4/#3).

        Called by the batch scheduler AFTER ``process_results`` records the ledger (#6).
        Reconstructs the persisted funnel candidates for THIS job, maps the batch results
        (by ``custom_id``) onto the confirmed ones via
        :func:`event_detection.results_to_candidates` (fail-closed: an unconfirmed /
        unparseable result is NOT re-entered), and feeds each confirmed cluster through the
        EXISTING pipeline entry — ``register_candidate`` (idempotent, visible, $0) then
        ``investigate_cluster`` — so it acquires the SAME ``cluster_signature`` the normal
        correlate path would (#4), attaches to any open case for that signature, and runs
        the UNCHANGED deterministic ``decide()`` inside ``investigate_cluster`` (#3 — this
        method NEVER calls decide() directly). An entirely-suppressed cluster is dropped
        (the same defence-in-depth gate the realtime path uses). Returns the number of
        clusters investigated; operational failures propagate to the durable Batch
        re-entry lease so the scheduler can retry instead of losing the detection.

        Gated by the same default-OFF batch/detection toggle as the funnel; a job with no
        persisted candidates (a plain investigation batch) re-enters nothing."""
        from .constants import OPEN_CASE_STATUSES, SourceSurface
        from .engine import event_detection as evdet
        from .engine.cost_gate import passes_suppression
        from .engine.ingest import is_attach_only

        prefs = self.prefs
        if not (getattr(getattr(prefs, "batch", None), "enabled", False)
                and getattr(getattr(prefs, "baseline", None), "enabled", False)):
            return 0
        raw_candidates = getattr(job, "candidates", None) or {}
        if not raw_candidates:
            return 0
        try:
            candidates = []
            for raw in raw_candidates.values():
                cand = evdet.candidate_from_json(raw)
                if cand is not None:
                    candidates.append(cand)
            if not candidates:
                return 0
            results_by_id = {}
            for res in results or []:
                cid = str(getattr(res, "custom_id", "") or "")
                if cid:
                    results_by_id[cid] = res
            confirmed = evdet.results_to_candidates(candidates, results_by_id)
            if not confirmed:
                return 0
            count = 0
            for cluster, _src in confirmed:
                # Defence-in-depth: an entirely-suppressed cluster is the intended drop
                # (same gate the realtime handle_clusters walks). NEVER drops a single
                # below-floor event (#4) — that concept doesn't apply to a confirmed
                # aggregate detection.
                if not passes_suppression(cluster, prefs):
                    continue
                # register_candidate makes the case idempotent + visible ($0);
                # investigate_cluster runs the ReAct investigation + the UNCHANGED decide()
                # and dedups on the same signature (one open case per signature, #4).
                case = await self._real_pipeline.register_candidate(
                    cluster, SourceSurface.AUTOMATED_SCAN, prefs)
                # Attach-only, as the realtime path (Round 16 B04): an open case that
                # already has a verdict, or that a person moved, keeps its decision; a
                # case the candidate path closed by a declaration needs no run (a run
                # would find no open case and mint a second one, #4).
                status = getattr(case.status, "value", case.status)
                if is_attach_only(case) or str(status) not in OPEN_CASE_STATUSES:
                    continue
                # The candidate is named (``known_case_id``): a person who closes it
                # while the run waits for the gate gets it back as they left it, never
                # a second case with its events (#4); the queued run shows on it.
                await self._real_pipeline.investigate_cluster(
                    cluster, SourceSurface.AUTOMATED_SCAN, prefs,
                    query_source=self.poller.source_for_id(getattr(_src, "id", None)),
                    trigger="detection", known_case_id=case.case_id,
                )
                count += 1
            return count
        except Exception as exc:  # noqa: BLE001 — scheduler persists retry state
            logger.warning("event-detection re-entry failed for job %s: %s", getattr(job, "id", "?"), exc)
            raise

    async def _ensure_funnel_baseline(self):
        """The single long-lived streaming baseline behind the funnel, warmed from the
        persistent baseline_store on first build so the anomaly pass carries history
        across restarts. Built lazily; rebuilt (None) on _wire()."""
        if self._funnel_baseline is None:
            engine = self.build_baseline_engine()
            try:
                series = await self.baseline_store.snapshot()
                for sig, buckets in (series or {}).items():
                    engine.restore(sig, buckets)
            except Exception as exc:  # noqa: BLE001 — a cold baseline is fine
                logger.debug("funnel baseline warm-from-store failed (%s); cold start", exc)
            self._funnel_baseline = engine
        return self._funnel_baseline

    async def _flush_funnel_baseline(
        self, baseline, candidates, events, prefs: Preferences
    ) -> None:
        """Persist the sketches the funnel just touched back to the baseline_store so
        the base improves over time (#4-safe: the store only keys by signature, never a
        cluster_signature recompute). Best-effort; only the signatures observed this
        tick are re-written."""
        try:
            seen: set[str] = {c.signature for c in candidates}
            # Candidates are a subset; persist every aggregate signature so benign /
            # no-candidate ticks also warm the durable baseline.
            from .engine.event_detection import pre_aggregate

            seen.update(summary.signature for summary in pre_aggregate(events, prefs))
            # One store write for the batch: a write per signature re-encoded the whole
            # series document each time (quadratic, and a stalled event loop, PW4-10).
            updates = {}
            for sig in seen:
                snap = baseline.snapshot(sig)
                if snap:
                    updates[sig] = snap
            await self.baseline_store.put_many(updates)
        except Exception as exc:  # noqa: BLE001 — persistence is best-effort
            logger.debug("funnel baseline flush failed (%s)", exc)

    # ------------------------------------------------------------------ #
    # Autopilot overhaul (A4) — the REALTIME baseline PRODUCER + silent-source detector.
    #
    # A pure advisory PRODUCER wired onto the per-tick noise sink: it folds per-source
    # ingest volume (and, when a caller supplies it, per-cluster volume) into a long-lived,
    # persisted baseline so "learn over time" is real from day one. It NEVER triggers an
    # investigation, closes/escalates a case, or touches ``decide()`` (#3) — learning-as-
    # producer is default-ON, learning-as-trigger stays opt-in. Every method is fail-open:
    # a glitch degrades to "no signal this tick", never a dropped/duplicated event.
    # ------------------------------------------------------------------ #
    async def _ensure_realtime_baseline(self):
        """The long-lived REALTIME baseline producer, warmed from the persistent
        ``baseline_store`` on first use (so it resumes a warmed baseline across restarts)
        + LRU-bounded by ``prefs.baseline.max_series``. Built lazily; reset on _wire()."""
        if self._realtime_baseline is None:
            engine = self.build_baseline_engine()
            try:
                series = await self.baseline_store.snapshot()
                for sig, buckets in (series or {}).items():
                    engine.restore(sig, buckets)
            except Exception as exc:  # noqa: BLE001 — a cold baseline is fine
                logger.debug("realtime baseline warm-from-store failed (%s); cold start", exc)
            self._realtime_baseline = engine
        return self._realtime_baseline

    async def _routing_baseline(self):
        """Round 19 (EVR): the realtime baseline engine for the events routing anomaly signal, or
        None when baseline learning is off (or Demo data is shown). Read only: routing never folds."""
        if not self._baseline_learning_on():
            return None
        return await self._ensure_realtime_baseline()

    def _baseline_learning_on(self) -> bool:
        """Whether the baseline PRODUCER should observe this tick: baseline learning is
        enabled AND we are not running against isolated demo data."""
        prefs = self.prefs
        if getattr(getattr(prefs, "demo", None), "active", False):
            return False
        return bool(getattr(getattr(prefs, "baseline", None), "enabled", False))

    async def _flush_realtime_baseline(self, engine, signature: str) -> bool:
        """Persist the ONE signature's sketches back to the baseline_store (best-effort),
        then delete any signatures the LRU bound evicted this tick so ``max_series`` bounds
        the durable store too, not just memory. The boolean is operator-health evidence
        only; callers remain fail-open exactly as before."""
        persisted = True
        try:
            snap = engine.snapshot(signature)
            if snap:
                await self.baseline_store.put_strict(signature, snap)
        except Exception as exc:  # noqa: BLE001 — persistence is best-effort
            persisted = False
            logger.debug("realtime baseline flush failed (%s)", exc)
        try:
            for evicted in engine.drain_evictions():
                if evicted != signature:
                    await self.baseline_store.delete_strict(evicted)
        except Exception as exc:  # noqa: BLE001 — eviction cleanup is best-effort
            persisted = False
            logger.debug("realtime baseline eviction cleanup failed (%s)", exc)
        return persisted

    async def observe_source_volume(self, source_id, count, *, when: datetime | None = None):
        """Fold ONE tick's PER-SOURCE ingest volume into the baseline (silent-source /
        flood producer, A4). ALWAYS stamps the source's last-event wall clock when
        ``count > 0`` (so the v0 flat silent check works BEFORE the baseline warm-up),
        then — only when baseline learning is on — folds ``count`` into the namespaced
        ``__source_volume__:<id>`` series and persists it. Returns the advisory
        :class:`BaselineSignal` (or None). Advisory only — NEVER triggers an
        investigation / touches ``decide()`` (#3). Fail-open."""
        sid = str(source_id or "").strip()
        if not sid:
            return None
        now = when or datetime.now(timezone.utc)
        try:
            if int(count) > 0:
                self._source_last_event[sid] = now
                # B3: count this non-empty tick so the silent-source check can tell an
                # established source (raised long-quiet tolerance) from a barely-seen one.
                self._source_event_ticks[sid] = self._source_event_ticks.get(sid, 0) + 1
        except (TypeError, ValueError):
            pass
        if not self._baseline_learning_on():
            return None
        self._scheduler_attempt("baseline_producer")
        try:
            from .engine.baseline import source_volume_signature

            engine = await self._ensure_realtime_baseline()
            sig = source_volume_signature(sid)
            signal = engine.observe(sig, engine.bucket_for_time(now), float(count))
            if await self._flush_realtime_baseline(engine, sig):
                self._scheduler_success("baseline_producer", processed=1)
            else:
                self._scheduler_failure(
                    "baseline_producer", "baseline persistence was not confirmed"
                )
            return signal
        except Exception as exc:  # noqa: BLE001 — the producer must never break a tick
            self._scheduler_failure("baseline_producer", exc)
            logger.debug("source-volume baseline observe failed (%s)", exc)
            return None

    async def observe_cluster_volume(self, signature, count, *, when: datetime | None = None):
        """Fold ONE tick's PER-CLUSTER volume into the baseline for an advisory anomaly
        chip (A4). A hook a caller (the poll/ingest batch) may invoke per correlated
        cluster; no-op unless baseline learning is on. Returns the advisory
        :class:`BaselineSignal` (or None). It can NEVER trigger an investigation by
        itself (#3) — the signal is presentation-only. Fail-open."""
        sig = str(signature or "").strip()
        if not sig or not self._baseline_learning_on():
            return None
        now = when or datetime.now(timezone.utc)
        self._scheduler_attempt("baseline_producer")
        try:
            engine = await self._ensure_realtime_baseline()
            signal = engine.observe(sig, engine.bucket_for_time(now), float(count))
            if await self._flush_realtime_baseline(engine, sig):
                self._scheduler_success("baseline_producer", processed=1)
            else:
                self._scheduler_failure(
                    "baseline_producer", "baseline persistence was not confirmed"
                )
            return signal
        except Exception as exc:  # noqa: BLE001 — the producer must never break a tick
            self._scheduler_failure("baseline_producer", exc)
            logger.debug("cluster-volume baseline observe failed (%s)", exc)
            return None

    #: Multiplier on ``poll_interval_seconds`` for the COLD-START flat check — the
    #: conservative fallback used before a source has a genuine activity history. k=4 ~
    #: four missed polls, an "it stopped" signal, not a single jittered gap.
    _SILENT_SOURCE_K = 4.0
    #: Absolute floor (seconds) on the silence threshold for an ESTABLISHED source. B3
    #: recalibration: the old flat check flagged a source SILENT after only ~k×poll_interval
    #: (~2 min at the default 30s interval), which false-positives constantly on the
    #: legitimately quiet / bursty ALERT feeds this overhaul makes standard. A source with a
    #: real activity history is therefore tolerated quiet for at least this long (30 minutes)
    #: before being called silent — so a true outage still surfaces without spamming normal
    #: quiet gaps. Advisory only — never feeds decide() (#3).
    _SILENT_SOURCE_FLOOR_SECONDS = 30 * 60
    #: Number of prior NON-EMPTY observed ticks that makes a source "established" (and thus
    #: eligible for the raised floor above). Below this a source keeps the conservative
    #: cold-start flat check — a barely-seen / just-started source is judged on the short
    #: window; an established one on the long window (so brief quiet gaps never spam).
    _SILENT_SOURCE_ESTABLISHED_OBS = 2

    def silent_sources(self, prefs: Preferences | None = None, *, now: datetime | None = None,
                       k: float | None = None) -> list[str]:
        """SILENT-SOURCE check: enabled sources whose last observed event is older than the
        silence threshold. Pure + advisory (feeds a UI flag, never ``decide()``, #3) and
        works BEFORE the ~14d baseline warm-up.

        Two-tier threshold (B3 recalibration — stop false-positives on quiet/bursty ALERT
        feeds): an ESTABLISHED source (one that has delivered at least
        ``_SILENT_SOURCE_ESTABLISHED_OBS`` non-empty ticks) is only flagged once quiet past
        ``max(k×poll_interval, _SILENT_SOURCE_FLOOR_SECONDS)`` — a raised, minutes-to-hours
        floor — so a normal quiet gap on a real feed is never spammed as silent. A barely-
        seen / just-started source keeps the conservative cold-start flat check
        (``k×poll_interval``). A source never yet seen is NOT flagged (it is 'awaiting first
        event', not 'went silent')."""
        prefs = prefs or self.prefs
        now = now or datetime.now(timezone.utc)
        kk = float(self._SILENT_SOURCE_K if k is None else k)
        interval = max(1, int(getattr(prefs, "poll_interval_seconds", 30) or 30))
        base = kk * interval
        floor = float(self._SILENT_SOURCE_FLOOR_SECONDS)
        silent: list[str] = []
        for s in getattr(prefs, "sources", []) or []:
            if not getattr(s, "enabled", False):
                continue
            sid = getattr(s, "id", None)
            last = self._source_last_event.get(sid)
            if last is None:
                continue  # never reported yet — awaiting first event, not silent
            # Established sources (a real activity history) get the raised long-quiet
            # tolerance; cold-start sources keep the short flat window. Observation counts
            # come from observe_source_volume; a directly-stamped clock with no count reads
            # as 0 → the conservative cold-start window.
            established = self._source_event_ticks.get(sid, 0) >= self._SILENT_SOURCE_ESTABLISHED_OBS
            threshold = max(base, floor) if established else base
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            if (now - last).total_seconds() > threshold:
                silent.append(s.id)
        return silent

    async def _noise_and_baseline_sink(self, payload: dict) -> None:
        """Composite per-tick sink (wired in _wire): the durable Noise-Reduction counters
        PLUS the realtime baseline producer. Both are advisory + fail-open; a glitch in
        either NEVER breaks a poll/ingest tick (#3). Counter behaviour is byte-identical —
        ``noise_counters.record`` receives the FULL payload unchanged; the baseline branch
        is a pure additive observer."""
        try:
            # The REAL poller/ingest tick always records to the REAL store (never the
            # demo-swap property) so demo mode never pollutes real counters (#isolation).
            await self._real_noise_counters.record(payload)
        except Exception as exc:  # noqa: BLE001 — counters never break a tick
            logger.debug("noise-counter record failed: %s", exc)
        try:
            await self._observe_tick_volume(payload)
        except Exception as exc:  # noqa: BLE001 — the producer never breaks a tick
            logger.debug("realtime baseline tick observe failed: %s", exc)

    async def _observe_tick_volume(self, payload: dict) -> None:
        """Extract the per-source ingest total from a noise-sink payload and feed it to the
        realtime baseline producer. ``source_id`` is threaded onto the payload by the
        poller/ingest sink call sites (coverage-observability); when it is absent (an older
        call site) there is no per-source key to attribute the volume to, so the per-source
        producer is skipped — direct callers (and the observability batch) can still invoke
        ``observe_source_volume``/``observe_cluster_volume`` explicitly."""
        if not isinstance(payload, dict):
            return
        source_id = payload.get("source_id")
        if not source_id:
            return
        ingested = payload.get("ingested") or {}
        total = 0
        if isinstance(ingested, dict):
            for v in ingested.values():
                try:
                    total += int(v)
                except (TypeError, ValueError):
                    continue
        await self.observe_source_volume(source_id, total)
        cluster_volumes = payload.get("cluster_volumes") or {}
        if isinstance(cluster_volumes, dict):
            for signature, count in cluster_volumes.items():
                try:
                    await self.observe_cluster_volume(signature, int(count))
                except (TypeError, ValueError):
                    continue

    def _funnel_batch_provider(self, prefs: Preferences) -> str:
        """Back-compatible wrapper around the validated router-model Batch target."""
        from .engine.event_detection import target_for_funnel

        provider, _model = target_for_funnel(prefs)
        return provider

    async def _run_schedulers(self) -> None:
        """Start the gated Wave-4 background schedulers (idempotent).

        Three loops modelled on the poller lifecycle: a nightly threshold-tuner pass, a
        daily campaign-correlation pass, and a batch-jobs poller loop; since Round 20 a
        fourth, the daily event review's wall-clock loop (HUNT SPEC 5.1). Each is a
        long-running task that, per tick, re-checks its gate flags (feature enabled +
        polling context + not kill_switch + not demo-active) and NO-OPs when its config is
        disabled. Fresh installations enable tuning and campaign correlation through the
        autopilot defaults, while setup state and the global runtime gates still prevent
        premature work; batch remains opt-in. Started once; cancelled in shutdown()."""
        if self._scheduler_running:
            return
        self._scheduler_running = True
        self._scheduler_tasks = [
            asyncio.create_task(self._tuner_scheduler_loop()),
            asyncio.create_task(self._campaign_scheduler_loop()),
            asyncio.create_task(self._batch_scheduler_loop()),
            # Round 20 (HUNT SPEC 5.1): the daily event review's wall-clock loop. It runs
            # whatever the shared gate says, so a gated fire date is recorded as missed.
            asyncio.create_task(self._hunt_scheduler_loop()),
        ]
        logger.info("Background schedulers started; runtime feature gates apply per tick")

    async def reconcile_system_update_audit(self, *, limit: int = 64) -> int:
        """Replay durable terminal updater outcomes into application audit.

        This method is safe to call repeatedly and after process restarts.  The
        updater exposes only its bounded public job projection, while deterministic
        audit event IDs make replays exactly-once at the repository boundary.
        """
        from pydantic import ValidationError

        from .engine.update_audit import audit_terminal_jobs
        from .engine.update_service import UpdateService
        from .engine.update_supervisor import SupervisorRejected, SupervisorUnavailable

        service = UpdateService(self)
        if not service.client.socket_is_available():
            return 0
        try:
            page = await service.terminal_jobs(limit=limit)
        except (SupervisorUnavailable, SupervisorRejected):
            # The updater may be absent, older, or in its self-handoff window. The
            # loop retries; no application audit evidence is invented.
            return 0
        except ValidationError:
            # Protocol drift is not equivalent to absence. Let the supervisor loop
            # log and retry it rather than silently accepting malformed evidence.
            raise
        return await audit_terminal_jobs(self.control_audit, page.jobs)

    async def _system_update_audit_loop(self) -> None:
        """Continuously reconcile completion evidence independent of UI sessions."""
        while self._update_audit_running:
            try:
                await self.reconcile_system_update_audit()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 — retry durable evidence next tick
                logger.warning("System-update audit reconciliation failed: %s", exc)
            await asyncio.sleep(15)

    async def _start_system_update_audit_reconciler(self) -> None:
        """Start one immediate-then-periodic terminal audit reconciliation loop."""
        if self._update_audit_running:
            return
        self._update_audit_running = True
        self._update_audit_task = asyncio.create_task(
            self._system_update_audit_loop()
        )

    async def _stop_system_update_audit_reconciler(self) -> None:
        """Cancel the terminal audit reconciler cleanly (idempotent)."""
        self._update_audit_running = False
        task = self._update_audit_task
        self._update_audit_task = None
        if task is None:
            return
        task.cancel()
        try:
            await task
        except (asyncio.CancelledError, Exception):  # noqa: BLE001
            pass

    def _schedulers_gated_off(self) -> bool:
        """The shared gate every scheduler tick honours BEFORE doing any real work:
        never run while setup is incomplete / the kill-switch is on / demo mode is
        engaged (so no real scheduler ever fires against demo data or a half-configured
        tenant). ``polling_enabled`` controls only PULL collection: a push/queue-only
        tenant still needs campaign, tuning, and already-submitted batch maintenance.
        Demo keeps ALL real schedulers OFF."""
        prefs = self.prefs
        demo_active = bool(getattr(getattr(prefs, "demo", None), "active", False))
        return (
            not prefs.setup_complete
            or bool(getattr(prefs.caps, "kill_switch", False))
            or demo_active
        )

    # How long a tuning cadence window is (seconds) — the scheduler runs run_once AT MOST
    # once per window regardless of the 6h tick, so a rule is never re-raised every tick
    # (FINDING #14). ``manual`` is instant (an operator triggered it explicitly).
    _TUNER_CADENCE_SECONDS = {
        "hourly": 3600,
        "nightly": 24 * 3600,
        "weekly": 7 * 24 * 3600,
        "manual": 0,
    }
    _CAMPAIGN_CADENCE_SECONDS = {
        "hourly": 3600,
        "daily": 24 * 3600,
        "weekly": 7 * 24 * 3600,
        "manual": 0,
    }

    @staticmethod
    def _scheduler_now() -> str:
        return datetime.now(timezone.utc).isoformat()

    def _scheduler_attempt(self, name: str) -> None:
        self._scheduler_health[name]["last_attempt_at"] = self._scheduler_now()

    def _scheduler_success(self, name: str, *, processed: int = 0) -> None:
        row = self._scheduler_health[name]
        row["last_success_at"] = self._scheduler_now()
        row["last_error"] = ""
        row["processed"] = max(0, int(processed))

    def _scheduler_failure(self, name: str, exc: object) -> None:
        # A failure is an attempt that ended badly, so it also stamps the attempt: a worker
        # whose error was recorded outside a stamped pass (the tuner's cadence read, the
        # startup reconciliation) then reads Failing, never a stale success (UIG1 L1-5).
        row = self._scheduler_health[name]
        row["last_attempt_at"] = self._scheduler_now()
        row["last_error"] = str(exc)[:500]

    @staticmethod
    def _require_tuner_success(outcome: Any) -> None:
        """Raise unless a tuner pass completed with every durable effect confirmed."""
        reason = str(getattr(outcome, "reason", "") or "")
        persistence_errors = list(
            getattr(outcome, "persistence_errors", []) or []
        )
        if (
            reason.startswith("error:")
            or "write failed" in reason
            or persistence_errors
        ):
            raise RuntimeError(reason or persistence_errors[0])
        if not bool(getattr(outcome, "ran", False)):
            raise RuntimeError(reason or "tuning pass did not run")

    async def scheduler_health(self) -> dict[str, Any]:
        """Truthful health snapshot for every continuous-improvement worker."""
        gated = self._schedulers_gated_off()
        configs = {
            "threshold_tuner": getattr(self.prefs, "threshold_tuning", None),
            "campaign_correlation": getattr(self.prefs, "campaign", None),
            "baseline_producer": getattr(self.prefs, "baseline", None),
            "batch_jobs": getattr(self.prefs, "batch", None),
        }
        # Recover durable success anchors on a new process before the first tick.
        if not self._scheduler_health["threshold_tuner"]["last_success_at"]:
            try:
                self._scheduler_health["threshold_tuner"]["last_success_at"] = (
                    await self.tuning_store.get_last_run_at()
                ) or ""
            except Exception:  # noqa: BLE001 — health remains explicit/empty
                pass
        if not self._scheduler_health["campaign_correlation"]["last_success_at"]:
            try:
                self._scheduler_health["campaign_correlation"]["last_success_at"] = (
                    await self.campaign_store.get_last_reconciled_at()
                ) or ""
            except Exception:  # noqa: BLE001
                pass
        workers: dict[str, Any] = {}
        # Round 20 (HUNT SPEC 4.9.3, HEALTH-D25): the daily event review's row, in the shape
        # the Health page reads (cadence ``daily``, ``local_time``, ``zone``, ``next_run_at``
        # and a closed ``paused_reason``).
        try:
            from .engine.hunt_health import health_row

            workers["daily_event_review"] = await health_row(
                self, dict(self._scheduler_health["daily_event_review"]), gated=gated,
            )
        except Exception as exc:  # noqa: BLE001 - health stays explicit, never raises
            logger.debug("daily event review health row unavailable: %s", exc)
        for name, cfg in configs.items():
            if name == "baseline_producer":
                enabled = bool(cfg is not None and getattr(cfg, "enabled", False))
                demo_gated = bool(
                    getattr(getattr(self.prefs, "demo", None), "active", False)
                )
                workers[name] = {
                    "enabled": enabled,
                    "gated": demo_gated,
                    # This producer is event-driven rather than an asyncio cadence:
                    # enabled + non-demo means it is ready on every ingest tick.
                    "running": bool(enabled and not demo_gated),
                    "cadence": "on_ingest",
                    **dict(self._scheduler_health[name]),
                }
                continue
            cadence = str(getattr(cfg, "cadence", "continuous"))
            enabled = bool(cfg is not None and getattr(cfg, "enabled", False))
            workers[name] = {
                "enabled": enabled,
                "gated": gated or cadence == "manual",
                "running": bool(self._scheduler_running and enabled and not gated and cadence != "manual"),
                "cadence": cadence,
                **dict(self._scheduler_health[name]),
            }
        return {"scheduler_runtime_running": self._scheduler_running, "workers": workers}

    async def _hunt_scheduler_loop(self) -> None:
        """Round 20 (HUNT SPEC 5.1): the daily event review's schedule loop. Every 60 seconds
        (and once at startup) one :func:`app.engine.hunt_schedule.tick` reads the schedule
        document strictly, repairs it, records missed days and claims a due fire date with
        one compare-and-set write. Its health row records each pass; it never reads a log
        itself (the run is a ``hunt_run`` job) and never calls ``decide()``."""
        from .engine.hunt_schedule import TICK_SECONDS, tick

        name = "daily_event_review"
        while self._scheduler_running:
            try:
                self._scheduler_attempt(name)
                outcome = await tick(self)
                if outcome.error:
                    self._scheduler_failure(name, outcome.error)
                else:
                    self._scheduler_success(name, processed=self._scheduler_health[name].get("processed", 0))
            except Exception as exc:  # noqa: BLE001 - the loop must never die
                self._scheduler_failure(name, exc)
                logger.warning("daily event review scheduler tick failed: %s", exc)
            await asyncio.sleep(TICK_SECONDS)

    async def _tuner_scheduler_loop(self) -> None:
        """Nightly threshold-tuning pass. Gated on ``prefs.threshold_tuning.enabled``;
        a disabled config makes this a pure sleep loop (NO-OP). Calls the bound
        ``threshold_tuner`` run_once (which itself never calls decide() and only writes
        the tuning ledger / HITL proposals / bounded config knobs). Never closes a case.

        The loop ticks every 6h but run_once fires AT MOST once per configured cadence
        window (``last_run_at`` in the tuning_store): a nightly cadence never re-raises the
        same knob four times a day (FINDING #14 — unbounded n growth)."""
        interval = 60
        while self._scheduler_running:
            try:
                cfg = getattr(self.prefs, "threshold_tuning", None)
                if (
                    cfg is not None and cfg.enabled
                    and not self._schedulers_gated_off()
                    and await self._tuner_cadence_elapsed(cfg)
                ):
                    self._scheduler_attempt("threshold_tuner")
                    outcome = await self.threshold_tuner(
                        self.prefs, self._closed_case_reader(),
                    )
                    self._require_tuner_success(outcome)
                    # Stamp the effective run so the next tick within the window no-ops.
                    await self.tuning_store.set_last_run_at_strict()
                    self._scheduler_success(
                        "threshold_tuner",
                        processed=len(getattr(outcome, "rule_stats", {}) or {}),
                    )
            except Exception as exc:  # noqa: BLE001 — the loop must never die
                self._scheduler_failure("threshold_tuner", exc)
                logger.warning("threshold-tuner scheduler tick failed: %s", exc)
            await asyncio.sleep(interval)

    async def _tuner_cadence_elapsed(self, cfg) -> bool:
        """True when the configured tuning cadence window has elapsed since the last
        effective run (so run_once fires at most once per cadence, FINDING #14). A missing
        / unparseable last_run is treated as "run now"; a read glitch fails OPEN (run) so a
        store outage never silently freezes tuning forever."""
        window = self._TUNER_CADENCE_SECONDS.get(getattr(cfg, "cadence", "nightly"), 24 * 3600)
        # "manual" is operator-only; the background loop must never treat it as
        # "run continuously".
        if window <= 0:
            return False
        try:
            last_iso = await self.tuning_store.get_last_run_at()
        except Exception:  # noqa: BLE001 — fail OPEN (run) on a read glitch
            return True
        if not last_iso:
            return True
        from datetime import datetime, timezone

        try:
            last = datetime.fromisoformat(str(last_iso).replace("Z", "+00:00"))
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
        except (ValueError, TypeError):
            return True
        elapsed = (datetime.now(timezone.utc) - last).total_seconds()
        return elapsed >= window

    async def _campaign_scheduler_loop(self) -> None:
        """Daily cross-case campaign-correlation pass. Gated on ``prefs.campaign.enabled``;
        disabled → a pure sleep loop (NO-OP). Runs the DETERMINISTIC read-time aggregator
        and upserts the campaign list; it NEVER investigates, mutates a case, or calls
        decide()/an LLM."""
        interval = 60
        while self._scheduler_running:
            try:
                cfg = getattr(self.prefs, "campaign", None)
                if (
                    cfg is not None
                    and cfg.enabled
                    and not self._schedulers_gated_off()
                    and await self._campaign_cadence_elapsed(cfg)
                ):
                    self._scheduler_attempt("campaign_correlation")
                    campaigns = await self.campaign_correlator(None, self.prefs)
                    stored = await self.campaign_store.replace_all(list(campaigns or []))
                    self._scheduler_success("campaign_correlation", processed=len(stored))
            except Exception as exc:  # noqa: BLE001 — the loop must never die
                self._scheduler_failure("campaign_correlation", exc)
                logger.warning("campaign scheduler tick failed: %s", exc)
            await asyncio.sleep(interval)

    async def _campaign_cadence_elapsed(self, cfg) -> bool:
        window = self._CAMPAIGN_CADENCE_SECONDS.get(
            getattr(cfg, "cadence", "daily"), 24 * 3600
        )
        if window <= 0:
            return False
        try:
            last_iso = await self.campaign_store.get_last_reconciled_at()
        except Exception:  # noqa: BLE001 — fail open so an outage cannot freeze work
            return True
        if not last_iso:
            return True
        try:
            last = datetime.fromisoformat(str(last_iso).replace("Z", "+00:00"))
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
        except (ValueError, TypeError):
            return True
        return (datetime.now(timezone.utc) - last).total_seconds() >= window

    async def _batch_scheduler_loop(self) -> None:
        """Batch-jobs poller loop. Gated on ``prefs.batch.enabled``; disabled → a pure
        sleep loop (NO-OP). Polls every OPEN durable BatchJob, processes any completed
        results through the ONE gateway ledger (exactly-once #6), and re-enters each
        LLM-CONFIRMED detection as a candidate cluster on the SAME correlate→pipeline
        path (which runs the unchanged decide()); it never closes a case here."""
        interval = 120
        while self._scheduler_running:
            try:
                svc = self.batch_service
                if svc.enabled() and not self._schedulers_gated_off():
                    # Batch Inbox is a durable projection outbox. Reconcile terminal
                    # as well as open provider rows so an Inbox outage at completion
                    # repairs itself without needing another submission.
                    await svc.reconcile_inbox()
                    open_jobs = await svc.store.load_open_jobs()
                    if open_jobs:
                        self._scheduler_attempt("batch_jobs")
                    processed = 0
                    failures: list[str] = []
                    for job in open_jobs:
                        try:
                            polled = await svc.poll(job)
                            await svc.process(polled)
                            processed += 1
                        except Exception as exc:  # noqa: BLE001 — isolate one job
                            failures.append(f"{job.id}: {exc}")
                            logger.debug("batch job %s poll/process failed: %s", job.id, exc)
                    if open_jobs:
                        if failures:
                            raise RuntimeError(
                                f"{len(failures)} of {len(open_jobs)} jobs failed; {failures[0]}"
                            )
                        self._scheduler_success("batch_jobs", processed=processed)
            except Exception as exc:  # noqa: BLE001 — the loop must never die
                self._scheduler_failure("batch_jobs", exc)
                logger.warning("batch-jobs scheduler tick failed: %s", exc)
            await asyncio.sleep(interval)

    def _closed_case_reader(self):
        """An async ``read(limit, offset) -> list[Case]`` pager over the TERMINAL cases
        (CLOSED **and** RESOLVED) for the threshold-tuner (which pages it, never a naive
        200-cap). Confirmed true-positives are frequently RESOLVED (worked to completion,
        pending final close) rather than CLOSED, so a CLOSED-only reader would leave
        shadow-eval blind to them and defeat the TP-protection rail (FINDING #4). We mirror
        ``routes_tuning._closed_reader``'s scope exactly. A store glitch on either status
        aborts the pass so the scheduler reports failure and retries with complete evidence."""
        from .engine.threshold_tuner import terminal_case_reader

        return terminal_case_reader(self.cases)

    async def _stop_schedulers(self) -> None:
        """Cancel the Wave-4 schedulers cleanly (shutdown). Idempotent."""
        self._scheduler_running = False
        tasks = self._scheduler_tasks
        self._scheduler_tasks = []
        for task in tasks:
            task.cancel()
        for task in tasks:
            try:
                await task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass

    def _build_users(self):
        """Construct the multi-USER store over the active backend's KV (the same KV
        the MEMORY/PROPOSAL stores use — works on ES + SQL, no new index/table)."""
        from .stores.users import UserStore

        return UserStore(self._kv)

    def _build_sessions(self):
        """Construct the session registry store (Wave 3) over the active backend's KV
        (the same KV the MEMORY/USER stores use — works on ES + SQL, no new
        index/table). Persisted so it survives _wire() rebuilds."""
        from .stores.sessions import SessionStore

        return SessionStore(self._kv)

    def _build_case_seq(self):
        """Construct the case-number SequenceStore (F7) over the active backend's KV
        (the same KV the MEMORY store uses — its own namespace, no new index/table)."""
        from .engine.case_id import SequenceStore

        return SequenceStore(self._kv)

    async def seed_users(self) -> None:
        """First-run seeding of the demo super_admin (``Admin``/``Admin@123``), and
        of the env single-admin as a real user, when auth is ENABLED and the user
        store is EMPTY. Race-safe (create-if-absent only when empty) and a strict
        no-op when auth is disabled. Records a transient ``_seeded_default_admin``
        signal for /api/setup/status. Best-effort: a store failure never blocks
        startup."""
        self._seeded_default_admin = False
        if not self.secrets.auth_enabled:
            return
        try:
            if await self.users.count() > 0:
                return
            from .auth.passwords import ahash_password
            from .constants import UserRole

            # When an env single-admin is configured (auth_admin_password set), that
            # IS the bootstrap admin — don't also seed the demo Admin (it would
            # collide on the lowercased username and shadow the env creds). The demo
            # seed is for the zero-config deployment that has no env admin.
            env_admin = bool(self.secrets.auth_admin_password)
            if self.secrets.auth_seed_admin and not env_admin:
                created = await self.users.create_if_absent(
                    username=self.secrets.auth_seed_admin_username,
                    # Off the event loop (PBKDF2): seeding also runs after a factory reset,
                    # while the backend serves requests.
                    password_hash=await ahash_password(self.secrets.auth_seed_admin_password),
                    role=UserRole.SUPER_ADMIN.value,
                    active=True,
                    must_change_password=False,
                )
                if created is not None:
                    self._seeded_default_admin = True
                    logger.info(
                        "Seeded demo super_admin '%s' (change the password!)",
                        created.username,
                    )
                    # What's new (SPEC D7): on an installation whose setup is already
                    # complete, this account is new and never ran the update, so it
                    # starts with the newest update marked seen. Before setup completes
                    # (a fresh install, or the local demo, which seeds before it posts
                    # setup/complete) nothing is stamped and the welcome shows once.
                    if self.prefs.setup_complete:
                        from .whats_new import stamp_new_account

                        await stamp_new_account(self, created.username)
        except Exception as exc:  # noqa: BLE001 — seeding is best-effort
            logger.warning("User seeding failed (%s); continuing", exc)

    async def refresh_users(self) -> None:
        """Sync :attr:`auth` with the CURRENT multi-user store records (role / active
        / must_change_password / password hash) via ``AuthService.set_users`` —
        WITHOUT rebuilding the service (so the JWT signing secret is stable across
        refreshes and live sessions survive a user-mgmt mutation). Called after
        startup seeding and after any user-mgmt mutation so a new/disabled/role-
        changed user takes effect on the next request without a restart."""
        try:
            users = await self.users.list()
        except Exception as exc:  # noqa: BLE001
            logger.warning("Refreshing users into AuthService failed (%s)", exc)
            return
        # A transient store-read glitch degrades to an EMPTY list inside UserStore._load
        # (it swallows read errors), and an empty view collapses the synced auth snapshot
        # to the env base layer alone — on an OOBE-only deployment (no env-seeded admin)
        # that evicts EVERY persisted account and locks all logins out until a restart. An
        # empty list is therefore AMBIGUOUS: treat it as a failed read (keep the current
        # view, like the exception branch above) UNLESS the store is AUTHORITATIVELY empty.
        # ``has_any()`` is the raising probe — a read glitch propagates (→ keep view) and a
        # genuinely non-empty store is detected (→ keep view); only a clean "zero users"
        # answer authorises the empty base-only view.
        allow_empty = False
        if not users:
            try:
                store_has_users = await self.users.has_any()
            except Exception as exc:  # noqa: BLE001 — an unconfirmable empty is a failed read
                logger.warning(
                    "refresh_users: users.list() was empty and the has_any() authoritative "
                    "probe failed (%s); keeping the current auth view (a transient empty "
                    "read must never evict accounts)", exc,
                )
                return
            if store_has_users:
                logger.warning(
                    "refresh_users: users.list() returned empty but the store reports "
                    "accounts present — treating as a transient read and keeping the "
                    "current auth view"
                )
                return
            allow_empty = True  # the store is authoritatively empty → base-only view is valid
        try:
            self.auth.set_users(users, allow_empty=allow_empty)
            # Keep the MFA-enforce role set in sync with current prefs (Wave 2 / F3).
            self.auth.set_mfa_enforce_roles(
                list(getattr(getattr(self.prefs, "mfa", None), "enforce_for_roles", []) or [])
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("AuthService.set_users failed (%s)", exc)
        # Keep the per-user session token_version snapshot in AuthService current so
        # the next mint stamps the right ``tv`` (Wave 3). Best-effort.
        await self.refresh_sessions(users)

    async def refresh_sessions(self, users: list | None = None) -> None:
        """Fold the CURRENT per-user session ``token_version`` snapshot (from the
        persistent SessionStore) into AuthService so synchronous token minting stamps
        the right ``tv`` claim. Called on startup, after a user-mgmt mutation, and
        after a revoke-all (which bumps a tv). Best-effort + never raises."""
        sessions = getattr(self, "sessions", None)
        if sessions is None:
            return
        try:
            if users is None:
                users = await self.users.list()
        except Exception:  # noqa: BLE001
            users = []
        versions: dict[str, int] = {}
        try:
            for u in users or []:
                uname = str(getattr(u, "username", "") or "")
                if uname:
                    versions[uname] = await sessions.token_version_for(uname)
            # Include the AuthService BASE/env-admin username(s). They are NOT stored
            # Users, so iterating users.list() alone leaves their snapshot tv at 0 —
            # after a revoke-all bumps the persistent tv to >=1, a fresh env-admin
            # login would stamp tv=0 < current_tv → permanent reauth_required lockout.
            # Default each from the SessionStore's per-user tv (like a stored user);
            # skip any already resolved above (a stored user with the same name wins).
            seen = {k.strip().lower() for k in versions}
            auth = getattr(self, "auth", None)
            base_names = list(auth.base_usernames()) if auth is not None else []
            for uname in base_names:
                if uname and uname.strip().lower() not in seen:
                    versions[uname] = await sessions.token_version_for(uname)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Refreshing session token_versions failed (%s)", exc)
            return
        try:
            self.auth.set_session_versions(versions)
        except Exception as exc:  # noqa: BLE001
            logger.warning("AuthService.set_session_versions failed (%s)", exc)

    def es_client_for_source(self, src) -> tuple[BaseESClient, bool]:
        """Return (es_client, owned) honoring the source's per-source ES connection +
        TLS settings. `owned=True` means a fresh client the CALLER must close; `False`
        means the shared global `self.es`.

        Round 19 (SRC SPEC 4.1): the one resolver (:mod:`app.es.source_connection`)
        decides the address and the key, so a key only goes to the address it was saved
        for (S17), a key lost at restart is never replaced by another (S20), and a
        source whose settings cannot be used is never silently read from the shared
        cluster (S3, S16): it gets an :class:`UnbuildableLogClient` whose every read
        raises with the reason, so the poller records Error and browse answers
        ``source_unavailable``."""
        from .es.client import UnbuildableLogClient
        from .es.source_connection import resolve_source_connection

        conn = resolve_source_connection(
            deployment=self.secrets, saved=src,
            saved_secrets=self.secrets.source_secrets(src.id),
        )
        if conn.problem is not None:
            return UnbuildableLogClient(*conn.problem), True
        if conn.kind == "deployment":
            return self.es, False
        try:
            from .es.client import RealESClient
            return RealESClient(self.secrets.model_copy(update=conn.overrides)), True
        except Exception as exc:  # noqa: BLE001
            from .audit.changes import redact_text

            reason, _removed = redact_text(str(exc))
            logger.warning("per-source ES client build failed for %s (%s)", src.id, reason)
            return UnbuildableLogClient(
                "settings_unusable",
                f"The connection settings cannot be used: {reason[:200]}."), True

    def _set_owned_log_client(self, client) -> None:
        prev = getattr(self, "_owned_log_client", None)
        if prev is not None and prev is not client:
            self._schedule_close(prev)
        self._owned_log_client = client if client is not self.es else None

    def _schedule_close(self, client) -> None:
        try:
            import asyncio
            asyncio.get_running_loop().create_task(client.close())
        except RuntimeError:
            pass  # no running loop (sync init) — closed at shutdown

    def schedule_close(self, client) -> None:
        """Public alias for :meth:`_schedule_close` — the ``PollerHost`` seam the
        multi-source poller uses to close a per-source ES client it owns (Round 5)."""
        self._schedule_close(client)

    def _build_log_source(self):
        """Construct the primary pull connector for the agent's log surface.

        Honors the primary source's OWN ES connection + TLS settings (es_url/
        es_api_key/es_verify_certs/es_ca_cert) by building a per-source client when
        those overrides are present; otherwise wraps the shared scoped read-only ES
        client. Both Elasticsearch and OpenSearch read identically; the choice only
        affects provenance/query language. Defaults to Elasticsearch when no source
        is configured yet."""
        from .connectors.elastic import ElasticConnector
        from .connectors.opensearch import OpenSearchConnector
        from .connectors.wazuh import WazuhConnector
        from .constants import SourceType

        primary = self.prefs.primary_source()
        if primary is None:
            self._set_owned_log_client(None)
            if self.prefs.sources:
                from .connectors.unavailable import UnavailablePullConnector

                return UnavailablePullConnector(connector_id="no-pull-source")
            return ElasticConnector(self.es)
        es_client, owned = self.es_client_for_source(primary)
        self._set_owned_log_client(es_client if owned else None)
        # Pass the source's display_name through config so tagged events carry a
        # human-readable source_name (UI filter-by-source). Non-secret, additive.
        cfg = {**(primary.config or {})}
        if primary.display_name:
            cfg.setdefault("display_name", primary.display_name)
        cid = primary.id
        if primary.source_type == SourceType.OPENSEARCH:
            return OpenSearchConnector(es_client, config=cfg, connector_id=cid)
        if primary.source_type == SourceType.WAZUH:
            return WazuhConnector(es_client, config=cfg, connector_id=cid)
        return ElasticConnector(es_client, config=cfg, connector_id=cid)

    def _build_rag(self) -> RagService:
        """Construct the RAG service, wiring the CaseStore (resolved-case memory)
        and selecting a persistent vector store. On the SQL state backend the
        SqlVectorStore is used (pgvector on Postgres, JSON+Python cosine on
        SQLite); on the ES backend a persistent ES vector store is used ONLY when a
        real management ES client is present. Otherwise the in-memory store."""
        store = None
        if self._is_sql_backend() and self._sql_engine is not None:
            try:
                from .stores.sql import SqlVectorStore

                store = SqlVectorStore(self._sql_engine)
                logger.info("RAG using persistent SQL vector store (%s)", self.secrets.state_backend)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Could not select SQL vector store (%s); using in-memory", exc)
            return RagService(
                self.gateway,
                self.prefs,
                store=store,
                cases=self._real_cases,
                # Round 14 (SPEC §4.10.18): the Published-only runbook corpus reads the
                # library (a provider, so a KV rebind is followed).
                library=lambda: self.runbook_library,
                health=getattr(self, "_rag_health", None),
                exclusions=getattr(self, "_precedent_exclusions", None),
                corpus_migrations=getattr(self, "_rag_corpus_migrations", None),
            )
        try:
            from .es.client import RealESClient
            from .tools.vectorstore import ESVectorStore

            if isinstance(self.es, RealESClient) and getattr(self.es, "_mgmt", None) is not None:
                store = ESVectorStore(self.es)
                logger.info("RAG using persistent ES vector store (tlsoc-agent-rag)")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not select ES vector store (%s); using in-memory", exc)
        return RagService(
            self.gateway,
            self.prefs,
            store=store,
            cases=self._real_cases,
            library=lambda: self.runbook_library,
            health=getattr(self, "_rag_health", None),
            exclusions=getattr(self, "_precedent_exclusions", None),
            corpus_migrations=getattr(self, "_rag_corpus_migrations", None),
        )

    def rebuild_log_source(self) -> None:
        """Re-point the agent's log surface after the configured sources change.

        Rebuilds the primary connector from ``self.prefs`` and updates the live
        components that hold it (poller, pipeline, chat), so a wizard-driven source
        change takes effect without a restart. (Elastic/OpenSearch wrap the same
        scoped ES client, so this is behaviour-identical for those two.)

        Round 4: also rebuild the PollerManager's per-source fan-out so an added /
        removed / re-primaried source is polled (or stops being polled) immediately —
        ``rebuild()`` re-points the primary child at the fresh ``log_source`` and
        rebuilds every non-primary child (closing any owned clients, no leak)."""
        self.log_source = self._build_log_source()
        self.poller._source = self.log_source
        self._real_pipeline._source = self.log_source
        self._real_chat_engine._source = self.log_source
        try:
            self.poller.rebuild()
        except Exception as exc:  # noqa: BLE001 — fan-out rebuild must never break a source edit
            logger.warning("Poller fan-out rebuild failed (%s); continuing", exc)
        # Round-4 Wave-4: rebuild() minted a FRESH primary Poller (via _build_primary),
        # which does not carry the EVENT-feed funnel hook — re-attach it so a source edit
        # keeps EVENT-feed routing wired. Best-effort; a missing hook only means routing
        # stays off (byte-identical realtime path).
        try:
            self.poller._primary._event_funnel = self._route_event_feed
        except Exception as exc:  # noqa: BLE001
            logger.debug("re-attaching event-funnel hook after rebuild failed (%s)", exc)
        # Round 19 (SRC SPEC 4.6): a source change re-checks keys that are due.
        try:
            from .engine import source_posture

            source_posture.schedule(self)
        except Exception as exc:  # noqa: BLE001 (advisory)
            logger.debug("source key check after rebuild did not start (%s)", exc)

    def get_prefs(self) -> Preferences:
        return self.prefs

    @classmethod
    def create(
        cls,
        secrets: Secrets | None = None,
        es: BaseESClient | None = None,
        provider_overrides: dict[str, BaseProvider] | None = None,
    ) -> "AppState":
        secrets = secrets or Secrets()
        if es is None:
            es = _build_es_client(secrets)
        return cls(secrets, es, provider_overrides)

    async def startup(self, *, start_poller: bool = True) -> None:
        # Round 20 (HEALTH SPEC 4.10 item 7): this process's start, for the Health page's
        # uptime, even when its sampler never starts.
        runtime_health.mark_started()
        await self.cache.connect()
        await self._bootstrap_state_backend()
        # Round 20 (LOGS SPEC 4.4): point the process read limiter at the live settings.
        _ = self.source_read_limiter
        # Cache keys are namespaced by the latest sanitized factory receipt. An
        # unavailable Jobs registry chooses a unique fail-safe namespace rather than
        # risking reuse of prior-tenant Redis evidence.
        try:
            self.cache.set_tenant_epoch(await self.jobs.factory_cache_epoch())
        except Exception as exc:  # noqa: BLE001
            logger.warning("Factory cache epoch unavailable (%s); isolating this boot", exc)
            self.cache.set_tenant_epoch(f"unavailable-{stdlib_secrets.token_hex(16)}")
        # Rebuild the process-local HTTP boundary from the durable fence before any
        # producer or request can mutate tenant state. A malformed/unreadable registry
        # fails closed with an opaque recovery owner; explicit repair is then required.
        factory_recovery = False
        try:
            fence_owner = await self.recover_factory_mutation_gate()
        except Exception as exc:  # noqa: BLE001
            logger.error("Jobs factory-fence status unavailable; entering safe-stop: %s", exc)
            fence_owner = f"unavailable-{stdlib_secrets.token_hex(16)}"
            await self.mutation_gate.close(fence_owner)
            await self.mutation_gate.mark_degraded(fence_owner)
            factory_recovery = True
        if fence_owner:
            factory_recovery = True
        self.prefs = await self.config_store.load()
        if factory_recovery:
            # Recovery boots are deliberately minimal. Do not seed users/rules,
            # reconcile RAG/runbooks/tuning, restore demo state, or start any Job,
            # poller, receiver, or scheduler writer. Read-only identity hydration is
            # enough for env-admin login or the guarded empty-store setup bootstrap;
            # a freshly submitted factory retry starts the JobRunner explicitly.
            await self.refresh_users()
            logger.warning(
                "AppState started in factory-reset recovery safe-stop (owner=%s)",
                fence_owner,
            )
            return
        # First-run seeding of the built-in rule catalog (C3-1): idempotent and
        # guarded by rule_catalog_seed_version so operator edits are never clobbered.
        self.prefs = await self.config_store.seed_rule_catalog(self.prefs)
        # Seed the demo/first admin (when auth is on + the store is empty) and fold
        # the user store into the AuthService so login + RBAC use real accounts.
        await self.seed_users()
        await self.refresh_users()
        self.rag = self._build_rag()
        self._real_pipeline._rag = self.rag
        self._real_chat_engine._rag = self.rag
        # Round 14 (SPEC §4.10.17, E9): convert the stored operator procedures into
        # runbooks once (or resume an interrupted run); the RAG reprojection then runs
        # in the background, so startup never waits for the embedding provider.
        # Before the Demo restore below, so the library is written as real state.
        try:
            await self.run_runbook_migration(project_in_background=True)
        except Exception as exc:  # noqa: BLE001 - resumed at the next start
            logger.error("Runbook migration did not finish (%s); it resumes at the next start", exc)
        # Round 21 (R21-RBS, SPEC 4.3): a stored rule id starting with ``pattern:`` was a
        # literal before this release and is a rule name pattern now. Logged once per
        # Published version; nothing is rewritten.
        try:
            from .engine.runbook_select import scan_legacy_pattern_ids

            scan_legacy_pattern_ids((await self._runbook_catalog()).operator)
        except Exception as exc:  # noqa: BLE001 - never block startup on a log line
            logger.info("Runbook rule pattern scan skipped (%s)", exc)
        # Round 17: a runbook trial's queue is process-local, so the records a restart
        # left waiting are excluded as lost (counted, never silently dropped).
        try:
            lost = await self.real_trial_shadows.sweep_lost()
            if lost:
                logger.info("Runbook trials: %d separate investigations were lost on restart", lost)
        except Exception as exc:  # noqa: BLE001 - never block startup on this
            logger.warning("Runbook trial restart sweep skipped (%s)", exc)
        # Round 4: now that the PERSISTED prefs (incl. configured sources) are loaded,
        # re-point the primary log surface + (re)build the PollerManager fan-out so a
        # deployment that boots WITH multiple persisted PULL sources polls ALL of them,
        # not just the primary. Byte-identical for the 0/1-source case (the fallback
        # connector is rebuilt identically). Best-effort — never blocks startup.
        try:
            self.rebuild_log_source()
        except Exception as exc:  # noqa: BLE001 — never block startup on a source rebuild
            logger.warning("Log-source / poller rebuild on startup failed (%s); continuing", exc)
        # Round-3 Wave-1: apply the operator's realtime heartbeat cadence onto the
        # process-wide EventBus singleton (idempotent, tolerates None). The bus is a
        # default-OFF transport — publishing is always safe; the /api/events endpoint
        # gates serving on Preferences.realtime.enabled. Never blocks startup.
        try:
            from .realtime import configure_event_bus

            configure_event_bus(getattr(self.prefs, "realtime", None))
        except Exception as exc:  # noqa: BLE001 — realtime config is best-effort
            logger.warning("Realtime bus configuration failed (%s); continuing", exc)
        # Upgrade reconciliation: active tuning rows created before independent
        # outcome provenance must be visible in Approvals immediately, not only after
        # the next cadence-eligible nightly pass. This drafts deduplicated review work
        # only; it never changes or rolls back the historical threshold.
        try:
            from .engine.threshold_tuner import queue_legacy_tuning_reviews

            reconciliation = await queue_legacy_tuning_reviews(
                self.tuning_store,
                self.proposals,
                self.audit,
            )
            if reconciliation.persistence_errors:
                self._scheduler_failure(
                    "threshold_tuner",
                    reconciliation.reason,
                )
        except Exception as exc:  # noqa: BLE001 — startup remains available
            self._scheduler_failure("threshold_tuner", exc)
            logger.warning(
                "Legacy tuning review reconciliation failed (%s); scheduler will retry",
                exc,
            )
        # Demo Mode (Wave 5): if a demo run was persisted as active, rebuild the
        # throwaway stack + re-seed so the read endpoints have a demo store to serve
        # (demo data is in-memory; the FLAG persists across restarts — re-seeding
        # restores a believable demo deterministically from the same seed).
        demo = getattr(self.prefs, "demo", None)
        if demo is not None and demo.active:
            try:
                await self.enable_demo(
                    mode=demo.mode, seed=demo.seed, history_days=demo.history_days,
                    tick_seconds=demo.tick_seconds, tick_jitter=demo.tick_jitter,
                    incident_rate=demo.incident_rate,
                )
            except Exception as exc:  # noqa: BLE001 — never block startup on demo re-seed
                logger.warning("Demo re-seed on startup failed (%s); continuing", exc)
        # Durable operator jobs are independent of polling/scheduler enablement and
        # must recover queued/expired work even in push-only or test-controlled runs.
        await self.job_runner.start()
        # Publish corpus emptiness so a deployment that restarts with a lost knowledge
        # corpus reports DEGRADED immediately, rather than waiting for the first
        # investigation to discover it. Seed-free, one cheap count, fail-open.
        try:
            await self.rag.refresh_corpus_health()
        except Exception as exc:  # noqa: BLE001 — never block startup on a probe
            logger.warning("RAG corpus health probe failed on startup (%s); continuing", exc)
        if start_poller and not factory_recovery:
            self.poller.start()
            self._receivers_enabled = True
            await self._start_receivers()
            # Round 19 (SRC SPEC 4.6): the saved sources' key check, 60 s after startup
            # (single flight; at most once per source per six hours).
            try:
                from .engine import source_posture

                source_posture.schedule(self, delay_s=source_posture.POSTURE_STARTUP_DELAY_S)
            except Exception as exc:  # noqa: BLE001 (advisory)
                logger.warning("Source key check did not start (%s); continuing", exc)
            # Round-4 Wave-4: start the gated background schedulers alongside the poller.
            # Each loop independently honours its feature gate; setup, demo, and the kill
            # switch gate all work, while PULL polling may be disabled for a push-only
            # tenant. Started under the SAME ``start_poller`` process-runtime guard the
            # offline tests already use to skip background tasks, so the test suite never
            # spawns them unless asked.
            await self._run_schedulers()
            await self._start_system_update_audit_reconciler()
            # Round 16 (WP06): the event-loop lag gauge GET /api/diagnostics/health reads.
            try:
                from .api.routes_diagnostics import start_loop_lag_monitor

                start_loop_lag_monitor(self)
            except Exception as exc:  # noqa: BLE001 (a gauge never blocks startup)
                logger.warning("Event-loop lag monitor did not start (%s); continuing", exc)
            # Round 20 (HEALTH-D6): the Health page's sampler, beside the lag monitor.
            try:
                runtime_health.start_sampler(self)
            except Exception as exc:  # noqa: BLE001 (a gauge never blocks startup)
                logger.warning("Health sampler did not start (%s); continuing", exc)
        logger.info(
            "AppState started (es=%s, setup_complete=%s, polling_enabled=%s)",
            type(self.es).__name__, self.prefs.setup_complete, self.prefs.polling_enabled,
        )

    async def _bootstrap_state_backend(self) -> None:
        """Create the OWN-state schema for the active backend.

        SQL backend → create the SQL tables (idempotent) and SKIP ES index
        bootstrap entirely (a SQL deployment needs no Elasticsearch for its own
        state). ES backend → bootstrap the tlsoc-agent-* indices as before."""
        if self._is_sql_backend() and self._sql_engine is not None:
            try:
                from .stores.sql import create_all

                await create_all(self._sql_engine)
            except Exception as exc:  # noqa: BLE001
                logger.error("SQL state schema bootstrap failed (%s); continuing", exc)
            return
        try:
            await bootstrap_indices(self.es)
        except Exception as exc:  # noqa: BLE001
            logger.error("Index bootstrap failed (%s); continuing", exc)

    async def _start_receivers(self) -> None:
        """Start background PUSH receivers for enabled configured sources.

        HTTP push receivers (webhook/HEC) are driven by the ``/api/ingest/{id}``
        route, not a task, so they are skipped here. Every other receiver
        (syslog/queues/object-store/file) runs as a guarded asyncio task whose
        ``emit`` feeds the shared :class:`IngestService`. A receiver that can't
        start (missing optional dep, bind error) is logged and skipped — it never
        blocks startup."""
        await self._stop_receivers()
        from .connectors.registry import get_registry
        from .constants import IngestMode

        reg = get_registry()
        for src in self.prefs.sources:
            if not src.enabled or not reg.is_receiver(src.source_type):
                continue
            cls = reg.get(src.source_type)
            if cls is None:
                continue
            if IngestMode.PUSH_HTTP in cls.manifest().ingest_modes:
                continue  # route-driven, no background task
            try:
                effective = {**src.config, **self.secrets.source_secrets(src.id)}
                receiver = cls(config=effective, connector_id=src.id)

                # Durable cursor for object-store / stream receivers (audit #7): persist
                # the last-processed marker keyed by this source id so a restart resumes.
                if hasattr(receiver, "attach_cursor_io"):
                    _cs = self.cursor_store
                    receiver.attach_cursor_io(
                        load=lambda _k=src.id: _cs.load_keyed(_k),
                        save=lambda cur, _k=src.id: _cs.save_keyed(_k, cur),
                    )

                async def _emit(events, _self=self, _sid=src.id):
                    # Real push receivers ALWAYS feed the REAL ingest path (even while
                    # demo is engaged) so live telemetry lands in the real store
                    # (hidden during demo, never mixed into the demo store).
                    await _self._real_ingest_service.ingest(events, _self.prefs, source_id=_sid)

                task = asyncio.create_task(
                    self._run_receiver(receiver, _emit, src.id)
                )
                task.add_done_callback(
                    lambda completed, _sid=src.id: self._receiver_done(_sid, completed)
                )
                self._receivers.append(receiver)
                self._receiver_tasks.append(task)
                logger.info("Started push receiver %s (%s)", src.id, src.source_type.value)
            except Exception as exc:  # noqa: BLE001 — one bad source must not block startup
                logger.error("Could not start receiver %s (%s): %s", src.id, src.source_type.value, exc)

    async def _run_receiver(self, receiver, emit, source_id: str) -> None:
        """Supervise one long-running receiver with bounded exponential backoff.

        Processing failures intentionally propagate out of transport loops so their
        offsets/messages remain unacknowledged. Without a supervisor that safety
        behavior permanently stopped the consumer. Restart the same configured
        receiver until reconciliation/shutdown cancels the task.
        """
        from .engine import receiver_status

        delay = 1.0
        while self._receivers_enabled:
            try:
                # Round 19 (SRC SPEC 4.5): the receiver's state for its source page and
                # its test (running, listening, retrying with the redacted error, stopped).
                receiver_status.mark_running(source_id)
                await receiver.start(emit, self.prefs)
                receiver_status.mark_stopped(source_id)
                if not self._receivers_enabled:
                    return
                logger.warning("Push receiver %s stopped; restarting", source_id)
            except asyncio.CancelledError:
                receiver_status.mark_stopped(source_id)
                raise
            except Exception as exc:  # noqa: BLE001 — supervised transport boundary
                receiver_status.mark_retrying(source_id, exc)
                logger.error(
                    "Push receiver %s failed; retrying in %.0fs: %s",
                    source_id,
                    delay,
                    exc,
                )
            try:
                await receiver.stop()
            except Exception:  # noqa: BLE001 — restart must continue after cleanup failure
                pass
            await asyncio.sleep(delay)
            delay = min(60.0, delay * 2.0)

    def _receiver_done(self, source_id: str, task: asyncio.Task) -> None:
        """Surface a receiver task exit instead of failing silently in the background."""
        if task.cancelled():
            return
        try:
            exc = task.exception()
        except asyncio.CancelledError:
            return
        if exc is None:
            if self._receivers_enabled:
                logger.warning("Push receiver %s stopped unexpectedly", source_id)
            return
        logger.error("Push receiver %s failed: %s", source_id, exc, exc_info=exc)

    async def reconcile_receivers(self) -> None:
        """Apply the current source/secret configuration to the live receivers.

        Reconciliation is intentionally idempotent and coarse-grained in version 0.1:
        stop the existing set cleanly, then start exactly the enabled configured set.
        This makes create/edit/delete/secret rotation effective without a process
        restart and prevents deleted file/syslog/queue consumers from lingering.
        Runtime states created with ``start_poller=False`` remain side-effect free.
        """
        if not self._receivers_enabled:
            return
        await self._start_receivers()

    async def _stop_receivers(self) -> None:
        for receiver in self._receivers:
            try:
                await receiver.stop()
            except Exception:  # noqa: BLE001
                pass
        tasks = list(self._receiver_tasks)
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._receivers = []
        self._receiver_tasks = []

    async def reload_prefs(self) -> Preferences:
        self.prefs = await self.config_store.load()
        return self.prefs

    async def update_prefs(self, prefs: Preferences) -> Preferences:
        """Persist + publish a fully-built ``Preferences`` document atomically.

        Serialized under ``self._prefs_lock`` so a concurrent writer cannot interleave
        its ``config_store.save`` / ``self.prefs = …`` with this one (last-writer-wins
        lost update). A caller doing a read-modify-write should prefer
        :meth:`mutate_prefs`, which performs the read INSIDE the same lock so it builds
        on the freshest prefs rather than a snapshot that a background writer may already
        have superseded."""
        async with self._prefs_lock:
            return await self._apply_prefs_locked(prefs)

    async def mutate_prefs(
        self, mutate: Callable[[Preferences], Preferences]
    ) -> Preferences:
        """Atomic read-modify-write of ``Preferences`` under the write lock.

        ``mutate`` receives the CURRENT ``self.prefs`` (read inside the lock) and returns
        the new document to persist. Because the read, the transform, and the save all
        happen while the lock is held, a caller's edit can no longer be clobbered by a
        concurrent full-document write that started from a stale snapshot — the fix for a
        source rename silently not persisting. ``mutate`` must be a pure, non-blocking
        transform (typically ``prefs.model_copy(update=…)``) and must NOT call back into
        ``update_prefs``/``mutate_prefs`` (the lock is not reentrant)."""
        async with self._prefs_lock:
            new_prefs = mutate(self.prefs)
            return await self._apply_prefs_locked(new_prefs)

    async def _apply_prefs_locked(self, prefs: Preferences) -> Preferences:
        """Persist ``prefs`` + refresh the live components that cache it. MUST be called
        with ``self._prefs_lock`` held (via :meth:`update_prefs` / :meth:`mutate_prefs`)."""
        # Round 20 (OPS-1): a writer that built the document with ``model_copy`` skipped the
        # validators, so the daily event review's sources are repaired here as on load: a
        # deleted source never stays in ``hunting.sources`` until the next restart.
        from .config import repair_hunting_sources

        prefs = repair_hunting_sources(prefs)
        await self.config_store.save(prefs)
        self.prefs = prefs
        # Keep the long-lived RagService pointed at the latest prefs so a settings
        # change (rag.enabled / use_resolved_cases / min_score / top_k) is live.
        self.rag.set_prefs(prefs)
        # Keep the MFA-enforce role set live after a settings change (Wave 2 / F3).
        try:
            self.auth.set_mfa_enforce_roles(
                list(getattr(getattr(prefs, "mfa", None), "enforce_for_roles", []) or [])
            )
        except Exception:  # noqa: BLE001
            pass
        # Keep the realtime EventBus heartbeat cadence live after a settings change
        # (Round-3 Wave-1). Idempotent + best-effort; never blocks a prefs write.
        try:
            from .realtime import configure_event_bus

            configure_event_bus(getattr(prefs, "realtime", None))
        except Exception:  # noqa: BLE001
            pass
        return prefs

    async def apply_secrets(self, updates: dict[str, str | bool | None]) -> None:
        """Wizard-driven runtime secret update (kept in memory only).

        LLM/enrichment keys take effect immediately (the gateway/enrich tools read
        ``self.secrets`` live). If any ES credential changed, rebuild the ES client
        and re-wire all components, then re-bootstrap indices.
        """
        es_changed = False
        for key, value in updates.items():
            if not hasattr(self.secrets, key):
                continue
            setattr(self.secrets, key, value)
            if key in _ES_SECRET_FIELDS:
                es_changed = True
        # Force the gateway to rebuild provider clients with the new keys.
        self.gateway.reset_providers()
        if es_changed:
            await self.poller.stop()
            try:
                await self.es.close()
            except Exception:  # noqa: BLE001
                pass
            self.es = _build_es_client(self.secrets)
            self._wire()
            try:
                await self._bootstrap_state_backend()
            except Exception as exc:  # noqa: BLE001
                logger.error("Re-bootstrap after credential change failed: %s", exc)
            self.prefs = await self.config_store.load()
            # ``_wire()`` rebuilt a FRESH AuthService whose synced view is only the env
            # base layer — the persisted (store) accounts have been dropped. Without a
            # refresh, an ES-credential change would silently lock every OOBE/stored
            # account out until the next user mutation or a restart. Re-fold the store
            # into the auth view now (guarded: a transient empty read can't evict, and a
            # genuinely-empty store is honoured). Best-effort — never break a credential
            # change on a user-store read.
            try:
                await self.refresh_users()
            except Exception as exc:  # noqa: BLE001
                logger.warning("Refreshing users after credential change failed (%s)", exc)
            if self.prefs.setup_complete:
                self.poller.start()

    # ------------------------------------------------------------------ #
    # Demo Mode lifecycle (Wave 5) — enable / reset / disable / status.
    # All reversible + isolated: enable builds a throwaway demo stack + seeds a
    # backdated history; disable stops the ticker, hard-deletes demo data by run_id,
    # and flips the flag so the real state returns intact.
    # ------------------------------------------------------------------ #
    async def enable_demo(
        self, *, mode: str = "seeded", seed: int | None = None,
        history_days: int | None = None, tick_seconds: float | None = None,
        tick_jitter: float | None = None, incident_rate: float | None = None,
        alert_interval_seconds: float | None = None,
        event_rate_per_second: float | None = None,
        preseed_recent_minutes: int | None = None,
        preseed_case_count: int | None = None,
        preseed_event_count: int | None = None,
        force_capabilities: bool | None = None,
    ) -> dict:
        async with self._demo_lifecycle_lock:
            return await self._enable_demo_unlocked(
                mode=mode,
                seed=seed,
                history_days=history_days,
                tick_seconds=tick_seconds,
                tick_jitter=tick_jitter,
                incident_rate=incident_rate,
                alert_interval_seconds=alert_interval_seconds,
                event_rate_per_second=event_rate_per_second,
                preseed_recent_minutes=preseed_recent_minutes,
                preseed_case_count=preseed_case_count,
                preseed_event_count=preseed_event_count,
                force_capabilities=force_capabilities,
            )

    async def _enable_demo_unlocked(
        self, *, mode: str = "seeded", seed: int | None = None,
        history_days: int | None = None, tick_seconds: float | None = None,
        tick_jitter: float | None = None, incident_rate: float | None = None,
        alert_interval_seconds: float | None = None,
        event_rate_per_second: float | None = None,
        preseed_recent_minutes: int | None = None,
        preseed_case_count: int | None = None,
        preseed_event_count: int | None = None,
        force_capabilities: bool | None = None,
    ) -> dict:
        """Engage demo mode: stamp a run_id, build the isolated stack, pre-generate a
        backdated historical case spread + a tight "just happened" pre-seed (recent
        cases + already-processed events), run one demo-local capability pass, write
        the seeded cases' Demo ledger rows, seed the shared RAG corpus once every seeded
        case exists, and (in ``live``) start the simulator. If a demo is already running
        it is disabled first (clean re-seed)."""
        from .config import DemoConfig
        from .engine.demo_generator import (
            build_org, generate_historical_cases, generate_recent_preseed, hits_to_raw,
        )
        from .engine.demo_runtime import DemoSimulator, DemoStack
        from .utils import new_id, now_utc, to_millis

        if self._demo is not None:
            await self._disable_demo_unlocked()

        cur = getattr(self.prefs, "demo", None) or DemoConfig()
        new_demo = DemoConfig(
            mode=("live" if mode == "live" else "seeded"),
            seed=int(seed if seed is not None else cur.seed),
            run_id=new_id("demorun-"),
            history_days=int(history_days if history_days is not None else cur.history_days),
            tick_seconds=float(tick_seconds if tick_seconds is not None else cur.tick_seconds),
            tick_jitter=float(tick_jitter if tick_jitter is not None else cur.tick_jitter),
            incident_rate=float(incident_rate if incident_rate is not None else cur.incident_rate),
            alert_interval_seconds=float(
                alert_interval_seconds if alert_interval_seconds is not None
                else cur.alert_interval_seconds),
            event_rate_per_second=float(
                event_rate_per_second if event_rate_per_second is not None
                else cur.event_rate_per_second),
            preseed_recent_minutes=int(
                preseed_recent_minutes if preseed_recent_minutes is not None
                else cur.preseed_recent_minutes),
            preseed_case_count=int(
                preseed_case_count if preseed_case_count is not None
                else cur.preseed_case_count),
            preseed_event_count=int(
                preseed_event_count if preseed_event_count is not None
                else cur.preseed_event_count),
            force_capabilities=bool(
                force_capabilities if force_capabilities is not None
                else cur.force_capabilities),
        )
        # Build and seed OFF to the side. Until the final synchronous swap, every
        # public read continues to see the complete real tenant; no caller can observe
        # a half-seeded demo (for example the 42 historical rows before capability
        # seeds finish). The closure serves pending prefs during construction and the
        # live prefs after this exact stack becomes active.
        pending_prefs = self.prefs.model_copy(deep=True)
        pending_prefs.demo = new_demo
        demo_stack = None

        def pending_or_live_prefs() -> Preferences:
            return (
                self.prefs
                if demo_stack is not None and self._demo is demo_stack
                else pending_prefs
            )

        def demo_attacher(case):
            return self._demo_runbook_attacher(demo_stack)(case)

        from .engine.threshold_automation import bind_demo_runbook_automation

        demo_stack = DemoStack(
            self.secrets, pending_or_live_prefs, run_id=new_demo.run_id,
            # D45: the Demo pipeline matches the real library (read only in Demo
            # Mode) with the Demo overlay, and attaches runs to Demo cases.
            runbook_catalog=self._runbook_catalog,
            runbook_attacher=demo_attacher,
            # Round 14 (SPEC §4.10.16, §4.10.18, D45): the Demo knowledge indexes project
            # the real library's Published runbooks, and a ``run_playbook`` rule on a
            # Demo case attaches into this stack while it is the active one.
            runbook_library=lambda: self.runbook_library,
            runbook_automation=bind_demo_runbook_automation(
                self, lambda: demo_stack is not None and self._demo is demo_stack,
            ),
            # Round 16 (SPEC §4.5 WP08): the shared case locks; the Demo registry's
            # finish notices go to this stack's own Inbox, audit and bus.
            case_locks=self.case_locks,
            on_investigation_finished=lambda handle: self._investigation_finished(
                handle, demo=demo_stack,
            ),
        )
        # Round 17 (critique 5): the Demo stack's own runbook trials, on its own KV and
        # mock model; the real service pauses while this stack is the active one.
        demo_stack.trial_shadows = self._demo_trial_shadows(demo_stack)
        demo_stack.pipeline.trial_shadow = demo_stack.trial_shadows
        # Round 19 (EVR, C38): deterministic $0 routing readings on the Demo pipeline.
        from .engine.demo_event_activity import DemoRoutingContext

        demo_stack.pipeline.routing_signals = DemoRoutingContext()

        # Pre-generate the backdated historical spread so "old" cases exist instantly.
        # Round 16 (B62): each seeded case's risk is computed from its own inputs, with
        # the asset map the Demo runs under, so it matches the case's impact chip.
        org = build_org(new_demo.seed)
        now_ms = to_millis(now_utc())
        seed_prefs = demo_stack._demo_prefs()
        cases = generate_historical_cases(
            new_demo.seed, org, history_days=new_demo.history_days,
            run_id=new_demo.run_id, now_millis=now_ms, prefs=seed_prefs,
        )

        # Pre-seed a tight "just happened" window: a varied trio of recent cases (1
        # TP-escalate, 1 NEEDS_HUMAN, 1 FP — not all terminal) + ~100 events already
        # batch-processed (fed through ingest ONCE so they count as ingested/correlated
        # volume in the noise-reduction/metrics surfaces, not decoration).
        recent_cases, recent_hits = generate_recent_preseed(
            new_demo.seed, org, run_id=new_demo.run_id, now_millis=now_ms,
            recent_minutes=new_demo.preseed_recent_minutes,
            case_count=new_demo.preseed_case_count,
            event_count=new_demo.preseed_event_count,
            prefs=seed_prefs,
        )
        # The capability seed cases (generated here so every seeded case is numbered
        # together; saved and acted on below).
        hitl_cases: list = []
        tuner_cases: list = []
        if new_demo.force_capabilities:
            try:
                from .engine.demo_generator import generate_capability_seed_cases

                hitl_cases, tuner_cases = generate_capability_seed_cases(
                    new_demo.seed, org, run_id=new_demo.run_id, now_millis=now_ms,
                    prefs=seed_prefs,
                )
            except Exception as exc:  # noqa: BLE001 — capability seeding never blocks enable
                logger.warning("demo capability seeding failed: %s", exc)
                hitl_cases, tuner_cases = [], []
        # Every seeded case gets its display number before it is saved, oldest first,
        # from the same nomenclature and sequence the demo pipeline continues.
        await demo_stack.number_seeded_cases([*cases, *recent_cases, *hitl_cases, *tuner_cases])
        # Round 16: each seeded case's own rows are kept in its Demo source before it is
        # saved, with the trigger reason correlation records from them (its source's
        # severity), so the Evidence tab reads its events from the first paint and the
        # runbook match below reads the same severity the case shows. Never blocks enable.
        try:
            from .engine.demo_generator import seed_demo_case_rows

            seed_demo_case_rows(
                demo_stack.sources, [*cases, *recent_cases, *hitl_cases, *tuner_cases], seed_prefs,
            )
        except Exception as exc:  # noqa: BLE001 - seeded rows never block enable
            logger.warning("demo seeded case rows not kept: %s", exc)
        # Round 20 (ruling LOGS1-R9 (1)): a few event documents on the Demo Elasticsearch
        # source name one seeded case's user or host in its window, so investigating that
        # case reads evidence on a source other than its own. Never blocks enable.
        try:
            from .engine.demo_event_logs import add_cross_source_storyline

            add_cross_source_storyline(
                demo_stack.elastic, [*cases, *recent_cases, *hitl_cases, *tuner_cases])
        except Exception as exc:  # noqa: BLE001 - the storyline never blocks enable
            logger.warning("demo cross-source storyline not added: %s", exc)
        # Round 14 (SPEC §4.10.9, §4.10.18, D45): the seeded cases never pass through the
        # pipeline, so each investigated one is stamped, before it is saved, with the
        # runbook the investigator would have read (the same match as the seeded runs
        # below), and the Metrics "Runbook usage" panel agrees with the Runbooks
        # library. The catalog is read once and reused for the runs. Never blocks enable.
        # Round 21 (R21-RBS SPEC 5.10): the seeded cases carry the selection facts live
        # extraction reads from their storylines (an empty recorded object otherwise), so the
        # other selection methods and Compare have facts on the Demo history. Never blocks enable.
        try:
            from .engine.demo_runbook_selection import stamp_demo_selection_facts

            stamp_demo_selection_facts([*cases, *recent_cases, *hitl_cases, *tuner_cases])
        except Exception as exc:  # noqa: BLE001 - seeded facts never block enable
            logger.warning("demo selection facts seeding failed: %s", exc)
        demo_runbook_catalog = None
        try:
            from .engine.demo_generator import seed_demo_runbook_guidance

            demo_runbook_catalog = await demo_stack.runbook_catalog()
            seed_demo_runbook_guidance(
                [*cases, *recent_cases, *hitl_cases, *tuner_cases], demo_runbook_catalog,
                prefs=demo_stack._demo_prefs(),  # noqa: SLF001 - same module owner
            )
        except Exception as exc:  # noqa: BLE001 - seeded guidance never blocks enable
            logger.warning("demo runbook guidance seeding failed: %s", exc)

        seeded_counter_cases = list(cases)
        for case in cases:
            self._write_guard(case, demo=True)
            await demo_stack.cases.save(case)
        for case in recent_cases:
            self._write_guard(case, demo=True)
            await demo_stack.cases.save(case)
        seeded_counter_cases.extend(recent_cases)
        # Materialise the ~100 already-processed benign events now; the coherent
        # ingested/clustered counter delta is recorded after every seeded case is known
        # (including capability cases) so the visible funnel can never claim fewer
        # clusters than cases.
        preseed_raws = []
        if recent_hits:
            try:
                dprefs = demo_stack._demo_prefs()  # noqa: SLF001 — same module owner
                preseed_raws = hits_to_raw(recent_hits, dprefs)
                demo_stack.preseed_events = len(preseed_raws)
            except Exception as exc:  # noqa: BLE001 — a bad pre-seed count never breaks enable
                logger.warning("demo pre-seed event counting failed: %s", exc)

        # Capability seeding: make the HITL / campaign / adaptive-tuning capabilities show
        # REAL signal on a fresh enable (previously only RAG did). Deterministic + demo-
        # scoped — a shared-entity NEEDS_HUMAN pair (→ fired threshold-automation opens
        # HITL proposals AND the pair folds into >= 1 campaign) plus a block of same-rule
        # CLOSED false-positives (→ the tuner clears its min-samples/Wilson-LB bar and
        # records one bounded observation). Every write lands in the DEMO stores; the real
        # HITL/tuning/campaign ledgers are untouched. Gated on force_capabilities because
        # the seeded automation rule + the tuner/campaign blocks are only forced ON there.
        if hitl_cases or tuner_cases:
            try:
                for case in (*hitl_cases, *tuner_cases):
                    self._write_guard(case, demo=True)
                    await demo_stack.cases.save(case)
                seeded_counter_cases.extend((*hitl_cases, *tuner_cases))
                # Fire threshold-automation on the NEEDS_HUMAN pair → >= 1 demo HITL proposal
                # (deterministic, $0 — runs on the already-saved demo cases; no LLM).
                await demo_stack.seed_hitl_proposals(hitl_cases)
            except Exception as exc:  # noqa: BLE001 — capability seeding never blocks enable
                logger.warning("demo capability seeding failed: %s", exc)

        # Round 14 (SPEC §4.10.18, D45): runbook runs on the seeded cases a person works,
        # in the Demo run store, so the Runbook tab and the library metrics show Demo
        # data from the first paint. Never blocks enable.
        try:
            from .engine.demo_generator import seed_demo_runbook_runs

            await seed_demo_runbook_runs(
                demo_stack.runbook_runs, list(seeded_counter_cases),
                demo_runbook_catalog if demo_runbook_catalog is not None
                else await demo_stack.runbook_catalog(),
                prefs=demo_stack._demo_prefs(),  # noqa: SLF001
                seed=new_demo.seed, now_millis=now_ms, audit=demo_stack.audit,
            )
        except Exception as exc:  # noqa: BLE001 - a seeded run never blocks enable
            logger.warning("demo runbook seeding failed: %s", exc)

        # Round 15 (SPEC D6.13): about six seeded automatic closes sampled for review
        # (three pending, two agreeing, one disagreeing) in the Demo ledger, with their
        # grades, history events and Demo audit rows. Never blocks enable.
        await self._seed_demo_auto_close_reviews(demo_stack, list(seeded_counter_cases), new_demo.seed, now_ms)

        # Round 17 (critique 5): the Demo runbook trial, on the Demo stack's own trial
        # store, after the review sample (its blind review joins the same queue).
        await self._seed_demo_runbook_trial(demo_stack, list(seeded_counter_cases), new_demo.seed, now_ms)
        # Round 19 (UIX SPEC 4.4): the Demo inbox, four notifications per recipient.
        await self._seed_demo_inbox(demo_stack, list(seeded_counter_cases), new_demo.seed, now_ms)

        # Round 19 (EVR, SPEC section 6): the Demo Event activity cases, after every other seeded
        # case (their numbers follow), counted in the funnel below like any other seeded case.
        event_activity_cases = await self._seed_demo_event_activity(demo_stack, now_ms)

        # Seed one coherent, deterministic 24h funnel delta. The transient benign batch
        # contributes inbound volume only. Every seeded case in the current dashboard
        # window contributes one correlated cluster plus at least one source event (or
        # its actual member count), which mirrors how a real cluster becomes a case.
        # Recording the aggregate instead of replaying fixtures through the live spine
        # preserves deterministic case ids while guaranteeing the presenter sees the
        # truthful invariant ``events >= clusters >= cases`` from the first paint.
        try:
            from .engine import noise_counters as nc
            from .engine.priority import band_of_case
            from .utils import parse_es_timestamp

            ingested = nc.count_events_by_band(preseed_raws, "ocsf_0_100")
            clustered = nc.zero_bands()
            case_events = nc.zero_bands()
            # Round 19 (EVR, 4.8): the role split the pipeline writes with every tick. The Event
            # activity cases' members are the records from feeds declared as Events, each case one
            # event cluster, each held with no signal, so the noise flow's Event activity lane, the
            # alert reduction's basis and the Event routing panel agree with Case Manager.
            events_ingested = nc.zero_bands()
            events_clustered = nc.zero_bands()
            no_signal = 0
            cutoff_ms = now_ms - 24 * 60 * 60 * 1000
            try:
                band_prefs = demo_stack._demo_prefs()  # noqa: SLF001 — same module owner
            except Exception:  # noqa: BLE001 — banding degrades, never blocks demo enable
                band_prefs = None
            for case in (*seeded_counter_cases, *event_activity_cases):
                created = parse_es_timestamp(case.created_at)
                if created is None or to_millis(created) < cutoff_ms:
                    continue
                # Resolve the band (persisted-then-derive-then-info) instead of reading
                # the read-time-only attribute, which is unset on most seeded cases and
                # dumped their whole clustered/case-event volume into "info".
                band = band_of_case(case, band_prefs)
                clustered[band] += 1
                members = case.member_event_keys or case.member_event_ids
                # Round 19 (EVR): an Event activity case counts every member it attached. Review of
                # the Round 20 integration (NP-5): every case opened from event logs counts in the
                # role split, the seeded history cases (``origin_role`` from their own rows, BS-2)
                # as well as the Event activity cases, as the pipeline counts every record from a
                # feed declared as Events. The alert reduction leaves those cases out of its cases
                # (``noise_counters``), so its records leave their members out too: one population.
                event_born = case.origin_role == "event"
                count = int(case.member_count or 0) if event_born else 0
                case_events[band] += max(1, len(members), count)
                if event_born:
                    events_ingested[band] += max(1, len(members), count)
                    events_clustered[band] += 1
                    if getattr(case.routing, "gate", None) == "no_signal":
                        no_signal += 1
            ingested = nc.merge_bands(ingested, case_events)
            await demo_stack.noise_counters.record({
                "ingested": ingested,
                "clustered": clustered,
                "suppressed": 0,
                "ignored": 0,
                "events_ingested": events_ingested,
                "events_clustered": events_clustered,
                "routing": {"no_signal": no_signal},
            })
        except Exception as exc:  # noqa: BLE001 — metrics never block demo enable
            logger.warning("demo coherent funnel seed failed: %s", exc)

        # Run ONE synchronous capability pass so even a 'seeded' demo (no ticker) shows a
        # campaign + a tuning observation immediately.
        try:
            await demo_stack.run_capability_pass()
        except Exception as exc:  # noqa: BLE001 — never break enable on a capability pass
            logger.debug("demo initial capability pass failed: %s", exc)

        # Round 15 (SPEC D3.12): the Demo audit rows of the seeded human work (the
        # acknowledgements, closes, comments and assignments the seeded cases credit to
        # the Demo SOC team), so Team activity counts what the cases show. Never blocks
        # enable.
        try:
            from .engine.demo_generator import seed_demo_team_activity

            await seed_demo_team_activity(demo_stack.audit, list(seeded_counter_cases), now_millis=now_ms)
        except Exception as exc:  # noqa: BLE001 - seeded rows never block enable
            logger.warning("demo team activity seeding failed: %s", exc)

        # Round 16 (B48, B69): the Demo ledger rows of the seeded investigations, one per
        # seeded case with a cost (simulated Demo spend), so a case's cost, its usage,
        # the Cost page and Agent effectiveness agree. Seeds of the Demo usage store,
        # never a model call (#6). Never blocks enable.
        try:
            from .engine.demo_generator import demo_seeded_usage_docs, seed_demo_investigation_audit

            usage_docs = demo_seeded_usage_docs(
                seeded_counter_cases, model=seed_prefs.investigator_model.model,
            )
            for doc in usage_docs:
                await demo_stack.usage_store.write_strict(doc)
            # The AI's own audit rows of those investigations (prompt, query, verdict),
            # so a seeded case's trace shows the AI's work behind its ledger row.
            await seed_demo_investigation_audit(demo_stack.audit, seeded_counter_cases, usage_docs)
        except Exception as exc:  # noqa: BLE001 - seeded rows never block enable
            logger.warning("demo seeded usage rows not written: %s", exc)

        # Round 16 (B35, B47, B65): seed the Demo knowledge corpus once every seeded case
        # and review is saved, so its first projection holds the analyst-confirmed seeded
        # cases as precedent and the Knowledge page is full from the first paint
        # (seeding it earlier, before the cases existed, left the precedent corpus empty
        # and raised false agent-health alerts). A cold corpus never breaks enable.
        try:
            await demo_stack.rag_service.ensure_seeded()
        except Exception as exc:  # noqa: BLE001 - a cold RAG never breaks enable
            logger.debug("demo RAG seed failed: %s", exc)

        # Commit the fully-built stack. Only the Demo switch is written, onto the LIVE
        # settings read inside the write lock: a real settings save that landed while
        # the stack was seeding (and has already written its ``settings.updated`` row)
        # is kept, never undone by the copy taken before seeding. mutate_prefs() does
        # not yield after assigning self.prefs; the following synchronous assignment
        # therefore presents one atomic off→ready transition to other asyncio tasks.
        await self.mutate_prefs(lambda live: live.model_copy(update={"demo": new_demo}))
        self._demo = demo_stack
        self._demo_generation += 1
        # Round 14: the seeded runs' Done lookup steps collect their read-only results
        # in the background through the live engine, once the Demo stack is the active
        # one (reset comes through here too). Never blocks enable.
        try:
            from .engine.demo_generator import schedule_demo_runbook_lookups

            schedule_demo_runbook_lookups(self, list(seeded_counter_cases), seed=new_demo.seed)
        except Exception as exc:  # noqa: BLE001 - seeded lookups never block enable
            logger.warning("demo runbook lookups not started: %s", exc)
        # Round 20 (DEMO-6): the Demo's seven daily event review reports are computed in the
        # background, shortly after the stack is the active one, so a fresh Demo's Standup line
        # and chat starter appear without anyone opening Hunts first. Never blocks enable.
        try:
            from .engine import demo_hunts

            demo_hunts.start_in_background(self, delay=demo_hunts.BACKGROUND_DELAY_S)
        except Exception as exc:  # noqa: BLE001 - the seeded reports never block enable
            logger.warning("demo daily event review reports not started: %s", exc)
        # Start the live simulator only after the complete stack is publicly visible.
        if new_demo.mode == "live":
            self._demo_sim = DemoSimulator(demo_stack, self.get_prefs, seed=new_demo.seed)
            self._demo_sim.start()
        logger.info("Demo mode ENABLED (mode=%s run_id=%s seeded %d + %d recent cases)",
                    new_demo.mode, new_demo.run_id, len(cases), len(recent_cases))
        return await self.demo_status()

    async def reset_demo(self) -> dict:
        async with self._demo_lifecycle_lock:
            return await self._reset_demo_unlocked()

    async def _reset_demo_unlocked(self) -> dict:
        """Delete the current demo data + re-seed from the SAME seed/run knobs (a
        fresh run_id). A no-op error-path when demo is not active."""
        cur = getattr(self.prefs, "demo", None)
        if self._demo is None or cur is None or not cur.active:
            return await self.demo_status()
        mode, seed = cur.mode, cur.seed
        hd, ts, tj, ir = cur.history_days, cur.tick_seconds, cur.tick_jitter, cur.incident_rate
        # Carry ALL the overhaul fields through the disable→enable round-trip so a reset
        # never silently drops them back to the DemoConfig defaults.
        ais, erps = cur.alert_interval_seconds, cur.event_rate_per_second
        prm, pcc, pec = cur.preseed_recent_minutes, cur.preseed_case_count, cur.preseed_event_count
        fc = cur.force_capabilities
        await self._disable_demo_unlocked()
        return await self._enable_demo_unlocked(
            mode=mode, seed=seed, history_days=hd, tick_seconds=ts,
            tick_jitter=tj, incident_rate=ir,
            alert_interval_seconds=ais, event_rate_per_second=erps,
            preseed_recent_minutes=prm, preseed_case_count=pcc, preseed_event_count=pec,
            force_capabilities=fc,
        )

    async def disable_demo(self) -> dict:
        async with self._demo_lifecycle_lock:
            return await self._disable_demo_unlocked()

    async def _disable_demo_unlocked(self) -> dict:
        """Stop the ticker, hard-delete ALL demo data (cases/audit/usage/events) by
        tearing down the throwaway stack, and flip demo OFF. The real state is
        untouched throughout, so it returns intact."""
        from .config import DemoConfig

        if self._demo_sim is not None:
            try:
                await self._demo_sim.stop()
            except Exception:  # noqa: BLE001
                pass
            self._demo_sim = None
        if self._demo_incident_sim is not None:
            try:
                await self._demo_incident_sim.stop()
            except Exception:  # noqa: BLE001
                pass
            self._demo_incident_sim = None
        if self._demo is not None:
            try:
                await self._demo.purge()
                await self._demo.aclose()
            except Exception:  # noqa: BLE001
                pass
            self._demo = None
            self._demo_generation += 1
        # Only the Demo switch is written, onto the live settings read inside the write
        # lock, so a real settings save made while the stack was torn down is kept.
        await self.mutate_prefs(lambda live: live.model_copy(update={"demo": DemoConfig()}))
        # Real cases investigated while Demo Mode was on get their runbook now (§4.10.4).
        self._start_deferred_runbook_attachments()
        logger.info("Demo mode DISABLED; real state restored")
        return await self.demo_status()

    async def demo_tick(self) -> dict:
        """Run ONE demo simulation tick on demand (a manual ``/poll`` while demo is
        engaged). Builds an ephemeral simulator for ``seeded`` mode (which has no
        background ticker) so the showcase can be driven manually. Returns the tick
        stats. A no-op when demo is off."""
        if self._demo is None:
            return {"benign": 0, "story": 0, "demo": False}
        sim = self._demo_control_simulator()
        stats = await sim.tick_once()
        stats["demo"] = True
        return stats

    def _demo_control_simulator(self):
        """Return the persistent simulator used by live or seeded/manual controls."""
        if self._demo_sim is not None:
            return self._demo_sim
        if self._demo_incident_sim is None:
            from .engine.demo_runtime import DemoSimulator

            seed = int(getattr(getattr(self.prefs, "demo", None), "seed", 1337) or 1337)
            self._demo_incident_sim = DemoSimulator(self._demo, self.get_prefs, seed=seed)
        return self._demo_incident_sim

    async def trigger_demo_incident(self, story_id: str | None = None) -> dict:
        """Trigger one cooldown-aware coherent attack inside the throwaway demo only."""
        if self._demo is None:
            return {
                "triggered": False,
                "reason": "demo mode is off",
                "scenario_id": story_id or "",
                "events": 0,
                "native_alerts": 0,
                "system_detections": 0,
                "cooldown_seconds": 0.0,
                "sources": {},
            }
        return await self._demo_control_simulator().trigger_incident(story_id)

    async def demo_status(self) -> dict:
        """A small status payload for GET /api/demo/status."""
        demo = getattr(self.prefs, "demo", None)
        mode = getattr(demo, "mode", "off") if demo else "off"
        run_id = getattr(demo, "run_id", "") if demo else ""
        case_count = 0
        proposals_open = 0
        campaigns_found = 0
        tuning_events = 0
        rag_chunks = 0
        sources: list[str] = []
        source_activity: list[dict] = []
        if self._demo is not None:
            try:
                _cases, case_count = await self._demo.cases.list(limit=1)
            except Exception:  # noqa: BLE001
                case_count = 0
            # Per-capability signal so the UI can show "these are live" (all best-effort).
            try:
                proposals_open = await self._demo.open_proposal_count()
            except Exception:  # noqa: BLE001
                proposals_open = 0
            try:
                # CampaignStore.list() returns (page, total).
                _cpage, campaigns_found = await self._demo.campaign_store.list()
                campaigns_found = int(campaigns_found)
            except Exception:  # noqa: BLE001
                campaigns_found = 0
            try:
                tuning_events = len(await self._demo.tuning_store.list())
            except Exception:  # noqa: BLE001
                tuning_events = 0
            try:
                rag_chunks = int((await self._demo.vectorstore.stats()).get("total_chunks", 0))
            except Exception:  # noqa: BLE001
                rag_chunks = 0
            try:
                sources = [str(row["id"]) for row in self.demo_sources_overlay()]
            except Exception:  # noqa: BLE001
                sources = []
            try:
                snapshot = self._demo.source_runtime_snapshot(
                    running=self._demo_sim is not None,
                )
                source_activity = list(snapshot.get("sources", []))
            except Exception:  # noqa: BLE001
                source_activity = []
        return {
            "mode": mode,
            "active": bool(demo and demo.active),
            "run_id": run_id,
            "seed": getattr(demo, "seed", 0) if demo else 0,
            "history_days": getattr(demo, "history_days", 0) if demo else 0,
            "tick_seconds": getattr(demo, "tick_seconds", 0.0) if demo else 0.0,
            "incident_rate": getattr(demo, "incident_rate", 0.0) if demo else 0.0,
            "alert_interval_seconds": getattr(demo, "alert_interval_seconds", 0.0) if demo else 0.0,
            "event_rate_per_second": getattr(demo, "event_rate_per_second", 0.0) if demo else 0.0,
            "preseed_recent_minutes": getattr(demo, "preseed_recent_minutes", 0) if demo else 0,
            "preseed_case_count": getattr(demo, "preseed_case_count", 0) if demo else 0,
            "preseed_event_count": getattr(demo, "preseed_event_count", 0) if demo else 0,
            "force_capabilities": bool(getattr(demo, "force_capabilities", True)) if demo else True,
            "simulator_running": self._demo_sim is not None,
            "ticking": self._demo_sim is not None,
            "case_count": case_count,
            "preseed_events": int(getattr(self._demo, "preseed_events", 0)) if self._demo else 0,
            "proposals_open": proposals_open,
            "campaigns_found": campaigns_found,
            "tuning_events": tuning_events,
            "rag_chunks": rag_chunks,
            "sources": sources,
            "source_activity": source_activity,
        }

    def demo_sources_overlay(self) -> list[dict]:
        """The Demo sources (the native simulators and, since Round 18, the Demo Elasticsearch store) shaped like a ``SourceInstance.model_dump`` for the
        read-time-only active source view on GET /api/sources + /sources/health. Built from
        the live ``DemoStack`` — NEVER written into ``Preferences.sources`` (so the real
        PollerManager / PUT /api/settings / the wizard never see them). Returns ``[]``
        when demo is off; real source configuration remains preserved and hidden until
        Demo Mode is disabled."""
        if self._demo is None:
            return []
        # Round 20 (LOGS-D24): the rows are the stack's own (``DemoStack.overlay_rows``), so the
        # investigator's Demo factory reads the same list bound to its stack.
        return self._demo.overlay_rows()

    def demo_source_connector(self, source_id: str):
        """Return one isolated native demo adapter by public source id.

        This is a read-only route seam: the adapters and their bounded rings live on
        the throwaway ``DemoStack`` and are never registered as tenant connectors or
        persisted in ``Preferences.sources``. ``None`` is returned off-demo/unknown.
        """
        if self._demo is None:
            return None
        # Round 20 (LOGS-D24): the stack-bound form (``DemoStack.source_connector``).
        return self._demo.source_connector(source_id)

    def demo_source_health_overlay(self) -> list[dict]:
        """Truthful, non-secret runtime health rows for the four demo adapters.

        Runtime counters come from the adapters' bounded activity rings. Static vendor
        identity comes from ``DEMO_SOURCE_SPECS``. No durable poll cursor is fabricated:
        these are push-style simulators, so ``last_poll_*`` remains ``None``/``0``.
        """
        if self._demo is None:
            return []
        runtime: dict[str, dict] = {}
        try:
            snapshot = self._demo.source_runtime_snapshot(
                running=self._demo_sim is not None,
            )
            runtime = {
                str(row.get("source_id") or row.get("id")): dict(row)
                for row in snapshot.get("sources", [])
                if isinstance(row, dict) and (row.get("source_id") or row.get("id"))
            }
        except Exception:  # noqa: BLE001 — health is advisory and fail-soft
            runtime = {}

        rows: list[dict] = []
        for source in self.demo_sources_overlay():
            sid = str(source["id"])
            activity = runtime.get(sid, {})
            last_event = int(activity.get("last_event_millis") or 0)
            events_total = int(
                activity.get("events_received", activity.get("events_total", 0)) or 0
            )
            alerts_total = int(
                activity.get("alerts_emitted", activity.get("alerts_total", 0)) or 0
            )
            system_detections_total = int(
                activity.get("system_detections_total", 0) or 0
            )
            try:
                events_per_min = float(activity.get("events_per_min") or 0.0)
            except (TypeError, ValueError):
                events_per_min = 0.0
            rows.append({
                "source_id": sid,
                "source_name": source.get("display_name") or sid,
                "source_type": source.get("source_type"),
                "enabled": True,
                "is_primary": False,
                "ingest_mode": source.get("ingest_mode"),
                "kind": activity.get("kind") or "push",
                "protocol": source.get("protocol"),
                "format": source.get("format"),
                "can_browse": True,
                "buffer_depth": int(activity.get("buffer_depth") or 0),
                "events_total": events_total,
                "alerts_total": alerts_total,
                "system_detections_total": system_detections_total,
                # Human-readable API aliases retained for UI consumers.
                "events_received": events_total,
                "alerts_emitted": alerts_total,
                "last_poll_millis": 0,
                "last_poll_at": None,
                "last_poll_ok": None,
                "last_poll_error": None,
                "last_event_millis": last_event,
                "events_per_min": events_per_min,
                "silent": bool(activity.get("silent", False)),
                "healthy": bool(activity.get("healthy", True)),
                "state": activity.get("state") or "ready",
                "last_error": activity.get("last_error"),
                "demo": True,
                # Round 20 (LOGS SPEC 4.4): the agents' read limiter at this source, as the real
                # rows carry it (a simulator's memory reads take no permit, so it reads zeros).
                "read_limiter": _limiter_health(sid),
            })
        return rows

    @staticmethod
    def _write_guard(case, *, demo: bool) -> None:
        """Assert a row's demo-ness matches the store it is about to be written to.

        A demo case MUST be tagged ``demo`` and carry a ``demo-…`` case_id; a real
        case must NOT. This is the belt-and-braces backstop ensuring no demo row ever
        leaks into the real store and vice-versa (#4)."""
        is_demo_row = ("demo" in (getattr(case, "tags", []) or [])) or str(
            getattr(case, "case_id", "")
        ).startswith("demo-")
        if demo and not is_demo_row:
            raise AssertionError("write-guard: a demo store write must carry a demo-tagged row")
        if not demo and is_demo_row:
            raise AssertionError("write-guard: a real store write must NOT carry a demo row")

    async def _flush_event_attach_buffer(self) -> None:
        """Save the event activity references the real pipeline's attach buffer still holds (Round 19
        EVR, C05), at shutdown. Never raises: shutdown goes on."""
        try:
            pipeline = getattr(self, "_real_pipeline", None)
            buffer = getattr(pipeline, "event_attach_buffer", None)
            if buffer is not None:
                await buffer.flush_all(self._real_cases, pipeline)
        except Exception:  # noqa: BLE001
            pass

    async def shutdown(self) -> None:
        try:
            # A turn still running at shutdown is abandoned like a reset-cancelled
            # one: its reservation is aborted so a retry runs fresh after restart.
            await self.cancel_chat_turns()
        except Exception:  # noqa: BLE001
            pass
        try:
            # Round 13: the chat starters' background readings (hunt, platform).
            from .engine.chat_starters import close_slow_signals

            await close_slow_signals(self)
        except Exception:  # noqa: BLE001
            pass
        try:
            await self.job_runner.stop()
        except Exception:  # noqa: BLE001
            pass
        try:
            await self.disable_demo()
        except Exception:  # noqa: BLE001
            pass
        try:
            await self._stop_system_update_audit_reconciler()
        except Exception:  # noqa: BLE001
            pass
        try:
            await self._stop_schedulers()
        except Exception:  # noqa: BLE001
            pass
        try:
            from .api.routes_diagnostics import stop_loop_lag_monitor

            await stop_loop_lag_monitor(self)
        except Exception:  # noqa: BLE001
            pass
        try:
            await runtime_health.stop_sampler(self)
        except Exception:  # noqa: BLE001
            pass
        try:
            await self.poller.stop()
        except Exception:  # noqa: BLE001
            pass
        self._receivers_enabled = False
        # Round 19 (SRC SPEC 4.6): the key check refresher stops with the server, before
        # its loop closes, so no pending check outlives the loop it runs on.
        try:
            from .engine import source_posture

            await source_posture.stop(self)
        except Exception:  # noqa: BLE001
            pass
        await self._stop_receivers()
        # Round 19 (EVR, C05): save the event activity references still buffered.
        await self._flush_event_attach_buffer()
        await self.cancel_mutation_tasks()
        # An investigation cancelled just now put back the references its build held (its case lock
        # release returns them to the buffer), after the flush above: save those too.
        await self._flush_event_attach_buffer()
        await self.gateway.aclose()
        await self.cache.aclose()
        owned = getattr(self, "_owned_log_client", None)
        if owned is not None and owned is not self.es:
            try:
                await owned.close()
            except Exception:  # noqa: BLE001
                pass
        try:
            await self.es.close()
        except Exception:  # noqa: BLE001
            pass
        if self._sql_engine is not None:
            try:
                await self._sql_engine.dispose()
            except Exception:  # noqa: BLE001
                pass
            self._sql_engine = None


class ChatSourceUnavailable(ValueError):
    """The chat request's explicit source cannot be queried (unknown, disabled,
    receiver-only or unbuildable). The message is an engine template."""


# Grants a chat route needs beyond the tool catalogue and the console map.
_CHAT_ROUTE_GRANTS: frozenset[tuple[str, str]] = frozenset({
    ("cases", "comment"),   # a case-scoped turn may write the case thread (§4.6)
    ("memory", "manage"),   # memory proposals / the compatibility memory carve-out (§4.8)
    ("models", "read"),     # a non-default model, money fields of /chat/context (§3.1, §8)
    ("cost", "view"),       # spent_today / remaining on /chat/context (§8)
})


def chat_grant_pairs() -> frozenset[tuple[str, str]]:
    """Every ``(resource, action)`` a chat request is evaluated against:
    ``registry.catalogue_grant_pairs() | app.knowledge.console_grant_pairs()`` plus
    the route-level grants. An unavailable corpus contributes nothing."""
    from .agents.chat_tools.registry import catalogue_grant_pairs

    pairs = set(catalogue_grant_pairs()) | set(_CHAT_ROUTE_GRANTS)
    try:
        from .knowledge import console_grant_pairs

        pairs |= set(console_grant_pairs())
    except Exception:  # noqa: BLE001 -- no corpus: no console targets to grant
        pass
    return frozenset(pairs)


def _context_time_range(body: Any) -> Any:
    """``body.context.time_range`` as a validated ``TimeRange`` (the §3.1 default
    below the chip), or ``None`` when absent or invalid. The screen context is
    best-effort, so a malformed window is ignored rather than failing the turn."""
    from .models import TimeRange

    context = getattr(body, "context", None)
    raw = getattr(context, "time_range", None)
    if not isinstance(raw, dict):
        return None
    start, end = raw.get("from"), raw.get("to")
    if not isinstance(start, str) or not start.strip():
        return None
    try:
        return TimeRange.model_validate({
            "from": start, "to": end if isinstance(end, str) and end.strip() else "now",
        })
    except Exception:  # noqa: BLE001 -- a malformed screen window is no window
        return None


def _coerce_bool(v: Any, default: bool = True) -> bool:
    if isinstance(v, bool):
        return v
    if isinstance(v, str):
        return v.strip().lower() not in ("false", "0", "no", "off", "")
    return default if v is None else bool(v)


def _source_es_overrides(merged: dict[str, Any]) -> dict[str, Any]:
    """Translate a source's merged config+secrets into Secrets connection overrides.
    Returns {} when the source specifies no ES connection settings (→ use the shared
    global client). This is what makes a source's es_verify_certs/es_ca_cert apply."""
    out: dict[str, Any] = {}
    if merged.get("es_url"):
        out["es_url"] = str(merged["es_url"])
    if merged.get("es_api_key"):
        out["es_api_key"] = str(merged["es_api_key"])
    if "es_verify_certs" in merged:
        out["es_verify_certs"] = _coerce_bool(merged.get("es_verify_certs"))
    if merged.get("es_ca_cert"):
        out["es_ca_cert"] = str(merged["es_ca_cert"])
    return out


def parse_user_agent(ua: str) -> dict[str, str]:
    """A tiny, dependency-free User-Agent parser (Wave 3, stdlib only).

    Returns ``{"ua_browser", "ua_os", "client_type"}`` — best-effort, never raises.
    This is heuristic (NOT a full UA database) and produces PLAIN labels rendered as
    text by the UI (#9). An unrecognised UA degrades to empty strings."""
    raw = (ua or "").strip()
    low = raw.lower()
    if not raw:
        return {"ua_browser": "", "ua_os": "", "client_type": ""}
    # Browser (order matters — Edge/Chrome share tokens; check the more specific first).
    browser = ""
    for needle, label in (
        ("edg/", "Edge"), ("edga/", "Edge"), ("edgios/", "Edge"),
        ("opr/", "Opera"), ("opera", "Opera"),
        ("chrome/", "Chrome"), ("crios/", "Chrome"),
        ("firefox/", "Firefox"), ("fxios/", "Firefox"),
        ("safari/", "Safari"),
        ("curl/", "curl"), ("python-requests", "python-requests"),
        ("postmanruntime", "Postman"), ("httpie", "HTTPie"),
    ):
        if needle in low:
            browser = label
            break
    # OS family.
    os_name = ""
    for needle, label in (
        ("windows nt 10", "Windows"), ("windows nt 11", "Windows"), ("windows", "Windows"),
        ("iphone", "iOS"), ("ipad", "iPadOS"),
        ("mac os x", "macOS"), ("macintosh", "macOS"),
        ("android", "Android"),
        ("cros", "ChromeOS"),
        ("linux", "Linux"),
    ):
        if needle in low:
            os_name = label
            break
    # Client type heuristic.
    if any(t in low for t in ("curl/", "python-requests", "postmanruntime", "httpie", "go-http", "okhttp")):
        client_type = "api"
    elif any(t in low for t in ("mobile", "iphone", "android")):
        client_type = "mobile"
    elif browser:
        client_type = "browser"
    else:
        client_type = ""
    return {"ua_browser": browser, "ua_os": os_name, "client_type": client_type}


#: A verdict and a status in the Console's words, for the AI investigation notices
#: (Round 16 SPEC §4.5 WP08; research ``ai-investigating`` §4.5). Enums only (#9).
#: The verdict is the case header's word (the Console's ``verdictWords``): one term,
#: "Needs human review", in the Inbox and on the case.
_AI_VERDICT_WORDS = {
    "TRUE_POSITIVE": "True positive",
    "FALSE_POSITIVE": "False positive",
    "NEEDS_HUMAN": "Needs human review",
}
_AI_STATUS_WORDS = {
    "new": "New",
    "open": "Open",
    "needs_human": "Open, awaiting analyst",
    "investigating": "Investigating",
    "escalated": "Escalated",
    "on_hold": "On hold",
    "resolved": "Resolved",
    "closed": "Closed",
}


def _ai_verdict_words(value: Any) -> str:
    return _AI_VERDICT_WORDS.get(str(value or "").upper(), "not recorded")


def _ai_status_words(value: Any) -> str:
    return _AI_STATUS_WORDS.get(str(value or "").lower(), "not recorded")


def _ai_finish_body(handle: Any) -> str:
    """The body of the requester's "AI investigation finished" notice, by outcome."""
    outcome = getattr(handle, "outcome", None)
    status = _ai_status_words(getattr(handle, "status_after", None))
    if outcome == "routed_to_person":
        return (
            "The investigation could not finish, so the case was routed to a person. "
            f"Status: {status}."
        )
    if outcome == "cancelled":
        return "The investigation was stopped before it finished. The case was not changed."
    if outcome == "failed":
        return "The investigation could not finish and the case was not saved."
    if outcome == "unchanged":
        return "An open case already holds these events, so this case was not changed."
    return f"Verdict: {_ai_verdict_words(getattr(handle, 'verdict_after', None))}. Status: {status}."


def geo_for_ip(ip: str) -> dict[str, str]:
    """Best-effort IP → ``{"ip_city", "ip_country"}`` (Wave 3). Stdlib only and a
    NO-OP by default — we add NO geo dependency and make NO network call. A private/
    loopback/empty IP yields a friendly local label; everything else yields empties
    (a future operator-supplied offline geo DB could fill these in). Never raises."""
    addr = (ip or "").strip()
    if not addr:
        return {"ip_city": "", "ip_country": ""}
    try:
        import ipaddress

        parsed = ipaddress.ip_address(addr)
        if parsed.is_loopback or parsed.is_private or parsed.is_link_local:
            return {"ip_city": "", "ip_country": "Local network"}
    except ValueError:
        pass
    return {"ip_city": "", "ip_country": ""}


class _BatchJobService:
    """Durable BATCH-inference service (Round-4 Wave-3 — submit / poll / process).

    A THIN orchestrator that ties the batch-provider SPI (``llm/batch.py``) to the
    durable :class:`app.stores.batch_jobs.BatchJobStore` + the ONE LLM gateway ledger.
    It is INERT until Wave-4 calls it: constructing it opens no connection and reads no
    network; each provider is built on demand and closed after use.

    Ledger invariant (#6): result folding is delegated to
    ``BatchJobStore.process_results`` which writes EXACTLY ONE ``UsageDoc`` per result
    (deduped by ``custom_id``, at the 0.5× batch rate) — so a re-poll/restart never
    double-writes. It NEVER imports ``case_manager`` / calls ``decide()`` (#3) — folding
    verdict text into cases is the pipeline's job downstream.

    Provider acceptance and local provider-id persistence are not one transaction.
    The durable local outbox prevents duplicate submission on normal cursor replay,
    but neither bundled provider exposes a universal idempotency/recovery key for the
    narrow crash window after remote acceptance and before ``provider_batch_id`` is
    saved. That boundary is surfaced as an operational limitation rather than claimed
    as exactly-once remote submission."""

    def __init__(
        self, *, store, gateway, make_provider, get_prefs, reenter=None, state=None
    ) -> None:
        self._store = store
        self._gateway = gateway
        self._make_provider = make_provider
        self._get_prefs = get_prefs
        # Optional ``async reenter(job, results) -> int`` hook: re-enters LLM-CONFIRMED
        # event-detections into the SAME correlate→pipeline path (#4/#3). None → results
        # are only billed (a plain investigation batch), never re-entered here.
        self._reenter = reenter
        self._state = state

    async def _project_inbox(self, job) -> None:
        if self._state is None:
            return
        try:
            from .engine.batch_inbox import reconcile_batch_inbox

            await reconcile_batch_inbox(self._state, job)
        except Exception as exc:  # projection outbox is retried; provider work proceeds
            logger.warning("LLM Batch Inbox projection failed for %s: %s", job.id, exc)

    async def reconcile_inbox(self) -> None:
        """Retry every bounded Batch Inbox outbox, including terminal rows."""
        for job in await self._store.list_strict():
            await self._project_inbox(job)

    @property
    def store(self):
        return self._store

    def enabled(self) -> bool:
        """Whether batch inference is turned on (``Preferences.batch.enabled``). Wave-4
        gates on this; default OFF so nothing routes to batch out of the box."""
        return bool(getattr(getattr(self._get_prefs(), "batch", None), "enabled", False))

    @staticmethod
    def _outbox_id(provider: str, model: str, requests: list[dict]) -> str:
        """Deterministic identity for one local submission intent.

        It is derived from the provider/model plus the stable request bodies, so a
        cursor retry after an accepted local write finds the same outbox row and never
        issues a second remote submission from the normal replay path.
        """
        import hashlib
        import json

        payload = json.dumps(
            {"provider": provider, "model": model, "requests": requests},
            sort_keys=True,
            separators=(",", ":"),
            default=str,
        ).encode("utf-8")
        return f"batch-outbox-{hashlib.sha256(payload).hexdigest()[:32]}"

    async def _submit_outbox(self, job):
        """Try one remote submission for a previously durable local outbox row.

        Provider/network errors are persisted on the row and returned as queued work;
        the scheduler retries them via :meth:`poll`.  A failure to persist either the
        initial row or the attempt status still raises to the Poller, preserving its
        cursor.
        """
        from .utils import iso_now

        # Every submission entry point shares one strict durable lease. The local row
        # is intentionally visible before this claim so the Poller cursor may advance,
        # but a scheduler pass racing this caller now observes the active lease and
        # performs no second provider call.
        job, lease_token = await self._store.claim_submission(job.id)
        if job is None:
            raise RuntimeError("batch outbox disappeared before provider submission")
        if lease_token is None:
            return job
        provider_client = None
        try:
            try:
                provider_client = self._make_provider(job.provider)
                remote = await provider_client.submit(job.model, list(job.requests))
                if not remote.provider_batch_id:
                    raise RuntimeError("batch provider accepted no provider_batch_id")
            except Exception as exc:  # noqa: BLE001 - durable retryable provider error
                failed = await self._store.fail_submission(job.id, lease_token, str(exc))
                if failed is None:
                    raise RuntimeError(
                        "batch outbox disappeared while recording provider failure"
                    ) from exc
                await self._project_inbox(failed)
                return failed

            # Persist acceptance before closing the client. A slow/hung close must not
            # leave a remotely accepted row looking unsubmitted long enough for its
            # lease to expire and a scheduler to POST it again.
            remote.id = job.id
            remote.requests = list(job.requests)
            remote.submitted_at = remote.submitted_at or job.submitted_at or iso_now()
            accepted = await self._store.complete_submission(
                job.id, lease_token, remote
            )
            if accepted is None:
                raise RuntimeError(
                    "batch outbox disappeared while recording provider acceptance"
                )
            await self._project_inbox(accepted)
            return accepted
        finally:
            if provider_client is not None:
                try:
                    await provider_client.aclose()
                except Exception as exc:  # noqa: BLE001 - close cannot erase acceptance
                    logger.debug("batch provider close failed after submit: %s", exc)

    async def submit(self, provider: str, model: str, requests: list[dict], *, candidates=None):
        """Persist a local outbox row, then opportunistically submit it remotely.

        The local write happens FIRST. Provider/network failure therefore leaves
        resume-safe queued work and does not lose an EVENT-feed tick.

        ``candidates`` — an optional ``{custom_id -> serialised CandidateAlert}`` map for an
        EVENT-detection batch. Persisted onto the job so :meth:`process` can reconstruct
        the survivors and RE-ENTER the pipeline (same-signature cluster #4) when the
        confirmations return. None/empty for a plain investigation batch."""
        from .constants import BatchJobState
        from .models import BatchJob
        from .utils import iso_now

        clean_requests = list(requests or [])
        local_id = self._outbox_id(provider, model, clean_requests)
        tracking: dict[str, dict] = {}
        for request in clean_requests:
            cid = str(request.get("custom_id", "") or "").strip()
            if cid:
                tracking[cid] = {"retrieved": False, "result_state": None}
        job = BatchJob(
            id=local_id,
            provider=provider,
            model=model,
            state=BatchJobState.SUBMITTED,
            custom_ids=tracking,
            requests=clean_requests,
            candidates=dict(candidates or {}),
            submitted_at=iso_now(),
        )
        if self._state is not None:
            from .engine.batch_inbox import prepare_batch_inbox_audience

            job = await prepare_batch_inbox_audience(self._state, job)
        # This is the acceptance boundary used by the Poller cursor. Creation is a
        # strict atomic CAS: simultaneous identical submitters share one local intent.
        # The provider call is separately leased because the scheduler can observe the
        # row between this creation and the opportunistic submit below.
        job, created = await self._store.create_if_absent(job)
        if not created:
            await self._project_inbox(job)
            return job
        await self._project_inbox(job)
        return await self._submit_outbox(job)

    async def poll(self, job):
        """Refresh one job's state from its provider and persist it. Returns the job."""
        if not job.provider_batch_id:
            if job.requests:
                return await self._submit_outbox(job)
            # Legacy/corrupt submitted rows without an outbox payload cannot be retried
            # safely. Keep them visible rather than inventing or dropping requests.
            return job
        prov = self._make_provider(job.provider)
        try:
            job = await prov.poll(job)
        finally:
            await prov.aclose()
        saved = await self._store.save(job)
        await self._project_inbox(saved)
        return saved

    async def process(self, job, *, role: str = "investigator", surface: str = "batch"):
        """Stream a completed job's results, fold them through the ONE gateway ledger
        EXACTLY once (deduped by ``custom_id``, #6), then RE-ENTER any LLM-CONFIRMED
        event-detection into the SAME correlate→pipeline path (#4/#3) via the injected
        ``reenter`` hook. Returns the newly-recorded results.

        Ledger retrieval and detection re-entry are separate durable transitions. A
        successful ledger fold marks a candidate ``reentry_state=pending``; this method
        leases each pending result, calls the case pipeline, then confirms completion.
        A failure returns it to pending, so the scheduler retries without another ledger
        row. Non-detection batches retain the historical newly-recorded return value."""
        prov = self._make_provider(job.provider)
        try:
            results = list(await prov.results(job))
        finally:
            await prov.aclose()
        recorded = await self._store.process_results(
            job, results, self._gateway, role=role, surface=surface
        )
        if not getattr(job, "candidates", None):
            current = await self._store.get_strict(job.id)
            if current is not None:
                await self._project_inbox(current)
            return recorded

        by_id = {
            str(getattr(result, "custom_id", "") or ""): result
            for result in results
            if str(getattr(result, "result_type", "succeeded")) == "succeeded"
        }
        claims = await self._store.claim_reentries(job.id, by_id)
        completed = []
        for custom_id, token in claims.items():
            result = by_id.get(custom_id)
            if result is None:
                await self._store.fail_reentry(
                    job.id, custom_id, token, "provider result unavailable for re-entry"
                )
                continue
            if self._reenter is None:
                await self._store.fail_reentry(
                    job.id, custom_id, token, "detection re-entry hook is not configured"
                )
                continue
            try:
                current = await self._store.get_strict(job.id)
                await self._reenter(current or job, [result])
            except Exception as exc:  # noqa: BLE001 — durable pending state retries
                await self._store.fail_reentry(
                    job.id, custom_id, token, f"detection re-entry failed: {exc}"
                )
                continue
            if await self._store.complete_reentry(job.id, custom_id, token):
                completed.append(result)
        current = await self._store.get_strict(job.id)
        if current is not None:
            await self._project_inbox(current)
        return completed


def _build_es_client(secrets: Secrets) -> BaseESClient:
    use_real = secrets.es_store_enabled and bool(secrets.es_mgmt_api_key or secrets.es_api_key)
    if use_real:
        try:
            from .es.client import RealESClient

            return RealESClient(secrets)
        except Exception as exc:  # noqa: BLE001
            logger.error("Could not build real ES client (%s); using in-memory store", exc)
    else:
        logger.warning(
            "No ES key configured (or es_store_enabled=false); using IN-MEMORY store. "
            "Data will NOT persist. Set ES_MGMT_API_KEY for a real deployment."
        )
    from .es.fake import InMemoryESClient

    return InMemoryESClient()
