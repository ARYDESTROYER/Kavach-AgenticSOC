"""Round 19 TRIAL: the Demo trial data (SPEC section 6).

The Demo trial's records spread over its days (never before their case was created), its day documents carry their reading
snapshots, the records carry the Round 19 fields, and two display-only runbooks show the
Trial a change chooser, the Move back to trial preview and a draft's Start trial, while
staying out of the Demo's published catalog (no Demo case is guided or matched by them,
so the Demo pins hold).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.config import Preferences
from app.engine import demo_runbook_trial as demo_trial
from app.engine import runbook_trial as RT

from tests.test_runbook_trial_demo import SEED, _seeded, client, demo  # noqa: F401 - fixtures

RID = demo_trial.DEMO_TRIAL_RUNBOOK_ID


def test_the_records_span_the_trials_days() -> None:
    cases, now_ms = _seeded()
    now = datetime.fromtimestamp(now_ms / 1000, tz=timezone.utc)
    meta = demo_trial.demo_trial_meta(seed=SEED, now=now, content_hash="h")
    started = now - timedelta(days=demo_trial.DEMO_TRIAL_DAYS)
    records = demo_trial.demo_trial_records(meta, cases, seed=SEED, prefs=Preferences(), started=started, now=now)
    again = demo_trial.demo_trial_records(meta, cases, seed=SEED, prefs=Preferences(), started=started, now=now)
    assert [r.model_dump() for r in records] == [r.model_dump() for r in again]
    # Spread over the days its cases exist on (review DEMO-3: never before a case).
    assert len({r.day for r in records}) >= 3
    for record in records:
        assert meta.started_at <= record.sampled_at <= (now - timedelta(minutes=1)).isoformat().replace("+00:00", "Z")
        assert record.entity_kind and record.live.calls == 4 and record.live.tools == {"enrich": 1, "es_query": 2}
        if record.shadow.status == "ok":
            assert record.shadow.tools in ({"enrich": 1, "es_query": 3}, {"es_query": 1})


def test_no_record_is_sampled_before_its_case_existed() -> None:
    """Round 19 review DEMO-3: a record's moment is spread over the trial's days but
    never before its case was created (at least three minutes after it), and never
    later than one minute before now."""
    cases, now_ms = _seeded()
    now = datetime.fromtimestamp(now_ms / 1000, tz=timezone.utc)
    meta = demo_trial.demo_trial_meta(seed=SEED, now=now, content_hash="h")
    started = now - timedelta(days=demo_trial.DEMO_TRIAL_DAYS)
    records = demo_trial.demo_trial_records(meta, cases, seed=SEED, prefs=Preferences(), started=started, now=now)
    created = {c.case_id: datetime.fromisoformat(str(c.created_at).replace("Z", "+00:00")) for c in cases}
    latest = now - timedelta(minutes=1)
    assert records
    for record in records:
        sampled = datetime.fromisoformat(record.sampled_at.replace("Z", "+00:00"))
        born = created[record.case_id]
        assert sampled >= born, (record.case_number, record.sampled_at)
        if born + timedelta(minutes=demo_trial.DEMO_SAMPLED_AFTER_MINUTES) <= latest:
            assert sampled >= born + timedelta(minutes=demo_trial.DEMO_SAMPLED_AFTER_MINUTES)
        # A case created within the last minute is sampled at its creation.
        assert sampled <= latest if born <= latest else sampled == born
    first_case_day = min(created[r.case_id] for r in records).date().isoformat()
    days = demo_trial.demo_trial_days(meta, records, now=now, zone="UTC")
    # No day matches or samples a case before the Demo's cases existed, and the
    # illustrative skips fall only on days that have records.
    assert all(doc["population"] == 0 and doc["sampled"] == 0 and not doc["skipped"] and not doc["cap_reached"]
               for day, doc in days.items() if day < first_case_day)
    assert all(doc["sampled"] > 0 for doc in days.values() if doc["population"] > 0)
    record_days = {r.day for r in records}
    assert all(day in record_days for day, doc in days.items() if doc["skipped"])
    # The cap is reached on one day, a day with separate investigations, which holds
    # exactly the cap the seed gives the trial; no other day passes it.
    capped = [doc for doc in days.values() if doc["cap_reached"]]
    assert len(capped) == 1 and capped[0]["sampled"] > 0 and capped[0]["skipped"].get("cap_trial") == 1
    cap = demo_trial.demo_trial_cap(days)
    assert capped[0]["shadows"] == cap and all(doc["shadows"] <= cap for doc in days.values())


def test_the_day_documents_carry_counts_skips_and_snapshots(demo: TestClient) -> None:
    state = demo.app.state.tlsoc
    meta = demo.portal.call(state.runbook_trials.current, RID)
    assert meta is not None
    assert meta.counters.skipped.get("above_rate", 0) >= 2 and meta.counters.skipped.get("cap_trial") == 1
    assert meta.counters.cap_days == 1 and meta.counters.spend_usd == 0.0
    assert set(meta.counters.roles) == {"router", "investigator"} and "demo-model" in meta.counters.models
    telemetry = demo.get(f"/api/runbooks/{RID}/trial/telemetry").json()
    days = telemetry["days"]
    assert len(days) >= demo_trial.DEMO_TRIAL_DAYS
    assert sum(1 for d in days if d["recorded"]) >= 3
    # Review DEMO-3: the cap is reached on a day with records, which holds exactly the
    # trial's cases a day; no day matches a case without a record of that day.
    capped = [d for d in days if d["cap_reached"]]
    assert len(capped) == 1 and capped[0]["recorded"] > 0
    assert capped[0]["shadows"] == meta.settings.max_cases_per_day
    assert all(d["recorded"] > 0 for d in days if d["population"])
    snaps = [d for d in days if d["reading"] is not None]
    assert snaps and snaps[-1]["reading_paired"] >= 1
    funnel = {step["key"]: step for step in telemetry["funnel"]}
    assert funnel["sampled"]["reasons"]["cap_trial"] == 1
    assert funnel["matched"]["count"] == funnel["sampled"]["count"] + sum(funnel["sampled"]["reasons"].values())
    assert telemetry["breakdowns"]["entity_kind"]
    assert [s["step_id"] for s in telemetry["step_use"]] == ["hosts-ports", "previous-scans"]
    assert telemetry["step_use"][0]["investigator_tool"] == "es_query"
    assert telemetry["step_use"][1]["investigator_tool"] is None


def test_demo_records_name_their_seeded_source(demo: TestClient) -> None:
    from app.engine.demo_generator import DEMO_SOURCE_NAMES

    page = demo.get(f"/api/runbooks/{RID}/trial/records").json()
    named = [r for r in page["records"] if r["source_id"] in DEMO_SOURCE_NAMES]
    assert named and all(r["source_label"] == DEMO_SOURCE_NAMES[r["source_id"]] for r in named)
    telemetry = demo.get(f"/api/runbooks/{RID}/trial/telemetry").json()
    rows = [row for row in telemetry["breakdowns"]["source"] if row["key"] in DEMO_SOURCE_NAMES]
    assert rows and all(row["label"] == DEMO_SOURCE_NAMES[row["key"]] for row in rows)


def test_the_display_only_runbooks_are_listed_and_never_published_to_the_catalog(demo: TestClient) -> None:
    state = demo.app.state.tlsoc
    rows = {r["id"]: r for r in demo.get("/api/runbooks").json()["runbooks"]}
    assert rows[demo_trial.DEMO_TUNED_ID]["state"] == "published"
    assert rows[demo_trial.DEMO_SENDER_ID]["draft_version"] == 2
    published = demo.portal.call(state.runbook_library_view.published_catalog)
    ids = {p.runbook.id for p in published}
    assert demo_trial.DEMO_TUNED_ID not in ids and demo_trial.DEMO_SENDER_ID not in ids
    tuned = demo.get(f"/api/runbooks/{demo_trial.DEMO_TUNED_ID}").json()
    assert tuned["return_to_trial"]["eligible"] is True
    assert [v["version"] for v in tuned["versions"]] == [2, 1]
    sender = demo.get(f"/api/runbooks/{demo_trial.DEMO_SENDER_ID}").json()
    assert sender["trial_eligibility"]["eligible"] is True
    preview = demo.get(f"/api/runbooks/{demo_trial.DEMO_TUNED_ID}/trial/preview",
                       params={"mode": "return"}).json()
    assert preview["version"] == 3 and preview["live_version"] == 2
    options = {o["meanwhile"]: o for o in preview["meanwhile_options"]}
    assert options["previous"]["available"] is True and options["previous"]["version"] == 1
    assert options["none"]["available"] is True
    performance = demo.get(f"/api/runbooks/{demo_trial.DEMO_TUNED_ID}/performance").json()
    assert performance["runs"]["started"] == 0
    # A write is still refused in Demo Mode.
    response = demo.post(f"/api/runbooks/{demo_trial.DEMO_TUNED_ID}/return-to-trial", json={
        "expected_revision": tuned["revision"], "version": 2, "content_hash": tuned["live"]["content_hash"],
        "reason": "why"})
    assert response.status_code == 409 and response.json()["detail"]["code"] == "runbook_demo_readonly"


def test_the_draft_of_the_sender_checks_copy_is_eligible() -> None:
    now = datetime(2026, 12, 13, 9, 0, tzinfo=timezone.utc)
    record = demo_trial.demo_display_runbooks(now)[demo_trial.DEMO_SENDER_ID]
    draft = record.runbook.draft
    assert draft is not None and draft.version == 2
    eligibility = RT.trial_eligibility(draft.definition, runbook_id=demo_trial.DEMO_SENDER_ID, version=2,
                                       origin="operator", prefs=Preferences(), state="draft")
    assert eligibility.eligible, eligibility.message


def test_the_trial_helpers_never_change_the_seeded_cases() -> None:
    """The Demo trial helpers read the seeded cases (``demo_generator`` output); they
    never change them, so the existing Demo pins hold."""
    cases, now_ms = _seeded()
    before = [c.model_dump() for c in cases]
    now = datetime.fromtimestamp(now_ms / 1000, tz=timezone.utc)
    meta = demo_trial.demo_trial_meta(seed=SEED, now=now, content_hash="h")
    records = demo_trial.demo_trial_records(meta, cases, seed=SEED, prefs=Preferences(),
                                            started=now - timedelta(days=demo_trial.DEMO_TRIAL_DAYS), now=now)
    demo_trial.demo_trial_days(meta, records, now=now, zone="UTC")
    assert [c.model_dump() for c in cases] == before
