"""Round 20 HEALTH: the check catalogue, verdict, precedence and "since" (health SPEC
4.8, 5.6; acceptance A4 to A7 and A9).

Table-driven over :class:`HealthSnapshot` builders: a healthy baseline, and for each of
the 46 checks a change that makes it hold (over the readings its dwell rule needs).
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from app.engine import health_assess as ha
from app.engine.health_assess import AssessState, HealthInputs, HealthSnapshot, ProbeResult
from app.engine.runtime_health import map_worker
from app.models_health import (
    AiBlock,
    ApiReading,
    ApplicationBlock,
    AuditBlock,
    BackgroundBlock,
    BudgetReading,
    CacheReading,
    CachesBlock,
    ChatReading,
    CollectionReading,
    DiskReading,
    EventLoopReading,
    InvestigationsReading,
    JobsReading,
    NotificationsReading,
    ProcessCpu,
    ProcessMemory,
    ProviderRow,
    RealtimeBlock,
    SchemaMigrationReading,
    SourcesBlock,
    SpendFigures,
    StoreBlock,
    WorkerRow,
)

T0 = datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc)
STARTED = "2026-12-16T08:00:00+00:00"


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def base(step: int = 0) -> HealthSnapshot:
    """A healthy reading, ``step`` sampler ticks (10 s) after T0."""
    now = T0 + timedelta(seconds=10 * step)
    mono = 1000.0 + 10 * step
    probes = (
        ProbeResult(mono=mono - 30, at=_iso(now - timedelta(seconds=30)), ok=True, ms=3.0),
        ProbeResult(mono=mono, at=_iso(now), ok=True, ms=4.0),
    )
    return HealthSnapshot(
        now=now, mono=mono, demo_active=False, started_at=STARTED, instance="abcdef012345",
        application=ApplicationBlock(
            version="0.2.1", release_channel="testing", commit_sha="0123456789ab", build_time=STARTED,
            provenance_complete=True, started_at=STARTED, uptime_seconds=3600, background_started=True,
            platform="Linux x86_64",
            memory=ProcessMemory(rss_bytes=200, limit_bytes=1000, limit_source="cgroup_v2", used_fraction=0.2),
            cpu=ProcessCpu(percent_1m=5.0, cores=2.0, capacity_fraction=0.025),
            event_loop=EventLoopReading(available=True, p99_ms=5.0, worst_ms=20.0, samples=600),
            api=ApiReading(requests=100, server_errors=0, client_errors=2, per_minute=6.7),
            threads=8, asyncio_tasks=40, open_files=100, open_files_limit=1000,
            data_volume=DiskReading(total_bytes=100 * 1024 ** 3, free_bytes=50 * 1024 ** 3, free_fraction=0.5),
        ),
        store=StoreBlock(backend="postgres", store_type="PostgresStateStore", persistent=True, top_bar="healthy",
                         reachable=True, latency_ms=4.0, probes=2, last_ok_at=_iso(now),
                         schema_migration=SchemaMigrationReading(state="ok")),
        sources=SourcesBlock(total=1, enabled=1, collection=CollectionReading(running=True, pull_sources=1)),
        ai=AiBlock(runtime_ready=True, runtime_provider="openai", providers=[],
                   budget=BudgetReading(budget_enabled=True, on_exceed="block", daily_cap_usd=10.0,
                                        spend=SpendFigures(today_usd=1.0, daily_fraction=0.1, daily_band="ok"))),
        background=BackgroundBlock(workers=[], jobs=JobsReading(), investigations=InvestigationsReading(slots_cap=3),
                                   chat=ChatReading(), notifications=NotificationsReading(channels_enabled=1)),
        realtime=RealtimeBlock(),
        caches=CachesBlock(cache=CacheReading(backend="redis", configured=True, connected=True, reachable=True)),
        audit=AuditBlock(writes_15m=10, writes_1h=40, last_write_at=_iso(now)),
        unknowns=[],
        inputs=HealthInputs(setup_complete=True, polling_enabled=True, kill_switch=False, background_started=True,
                            degraded_reasons=(), poller_alive=True, store_probes=probes,
                            jobs_read=(mono, True)),
    )


Mutate = Callable[[HealthSnapshot, int], None]


def run(mutate: Mutate | None = None, steps: int = 8, *, state: AssessState | None = None,
        demo: bool = False, start: int = 0) -> tuple[list[Any], AssessState, HealthSnapshot]:
    """``steps`` assessments 10 s apart from ``start``, each over ``base(step)`` changed
    by ``mutate``."""
    state = state or AssessState()
    checks: list[Any] = []
    snap = base(start)
    for step in range(start, start + steps):
        snap = base(step)
        snap.demo_active = demo
        if mutate is not None:
            mutate(snap, step)
        checks, _sections, state = ha.assess(snap, demo_active=demo, previous=state, now=snap.now)
    return checks, state, snap


def ids(checks: list[Any]) -> set[str]:
    return {c.id for c in checks}


def _probes(snap: HealthSnapshot, oks: list[tuple[bool, float | None]]) -> None:
    n = len(oks)
    snap.inputs.store_probes = tuple(
        ProbeResult(mono=snap.mono - 30 * (n - 1 - i), at=_iso(snap.now - timedelta(seconds=30 * (n - 1 - i))),
                    ok=ok, ms=ms)
        for i, (ok, ms) in enumerate(oks)
    )


def _set(path: str, value: Any) -> Mutate:
    def mutate(snap: HealthSnapshot, _step: int) -> None:
        target: Any = snap
        parts = path.split(".")
        for part in parts[:-1]:
            target = getattr(target, part)
        setattr(target, parts[-1], value)
    return mutate


def _many(*mutations: Mutate) -> Mutate:
    def mutate(snap: HealthSnapshot, step: int) -> None:
        for m in mutations:
            m(snap, step)
    return mutate


def _provider(state: str, provider: str = "anthropic") -> Mutate:
    def mutate(snap: HealthSnapshot, _step: int) -> None:
        snap.ai.providers = [ProviderRow(provider=provider, channel="completion", state=state,
                                         consecutive_failures=4, last_failure_class="unauthenticated")]
    return mutate


def _failing_source(snap: HealthSnapshot, step: int) -> None:
    snap.inputs.source_ticks = {"s1": (_iso(T0 + timedelta(seconds=30 * step)), False)}
    snap.inputs.source_reasons = {"s1": "The key was rejected (HTTP 401)."}


def _jobs_unreadable(snap: HealthSnapshot, _step: int) -> None:
    snap.background.jobs = JobsReading(readable=False)
    snap.inputs.jobs_read = (snap.mono, False)


def _worker(snap: HealthSnapshot, _step: int) -> None:
    snap.background.workers = [WorkerRow(id="threshold_tuner", state="failing", cadence="nightly",
                                         last_attempt_at=_iso(T0), last_success_at=None,
                                         error="RuntimeError: boom")]


def _retrying(snap: HealthSnapshot, _step: int) -> None:
    snap.inputs.receivers = {"r1": ("retrying", _iso(T0 - timedelta(seconds=120)))}


#: Each check id and the change that makes it hold (A4).
HOLDS: dict[str, Mutate] = {
    "store_unreachable": lambda s, _i: _probes(s, [(True, 3.0), (False, None), (False, None)]),
    "schema_migration_failed": _set("store.schema_migration", SchemaMigrationReading(state="failed", failed=True)),
    "audit_failing": _many(_set("audit.failed_15m", 3), _set("audit.last_failure_at", _iso(T0 + timedelta(hours=1)))),
    "collection_stopped": _set("inputs.poller_alive", False),
    "memory_critical": _set("application.memory.used_fraction", 0.95),
    "disk_critical": _set("application.data_volume",
                          DiskReading(total_bytes=100 * 1024 ** 3, free_bytes=1024 ** 3, free_fraction=0.01)),
    "loop_stalled": _set("application.event_loop.p99_ms", 2500.0),
    "store_in_memory": _set("store.persistent", False),
    "store_slow": lambda s, _i: _probes(s, [(True, 3.0), (True, 1500.0), (True, 4.0), (True, 1200.0),
                                            (True, 1100.0)]),
    "ai_not_ready": _set("ai.runtime_ready", False),
    "provider_unauthenticated": _provider("unauthenticated"),
    "provider_quota": _provider("quota_exhausted"),
    "provider_unavailable": _provider("unavailable"),
    "model_errors_high": _many(_set("inputs.llm_calls_15m", 10), _set("inputs.llm_errors_15m", 6)),
    "knowledge_empty": _set("inputs.degraded_reasons", ("rag_corpus_empty",)),
    "knowledge_refused": _set("inputs.degraded_reasons", ("rag_projection_refused",)),
    "sources_failing": _failing_source,
    "sources_silent": _set("inputs.silent_since", {"s1": _iso(T0 - timedelta(minutes=5))}),
    "receivers_retrying": _retrying,
    "worker_failing": _worker,
    "budget_reached": _set("ai.budget.spend", SpendFigures(daily_fraction=1.2, daily_band="over")),
    "cache_unreachable": _set("caches.cache.connected", False),
    "memory_high": _set("application.memory.used_fraction", 0.85),
    "disk_low": _set("application.data_volume",
                     DiskReading(total_bytes=40 * 1024 ** 3, free_bytes=3 * 1024 ** 3, free_fraction=0.075)),
    "loop_lagging": _set("application.event_loop.p99_ms", 400.0),
    "files_high": _set("application.open_files", 850),
    "jobs_unreadable": _jobs_unreadable,
    "live_updates_full": _set("realtime.evicted_15m", 2),
    "api_errors_high": _many(_set("application.api.requests", 100), _set("application.api.server_errors", 10)),
    "notifications_failing": _many(_set("background.notifications.sent", 4),
                                   _set("background.notifications.failed", 3)),
    "demo_on": lambda s, _i: setattr(s, "demo_active", True),
    "kill_switch_on": _set("inputs.kill_switch", True),
    "polling_off": _set("inputs.polling_enabled", False),
    "setup_incomplete": _set("inputs.setup_complete", False),
    "background_off": _set("inputs.background_started", False),
    "cache_memory_only": _set("caches.cache.configured", False),
    "budget_warning": _set("ai.budget.spend", SpendFigures(daily_fraction=0.85, daily_band="warn")),
    "events_share_reached": _many(_set("ai.budget.events_share_reached", True),
                                  _set("ai.budget.events_share_reached_at", _iso(T0))),
    "chat_busy": _set("background.chat.refused_global_15m", 2),
    "live_updates_dropped": _set("realtime.dropped_15m", 5),
    "investigations_waiting": _set("background.investigations.oldest_queued_seconds", 700),
    "jobs_failed": _set("background.jobs.failed_24h", 2),
    "build_unstamped": _set("application.provenance_complete", False),
    "breaker_open": _set("ai.breaker_open_keys", 1),
    "source_reads_refused": _set("sources.reads_refused_sources_1h", 1),
    "steps_skipped": _set("inputs.fail_open_1h", {"event_drain_read": 2}),
}


def test_the_table_covers_every_check() -> None:
    assert set(HOLDS) == set(ha.HEALTH_CHECK_IDS) and len(ha.HEALTH_CHECK_IDS) == 46


def test_the_baseline_holds_no_check() -> None:
    checks, _state, _snap = run()
    assert checks == []


@pytest.mark.parametrize("check_id", list(ha.HEALTH_CHECK_IDS))
def test_each_check_holds_under_its_condition(check_id: str) -> None:
    checks, _state, _snap = run(HOLDS[check_id], demo=check_id == "demo_on")
    held = next(c for c in checks if c.id == check_id)
    spec = ha.SPECS[check_id]
    assert held.section == spec.section
    assert set(held.args) == set(ha.CHECK_ARGS[check_id])
    assert held.title and held.detail and held.since and held.since_basis in ("data", "observed")
    assert held.link is None or held.link in ha.HEALTH_LINKS


def test_each_check_has_an_arg_type_from_the_closed_set() -> None:
    types = {"int", "float", "bytes", "seconds", "fraction", "time", "token", "text"}
    for check_id, args in ha.CHECK_ARGS.items():
        for name, kind in args.items():
            assert kind in types, (check_id, name)
            if kind == "time":
                assert name.endswith("_at"), name
            if kind == "bytes":
                assert name.endswith("_bytes"), name
            if kind == "seconds":
                assert name.endswith("_seconds"), name


def test_steps_skipped_names_each_count_in_catalogue_order() -> None:
    """Round 21 (FIX-D13): one note naming each skipped step of the last hour."""
    one = ha.check_title("steps_skipped", {"count": 1})
    assert one == "1 background step failed and was skipped in the last hour"
    many = ha.check_title("steps_skipped", {"count": 12})
    assert many == "12 background steps failed and were skipped in the last hour"
    # Review FIX-X3: counts are grouped as the Console groups them ("1,214").
    assert ha.check_title("steps_skipped", {"count": 1_214}) == (
        "1,214 background steps failed and were skipped in the last hour")
    assert ha.check_title("jobs_failed", {"count": 1_500}) == "1,500 background jobs failed in the last 24 hours"
    detail = ha.check_detail("steps_skipped", {"count": 1_214, "event_drain_read": 1_200,
                                               "future_count_read": 0, "rule_scope_read": 14}, T0)
    assert detail == ("Work carried on without them. Reading event cases that wait for budget room: 1,200. "
                      "Listing a source's indices for a rule filter: 14. The backend log has each error.")
    checks, _state, _snap = run(_set("inputs.fail_open_1h", {"rule_scope_read": 3, "future_count_read": 1}))
    held = next(c for c in checks if c.id == "steps_skipped")
    assert held.args == {"count": 4, "event_drain_read": 0, "future_count_read": 1, "rule_scope_read": 3}
    assert held.severity == "note" and held.section == "background"
    # The labels are the fail-open catalogue's, in its order.
    from app.engine import fail_open

    assert ha.STEP_LABELS == fail_open.LABELS
    assert list(ha.CHECK_ARGS["steps_skipped"]) == ["count", *fail_open.NAMES]


def test_steps_skipped_leaves_the_verdict_healthy() -> None:
    """FIX-D13: a step that fails on every attempt reads as a note, never a degraded verdict."""
    checks, _state, _snap = run(_set("inputs.fail_open_1h", {"event_drain_read": 120}))
    assert ids(checks) == {"steps_skipped"}
    assert ha.verdict_of(checks) == "healthy"


# --------------------------------------------------------------------------- #
# Precedence (health SPEC 4.8.4)
# --------------------------------------------------------------------------- #
def test_critical_replaces_high_for_memory_disk_and_the_loop() -> None:
    assert {"memory_critical"} == ids(run(HOLDS["memory_critical"])[0]) & {"memory_critical", "memory_high"}
    assert {"disk_critical"} == ids(run(HOLDS["disk_critical"])[0]) & {"disk_critical", "disk_low"}
    assert {"loop_stalled"} == ids(run(HOLDS["loop_stalled"])[0]) & {"loop_stalled", "loop_lagging"}


def test_a_provider_check_suppresses_model_errors_high() -> None:
    both = _many(HOLDS["model_errors_high"], HOLDS["provider_quota"])
    found = ids(run(both)[0])
    assert "provider_quota" in found and "model_errors_high" not in found


def test_ai_not_ready_suppresses_the_same_providers_rejection_only() -> None:
    same = _many(HOLDS["ai_not_ready"], _set("ai.runtime_provider", "anthropic"), _provider("unauthenticated"))
    assert "provider_unauthenticated" not in ids(run(same)[0])
    other = _many(HOLDS["ai_not_ready"], _set("ai.runtime_provider", "openai"), _provider("unauthenticated"))
    assert {"ai_not_ready", "provider_unauthenticated"} <= ids(run(other)[0])


def test_store_unreachable_suppresses_store_slow_and_api_errors() -> None:
    mutate = _many(lambda s, _i: _probes(s, [(True, 1500.0), (True, 1500.0), (True, 1500.0), (False, None),
                                             (False, None)]), HOLDS["api_errors_high"])
    found = ids(run(mutate)[0])
    assert "store_unreachable" in found and not {"store_slow", "api_errors_high"} & found


def test_background_off_suppresses_collection_stopped() -> None:
    mutate = _many(HOLDS["collection_stopped"], HOLDS["background_off"])
    found = ids(run(mutate)[0])
    assert "background_off" in found and "collection_stopped" not in found


def test_the_budget_checks_are_exclusive_by_band() -> None:
    assert ids(run(HOLDS["budget_reached"])[0]) & {"budget_reached", "budget_warning"} == {"budget_reached"}
    assert ids(run(HOLDS["budget_warning"])[0]) & {"budget_reached", "budget_warning"} == {"budget_warning"}


def test_a_suppressed_check_keeps_no_since_time() -> None:
    _checks, state, _snap = run(HOLDS["memory_high"])
    assert "memory_high" in state.since
    _checks, state, _snap = run(HOLDS["memory_critical"], state=state)
    assert "memory_high" not in state.since and "memory_critical" in state.since


# --------------------------------------------------------------------------- #
# A5: the verdict and the sentence
# --------------------------------------------------------------------------- #
def test_one_unhealthy_and_two_degraded_read_unhealthy() -> None:
    mutate = _many(HOLDS["schema_migration_failed"], HOLDS["memory_high"], HOLDS["files_high"])
    checks, _state, snap = run(mutate)
    assert ha.verdict_of(checks) == "unhealthy"
    assert ha.summary_sentence(checks, []) == "1 check failed. 2 more need attention."
    assert [c.severity for c in checks] == ["unhealthy", "degraded", "degraded"]


def test_notes_alone_read_healthy() -> None:
    checks, _state, _snap = run(_many(HOLDS["kill_switch_on"], HOLDS["jobs_failed"]))
    assert ha.verdict_of(checks) == "healthy" and ha.summary_sentence(checks, []) == "Every check passed."


def test_unknowns_change_the_sentence_never_the_verdict() -> None:
    checks, _state, _snap = run()
    soft = [ha.unknown("store.sizes", "timeout_3")]
    hard = [ha.unknown("store.probe", "no_answer"), ha.unknown("history", "history_off")]
    assert ha.summary_sentence(checks, soft) == "Every check passed. 1 could not be measured."
    assert ha.summary_sentence(checks, hard) == "Every check that could be run passed. 2 could not be measured."
    degraded, _s, _n = run(HOLDS["memory_high"])
    assert ha.summary_sentence(degraded, soft) == "1 check needs attention. 1 could not be measured."
    assert ha.verdict_of(degraded) == "degraded"
    two, _s, _n = run(_many(HOLDS["memory_high"], HOLDS["files_high"]))
    assert ha.summary_sentence(two, []) == "2 checks need attention."


def test_section_states_follow_the_precedence() -> None:
    mutate = _many(HOLDS["schema_migration_failed"], HOLDS["memory_high"], HOLDS["kill_switch_on"])
    checks, _state, _snap = run(mutate)
    unknowns = [ha.unknown("sources.read", "failed"), ha.unknown("store.sizes", "timeout_3")]
    states = {s.id: s.state for s in ha.section_states(checks, unknowns)}
    assert states == {"application": "attention", "store": "failed", "sources": "not_measured", "ai": "ok",
                      "background": "ok", "realtime": "ok", "caches": "ok", "audit": "ok"}


# --------------------------------------------------------------------------- #
# A6: Demo mode and a process without background work
# --------------------------------------------------------------------------- #
def test_store_in_memory_is_a_note_in_demo_and_degraded_otherwise() -> None:
    real = next(c for c in run(HOLDS["store_in_memory"])[0] if c.id == "store_in_memory")
    demo = next(c for c in run(HOLDS["store_in_memory"], demo=True)[0] if c.id == "store_in_memory")
    assert (real.severity, demo.severity) == ("degraded", "note")


def test_collection_stopped_never_holds_in_demo() -> None:
    assert "collection_stopped" not in ids(run(HOLDS["collection_stopped"], demo=True)[0])


def test_a_process_without_background_work_reports_background_off_and_workers_not_started() -> None:
    mutate = _many(HOLDS["background_off"], HOLDS["collection_stopped"])
    found = ids(run(mutate)[0])
    assert "background_off" in found and "collection_stopped" not in found
    row = map_worker("threshold_tuner", {"enabled": True, "gated": False, "running": False, "cadence": "nightly"},
                     gate_reason=None, bg=False)
    assert row.state == "not_started"
    assert map_worker("threshold_tuner", {"enabled": True, "running": False}, gate_reason=None, bg=True).state \
        == "stopped"


# --------------------------------------------------------------------------- #
# A7: the store probes
# --------------------------------------------------------------------------- #
def test_one_failed_probe_is_not_enough() -> None:
    one = run(lambda s, _i: _probes(s, [(True, 3.0), (True, 3.0), (False, None)]))[0]
    assert "store_unreachable" not in ids(one)
    two = run(lambda s, _i: _probes(s, [(True, 3.0), (False, None), (False, None)]))[0]
    assert "store_unreachable" in ids(two)


def test_store_unreachable_since_is_the_first_failed_probe_or_observed_without_one() -> None:
    checks = run(lambda s, _i: _probes(s, [(True, 3.0), (False, None), (False, None)]))[0]
    held = next(c for c in checks if c.id == "store_unreachable")
    assert held.since_basis == "data" and held.args["last_ok_at"]
    never = run(_many(lambda s, _i: _probes(s, [(False, None), (False, None)]),
                      _set("store.last_ok_at", None)))[0]
    held = next(c for c in never if c.id == "store_unreachable")
    assert held.since_basis == "observed" and held.args["last_ok_at"] is None


# --------------------------------------------------------------------------- #
# A9: "since"
# --------------------------------------------------------------------------- #
def test_an_observed_time_is_kept_while_the_check_holds_and_dropped_after() -> None:
    _c, state, _s = run(HOLDS["memory_high"], steps=1)
    first = state.since["memory_high"]
    assert first == _iso(T0)
    checks, state, _s = run(HOLDS["memory_high"], steps=3, state=state, start=1)
    assert next(c for c in checks if c.id == "memory_high").since == first
    checks, state, _s = run(None, steps=1, state=state, start=4)
    assert "memory_high" not in state.since and "memory_high" not in ids(checks)
    checks, state, _s = run(HOLDS["memory_high"], steps=1, state=state, start=5)
    assert next(c for c in checks if c.id == "memory_high").since == _iso(T0 + timedelta(seconds=50))


def test_data_times_come_from_their_records() -> None:
    cases: dict[str, tuple[Mutate, str]] = {
        "audit_failing": (_many(HOLDS["audit_failing"], _set("audit.failing_since", "2026-12-16T07:00:00+00:00")),
                          "2026-12-16T07:00:00+00:00"),
        "events_share_reached": (HOLDS["events_share_reached"], _iso(T0)),
        "sources_silent": (HOLDS["sources_silent"], _iso(T0 - timedelta(minutes=5))),
        "receivers_retrying": (HOLDS["receivers_retrying"], _iso(T0 - timedelta(seconds=120))),
        "worker_failing": (HOLDS["worker_failing"], _iso(T0)),
        "store_in_memory": (HOLDS["store_in_memory"], STARTED),
        "schema_migration_failed": (HOLDS["schema_migration_failed"], STARTED),
        "build_unstamped": (HOLDS["build_unstamped"], STARTED),
        "background_off": (HOLDS["background_off"], STARTED),
        "cache_memory_only": (HOLDS["cache_memory_only"], STARTED),
        "sources_failing": (HOLDS["sources_failing"], _iso(T0)),
    }
    for check_id, (mutate, expected) in cases.items():
        held = next(c for c in run(mutate)[0] if c.id == check_id)
        assert (held.since_basis, held.since) == ("data", expected), check_id


def test_never_connected_cache_is_data_and_errors_are_observed() -> None:
    never = next(c for c in run(HOLDS["cache_unreachable"])[0] if c.id == "cache_unreachable")
    assert never.args["form"] == "never_connected" and never.since_basis == "data"
    errors = _many(_set("caches.cache.errors_15m", 3), _set("caches.cache.reachable", False))
    held = next(c for c in run(errors)[0] if c.id == "cache_unreachable")
    assert held.args == {"form": "errors", "errors": 3} and held.since_basis == "observed"


def test_a_section_not_read_keeps_its_since_entries() -> None:
    _c, state, _s = run(HOLDS["memory_high"], steps=2)
    first = state.since["memory_high"]

    def no_application(snap: HealthSnapshot, _step: int) -> None:
        snap.application = None

    _c, state, _s = run(no_application, steps=2, state=state)
    assert state.since.get("memory_high") == first


def test_provider_sentences_name_the_provider_by_its_display_name() -> None:
    """Review CX-10: the support summary's sentences name a provider as Models and the Health
    page do ("OpenAI"), never by its raw id ("openai")."""
    assert ha.check_detail("ai_not_ready", {"provider": "openai"}, T0) == (
        "There is no usable key for OpenAI. Cases go to a person until one is added.")
    assert ha.check_detail("ai_not_ready", {}, T0).startswith("There is no usable key for the investigation model.")
    assert ha.check_detail("provider_unauthenticated", {"provider": "anthropic", "failures": 3}, T0).startswith(
        "Anthropic refused the last 3 calls")
    assert ha.check_detail("provider_quota", {"provider": "openai_compatible", "failures": 4}, T0) == (
        "OpenAI-compatible refused the last 4 calls for quota or rate limits.")
    assert ha.check_detail("provider_unavailable", {"provider": "azure_openai", "failures": 3}, T0) == (
        "Azure OpenAI failed the last 3 calls.")
    assert ha.check_detail("provider_unavailable", {"failures": 3}, T0) == "A provider failed the last 3 calls."
    held = next(c for c in run(_many(HOLDS["ai_not_ready"], _set("ai.runtime_provider", "openai")))[0]
                if c.id == "ai_not_ready")
    assert "for OpenAI." in held.detail and "openai" not in held.detail


def test_the_provider_names_match_the_console_table() -> None:
    """Review CX-10: ``PROVIDER_NAMES`` is the Console's ``PROVIDER_LABELS`` (one table, two
    languages), read from the Console source."""
    import re
    from pathlib import Path

    source = (Path(__file__).resolve().parents[2] / "webui" / "src" / "lib" / "provider-labels.ts").read_text()
    body = source[source.index("PROVIDER_LABELS"):source.index("};")]
    console = dict(re.findall(r"^\s*(\w+): '([^']+)',", body, re.MULTILINE))
    assert console == ha.PROVIDER_NAMES


def test_server_sentences_name_utc_and_no_raw_values() -> None:
    held = next(c for c in run(HOLDS["worker_failing"])[0] if c.id == "worker_failing")
    assert held.title == "Threshold tuning is failing" and "UTC" in held.detail
    assert held.key == "worker_failing:threshold_tuner" and held.link == "#/tuning"
    assert ha.time_text("2026-12-16T09:31:00+00:00", T0) == "09:31 UTC"
    assert ha.time_text("2026-12-15T09:31:00+00:00", T0) == "15 Dec 2026, 09:31 UTC"
