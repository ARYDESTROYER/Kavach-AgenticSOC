"""Round 20 HUNT (SPEC 4.1, HUNT-D39, 9.1 item 50): ``Preferences.hunting``.

The plan is repaired on load, every rule including the cross-field ones, so a broken
``hunting`` block can never fail a stored ``Preferences`` (which would reset
``auto_close``, ``rule_catalog`` and ``sources`` with it); only ``PUT /api/hunts/schedule``
writes it, strictly (:func:`app.config.hunting_write_problems`)."""

from __future__ import annotations

from typing import Any

import pytest

from app.config import (
    HUNT_WEEKDAYS,
    HUNTING_BOUNDS,
    HuntingConfig,
    HuntingLeadCaps,
    HuntingSchedule,
    HuntingSlots,
    HuntingSpend,
    NotificationTriggers,
    Preferences,
    SourceInstance,
    hunting_write_problems,
)
from app.constants import SourceType


def _stored(hunting: Any) -> dict[str, Any]:
    """A persisted-looking preferences document with a non-default close policy, a rule
    catalog entry and a source, holding ``hunting`` as given."""
    base = Preferences().model_dump(mode="json")
    base["auto_close"]["false_positive"]["min_confidence"] = 0.91
    base["sources"] = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH,
                                      config={"data_view_pattern": "logs-*"}).model_dump(mode="json")]
    base["hunting"] = hunting
    return base


def _load(hunting: Any) -> Preferences:
    doc = _stored(hunting)
    prefs = Preferences.model_validate(doc)
    # The rest of the document always survives the repair (HUNT-D39).
    assert prefs.auto_close.false_positive.min_confidence == pytest.approx(0.91)
    assert [s.id for s in prefs.sources] == ["siem"]
    assert prefs.rule_catalog == Preferences.model_validate(doc | {"hunting": {}}).rule_catalog
    return prefs


def test_the_defaults_are_the_spec_table() -> None:
    plan = Preferences().hunting
    assert plan.plan_revision == 0
    assert plan.schedule.local_time == "06:00" and plan.schedule.timezone == ""
    assert plan.schedule.days == list(HUNT_WEEKDAYS)
    assert (plan.schedule.catch_up_hours, plan.schedule.ingestion_delay_minutes) == (12, 15)
    assert plan.sources == [] and plan.watchlist == []
    assert (plan.max_reads_per_run, plan.max_minutes_per_run, plan.read_deadline_seconds) == (60, 30, 20)
    assert (plan.max_manual_runs_per_day, plan.sample_size, plan.history_days) == (2, 200, 14)
    assert plan.lead_caps.model_dump() == {"indicators": 4, "first_seen": 4, "rare": 3, "random": 5, "library": 2}
    assert plan.lead_cap_sum() == 20
    assert plan.lead_floor_points == 25 and plan.lead_triage_top_k == 3
    assert plan.slots.model_dump() == {"indicators": True, "first_seen": True, "rare": True, "random_review": True,
                                       "library": 2, "lead_triage": False}
    assert plan.spend.model_dump() == {"per_run_usd": 0.5, "daily_usd": 1.0, "budget_headroom": 0.8}
    assert plan.suppression_default_days == 30
    # The plan names no person: the review's state and owner live in its schedule document.
    assert not {"enabled", "owner"} & set(HuntingConfig.model_fields)
    assert NotificationTriggers().on_daily_review is False


def test_the_bounds_table_equals_the_field_constraints() -> None:
    sections = {"schedule": HuntingSchedule, "lead_caps": HuntingLeadCaps, "slots": HuntingSlots,
                "spend": HuntingSpend}
    for path, (lo, hi, _integer) in HUNTING_BOUNDS.items():
        head, _, tail = path.partition(".")
        model = sections[head] if tail else HuntingConfig
        meta = model.model_fields[tail or head].metadata
        ge = next(m.ge for m in meta if hasattr(m, "ge"))
        le = next(m.le for m in meta if hasattr(m, "le"))
        assert (ge, le) == (lo, hi), path


