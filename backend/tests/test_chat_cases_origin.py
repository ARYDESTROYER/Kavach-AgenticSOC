"""Round 20 (LOGS SPEC 4.8, A7): chat says where a case came from.

``search_cases`` takes ``origin`` (alert, event, mixed, unknown); ``case_row`` carries ``origin``;
``get_case`` names it in the "Opened from" fact, with the "Not known" words for an older case or a
feed that declares no role; ``case_stats`` by ``origin_role`` is unchanged.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest

from app.agents.chat_tools.cases import GetCaseTool, SearchCasesTool
from app.agents.chat_tools.common import ORIGIN_WORDS, case_origin, case_row
from app.agents.chat_tools.stats import CaseStatsTool
from app.config import Preferences
from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
from app.es.fake import InMemoryESClient
from app.models import Case, Entity, EvidenceItem
from app.stores.cases import CaseStore
from app.utils import now_utc

from tests.test_chat_tools_support import make_ctx


def _case(i: int, origin: str | None) -> Case:
    created = (now_utc() - timedelta(hours=1 + i)).isoformat()
    extra: dict[str, Any] = {"origin_role": origin} if origin else {}
    return Case(
        case_id=f"case-{i:04d}", cluster_signature=f"sig-{i}", source_surface=SourceSurface.INVESTIGATE,
        entity=Entity(type=EntityType.IP, value="203.0.113.7"), status=CaseStatus.OPEN,
        verdict=Verdict.NEEDS_HUMAN, confidence=0.6, risk_score=40.0, title=f"Case {i}",
        created_at=created, updated_at=created, member_event_ids=[f"e-{i}"],
        evidence=[EvidenceItem(summary="seen")], **extra,
    )


@pytest.fixture
async def store() -> CaseStore:
    cases = CaseStore(InMemoryESClient())
    for i, origin in enumerate(("alert", "alert", "event", "mixed", None), start=1):
        await cases.save(_case(i, origin))
    return cases


def test_case_origin_and_the_row() -> None:
    assert [case_origin(_case(1, o)) for o in ("alert", "event", "mixed", None)] == [
        "alert", "event", "mixed", "unknown"]
    assert case_row(_case(1, "event"), Preferences())["origin"] == "event"
    assert case_row(_case(1, None), Preferences())["origin"] == "unknown"
    assert ORIGIN_WORDS["unknown"].startswith("Not known")


@pytest.mark.parametrize("origin,ids", [
    ("alert", {"case-0001", "case-0002"}), ("event", {"case-0003"}), ("mixed", {"case-0004"}),
    ("unknown", {"case-0005"}),
])
async def test_search_cases_filters_by_origin(store: CaseStore, origin: str, ids: set[str]) -> None:
    out = await SearchCasesTool().run(make_ctx(cases=store), origin=origin)
    assert out.ok, out.error
    assert {c["case_id"] for c in out.observation["cases"]} == ids
    assert out.observation["count"] == len(ids)
    assert all(c["origin"] == origin for c in out.observation["cases"])


async def test_search_cases_takes_the_origin_words(store: CaseStore) -> None:
    out = await SearchCasesTool().run(make_ctx(cases=store), origin="Event logs")
    assert out.ok and {c["case_id"] for c in out.observation["cases"]} == {"case-0003"}
    bad = await SearchCasesTool().run(make_ctx(cases=store), origin="incident")
    assert not bad.ok


@pytest.mark.parametrize("case_id,words", [
    ("case-0001", "Alerts"), ("case-0003", "Event logs"), ("case-0004", "Alerts and event logs"),
    ("case-0005", "Not known (an older case, or a feed that declares no role)"),
])
async def test_get_case_names_where_the_case_came_from(store: CaseStore, case_id: str, words: str) -> None:
    out = await GetCaseTool().run(make_ctx(cases=store), case_id=case_id)
    assert out.ok, out.error
    entity = next(a for a in out.artifacts if a.kind == "entity")
    facts = [{"label": f.get("label"), "value": f.get("value")} for f in entity.data["facts"]]
    assert {"label": "Opened from", "value": words} in facts


async def test_case_stats_by_origin_role_is_unchanged(store: CaseStore) -> None:
    out = await CaseStatsTool().run(make_ctx(cases=store), group_by=["origin_role"], window="all")
    assert out.ok, out.error
    text = repr(out.observation)
    for word in ("alert", "event", "mixed"):
        assert word in text
