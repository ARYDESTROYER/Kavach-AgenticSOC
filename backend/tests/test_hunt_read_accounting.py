"""Round 20 HUNT part 2 (SPEC 4.8.2, 5.2 "Caps, deadlines and budgets", 9.1 item 53,
HUNT-D7): a run never passes ``max_reads_per_run``, each fixed method stays inside its
reservation, and paging and later phases count once per read.

A property test over seeded random plans (read limits, methods on or off, source subsets)
and random source failures, on the HUNT evaluation corpus."""

from __future__ import annotations

import asyncio
import random
from typing import Any

import pytest

from app.engine import hunt_plan
from app.engine.hunt_run import indicator_groups
from hunt_run_support import audit_rows, make_state, report, scheduled_run

SOURCES = ("corpus-siem", "corpus-edr", "corpus-ring")
PLANS = 6


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


def _plan(rng: random.Random) -> tuple[tuple[str, ...], dict[str, Any]]:
    sources = tuple(s for s in SOURCES if rng.random() < 0.7) or (SOURCES[0],)
    slots = {"indicators": rng.random() < 0.8, "first_seen": rng.random() < 0.8, "rare": rng.random() < 0.8,
             "random_review": rng.random() < 0.8, "library": rng.choice((0, 1, 2)), "lead_triage": False}
    return sources, {"max_reads_per_run": rng.randint(10, 40), "slots": slots}


@pytest.mark.parametrize("case", range(PLANS))
def test_a_run_never_passes_its_read_limit(run, monkeypatch, case: int) -> None:
    rng = random.Random(1000 + case)
    sources, plan = _plan(rng)

    async def go() -> None:
        state, stack = await make_state(case, sources=sources, plan=plan)
        failures = random.Random(2000 + case)
        requests: list[str] = []
        for source_id, client in stack.clients.items():
            real = client.search_logs

            async def search_logs(pattern: str, body: dict[str, Any], *, _real: Any = real, _sid: str = source_id,
                                  **kw: Any) -> Any:
                requests.append(_sid)
                if failures.random() < 0.15:
                    raise RuntimeError("the source did not answer")
                return await _real(pattern, body, **kw)

            monkeypatch.setattr(client, "search_logs", search_logs)
        _job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        cap = int(plan["max_reads_per_run"])
        used = int(rep["reads"]["used"])
        assert used <= cap
        assert sum(rep["reads"]["by_slot"].values()) == used
        # One pre-send row per read, never one per request.
        assert len(await audit_rows(state, action_type="es_query")) == used
        assert len(requests) >= sum(n for sid, n in rep["reads"]["by_source"].items() if sid != "corpus-ring")
        readable = [s["source_id"] for s in rep["sources"] if s["read"] or s["skipped_reason"] is None]
        groups = len(indicator_groups([(e.kind, e.value, "") for e in state.prefs.hunting.watchlist]))
        reserved = {1: groups * len(readable), 2: 2 * len(readable), 3: len(readable),
                    4: hunt_plan.FIXED_READS["random"] * len(readable)}
        for slot in rep["slots"]:
            assert slot["reads"] <= slot["reads_reserved"] or slot["slot"] >= 5, slot
            if slot["slot"] in reserved:
                assert slot["reads"] <= reserved[slot["slot"]], slot
            if slot["slot"] >= 5:
                assert slot["reads"] <= hunt_plan.LIBRARY_MAX_READS
        if rep["state"] == "failed":
            assert rep["failure_code"] in ("hunt_plan_over_cap", "hunt_no_readable_source", "hunt_store_unavailable")
            if rep["failure_code"] == "hunt_plan_over_cap":
                assert used == 0

    run(go())
