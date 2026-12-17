"""Round 19 EVT: the explorer's rows, merge, paging and cursor (EVT SPEC 4.3, 4.4, 4.6).

Three sources with shared timestamps page to the end with no duplicate and no gap in both
orders; an event later inside the boundary millisecond is still read; keys that no longer
fit the cursor page past the millisecond and say so; a source failing after the first
page leaves the paging; the cursor is signed, bound and expires; 2,000 rows at most;
partial, timeout, refused and skipped sources; compact rows; rings; Live."""

from __future__ import annotations

import asyncio
import contextlib
import json
import random

import pytest

from app.engine import log_explore as lx
from app.engine.demo_elastic import DemoElasticSource
from tests.explore_support import (
    BASE_MS,
    Recording,
    StatusError,
    doc,
    iso,
    native_target,
    page_all,
    ring_event,
    ring_target,
    run,
    state,
)

FRM, TO = BASE_MS - 3_600_000, BASE_MS + 3_600_000


def _three_sources(seed: int = 7) -> tuple[list[lx.ExploreTarget], set[tuple[str, str]]]:
    rng = random.Random(seed)
    stamps = [BASE_MS + rng.randrange(-1_800_000, 1_800_000) for _ in range(25)]
    targets, keys = [], set()
    for order, sid in enumerate(("a", "b", "c")):
        client = Recording()
        for i in range(90):
            index = f"{sid}-2026.12.{10 + i % 3}"
            doc_id = f"{sid}{i}"
            client.add_log(index, doc(rng.choice(stamps)), doc_id=doc_id)
            keys.add((sid, doc_id))
        targets.append(native_target(sid, client, order=order))
    return targets, keys


@pytest.mark.parametrize("sort", ["desc", "asc"])
async def test_three_sources_with_shared_timestamps_page_with_no_duplicate_and_no_gap(sort: str) -> None:
    targets, keys = _three_sources()
    pages = await page_all(targets, frm=FRM, to=TO, size=37, sort=sort)
    rows = [row for page in pages for row in page["rows"]]
    seen = [(row["source_id"], row["id"]) for row in rows]
    assert len(seen) == len(set(seen)) == len(keys) == 270
    assert set(seen) == keys
    stamps = [row["ts_ms"] for row in rows]
    assert stamps == sorted(stamps, reverse=(sort == "desc"))
    assert [p["first"] for p in pages][:3] == [1, 38, 75]
    assert pages[-1]["last"] == 270 and not pages[-1]["more"]
    assert all(p["total"] == {"count": 270, "relation": "eq"} for p in pages)


async def test_an_event_later_inside_the_boundary_millisecond_is_not_lost() -> None:
    client = Recording()
    client.add_log("a-1", {**doc(0), "@timestamp": "2026-12-12T09:30:00.123456Z"}, doc_id="early")
    client.add_log("a-1", {**doc(0), "@timestamp": "2026-12-12T09:30:00.123789Z"}, doc_id="late")
    target = native_target("a", client)
    frm, to = 1_797_066_000_000, 1_797_070_000_000
    pages = await page_all([target], frm=frm, to=to, size=1)
    assert [row["id"] for page in pages for row in page["rows"]] == ["late", "early"]
    paging = [b for b in client.bodies if b.get("size") == 1 and len(client.bodies) > 1]
    second = paging[1]["query"]["bool"]["filter"]
    boundary = [c for c in second if "range" in c and c["range"]["@timestamp"].get("lt") is not None]
    assert boundary and boundary[0]["range"]["@timestamp"]["lt"] == 1_797_067_800_124  # b + 1
    assert paging[1]["query"]["bool"]["must_not"] == [
        {"bool": {"filter": [{"term": {"_index": "a-1"}}, {"ids": {"values": ["late"]}}]}}]


async def test_keys_that_do_not_fit_page_past_the_millisecond(monkeypatch) -> None:
    monkeypatch.setattr(lx, "CURSOR_MAX_CHARS", 700)
    client = Recording()
    for i in range(30):
        client.add_log("a-1", doc(BASE_MS), doc_id=f"same-{i:02d}")
    client.add_log("a-1", doc(BASE_MS - 10), doc_id="older")
    pages = await page_all([native_target("a", client)], frm=FRM, to=TO, size=10)
    assert all(len(p["cursor"]) <= 700 for p in pages if p["cursor"])
    assert any(p["position_approximate"] for p in pages)
    ids = [row["id"] for page in pages for row in page["rows"]]
    assert "older" in ids and len(ids) < 31  # the rest of the boundary millisecond was skipped


