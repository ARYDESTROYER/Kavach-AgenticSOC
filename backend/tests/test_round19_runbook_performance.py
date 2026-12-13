"""Round 19 TRIAL: ``GET /api/runbooks/{id}/performance`` (SPEC 4.10, D8).

Runs started in the window by version with the median and nine-in-ten time to
complete, how runs were attached, phase and step medians in step order, the guided
cases' outcomes and people's labels, the with and without cohorts (a comparison, not
a cause), ``partial`` on a capped ledger month, a built-in id, a runbook moved back to
trial with no version live, 404 for a runbook never published, 400 for a bad window and
409 under row-level scope. The module never imports the case manager at module level.
"""

from __future__ import annotations

import ast
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.constants import CaseStatus, DecisionBy, Verdict
from app.engine import runbook_performance as P
from app.models import FeedbackEntry, RunbookMetricsCohort
from app.stores.runbook_runs import LedgerMonth, RunbookLedgerRow

from tests.test_runbook_library_api import BASE_BUILTIN, create, make_case, publish, seed_cases
from tests.test_runbook_trial_api import RULES, _app, _detail


def _ago(**delta: float) -> str:
    return (datetime.now(UTC) - timedelta(**delta)).isoformat()


def _row(run_id: str, case_id: str, runbook_id: str, *, version: int = 1, started: str, status: str = "active",
         completed: str | None = None, durations: dict[str, int] | None = None,
         skipped: list[str] | None = None, attached_by: str = "rule") -> RunbookLedgerRow:
    return RunbookLedgerRow(
        run_id=run_id, case_id=case_id, runbook_id=runbook_id, version=version, attached_by=attached_by,
        started_at=started, completed_at=completed, status=status, total=11, required_total=10,
        skipped_step_ids=skipped or [], step_durations=durations or {},
    )


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        state = holder["state"]
        seed_cases(client, state, [
            # Guided by the built-in, auto-closed, later confirmed a threat.
            make_case("g-0001", hours_ago=5, rule_ids=["mail_auth"], status=CaseStatus.CLOSED,
                      decision_by=DecisionBy.AGENT, verdict=Verdict.FALSE_POSITIVE, runbook_id=BASE_BUILTIN,
                      runbook_version=1, feedback=[FeedbackEntry(actual_outcome="true_positive")]),
            # Guided, escalated, people agree it is a threat.
            make_case("g-0002", hours_ago=4, rule_ids=["mail_auth"], status=CaseStatus.ESCALATED,
                      verdict=Verdict.TRUE_POSITIVE, runbook_id=BASE_BUILTIN, runbook_version=1,
                      feedback=[FeedbackEntry(actual_outcome="true_positive")]),
            # Guided, closed by an analyst: a person handled it.
            make_case("g-0003", hours_ago=6, rule_ids=["mail_auth"], status=CaseStatus.CLOSED,
                      decision_by=DecisionBy.ANALYST, verdict=Verdict.NEEDS_HUMAN, runbook_id=BASE_BUILTIN,
                      runbook_version=1, updated_at=_ago(hours=5)),
            # Another runbook's case.
            make_case("o-0001", hours_ago=2, rule_ids=["x"], runbook_id="generic-incident", runbook_version=1),
        ])

        async def ledger() -> None:
            runs = state.runbook_runs
            await runs.upsert_ledger_row(_row("run-1", "g-0003", BASE_BUILTIN, started=_ago(hours=5, minutes=50),
                                              status="completed", completed=_ago(hours=5, minutes=20),
                                              durations={"source-scope": 600, "accounts-tried": 1_200},
                                              skipped=["block-source"]))
            await runs.upsert_ledger_row(_row("run-2", "g-0002", BASE_BUILTIN, started=_ago(hours=3),
                                              status="completed", completed=_ago(hours=2),
                                              durations={"source-scope": 300}, attached_by="person"))
            await runs.upsert_ledger_row(_row("run-3", "g-0001", BASE_BUILTIN, started=_ago(hours=4),
                                              status="abandoned", attached_by="suggestion"))
            await runs.upsert_ledger_row(_row("run-4", "o-0001", "generic-incident", started=_ago(hours=1)))
            # Before the window.
            await runs.upsert_ledger_row(_row("run-0", "g-0002", BASE_BUILTIN, started=_ago(days=60)))

        client.portal.call(ledger)
        yield holder


def _performance(client: TestClient, runbook_id: str = BASE_BUILTIN, **params: Any) -> Any:
    return client.get(f"/api/runbooks/{runbook_id}/performance", params=params)


