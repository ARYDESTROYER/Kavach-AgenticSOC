"""Round 19 EVR (D16, C16, C41): bounded case members and hourly attach history.

A case keeps the newest 1,000 member keys, ids and event times and counts every distinct member; a
window re-read of an evicted key is never counted again; a late event newer than the newest evicted
one still attaches; the history keeps one attach entry per hour, at most 168 plus one rollup. Pure."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from app.constants import CASE_ATTACH_HOURS_MAX, CASE_MEMBER_KEYS_MAX, EntityType, SourceSurface
from app.engine.case_members import (
    append_attach_history,
    apply_members,
    case_member_count,
    merge_members,
)
from app.engine.correlation import cluster_from_events
from app.models import Case, Entity, RawEvent

BASE = 1_765_000_000_000


def _batch(start: int, n: int, *, index: str = "logs-a") -> list[RawEvent]:
    return [
        RawEvent(id=f"e{start + i}", index=index, timestamp_millis=BASE + (start + i) * 1000,
                 ip="10.0.0.1", rule="r", index_role="events", role_declared=True)
        for i in range(n)
    ]


def _case() -> Case:
    return Case(case_id="c1", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value="10.0.0.1"))


def test_100000_events_over_400_merges_keep_1000_and_count_all() -> None:
    case = _case()
    for merge_index in range(400):
        batch = _batch(merge_index * 250, 250)
        cluster = cluster_from_events(EntityType.IP, "10.0.0.1", batch)
        apply_members(case, merge_members(case, cluster))
    assert case.member_count == 100_000
    assert len(case.member_event_keys) == CASE_MEMBER_KEYS_MAX
    assert len(case.member_event_ids) == CASE_MEMBER_KEYS_MAX
    assert len(case.member_event_millis) == CASE_MEMBER_KEYS_MAX
    # The newest are kept, in order, with their times parallel to the keys.
    assert case.member_event_ids[-1] == "e99999" and case.member_event_ids[0] == "e99000"
    assert case.member_event_millis[0] == BASE + 99_000 * 1000
    assert case.member_floor_millis == BASE + 98_999 * 1000


def test_a_window_reread_of_evicted_keys_is_not_counted_again() -> None:
    case = _case()
    apply_members(case, merge_members(case, cluster_from_events(EntityType.IP, "10.0.0.1", _batch(0, 1500))))
    assert case.member_count == 1500 and len(case.member_event_keys) == 1000
    reread = cluster_from_events(EntityType.IP, "10.0.0.1", _batch(0, 1500))
    merge = merge_members(case, reread)
    assert merge.added == 0 and merge.count == 1500


def test_a_late_event_newer_than_the_newest_evicted_still_attaches() -> None:
    """C41: the floor is the newest EVICTED time, so a late event between it and the retained
    window is still new."""
    case = _case()
    apply_members(case, merge_members(case, cluster_from_events(EntityType.IP, "10.0.0.1", _batch(0, 1500))))
    floor = case.member_floor_millis
    late = RawEvent(id="late", index="logs-a", timestamp_millis=floor + 1, ip="10.0.0.1", rule="r")
    old = RawEvent(id="old", index="logs-a", timestamp_millis=floor - 1, ip="10.0.0.1", rule="r")
    merge = merge_members(case, cluster_from_events(EntityType.IP, "10.0.0.1", [late, old]))
    assert merge.added == 1 and merge.count == 1501
    assert late.event_key() in merge.keys and old.event_key() not in merge.keys


def test_legacy_cases_count_their_retained_list() -> None:
    legacy = Case.model_validate({
        "case_id": "c", "cluster_signature": "s", "source_surface": "automated_scan",
        "entity": {"type": "ip", "value": "10.0.0.1"}, "member_event_ids": ["a", "b", "c"],
    })
    assert legacy.member_count == 3 and case_member_count(legacy) == 3
    # A legacy case without keys compares by id.
    merge = merge_members(legacy, cluster_from_events(EntityType.IP, "10.0.0.1", [
        RawEvent(id="a", index="logs-a", ip="10.0.0.1"), RawEvent(id="d", index="logs-a", ip="10.0.0.1"),
    ]))
    assert merge.added == 1 and merge.count == 4


def test_the_worst_case_member_json_stays_under_200000_bytes() -> None:
    case = _case()
    keys = [("k" * 70) + f"{i:010d}" for i in range(1000)]  # 80 characters each
    ids = [("i" * 30) + f"{i:010d}" for i in range(1000)]   # 40 characters each
    case.member_event_keys, case.member_event_ids = keys, ids
    case.member_event_millis = [BASE + i for i in range(1000)]
    case.member_count = 10**9
    case.member_floor_millis = BASE
    payload = json.dumps(case.model_dump(mode="json")).encode()
    assert len(payload) <= 200_000


def test_history_after_100000_events_over_30_days_is_bounded() -> None:
    history: list[dict] = [{"event": "created"}]
    start = datetime(2026, 12, 1, tzinfo=timezone.utc)
    per = 100_000 // (30 * 24 * 4)
    for i in range(30 * 24 * 4):  # a tick every 15 minutes for 30 days
        append_attach_history(history, per, (start + timedelta(minutes=15 * i)).isoformat())
    attach = [e for e in history if e.get("event") == "attach"]
    hourly = [e for e in attach if not e.get("rollup")]
    rollups = [e for e in attach if e.get("rollup")]
    assert len(hourly) <= CASE_ATTACH_HOURS_MAX and len(rollups) == 1
    assert sum(e["added_events"] for e in attach) == per * 30 * 24 * 4
    assert history[0] == {"event": "created"}
    assert rollups[0]["first_ts"] == start.isoformat()
    # The hourly entries hold their own first and last times and attach counts.
    assert all(e["attaches"] == 4 for e in hourly[:-1])
    assert hourly[-1]["first_ts"][:13] == hourly[-1]["ts"][:13]