async def test_a_source_failing_after_the_first_page_is_left_out() -> None:
    targets, _keys = _three_sources()
    failing = targets[1]

    def fail_second(n: int, body: dict) -> BaseException | None:
        return RuntimeError("shard down") if n >= 2 and "sort" in body else None

    async with failing.opener() as conn:
        conn._es.fail_on = fail_second
    pages = await page_all(targets, frm=FRM, to=TO, size=50)
    second = pages[1]
    status = next(s for s in second["sources"] if s["source_id"] == "b")
    assert status["ok"] is False and status["error"] == "error" and status["left_out_after"] == 50
    assert second["partial"] is True
    for page in pages[2:]:
        later = next(s for s in page["sources"] if s["source_id"] == "b")
        assert later["left_out_after"] == 50 and later["returned"] == 0
    rows = [row for page in pages for row in page["rows"]]
    stamps = [row["ts_ms"] for row in rows]
    assert stamps == sorted(stamps, reverse=True)
    assert all(row["source_id"] != "b" for page in pages[1:] for row in page["rows"])


def test_the_cursor_is_signed_and_expires() -> None:
    payload = {"v": 1, "sub": "s", "iat": 1_000}
    encoded = lx.encode_cursor(payload, b"key")
    assert lx.decode_cursor(encoded, b"key", now_s=1_000 + 60)["sub"] == "s"
    with pytest.raises(lx.ExploreError) as tampered:
        lx.decode_cursor(encoded[:-2] + ("AA" if not encoded.endswith("AA") else "BB"), b"key", now_s=1_060)
    assert tampered.value.extra == {"reason": "mismatch"} and tampered.value.status == 400
    with pytest.raises(lx.ExploreError) as other_key:
        lx.decode_cursor(encoded, b"other", now_s=1_060)
    assert other_key.value.extra == {"reason": "mismatch"}
    with pytest.raises(lx.ExploreError) as old:
        lx.decode_cursor(encoded, b"key", now_s=1_000 + lx.CURSOR_TTL_S + 1)
    assert old.value.extra == {"reason": "expired"}
    assert old.value.message == "This page is older than a day. Search again."
    with pytest.raises(lx.ExploreError):
        lx.decode_cursor("not-a-cursor", b"key")


async def test_rows_stop_at_two_thousand_and_the_cursor_stays_small() -> None:
    source = DemoElasticSource(1337)
    target = lx.ExploreTarget(source.source_id, source.display_name, "native", source_type="elasticsearch",
                              opener=_static(source.connector))
    now = lx.server_now_ms()
    pages = await page_all([target], frm=now - 14 * 86_400_000, to=now, size=200)
    assert len(pages) == 10
    assert pages[-1]["last"] == 2_000 and pages[-1]["more"] is False
    assert all(len(p["cursor"]) <= lx.CURSOR_MAX_CHARS for p in pages if p["cursor"])
    ids = [(r["index"], r["id"]) for p in pages for r in p["rows"]]
    assert len(ids) == len(set(ids)) == 2_000


def _static(conn):
    @contextlib.asynccontextmanager
    async def _open():
        yield conn

    return _open


async def test_compact_rows_and_their_size_on_the_demo_corpus() -> None:
    source = DemoElasticSource(1337)
    target = lx.ExploreTarget(source.source_id, source.display_name, "native", source_type="elasticsearch",
                              opener=_static(source.connector))
    now = lx.server_now_ms()
    result = await run([target], frm=now - 86_400_000, to=now, call=lambda req: lx.search(
        req, sort="desc", size=200, columns=["network.transport"], cursor=None, since_ms=None,
        cursor_base={"v": 1}, signing_key=b"k"))
    rows = result["rows"]
    assert len(rows) == 200
    assert all("_raw" not in row and row["role"] in ("events", "alerts") for row in rows)
    assert all(row["feed_id"] in ("ecs-logs", "ecs-alerts") and row["feed_label"] for row in rows)
    # Round 20 (LOGS SPEC 4.8): every row names its kind; the Demo ECS feeds are both declared.
    assert all(row["record_kind"] == ("alert" if row["role"] == "alerts" else "event") for row in rows)
    assert all(None not in row.values() for row in rows)
    size = len(json.dumps(rows))
    assert size <= 120_000 and size / len(rows) <= 600
    assert any("fields" in row and row["fields"]["network.transport"] for row in rows)
    assert set(rows[0]) <= {"id", "index", "ts", "ts_ms", "source_id", "source_name", "role", "record_kind",
                            "feed_id", "feed_label",
                            "level", "severity", "rule", "rule_kind", "source_ip", "dest_ip", "dest_port", "user",
                            "host", "action", "outcome", "message", "matched_as", "fields"}


