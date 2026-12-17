"""Round 19 EVT: the volume histogram (EVT SPEC 4.7).

The interval table, zero fill, the level split summing to the total and to the search
total, the role split on the in-memory client with non-zero alerts and events (no
``_index`` inside a ``filters`` bucket), the matched-as split and its 400, a calendar
day in Europe/London across a daylight-saving change, first and last seen."""

from __future__ import annotations

import contextlib
from datetime import UTC, datetime

import pytest

from app.engine import log_explore as lx
from app.engine.demo_elastic import DemoElasticSource
from tests.explore_support import (
    BASE_MS,
    Recording,
    doc,
    native_target,
    ring_event,
    ring_target,
    run,
)

HOUR = 3_600_000
DAY = 86_400_000


def _static(conn):
    @contextlib.asynccontextmanager
    async def _open():
        yield conn

    return _open


def _demo_target(source: DemoElasticSource) -> lx.ExploreTarget:
    return lx.ExploreTarget(source.source_id, source.display_name, "native", source_type="elasticsearch",
                            opener=_static(source.connector))


@pytest.mark.parametrize("span_ms, interval", [
    (15 * 60_000, "10s"), (HOUR, "1m"), (24 * HOUR, "15m"), (7 * DAY, "2h"), (14 * DAY, "3h"), (90 * DAY, "1d"),
])
def test_the_interval_table(span_ms: int, interval: str) -> None:
    start = 1_797_000_000_000
    window = lx.Window(start, start + span_ms, start + span_ms)
    name, ms, _unit = lx.choose_interval(window)
    assert name == interval
    starts = lx.bucket_starts(window, ms, _unit, "UTC")
    assert len(starts) <= 120 and starts[0] <= start and starts[-1] <= start + span_ms


async def test_zero_fill_level_split_and_first_last() -> None:
    client = Recording()
    client.add_log("a-1", doc(BASE_MS + 5 * 60_000, severity=90), doc_id="crit")
    client.add_log("a-1", doc(BASE_MS + 20 * 60_000, severity=2), doc_id="info")
    client.add_log("a-1", {**doc(BASE_MS + 30 * 60_000), "event": {"outcome": "success"}}, doc_id="missing")
    frm, to = BASE_MS, BASE_MS + HOUR
    result = await run([native_target("a", client)], frm=frm, to=to, call=lambda req: lx.histogram(
        req, split="level", zone="UTC"))
    assert result["interval"] == "1m" and len(result["buckets"]) == 61
    assert [s["key"] for s in result["series"]] == ["info", "low", "medium", "high", "critical"]
    counts = {k: sum(b["counts"][k] for b in result["buckets"]) for k in ("info", "critical", "low")}
    assert counts == {"info": 2, "critical": 1, "low": 0}
    assert result["total"] == {"count": 3, "relation": "eq"}
    assert result["first_ms"] == BASE_MS + 5 * 60_000 and result["last_ms"] == BASE_MS + 30 * 60_000
    assert all(sum(b["counts"].values()) == 0 for b in result["buckets"][:5])


