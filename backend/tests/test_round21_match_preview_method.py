"""R21-RBS part 2: the selection method on the match preview (SPEC 5.2, 5.3, RBS-D21).

``POST /api/runbooks/match-preview`` takes ``method`` (the method in force when absent). A
method other than Rules chooses each case on its code path in a worker thread under the work
slot it shares with Settings Compare and the trial preview (``429 runbook_preview_busy``); AI
picks' close calls are counted, never decided. Only this route takes ``method``.
"""

from __future__ import annotations

import threading
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import runbook_catalog as catalog
from app.engine import runbook_select as RS
from app.models import AppliesWhen, Case, CaseSelectionFacts, Entity
from app.utils import now_utc

from tests.test_round21_selection_contract import scored_available  # noqa: F401 (fixture)
from tests.test_runbook_library_api import definition, make_app


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(make_app(holder)) as client:
        holder["client"] = client
        yield holder


def _case(case_id: str, *, rule: str = "sshd", **kw: Any) -> Case:
    base: dict[str, Any] = dict(
        case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.INVESTIGATE,
        rule_ids=[rule], entity=Entity(type=EntityType.IP, value="203.0.113.7"), status=CaseStatus.NEEDS_HUMAN,
        case_number=f"CASE-{case_id[-3:]}", title=f"Case {case_id}",
        created_at=(now_utc() - timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
        selection_facts=CaseSelectionFacts(recorded_at="2026-12-23T00:00:00Z"),
    )
    base.update(kw)
    return Case(**base)


def _seed(holder: dict[str, Any]) -> None:
    for case in (_case("case-061"), _case("case-062", rule="other_rule"),
                 _case("case-063", rule="vendor_brute", selection_facts=None)):
        holder["client"].portal.call(holder["state"].cases.save, case)


def _body(**extra: Any) -> dict[str, Any]:
    return {"definition": definition("acme-preview", applies_when=AppliesWhen(rule_ids=["sshd"], entity_types=["ip"]),
                                     priority=90), **extra}


def _preview(client: TestClient, **extra: Any) -> Any:
    return client.post("/api/runbooks/match-preview", json=_body(**extra))


@pytest.mark.usefixtures("scored_available")
def test_method_default_in_force(box) -> None:
    client, state = box["client"], box["state"]
    _seed(box)
    assert _preview(client).json()["method"] == "rules"
    client.portal.call(state.update_prefs, state.prefs.model_copy(update={
        "runbooks": state.prefs.runbooks.model_copy(update={
            "selection": state.prefs.runbooks.selection.model_copy(update={"mode": "scored"})})}))
    assert _preview(client).json()["method"] == "scored"


def test_each_method(box) -> None:
    client = box["client"]
    _seed(box)
    rules = _preview(client).json()
    assert rules["method"] == "rules" and rules["close_calls"] == 0 and rules["considered"] == 3
    for method in RS.SELECTION_METHODS:
        body = _preview(client, method=method).json()
        assert body["method"] == method and body["considered"] == 3
        counts = body["counts"]
        assert counts["gets_it"] >= len(body["gets_it"])
    # An exact match always guides under every method (RBS-D3), so the case the previewed
    # runbook wins by its rule is listed under every method.
    for method in RS.SELECTION_METHODS:
        ids = {c["case_id"] for c in _preview(client, method=method).json()["gets_it"]}
        assert "case-061" in ids


def test_ai_close_calls_counted(box, monkeypatch: pytest.MonkeyPatch) -> None:
    client = box["client"]
    _seed(box)
    real = RS.select

    def every_call_close(inputs: Any, entries: Any, context: Any) -> Any:
        chosen = real(inputs, entries, context)
        if context.effective_method == "ai_shortlist":
            from dataclasses import replace

            return replace(chosen, needs_model=True)
        return chosen

    monkeypatch.setattr(RS, "select", every_call_close)
    body = _preview(client, method="ai_shortlist").json()
    assert body["close_calls"] == 3
    assert _preview(client, method="scored").json()["close_calls"] == 0


def test_method_only_on_match_preview_body(box) -> None:
    client = box["client"]
    assert _preview(client, method="nope").status_code == 422
    created = client.post("/api/runbooks", json={"definition": definition("acme-x"), "method": "scored"})
    assert created.status_code == 422
    validated = client.post("/api/runbooks/validate", json={"definition": definition("acme-x"), "method": "scored"})
    assert validated.status_code == 422


def test_non_rules_preview_off_event_loop_busy_429(box, monkeypatch: pytest.MonkeyPatch) -> None:
    client = box["client"]
    _seed(box)
    threads: list[str] = []
    real = catalog._match_preview_cases  # noqa: SLF001

    def where(*args: Any, **kwargs: Any) -> Any:
        threads.append(threading.current_thread().name)
        return real(*args, **kwargs)

    monkeypatch.setattr(catalog, "_match_preview_cases", where)
    loop_thread: list[str] = []

    async def probe() -> None:
        loop_thread.append(threading.current_thread().name)

    client.portal.call(probe)
    assert _preview(client, method="scored").status_code == 200
    assert threads[-1] != loop_thread[0]
    assert _preview(client).status_code == 200
    assert threads[-1] == loop_thread[0]  # Rules runs on the loop, as before.
    monkeypatch.setitem(RS._WORK_SLOTS, "busy", RS.SELECTION_WORK_SLOTS)  # noqa: SLF001
    response = _preview(client, method="scored")
    assert response.status_code == 429 and response.json()["detail"]["code"] == "runbook_preview_busy"
    # Rules never takes a slot.
    assert _preview(client).status_code == 200
