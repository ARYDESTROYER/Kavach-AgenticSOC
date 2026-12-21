"""Round 20 HUNT part 2 (SPEC 4.6, 9.1 item 45): the daily event review with sign-in off.

Enabled with sign-in off, the schedule records the owner ``""`` (shown "Anyone (sign-in is
off)") and a scheduled run is claimed and submitted; once sign-in is turned on, the next tick
pauses the schedule with the sign-in sentence of 4.6, records the day missed and writes one
``hunt.schedule_paused`` row. The routes with sign-in off (grade, promote, suppress, download)
are driven in ``test_hunt_leads.py``."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.constants import JobStatus
from app.engine import hunt_schedule as sched
from test_hunt_schedule import at, audit_rows, enable, make_state, schedule


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


def test_sign_in_off_runs_then_turning_sign_in_on_pauses(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await state.job_runner.stop()
        assert state.auth.is_enabled is False
        await enable(state, at("2026-12-15T07:00:00"))
        doc = await schedule(state)
        assert doc["owner"] == "" and doc["owner_auth_off"] is True
        view = sched.view(doc, 1, state.prefs, now=at("2026-12-15T08:00:00"), auth_enabled=False)
        assert view.owner_display == sched.ANYONE

        first = await sched.tick(state, at("2026-12-16T06:01:00"))
        assert first.claimed == "2026-12-16" and first.paused is None
        claimed = await schedule(state)
        assert claimed["active_run"] and claimed["active_run"]["reviewed_date"] == "2026-12-15"
        # The first run finishes.
        original = state.jobs.get

        async def finished(job_id: str) -> Any:
            found = await original(job_id)
            return found.model_copy(update={"status": JobStatus.SUCCEEDED}) if job_id == first.submitted else found

        state.jobs.get = finished  # type: ignore[method-assign]
        assert (await sched.tick(state, at("2026-12-16T07:00:00"))).cleared_active

        # Sign-in turned on: the review was enabled by "anyone", so the next tick pauses it.
        state.auth._enabled = True  # noqa: SLF001 - the switch a restart with sign-in on makes
        try:
            second = await sched.tick(state, at("2026-12-17T06:01:00"))
            assert second.paused == "owner_lost", second
            assert ("2026-12-17", "owner_lost") in second.missed
            paused = await schedule(state)
            assert paused["state"] == "paused"
            assert sched.pause_sentence(paused) == sched.PAUSE_AUTH_OFF
            assert len(await audit_rows(state, "hunt.schedule_paused")) == 1
        finally:
            state.auth._enabled = False  # noqa: SLF001
        await state.shutdown()

    run(go())
