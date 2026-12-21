"""Shared fixtures of the Round 19 TRIAL tests: a trial with hand-built records and
people's labels, read through the real routes (labels are injected at the routes' one
label-read seam, so each record's blinding is exact)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi.testclient import TestClient

from app.engine import runbook_trial_stats as S
from app.models import (
    RunbookTrialIncumbent,
    RunbookTrialLiveArm,
    RunbookTrialLookupCounts,
    RunbookTrialRecord,
    RunbookTrialShadowArm,
)

from tests.test_runbook_trial_api import _in_review, _start

FP, TP = S.FALSE_POSITIVE, S.TRUE_POSITIVE
_TODAY = datetime.now(timezone.utc)
#: Two days inside a trial started three days ago (``backdate``), in UTC (the test
#: prefs' operator zone).
D1 = (_TODAY - timedelta(days=2)).date().isoformat()
D2 = (_TODAY - timedelta(days=1)).date().isoformat()
VERDICT = {"close": "FALSE_POSITIVE", "person": "NEEDS_HUMAN", "escalate": "TRUE_POSITIVE"}

#: The label kinds a record's case can have (SPEC 4.7).
CLASSIFIED_FP = S.CaseLabel(outcome=FP, terminal=True, resolve_seconds=1_800.0)
CLASSIFIED_TP = S.CaseLabel(outcome=TP, terminal=True, resolve_seconds=7_200.0)
OPEN = S.CaseLabel(terminal=False)
REVIEW_PENDING = S.CaseLabel(terminal=True, review="pending")
CLOSED_UNLABELLED = S.CaseLabel(terminal=True, resolve_seconds=600.0)


def record(trial_id: str, n: int, *, normal: str = "person", trial: str = "close", rule: str = "rule-a",
           day: str = "2026-12-01", severity: str | None = "high", source_id: str | None = "src-a",
           entity_kind: str | None = "ip", tier: int | None = 1, incumbent: RunbookTrialIncumbent | None = None,
           live_confidence: float = 0.8, trial_confidence: float = 0.9, live_risk: float = 50.0,
           trial_risk: float = 50.0, live_seconds: float | None = 40.0, trial_seconds: float | None = 35.0,
           live_cost: float = 0.02, trial_cost: float = 0.03, live_calls: int | None = 4,
           live_tokens: int | None = 8_000, trial_calls: int = 4, trial_tokens: int = 7_800,
           live_tools: dict[str, int] | None = None, trial_tools: dict[str, int] | None = None,
           no_live_tools: bool = False,
           status: str = "ok", excluded: bool = False, reason: str | None = None,
           review_id: str | None = None, lookups: RunbookTrialLookupCounts | None = None,
           nv: str | None = None, tv: str | None = None, sampled_at: str | None = None) -> RunbookTrialRecord:
    return RunbookTrialRecord(
        record_id=f"rbt-{n:016x}", trial_id=trial_id, case_id=f"case-{n:03d}", case_number=f"CASE-{n:04d}",
        sampled_at=sampled_at or f"{day}T10:{n % 60:02d}:00Z", day=day, rule=rule, tier=tier,
        severity=severity, source_id=source_id, entity_kind=entity_kind, incumbent=incumbent,
        live=RunbookTrialLiveArm(
            verdict=nv or VERDICT[normal], action=normal, offline_action=normal, confidence=live_confidence,
            risk_score=live_risk, cost_usd=live_cost, seconds=live_seconds, status="open",
            calls=live_calls, tokens=live_tokens,
            tools=None if no_live_tools else (live_tools if live_tools is not None else {"es_query": 2, "enrich": 1}),
        ),
        shadow=RunbookTrialShadowArm(
            status=status, verdict=tv or VERDICT[trial], action=trial if status == "ok" else None,
            confidence=trial_confidence, risk_score=trial_risk, cost_usd=trial_cost, calls=trial_calls,
            tokens=trial_tokens, seconds=trial_seconds, runbook_consulted=True,
            tools=trial_tools if trial_tools is not None else {"es_query": 3, "enrich": 1},
        ),
        excluded=excluded, exclusion_reason=reason, review_id=review_id, lookups=lookups,
    )


def start_trial(client: TestClient, runbook_id: str, **start: Any) -> Any:
    _in_review(client, runbook_id)
    response = _start(client, runbook_id, **start)
    assert response.status_code == 200, response.text
    state = client.app.state.tlsoc
    return client.portal.call(state.runbook_trials.current, runbook_id)


def backdate(client: TestClient, runbook_id: str, trial_id: str, *, days: int) -> Any:
    """Move a running trial's start ``days`` back (its day series then covers them)."""
    state = client.app.state.tlsoc
    started = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat().replace("+00:00", "Z")
    return client.portal.call(lambda: state.runbook_trials.update_current(
        runbook_id, trial_id, lambda meta: meta.model_copy(update={"started_at": started})))


def install(client: TestClient, records: list[RunbookTrialRecord]) -> None:
    state = client.app.state.tlsoc

    async def run() -> None:
        for item in records:
            await state.runbook_trials.append_record(item)

    client.portal.call(run)


def install_bulk(client: TestClient, trial_id: str, records: list[RunbookTrialRecord]) -> None:
    """Write records page by page (250 a page) in one write each: a large trial fast."""
    from app.stores.runbook_trials import RECORDS_PER_PAGE, RecordsPage, records_key

    state = client.app.state.tlsoc
    store = state.runbook_trials

    async def run() -> None:
        for start in range(0, len(records), RECORDS_PER_PAGE):
            page = RecordsPage(trial_id=trial_id, page=start // RECORDS_PER_PAGE,
                               records=records[start:start + RECORDS_PER_PAGE])
            doc = page.to_doc()
            doc["_rev"] = 1
            assert await store._put_if(records_key(trial_id, page.page), doc, 0)  # noqa: SLF001

    client.portal.call(run)


def replace(client: TestClient, trial_id: str, record_id: str, **update: Any) -> None:
    """Change one stored record (``live`` and ``shadow`` take a dict of arm fields)."""
    from app.api.routes_runbook_trials import invalidate_trial_views

    state = client.app.state.tlsoc

    def change(item: RunbookTrialRecord) -> RunbookTrialRecord:
        fields: dict[str, Any] = {}
        for arm in ("live", "shadow"):
            if arm in update:
                fields[arm] = getattr(item, arm).model_copy(update=update.pop(arm))
        fields.update(update)
        return item.model_copy(update=fields)

    client.portal.call(lambda: state.runbook_trials.update_record(trial_id, record_id, change))
    invalidate_trial_views()


class Labels:
    """People's labels by case id, served at the routes' label read; counts reads."""

    def __init__(self, labels: dict[str, S.CaseLabel]) -> None:
        self.labels = dict(labels)
        self.reads: list[int] = []

    async def __call__(self, state: Any, case_ids: list[str], now: Any, *, complete: bool = False):
        self.reads.append(len(case_ids))
        return {cid: self.labels[cid] for cid in case_ids if cid in self.labels}


def patch_labels(monkeypatch: Any, labels: dict[str, S.CaseLabel]) -> Labels:
    from app.api import routes_runbook_trials as routes

    fake = Labels(labels)
    monkeypatch.setattr(routes, "_labels", fake)
    return fake
