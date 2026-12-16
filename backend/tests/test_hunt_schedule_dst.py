"""Round 20 HUNT (SPEC 5.1 step 4, 9.1 items 34 and 35, HUNT-D34): fire instants and review
windows across daylight saving changes.

A local time in a spring gap fires at the first valid instant after it (the end of the gap);
an ambiguous local time fires at its first occurrence (``fold=0``). The SPEC's example puts
the 02:30 gap in Europe/London, whose spring gap is 01:00 to 02:00 local; the 02:30 case is
pinned in Europe/Berlin (gap 02:00 to 03:00) and London's own gap with 01:30."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from app.engine import hunt_schedule as sched

UTC = timezone.utc
LONDON = ZoneInfo("Europe/London")
BERLIN = ZoneInfo("Europe/Berlin")


def test_a_local_time_in_the_spring_gap_fires_when_the_gap_ends() -> None:
    # 2026-03-29: Berlin jumps from 02:00 CET to 03:00 CEST (01:00 UTC).
    fire = sched.local_instant(date(2026, 3, 29), time(2, 30), BERLIN)
    assert fire == datetime(2026, 3, 29, 1, 0, tzinfo=UTC)
    assert fire.astimezone(BERLIN).strftime("%H:%M") == "03:00"
    # London's gap is 01:00 to 02:00 local (01:00 UTC).
    fire = sched.local_instant(date(2026, 3, 29), time(1, 30), LONDON)
    assert fire.astimezone(LONDON).strftime("%H:%M") == "02:00"
    # 06:00 is never in a gap there.
    six = sched.local_instant(date(2026, 3, 29), time(6, 0), LONDON)
    assert six.astimezone(LONDON).strftime("%H:%M") == "06:00" and six.hour == 5


def test_an_ambiguous_local_time_fires_once_at_its_first_occurrence() -> None:
    # 2026-10-25: London repeats 01:00 to 01:59 (BST, then GMT).
    fire = sched.local_instant(date(2026, 10, 25), time(1, 30), LONDON)
    assert fire == datetime(2026, 10, 25, 0, 30, tzinfo=UTC)


def test_the_window_after_a_change_day_is_23_or_25_hours() -> None:
    far = datetime(2027, 1, 1, tzinfo=UTC)
    start, end = sched.review_window(date(2026, 3, 29), LONDON, now=far, delay_minutes=15)
    assert end - start == timedelta(hours=23)
    assert end.astimezone(LONDON).strftime("%Y-%m-%d %H:%M") == "2026-03-30 00:00"
    start, end = sched.review_window(date(2026, 10, 25), LONDON, now=far, delay_minutes=15)
    assert end - start == timedelta(hours=25)


def test_the_window_never_ends_after_now_minus_the_delay() -> None:
    now = datetime(2026, 12, 16, 0, 5, tzinfo=UTC)
    _start, end = sched.review_window(date(2026, 12, 15), ZoneInfo("UTC"), now=now, delay_minutes=15)
    assert end == now - timedelta(minutes=15)


def test_the_fire_date_and_the_reviewed_date_are_named_apart() -> None:
    from app.config import Preferences

    prefs = Preferences()
    plan = prefs.hunting.model_copy(update={"schedule": prefs.hunting.schedule.model_copy(update={
        "timezone": "Europe/London", "local_time": "06:00"})})
    prefs = prefs.model_copy(update={"hunting": plan})
    now = datetime(2026, 3, 30, 5, 30, tzinfo=UTC)  # 06:30 BST on the day after the change
    due = sched.due_fire_dates(prefs, now=now, enabled_at=datetime(2026, 3, 28, tzinfo=UTC))
    assert due[0] == date(2026, 3, 30)
    reviewed = due[0] - timedelta(days=1)
    start, end = sched.review_window(reviewed, LONDON, now=now, delay_minutes=15)
    assert reviewed == date(2026, 3, 29) and end - start == timedelta(hours=23)


def test_a_half_hour_zone_fires_on_its_local_clock() -> None:
    kolkata = ZoneInfo("Asia/Kolkata")
    fire = sched.local_instant(date(2026, 12, 16), time(6, 0), kolkata)
    assert fire == datetime(2026, 12, 16, 0, 30, tzinfo=UTC)
