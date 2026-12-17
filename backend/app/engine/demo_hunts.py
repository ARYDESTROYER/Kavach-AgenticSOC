"""The Demo's seven morning reports of the daily event review (Round 20 HUNT part 2, HUNT SPEC
4.13, HUNT-D20).

While Demo Mode is on, every ``/api/hunts`` read and chat's ``hunt_reports`` read this set:
seven reports (kind ``demo``) for the reviewed dates one to seven days before the Demo start's
UTC date ``S``, computed by the real review engine (``engine/hunt_run.py``, driven through a
small in-process stand-in for the jobs runner) over the Demo Elasticsearch source
(``engine/demo_elastic.py``) and its Round 19 events corpus, with the plan's defaults, slots 1
to 6, a watchlist of ``192.0.2.150``, owner "Demo", a fixed Demo seed salt and $0 (no model
call, #6). Each run reviews ``min(14, days of corpus before its window)`` days of history.

* **Single flight.** Computed in the background shortly after Demo Mode turns on (DEMO-6), or
  on the first read of any Hunts route (or of ``hunt_reports``) if that comes first; concurrent
  first reads wait for the one computation (:func:`demo_store`). The documents live in the Demo
  stack's own in-memory KV, so they are gone when Demo turns off, and a new Demo start computes
  them again.
* **Isolated.** The runs read through their own limiter (never a real source's permits), write
  their read rows to the Demo stack's audit (never the real audit log, #2), and send no frame,
  notice or channel line (``hunt_run.QUIET``).
* **A fixed rotation.** Slots 5 and 6 follow :data:`DEMO_LIBRARY` so each built-in hunt runs at
  least once in the seven reports and ``hunt-web-tier-scan`` runs on ``S - 5`` (the real
  rotation is used everywhere else); slot 3 keeps the real day-number rotation of its field.
* **The metrics month is seeded directly** (grades and promotions are refused in Demo): the
  review-sample leads of the seven reports are graded Useful for the storylines and Benign for
  routine pairs, and earlier plain counts bring the graded sample to 30, so precision shows.
* **Never stamped after the Demo start** (DEMO-1, CX-1): each report claims at 06:00 (UTC) on the
  morning after its reviewed date, starts four seconds later and is graded three hours later,
  except that no stamp is later than the Demo start. A Demo started before 06:00 UTC shows its
  newest report (reviewed ``S - 1``, whose day closed at midnight) as run just before the start,
  and its grades at the start. The schedule's day records carry the same claim and finish as
  the reports, and the review was turned on one hour before the first seeded morning.
* **Started when Demo Mode turns on** (DEMO-6): :func:`start_in_background` computes the seven
  reports in the background, so the Standup's review line and the chat starter appear on a
  fresh Demo without anyone opening Hunts first; a non-blocking read that finds them missing
  starts it too.

Every value is synthetic Demo data, still untrusted log data (#9).
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import logging
from datetime import date, datetime, time, timedelta, timezone
from types import SimpleNamespace
from typing import Any

from ..constants import JobStatus, SourceType
from ..stores.hunts import INDEX_KEY, SCHEDULE_KEY, hunt_store_for, leads_key, metrics_key, report_key

logger = logging.getLogger("tlsoc.engine.demo_hunts")

DEMO_OWNER = "Demo"
DEMO_DAYS = 7
DEMO_GENERATION = 1
#: The Demo's fixed seed salt (HUNT-D42: a real schedule's salt is random and never served).
DEMO_SALT = hashlib.sha256(b"agentic-soc demo daily event review").hexdigest()
DEMO_WATCHLIST = "192.0.2.150"
DEMO_LOCAL_TIME = "06:00"
#: Slots 5 and 6 of each Demo report, by days before the Demo start (``S - k``).
DEMO_LIBRARY: dict[int, tuple[str, str]] = {
    7: ("hunt-auth-spray", "hunt-new-signin-source"),
    6: ("hunt-auth-fail-then-success", "hunt-multi-technique-source"),
    5: ("hunt-web-tier-scan", "hunt-web-exploit-then-upload"),
    4: ("hunt-new-signin-source", "hunt-auth-fail-then-success"),
    3: ("hunt-auth-spray", "hunt-multi-technique-source"),
    2: ("hunt-web-exploit-then-upload", "hunt-new-signin-source"),
    1: ("hunt-auth-fail-then-success", "hunt-auth-spray"),
}
#: The storylines' entities: a review-sample lead naming one is graded Useful, any other Benign.
STORYLINE_ENTITIES: frozenset[str] = frozenset({
    "j.okafor", "192.0.2.150", "192.0.2.0/24", "ws-0142", "r.alvarez", "srv-dc03", "svc_tmp_7",
})
#: The graded review-sample leads the seeded metrics month shows (HUNT SPEC 4.13).
DEMO_GRADED = 30

_TASKS: dict[str, asyncio.Future[Any]] = {}
#: Seconds the last computation took (HUNT SPEC 9.4), for the hand-off and the tests.
LAST_SECONDS: dict[str, float] = {}
#: Whether the seven reports are computed in the background when Demo Mode turns on, and when a
#: read that never waits finds them missing (DEMO-6). The suite turns it off (``tests/conftest.py``)
#: so its many Demo starts do not each compute them; the tests of it turn it back on.
BACKGROUND_START = True
#: Seconds after Demo Mode turns on before that computation starts, so the Console's first reads
#: after the switch are not slowed by it (it yields to other requests, but some of its steps hold
#: the event loop for most of a second).
BACKGROUND_DELAY_S = 2.0
_STARTERS: set[asyncio.Task[Any]] = set()


def demo_start_ms(state: Any) -> int:
    demo = getattr(state, "_demo", None)
    elastic = getattr(demo, "elastic", None)
    return int(getattr(elastic, "_now", 0) or 0)


def start_date(start_ms: int) -> date:
    return datetime.fromtimestamp(start_ms / 1000, tz=timezone.utc).date()


def demo_today(state: Any) -> date:
    """The Demo start's UTC date ``S`` (the Leads tab's and the metrics' today)."""
    return start_date(demo_start_ms(state))


