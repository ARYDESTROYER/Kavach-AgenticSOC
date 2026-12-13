"""Round 19 TRIAL acceptance: the blinding rules (SPEC 4.7, critique 2.1).

A record is hidden while its case is open, or closed with a review pending or unknown,
and unclassified. Only whole-trial totals may count a hidden record's answer: nothing
narrower than the whole trial (a rule, source, severity, entity kind, tier, guidance
kind, day, matrix cell or bin) does. Proven three ways: the per-record views hide every
answer; changing only a hidden record's answers changes no field of any response except
the listed whole-trial totals; and every breakdown row's answers equal the sums of the
visible answers over the records the same attribute filter returns (differencing).
"""

from __future__ import annotations

import copy
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models import RunbookTrialIncumbent

from tests.round19_trial_helpers import (
    D1,
    D2,
    CLASSIFIED_FP,
    CLASSIFIED_TP,
    CLOSED_UNLABELLED,
    OPEN,
    REVIEW_PENDING,
    backdate,
    patch_labels,
    record,
    replace,
    start_trial,
)
from tests.test_runbook_trial_api import _app

RID = "acme-blind"
EARLIER = RunbookTrialIncumbent(runbook_id=RID, version=1, status="matched")
OTHER = RunbookTrialIncumbent(runbook_id="op-other", version=2, status="matched")


@pytest.fixture
def blind(monkeypatch) -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        meta = start_trial(client, RID)
        t = meta.trial_id
        backdate(client, RID, t, days=3)
        records = [
            # Classified, shown.
            record(t, 1, normal="person", trial="close", rule="r1", severity="high", source_id="src-a",
                   entity_kind="ip", tier=1, incumbent=EARLIER, day=D1),
            record(t, 2, normal="person", trial="person", rule="r1", severity="low", source_id="src-b",
                   entity_kind="host", tier=2, incumbent=OTHER, day=D2),
            record(t, 6, normal="close", trial="person", rule="r2", severity="high", source_id="src-a",
                   entity_kind="ip", tier=1, incumbent=None, day=D2),
            # Hidden: open, and closed with a review pending.
            record(t, 3, normal="person", trial="close", rule="r1", severity="high", source_id="src-a",
                   entity_kind="ip", tier=1, incumbent=EARLIER, day=D1,
                   live_confidence=0.55, trial_confidence=0.97, live_risk=20, trial_risk=90,
                   live_tools={"es_query": 9}, trial_tools={"rag_retrieve": 4}),
            record(t, 4, normal="close", trial="person", rule="r2", severity="low", source_id="src-b",
                   entity_kind="host", tier=2, incumbent=OTHER, day=D2, review_id="rev-4"),
            # Closed with no label and none to come: shown, unlabelled.
            record(t, 5, normal="close", trial="person", rule="r2", severity="low", source_id="src-b",
                   entity_kind="host", tier=3, incumbent=None, day=D1),
        ]
        from tests.round19_trial_helpers import install

        install(client, records)
        labels = patch_labels(monkeypatch, {
            "case-001": CLASSIFIED_FP, "case-002": CLASSIFIED_TP, "case-006": CLASSIFIED_FP,
            "case-003": OPEN, "case-004": REVIEW_PENDING, "case-005": CLOSED_UNLABELLED,
        })
        holder.update(client=client, trial_id=t, labels=labels)
        yield holder


HIDDEN = {"case-003", "case-004"}
ANSWERS = ("verdict", "action", "status", "cost_usd", "confidence", "risk_score", "seconds", "calls", "tokens",
           "tool_steps", "tools")
ANSWER_FILTERS = {
    "disagreement": ["true", "false"],
    "normal_action": ["close", "escalate", "person"],
    "trial_action": ["close", "escalate", "person"],
    "verdict_cell": [f"{a}:{b}" for a in ("FALSE_POSITIVE", "TRUE_POSITIVE", "NEEDS_HUMAN", "none")
                     for b in ("FALSE_POSITIVE", "TRUE_POSITIVE", "NEEDS_HUMAN", "none")],
}


