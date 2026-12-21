"""Round 19 EVR (4.8, C12, C26, C28): the noise counters' role split and routing counters.

The pooled ``ingested`` and ``clustered`` stay byte-identical; a writer that knows the declared roles
adds sparse ``events_ingested``, ``events_clustered`` and ``routing`` maps to the hour and an
``events_ingested_total`` to the source; ``clear_source`` drops one source's sub-blocks; the report
gains ``role_split``, ``alert_reduction`` and ``event_lane``. Offline (in-memory KV, no model)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest

from app.constants import (
    ROUTING_SIGNALS,
    SEVERITY_BANDS,
    CaseStatus,
    EntityType,
    SourceSurface,
    Verdict,
)
from app.engine import noise_counters as EN
from app.engine.ingest import handle_clusters
from app.engine.poller import _role_split_delta
from app.models import Case, CaseRouting, Entity
from app.stores.noise_counters import (
    ROUTING_COUNTER_KEYS,
    NoiseCounterStore,
    _merge_delta,
    _norm_bucket,
)
from tests._evr_helpers import cluster, events, routing_prefs

asyncio_mark = pytest.mark.asyncio

NOW = datetime(2026, 12, 10, 12, 30, 0, tzinfo=timezone.utc)
COMPACT = (",", ":")


def _legacy_delta() -> dict:
    return {"ingested": {"critical": 3, "high": 2, "low": 5}, "clustered": {"high": 1},
            "suppressed": 4, "ignored": 2, "source_id": "s1", "severity_scale_max": 10.0}


def _split_delta() -> dict:
    return {**_legacy_delta(), "events_ingested": {"low": 5, "high": 0},
            "events_clustered": {"low": 1},
            "routing": {"by_signal": {"rule": 1}, "no_signal": 2, "deferred_share": 0}}


# --------------------------------------------------------------------------- #
# The delta a poll writes
# --------------------------------------------------------------------------- #
def test_the_delta_counts_declared_event_records_and_event_clusters_only() -> None:
    declared = events("203.0.113.1", 4, sev=2.0)
    undeclared = events("203.0.113.2", 3, sev=2.0, declared=False, id_prefix="u")
    alerts = events("203.0.113.3", 2, sev=9.0, role="alerts", id_prefix="a")
    clusters = [cluster("203.0.113.1", 4, sev=2.0), cluster("203.0.113.3", 2, sev=9.0, role="alerts")]
    delta = _role_split_delta(declared + undeclared + alerts, clusters, 10.0,
                              {"by_signal": {"rule": 1}, "no_signal": 0})
    assert sum(delta["events_ingested"].values()) == 4
    assert sum(delta["events_clustered"].values()) == 1
    assert delta["routing"] == {"by_signal": {"rule": 1}, "no_signal": 0}
    # Nothing declared: the split is present (it marks the hour) and empty.
    empty = _role_split_delta(undeclared, [], 10.0, None)
    assert empty == {"events_ingested": {}, "events_clustered": {}}


class _Boom:
    @property
    def index_role(self) -> str:
        raise RuntimeError("broken record")


def test_a_broken_delta_fails_open_to_no_split() -> None:
    assert _role_split_delta([_Boom()], [], 10.0, None) == {}


# --------------------------------------------------------------------------- #
# Stored shape: pooled totals byte-identical, the split sparse
# --------------------------------------------------------------------------- #
def test_pooled_totals_are_byte_identical_with_and_without_the_split() -> None:
    legacy = _merge_delta({}, _legacy_delta())
    split = _merge_delta({}, _split_delta())
    for key in ("ingested", "clustered", "suppressed", "ignored"):
        assert json.dumps(split[key]) == json.dumps(legacy[key])
    # A legacy writer's hour carries none of the new keys.
    assert set(legacy) == {"ingested", "clustered", "suppressed", "ignored", "by_source"}
    assert "events_ingested_total" not in legacy["by_source"]["s1"]
    # A stored legacy hour normalises to the same document as before.
    assert _norm_bucket(legacy) == legacy


def test_the_split_is_sparse_and_its_presence_marks_the_hour() -> None:
    split = _merge_delta({}, _split_delta())
    assert split["events_ingested"] == {"low": 5}
    assert split["events_clustered"] == {"low": 1}
    assert split["routing"] == {"by_signal": {"rule": 1}, "no_signal": 2}
    assert split["by_source"]["s1"]["events_ingested_total"] == 5
    marked = _merge_delta({}, {**_legacy_delta(), "events_ingested": {}, "events_clustered": {}})
    assert marked["events_ingested"] == {} and marked["events_clustered"] == {}
    assert "routing" not in marked
    assert "events_ingested_total" not in marked["by_source"]["s1"]
    # Unknown bands, negative counts and long signal names never reach the document.
    junk = _merge_delta({}, {**_legacy_delta(), "events_ingested": {"bogus": 3, "low": -2},
                             "routing": {"by_signal": {"x" * 40: 3, "rule": "2"}, "no_signal": -1}})
    assert junk["events_ingested"] == {}
    assert junk["routing"] == {"by_signal": {"rule": 2}}


def test_two_writes_in_one_hour_add_up() -> None:
    once = _merge_delta({}, _split_delta())
    twice = _merge_delta(once, _split_delta())
    assert twice["events_ingested"] == {"low": 10}
    assert twice["routing"] == {"by_signal": {"rule": 2}, "no_signal": 4}
    assert twice["by_source"]["s1"]["events_ingested_total"] == 10
    assert twice["ingested"]["low"] == 10


# --------------------------------------------------------------------------- #
# read_window and the routing days
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_read_window_sums_the_split_and_says_whether_it_is_complete(app_state) -> None:
    store = NoiseCounterStore(app_state._kv)
    old = NOW - timedelta(hours=5)
    await store.record(_legacy_delta(), now=old)
    await store.record(_split_delta(), now=NOW)
    wide = await store.read_window(24, now=NOW)
    assert wide["ingested"]["low"] == 10 and wide["ingested"]["critical"] == 6
    assert wide["events_ingested"]["low"] == 5 and sum(wide["events_ingested"].values()) == 5
    assert wide["events_clustered"]["low"] == 1
    assert wide["routing"] == {"by_signal": {"rule": 1}, "no_signal": 2}
    assert wide["role_split"]["complete"] is False
    assert wide["role_split"]["from"].startswith("2026-12-10T12:00:00")
    assert wide["by_source"]["s1"]["events_ingested_total"] == 5
    narrow = await store.read_window(1, now=NOW)
    assert narrow["role_split"]["complete"] is True
    # The pooled figures a pre-split reader uses are unchanged by the split keys.
    assert {k: wide[k] for k in ("suppressed", "ignored")} == {"suppressed": 8, "ignored": 4}


@asyncio_mark
async def test_a_window_without_split_hours_reports_none(app_state) -> None:
    store = NoiseCounterStore(app_state._kv)
    await store.record(_legacy_delta(), now=NOW)
    w = await store.read_window(24, now=NOW)
    assert w["role_split"] == {"from": None, "complete": False}
    assert sum(w["events_ingested"].values()) == 0 and w["routing"] == {}
    assert await store.read_routing_by_day(24, now=NOW) == []


@asyncio_mark
async def test_routing_by_day_groups_utc_days(app_state) -> None:
    store = NoiseCounterStore(app_state._kv)
    yesterday = NOW - timedelta(days=1)
    await store.record(_split_delta(), now=yesterday)
    await store.record(_split_delta(), now=NOW)
    await store.record(_split_delta(), now=NOW - timedelta(hours=2))
    days = await store.read_routing_by_day(72, now=NOW)
    assert [d["day"] for d in days] == ["2026-12-09", "2026-12-10"]
    assert days[1]["by_signal"] == {"rule": 2} and days[1]["no_signal"] == 4
    assert days[1]["event_clusters"] == 2
    assert set(days[0]) == {"day", "by_signal", *ROUTING_COUNTER_KEYS, "event_clusters"}


@asyncio_mark
async def test_clear_source_drops_its_sub_blocks_and_keeps_the_pooled_totals(app_state) -> None:
    store = NoiseCounterStore(app_state._kv)
    await store.record(_split_delta(), now=NOW - timedelta(hours=3))
    await store.record({**_split_delta(), "source_id": "s2"}, now=NOW)
    await store.clear_source("s1")
    w = await store.read_window(24, now=NOW)
    assert set(w["by_source"]) == {"s2"}
    assert w["ingested"]["low"] == 10 and sum(w["events_ingested"].values()) == 10
    await store.clear_source("")  # a blank id is a no-op
    assert set((await store.read_window(24, now=NOW))["by_source"]) == {"s2"}


# --------------------------------------------------------------------------- #
# The report blocks
# --------------------------------------------------------------------------- #
def _case(cid: str, *, origin: str | None, status: CaseStatus = CaseStatus.OPEN,
          verdict: Verdict | None = None, gate: str = "signal") -> Case:
    routing = None
    if origin == "event":
        routing = CaseRouting(mode="signal", gate=gate, forwarded_by=None, fired=[], rank=0,
                              role_declared=True, decided_at_ms=0, signals=[])
    return Case(
        case_id=cid, cluster_signature=f"sig-{cid}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value="198.51.100.9"),
        created_at=NOW.isoformat(), updated_at=NOW.isoformat(), status=status, verdict=verdict,
        risk_score=30.0, origin_role=origin, routing=routing,
        awaiting_reason="Event activity: no signal" if origin == "event" and verdict is None else "",
    )


def _counters(*, split: bool = True, events_low: int = 40) -> dict:
    out = {
        "available": True, "since": NOW.isoformat(), "coverage_start": NOW.isoformat(), "incomplete": False,
        "ingested": {"critical": 10, "high": 20, "medium": 0, "low": 70, "info": 0},
        "clustered": {"critical": 2, "high": 2, "medium": 0, "low": 6, "info": 0},
        "suppressed": 0, "ignored": 0, "by_source": {},
        "events_ingested": {**EN.zero_bands(), "low": events_low if split else 0},
        "events_clustered": {**EN.zero_bands(), "low": 3 if split else 0},
        "routing": {"by_signal": {"rule": 2, "volume": 5}, "no_signal": 3, "deferred_share": 1} if split else {},
        "role_split": {"from": NOW.replace(minute=0).isoformat() if split else None, "complete": split},
    }
    return out


def _report(cases, counters, **kw):
    return EN.build_noise_reduction(cases, counters, window_hours=24, store_total=len(cases),
                                    fetched_count=len(cases), generated_at=NOW.isoformat(), now=NOW, **kw)


def test_the_report_states_the_split_and_the_alert_feed_basis() -> None:
    cases = [_case("a1", origin="alert", status=CaseStatus.ESCALATED, verdict=Verdict.TRUE_POSITIVE),
             _case("a2", origin=None), _case("e1", origin="event"), _case("e2", origin="event")]
    rep = _report(cases, _counters())
    assert rep["stages"][0]["label"] == "Records ingested"
    assert rep["role_split"] == {"available": True, "complete": True, "from": NOW.replace(minute=0).isoformat(),
                                 "events_ingested": 40, "other_ingested": 60, "events_clustered": 3}
    ar = rep["alert_reduction"]
    assert ar["basis"] == "alert_feeds" and ar["records"] == 60 and ar["cases"] == 2
    lane = rep["event_lane"]
    assert lane["records"] == 40 and lane["clusters"] == 3
    # A volume-mode forward is not a signal.
    assert lane["forwarded_on_signal"] == 2 and lane["held"] == 4
    # Round 19 integration review (BE-SEAM-5): the store's count now, passed in by the route;
    # without it the figure is not counted, never the windowed cases' part of it.
    assert lane["event_activity_open"] is None
    assert _report(cases, _counters(), open_event_activity=5)["event_lane"]["event_activity_open"] == 5


def test_without_event_records_the_basis_is_every_record() -> None:
    cases = [_case("a1", origin="alert")]
    rep = _report(cases, _counters(events_low=0))
    assert rep["alert_reduction"]["basis"] == "all_records"
    assert rep["alert_reduction"]["records"] == 100 and rep["alert_reduction"]["cases"] == 1
    assert rep["event_lane"] is not None  # the split exists, the lane reads zero records
    legacy = _report(cases, _counters(split=False))
    assert legacy["role_split"]["available"] is False and legacy["event_lane"] is None
    assert legacy["alert_reduction"]["basis"] == "all_records"
    # The pooled stages read the same with or without the split.
    assert [s["total"] for s in legacy["stages"]] == [s["total"] for s in _report(cases, _counters())["stages"]]


def test_the_report_blocks_never_raise() -> None:
    blocks = EN._role_split_blocks({"role_split": "junk", "events_ingested": {"low": "x"}}, [],
                                   available=True, ingested_total=10, coverage_start=None)
    assert blocks["alert_reduction"] is None and blocks["event_lane"] is None
    assert blocks["role_split"]["available"] is False


# --------------------------------------------------------------------------- #
# Routing counts: once per new record, never per re-evaluation
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_routing_is_counted_once_per_new_record(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs)
    first = await handle_clusters(
        [cluster("198.51.100.40", 6, rules=("r1",))], prefs, cases=app_state.cases,
        pipeline=app_state.pipeline, source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert first["routing"]["no_signal"] == 1
    again = await handle_clusters(
        [cluster("198.51.100.40", 6, rules=("r1",), id_prefix="later")], prefs, cases=app_state.cases,
        pipeline=app_state.pipeline, source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert again["attached"] == 1
    assert again["routing"]["no_signal"] == 0 and again["routing"]["by_signal"] == {}


# --------------------------------------------------------------------------- #
# Size bound (C28)
# --------------------------------------------------------------------------- #
def _size(obj) -> int:
    return len(json.dumps(obj, separators=COMPACT))


def test_the_document_growth_is_bounded() -> None:
    """Measured growth of the stored document at 2,160 hours and 5 sources. The worst case puts
    seven-digit counts in every band and in every routing key (all six signals plus ``volume``, which
    one hour can only hold if the mode changed within it); the typical case is three-digit counts in
    two bands and two routing keys. The SPEC's 160 B routing figure counted fewer ``by_signal`` keys;
    the measured worst case is recorded in the hand-off."""
    big = 9_999_999

    def hour(split_bands: dict, routing: dict, per_source: int, *, split: bool) -> dict:
        bucket = {"ingested": {b: big for b in SEVERITY_BANDS}, "clustered": {b: big for b in SEVERITY_BANDS},
                  "suppressed": big, "ignored": big,
                  "by_source": {f"src-{i}": {"ingested": {b: 1 for b in SEVERITY_BANDS},
                                             "clustered": {b: 1 for b in SEVERITY_BANDS},
                                             "suppressed": 0, "ignored": 0, "severity_scale_max": 10.0}
                                for i in range(5)}}
        if split:
            bucket["events_ingested"] = dict(split_bands)
            bucket["events_clustered"] = dict(split_bands)
            if routing:
                bucket["routing"] = routing
            for sub in bucket["by_source"].values():
                sub["events_ingested_total"] = per_source
        return bucket

    worst_routing = {"by_signal": {s: big for s in (*ROUTING_SIGNALS, "volume")},
                     **{k: big for k in ROUTING_COUNTER_KEYS}}
    worst = hour({b: big for b in SEVERITY_BANDS}, worst_routing, big, split=True)
    typical = hour({"low": 420, "info": 180}, {"by_signal": {"rule": 3}, "no_signal": 120}, 600, split=True)
    legacy = hour({}, {}, 0, split=False)
    worst_growth = _size(worst) - _size(legacy)
    typical_growth = _size(typical) - _size(legacy)
    # Per hour: the two band maps, the routing block and five source totals.
    assert _size({"events_ingested": worst["events_ingested"],
                  "events_clustered": worst["events_clustered"]}) - 2 <= 210
    assert _size({"routing": worst_routing}) - 2 <= 250
    assert _size({"events_ingested_total": big}) - 2 + 1 <= 35
    hours = 2_160
    assert worst_growth * hours <= 1_330_000
    assert typical_growth * hours <= 700_000
    # The merge keeps a real hour this size: a stored worst-case hour normalises unchanged.
    assert _size(_norm_bucket(worst)) == _size(worst)