def start_instant(start_ms: int) -> datetime:
    """The Demo start as a UTC instant: no seeded stamp is later than it."""
    return datetime.fromtimestamp(start_ms / 1000, tz=timezone.utc)


def run_id_for(reviewed: date) -> str:
    return "hunt-" + hashlib.sha256(f"demo|{reviewed.isoformat()}".encode()).hexdigest()[:12]


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


# --------------------------------------------------------------------------- #
# The Demo's plan and stand-ins
# --------------------------------------------------------------------------- #
def demo_source() -> Any:
    from ..config import SourceInstance
    from .demo_elastic import DEMO_ELASTIC_DATA_VIEW, DEMO_ELASTIC_FEEDS, DEMO_ELASTIC_NAME, DEMO_ELASTIC_SOURCE_ID

    return SourceInstance(id=DEMO_ELASTIC_SOURCE_ID, source_type=SourceType.ELASTICSEARCH,
                          display_name=DEMO_ELASTIC_NAME,
                          config={"data_view_pattern": DEMO_ELASTIC_DATA_VIEW, "time_field": "@timestamp",
                                  "index_patterns": [dict(f) for f in DEMO_ELASTIC_FEEDS]})


def demo_prefs(base: Any, *, history_days: int = 14) -> Any:
    """The Demo's preferences: the Demo Elasticsearch source alone and the default plan over
    it, in UTC, with the Demo watchlist (lead triage off)."""
    from ..config import HuntingConfig, HuntingWatchEntry

    src = demo_source()
    plan = HuntingConfig().model_copy(update={
        "sources": [src.id], "history_days": int(history_days),
        "watchlist": [HuntingWatchEntry(kind="ip", value=DEMO_WATCHLIST, note="Demo watchlist")],
    })
    plan = plan.model_copy(update={"schedule": plan.schedule.model_copy(update={"timezone": "UTC",
                                                                                "local_time": DEMO_LOCAL_TIME})})
    return base.model_copy(update={"sources": [src], "hunting": plan})


class _Job(SimpleNamespace):
    pass


class _JobStore:
    def __init__(self, job: _Job) -> None:
        self.job = job

    async def begin_item(self, job_id: str, token: str, item: str) -> None:
        self.job.item_states[item] = "processing"

    async def complete_item(self, job_id: str, token: str, item: str, error: str | None = None) -> None:
        self.job.item_states[item] = "failed" if error else "succeeded"

    async def get(self, job_id: str) -> _Job:
        return self.job


