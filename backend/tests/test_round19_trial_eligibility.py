"""Round 19 TRIAL: the eligibility rules (SPEC 4.4, D5).

``same_as_live`` refuses a trial whose text is the live version's (the restored live
version as a draft: the detail's reason and the start's 422); the detail's
``return_to_trial`` gives each reason; the guidance limit of a returned version is
measured with its own number (the next one), since the investigator rendering carries
the version label.
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Preferences
from app.engine import runbook_catalog as catalog
from app.engine import runbook_trial as RT
from app.engine.runbook_model import builtin_runbook, prompt_chars
from app.models import AppliesWhen
from app.stores.runbook_library import StoredRunbook

from tests.test_runbook_library_api import BASE_BUILTIN, create, publish
from tests.test_runbook_trial_api import RULES, _app, _detail, _start


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


def test_a_draft_with_the_live_text_cannot_start_a_trial(box) -> None:
    client = box["client"]
    create(client, "acme-same", applies_when=RULES)
    publish(client, "acme-same")
    detail = _detail(client, "acme-same")
    restored = client.post("/api/runbooks/acme-same/versions/1/restore",
                           json={"expected_revision": detail["revision"]})
    assert restored.status_code == 200
    eligibility = restored.json()["trial_eligibility"]
    assert eligibility == {"eligible": False, "reason": "same_as_live",
                           "message": RT.INELIGIBLE_MESSAGES["same_as_live"]}
    response = _start(client, "acme-same")
    assert response.status_code == 422
    assert response.json()["detail"]["reason"] == "same_as_live"


def test_the_detail_says_why_the_live_version_cannot_move_back(box) -> None:
    client = box["client"]
    # A built-in: no Move back to trial at all.
    assert _detail(client, BASE_BUILTIN)["return_to_trial"] is None
    # Never published: nothing live to move back.
    create(client, "acme-draft", applies_when=RULES)
    assert _detail(client, "acme-draft")["return_to_trial"] is None
    # Live and eligible.
    create(client, "acme-live", applies_when=RULES)
    publish(client, "acme-live")
    assert _detail(client, "acme-live")["return_to_trial"]["eligible"] is True
    # A version after the verdict: never given to the investigator.
    create(client, "acme-after", applies_when=AppliesWhen(rule_ids=["linux_auth"], verdicts=["FALSE_POSITIVE"]))
    publish(client, "acme-after")
    assert _detail(client, "acme-after")["return_to_trial"]["reason"] == "after_verdict"
    # A fallback.
    create(client, "acme-always", applies_when=AppliesWhen(always=True))
    publish(client, "acme-always")
    assert _detail(client, "acme-always")["return_to_trial"]["reason"] == "fallback"


@pytest.mark.parametrize(("doc_kind", "reason"), [
    ("builtin", "builtin"), ("never", "not_published"), ("working", "has_working_version"),
])
def test_return_eligibility_reasons(doc_kind: str, reason: str) -> None:
    defn = builtin_runbook(BASE_BUILTIN).definition.model_copy(update={"id": "acme-rules"})
    if doc_kind == "builtin":
        doc = StoredRunbook(id=BASE_BUILTIN, versions=[catalog.new_version(
            builtin_runbook(BASE_BUILTIN).definition, number=1, state="published", author="a", now="t")])
    elif doc_kind == "never":
        doc = StoredRunbook(id="acme-rules", versions=[catalog.new_version(defn, number=1, state="draft",
                                                                           author="a", now="t")])
    else:
        doc = StoredRunbook(id="acme-rules", versions=[
            catalog.new_version(defn, number=1, state="published", author="a", now="t"),
            catalog.new_version(defn, number=2, state="draft", author="a", now="t"),
        ])
    eligibility = RT.return_eligibility(doc, prefs=Preferences(), active_trial=False, meanwhile_hash=None)
    assert eligibility.reason == reason and eligibility.message == RT.INELIGIBLE_MESSAGES[reason]


def test_a_running_trial_is_named_after_the_working_version() -> None:
    defn = builtin_runbook(BASE_BUILTIN).definition.model_copy(update={"id": "acme-rules"})
    doc = StoredRunbook(id="acme-rules", versions=[
        catalog.new_version(defn, number=1, state="published", author="a", now="t")])
    assert RT.return_eligibility(doc, prefs=Preferences(), active_trial=True,
                                 meanwhile_hash=None).reason == "trial_running"


def test_the_guidance_limit_is_measured_with_the_next_version_number() -> None:
    """A live v9 whose rendering fits the limit as v9 can still be over it as v10: the
    trial version is the next number, and the rendering names it."""
    defn = builtin_runbook(BASE_BUILTIN).definition.model_copy(update={"id": "acme-limit"})
    long_summary = ("Check the source carefully and the accounts it tried. " * 80)[:2_700]
    defn = defn.model_copy(update={"summary": long_summary})
    versions = [catalog.new_version(defn.model_copy(update={"title": f"Text {n}"}), number=n, state="superseded",
                                    author="a", now="t") for n in range(1, 9)]
    live = catalog.new_version(defn, number=9, state="published", author="a", now="t")
    doc = StoredRunbook(id="acme-limit", versions=[*versions, live])
    as_nine, as_ten = prompt_chars(live.definition, 9), prompt_chars(live.definition, 10)
    assert as_ten == as_nine + 1
    base = Preferences()

    def prefs(limit: int) -> Preferences:
        return base.model_copy(update={"runbooks": base.runbooks.model_copy(update={
            "investigator_guidance_max_chars": limit})})

    from app.config import runbook_guidance_budget

    if runbook_guidance_budget(prefs(as_nine)) != as_nine:
        pytest.skip("the rendering is below the smallest limit Settings allow")
    over = RT.return_eligibility(doc, prefs=prefs(as_nine), active_trial=False, meanwhile_hash=None)
    assert over.reason == "over_guidance_limit"
    fits = RT.return_eligibility(doc, prefs=prefs(as_ten), active_trial=False, meanwhile_hash=None)
    assert fits.eligible, fits.message


def test_same_as_live_is_checked_after_the_state_and_before_the_rest() -> None:
    defn = builtin_runbook(BASE_BUILTIN).definition.model_copy(update={"id": "acme-order"})
    eligibility = RT.trial_eligibility(defn, runbook_id="acme-order", version=2, origin="operator",
                                       prefs=Preferences(), state="draft", content_hash="a" * 64,
                                       live_hash="a" * 64)
    assert eligibility.reason == "same_as_live"
    # A refusal by state comes first.
    eligibility = RT.trial_eligibility(defn, runbook_id="acme-order", version=2, origin="operator",
                                       prefs=Preferences(), state="published", content_hash="a" * 64,
                                       live_hash="a" * 64)
    assert eligibility.reason == "not_in_review"
