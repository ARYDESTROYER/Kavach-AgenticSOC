"""Round 20 HUNT part 2 (SPEC 4.12.5, 9.1 items 65 to 67, 70; HUNT-D9, HUNT-D42): the random
review's seed, scoring and telemetry, pure, and over a run on the evaluation corpus."""

from __future__ import annotations

import asyncio
import json
from datetime import timezone
from typing import Any

import pytest

from app.engine import hunt_review as rv
from app.engine import hunt_scoring as sc
from app.stores.hunts import SCHEDULE_KEY, hunt_store_for
from hunt_run_support import make_state, report, scheduled_run

NATIVE_AND_RING = ("corpus-siem", "corpus-edr", "corpus-ring")


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


# --------------------------------------------------------------------------- #
# The seed (HUNT-D42)
# --------------------------------------------------------------------------- #
def test_the_seed_is_salted_and_reproducible() -> None:
    a = rv.review_seed("salt-a", source_id="s1", generation=2, reviewed_date="2026-12-14")
    assert a == rv.review_seed("salt-a", source_id="s1", generation=2, reviewed_date="2026-12-14")
    assert a != rv.review_seed("salt-b", source_id="s1", generation=2, reviewed_date="2026-12-14")
    assert a != rv.review_seed("salt-a", source_id="s2", generation=2, reviewed_date="2026-12-14")
    assert a != rv.review_seed("salt-a", source_id="s1", generation=2, reviewed_date="2026-12-15")
    assert 0 <= a <= 0x7FFFFFFF
    manual = rv.review_seed("salt-a", source_id="s1", run_id="hunt-0123456789ab")
    assert manual != a and rv.run_seed("salt-a", run_id="x") != rv.run_seed("salt-a", generation=2,
                                                                           reviewed_date="2026-12-14")


# --------------------------------------------------------------------------- #
# Scoring the sample
# --------------------------------------------------------------------------- #
def _row(i: int, **fields: Any) -> rv.SampledRow:
    source = {k.replace("__", "."): v for k, v in fields.items()}
    return rv.SampledRow("s1", "idx", f"e{i}", fields.pop("at_ms", 1_797_000_000_000 + i), ("ev", "dns", "success"),
                         source)


def test_an_indicator_and_rarity_score_without_an_entity() -> None:
    row = _row(1, event__category="network", source__ip="203.0.113.7", process__name="evil.exe")
    inputs = rv.ReviewInputs(indicators={"203.0.113.7": "It matches a watchlist value."},
                             rarity={"s1": {"complete": True, "fields": {"process.name": {
                                 "total": 1000, "counts": {"evil.exe": 0}}}}})
    score = rv.score_row(row, inputs)
    assert {c.name: c.points for c in score.components} == {"indicator": 40, "rarity": 20}
    out = rv.score_sample([row], inputs, seed="x")
    # Scored, a candidate, but no lead: the event stands for no entity (HUNT-D38).
    assert out.candidates and out.findings == []


def test_rarity_is_scored_only_on_fields_whose_history_was_read() -> None:
    row = _row(1, event__category="process", host__name="wks-1", process__name="x.exe")
    assert rv.score_row(row, rv.ReviewInputs()).total == 0
    cut = rv.ReviewInputs(rarity={"s1": {"complete": False, "fields": {"process.name": {"total": 10,
                                                                                        "counts": {"x.exe": 0}}}}})
    assert rv.score_row(row, cut).total == 0
    out = rv.score_sample([row], cut, seed="x")
    assert out.candidates[0]["note"] == "not_seen_in_history_read"


def test_a_failure_then_success_and_the_first_seen_pair_score_the_account() -> None:
    row = _row(1, event__category="authentication", user__name="carol", event__outcome="success")
    inputs = rv.ReviewInputs(first_seen_users={"carol": True}, fail_then_success={"s1": {"carol"}})
    names = {c.name: c.points for c in rv.score_row(row, inputs).components}
    assert names == {"first_seen": 25, "first_seen_success": 10, "fail_then_success": 15}


def test_one_finding_per_entity_keeps_its_best_event() -> None:
    rows = [_row(i, event__category="network", dns__question__name=f"n{i}.example", host__name="wks-9")
            for i in range(4)]
    inputs = rv.ReviewInputs(rarity={"s1": {"complete": True, "fields": {"dns.question.name": {
        "total": 100_000, "counts": {}}}}}, case_labels={("host", "wks-9"): "Entity had case 12"})
    out = rv.score_sample(rows, inputs, seed="x")
    assert len(out.findings) == 1
    found = out.findings[0]
    assert found.event_total == 4 and len(found.refs) == 4 and found.labels == ["Entity had case 12"]
    assert found.score.total == 20