def _records(client: TestClient, **params: Any) -> dict[str, Any]:
    response = client.get(f"/api/runbooks/{RID}/trial/records", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _telemetry(client: TestClient) -> dict[str, Any]:
    response = client.get(f"/api/runbooks/{RID}/trial/telemetry")
    assert response.status_code == 200, response.text
    return response.json()


def _view(client: TestClient) -> dict[str, Any]:
    response = client.get(f"/api/runbooks/{RID}/trial")
    assert response.status_code == 200, response.text
    return response.json()


# --------------------------------------------------------------------------- #
# Per-record fields
# --------------------------------------------------------------------------- #
def test_a_hidden_record_shows_no_answer_and_no_lookups(blind) -> None:
    client = blind["client"]
    rows = {r["case_id"]: r for r in _records(client)["records"]}
    for case_id in HIDDEN:
        row = rows[case_id]
        for arm in ("normal", "with_trial"):
            assert row[arm]["hidden"] == "until_closed"
            assert all(row[arm][name] is None for name in ANSWERS), row[arm]
        assert row["lookups"] is None and row["review_requested"] is None
        # Attributes are not answers: they stay.
        assert row["day"] and row["severity"] and row["source_id"] and row["entity_kind"]
    shown = rows["case-001"]
    assert shown["with_trial"]["confidence"] == 0.9 and shown["with_trial"]["tool_steps"] == 4
    assert shown["normal"]["tools"] == {"enrich": 1, "es_query": 2}


def test_answer_filters_never_return_a_hidden_record(blind) -> None:
    client = blind["client"]
    for name, values in ANSWER_FILTERS.items():
        for value in values:
            page = _records(client, **{name: value})
            assert not HIDDEN & {r["case_id"] for r in page["records"]}, (name, value)


def test_hidden_by_blinding_never_depends_on_the_answer_filters_value(blind) -> None:
    client = blind["client"]
    assert _records(client)["hidden_by_blinding"] == 0
    seen = {_records(client, **{name: value})["hidden_by_blinding"]
            for name, values in ANSWER_FILTERS.items() for value in values}
    assert seen == {2}
    # With an attribute filter too: the hidden ones that match it.
    assert {_records(client, rule="r1", **{"normal_action": v})["hidden_by_blinding"]
            for v in ("close", "person", "escalate")} == {1}


# --------------------------------------------------------------------------- #
# The telemetry and the view: hidden answers only in whole-trial totals
# --------------------------------------------------------------------------- #
def test_the_narrow_figures_count_only_cases_that_can_be_shown(blind) -> None:
    client = blind["client"]
    telemetry = _telemetry(client)
    assert telemetry["paired"] == 6 and telemetry["blinded"] == 2
    assert telemetry["matrix_n"] == 4 and telemetry["matrix_hidden"] == 2
    assert telemetry["verdict_decision_hidden"] == 2 and sum(telemetry["verdict_decision"].values()) == 4
    assert sum(cell["count"] for cell in telemetry["action_matrix"]) == 4
    assert sum(cell["count"] for cell in telemetry["verdict_matrix"]) == 4
    for dist in telemetry["distributions"]:
        assert dist["n_normal"] + dist["missing_normal"] == 4
    days = {d["day"]: d for d in telemetry["days"] if d["recorded"]}
    assert days[D1]["blinded"] == 1 and days[D2]["blinded"] == 1
    # Whole-trial totals may count them: the funnel's disagreements.
    funnel = {step["key"]: step for step in telemetry["funnel"]}
    assert funnel["disagreed"]["count"] == 5
    view = _view(client)
    rows = {r["rule"]: r for r in view["per_rule"]}
    assert rows["r1"]["paired"] == 3 and rows["r1"]["blinded"] == 1 and rows["r1"]["discordant"] == 1
    assert rows["r2"]["paired"] == 3 and rows["r2"]["blinded"] == 1 and rows["r2"]["discordant"] == 2
    assert all(row["waiting"] == 0 for row in view["incumbents"])
    assert sum(row["blinded"] for row in view["incumbents"]) == 2


_TOTALS_VIEW = ("reading", "normal", "with_trial", "disagreements", "test", "people", "spend_usd", "progress",
                "generated_at", "trial")
_TOTALS_TELEMETRY = ("funnel", "reviews", "spend", "limits", "generated_at")


def _strip(body: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    out = copy.deepcopy(body)
    for key in keys:
        out.pop(key, None)
    for day in out.get("days", []):
        for key in ("reading", "reading_paired", "b", "c"):
            day.pop(key, None)  # the stored snapshot: as computed that day (a whole-trial total)
    return out


@pytest.mark.parametrize("case_number", [3, 4])
def test_changing_only_a_hidden_records_answers_changes_no_narrow_figure(blind, case_number) -> None:
    client, trial_id = blind["client"], blind["trial_id"]
    before_view = _strip(_view(client), _TOTALS_VIEW)
    before_telemetry = _strip(_telemetry(client), _TOTALS_TELEMETRY)
    before_records = _records(client)
    before_waiting = {r["case_id"] for r in _records(client, people="waiting")["records"]}
    before_filtered = {(name, value): [r["case_id"] for r in _records(client, **{name: value})["records"]]
                       for name, values in ANSWER_FILTERS.items() for value in values}
    replace(client, trial_id, f"rbt-{case_number:016x}",
            live={"verdict": "TRUE_POSITIVE", "action": "escalate", "offline_action": "escalate",
                  "cost_usd": 9.0, "confidence": 0.11, "risk_score": 99.0, "seconds": 999.0, "calls": 77,
                  "tokens": 123_456, "tools": {"other": 5}},
            shadow={"verdict": "FALSE_POSITIVE", "action": "close", "cost_usd": 7.0, "confidence": 0.12,
                    "risk_score": 1.0, "seconds": 1.0, "calls": 66, "tokens": 654_321,
                    "tools": {"enrich": 8}})
    assert _strip(_view(client), _TOTALS_VIEW) == before_view
    assert _strip(_telemetry(client), _TOTALS_TELEMETRY) == before_telemetry
    after_records = _records(client)
    assert after_records["records"] == before_records["records"]
    assert {r["case_id"] for r in _records(client, people="waiting")["records"]} == before_waiting
    for (name, value), ids in before_filtered.items():
        assert [r["case_id"] for r in _records(client, **{name: value})["records"]] == ids


def _visible_sums(rows: list[dict[str, Any]]) -> dict[str, int]:
    shown = [r for r in rows if r["with_trial"]["hidden"] is None and r["with_trial"]["action"]]
    disc = [r for r in shown if (r["normal"]["action"] == "close") != (r["with_trial"]["action"] == "close")]
    return {
        "shown": len(shown),
        "discordant": len(disc),
        "normal_close": sum(1 for r in shown if r["normal"]["action"] == "close"),
        "trial_close": sum(1 for r in shown if r["with_trial"]["action"] == "close"),
        "trial_right": sum(1 for r in disc if (r["people"] == "false_positive") == (r["with_trial"]["action"] == "close")
                           and r["people"]),
        "normal_right": sum(1 for r in disc if (r["people"] == "false_positive") == (r["normal"]["action"] == "close")
                            and r["people"]),
        "unlabelled": sum(1 for r in disc if r["people"] is None),
    }


_FILTER_OF = {"rule": "rule", "severity": "severity", "source": "source_id", "entity_kind": "entity_kind",
              "tier": "tier", "incumbent": "incumbent"}


def test_every_breakdown_row_equals_the_visible_answers_of_its_filter(blind) -> None:
    client = blind["client"]
    telemetry = _telemetry(client)
    for key, rows in telemetry["breakdowns"].items():
        assert rows, key
        for row in rows:
            page = _records(client, **{_FILTER_OF[key]: row["key"]})
            sums = _visible_sums(page["records"])
            assert page["filtered_total"] == row["paired"], (key, row)
            assert row["paired"] - row["blinded"] == row["shown"] == sums["shown"], (key, row)
            for name in ("discordant", "normal_close", "trial_close", "trial_right", "normal_right", "unlabelled"):
                assert row[name] == sums[name], (key, row, name)
    # The Round 17 rows follow the same rule.
    view = _view(client)
    for row in view["per_rule"]:
        sums = _visible_sums(_records(client, rule=row["rule"])["records"])
        assert (row["discordant"], row["trial_right"], row["normal_right"]) == (
            sums["discordant"], sums["trial_right"], sums["normal_right"])
    for row in view["incumbents"]:
        sums = _visible_sums(_records(client, incumbent=row["kind"])["records"])
        assert (row["discordant"], row["trial_right"], row["normal_right"]) == (
            sums["discordant"], sums["trial_right"], sums["normal_right"])
