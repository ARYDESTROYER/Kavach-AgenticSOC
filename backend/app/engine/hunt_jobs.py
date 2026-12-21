"""Creating the daily event review's ``hunt_run`` jobs (Round 20, HUNT SPEC 5.1, HUNT-D24).

Only the schedule loop and ``POST /api/hunts/runs`` create a ``hunt_run`` (``POST
/api/jobs`` answers ``422 hunt_run_not_submittable``): the review needs the schedule
document's claim and its plan checks, which the generic route cannot do. A job is created
the way ``submit_job`` creates one (``api/routes_jobs.py``): the actor and its account
generation, the grants the runner re-checks at every checkpoint, one item per enabled slot
plus ``finalize``, and an idempotency key (``hunt:<generation>:<fire date>`` for a
scheduled run, ``hunt-manual:<run_id>`` for a manual one) so a resubmission after a crash
finds the same job. A daily run never fails on an expired sign-in
(``fresh_authorized_until_millis`` 0).
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from ..constants import JobKind
from ..models_hunts import HUNT_RUN_ID_PATTERN

#: The slot items of a run, in order (``finalize`` is always last).
SLOT_ITEMS: tuple[str, ...] = ("indicators", "first_seen", "rare", "random", "library_1", "library_2",
                               "lead_triage")
FINALIZE = "finalize"


class HuntRunParams(BaseModel):
    """A ``hunt_run`` job's parameters (never served with the salt, never a log value)."""

    model_config = ConfigDict(extra="forbid")

    run_id: str = Field(pattern=HUNT_RUN_ID_PATTERN)
    kind: str = Field(pattern=r"^(scheduled|manual)$")
    fire_date: str | None = None
    reviewed_date: str
    window_from: str
    window_to: str
    zone: str = Field(max_length=64)
    plan_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    generation: int = Field(ge=0)


class JobNotCreated(RuntimeError):
    """The job could not be created (the registry is full or cannot be written)."""


def plan_hash(plan: Any) -> str:
    """SHA-256 of the plan's canonical JSON (the run records which plan it started with)."""
    dumped = plan.model_dump(mode="json") if hasattr(plan, "model_dump") else dict(plan)
    raw = json.dumps(dumped, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def slot_items(plan: Any) -> dict[str, str]:
    """One pending item per enabled slot, then ``finalize``."""
    slots = plan.slots
    enabled = {
        "indicators": slots.indicators, "first_seen": slots.first_seen, "rare": slots.rare,
        "random": slots.random_review, "library_1": slots.library >= 1, "library_2": slots.library >= 2,
        "lead_triage": slots.lead_triage,
    }
    items = {name: "pending" for name in SLOT_ITEMS if enabled[name]}
    items[FINALIZE] = "pending"
    return items


def _grants(kind: str) -> list[tuple[str, str]]:
    from .hunt_schedule import MANUAL_GRANTS, SCHEDULED_GRANTS

    return list(SCHEDULED_GRANTS if kind == "scheduled" else MANUAL_GRANTS)


async def _create(state: Any, *, actor: str, generation: str, kind: str, params: HuntRunParams,
                  idempotency_key: str) -> Any:
    from ..models import Job, JobPermission, JobProgress, JobTransition
    from ..stores.jobs import JobBusy, JobCapacityError, JobConflict, idempotency_hash

    dumped = params.model_dump(mode="json")
    items = slot_items(state.prefs.hunting)
    fingerprint = hashlib.sha256(json.dumps({"kind": JobKind.HUNT_RUN.value, "params": dumped}, sort_keys=True,
                                            separators=(",", ":")).encode("utf-8")).hexdigest()
    job = Job(
        kind=JobKind.HUNT_RUN, actor=actor, actor_generation=generation,
        progress=JobProgress(done=0, total=len(items), unit="methods"),
        request_fingerprint=fingerprint,
        idempotency_key_hash=idempotency_hash(actor, idempotency_key, generation),
        params=dumped,
        required_permissions=[JobPermission(resource=r, action=a) for r, a in _grants(kind)],
        fresh_authorized_until_millis=0, item_states=items,
        transitions=[JobTransition(seq=1, name="submitted", summary="validated and queued")], transition_seq=1,
    )
    try:
        stored, _is_new, pruned = await state.jobs.create(job)
    except (JobCapacityError, JobBusy, JobConflict) as exc:
        raise JobNotCreated(type(exc).__name__) from exc
    except Exception as exc:  # noqa: BLE001 - the registry could not be written
        raise JobNotCreated(type(exc).__name__) from exc
    runner = getattr(state, "job_runner", None)
    if runner is not None:
        try:
            await runner.delete_artifacts(pruned)
            await runner.reconcile_audits()
            runner.notify()
        except Exception:  # noqa: BLE001 - the job exists; the runner reconciles later
            pass
    return stored


async def submit_scheduled(state: Any, *, doc: Mapping[str, Any], active: Mapping[str, Any], now: datetime) -> Any:
    """Create (or find again) the scheduled run of a claimed fire date."""
    from .hunt_jobs import plan_hash as _hash

    generation = int(doc.get("generation") or 0)
    params = HuntRunParams(
        run_id=str(active["run_id"]), kind="scheduled", fire_date=str(active.get("fire_date")),
        reviewed_date=str(active["reviewed_date"]), window_from=str(active["window_from"]),
        window_to=str(active["window_to"]), zone=str(active.get("zone") or "UTC"),
        plan_hash=_hash(state.prefs.hunting), generation=generation,
    )
    return await _create(state, actor=str(doc.get("owner") or ""), generation=str(doc.get("owner_generation") or ""),
                         kind="scheduled", params=params,
                         idempotency_key=f"hunt:{generation}:{active.get('fire_date')}")


async def submit_manual(state: Any, *, actor: str, generation: str, run_id: str, reviewed_date: str,
                        window_from: str, window_to: str, zone: str, schedule_generation: int) -> Any:
    """Create a Run now job for ``actor``."""
    params = HuntRunParams(run_id=run_id, kind="manual", fire_date=None, reviewed_date=reviewed_date,
                           window_from=window_from, window_to=window_to, zone=zone,
                           plan_hash=plan_hash(state.prefs.hunting), generation=int(schedule_generation))
    return await _create(state, actor=actor, generation=generation, kind="manual", params=params,
                         idempotency_key=f"hunt-manual:{run_id}")


__all__ = ["FINALIZE", "HuntRunParams", "JobNotCreated", "SLOT_ITEMS", "plan_hash", "slot_items", "submit_manual",
           "submit_scheduled"]