# --------------------------------------------------------------------------- #
# Telemetry (4.12.5 step 6)
# --------------------------------------------------------------------------- #
def test_fill_rates_per_stratum() -> None:
    rows = [_row(i, event__category="authentication", user__name="u" if i % 2 else None, event__dataset="d",
                 source__ip="10.0.0.1", event__outcome="success") for i in range(10)]
    rates = rv.fill_rates(rows)
    assert rates == {"user.name": 0.5, "source.ip": 1.0, "event.outcome": 1.0, "event.dataset": 1.0}
    assert rv.fill_rates(rows[:9]) is None


def test_a_fill_drop_of_twenty_points_is_found() -> None:
    before = [{"feed": "ev", "dataset": "auth", "outcome": "success", "sampled": 12, "fill": {"user.name": 0.9}}]
    now = [{"feed": "ev", "dataset": "auth", "outcome": "success", "sampled": 11, "fill": {"user.name": 0.6}}]
    found = rv.fill_drops("s1", "SIEM", now, before)
    assert [(f["kind"], f["field"], f["before"], f["now"]) for f in found] == [("fill_drop", "user.name", 0.9, 0.6)]
    assert "down from 90%" in found[0]["sentence"]
    small = [{**now[0], "sampled": 9}]
    assert rv.fill_drops("s1", "SIEM", small, before) == []
    assert rv.fill_drops("s1", "SIEM", [{**now[0], "fill": {"user.name": 0.75}}], before) == []


def test_clock_skew_and_late_data_are_found_on_injected_rows() -> None:
    read_ms = 1_797_000_000_000
    ahead = [rv.SampledRow("s1", "i", "a", read_ms + 10 * 60_000, ("ev", "", ""), {})]
    late = [rv.SampledRow("s1", "i", f"l{i}", read_ms - 3 * 3_600_000, ("ev", "", ""),
                          {"event.ingested": read_ms}) for i in range(10)]
    kinds = [f["kind"] for f in rv.clock_and_lateness("s1", "SIEM", ahead + late, read_ms=read_ms)]
    assert kinds == ["clock_skew", "late_data"]
    on_time = [rv.SampledRow("s1", "i", f"o{i}", read_ms - 60_000, ("ev", "", ""), {"event.ingested": read_ms})
               for i in range(10)]
    assert rv.clock_and_lateness("s1", "SIEM", on_time, read_ms=read_ms) == []


# --------------------------------------------------------------------------- #
# Over a run (9.1 items 65, 66)
# --------------------------------------------------------------------------- #
def test_the_run_stores_its_allocation_seeds_and_strata_and_never_the_salt(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        _job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        review = rep["random_review"]
        allocation = review["allocation"]
        assert sum(allocation.values()) == review["n_target"] == state.prefs.hunting.sample_size
        assert review["n_actual"] <= review["n_target"]
        salt = (await hunt_store_for(state.kv).read(SCHEDULE_KEY))["salt"]
        for source_id, seed in review["seeds"].items():
            assert seed == rv.review_seed(salt, source_id=source_id, generation=1, reviewed_date=rep["reviewed_date"])
        for source_id, strata in review["strata"].items():
            n_src = allocation[source_id]
            assert len(strata) <= max(1, n_src // 3)
            for stratum in strata:
                assert stratum["sampled"] <= 20
                assert stratum["sampled"] >= min(3, stratum["count"]) or source_id == "corpus-ring"
        exported = json.dumps(await hunt_store_for(state.kv).export_rows({}))
        assert salt not in json.dumps(rep) and salt not in exported
        from app.engine import hunt_schedule as sched

        view = sched.view(await hunt_store_for(state.kv).read(SCHEDULE_KEY), 1, state.prefs,
                          now=sched.now_utc().astimezone(timezone.utc), auth_enabled=False)
        assert salt not in view.model_dump_json()

    run(go())


def test_the_same_seed_gives_the_same_sample(run) -> None:
    async def go() -> list[list[str]]:
        out = []
        for _ in range(2):
            state, _stack = await make_state(0, sources=NATIVE_AND_RING)
            _job, run_id = await scheduled_run(state)
            rep = await report(state, run_id)
            out.append(sorted(c["ref"]["id"] for c in rep["random_review"]["candidates"]))
        return out

    first, second = run(go())
    assert first == second


def test_busy_is_never_a_failure_burst() -> None:
    # The hour-of-week read leaves failures out, so 80 denied connections read as no events.
    entry = {"field": "host.name", "value": "web-01", "hours": {}}
    assert sc.busy(entry, 1, 9, "2026-12-15") is False
