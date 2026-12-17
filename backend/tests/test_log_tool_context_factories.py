"""Round 20 (LOGS-D24, LOGS-D29, SPEC 4.10, B6 and C13): the investigator's tool-context factories.

* the tenant factory reads the tenant's own sources through their read-only clients, the real case
  store and rings, never the Demo switch: eligible targets announce each send, the origin comes
  first, ``sources: origin`` keeps only the origin, a source that cannot announce is listed with
  the LOGS-D5 sentence, the grants are ``sources:read`` and ``cases:read``, the clamp is the
  ``max_window`` before the case's last event, there is no audit or enrichment handle, and the
  resolver answers only its own eligible ids; with no configured source the legacy primary is read;
* the Demo factory is bound to ONE ``DemoStack``: a real alert pushed while Demo is on is
  investigated against tenant sources, the Demo pipeline reads only its stack's sources, and a
  Demo run keeps them after Demo is turned off;
* the trial stack's factory wraps the env's factory with anchored readers.
"""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.agents.investigator_logs import (
    NOT_AUDITABLE,
    NOT_ORIGIN_ONLY,
    EligibleTargets,
    LogAccessOptions,
    _eligibility,
    tenant_log_tool_context_factory,
)
from app.connectors.elastic import ElasticConnector, clear_field_caps_cache
from app.engine.log_rows import BrowseTarget
from app.es.fake import InMemoryESClient

from tests.investigator_logs_support import FakeState, cluster, member, prefs_for, source


@pytest.fixture(autouse=True)
def _fresh():
    clear_field_caps_cache()
    yield
    clear_field_caps_cache()


def _options(**kw) -> LogAccessOptions:
    return LogAccessOptions(cap=12, max_window="30d", **kw)


def _state() -> tuple[FakeState, list]:
    clients = {sid: InMemoryESClient() for sid in ("s1", "s2", "s3")}
    sources = [source("s1", "Zulu origin"), source("s2", "Alpha"), source("s3", "Mike")]
    return FakeState(clients, cases="REAL_CASES"), sources


async def _ctx(state, configured, *, origin="s1", **opts):
    factory = tenant_log_tool_context_factory(state)
    the = cluster([member("m1", source_id=origin)], source_id=origin)
    return await factory(the, prefs_for(configured), case_id="case-1", origin_source_id=origin,
                         options=_options(**opts)), the


# -- C13 ----------------------------------------------------------------------- #
async def test_the_tenant_context_reads_eligible_sources_origin_first() -> None:
    state, sources = _state()
    ctx, the = await _ctx(state, sources)
    targets = ctx.browse_sources()
    assert [t.source_id for t in targets] == ["s1", "s2", "s3"]
    assert ctx.grants == frozenset({("sources", "read"), ("cases", "read")})
    assert ctx.audit is None and ctx.enrich is None and ctx.control_audit is None
    assert ctx.demo_active is False and ctx.cases == "REAL_CASES" and ctx.user == "investigator"
    assert ctx.read_timeouts is None and ctx.log_source is None and ctx.source_id is None
    last = datetime.fromtimestamp(the.last_seen_millis / 1000, tz=timezone.utc)
    start, end = ctx.time_range.resolve(last)
    assert round((last - start).total_seconds()) == 30 * 86_400 and round((end - last).total_seconds()) == 900


async def test_sources_origin_keeps_only_the_origin() -> None:
    state, sources = _state()
    ctx, _the = await _ctx(state, sources, sources="origin")
    assert [t.source_id for t in ctx.browse_sources()] == ["s1"]
    assert {n["source_id"] for n in ctx.browse_sources.not_read} == {"s2", "s3"}
    assert all(n["reason"] == NOT_ORIGIN_ONLY for n in ctx.browse_sources.not_read)


async def test_the_resolver_answers_only_its_own_eligible_ids() -> None:
    state, sources = _state()
    ctx, _the = await _ctx(state, sources, sources="origin")
    conn, owned, sid, name = ctx.source_resolver("s1")
    assert isinstance(conn, ElasticConnector) and sid == "s1" and name == "Zulu origin" and owned is None
    assert ctx.source_resolver("s2") is None and ctx.source_resolver("unknown") is None


async def test_a_legacy_single_source_deployment_reads_its_primary() -> None:
    primary = ElasticConnector(InMemoryESClient())
    state = FakeState({}, log_source=primary)
    factory = tenant_log_tool_context_factory(state)
    the = cluster([member("m1", source_id=None)], source_id=None)
    ctx = await factory(the, prefs_for([]), case_id="c", origin_source_id=None, options=_options())
    assert ctx.log_source is primary and ctx.browse_sources() == []


