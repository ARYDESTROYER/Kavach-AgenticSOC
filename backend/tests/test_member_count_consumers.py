"""Round 19 EVR (C15): every member-count reader counts all members, not the retained 1,000.

A case with 1,500 members of which 1,000 are retained: runbook matching, the threshold tuner, the
triage stage text, chat's case figures, the reinvestigate rebuild and the case events page. Offline."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.constants import EntityType, SourceSurface
from app.engine.case_members import case_member_count
from app.models import Case, Entity

IDS = [f"e{i}" for i in range(500, 1500)]
KEYS = [f"logs-a\x1fe{i}" for i in range(500, 1500)]


def _big() -> Case:
    return Case(case_id="big", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value="10.0.0.1"), member_event_keys=KEYS,
                member_event_ids=IDS, member_count=1500, member_floor_millis=1, source_name="SIEM")


def test_the_shared_helper_runbook_match_and_the_tuner() -> None:
    from app.engine.runbook_match import case_event_count
    from app.engine.threshold_tuner import _observed_count

    assert len(_big().member_event_keys) == 1000
    assert case_member_count(_big()) == 1500
    assert case_event_count(_big()) == 1500
    assert _observed_count(_big()) == 1500


def test_the_triage_stage_text() -> None:
    from app.api.routes_triage import _build_stages
    from app.config import Preferences

    stages = _build_stages("big", _big(), [], SimpleNamespace(execution_prefs=Preferences(),
                                                               prefs=Preferences()))
    headlines = {stage.id: stage.headline for stage in stages}
    assert headlines["input"].startswith("1500 ")
    assert headlines["correlate"].startswith("1500 ")


def test_the_reinvestigate_rebuild_keeps_the_volume() -> None:
    from app.engine.case_cluster import reconstruct_cluster_from_case

    cluster = reconstruct_cluster_from_case(_big())
    assert cluster is not None and cluster.count == 1500


@pytest.mark.asyncio
async def test_chat_case_figures(app_state) -> None:
    from app.agents.chat_tools.cases import GetCaseTool
    from tests.test_chat_tools_support import make_ctx

    await app_state.cases.save(_big())
    out = await GetCaseTool().run(make_ctx(cases=app_state.cases), case_id="big", include=["summary"])
    assert out.ok
    assert out.observation["case"]["member_events"] == 1500
    kpis = next(a for a in out.artifacts if a.kind == "kpis")
    events = next(item for item in kpis.data["items"] if item["label"] == "Member events")
    assert events["value"] == 1500


def test_the_case_events_page_reports_the_total(client) -> None:
    from app.api.routes_case_events import router as events_router

    state = client.app.state.tlsoc
    client.portal.call(state.cases.save, _big())
    client.app.include_router(events_router)
    res = client.get("/api/cases/big/events", params={"limit": 5})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["member_total"] == 1500 and body["expected"] == 1000