class _Runner:
    """The jobs runner as the run handler sees it (checkpoints, items, the finish)."""

    def __init__(self, state: Any, job: _Job) -> None:
        self.state = state
        self.job = job
        self.store = _JobStore(job)

    async def checkpoint(self, job_id: str, token: str, **_: Any) -> _Job:
        return self.job

    async def _finish(self, current: Any, token: str, status: Any, **_: Any) -> None:
        self.job.status = status


def _shim(state: Any, store: Any, prefs: Any) -> Any:
    demo = state._demo  # noqa: SLF001 - the Demo stack the reports are computed on
    elastic = demo.elastic
    return SimpleNamespace(
        hunt_store=store, prefs=prefs, execution_prefs=prefs, control_audit=demo.audit, audit=demo.audit,
        kv=demo.kv, cases=demo.cases, real_cases=None, auth=SimpleNamespace(is_enabled=False),
        es_client_for_source=lambda _src: (elastic.client, False), poller=None, cursor_store=None,
        real_ingest_service=None, ingest_service=None, _source_last_event={}, silent_sources=lambda: [],
        demo_active=False, secrets=getattr(state, "secrets", None),
    )


# --------------------------------------------------------------------------- #
# Computing the seven reports
# --------------------------------------------------------------------------- #
async def demo_store(state: Any) -> Any:
    """The Demo's ``hunts`` store with its seven reports, computed once per Demo start (single
    flight: concurrent first reads wait for the one computation)."""
    key = str(getattr(state, "demo_run_id", "") or "")
    task = _TASKS.get(key)
    if task is None:
        for other in [k for k in _TASKS if k != key]:
            _TASKS.pop(other, None)
        task = asyncio.ensure_future(_compute(state))
        _TASKS[key] = task
    try:
        return await asyncio.shield(task)
    except Exception:
        if _TASKS.get(key) is task:
            _TASKS.pop(key, None)
        raise


def computed_store(state: Any) -> Any:
    """The Demo's store when its seven reports are already computed, else ``None`` (never
    starts the computation; :func:`start_in_background` does)."""
    task = _TASKS.get(str(getattr(state, "demo_run_id", "") or ""))
    if task is None or not task.done() or task.cancelled() or task.exception() is not None:
        return None
    return task.result()


def start_in_background(state: Any, *, delay: float = 0.0) -> asyncio.Task[Any] | None:
    """Compute the Demo's seven reports in the background, never waiting for them (DEMO-6):
    Demo Mode's enable calls it with :data:`BACKGROUND_DELAY_S`, and a read that never waits
    (the Standup's line, the chat starter) calls it when they are missing, so they appear on a
    fresh Demo without anyone opening Hunts. Single flight with :func:`demo_store`. ``None``
    when they are computed or being computed already, :data:`BACKGROUND_START` is off, Demo
    Mode is off or no event loop runs."""
    if not BACKGROUND_START or getattr(state, "_demo", None) is None:
        return None
    key = str(getattr(state, "demo_run_id", "") or "")
    if key in _TASKS:
        return None
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return None

    async def run() -> None:
        if delay > 0:
            await asyncio.sleep(delay)
        # Demo Mode turned off, or started again under another run, while this waited.
        if getattr(state, "_demo", None) is None or str(getattr(state, "demo_run_id", "") or "") != key:
            return
        try:
            await demo_store(state)
        except Exception:
            if str(getattr(state, "demo_run_id", "") or "") != key:
                return  # its Demo was turned off or started again under it: nothing to report
            raise

    task = loop.create_task(run())
    _STARTERS.add(task)
    task.add_done_callback(_started)
    return task


def _started(task: asyncio.Task[Any]) -> None:
    _STARTERS.discard(task)
    if task.cancelled():
        return
    exc = task.exception()
    if exc is not None:
        # The next Hunts read or non-blocking read starts it again (demo_store forgets a failure).
        logger.warning("the Demo's daily event review reports were not computed: %s", type(exc).__name__)


