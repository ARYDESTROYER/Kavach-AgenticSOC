"""Round 20 HUNT part 2 (SPEC 4.5, 9.1 item 63, HUNT-D45): a caller without ``cost:view`` gets
no cost figure from a report or the schedule (``cost_withheld: true``)."""

from __future__ import annotations

from app.api.routes_hunts import withhold_cost
from app.config import Preferences
from app.engine import hunt_schedule as sched


def test_a_report_withholds_every_cost_figure() -> None:
    report = {"cost_usd": 0.42, "leads": [{"ai_note": {"cost_usd": 0.1, "text": "x"}}, {"ai_note": None}]}
    out = withhold_cost(report)
    assert out["cost_usd"] is None and out["cost_withheld"] is True
    assert out["leads"][0]["ai_note"]["cost_usd"] is None
    assert report["cost_usd"] == 0.42  # the stored document is never changed


def test_the_schedule_withholds_the_spend_plan() -> None:
    view = sched.view(sched.blank_schedule(), 0, Preferences(), now=sched.now_utc(), auth_enabled=False,
                      cost_view=False)
    assert view.cost_withheld is True
    assert (view.plan.spend.per_run_usd, view.plan.spend.daily_usd) == (0.0, 0.0)
    seen = sched.view(sched.blank_schedule(), 0, Preferences(), now=sched.now_utc(), auth_enabled=False,
                      cost_view=True)
    assert seen.cost_withheld is False
