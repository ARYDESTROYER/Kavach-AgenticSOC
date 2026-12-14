"""Round 19 EVR (D14, C37): ``Case.origin_role`` on every builder and merge.

``alert`` (every member alerts-role), ``event`` (no member alerts-role, every feed declares its role),
``mixed``, or None (a feed that declares no role, or a case created before 0.2.1). A legacy open
candidate with no verdict and no decider takes ``event`` from an event-born attach, with a history
entry. Offline."""

from __future__ import annotations

import pytest

from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
from app.engine.correlation import cluster_from_events
from app.engine.events_routing import cluster_origin_role, merge_origin_role
from app.engine.ingest import attach_cluster, handle_clusters
from app.models import Case, Entity
from tests._evr_helpers import events, routing_prefs

asyncio_mark = pytest.mark.asyncio
IP = "198.51.100.88"


def _c(n=3, **kw):
    return cluster_from_events(EntityType.IP, IP, events(IP, n, **kw))


def _mixed():
    return cluster_from_events(EntityType.IP, IP, events(IP, 2, role="alerts", id_prefix="a")
                               + events(IP, 2, id_prefix="e"))


def _legacy(**kw) -> Case:
    return Case(case_id="legacy", cluster_signature=_c().signature, source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value=IP), status=CaseStatus.OPEN, **kw)


def test_cluster_origin_role() -> None:
    assert cluster_origin_role(_c()) == "event"
    assert cluster_origin_role(_c(role="alerts")) == "alert"
    assert cluster_origin_role(_mixed()) == "mixed"
    assert cluster_origin_role(_c(declared=False)) is None
    # An alerts-role cluster is ``alert`` even from a feed that declares nothing else.
    assert cluster_origin_role(_c(role="alerts", declared=False)) == "alert"


def test_merges() -> None:
    event_case = _legacy(origin_role="event")
    assert merge_origin_role(None, _c()) == "event"
    assert merge_origin_role(event_case, _c()) == "event"
    assert merge_origin_role(event_case, _c(role="alerts")) == "mixed"
    assert merge_origin_role(_legacy(origin_role="alert"), _c()) == "mixed"
    assert merge_origin_role(event_case, _c(declared=False)) == "event"  # undeclared changes nothing
    # Legacy stays None, except the inference for an open undecided candidate (C37).
    assert merge_origin_role(_legacy(), _c(role="alerts")) is None
    assert merge_origin_role(_legacy(), _c(declared=False)) is None
    assert merge_origin_role(_legacy(), _c()) == "event"
    assert merge_origin_role(_legacy(verdict=Verdict.FALSE_POSITIVE), _c()) is None
    closed = _legacy()
    closed.status = CaseStatus.CLOSED
    assert merge_origin_role(closed, _c()) is None


@asyncio_mark
async def test_every_builder_records_the_origin(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs)
    # Candidate (no signal), assemble (a forwarded alert) and fail-to-human.
    await handle_clusters([_c(6)], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    alert = cluster_from_events(EntityType.IP, "198.51.100.89", events("198.51.100.89", 3, role="alerts"))
    await handle_clusters([alert], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    by_ip = {c.entity.value: c for c in (await app_state.cases.list(limit=10))[0]}
    assert by_ip[IP].origin_role == "event" and by_ip[IP].verdict is None
    assert by_ip["198.51.100.89"].origin_role == "alert" and by_ip["198.51.100.89"].verdict is not None
    assert by_ip["198.51.100.89"].member_count == 3

    from app.agents.pipeline import _fail_to_human_case

    failed = _fail_to_human_case("c-f", _c(4), SourceSurface.AUTOMATED_SCAN, "boom", None, prefs)
    assert failed.origin_role == "event" and failed.member_count == 4
    assert len(failed.member_event_millis) == 4


@asyncio_mark
async def test_undeclared_candidates_stay_none(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs, declared=False)
    await handle_clusters([_c(6, declared=False)], prefs, cases=app_state.cases,
                          pipeline=app_state.pipeline, source_surface=SourceSurface.AUTOMATED_SCAN)
    case = (await app_state.cases.list(limit=5))[0][0]
    assert case.origin_role is None and case.verdict is None


@asyncio_mark
async def test_a_legacy_candidate_takes_event_from_an_event_born_attach(app_state) -> None:
    legacy = _legacy(awaiting_reason="available-signal routing score 30 is below the auto-investigate floor 70")
    await app_state.cases.save(legacy)
    await attach_cluster(app_state.cases, legacy, _c(4, id_prefix="new"), pipeline=app_state.pipeline)
    stored = await app_state.cases.get("legacy")
    assert stored.origin_role == "event"
    inferred = [e for e in stored.history if e.get("event") == "origin_inferred"]
    assert inferred and inferred[0]["origin_role"] == "event"