# -- B3: a source that cannot announce is never read by v2 -------------------- #
def test_a_target_that_cannot_announce_is_listed_not_read() -> None:
    async def read(_sq):
        return [], 0

    quiet = BrowseTarget("q1", "Quiet third party", "search", read, announces=False)
    loud = BrowseTarget("s1", "Corporate", "search", read, announces=True)
    eligible, not_read = _eligibility([quiet, loud], "s1", _options())
    assert [t.source_id for t in eligible] == ["s1"]
    assert not_read == [{"source_id": "q1", "source": "Quiet third party", "reason": NOT_AUDITABLE}]


async def test_a_legacy_primary_that_cannot_announce_is_not_read() -> None:
    class Quiet:
        connector_id = "legacy"

    state = FakeState({}, log_source=Quiet())
    factory = tenant_log_tool_context_factory(state)
    the = cluster([member("m1", source_id=None)], source_id=None)
    ctx = await factory(the, prefs_for([]), case_id="c", origin_source_id=None, options=_options())
    assert ctx.log_source is None and ctx.browse_sources.not_read[0]["reason"] == NOT_AUDITABLE


# -- B6: bound at construction, never the Demo switch -------------------------- #
async def test_the_real_and_demo_factories_stay_on_their_own_stacks() -> None:
    from tests.test_chat_tools_support import build_demo_state

    state = await build_demo_state()
    try:
        demo_stack = state._demo
        assert demo_stack is not None
        real = state._real_pipeline
        assert real.log_tool_context is state.tenant_log_tool_context
        assert demo_stack.pipeline.log_tool_context is demo_stack.log_tool_context
        the = cluster([member("m1", source_id=None)], source_id=None)
        # A real alert pushed while Demo is on: the tenant context, never a Demo source or store.
        real_ctx = await real.log_tool_context(the, state.prefs, case_id="c", origin_source_id=None,
                                               options=_options())
        assert real_ctx.demo_active is False and real_ctx.cases is state._real_cases
        assert real_ctx.cases is not demo_stack.cases
        demo_ids = {row["id"] for row in demo_stack.overlay_rows()}
        assert not {t.source_id for t in real_ctx.browse_sources()} & demo_ids
        assert real_ctx.log_source is state.log_source
        # The Demo factory: only its stack's sources and case store.
        demo_ctx = await demo_stack.log_tool_context(the, state.execution_prefs, case_id="c",
                                                     origin_source_id=None, options=_options())
        assert demo_ctx.demo_active is True and demo_ctx.cases is demo_stack.cases
        assert {t.source_id for t in demo_ctx.browse_sources()} == demo_ids
        assert demo_ctx.source_resolver("not-a-demo-source") is None
        assert demo_ctx.source_resolver(demo_stack.elastic.source_id)[0] is demo_stack.elastic.connector
        # Demo turned off mid-run: the Demo run's context still reads its stack's sources.
        await state.disable_demo()
        assert state._demo is None
        after = await demo_stack.log_tool_context(the, state.prefs, case_id="c", origin_source_id=None,
                                                  options=_options())
        assert {t.source_id for t in after.browse_sources()} == demo_ids and after.cases is demo_stack.cases
        tenant_after = await real.log_tool_context(the, state.prefs, case_id="c", origin_source_id=None,
                                                   options=_options())
        assert not {t.source_id for t in tenant_after.browse_sources()} & demo_ids
    finally:
        await state.shutdown()


# -- The trial stack's factory ---------------------------------------------- #
async def test_the_trial_factory_anchors_relative_windows_and_keeps_targets() -> None:
    from app.connectors.base import StructuredQuery
    from app.engine.runbook_trial_shadow import AnchoredConnector, anchored_log_tool_context

    state, sources = _state()
    seen: list = []

    async def factory(cluster_, prefs, *, case_id, origin_source_id, options):
        async def read(sq):
            seen.append(sq)
            return [], 0
        base = await tenant_log_tool_context_factory(state)(cluster_, prefs, case_id=case_id,
                                                           origin_source_id=origin_source_id, options=options)
        from dataclasses import replace

        ring = BrowseTarget("r1", "Ring", "buffer", read, announces=True)
        return replace(base, browse_sources=EligibleTargets([*base.browse_sources(), ring]))

    anchor = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
    wrapped = anchored_log_tool_context(factory, anchor)
    the = cluster([member("m1")])
    ctx = await wrapped(the, prefs_for(sources), case_id="c", origin_source_id="s1", options=_options())
    conn = ctx.source_resolver("s1")[0]
    assert isinstance(conn, AnchoredConnector) and conn.connector_id == "s1"
    ring = next(t for t in ctx.browse_sources() if t.source_id == "r1")
    await ring.read(StructuredQuery(time_from="now-1h", time_to="now"))
    assert seen[0].time_from.startswith("2026-12-01T11:00") and seen[0].time_to.startswith("2026-12-01T12:00")
    await ring.read(StructuredQuery(time_from="2026-11-30T00:00:00+00:00", time_to="2026-11-30T01:00:00+00:00"))
    assert seen[1].time_from == "2026-11-30T00:00:00+00:00"