async def _compute(state: Any) -> Any:
    from . import hunt_run
    from .hunt_reader import LIMITER_OVERRIDE
    from .source_read_limiter import SourceReadLimiter

    started = asyncio.get_running_loop().time()
    demo = state._demo  # noqa: SLF001
    store = hunt_store_for(demo.kv)
    if (await store.read(INDEX_KEY)).get("rows"):
        return store
    s_day = start_date(demo_start_ms(state))
    limit = start_instant(demo_start_ms(state))
    limiter = SourceReadLimiter(lambda: 100_000, lambda: 100_000)
    token = LIMITER_OVERRIDE.set(limiter)
    quiet = hunt_run.QUIET.set(True)
    try:
        await _seed_schedule(store, s_day, limit)
        for k in range(DEMO_DAYS, 0, -1):
            await _one_run(state, store, s_day, k, limit)
        await _finish_demo(store, s_day, limit)
    finally:
        # A computation the loop dropped at shutdown is closed in another context.
        with contextlib.suppress(ValueError):
            hunt_run.QUIET.reset(quiet)
        with contextlib.suppress(ValueError):
            LIMITER_OVERRIDE.reset(token)
    LAST_SECONDS[str(getattr(state, "demo_run_id", "") or "")] = round(asyncio.get_running_loop().time() - started, 3)
    return store


def _fire(day: date) -> datetime:
    return datetime.combine(day, time(6, 0), tzinfo=timezone.utc)


def _stamps(fire: date, seconds: float, limit: datetime) -> tuple[datetime, datetime, datetime]:
    """A seeded run's claim, start and finish: claimed at 06:00 (UTC) on ``fire``, started four
    seconds later, finished ``seconds`` after that (at least one), the three moved back together
    so the finish is never later than ``limit``, the Demo start (DEMO-1, CX-1).

    The claim is never earlier than 00:00 (UTC) on ``fire``, when the reviewed day closed: a Demo
    started in the first seconds of that day would otherwise show a review claimed before its day
    ended, so the run is fitted between that midnight and the Demo start instead, the start at the
    same share of the way as four seconds are of the whole run."""
    claim = _fire(fire)
    start = claim + timedelta(seconds=4)
    run = max(1.0, float(seconds))
    finish = start + timedelta(seconds=run)
    if finish > limit:
        back = finish - limit
        claim, start, finish = claim - back, start - back, finish - back
    closed = min(datetime.combine(fire, time(0, 0), tzinfo=timezone.utc), limit)
    if claim < closed:
        span = limit - closed
        claim, start, finish = closed, closed + span * (4.0 / (4.0 + run)), limit
    return claim, start, finish


def _grade_stamp(fire: date, limit: datetime) -> datetime:
    """When the Demo's review-sample leads of the run fired on ``fire`` were graded: three hours
    after the fire, never later than the Demo start (and never before the run's finish, which is
    at most the Demo start and earlier than three hours after the fire)."""
    return min(_fire(fire) + timedelta(hours=3), limit)


async def _seed_schedule(store: Any, s_day: date, limit: datetime) -> None:
    from . import hunt_schedule as sched

    # Turned on one hour before the first seeded morning (DEMO-7): no fire between the switch
    # and the first report goes unrecorded, so the Metrics tab's 0 missed days holds.
    first_fire = s_day - timedelta(days=DEMO_DAYS - 1)
    enabled = min(_fire(first_fire), limit) - timedelta(hours=1)

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        doc.update({"state": "on", "paused_reason": None, "owner": DEMO_OWNER, "owner_display": DEMO_OWNER,
                    "owner_generation": "", "owner_auth_off": False, "generation": DEMO_GENERATION,
                    "enabled_at": _iso(enabled), "changed_at": _iso(enabled), "salt": DEMO_SALT,
                    "active_run": None})
        return doc

    await store.mutate(SCHEDULE_KEY, change)


