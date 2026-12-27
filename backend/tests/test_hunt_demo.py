"""Round 20 HUNT part 2 (SPEC 4.13, HUNT-D20, 9.1 item 83): the Demo's seven morning reports.

``engine/demo_hunts.py`` computes seven reports through the real review engine over the Demo
Elasticsearch source. These tests pin the storylines of 4.13 for seven Demo starts, one on each
UTC weekday (the corpus's business hours follow the weekday), print the scoring table when a pin
moves, check that two starts at the same instant give identical reports and that concurrent
first reads compute once, and drive the Hunts routes in the seeded Demo: reads serve the Demo
data, every write answers ``409 hunt_demo_readonly``, the metrics month shows 30 graded sample
leads and no row lands in the real audit log.

The reviewed-date ``S - 6`` pin of 4.13 (a first-seen lead on ``r.alvarez`` with ``srv-dc03``)
holds since HUNT part 3 (HUNT2-R9): slot 2 takes its two pair kinds in turn under its cap of four,
so the day's new sign-in pairs no longer leave the host pair out."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Preferences, Secrets
from app.engine import demo_hunts
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.stores.hunts import INDEX_KEY, SCHEDULE_KEY, HuntStore, leads_key, metrics_key, report_key

UTC = timezone.utc
#: Monday 2026-12-14 at 09:00 UTC; the seven starts are this and the six days after it.
FIRST_START = int(datetime(2026, 12, 14, 9, 0, tzinfo=UTC).timestamp() * 1000)
DAY_MS = 86_400_000
BUILT_INS = {
    "hunt-auth-spray", "hunt-new-signin-source", "hunt-auth-fail-then-success", "hunt-multi-technique-source",
    "hunt-web-tier-scan", "hunt-web-exploit-then-upload",
}
#: Keys whose values follow the clock of the machine running the computation, not the corpus.
TIMING_KEYS = frozenset({"seconds", "started_at", "finished_at", "per_run", "elapsed_ms", "duration_ms",
                         "changed_at", "claimed_at"})


@pytest.fixture(autouse=True)
def _fresh(request: pytest.FixtureRequest) -> Any:
    # The routes' Demo keeps the computation its enable started (DEMO-6) from its own setup to
    # its own teardown, which forget it then.
    if "demo_box" in request.fixturenames:
        yield
        return
    demo_hunts.reset()
    yield
    demo_hunts.reset()


def _light_state(start_ms: int, run_id: str) -> Any:
    """The parts of the Demo stack the computation reads: the Demo Elasticsearch source at a
    fixed start, an in-memory KV and the Demo audit."""
    from app.audit.audit_log import AuditLogger
    from app.engine.demo_elastic import DemoElasticSource
    from app.stores.memory import EsKVStore

    stack = SimpleNamespace(elastic=DemoElasticSource(1337, now_millis=start_ms), kv=EsKVStore(InMemoryESClient()),
                            audit=AuditLogger(InMemoryESClient()), cases=None)
    return SimpleNamespace(_demo=stack, execution_prefs=Preferences(), demo_run_id=run_id, secrets=None)


async def _snapshot(store: Any) -> dict[str, Any]:
    """Every document the seven reports wrote, keyed by document name."""
    index = await store.read(INDEX_KEY)
    out: dict[str, Any] = {INDEX_KEY: index, SCHEDULE_KEY: await store.read(SCHEDULE_KEY)}
    months: set[str] = set()
    for row in index.get("rows") or []:
        reviewed = str(row["reviewed_date"])
        out[report_key(str(row["run_id"]))] = await store.read(report_key(str(row["run_id"])))
        out[leads_key(reviewed)] = await store.read(leads_key(reviewed))
        months.add(reviewed[:7])
    s_day = date.fromisoformat(max(str(r["reviewed_date"]) for r in index["rows"])) + timedelta(days=1)
    for back in range(0, 40):
        months.add((s_day - timedelta(days=back)).isoformat()[:7])
    for month in sorted(months):
        out[metrics_key(month)] = await store.read(metrics_key(month))
    return out


def _compute(start_ms: int, run_id: str) -> dict[str, Any]:
    async def go() -> dict[str, Any]:
        store = await demo_hunts.demo_store(_light_state(start_ms, run_id))
        return await _snapshot(store)

    demo_hunts.reset()
    # Ruling I46: each run's finalize purges the documents past retention as of the wall
    # clock's date (``hunt_run._update_index``), which keeps the metrics months of that month
    # and the three before it. The computation's own date is its Demo start, fixed here in
    # December 2026, so the purge reads that date: on the wall clock it removed the starts'
    # metrics months from April 2027 on.
    original = HuntStore.purge_expired
    s_day = demo_hunts.start_date(start_ms)

    async def purge(self: Any, *, today: Any, **kwargs: Any) -> int:
        return await original(self, today=s_day, **kwargs)

    HuntStore.purge_expired = purge  # type: ignore[method-assign]
    try:
        return asyncio.run(go())
    finally:
        HuntStore.purge_expired = original  # type: ignore[method-assign]


@pytest.fixture(scope="module")
def weekly() -> dict[int, dict[str, Any]]:
    """The seven reports for seven Demo starts, one on each UTC weekday (computed once)."""
    return {i: _compute(FIRST_START + i * DAY_MS, f"week-{i}") for i in range(7)}


def _reports(snap: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """The report cores by reviewed date."""
    out: dict[str, dict[str, Any]] = {}
    for row in snap[INDEX_KEY]["rows"]:
        out[str(row["reviewed_date"])] = snap[report_key(str(row["run_id"]))]
    return out


def _value(item: Any) -> str:
    return str(item.get("value") or "") if isinstance(item, dict) else ""


def _table(start_ms: int, snap: dict[str, Any]) -> str:
    """The scoring table of every lead of the seven reports, for a failing pin."""
    s_day = demo_hunts.start_date(start_ms)
    lines = [f"Demo start {s_day.strftime('%a %Y-%m-%d')}"]
    for reviewed, core in sorted(_reports(snap).items(), reverse=True):
        k = (s_day - date.fromisoformat(reviewed)).days
        lines.append(f"  S-{k} {reviewed}")
        for s in core.get("slots") or []:
            lines.append(f"    slot {s.get('slot')} {s.get('hunt_id') or s.get('method')}: {s.get('outcome')}")
        for lead in core.get("leads") or []:
            comps = ",".join(str(c.get("name")) for c in (lead.get("score") or {}).get("components") or [])
            lines.append(f"    lead {'+'.join(lead.get('methods') or [])} {_value(lead.get('entity'))}"
                         f" / {_value(lead.get('pair')) or '-'} score {(lead.get('score') or {}).get('total')}"
                         f" [{comps}]{' sample' if lead.get('review_sample') else ''}")
    return "\n".join(lines)


def _pin_failures(start_ms: int, snap: dict[str, Any]) -> list[str]:
    s_day = demo_hunts.start_date(start_ms)
    reports = _reports(snap)
    failures: list[str] = []

    def day(k: int) -> dict[str, Any]:
        return reports.get((s_day - timedelta(days=k)).isoformat()) or {}

    def leads(k: int) -> list[dict[str, Any]]:
        return [lead for lead in day(k).get("leads") or [] if isinstance(lead, dict)]

    if len(reports) != 7:
        failures.append(f"{len(reports)} reports, not seven")
    s3 = leads(3)
    if not any(_value(lead.get("entity")) == "j.okafor" and _value(lead.get("pair")) == "192.0.2.0/24"
               and "first_seen" in (lead.get("methods") or []) for lead in s3):
        failures.append("S-3: no first-seen lead on j.okafor with the pair 192.0.2.0/24")
    if not any(_value(lead.get("entity")) == "192.0.2.150" and "indicators" in (lead.get("methods") or [])
               for lead in s3):
        failures.append("S-3: no indicator lead on 192.0.2.150")
    if not any(_value(lead.get("entity")) == "r.alvarez" and _value(lead.get("pair")) == "srv-dc03"
               and "first_seen" in (lead.get("methods") or []) for lead in leads(6)):
        failures.append("S-6: no first-seen lead on r.alvarez with the pair srv-dc03")
    s2 = [lead for lead in leads(2) if _value(lead.get("entity")) == "ws-0142" and "random" in (lead.get("methods") or [])]
    names = {str(c.get("name")) for lead in s2 for c in (lead.get("score") or {}).get("components") or []}
    if not s2 or not {"rarity", "busy"} <= names:
        failures.append("S-2: no random-review lead on ws-0142 with rarity and busy")
    scan = [s for s in day(5).get("slots") or [] if s.get("hunt_id") == "hunt-web-tier-scan"]
    if not scan or scan[0].get("outcome") != "invalidated":
        failures.append("S-5: hunt-web-tier-scan did not run with outcome Invalidated")
    for reviewed, core in reports.items():
        for lead in core.get("leads") or []:
            named = {_value(lead.get("entity")), _value(lead.get("pair"))}
            if named & {"192.0.2.200", "srv-web03"}:
                failures.append(f"{reviewed}: a lead names {sorted(named & {'192.0.2.200', 'srv-web03'})}")
    ran = {s.get("hunt_id") for core in reports.values() for s in core.get("slots") or [] if s.get("hunt_id")}
    if not BUILT_INS <= ran:
        failures.append(f"built-in hunts that never ran: {sorted(BUILT_INS - ran)}")
    return failures


def test_the_pinned_leads_hold_for_seven_start_weekdays(weekly) -> None:
    weekdays = {demo_hunts.start_date(FIRST_START + i * DAY_MS).weekday() for i in weekly}
    assert weekdays == set(range(7))
    problems: list[str] = []
    for i, snap in weekly.items():
        start = FIRST_START + i * DAY_MS
        failures = _pin_failures(start, snap)
        if failures:
            problems.append("\n".join(failures) + "\n" + _table(start, snap))
    assert not problems, "\n\n".join(problems)


def test_every_report_is_a_demo_report_at_no_cost(weekly) -> None:
    snap = weekly[0]
    s_day = demo_hunts.start_date(FIRST_START)
    rows = snap[INDEX_KEY]["rows"]
    assert sorted(r["reviewed_date"] for r in rows) == [(s_day - timedelta(days=k)).isoformat() for k in range(7, 0, -1)]
    for row in rows:
        core = snap[report_key(row["run_id"])]
        assert row["kind"] == core["kind"] == "demo" and core["demo"] is True and core["owner"] == "Demo"
        assert core["cost_usd"] == 0.0 and row["run_id"] == demo_hunts.run_id_for(date.fromisoformat(row["reviewed_date"]))
        fired = date.fromisoformat(row["reviewed_date"]) + timedelta(days=1)
        assert core["started_at"].startswith(f"{fired.isoformat()}T06:00:04")
        assert 3 <= int(core["history_days"]) <= 14
    schedule = snap[SCHEDULE_KEY]
    assert schedule["state"] == "on" and schedule["owner"] == "Demo" and schedule["salt"] == demo_hunts.DEMO_SALT


def test_the_metrics_month_shows_thirty_graded_sample_leads(weekly) -> None:
    from app.engine import hunt_leads as hl

    for i, snap in weekly.items():
        months = {key[2:]: doc for key, doc in snap.items() if key.startswith("m-")}
        docs = list(months.values())
        graded = sum(int((entry.get("all") or [0] * hl.COUNTERS)[hl.C_SAMPLE])
                     for doc in docs for entry in (doc.get("days") or {}).values())
        assert graded == demo_hunts.DEMO_GRADED, f"start {i}: {graded} graded sample leads"
        assert all(doc.get("demo") is True for doc in docs if doc.get("days"))
        s_day = demo_hunts.start_date(FIRST_START + i * DAY_MS)
        folded = hl.fold_metrics(months, today=s_day, technique_of=hl.library_techniques())
        precision = folded["precision"]
        assert precision["graded_sample"] == demo_hunts.DEMO_GRADED and precision["precision"] is not None
        # The Metrics tab agrees with the Reports tab: runs, leads and per-run figures are those of
        # the seven reports (the earlier graded leads are sample counts only, never runs).
        reports = _reports(snap)
        assert folded["runs"] == len(reports) == 7
        assert precision["leads"] == sum(len(c.get("leads") or []) for c in reports.values())
        random_row = next(m for m in folded["by_method"] if m["method"] == "random")
        assert random_row["runs"] == 7 and random_row["graded_sample"] <= random_row["leads"]
        assert folded["reads_per_run"]["median"] > 0 and folded["seconds_per_run"]["median"] > 0


def _strip(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _strip(v) for k, v in value.items() if k not in TIMING_KEYS}
    if isinstance(value, list):
        return [_strip(v) for v in value]
    return value


def test_two_starts_at_the_same_instant_give_identical_reports(weekly) -> None:
    again = _compute(FIRST_START, "again")
    assert _strip(again) == _strip(weekly[0])


def test_concurrent_first_reads_compute_once(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[int] = []
    gate = asyncio.Event()

    async def fake(_state: Any) -> str:
        calls.append(1)
        await gate.wait()
        return "the store"

    monkeypatch.setattr(demo_hunts, "_compute", fake)
    state = SimpleNamespace(demo_run_id="single")

    async def go() -> tuple[Any, ...]:
        first = asyncio.ensure_future(demo_hunts.demo_store(state))
        second = asyncio.ensure_future(demo_hunts.demo_store(state))
        await asyncio.sleep(0)
        assert demo_hunts.computed_store(state) is None
        gate.set()
        out = await asyncio.gather(first, second)
        return (*out, demo_hunts.computed_store(state))

    assert asyncio.run(go()) == ("the store", "the store", "the store")
    assert len(calls) == 1


# --------------------------------------------------------------------------- #
# Starts before 06:00 and before 09:00 UTC (DEMO-1, CX-1, DOC-1, DEMO-7)
# --------------------------------------------------------------------------- #
#: Wednesday 16 Dec 2026 at 03:00 UTC (08:30 in India): before the morning's 06:00 fire.
EARLY_START = int(datetime(2026, 12, 16, 3, 0, tzinfo=UTC).timestamp() * 1000)
#: The same day at 07:00 UTC: after the fire, before the three-hour grades.
MID_START = int(datetime(2026, 12, 16, 7, 0, tzinfo=UTC).timestamp() * 1000)
#: Three seconds after 00:00 UTC that day: the newest run is fitted between the close of the
#: day it reviews and the start (NP-3).
MIDNIGHT_START = int(datetime(2026, 12, 16, 0, 0, 3, tzinfo=UTC).timestamp() * 1000)
STARTS = {"00:00:03": MIDNIGHT_START, "03:00": EARLY_START, "07:00": MID_START}


@pytest.fixture(scope="module")
def morning() -> dict[str, dict[str, Any]]:
    """The seven reports for Demos started at 00:00:03, 03:00 and 07:00 UTC."""
    return {name: _compute(start, f"morning-{name}") for name, start in STARTS.items()}


def _at(text: Any) -> datetime:
    return datetime.fromisoformat(str(text).replace("Z", "+00:00"))


def _instant(start_ms: int) -> datetime:
    return datetime.fromtimestamp(start_ms / 1000, tz=UTC)


def _stamps_in(value: Any, path: str = "") -> list[tuple[str, str]]:
    """Every ISO date and time string in a document, with where it is."""
    out: list[tuple[str, str]] = []
    if isinstance(value, dict):
        for key, item in value.items():
            out.extend(_stamps_in(item, f"{path}.{key}"))
    elif isinstance(value, list):
        for i, item in enumerate(value):
            out.extend(_stamps_in(item, f"{path}[{i}]"))
    elif isinstance(value, str) and len(value) >= 16 and value[4] == "-" and value[10] == "T" and value[13] == ":":
        out.append((path, value))
    return out


def _view(start_ms: int, snap: dict[str, Any]) -> Any:
    state = _light_state(start_ms, "view")
    return demo_hunts.schedule_view(state, snap[SCHEDULE_KEY], 1, now=_instant(start_ms),
                                    cost_view=True)


@pytest.mark.parametrize("name", sorted(STARTS))
def test_no_seeded_stamp_is_later_than_the_demo_start(morning, name: str) -> None:
    """Every started, finished, claimed and graded stamp of the index, the reports, the
    schedule (its days, last attempt and last success) and the leads is at or before the Demo
    start, wherever in the UTC day the Demo started."""
    start = _instant(STARTS[name])
    snap = morning[name]
    stamps = _stamps_in(snap)
    assert any(path.endswith(".graded_at") for path, _ in stamps)
    later = [(path, text) for path, text in stamps if _at(text) > start]
    assert later == [], f"stamps after the {name} start: {later}"
    view = _view(STARTS[name], snap)
    for day in (view.last_attempt, view.last_success):
        assert day is not None and _at(day.claimed_at) <= _at(day.finished_at) <= start


@pytest.mark.parametrize("name", sorted(STARTS))
def test_the_schedule_days_agree_with_the_reports(morning, name: str) -> None:
    """A day record carries its report's claim and finish (GET /schedule agrees with GET
    /reports), claimed before the report started, finished after its claim, and the review
    sample of a day is graded after its report finished."""
    snap = morning[name]
    rows = {str(r["run_id"]): r for r in snap[INDEX_KEY]["rows"]}
    days = snap[SCHEDULE_KEY]["days"]
    assert len(days) == len(rows) == 7
    for day in days:
        row = rows[str(day["run_id"])]
        core = snap[report_key(str(day["run_id"]))]
        assert day["state"] == "succeeded" and day["reviewed_date"] == row["reviewed_date"]
        assert day["finished_at"] == row["finished_at"] == core["finished_at"]
        assert _at(day["claimed_at"]) <= _at(core["started_at"]) <= _at(core["finished_at"])
        # NP-3: never claimed before the reviewed day closed (00:00 UTC on the fire date).
        assert _at(day["claimed_at"]) >= _at(f"{day['fire_date']}T00:00:00Z")
        assert day["fire_date"] == (date.fromisoformat(day["reviewed_date"]) + timedelta(days=1)).isoformat()
        graded = [lead for lead in snap[leads_key(str(row["reviewed_date"]))].get("rows") or []
                  if lead.get("graded_at")]
        assert all(_at(lead["graded_at"]) >= _at(core["finished_at"]) for lead in graded)


@pytest.mark.parametrize("name", sorted(STARTS))
def test_the_review_was_turned_on_just_before_the_first_seeded_morning(morning, name: str) -> None:
    """DEMO-7: turned on one hour before the first seeded fire, so every fire due between the
    switch and the Demo start holds a record (the Metrics tab's 0 missed days is true)."""
    from app.engine import hunt_schedule as sched

    snap = morning[name]
    doc = snap[SCHEDULE_KEY]
    first = min(_at(d["claimed_at"]) for d in doc["days"])
    assert _at(doc["enabled_at"]) == first - timedelta(hours=1)
    prefs = demo_hunts.demo_prefs(Preferences())
    due = sched.due_fire_dates(prefs, now=_instant(STARTS[name]),
                               enabled_at=_at(doc["enabled_at"]), limit=30)
    assert due and {d.isoformat() for d in due} <= sched.recorded_dates(doc)


@pytest.mark.parametrize("name", sorted(STARTS))
def test_the_next_run_is_the_first_morning_still_to_come(morning, name: str) -> None:
    """The next run is after the Demo start and reviews a day no report has reviewed yet: the
    first 06:00 (UTC) after the start whose morning has not already run (a 03:00 start's 06:00
    already produced the newest report, before the start)."""
    start = _instant(STARTS[name])
    snap = morning[name]
    fire = _view(STARTS[name], snap).next_fire
    assert fire is not None and _at(fire.at) > start
    assert fire.reviewed_date not in {str(r["reviewed_date"]) for r in snap[INDEX_KEY]["rows"]}
    s_day = start.date()
    assert fire.fire_date == (s_day + timedelta(days=1)).isoformat() and fire.local.endswith("06:00")


@pytest.mark.parametrize("name", sorted(STARTS))
def test_the_pinned_leads_hold_for_morning_starts(morning, name: str) -> None:
    """The storylines of 4.13 hang on the Demo start's date ``S``: they hold for a start before
    06:00 and one before 09:00 UTC as for the seven 09:00 starts."""
    start = STARTS[name]
    snap = morning[name]
    s_day = demo_hunts.start_date(start)
    assert sorted(r["reviewed_date"] for r in snap[INDEX_KEY]["rows"]) == [
        (s_day - timedelta(days=k)).isoformat() for k in range(7, 0, -1)]
    failures = _pin_failures(start, snap)
    assert not failures, "\n".join(failures) + "\n" + _table(start, snap)


@pytest.mark.parametrize("after_midnight", [0.0, 0.5, 3.0, 5.9])
@pytest.mark.parametrize("seconds", [0.2, 2.0, 30.0])
def test_a_demo_started_just_after_midnight_never_claims_a_day_still_open(after_midnight: float,
                                                                         seconds: float) -> None:
    """NP-3: a Demo started a few seconds after 00:00 (UTC) on ``S`` fits the newest run (fired
    on ``S``, reviewing ``S - 1``) between that midnight, when ``S - 1`` closed, and the start:
    claimed no earlier than the close, started after the claim, finished at or before the start."""
    fire = date(2026, 12, 16)
    closed = datetime(2026, 12, 16, 0, 0, tzinfo=UTC)
    limit = closed + timedelta(seconds=after_midnight)
    claim, start, finish = demo_hunts._stamps(fire, seconds, limit)  # noqa: SLF001
    assert closed <= claim <= start <= finish <= limit
    # Later in the day the run keeps its 06:00 claim and its four seconds to start.
    claim, start, finish = demo_hunts._stamps(fire, seconds, datetime(2026, 12, 16, 9, 0, tzinfo=UTC))  # noqa: SLF001
    assert claim == datetime(2026, 12, 16, 6, 0, tzinfo=UTC) and start - claim == timedelta(seconds=4)
    assert finish - start == timedelta(seconds=max(1.0, seconds))


# --------------------------------------------------------------------------- #
# Computed in the background (DEMO-6)
# --------------------------------------------------------------------------- #
async def _until_computed(state: Any, seconds: float = 180.0) -> Any:
    loop = asyncio.get_running_loop()
    deadline = loop.time() + seconds
    while loop.time() < deadline:
        store = demo_hunts.computed_store(state)
        if store is not None:
            return store
        await asyncio.sleep(0.1)
    raise AssertionError("the Demo's reports were never computed")


def test_a_standup_read_starts_the_demo_reports_and_shows_the_line_once_ready(
        monkeypatch: pytest.MonkeyPatch) -> None:
    """The Standup's line never waits for the Demo's reports, but a read that finds them missing
    starts their computation, so the line is there on a later read without opening Hunts."""
    from app.engine import hunt_standup as hs

    monkeypatch.setattr(demo_hunts, "BACKGROUND_START", True)
    state = _light_state(FIRST_START, "standup-start")
    state.demo_active = True
    s_day = demo_hunts.start_date(FIRST_START)

    async def go() -> tuple[Any, Any]:
        hs.drop_cache()
        first = await hs.daily_review(state)
        await _until_computed(state)
        return first, await hs.daily_review(state)

    first, later = asyncio.run(go())
    assert first is None
    assert later is not None and later["reviewed_date"] == (s_day - timedelta(days=1)).isoformat()
    assert later["run_id"] == demo_hunts.run_id_for(s_day - timedelta(days=1))


def test_the_starters_read_starts_the_demo_reports_without_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    """``active_hunt_store(wait=False)`` (the chat starter's read) answers at once and starts
    the computation, so the starter shows on a later read."""
    monkeypatch.setattr(demo_hunts, "BACKGROUND_START", True)
    state = _light_state(FIRST_START, "starter-start")
    state.hunt_store = None

    async def go() -> tuple[Any, Any]:
        first = await AppState.active_hunt_store(state, wait=False)  # type: ignore[arg-type]
        await _until_computed(state)
        return first, await AppState.active_hunt_store(state, wait=False)  # type: ignore[arg-type]

    first, later = asyncio.run(go())
    assert first is None and later is not None


def test_the_background_start_is_off_when_switched_off_and_without_a_demo(monkeypatch: pytest.MonkeyPatch) -> None:
    """The suite's switch, and Demo Mode being off, start nothing."""
    async def go() -> tuple[Any, Any]:
        monkeypatch.setattr(demo_hunts, "BACKGROUND_START", False)
        off = demo_hunts.start_in_background(_light_state(FIRST_START, "off"))
        monkeypatch.setattr(demo_hunts, "BACKGROUND_START", True)
        no_demo = demo_hunts.start_in_background(SimpleNamespace(demo_run_id="x"))
        return off, no_demo

    assert asyncio.run(go()) == (None, None)


# --------------------------------------------------------------------------- #
# The routes in the seeded Demo
# --------------------------------------------------------------------------- #
@pytest.fixture(scope="module")
def demo_box() -> Any:
    from app.api.routes import router
    from app.api.routes_hunts import router as hunts_router
    from app.api.routes_standup import router as standup_router
    from tests.conftest import mount_moved_routers

    demo_hunts.reset()
    holder: dict[str, Any] = {}
    # DEMO-6: this Demo computes its reports in the background as the product's does (the
    # suite's switch is off elsewhere, tests/conftest.py).
    background = demo_hunts.BACKGROUND_START
    demo_hunts.BACKGROUND_START = True

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        mock = MockProvider()
        state = AppState.create(secrets=Secrets(), es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        await state.enable_demo(mode="seeded", seed=1337)
        # Turning Demo Mode on never waits for the seven reports.
        holder["computed_at_enable"] = demo_hunts.computed_store(state) is not None
        holder["state"] = state
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(hunts_router)
    api.include_router(standup_router)
    mount_moved_routers(api)
    try:
        with TestClient(api) as client:
            holder["client"] = client
            yield SimpleNamespace(**holder)
    finally:
        demo_hunts.BACKGROUND_START = background
        demo_hunts.reset()


def _code(resp: Any) -> str:
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else str(detail)


def test_turning_the_demo_on_computes_the_reports_for_the_standup(demo_box) -> None:
    """DEMO-6: a fresh Demo's Standup shows the daily event review line without anyone opening
    Hunts or asking chat: the enable starts the computation in the background (and does not wait
    for it). Runs before any test of this module reads a Hunts route."""
    client = demo_box.client
    assert demo_box.computed_at_enable is False
    assert demo_box.state.demo_active

    store = client.portal.call(_until_computed, demo_box.state)
    assert store is not None
    s_day = demo_hunts.demo_today(demo_box.state)
    report = client.get("/api/standup/report")
    assert report.status_code == 200, report.text
    line = report.json().get("daily_review")
    assert line is not None and line["reviewed_date"] == (s_day - timedelta(days=1)).isoformat()
    assert line["run_id"] == demo_hunts.run_id_for(s_day - timedelta(days=1))


def test_the_demo_reads_serve_the_seven_reports(demo_box) -> None:
    client = demo_box.client
    schedule = client.get("/api/hunts/schedule")
    assert schedule.status_code == 200, schedule.text
    body = schedule.json()
    assert body["state"] == "on" and body["owner"] == "Demo"
    s_day = demo_hunts.demo_today(demo_box.state)
    assert body["next_fire"]["fire_date"] == (s_day + timedelta(days=1)).isoformat()
    assert body["next_fire"]["local"].endswith("06:00") and body["next_fire"]["zone"] == "UTC"
    page = client.get("/api/hunts/reports")
    assert page.status_code == 200
    items = page.json()["items"]
    assert len(items) == 7 and {i["kind"] for i in items} == {"demo"}
    newest = items[0]
    report = client.get(f"/api/hunts/reports/{newest['run_id']}")
    assert report.status_code == 200 and report.json()["demo"] is True and report.json()["owner"] == "Demo"
    # I36: the newest lead that kept its events. A first-seen lead keeps none by design (its pairs
    # are counted from aggregations and open in Logs instead), and which lead comes first follows
    # the hour the Demo was turned on, so taking the first lead read red in some windows of the day.
    run_id, lead = next((i["run_id"], lead) for i in items
                        for lead in client.get(f"/api/hunts/reports/{i['run_id']}").json()["leads"]
                        if lead["event_refs"])
    rows = client.get(f"/api/hunts/reports/{run_id}/rows", params={"lead": lead["lead_id"].split(".", 1)[1]})
    assert rows.status_code == 200 and rows.json()["rows"], rows.text
    assert rows.json()["total"] == len(lead["event_refs"])
    download = client.get(f"/api/hunts/reports/{newest['run_id']}/download", params={"format": "csv"})
    assert download.status_code == 200 and "attachment" in download.headers["content-disposition"]
    leads = client.get("/api/hunts/leads", params={"from": (s_day - timedelta(days=7)).isoformat(),
                                                   "to": (s_day - timedelta(days=1)).isoformat()})
    assert leads.status_code == 200 and leads.json()["items"]
    metrics = client.get("/api/hunts/metrics")
    assert metrics.status_code == 200
    m = metrics.json()
    assert m["demo"] is True and m["precision"]["graded_sample"] == demo_hunts.DEMO_GRADED
    assert m["precision"]["precision"] is not None and m["runs"] >= 7
    assert client.get("/api/hunts/suppressions").json()["items"] == []
    library = client.get("/api/hunts/library")
    assert library.status_code == 200
    # HUNT2-R4: readiness and ES|QL over the Demo Elasticsearch source.
    source_id = demo_hunts.demo_source().id
    hunts = library.json()["items"]
    assert all([r["source_id"] for r in h["readiness"]] == [source_id] and set(h["esql"]) == {source_id}
               for h in hunts)
    assert sum(1 for h in hunts if h["readiness"][0]["ready"]) >= 4
    assert client.get("/api/hunts/runs/active").json()["active_run"] is None


def test_every_demo_write_answers_409_and_the_real_audit_stays_empty(demo_box) -> None:
    client = demo_box.client
    items = client.get("/api/hunts/reports").json()["items"]
    lead = next(lead for i in items for lead in client.get(f"/api/hunts/reports/{i['run_id']}").json()["leads"])
    lead_id = lead["lead_id"]
    writes = [
        ("put", "/api/hunts/schedule", {"plan": {}, "expected_plan_revision": 0}),
        ("post", "/api/hunts/schedule/enable", {"expected_state_revision": 0, "expected_plan_revision": 0}),
        ("post", "/api/hunts/schedule/disable", {"expected_state_revision": 0}),
        ("post", "/api/hunts/runs", {}),
        ("delete", "/api/hunts/reports", {"confirm": "DELETE HUNT REPORTS"}),
        ("post", f"/api/hunts/leads/{lead_id}/grade", {"grade": "useful"}),
        ("post", f"/api/hunts/leads/{lead_id}/promote", {}),
        ("post", f"/api/hunts/leads/{lead_id}/investigate", {}),
        ("post", "/api/hunts/suppressions", {"lead_id": lead_id, "method": lead["methods"][0], "days": 7}),
        ("delete", "/api/hunts/suppressions/sup-0123456789ab", None),
    ]
    assert client.get(f"/api/hunts/reports/{items[-1]['run_id']}/download", params={"format": "ndjson"}).status_code == 200
    for verb, path, body in writes:
        resp = client.request(verb.upper(), path, json=body)
        assert resp.status_code == 409 and _code(resp) == "hunt_demo_readonly", (path, resp.status_code, resp.text)

    async def real_rows() -> list[dict[str, Any]]:
        return await demo_box.state.control_audit.records(limit=5000)

    rows = client.portal.call(real_rows)
    hunt_rows = [r for r in rows if str(r.get("action") or "").startswith("hunt.")
                 or r.get("surface") in ("hunt", "hunts") or str(r.get("source_id") or "") == "demo-elastic"]
    assert hunt_rows == []

    async def demo_rows() -> list[dict[str, Any]]:
        return await demo_box.state.execution_audit.records(limit=5000)

    demo = client.portal.call(demo_rows)
    assert any(r.get("surface") == "hunt" and r.get("action_type") == "es_query" for r in demo), \
        "the Demo runs' reads go to the Demo stack's audit"
    assert any(r.get("action") == "hunt.report_downloaded" for r in demo)