async def test_on_the_demo_the_level_split_matches_search_and_the_role_split_is_not_zero() -> None:
    source = DemoElasticSource(1337)
    target = _demo_target(source)
    now = lx.server_now_ms()
    frm = now - 14 * DAY

    async def level(req):
        return await lx.histogram(req, split="level", zone="UTC")

    levels = await run([target], frm=frm, to=now, call=level)
    search = await run([target], "@level>=low", frm=frm, to=now, call=lambda req: lx.search(
        req, sort="desc", size=1, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    above_info = sum(sum(v for k, v in b["counts"].items() if k != "info") for b in levels["buckets"])
    assert above_info == search["total"]["count"] < 10_000
    assert levels["total"]["count"] == source.count_since(frm)
    roles = await run([target], frm=frm, to=now, call=lambda req: lx.histogram(req, split="role", zone="UTC"))
    by_role = {k: sum(b["counts"][k] for b in roles["buckets"]) for k in ("alerts", "events")}
    assert by_role["alerts"] == 42 and by_role["events"] == source.count_since(frm) - 42


async def test_the_role_split_requests_carry_the_index_list_in_the_query() -> None:
    client = Recording()
    client.add_log("logs-alerts-1", doc(BASE_MS + 60_000), doc_id="a1")
    client.add_log("logs-events-1", doc(BASE_MS + 120_000), doc_id="e1")
    client.add_log("logs-events-1", doc(BASE_MS + 180_000), doc_id="e2")
    target = native_target("logs", client, config={"index_patterns": [
        {"id": "det", "pattern": "logs-alerts-*", "role": "alerts"},
        {"id": "all", "pattern": "logs-*", "role": "events"}]})
    result = await run([target], frm=BASE_MS, to=BASE_MS + HOUR, call=lambda req: lx.histogram(
        req, split="role", zone="UTC"))
    totals = {k: sum(b["counts"][k] for b in result["buckets"]) for k in ("alerts", "events")}
    assert totals == {"alerts": 1, "events": 2}
    role_bodies = [b for b in client.bodies if "aggs" in b and "t" in b["aggs"]]
    assert len(role_bodies) == 2
    for body in role_bodies:
        assert any("terms" in c and "_index" in c["terms"] for c in body["query"]["bool"]["filter"])
        assert "split" not in body["aggs"]
    assert '"_index"' not in str([b["aggs"] for b in client.bodies if "aggs" in b])


async def test_the_kind_split_counts_a_source_without_feeds_as_undeclared() -> None:
    """Round 20 review CX-6 (R20-D4): an Elasticsearch source without feeds declares no role, so
    the Kind split (wire value ``role``) puts its records under ``undeclared``, as each row's
    ``record_kind`` reads, never under ``events``."""
    client = Recording()
    client.add_log("plain-1", doc(BASE_MS + 60_000), doc_id="p1")
    client.add_log("plain-1", doc(BASE_MS + 120_000), doc_id="p2")
    target = native_target("plain", client)
    result = await run([target], frm=BASE_MS, to=BASE_MS + HOUR, call=lambda req: lx.histogram(
        req, split="role", zone="UTC"))
    assert [(s["key"], s["label"]) for s in result["series"]] == [
        ("events", "Events"), ("alerts", "Alerts"), ("undeclared", "Undeclared")]
    totals = {k: sum(b["counts"][k] for b in result["buckets"]) for k in ("alerts", "events", "undeclared")}
    assert totals == {"alerts": 0, "events": 0, "undeclared": 2}
    assert result["total"] == {"count": 2, "relation": "eq"}
    rows = (await run([target], frm=BASE_MS, to=BASE_MS + HOUR, call=lambda req: lx.search(
        req, sort="desc", size=5, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1},
        signing_key=b"k")))["rows"]
    assert {row["record_kind"] for row in rows} == {"undeclared"}


async def test_the_kind_split_files_an_index_whose_feed_names_no_role_as_undeclared() -> None:
    """Review CX-6: with feeds, an index whose feed entry names no role is undeclared, as its
    rows' ``record_kind`` reads; an explicit events feed stays events; the split adds up to the
    search's total."""
    client = Recording()
    client.add_log("mix-alerts-1", doc(BASE_MS + 60_000), doc_id="a1")
    client.add_log("mix-events-1", doc(BASE_MS + 120_000), doc_id="e1")
    client.add_log("mix-fw-1", doc(BASE_MS + 180_000), doc_id="f1")
    client.add_log("mix-fw-1", doc(BASE_MS + 240_000), doc_id="f2")
    target = native_target("mix", client, config={"index_patterns": [
        {"id": "det", "pattern": "mix-alerts-*", "role": "alerts"},
        {"id": "ev", "pattern": "mix-events-*", "role": "events"},
        {"id": "fw", "pattern": "mix-fw-*"}]})
    result = await run([target], frm=BASE_MS, to=BASE_MS + HOUR, call=lambda req: lx.histogram(
        req, split="role", zone="UTC"))
    totals = {k: sum(b["counts"][k] for b in result["buckets"]) for k in ("alerts", "events", "undeclared")}
    assert totals == {"alerts": 1, "events": 1, "undeclared": 2}
    search = await run([target], frm=BASE_MS, to=BASE_MS + HOUR, call=lambda req: lx.search(
        req, sort="desc", size=10, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1},
        signing_key=b"k"))
    kinds = sorted(row["record_kind"] for row in search["rows"])
    assert kinds == ["alert", "event", "undeclared", "undeclared"]
    assert result["total"]["count"] == search["total"]["count"] == 4


async def test_the_matched_as_split_needs_one_entity_term() -> None:
    source = DemoElasticSource(1337)
    target = _demo_target(source)
    now = lx.server_now_ms()
    result = await run([target], "@ip:192.0.2.200", frm=now - 14 * DAY, to=now, call=lambda req: lx.histogram(
        req, split="matched_as", zone="UTC"))
    labels = {s["key"]: s["label"] for s in result["series"]}
    assert labels.get("source") == "Source" and "related_only" not in labels
    assert result["total"]["count"] == 81
    with pytest.raises(lx.ExploreError) as no_entity:
        await run([target], "user.name:x", frm=now - DAY, to=now, call=lambda req: lx.histogram(
            req, split="matched_as", zone="UTC"))
    assert no_entity.value.code == "logs_split_unavailable"
    assert no_entity.value.message == "Matched as needs exactly one entity condition, such as @ip:10.0.0.1."


async def test_a_calendar_day_in_london_across_the_clock_change() -> None:
    # 2026-10-25 is the last Sunday of October: London moves from UTC+1 to UTC.
    start = int(datetime(2026, 10, 1, tzinfo=UTC).timestamp() * 1000)
    end = int(datetime(2026, 12, 20, tzinfo=UTC).timestamp() * 1000)
    window = lx.Window(start, end, end)
    name, _ms, unit = lx.choose_interval(window, "Europe/London")
    assert name == "1d" and unit == "day"
    starts = lx.bucket_starts(window, 86_400_000, unit, "Europe/London")
    gaps = {b - a for a, b in zip(starts, starts[1:])}
    assert gaps == {86_400_000, 90_000_000}  # one 25-hour day
    before = datetime.fromtimestamp(starts[1] / 1000, tz=UTC)
    assert before.hour == 23  # local midnight in summer time is 23:00 UTC
    events = [ring_event("x", int(datetime(2026, 10, 25, 23, 30, tzinfo=UTC).timestamp() * 1000))]
    result = await run([ring_target("r", events)], frm=start, to=end, call=lambda req: lx.histogram(
        req, split="source", zone="Europe/London"))
    assert result["calendar"] is True
    hit = [b for b in result["buckets"] if b["counts"]["r"]]
    # 23:30 UTC on 25 October is still 25 October in London, the 25-hour day that began
    # at 23:00 UTC on the 24th (local midnight in summer time).
    assert len(hit) == 1
    assert hit[0]["start_ms"] == int(datetime(2026, 10, 24, 23, tzinfo=UTC).timestamp() * 1000)
    following = result["buckets"][result["buckets"].index(hit[0]) + 1]["start_ms"]
    assert following - hit[0]["start_ms"] == 90_000_000