@pytest.mark.parametrize("path", sorted(HUNTING_BOUNDS))
@pytest.mark.parametrize("raw", ["x", True, None, float("nan"), -10_000, 10_000])
def test_every_number_is_repaired_on_load(path: str, raw: Any) -> None:
    head, _, tail = path.partition(".")
    hunting: dict[str, Any] = {head: {tail: raw}} if tail else {head: raw}
    prefs = _load(hunting)
    holder = getattr(prefs.hunting, head) if tail else prefs.hunting
    value = getattr(holder, tail or head)
    lo, hi, _ = HUNTING_BOUNDS[path]
    assert lo <= value <= hi


@pytest.mark.parametrize("hunting", [
    "not an object", [], 7, {"schedule": "x"}, {"lead_caps": []}, {"slots": 3}, {"spend": "x"},
    {"schedule": {"local_time": "06:75"}}, {"schedule": {"local_time": 600}}, {"schedule": {"timezone": "Europe/Londn"}},
    {"schedule": {"days": []}}, {"schedule": {"days": ["funday"]}}, {"schedule": {"days": "mon"}},
    {"sources": "siem"}, {"sources": [1, None, ""]}, {"watchlist": "x"}, {"watchlist": [{"kind": "planet"}]},
    {"slots": {"lead_triage": "maybe"}}, {"unknown_key": 1}, {"plan_revision": "x"},
])
def test_any_broken_hunting_form_loads_without_touching_the_rest(hunting: Any) -> None:
    _load(hunting)


def test_bad_values_read_their_defaults() -> None:
    plan = _load({"schedule": {"local_time": "06:75", "timezone": "Europe/Londn", "days": []},
                  "plan_revision": "x"}).hunting
    assert plan.schedule.local_time == "06:00"
    assert plan.schedule.timezone == ""
    assert plan.schedule.days == list(HUNT_WEEKDAYS)
    assert plan.plan_revision == 0


def test_days_are_kept_in_calendar_order_without_repeats() -> None:
    assert _load({"schedule": {"days": ["fri", "mon", "fri", "MON "]}}).hunting.schedule.days == ["mon", "fri"]


def test_a_cap_sum_of_44_is_scaled_to_fit_40() -> None:
    plan = _load({"lead_caps": {"indicators": 10, "first_seen": 10, "rare": 10, "random": 10, "library": 2}}).hunting
    assert plan.lead_cap_sum() <= 40
    # The order of the caps is kept (each multiplied by 40 / 44 and rounded down).
    assert plan.lead_caps.model_dump() == {"indicators": 9, "first_seen": 9, "rare": 9, "random": 9, "library": 1}


def test_an_unknown_source_id_is_dropped_on_load() -> None:
    plan = _load({"sources": ["siem", "gone", "siem"]}).hunting
    assert plan.sources == ["siem"]


def test_a_local_time_before_the_delay_moves_to_it() -> None:
    plan = _load({"schedule": {"local_time": "00:05", "ingestion_delay_minutes": 30}}).hunting
    assert plan.schedule.local_time == "00:30"


def test_more_than_eight_sources_and_200_entries_keep_the_first() -> None:
    plan = HuntingConfig.model_validate({
        "sources": [f"s{i}" for i in range(12)],
        "watchlist": [{"kind": "ip", "value": f"192.0.2.{i}"} for i in range(250)],
    })
    assert plan.sources == [f"s{i}" for i in range(8)]
    assert len(plan.watchlist) == 200 and plan.watchlist[0].value == "192.0.2.0"


def test_an_invalid_watchlist_entry_is_dropped() -> None:
    plan = HuntingConfig.model_validate({"watchlist": [
        {"kind": "ip", "value": "not an address"}, {"kind": "domain", "value": "bad.example", "note": "<b>"},
        {"kind": "ip", "value": "192.0.2.0/24", "note": "spray range"}, {"kind": "planet", "value": "x"},
        {"kind": "host", "value": "srv-dc03"},
    ]})
    assert [(e.kind, e.value) for e in plan.watchlist] == [("ip", "192.0.2.0/24"), ("host", "srv-dc03")]


