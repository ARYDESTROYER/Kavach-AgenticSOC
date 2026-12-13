"""Round 19 TRIAL: the records route's filters, sorts and keyset cursor (SPEC 4.1).

Each filter and ``filtered_total``; the sorts over immutable record fields; the version
2 cursor is a keyset bound to the filters and the sort (no row repeats when a label
arrives between two pages); a version 1 cursor, a cursor of other filters and an
unknown ``after`` answer 400; an unknown value or a repeated filter 422; row-level scope
409; a filtered request reads every label of the trial in one read, an unfiltered one
only its page's labels.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models import RunbookTrialIncumbent

from tests.round19_trial_helpers import (
    CLASSIFIED_FP,
    CLASSIFIED_TP,
    CLOSED_UNLABELLED,
    D1,
    D2,
    OPEN,
    backdate,
    install,
    patch_labels,
    record,
    start_trial,
)
from tests.test_runbook_trial_api import _app

RID = "acme-filters"


@pytest.fixture
def box(monkeypatch) -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        meta = start_trial(client, RID)
        backdate(client, RID, meta.trial_id, days=3)
        t = meta.trial_id
        other = RunbookTrialIncumbent(runbook_id="op-other", version=1, status="matched")
        records = [
            record(t, 1, normal="person", trial="close", rule="r1", day=D1, severity="high", tier=1),
            record(t, 2, normal="close", trial="close", rule="r2", day=D2, severity="low", tier=2,
                   source_id="src-b", entity_kind="host", incumbent=other),
            record(t, 3, normal="person", trial="close", rule="r1", day=D2, severity=None, tier=None,
                   source_id=None, entity_kind=None),
            record(t, 4, normal="close", trial="person", rule="r3", day=D1, status="timeout", excluded=True,
                   reason="timeout"),
            record(t, 5, normal="person", trial="person", rule="r2", day=D2, tv="TRUE_POSITIVE"),
        ]
        install(client, records)
        labels = patch_labels(monkeypatch, {
            "case-001": CLASSIFIED_FP, "case-002": CLASSIFIED_TP, "case-003": OPEN,
            "case-004": CLOSED_UNLABELLED, "case-005": CLOSED_UNLABELLED,
        })
        holder.update(client=client, trial_id=t, labels=labels)
        yield holder


def _ids(client: TestClient, **params: Any) -> list[str]:
    response = client.get(f"/api/runbooks/{RID}/trial/records", params=params)
    assert response.status_code == 200, response.text
    return [r["case_id"] for r in response.json()["records"]]


def _page(client: TestClient, **params: Any) -> dict[str, Any]:
    response = client.get(f"/api/runbooks/{RID}/trial/records", params=params)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize(("params", "expected"), [
    ({"rule": "r1"}, {"case-001", "case-003"}),
    ({"day": D1}, {"case-001", "case-004"}),
    ({"incumbent": "other_runbook"}, {"case-002"}),
    ({"incumbent": "none"}, {"case-001", "case-003", "case-004", "case-005"}),
    ({"severity": "low"}, {"case-002"}),
    ({"severity": "not_recorded"}, {"case-003"}),
    ({"source_id": "src-b"}, {"case-002"}),
    ({"entity_kind": "host"}, {"case-002"}),
    ({"tier": "2"}, {"case-002"}),
    ({"people": "false_positive"}, {"case-001"}),
    ({"people": "true_positive"}, {"case-002"}),
    ({"people": "waiting"}, {"case-003"}),
    ({"people": "unlabelled"}, {"case-004", "case-005"}),
    ({"excluded": "true"}, {"case-004"}),
    ({"excluded": "timeout"}, {"case-004"}),
    ({"excluded": "false"}, {"case-001", "case-002", "case-003", "case-005"}),
    ({"disagreement": "true"}, {"case-001"}),
    ({"disagreement": "false"}, {"case-002", "case-005"}),
    ({"normal_action": "close"}, {"case-002"}),
    ({"trial_action": "close"}, {"case-001", "case-002"}),
    ({"verdict_cell": "NEEDS_HUMAN:TRUE_POSITIVE"}, {"case-005"}),
    ({"rule": "r2", "normal_action": "person"}, {"case-005"}),
])
def test_each_filter(box, params, expected) -> None:
    page = _page(box["client"], **params)
    assert {r["case_id"] for r in page["records"]} == expected
    assert page["filtered_total"] == len(expected) and page["total"] == 5


def test_hidden_by_blinding_counts_hidden_pairs_matching_the_attribute_filters(box) -> None:
    client = box["client"]
    assert _page(client, rule="r1")["hidden_by_blinding"] == 0  # no answer filter
    assert _page(client, rule="r1", trial_action="close")["hidden_by_blinding"] == 1
    assert _page(client, rule="r2", trial_action="close")["hidden_by_blinding"] == 0


@pytest.mark.parametrize(("sort", "expected"), [
    ("newest", ["case-005", "case-003", "case-002", "case-004", "case-001"]),
    ("oldest", ["case-001", "case-004", "case-002", "case-003", "case-005"]),
    ("rule", ["case-003", "case-001", "case-005", "case-002", "case-004"]),
    ("case", ["case-001", "case-002", "case-003", "case-004", "case-005"]),
])
def test_sorts_are_over_record_fields(box, sort, expected) -> None:
    assert _ids(box["client"], sort=sort) == expected


@pytest.mark.parametrize("params", [
    {"incumbent": "earlier"}, {"tier": "7"}, {"people": "maybe"}, {"excluded": "perhaps"},
    {"disagreement": "yes"}, {"normal_action": "ignore"}, {"verdict_cell": "FALSE_POSITIVE"},
    {"verdict_cell": "MAYBE:none"}, {"day": "yesterday"}, {"sort": "random"}, {"rule": "x" * 257},
])
def test_an_unknown_value_is_refused(box, params) -> None:
    response = box["client"].get(f"/api/runbooks/{RID}/trial/records", params=params)
    assert response.status_code == 422 and response.json()["detail"]["code"] == "runbook_invalid"


def test_a_repeated_filter_is_refused(box) -> None:
    response = box["client"].get(f"/api/runbooks/{RID}/trial/records?rule=r1&rule=r2")
    assert response.status_code == 422


def _many(box: dict[str, Any], n: int) -> None:
    client, t = box["client"], box["trial_id"]
    install(client, [record(t, 100 + i, normal="person", trial="person", rule="bulk", day=D2,
                            sampled_at=f"{D2}T11:{i // 60:02d}:{i % 60:02d}Z") for i in range(n)])
    for i in range(n):
        box["labels"].labels[f"case-{100 + i:03d}"] = CLOSED_UNLABELLED


def test_the_keyset_cursor_never_repeats_a_row_when_a_label_arrives(box) -> None:
    client = box["client"]
    _many(box, 70)
    first = _page(client, people="unlabelled")
    assert len(first["records"]) == 50 and first["next_cursor"]
    shown = [r["case_id"] for r in first["records"]]
    # A label arrives for a row of the first page between the two pages.
    box["labels"].labels[shown[0]] = CLASSIFIED_FP
    second = _page(client, people="unlabelled", cursor=first["next_cursor"])
    assert not set(shown) & {r["case_id"] for r in second["records"]}
    assert len(shown) + len(second["records"]) == 72  # 70 bulk + case-004 + case-005
    # The cursor is bound to its filters and sort.
    other = client.get(f"/api/runbooks/{RID}/trial/records",
                       params={"people": "waiting", "cursor": first["next_cursor"]})
    assert other.status_code == 400 and other.json()["detail"]["code"] == "runbook_trial_cursor_invalid"


def _forge(state: Any, payload: dict[str, Any]) -> str:
    from app.api.routes_runbook_trials import _encode_cursor

    return _encode_cursor(state, payload)


def test_a_version_one_cursor_and_an_unknown_after_are_refused(box) -> None:
    client = box["client"]
    state = client.app.state.tlsoc
    sub = hashlib.sha256(b"").hexdigest()
    v1 = _forge(state, {"v": 1, "t": box["trial_id"], "o": 50, "sub": sub, "d": ""})
    assert client.get(f"/api/runbooks/{RID}/trial/records", params={"cursor": v1}).status_code == 400
    from app.api.routes_runbook_trials import _filters_hash

    unknown = _forge(state, {"v": 2, "t": box["trial_id"], "f": _filters_hash({}, "newest"),
                             "after": "rbt-ffffffffffffffff", "sub": sub, "d": ""})
    response = client.get(f"/api/runbooks/{RID}/trial/records", params={"cursor": unknown})
    assert response.status_code == 400 and response.json()["detail"]["code"] == "runbook_trial_cursor_invalid"
    body = base64.urlsafe_b64encode(b'{"v":2}').decode().rstrip("=")
    signature = base64.urlsafe_b64encode(hmac.new(b"wrong", body.encode(), hashlib.sha256).digest()).decode()
    assert client.get(f"/api/runbooks/{RID}/trial/records",
                      params={"cursor": f"{body}.{signature.rstrip('=')}"}).status_code == 400
    _ = json  # imported for the payload shape above


def test_a_filtered_request_reads_every_label_once_and_an_unfiltered_one_its_page(box) -> None:
    client = box["client"]
    _many(box, 60)
    box["labels"].reads.clear()
    _page(client, rule="r1")
    assert box["labels"].reads == [65]
    box["labels"].reads.clear()
    _page(client)
    assert box["labels"].reads == [50]


def test_row_level_scope_hides_the_records(box, monkeypatch) -> None:
    from app.api import routes_runbooks

    monkeypatch.setattr(routes_runbooks, "_object_scoped", lambda _state, _request: True)
    response = box["client"].get(f"/api/runbooks/{RID}/trial/records", params={"rule": "r1"})
    assert response.status_code == 409 and response.json()["detail"]["code"] == "runbook_scope_unsupported"


def test_the_record_view_carries_the_round_19_fields(box) -> None:
    row = next(r for r in _page(box["client"], rule="r2")["records"] if r["case_id"] == "case-002")
    assert row["day"] == D2 and row["tier"] == 2 and row["severity"] == "low"
    assert row["source_id"] == "src-b" and row["source_label"] is None  # no such source configured
    assert row["entity_kind"] == "host"
    assert row["normal"]["calls"] == 4 and row["normal"]["tokens"] == 8_000
    assert row["with_trial"]["seconds"] == 35.0 and row["with_trial"]["tool_steps"] == 4
