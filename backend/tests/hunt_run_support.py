"""Shared set-up for the daily event review's run tests (Round 20 HUNT part 2).

A real ``AppState`` (in-memory Elasticsearch for the suite's own state, the real ``hunts``
store, the real jobs registry and runner) whose sources are the HUNT evaluation corpus's
``review`` profile (HUNT SPEC 4.12.6): two Elasticsearch sources declaring event feeds, a
legacy store whose feed declares no role, and a push source declaring events. The run reads
the corpus through the real connector and the strict fake, exactly as it reads a SIEM.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import HuntingConfig, HuntingWatchEntry, Secrets
from app.engine import hunt_schedule as sched
from app.engine.hunt_eval.corpus import SOURCE_IDS, build_corpus, load_corpus
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.stores.hunts import SCHEDULE_KEY, hunt_store_for

UTC = timezone.utc
NOW = 1_797_333_600_000


def day0(now_ms: int = NOW) -> datetime:
    """The corpus end ``D0`` (midnight UTC of ``now``): the fire date; ``D0 - 1`` is reviewed."""
    end = now_ms - now_ms % 86_400_000
    return datetime.fromtimestamp(end / 1000, tz=UTC)


def purge_on_the_fire_date(monkeypatch: Any) -> None:
    """Ruling I46: a run's finalize purges the documents past retention as of the wall
    clock's date (``hunt_run._update_index`` calls ``HuntStore.purge_expired``), which keeps
    the metrics months of that month and the three before it. These runs review the fixed
    corpus date ``day0() - 1``, so from April 2027 the wall clock's purge removed the
    corpus's metrics month under the test. Here the purge reads the run's own fire date."""
    from app.stores.hunts import HuntStore

    original = HuntStore.purge_expired
    fire = day0().date()

    async def purge(self: Any, *, today: Any, **kwargs: Any) -> int:
        return await original(self, today=fire, **kwargs)

    monkeypatch.setattr(HuntStore, "purge_expired", purge)


async def make_state(seed: int = 0, *, watch: bool = True, sources: tuple[str, ...] = SOURCE_IDS,
                     plan: dict[str, Any] | None = None, rotation: Any = None,
                     variant: str | None = None) -> tuple[AppState, Any]:
    from app.engine.source_read_limiter import LIMITER

    # The process limiter keeps its review grants per source and minute across tests.
    LIMITER.reset()
    corpus = build_corpus(seed, NOW, profile="review", rotation=rotation, variant=variant)
    stack = load_corpus(corpus)
    mock = MockProvider()
    state = AppState.create(secrets=Secrets(), es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    # The tests drive each job themselves (``claim_next`` then ``_execute``).
    await state.job_runner.stop()
    prefs = state.prefs.model_copy(deep=True)
    prefs.setup_complete = True
    prefs.sources = list(stack.prefs.sources)
    hunting = HuntingConfig.model_validate({**prefs.hunting.model_dump(mode="json"), "sources": list(sources),
                                             **(plan or {})})
    if watch:
        canary = next(c for c in corpus.canaries if c.kind == "watchlist_ip")
        hunting.watchlist = [HuntingWatchEntry(kind="ip", value=canary.entity[1], note="canary")]
    hunting.schedule = hunting.schedule.model_copy(update={"timezone": "UTC", "local_time": "06:00"})
    prefs.hunting = hunting
    await state.update_prefs(prefs)
    state.es_client_for_source = stack.es_client_for_source  # type: ignore[method-assign]
    stack.install_ring(state.real_ingest_service)
    return state, stack


async def enable(state: AppState, when: datetime, *, owner: str = "") -> None:
    store = hunt_store_for(state.kv)

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        doc.update({"state": "on", "owner": owner, "owner_display": owner, "owner_generation": "",
                    "owner_auth_off": not state.auth.is_enabled, "generation": int(doc["generation"]) + 1,
                    "enabled_at": sched.iso(when), "changed_at": sched.iso(when),
                    "salt": doc.get("salt") or "a" * 64})
        return doc

    await store.mutate(SCHEDULE_KEY, change)


async def scheduled_run(state: AppState) -> tuple[Any, str]:
    """Enable before the fire, tick once just after it (claims and submits the job), then
    run the job to its end on the real runner. Returns ``(job, run_id)``."""
    d0 = day0()
    await enable(state, d0 + timedelta(minutes=30))
    result = await sched.tick(state, now=d0 + timedelta(hours=6, minutes=1))
    assert result.submitted, result
    doc = sched.with_defaults(await hunt_store_for(state.kv).read(SCHEDULE_KEY))
    run_id = str(doc["active_run"]["run_id"])
    claimed = await state.jobs.claim_next("worker-hunt", lease_millis=300_000)
    assert claimed is not None
    job, token = claimed
    await state.job_runner._execute(job, token)  # noqa: SLF001
    final = await state.jobs.get(job.job_id)
    return final, run_id


async def report(state: AppState, run_id: str) -> dict[str, Any]:
    from app.stores.hunts import report_payload

    found = await hunt_store_for(state.kv).read_report(run_id)
    assert found is not None
    return report_payload(*found)


async def audit_rows(state: AppState, **match: Any) -> list[dict[str, Any]]:
    rows = await state.control_audit.records(limit=2000)
    return [r for r in rows if all(r.get(k) == v for k, v in match.items())]


__all__ = ["NOW", "UTC", "audit_rows", "day0", "enable", "make_state", "report", "scheduled_run"]