def test_removing_a_source_drops_it_from_the_plan() -> None:
    prefs = _load({"sources": ["siem"]})
    assert prefs.hunting.sources == ["siem"]
    doc = prefs.model_dump(mode="json")
    doc["sources"] = []
    assert Preferences.model_validate(doc).hunting.sources == []


# --------------------------------------------------------------------------- #
# The strict write check (PUT /api/hunts/schedule, 4.6 ``hunt_schedule_invalid``)
# --------------------------------------------------------------------------- #
def _merged(plan: dict[str, Any]) -> HuntingConfig:
    return HuntingConfig.model_validate({**HuntingConfig().model_dump(), **plan})


@pytest.mark.parametrize("plan,field", [
    ({"max_reads_per_run": 9}, "max_reads_per_run"),
    ({"max_reads_per_run": 401}, "max_reads_per_run"),
    ({"max_reads_per_run": 60.5}, "max_reads_per_run"),
    ({"max_reads_per_run": "60"}, "max_reads_per_run"),
    ({"spend": {"budget_headroom": 0.95}}, "spend.budget_headroom"),
    ({"schedule": {"local_time": "06:75"}}, "schedule.local_time"),
    ({"schedule": {"timezone": "Europe/Londn"}}, "schedule.timezone"),
    ({"schedule": {"days": []}}, "schedule.days"),
    ({"schedule": {"days": ["mon", "funday"]}}, "schedule.days"),
    ({"schedule": {"cron": "* * *"}}, "schedule.cron"),
    ({"sources": ["gone"]}, "sources"),
    ({"sources": [f"s{i}" for i in range(9)]}, "sources"),
    ({"watchlist": [{"kind": "ip", "value": "nope"}]}, "watchlist[0]"),
    ({"slots": {"lead_triage": "yes"}}, "slots.lead_triage"),
    ({"owner": "someone"}, "owner"),
    ({"plan_revision": 4}, "plan_revision"),
])
def test_a_bad_write_names_its_field(plan: dict[str, Any], field: str) -> None:
    problems = hunting_write_problems(plan, source_ids=["siem", *[f"s{i}" for i in range(9)]])
    assert problems and problems[0][0] == field


def test_the_cross_field_rules_are_checked_on_the_merged_plan() -> None:
    plan = {"lead_caps": {"indicators": 10, "first_seen": 10, "rare": 10, "random": 10, "library": 2}}
    merged = HuntingConfig.model_construct(**{**_merged({}).__dict__})
    merged.lead_caps = HuntingLeadCaps.model_construct(indicators=10, first_seen=10, rare=10, random=10, library=2)
    problems = hunting_write_problems(plan, source_ids=["siem"], merged=merged)
    assert problems == [("lead_caps", "The lead limits add up to 44; the most is 40.")]
    late = HuntingConfig.model_construct(**{**_merged({}).__dict__})
    late.schedule = HuntingSchedule.model_construct(local_time="00:05", timezone="", days=list(HUNT_WEEKDAYS),
                                                    catch_up_hours=12, ingestion_delay_minutes=15)
    problems = hunting_write_problems({"schedule": {"local_time": "00:05"}}, source_ids=[], merged=late)
    assert problems == [("schedule.local_time", "00:05 is earlier than the 15 minute ingestion delay after midnight")]


def test_a_valid_write_has_no_problem() -> None:
    plan = {"sources": ["siem"], "schedule": {"local_time": "07:30", "timezone": "Europe/London", "days": ["mon"]},
            "watchlist": [{"kind": "ip", "value": "192.0.2.150", "note": "spray"}], "slots": {"library": 1}}
    assert hunting_write_problems(plan, source_ids=["siem"], merged=_merged(plan)) == []
