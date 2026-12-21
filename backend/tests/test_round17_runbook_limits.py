"""Round 17: every runbook field limit tenfold, except the titles.

The operator asked for ten times the character limits of everything and all fields in
runbooks, except the title field. These tests pin the new limits at their exact
boundaries (the new maximum is accepted, one more is refused), the titles at their old
limits, a runbook with every field at its new maximum through save, publish and load on
both own-state KV backends and through the API, the storage bounds that grew with the
content, and the prompts: the investigator never reads more than its guidance limit (a
setting, default 6,000 characters, ``test_round17_runbook_guidance.py``; a version over
it is not given to the investigator at all), and the two runbook AI prompts mark every
cut.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import models as m
from app.agents import prompts as P
from app.agents.investigator import GUIDANCE_OVER_BUDGET, select_investigator_runbook
from app.api.routes import CaseAction
from app.api.routes_jobs import CaseLifecycleParams
from app.config import Preferences
from app.engine import runbook_catalog as catalog
from app.engine import runbook_model as RM
from app.engine.runbook_lookup import LOOKUP_LITERAL_MAX_CHARS
from app.engine.runbook_match import MatchableRunbook
from app.es.fake import InMemoryESClient
from app.models import (
    AppliesWhen,
    Cluster,
    DecisionOption,
    Entity,
    LookupTemplate,
    RunbookDefinition,
    RunbookRun,
    RunbookStep,
    StepState,
)
from app.constants import RUNBOOK_RUNS_NS, EntityType
from app.stores import runbook_library as L
from app.stores import runbook_runs as R
from app.stores.memory import EsKVStore
from tests.test_runbook_library_api import make_app

NOW = "2026-12-02T09:00:00+00:00"
ROOT = Path(__file__).resolve().parents[2]


# --------------------------------------------------------------------------- #
# The limits.
# --------------------------------------------------------------------------- #
#: (constant, before Round 17, after). The titles keep their limits.
LIMITS: tuple[tuple[str, int, int], ...] = (
    ("RUNBOOK_MAX_TITLE_CHARS", 120, 120),
    ("RUNBOOK_STEP_MAX_TITLE_CHARS", 160, 160),
    ("RUNBOOK_MAX_SUMMARY_CHARS", 280, 2_800),
    ("RUNBOOK_MAX_USE_WHEN_CHARS", 500, 5_000),
    ("RUNBOOK_MAX_PREREQUISITES_CHARS", 500, 5_000),
    ("RUNBOOK_MAX_STEPS", 40, 400),
    ("RUNBOOK_MAX_RETRIEVAL_QUERIES", 5, 50),
    ("RUNBOOK_MAX_RETRIEVAL_QUERY_CHARS", 200, 2_000),
    ("RUNBOOK_MAX_REFERENCES", 10, 100),
    ("RUNBOOK_MAX_SOURCE_BYTES", 65_536, 655_360),
    ("RUNBOOK_STEP_MAX_INSTRUCTIONS_CHARS", 2_000, 20_000),
    ("RUNBOOK_STEP_MAX_GUIDANCE_CHARS", 300, 3_000),
    ("RUNBOOK_DECISION_MAX_OPTIONS", 6, 60),
    ("RUNBOOK_DECISION_MAX_LABEL_CHARS", 80, 800),
    ("RUNBOOK_APPLIES_MAX_RULES", 50, 500),
    ("RUNBOOK_APPLIES_MAX_RULE_CHARS", 256, 2_560),
    ("RUNBOOK_APPLIES_MAX_MITRE", 50, 500),
    ("RUNBOOK_APPLIES_MAX_SOURCES", 20, 200),
    ("RUNBOOK_APPLIES_MAX_TAGS", 20, 200),
    ("RUNBOOK_APPLIES_MAX_TAG_CHARS", 64, 640),
    ("RUNBOOK_STEP_MAX_NOTE_CHARS", 4_000, 40_000),
    ("RUNBOOK_STEP_MAX_REASON_CHARS", 500, 5_000),
    ("RUNBOOK_STEP_MAX_EVIDENCE", 10, 100),
    ("RUNBOOK_EVIDENCE_MAX_URL_CHARS", 500, 5_000),
    ("RUNBOOK_EVIDENCE_MAX_LABEL_CHARS", 120, 1_200),
    ("RUNBOOK_ACTION_MAX_WHERE_CHARS", 200, 2_000),
    ("RUNBOOK_ACTION_MAX_OUTCOME_CHARS", 500, 5_000),
    ("RUNBOOK_AI_DRAFT_MAX_CHARS", 2_000, 20_000),
    ("RUNBOOK_NOTE_MAX_CHARS", 500, 5_000),
    ("OPEN_STEPS_REASON_MAX_CHARS", 500, 5_000),
    ("RUNBOOK_SOURCE_TRANSPORT_MAX_CHARS", 262_144, 2_621_440),
    ("RUNBOOK_DEFINITION_TRANSPORT_MAX_CHARS", 262_144, 2_621_440),
    ("RUNBOOK_LOOKUP_TRANSPORT_MAX_CHARS", 16_384, 163_840),
    ("RUNBOOK_CASE_DOC_MAX_BYTES", 1_048_576, 10_485_760),
    ("RUNBOOK_CASE_EVIDENCE_MAX_BYTES", 524_288, 5_242_880),
)

#: What stays as it was, and why (models.py says the same).
UNCHANGED: tuple[tuple[str, int], ...] = (
    ("RUNBOOK_MAX_PHASES", 6),               # a fixed vocabulary of six, each once
    ("RUNBOOK_DECISION_MIN_OPTIONS", 2),     # a minimum
    ("RUNBOOK_APPLIES_MAX_STATUSES", 10),    # eight case statuses, each once
    ("RUNBOOK_LOOKUP_MAX_FILTERS", 8),       # what one lookup asks of a log source
    ("RUNBOOK_LOOKUP_MAX_GROUP_BY", 2),
    ("RUNBOOK_LOOKUP_MAX_WINDOW_DAYS", 30),
    ("RUNBOOK_LOOKUP_SEARCH_MAX_ROWS", 20),
    ("RUNBOOK_LOOKUP_TABLE_MAX_CELL_CHARS", 200),  # a lookup result, written by code
    ("RUNBOOK_MIN_REVIEW_DAYS", 30),         # a numeric range
    ("RUNBOOK_MAX_REVIEW_DAYS", 730),
    ("MAX_OPERATOR_RUNBOOKS", 200),          # the library's capacity
    ("MAX_RUNBOOK_VERSIONS", 100),
    ("MAX_RUNS_PER_CASE", 5),
    ("RUNBOOK_LEDGER_MONTH_MAX_BYTES", 524_288),  # ids and counts, never a person's text
    ("RUNBOOK_ID_MAX_CHARS", 64),            # identifier grammars
    ("RUNBOOK_CASE_ID_MAX_CHARS", 128),
)


@pytest.mark.parametrize(("name", "before", "after"), LIMITS)
def test_every_field_limit_is_ten_times_what_it_was_except_the_titles(name: str, before: int, after: int) -> None:
    assert getattr(m, name) == after
    if "TITLE" in name:
        assert after == before
    else:
        assert after == 10 * before


@pytest.mark.parametrize(("name", "value"), UNCHANGED)
def test_the_bounds_that_are_not_field_limits_stay(name: str, value: int) -> None:
    assert getattr(m, name) == value


def test_the_other_modules_raised_their_field_limits_too() -> None:
    assert RM.RUNBOOK_OWNER_MAX_CHARS == 1_200
    assert RM.RUNBOOK_ROLE_MAX_CHARS == 64            # names a role, an identifier
    assert LOOKUP_LITERAL_MAX_CHARS == 2_560
    assert RM.MAX_RUNBOOK_PROMPT_CHARS == 3_000       # a prompt budget, not a field limit
    assert L.RUNBOOK_DOC_MAX_BYTES == 20 * 1024 * 1024
    assert catalog.RUNBOOK_BODY_MAX_BYTES == 5 * 1024 * 1024
    # A source within its transport bound fits the body bound however much JSON escapes.
    assert catalog.RUNBOOK_BODY_MAX_BYTES >= 2 * m.RUNBOOK_SOURCE_TRANSPORT_MAX_CHARS


# --------------------------------------------------------------------------- #
# A runbook with every field at its new maximum.
# --------------------------------------------------------------------------- #
def _text(char: str, n: int) -> str:
    return char * n


def _maximal() -> RunbookDefinition:
    """Every field at its Round 17 maximum: the header texts, each list at its count
    with one value at its length, 400 steps (one Check with the longest instructions
    and guidance, one Lookup with the longest filter value, one Decision with 60
    options of the longest label) and the titles at their unchanged limits."""
    check = RunbookStep(
        id="check", phase="triage", kind="check", title="Q" * 159 + "?",
        instructions=_text("i", 20_000), focus=_text("f", 3_000),
        escalate_if=_text("e", 3_000), benign_if=_text("b", 3_000),
    )
    lookup = RunbookStep(
        id="lookup", phase="triage", kind="lookup", title="How many failures?",
        lookup=LookupTemplate(tool="log_stats", filter={"event.outcome": _text("o", 2_560)}),
    )
    decision = RunbookStep(
        id="decide", phase="investigate", kind="decision", title="Is it confirmed?",
        options=[DecisionOption(id=f"o{i}", label=_text("L", 800) if i == 0 else f"Option {i}") for i in range(60)],
    )
    rest = [RunbookStep(id=f"a{i}", phase="contain", kind="action", title=f"Act {i}") for i in range(397)]
    return RunbookDefinition(
        id="maximal",
        title="T" * 120,
        summary=_text("s", 2_800),
        use_when=_text("u", 5_000),
        prerequisites=_text("p", 5_000),
        owner=_text("o", 1_200),
        applies_when=AppliesWhen(
            rule_ids=[_text("r", 2_560)] + [f"rule-{i}" for i in range(499)],
            mitre=[f"T{1000 + i}" for i in range(500)],
            sources=[f"src-{i}" for i in range(200)],
            any_tags=[_text("g", 640)] + [f"tag-{i}" for i in range(199)],
        ),
        mitre=[f"T{2000 + i}" for i in range(500)],
        phases=["triage", "investigate", "contain"],
        steps=[check, lookup, decision, *rest],
        retrieval_queries=[_text("q", 2_000)] + [f"phrase {i}" for i in range(49)],
        references=["https://example.com/" + _text("a", 5_000 - len("https://example.com/"))]
        + [f"https://example.com/{i}" for i in range(99)],
    )


def test_the_maximal_runbook_is_valid_and_its_markdown_round_trips() -> None:
    defn = _maximal()
    assert len(defn.steps) == 400
    assert RM.validate_runbook(defn) == []
    source = RM.export_runbook_markdown(defn, version=1)
    assert len(source.encode()) <= m.RUNBOOK_MAX_SOURCE_BYTES
    parsed, version, issues = RM.parse_and_validate(source)
    assert issues == [] and version == 1
    assert parsed == RM.normalise_definition(defn)


@pytest.mark.parametrize(("field", "over"), [
    ("summary", {"summary": _text("s", 2_801)}),
    ("use_when", {"use_when": _text("u", 5_001)}),
    ("prerequisites", {"prerequisites": _text("p", 5_001)}),
    ("owner", {"owner": _text("o", 1_201)}),
    ("title", {"title": "T" * 121}),
])
def test_one_character_over_a_header_limit_is_refused(field: str, over: dict[str, Any]) -> None:
    issues = RM.validate_runbook(_maximal().model_copy(update=over))
    assert [(i.path, i.code) for i in issues] == [(field, "too_long")]


def _with_check(**update: Any) -> RunbookDefinition:
    defn = _maximal()
    steps = list(defn.steps)
    steps[0] = steps[0].model_copy(update=update)
    return defn.model_copy(update={"steps": steps})


@pytest.mark.parametrize(("field", "value"), [
    ("instructions", _text("i", 20_001)),
    ("focus", _text("f", 3_001)),
    ("escalate_if", _text("e", 3_001)),
    ("benign_if", _text("b", 3_001)),
    ("title", "Q" * 160 + "?"),
])
def test_one_character_over_a_step_limit_is_refused(field: str, value: str) -> None:
    issues = RM.validate_runbook(_with_check(**{field: value}))
    assert [(i.path, i.code) for i in issues] == [(f"steps[0].{field}", "too_long")]


def test_the_titles_keep_their_limits() -> None:
    """The one exception the operator named: the runbook's title (and a step's title,
    which is a title too) keep their limits."""
    assert RM.validate_runbook(_maximal().model_copy(update={"title": "T" * 120})) == []
    issues = RM.validate_runbook(_maximal().model_copy(update={"title": "T" * 121}))
    assert issues[0].message == "The title is 121 characters; the limit is 120."
    issues = RM.validate_runbook(_with_check(title="Q" * 160 + "?"))
    assert issues[0].message.endswith(" is 161 characters; the limit is 160.")


def test_one_more_step_option_or_list_value_is_refused() -> None:
    defn = _maximal()
    over_steps = defn.model_copy(update={"steps": [*defn.steps, RunbookStep(
        id="one-more", phase="contain", kind="action", title="One more")]})
    assert [i.code for i in RM.validate_runbook(over_steps)] == ["too_many"]
    steps = list(defn.steps)
    steps[2] = steps[2].model_copy(update={"options": [*steps[2].options, DecisionOption(id="o60", label="One more")]})
    assert "too_many" in [i.code for i in RM.validate_runbook(defn.model_copy(update={"steps": steps}))]
    steps = list(defn.steps)
    steps[2] = steps[2].model_copy(update={"options": [
        DecisionOption(id="o0", label=_text("L", 801)), *steps[2].options[1:]]})
    assert [i.code for i in RM.validate_runbook(defn.model_copy(update={"steps": steps}))] == ["too_long"]
    steps = list(defn.steps)
    steps[1] = steps[1].model_copy(update={"lookup": LookupTemplate(
        tool="log_stats", filter={"event.outcome": _text("o", 2_561)})})
    assert [i.path for i in RM.validate_runbook(defn.model_copy(update={"steps": steps}))] == [
        "steps[1].lookup.filter.event.outcome"]


# --------------------------------------------------------------------------- #
# Request bodies at their boundaries.
# --------------------------------------------------------------------------- #
_BODY_FIELDS = (
    (m.RunbookStepUpdate, {"expected_revision": 1}, "note", 40_000),
    (m.RunbookStepUpdate, {"expected_revision": 1}, "reason", 5_000),
    (m.StepActionRecordInput, {}, "where", 2_000),
    (m.StepActionRecordInput, {}, "outcome", 5_000),
    (m.StepEvidenceLinkInput, {"kind": "ticket"}, "label", 1_200),
    (m.RunbookAttachBody, {"runbook_id": "generic-incident"}, "note", 5_000),
    (m.StepDraftConfirmBody, {}, "text", 20_000),
    (m.StepApprovalBody, {"decision": "reject"}, "reason", 5_000),
    (m.RunAbandonBody, {}, "reason", 5_000),
    (m.RunbookRejectBody, {"version": 1}, "reason", 5_000),
    (CaseAction, {"action": "close"}, "open_steps_reason", 5_000),
    (CaseLifecycleParams, {"case_ids": ["case-1"], "action": "close"}, "open_steps_reason", 5_000),
)


@pytest.mark.parametrize(("model", "base", "field", "limit"), _BODY_FIELDS,
                         ids=[f"{b[0].__name__}.{b[2]}" for b in _BODY_FIELDS])
def test_a_request_field_takes_its_new_maximum_and_refuses_one_more(
    model: Any, base: dict[str, Any], field: str, limit: int,
) -> None:
    assert getattr(model.model_validate({**base, field: "w" * limit}), field) == "w" * limit
    with pytest.raises(ValidationError):
        model.model_validate({**base, field: "w" * (limit + 1)})


def test_a_lookup_test_with_eight_of_the_longest_filters_fits_its_transport_bound() -> None:
    body = {"lookup": {"tool": "log_stats", "filter": {f"field.f{i}": "v" * 2_560 for i in range(8)}},
            "case_id": "case-1"}
    assert len(m.RunbookLookupTestBody.model_validate(body).lookup.filter) == 8


# --------------------------------------------------------------------------- #
# Save, publish and load on both own-state KV backends.
# --------------------------------------------------------------------------- #
@pytest_asyncio.fixture(params=["es", "sqlite"])
async def kv(request):
    if request.param == "es":
        yield EsKVStore(InMemoryESClient())
        return
    from app.stores.sql import SqlKVStore, build_async_engine, create_all

    engine = build_async_engine("sqlite+aiosqlite:///:memory:")
    await create_all(engine)
    try:
        yield SqlKVStore(engine)
    finally:
        await engine.dispose()


async def test_a_maximal_runbook_saves_publishes_and_loads(kv) -> None:
    store = L.RunbookLibraryStore(kv)
    defn = _maximal()
    draft = catalog.new_version(defn, number=1, state="draft", author="alice", now=NOW)
    created = await store.create(L.StoredRunbook(id=defn.id, created_by="alice", versions=[draft]))
    live = catalog.t_publish(created.runbook, 1, actor="ravi", now=NOW, expected_hash=None,
                             require_distinct_approver=False)
    await store.update(defn.id, lambda _doc: live, expected_revision=created.revision)
    fresh = await L.RunbookLibraryStore(kv).require(defn.id)
    loaded = fresh.runbook.live
    assert loaded is not None and loaded.state == "published"
    assert loaded.definition == RM.normalise_definition(defn)
    assert loaded.source == RM.export_runbook_markdown(loaded.definition, version=1)
    assert loaded.prompt_chars > RM.MAX_RUNBOOK_PROMPT_CHARS  # published for people
    assert [p.runbook.id for p in await store.published_catalog()] == [defn.id]


async def test_a_runbook_at_the_source_limit_keeps_a_draft_beside_its_live_version(kv) -> None:
    """A version near the 640 KiB Markdown limit is about 1.3 MB as stored: the 20 MiB
    document keeps a dozen of them, as the 2 MiB one kept a dozen at 64 KiB."""
    filler = [RunbookStep(id=f"x{i}", phase="close", kind="record", title=f"Note {i}",
                          instructions=_text("w", 20_000)) for i in range(32)]
    defn = RunbookDefinition(id="at-limit", title="At the limit", summary="Long notes.",
                             phases=["triage", "close"],
                             steps=[RunbookStep(id="t0", phase="triage", kind="check", title="Real?"), *filler])
    assert RM.validate_runbook(defn) == []
    size = len(RM.export_runbook_markdown(defn, version=m.MAX_RUNBOOK_VERSIONS).encode())
    assert 640_000 < size <= m.RUNBOOK_MAX_SOURCE_BYTES
    store = L.RunbookLibraryStore(kv)
    live = catalog.new_version(defn, number=1, state="published", author="alice", now=NOW)
    created = await store.create(L.StoredRunbook(id=defn.id, created_by="alice", versions=[live]))
    one = L._doc_bytes(L.encode_runbook(created.runbook))
    assert one < 1_500_000 and L.RUNBOOK_DOC_MAX_BYTES // one >= 12
    draft = catalog.new_version(defn.model_copy(update={"summary": "Longer notes."}), number=2, state="draft",
                                author="alice", now=NOW)
    await store.update(defn.id, lambda doc: doc.model_copy(update={"versions": [*doc.versions, draft]}),
                       expected_revision=created.revision)
    fresh = await L.RunbookLibraryStore(kv).require(defn.id)
    assert [v.version for v in fresh.runbook.versions] == [1, 2]
    assert fresh.runbook.versions[0].definition == RM.normalise_definition(defn)


async def test_a_case_keeps_runs_of_the_maximal_runbook_with_the_longest_notes(kv) -> None:
    store = R.RunbookRunStore(kv)
    runs = []
    for i in range(m.MAX_RUNS_PER_CASE):
        snapshot = RM.normalise_definition(_maximal().model_copy(update={"id": f"maximal-{i}"}))
        run = RunbookRun(run_id=f"run-{i}", case_id="case-max", runbook_id=snapshot.id, version=1,
                         title=snapshot.title, snapshot=snapshot, attached_by="rule")
        run.steps["check"] = StepState(status="blocked", note=_text("n", 40_000), reason=_text("r", 5_000))
        run.steps["a0"] = StepState(action_record={"performed_by": "asha", "performed_at": NOW,
                                                   "where": _text("w", 2_000), "outcome": _text("o", 5_000)})
        runs.append(run)
    await store.mutate("case-max", lambda current: (runs, None))
    loaded = await R.RunbookRunStore(kv).get("case-max")
    assert [r.run_id for r in loaded.runs] == [f"run-{i}" for i in range(5)]
    assert loaded.runs[0].steps["check"].note == _text("n", 40_000)
    assert loaded.runs[4].snapshot == runs[4].snapshot
    raw = await kv.get(RUNBOOK_RUNS_NS, R.case_key("case-max"))
    assert R._bytes(raw) < m.RUNBOOK_CASE_DOC_MAX_BYTES


async def test_the_case_bound_still_refuses_what_would_pass_it(kv) -> None:
    """Raising the note and reason limits never lets a case document pass its bound: a
    400-step run with the longest note and reason on every step is refused once it
    would, with the plain sentence, and nothing is written."""
    store = R.RunbookRunStore(kv)
    defn = RunbookDefinition(id="many", title="Many", summary="Many steps.", phases=["triage"],
                             steps=[RunbookStep(id=f"s{i}", phase="triage", kind="check", title="Real?")
                                    for i in range(400)])
    run = RunbookRun(run_id="run", case_id="case-full", runbook_id="many", version=1, title="Many",
                     snapshot=defn, attached_by="rule")
    for i in range(400):
        run.steps[f"s{i}"] = StepState(status="blocked", note=_text("n", 40_000), reason=_text("r", 5_000))
    with pytest.raises(R.RunDocumentFull) as full:
        await store.mutate("case-full", lambda current: ([run], None))
    assert str(full.value) == "This case's runbook record has reached its 10 MiB storage limit."
    assert (await store.get("case-full")).revision == 0


# --------------------------------------------------------------------------- #
# Through the API.
# --------------------------------------------------------------------------- #
def test_a_maximal_runbook_through_the_library_api() -> None:
    box: dict[str, Any] = {}
    with TestClient(make_app(box)) as client:
        body = {"definition": _maximal().model_dump(mode="json")}
        assert len(json.dumps(body).encode()) < catalog.RUNBOOK_BODY_MAX_BYTES
        checked = client.post("/api/runbooks/validate", json=body)
        assert checked.status_code == 200, checked.text
        assert checked.json()["issues"] == []
        # The investigator guidance limit in force (the setting, default 6,000).
        assert checked.json()["prompt_chars"] > checked.json()["prompt_budget"] == 6_000
        made = client.post("/api/runbooks", json=body)
        assert made.status_code == 201, made.text
        draft = made.json()["draft"]
        live = client.post("/api/runbooks/maximal/publish", json={
            "version": draft["version"], "expected_revision": made.json()["revision"],
            "content_hash": draft["content_hash"]})
        assert live.status_code == 200, live.text
        detail = client.get("/api/runbooks/maximal").json()
        assert detail["live"]["definition"] == RM.normalise_definition(_maximal()).model_dump(mode="json")
        exported = client.get("/api/runbooks/maximal/export")
        assert exported.status_code == 200
        imported = client.post("/api/runbooks/import", json={"source": exported.text})
        assert imported.status_code == 201, imported.text
        assert imported.json()["draft"]["definition"]["steps"] == detail["live"]["definition"]["steps"]


def test_the_web_proxy_gives_runbook_writes_the_same_bound() -> None:
    """nginx refuses a body over 1 MiB by default; the runbook paths get the backend's
    own 5 MiB bound, with the same proxy directives as the generic /api/ location."""
    conf = (ROOT / "webui" / "nginx.conf").read_text(encoding="utf-8")
    block = re.search(r"location ~ \^/api/runbooks\(/\|\$\) \{(.*?)\n    \}", conf, re.S)
    assert block, "the runbook location is missing"
    body = block.group(1)
    assert "client_max_body_size 5m;" in body and catalog.RUNBOOK_BODY_MAX_BYTES == 5 * 1024 * 1024
    generic = re.search(r"location /api/ \{(.*?)\n    \}", conf, re.S)
    assert generic
    for line in generic.group(1).splitlines():
        directive = line.strip()
        if directive.startswith(("proxy_", "client_")):
            assert directive in body, directive
    pattern = re.compile(r"^/api/runbooks(/|$)")
    for path in ("/api/runbooks", "/api/runbooks/import", "/api/runbooks/rb-1/draft", "/api/runbooks/validate"):
        assert pattern.match(path), path
    for path in ("/api/runbooksx", "/api/cases/c1/runbooks", "/api/playbooks"):
        assert not pattern.match(path), path


# --------------------------------------------------------------------------- #
# The prompts stay bounded, and every cut is marked.
# --------------------------------------------------------------------------- #
def _cluster(rule: str) -> Cluster:
    return Cluster(signature="sig", entity=Entity(type=EntityType.IP, value="198.51.100.10"),
                   group_by=EntityType.IP, rule_values=[rule], count=3)


def test_the_investigator_is_never_given_a_maximal_runbook_whole_or_cut() -> None:
    # Every field at its maximum; Applies when holds the longest rule list only, so the
    # case below matches it (every listed criterion must match).
    defn = RM.normalise_definition(_maximal().model_copy(update={"applies_when": AppliesWhen(
        rule_ids=[_text("r", 2_560)] + [f"rule-{i}" for i in range(499)])}))
    assert RM.validate_runbook(defn) == []
    assert RM.prompt_chars(defn, 1) > RM.MAX_RUNBOOK_PROMPT_CHARS
    prefs = Preferences()
    prefs.runbooks.fallback = False
    guidance = select_investigator_runbook(
        _cluster("rule-1"), prefs, [MatchableRunbook(id=defn.id, version=1, origin="operator", definition=defn)],
    )
    assert guidance.status == GUIDANCE_OVER_BUDGET
    assert guidance.text is None and not guidance.selected and guidance.retrieval_queries
    assert P.render_runbook_block(guidance.text) == ""
    prompt = P.render_cluster(_cluster("rule-1"), None, None, runbook=guidance.text)
    assert P.RUNBOOK_OPEN not in prompt and "s" * 100 not in prompt


def test_a_runbook_within_the_budget_is_given_whole() -> None:
    item = RM.builtin_runbook("brute-force-password-spray")
    text = RM.render_runbook_prompt(item.definition, item.version)
    assert len(text) <= RM.MAX_RUNBOOK_PROMPT_CHARS
    assert P.RUNBOOK_PROMPT_CUT_MARK not in text


def test_the_draft_prompt_carries_each_guidance_line_whole_and_marks_a_cut() -> None:
    guidance = {"title": "Q" * 160, "kind": "check", "focus": _text("f", 3_000),
                "escalate_if": _text("e", 3_000), "benign_if": _text("b", 3_000)}
    messages = P.build_runbook_step_draft_messages(guidance=guidance, runbook_title="T" * 120,
                                                   evidence=[], case_context={})
    user = messages[1]["content"]
    for key in ("f", "e", "b"):
        assert _text(key, 3_000) in user
    assert P.RUNBOOK_PROMPT_CUT_MARK not in user
    # A stored value longer than the field (a row written by hand) is cut, and marked.
    long = P.build_runbook_step_draft_messages(guidance={**guidance, "benign_if": _text("b", 5_000)},
                                               runbook_title="T", evidence=[], case_context={})[1]["content"]
    line = next(x for x in long.splitlines() if x.startswith("Benign if: "))
    assert line.endswith(P.RUNBOOK_PROMPT_CUT_MARK)
    assert len(line) == len("Benign if: ") + P.RUNBOOK_DRAFT_GUIDANCE_CHARS


def test_the_suggest_prompt_marks_each_cut_and_stays_bounded() -> None:
    candidates = [{"id": f"maximal-{i}", "title": "T" * 120, "summary": _text("s", 2_800),
                   "use_when": _text("u", 5_000)} for i in range(40)]
    messages = P.build_runbook_suggest_messages(candidates=candidates, case_context={})
    rows = json.loads(messages[1]["content"].split("\n\n")[0].split("\n", 1)[1])
    assert len(rows) == 40
    for row in rows:
        assert len(row["summary"]) == P.RUNBOOK_SUGGEST_SUMMARY_CHARS
        assert row["summary"].endswith(P.RUNBOOK_PROMPT_CUT_MARK)
        assert len(row["use_when"]) == P.RUNBOOK_SUGGEST_USE_WHEN_CHARS
        assert row["use_when"].endswith(P.RUNBOOK_PROMPT_CUT_MARK)
    assert len(messages[1]["content"]) < 40_000
    # A value that fits is never marked.
    short = P.build_runbook_suggest_messages(
        candidates=[{"id": "a", "title": "A", "summary": "Short.", "use_when": "When."}], case_context={})
    assert P.RUNBOOK_PROMPT_CUT_MARK not in short[1]["content"]