def test_runs_by_version_attachment_and_step_medians(box) -> None:
    body = _performance(box["client"]).json()
    runs = body["runs"]
    assert (runs["version"], runs["started"], runs["completed"], runs["abandoned"], runs["active"]) == (0, 3, 2, 1, 0)
    assert runs["median_minutes"] == pytest.approx(45.0) and runs["p90_minutes"] is None  # p90 needs 10 runs
    (v1,) = body["by_version"]
    assert v1["version"] == 1 and v1["started"] == 3 and v1["guided_cases"] == 3
    assert (v1["auto_closed"], v1["escalated"], v1["left_for_person"]) == (1, 1, 1)
    assert body["attached_by"] == {"rule": 1, "fallback": 0, "person": 1, "suggestion": 1}
    steps = {s["step_id"]: s for s in body["steps"]}
    assert steps["source-scope"]["median_minutes"] == pytest.approx(7.5) and steps["source-scope"]["done"] == 2
    assert steps["block-source"]["skipped"] == 1 and steps["block-source"]["done"] == 0
    order = [s["step_id"] for s in body["steps"]]
    assert order.index("source-scope") < order.index("accounts-tried") < order.index("block-source")
    assert body["phases"] and all(p["runs"] >= 1 for p in body["phases"])
    assert body["window_label"] and body["partial"] is False


def test_the_cases_it_guided(box) -> None:
    guided = _performance(box["client"]).json()["guided"]
    assert guided["cases"] == 3
    assert guided["verdicts"] == {"FALSE_POSITIVE": 1, "NEEDS_HUMAN": 1, "TRUE_POSITIVE": 1}
    assert (guided["auto_closed"], guided["escalated"], guided["left_for_person"]) == (1, 1, 1)
    assert guided["classified"] == 2 and guided["people_threat"] == 2 and guided["people_false_positive"] == 0
    assert guided["auto_closed_threats"] == 1
    assert guided["agreed"]["count"] == 1 and guided["agreed"]["of"] == 2 and guided["agreed"]["rate"] is None


def test_the_cohorts_are_a_comparison_not_a_cause(box) -> None:
    cohorts = _performance(box["client"]).json()["cohorts"]
    assert cohorts["note"] == "comparison, not cause"
    assert cohorts["with_completed_run"]["cases"] >= 1


def test_a_capped_ledger_month_makes_the_figures_partial(box, monkeypatch) -> None:
    store = box["state"].runbook_runs
    original = store.read_ledger

    async def capped(months: Any) -> list[LedgerMonth]:
        out = await original(months)
        return [LedgerMonth(month=m.month, rows=m.rows, evicted=1) for m in out]

    monkeypatch.setattr(store, "read_ledger", capped)
    assert _performance(box["client"]).json()["partial"] is True


def test_an_operator_runbook_moved_back_with_no_version_keeps_its_record(box) -> None:
    client = box["client"]
    create(client, "acme-perf", applies_when=RULES)
    publish(client, "acme-perf")
    detail = _detail(client, "acme-perf")
    moved = client.post("/api/runbooks/acme-perf/return-to-trial", json={
        "expected_revision": detail["revision"], "version": 1, "content_hash": detail["live"]["content_hash"],
        "meanwhile": "none", "reason": "Measure it."})
    assert moved.status_code == 200, moved.text
    response = _performance(client, "acme-perf")
    assert response.status_code == 200 and response.json()["runs"]["started"] == 0


def test_refusals(box, monkeypatch) -> None:
    client = box["client"]
    create(client, "acme-never", applies_when=RULES)
    assert _performance(client, "acme-never").status_code == 404
    assert _performance(client, "acme-missing").status_code == 404
    bad = _performance(client, window="not a window")
    assert bad.status_code == 400 and bad.json()["detail"]["code"] == "runbook_window_invalid"
    from app.api import routes_runbooks

    monkeypatch.setattr(routes_runbooks, "_object_scoped", lambda _state, _request: True)
    scoped = _performance(client)
    assert scoped.status_code == 409 and scoped.json()["detail"]["message"] == (
        "Runbook figures are hidden while row-level data scope is on.")


def test_the_fold_is_pure_and_p90_needs_ten_runs() -> None:
    from app.engine.runbook_model import builtin_runbook

    start = datetime(2026, 12, 1, tzinfo=UTC)
    rows = [_row(f"r{i}", f"c{i}", "x", started=(start + timedelta(hours=i)).isoformat(), status="completed",
                 completed=(start + timedelta(hours=i, minutes=10 * (i + 1))).isoformat()) for i in range(10)]
    defn = builtin_runbook(BASE_BUILTIN).definition
    out = P.fold(runbook_id="x", rows=rows, definitions={1: defn}, cases=[], completed_case_ids=set(),
                 mttr=lambda group: RunbookMetricsCohort(cases=len(group)), in_window=lambda _v: True)
    assert out.runs.median_minutes == pytest.approx(55.0) and out.runs.p90_minutes == pytest.approx(91.0)
    assert P.percentile([4, 9, 31, 62], 0.5) == 20.0 and P.percentile([4, 9, 31, 62], 0.9) == 52.7


@pytest.mark.parametrize("module", ["runbook_performance.py", "runbook_trial_stats.py"])
def test_never_imports_the_case_manager_at_module_level(module: str) -> None:
    path = Path(__file__).resolve().parents[1] / "app" / "engine" / module
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            names = [alias.name for alias in node.names]
            source = getattr(node, "module", "") or ""
            assert "case_manager" not in source and not any("case_manager" in n for n in names), module
            assert source not in (".metrics", "metrics"), module