async def _one_run(state: Any, store: Any, s_day: date, k: int, limit: datetime) -> None:
    from ..connectors import filter_grammar  # noqa: F401 - imported before the run (warm)
    from . import hunt_run
    from . import hunt_schedule as sched
    from .hunt_eval.canaries import RotationOverride
    from .hunt_jobs import FINALIZE, HuntRunParams, plan_hash, slot_items

    reviewed = s_day - timedelta(days=k)
    fire = reviewed + timedelta(days=1)
    run_id = run_id_for(reviewed)
    history = max(3, min(14, 14 - k))
    prefs = demo_prefs(state.execution_prefs, history_days=history)
    shim = _shim(state, store, prefs)
    window_from = datetime.combine(reviewed, time(0, 0), tzinfo=timezone.utc)
    window_to = window_from + timedelta(days=1)
    params = HuntRunParams(run_id=run_id, kind="scheduled", fire_date=fire.isoformat(),
                           reviewed_date=reviewed.isoformat(), window_from=_iso(window_from),
                           window_to=_iso(window_to), zone="UTC", plan_hash=plan_hash(prefs.hunting),
                           generation=DEMO_GENERATION)
    now = datetime.now(timezone.utc)

    def claim(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        sched.put_day(doc, {"fire_date": fire.isoformat(), "reviewed_date": reviewed.isoformat(),
                            "state": "claimed", "reason": None, "job_id": f"demo-{run_id}", "run_id": run_id,
                            "claimed_at": _iso(min(_fire(fire), limit)), "finished_at": None, "leads": 0,
                            "new_leads": 0, "data_problems": 0, "audit_pending": False})
        doc["active_run"] = {"run_id": run_id, "job_id": f"demo-{run_id}", "kind": "scheduled",
                             "reviewed_date": reviewed.isoformat(), "started_at": _iso(now), "slot": 0, "of": 0}
        return doc

    await store.mutate(SCHEDULE_KEY, claim)
    items = [*slot_items(prefs.hunting), FINALIZE]
    job = _Job(job_id=f"demo-{run_id}", actor=DEMO_OWNER, actor_generation="", started_at=_iso(now),
               params=params.model_dump(mode="json"), item_states={i: "pending" for i in items},
               status=JobStatus.RUNNING, lease_token="demo")
    hunts = DEMO_LIBRARY[k]
    rare = hunt_run.RARE_FIELDS[(reviewed - date(1970, 1, 1)).days % len(hunt_run.RARE_FIELDS)]
    with hunt_run.rotation_override(RotationOverride(slot3_field=rare, library_hunts=hunts)):
        await hunt_run.run_job(_Runner(shim, job), job, "demo")


async def _finish_demo(store: Any, s_day: date, limit: datetime) -> None:
    """Mark every report ``demo`` at the morning it would have run (never after the Demo start),
    give the schedule's day records the same claim and finish, grade the review sample and seed
    the metrics month (HUNT SPEC 4.13)."""
    from . import hunt_schedule as sched

    index = await store.read(INDEX_KEY)
    rows = [dict(r) for r in index.get("rows") or [] if isinstance(r, dict)]
    stamped: dict[str, tuple[str, str]] = {}
    for row in rows:
        reviewed = date.fromisoformat(str(row["reviewed_date"]))
        fire = reviewed + timedelta(days=1)
        core = await store.read(report_key(str(row["run_id"])))
        seconds = float(core.get("seconds") or 0.0)
        claim, start, finish = _stamps(fire, seconds, limit)
        core.update({"kind": "demo", "demo": True, "owner": DEMO_OWNER, "cost_usd": 0.0,
                     "started_at": _iso(start), "finished_at": _iso(finish),
                     "history_days": int(core.get("history_days") or 14)})
        await store.mutate(report_key(str(row["run_id"])), lambda _p, _r, c=core: dict(c))
        row.update({"kind": "demo", "started_at": _iso(start), "finished_at": _iso(finish)})
        stamped[str(row["run_id"])] = (_iso(claim), _iso(finish))
    await store.mutate(INDEX_KEY, lambda _p, _r: {"rows": rows})

    # The day records were finished by the run at the computation's own clock: they carry the
    # reports' claim and finish instead (DEMO-7), so GET /schedule (its days, last attempt and
    # last success) agrees with GET /reports and nothing reads later than the Demo start.
    def days(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        out = []
        for day in doc["days"]:
            day = dict(day)
            got = stamped.get(str(day.get("run_id") or ""))
            if got is not None:
                day["claimed_at"], day["finished_at"] = got
            out.append(day)
        doc["days"] = out
        return doc

    await store.mutate(SCHEDULE_KEY, days)
    await _grade_sample(store, rows, s_day, limit)


def _storyline(row: dict[str, Any]) -> bool:
    for item in (row.get("entity"), row.get("pair")):
        if isinstance(item, dict) and str(item.get("value") or "") in STORYLINE_ENTITIES:
            return True
    return False


async def _grade_sample(store: Any, rows: list[dict[str, Any]], s_day: date, limit: datetime) -> None:
    from .hunt_leads import C_BENIGN, C_SAMPLE, C_USEFUL, COUNTERS

    graded = 0
    useful_total = 0
    for summary in rows:
        reviewed = str(summary["reviewed_date"])
        stamp = _iso(_grade_stamp(date.fromisoformat(reviewed) + timedelta(days=1), limit))
        day = await store.read(leads_key(reviewed))
        changed: list[dict[str, Any]] = []
        for row in day.get("rows") or []:
            if not isinstance(row, dict) or not row.get("review_sample"):
                continue
            grade = "useful" if _storyline(row) else "benign"
            row.update({"grade": grade, "graded_by": DEMO_OWNER, "graded_at": stamp, "state": "graded"})
            changed.append(row)
        if not changed:
            continue
        await store.mutate(leads_key(reviewed), lambda _p, _r, d=day: dict(d))

        def counters(payload: dict[str, Any], _rev: int, changed: list[dict[str, Any]] = changed,
                     reviewed: str = reviewed) -> dict[str, Any]:
            days = dict(payload.get("days") or {})
            entry = dict(days.get(reviewed) or {})
            per = {k: list(v) for k, v in (entry.get("m") or {}).items()}
            overall = list(entry.get("all") or [0] * COUNTERS)
            for row in changed:
                idx = C_USEFUL if row["grade"] == "useful" else C_BENIGN
                for method in row.get("methods") or []:
                    held = per.setdefault(str(method), [0] * COUNTERS)
                    held[idx] += 1
                    held[C_SAMPLE] += 1
                overall[idx] += 1
                overall[C_SAMPLE] += 1
            entry["m"], entry["all"] = per, overall
            days[reviewed] = entry
            return {**payload, "days": days, "demo": True}

        await store.mutate(metrics_key(reviewed[:7]), counters)
        graded += len(changed)
        useful_total += sum(1 for r in changed if r["grade"] == "useful")
    earlier = max(0, DEMO_GRADED - graded)
    if not earlier:
        return
    # The earlier graded leads as graded sample counts only, spread over the month before the seven
    # reports: no run, method run, lead or per-run entry, so the Metrics tab's runs, leads and
    # per-run figures stay those of the seven reports the Reports tab lists.
    useful = earlier // 3
    spread = [(DEMO_DAYS + 1 + i * 3) for i in range(earlier)]
    for i, back in enumerate(spread):
        day = (s_day - timedelta(days=back)).isoformat()
        grade_idx = C_USEFUL if i < useful else C_BENIGN

        def plain(payload: dict[str, Any], _rev: int, day: str = day, grade_idx: int = grade_idx) -> dict[str, Any]:
            names = [str(m) for m in payload.get("methods") or []]
            if "random" not in names:
                names.append("random")
            days = dict(payload.get("days") or {})
            entry = dict(days.get(day) or {})
            per = {k: list(v) for k, v in (entry.get("m") or {}).items()}
            held = per.setdefault("random", [0] * COUNTERS)
            overall = list(entry.get("all") or [0] * COUNTERS)
            for row in (held, overall):
                row[grade_idx] += 1
                row[C_SAMPLE] += 1
            entry.update({"m": per, "all": overall})
            days[day] = entry
            return {**payload, "methods": names, "days": days, "demo": True}

        await store.mutate(metrics_key(day[:7]), plain)


# --------------------------------------------------------------------------- #
# The Demo schedule as the Hunts page reads it
# --------------------------------------------------------------------------- #
def schedule_view(state: Any, doc: dict[str, Any], rev: int, *, now: datetime, cost_view: bool) -> Any:
    """State on, owner "Demo", the next run tomorrow at 06:00 (UTC) after the Demo start."""
    from . import hunt_plan
    from . import hunt_schedule as sched
    from ..models_hunts import HuntSourceReadiness

    prefs = demo_prefs(state.execution_prefs)
    reads = hunt_plan.compute(prefs.hunting, 1)
    src = demo_source()
    readiness = [HuntSourceReadiness(source_id=src.id, name=src.display_name, ready=True, reasons=[])]
    return sched.view(doc, rev, prefs, now=now, auth_enabled=False, plan_reads=reads, readiness=readiness,
                      cost_view=cost_view)


def reset() -> None:
    """Forget every computed Demo set and stop every background start (tests)."""
    for task in [*_TASKS.values(), *_STARTERS]:
        with contextlib.suppress(Exception):
            task.cancel()
    _TASKS.clear()
    _STARTERS.clear()
    LAST_SECONDS.clear()


__all__ = [
    "BACKGROUND_DELAY_S", "BACKGROUND_START", "DEMO_LIBRARY", "DEMO_OWNER", "DEMO_SALT", "DEMO_WATCHLIST",
    "LAST_SECONDS", "computed_store", "demo_prefs", "demo_source", "demo_start_ms", "demo_store", "demo_today",
    "reset", "run_id_for", "schedule_view", "start_date", "start_in_background", "start_instant",
]