async def test_rule_kind_names_where_the_rule_came_from() -> None:
    """EVT review R7: an event's module (the default rule field) is not a detection rule."""
    source = DemoElasticSource(1337)
    target = lx.ExploreTarget(source.source_id, source.display_name, "native", source_type="elasticsearch",
                              opener=_static(source.connector))
    now = lx.server_now_ms()

    async def go(q: str) -> list[dict]:
        result = await run([target], q, frm=now - 14 * 86_400_000, to=now, call=lambda req: lx.search(
            req, sort="desc", size=100, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1},
            signing_key=b"k"))
        return result["rows"]

    alerts = await go("@role:alerts")
    assert alerts and all(row["rule_kind"] == "name" for row in alerts)
    # The module behind a rule name is not a rule identity (review DEMO-8).
    assert all("rule_id" not in row for row in alerts)
    events = await go("@role:events AND NOT rule.name:*")
    assert events and all(row.get("rule_kind") in (None, "module") for row in events)
    assert any(row.get("rule_kind") == "module" for row in events)
    ring = await run([ring_target("p", [ring_event("e1", BASE_MS)])], frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="desc", size=5, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    assert all(row.get("rule_kind") != "module" for row in ring["rows"])


async def test_a_row_showing_a_rule_name_carries_the_rule_identity() -> None:
    """Round 19 review DEMO-8: a row shows the event's own rule name, and ``rule_id``
    carries the identity cases and the rule sheet count by, so its rule link opens the
    rule the case was opened for."""
    from app.models import RawEvent

    named = RawEvent(id="n1", index="ring", source={"@timestamp": iso(BASE_MS)}, timestamp_millis=BASE_MS,
                     rule="LP-ES-RISK-1001", rule_name="Phishing then account takeover")
    same = RawEvent(id="n2", index="ring", source={"@timestamp": iso(BASE_MS + 1)}, timestamp_millis=BASE_MS + 1,
                    rule="Brute force", rule_name="Brute force")
    plain = RawEvent(id="n3", index="ring", source={"@timestamp": iso(BASE_MS + 2)}, timestamp_millis=BASE_MS + 2,
                     rule="LP-ES-AUTH-2001")
    result = await run([ring_target("p", [named, same, plain])], frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="asc", size=5, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    rows = {row["id"]: row for row in result["rows"]}
    assert (rows["n1"]["rule"], rows["n1"]["rule_kind"], rows["n1"]["rule_id"]) == (
        "Phishing then account takeover", "name", "LP-ES-RISK-1001")
    assert rows["n2"]["rule"] == "Brute force" and "rule_id" not in rows["n2"]
    assert (rows["n3"]["rule"], rows["n3"]["rule_kind"]) == ("LP-ES-AUTH-2001", "field") and "rule_id" not in rows["n3"]


async def test_matched_as_only_with_one_entity_term() -> None:
    source = DemoElasticSource(1337)
    target = lx.ExploreTarget(source.source_id, source.display_name, "native", source_type="elasticsearch",
                              opener=_static(source.connector))
    now = lx.server_now_ms()

    async def go(q: str) -> dict:
        return await run([target], q, frm=now - 14 * 86_400_000, to=now, call=lambda req: lx.search(
            req, sort="desc", size=50, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1},
            signing_key=b"k"))

    with_entity = await go("@ip:192.0.2.200")
    assert with_entity["rows"] and all(row["matched_as"] for row in with_entity["rows"])
    assert "Source" in with_entity["rows"][0]["matched_as"]
    plain = await go("source.ip:192.0.2.200")
    assert all("matched_as" not in row for row in plain["rows"])


async def test_timeout_and_refused_sources_make_the_result_partial() -> None:
    slow, refused, fine = Recording(), Recording(), Recording()
    for client, sid in ((slow, "s"), (refused, "r"), (fine, "f")):
        client.add_log(f"{sid}-1", doc(BASE_MS), doc_id=f"{sid}1")
    slow.delay_s = 2.0
    refused.fail_on = lambda n, body: StatusError(400, "search_phase_execution_exception: [wildcard] queries "
                                                       "cannot be executed when 'search.allow_expensive_queries' "
                                                       "is set to false.") if "sort" in body else None
    targets = [native_target("s", slow, order=0), native_target("r", refused, order=1),
               native_target("f", fine, order=2)]
    result = await run(targets, "message:event*", frm=FRM, to=TO, timeout_s=0.6, call=lambda req: lx.search(
        req, sort="desc", size=10, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    by_id = {s["source_id"]: s for s in result["sources"]}
    assert by_id["s"]["error"] == "timeout" and by_id["r"]["error"] == "refused" and by_id["f"]["ok"] is True
    assert result["partial"] is True and result["total"]["relation"] == "gte"
    assert [row["id"] for row in result["rows"]] == ["f1"]
    assert lx.REFUSED_SENTENCE == "This source does not allow patterns, so it was not searched with this query."


async def test_skipped_sources_are_not_read() -> None:
    a, b = Recording(), Recording()
    a.add_log("a-1", doc(BASE_MS), doc_id="a1")
    b.add_log("b-1", doc(BASE_MS, user={"name": "bob"}), doc_id="b1")
    targets = [native_target("a", a, order=0), native_target("b", b, order=1)]
    result = await run(targets, "user.name:bob", frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="desc", size=10, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    status = {s["source_id"]: s for s in result["sources"]}
    assert status["a"]["skipped"] is True and status["a"]["skipped_reason"] == '"user.name" is not in this source.'
    assert not any("sort" in body for body in a.bodies)
    assert [row["id"] for row in result["rows"]] == ["b1"]
    warnings = result["query"]["issues"]
    assert [w["code"] for w in warnings] == ["field_absent"] and warnings[0]["source_ids"] == ["a"]
    other = await run(targets, "@source:B", frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="desc", size=10, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    assert {s["source_id"]: s["skipped_reason"] for s in other["sources"]} == {
        "a": "The query names other sources.", "b": None}


async def test_a_push_ring_is_filtered_before_projection() -> None:
    events = [ring_event(f"e{i}", BASE_MS + i * 1_000, user="alice" if i % 2 else "bob", message=f"m{i}")
              for i in range(10)]
    target = ring_target("p", events)
    result = await run([target], "user:alice", frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="desc", size=3, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    assert [row["id"] for row in result["rows"]] == ["e9", "e7", "e5"]
    assert result["total"] == {"count": 5, "relation": "gte"}
    assert "index" not in result["rows"][0]
    assert [w["code"] for w in result["query"]["issues"]] == ["python_match"]


async def _ring_ids(targets: list[lx.ExploreTarget], q: str) -> tuple[list[str], dict[str, dict]]:
    result = await run(targets, q, frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="asc", size=50, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    return [row["id"] for row in result["rows"]], {s["source_id"]: s for s in result["sources"]}


async def test_entity_keywords_are_matched_per_row_on_a_push_ring() -> None:
    """Round 19 review DEMO-1: a ring has no entity clauses, so an entity keyword is
    decided per row in Python (``event_entity_roles``), never refused at compile."""
    events = [ring_event("e1", BASE_MS, user="alice", src_ip="10.0.0.5"),
              ring_event("e2", BASE_MS + 1_000, user="bob", src_ip="10.0.0.6"),
              ring_event("e3", BASE_MS + 2_000, user="alice", src_ip="10.0.0.7")]
    target = ring_target("p", events)
    ids, status = await _ring_ids([target], "@user:alice")
    assert ids == ["e1", "e3"]
    assert status["p"]["skipped"] is False and status["p"]["skipped_reason"] is None
    ids, _ = await _ring_ids([target], '@ip:"10.0.0.5"')
    assert ids == ["e1"]
    ids, _ = await _ring_ids([target], "NOT @user:alice")
    assert ids == ["e2"]
    ids, _ = await _ring_ids([target], '@user:alice AND @ip:"10.0.0.7"')
    assert ids == ["e3"]
    result = await run([target], "@user:alice", frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="asc", size=5, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1}, signing_key=b"k"))
    notes = [i for i in result["query"]["issues"] if i["code"] == "python_match"]
    assert len(notes) == 1 and notes[0]["source_ids"] == ["p"]


async def test_role_is_matched_per_row_on_a_push_ring() -> None:
    """Round 19 review DEMO-9: ``@role`` on a ring follows each row's role (its push
    role, else its index role), as the histogram's Role split counts it."""
    events = [ring_event("e1", BASE_MS), ring_event("e2", BASE_MS + 1_000), ring_event("e3", BASE_MS + 2_000)]
    events[0].index_role = "alerts"
    events[1].index_role = "alerts"
    plain = ring_target("p", events)
    ids, status = await _ring_ids([plain], "@role:alerts")
    assert ids == ["e1", "e2"] and status["p"]["skipped"] is False
    ids, _ = await _ring_ids([plain], "@role:events")
    assert ids == ["e3"]
    ids, _ = await _ring_ids([plain], "NOT @role:alerts")
    assert ids == ["e3"]
    alerts = ring_target("q", [ring_event("a1", BASE_MS), ring_event("a2", BASE_MS + 1_000)], push_role="alerts")
    ids, _ = await _ring_ids([alerts], "@role:alerts")
    assert ids == ["a1", "a2"]
    ids, _ = await _ring_ids([alerts], "@role:events")
    assert ids == []
    histogram = await run([plain], "", frm=FRM, to=TO, call=lambda req: lx.histogram(req, split="role", zone="UTC"))
    # Round 20 review CX-6: e3 declares no role, so the Kind split counts it as undeclared (its
    # row's record_kind), not as an event; ``@role:events`` still matches it (a known limitation).
    split = {key: sum(b["counts"][key] for b in histogram["buckets"]) for key in ("alerts", "events", "undeclared")}
    assert split == {"alerts": 2, "events": 0, "undeclared": 1}


async def test_the_python_match_note_names_only_the_rings_read() -> None:
    """EVT review R10: a ring source the query skips is not "searched in Agentic SOC"."""
    rings = [ring_target("p", [ring_event("e1", BASE_MS, user="alice")], order=0),
             ring_target("q", [ring_event("e2", BASE_MS, user="bob")], order=1)]

    async def notes(q: str) -> list[dict]:
        result = await run(rings, q, frm=FRM, to=TO, call=lambda req: lx.search(
            req, sort="desc", size=5, columns=[], cursor=None, since_ms=None, cursor_base={"v": 1},
            signing_key=b"k"))
        return [i for i in result["query"]["issues"] if i["code"] == "python_match"]

    both = await notes("user:alice")
    assert len(both) == 1 and both[0]["source_ids"] == ["p", "q"]
    one = await notes('@source:"p" AND user:alice')
    assert len(one) == 1 and one[0]["source_ids"] == ["p"] and "Q" not in one[0]["message"]
    client = Recording()
    client.add_log("n-1", doc(BASE_MS), doc_id="n1")
    none = await run([native_target("n", client), *rings], '@source:"n"', frm=FRM, to=TO,
                     call=lambda req: lx.search(req, sort="desc", size=5, columns=[], cursor=None, since_ms=None,
                                                cursor_base={"v": 1}, signing_key=b"k"))
    assert [i for i in none["query"]["issues"] if i["code"] == "python_match"] == []


async def test_since_returns_only_newer_rows_and_newer() -> None:
    client = Recording()
    for i in range(6):
        client.add_log("a-1", doc(BASE_MS + i * 60_000), doc_id=f"r{i}")
    result = await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.search(
        req, sort="desc", size=200, columns=[], cursor=None, since_ms=BASE_MS + 3 * 60_000, cursor_base={"v": 1},
        signing_key=b"k"))
    assert [row["id"] for row in result["rows"]] == ["r5", "r4", "r3"]
    assert result["newer"] == {"count": 3, "relation": "eq"} and result["cursor"] is None and not result["more"]


async def test_window_resolution_and_bounds() -> None:
    window = lx.resolve_window("now-1h", "now", 1_797_000_000_000)
    assert (window.from_ms, window.to_ms, window.now_ms) == (1_796_996_400_000, 1_797_000_000_000,
                                                             1_797_000_000_000)
    with pytest.raises(lx.ExploreError) as bad:
        lx.resolve_window("now", "now-1h", None)
    assert bad.value.code == "logs_window_invalid"
    with pytest.raises(lx.ExploreError) as wide:
        lx.resolve_window("now-91d", "now", None)
    assert wide.value.code == "logs_window_too_wide"
    future = lx.resolve_window("now-1h", "now", lx.server_now_ms() + 10_000_000)
    assert future.now_ms <= lx.server_now_ms()
    assert lx.body_timeout(8.0) == "7500ms" and lx.body_timeout(0.5) == "250ms"
    assert lx.clamp_timeout(99, "search") == 30.0 and lx.clamp_timeout(None, "values") == 5.0


async def test_no_source_is_503() -> None:
    with pytest.raises(lx.ExploreError) as none:
        await run([], frm=FRM, to=TO, call=lambda req: req)
    assert none.value.status == 503 and none.value.code == "logs_no_sources"


async def test_a_query_error_reads_nothing() -> None:
    client = Recording()
    client.add_log("a-1", doc(BASE_MS), doc_id="a1")
    with pytest.raises(lx.ExploreError) as invalid:
        await run([native_target("a", client)], "nope.field:x", frm=FRM, to=TO, call=lambda req: req)
    assert invalid.value.code == "logs_query_invalid"
    assert invalid.value.extra["issues"][0]["code"] == "unknown_field"
    assert client.bodies == []
    _ = state, asyncio
