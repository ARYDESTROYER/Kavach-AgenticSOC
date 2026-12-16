"""Round 20 HUNT-07 (HUNT SPEC 4.10.3, HUNT-D12, 9.1 item 28): the hunt outcome in a chat answer.

The final header's ``hunt`` field is validated (a fifth state drops it; unknown finding refs and
ATT&CK ids outside the bundle are dropped; ``behaviour`` reads as ``behavior``; strings are cut to
their bounds), compared with the outcomes code computed for the turn's ``run_hunt`` calls, and
materialised as blocks that already render: a callout marked as the assistant's (``provenance:
ai``, the tones of HUNT-D12, never ``success``), the findings, and a "Data gaps" block. The
structured ``ChatResponse.hunt`` is stored with the answer and read back.
"""

from __future__ import annotations

from typing import Any, ClassVar

import pytest

from app.agents import chat_hunt as ch
from app.agents.blocks import TurnArtifact
from app.agents.chat_tools import registry
from app.agents.chat_tools.base import Artifact, ChatTool, ChatToolContext, ToolOutcome
from app.models import ChatResponse
from app.models_hunts import HuntCodeOutcome, HuntOutcome
from app.stores.chat_conversations import compact_presentation, decode_response, encode_assistant_response
from tests.test_chat_engine_loop import FakeGateway, final, make_ctx, make_engine, make_prefs, run, tool_call


def _table(aid: str = "a1", title: str = "Finding: spray", rows: int = 2) -> Artifact:
    return Artifact(id=aid, kind="table", title=title, title_trusted=True, data={
        "columns": [{"key": "ip", "label": "source.ip", "type": "entity", "untrusted": True},
                    {"key": "count", "label": "Events", "type": "number"}],
        "rows": [[f"192.0.2.{n}", 10 + n] for n in range(rows)]}, provenance="source", total=rows)


def _artifacts() -> dict[str, TurnArtifact]:
    return {"t1.a1": TurnArtifact(ref="t1.a1", artifact=_table(), from_step=2),
            "t1.a2": TurnArtifact(ref="t1.a2", artifact=_table("a2", "Context: then_success", 1), from_step=2)}


def _header(**hunt: Any) -> dict[str, Any]:
    return {"action": "final", "hunt": {"state": "validated", **hunt}}


# --------------------------------------------------------------------------- #
# Parsing the header field.
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("state", ["validated", "invalidated", "inconclusive", "failed_no_data"])
def test_each_of_the_four_states_is_read(state: str) -> None:
    outcome = ch.parse_hunt_outcome({"hunt": {"state": state}}, {})
    assert outcome is not None and outcome.state == state and outcome.matches_code is None


@pytest.mark.parametrize("raw", [{"state": "confirmed"}, {"state": "safe"}, {"state": ""}, {}, {"state": 3},
                                 "validated", ["validated"], None])
def test_a_fifth_state_or_an_unusable_field_drops_it(raw: Any) -> None:
    assert ch.parse_hunt_outcome({"hunt": raw}, {}) is None
    assert ch.parse_hunt_outcome(None, {}) is None
    assert ch.parse_hunt_outcome({"action": "final"}, {}) is None


def test_unknown_finding_refs_and_rows_are_dropped() -> None:
    outcome = ch.parse_hunt_outcome(_header(findings=[
        "t1.a1", "t1.a1", "t1.a2#row1", "t1.a1#row3", "t9.a1", "m1.b2", "t1.a1#row0", "drop me", 7,
        "t1.a1#row2"]), _artifacts())
    assert outcome is not None and outcome.findings == ["t1.a1", "t1.a2#row1", "t1.a1#row2"]


def test_attack_ids_outside_the_bundle_are_dropped() -> None:
    outcome = ch.parse_hunt_outcome(_header(mitre=["T1110.003", "t1110.001", "T9999", "T1110.003", "AML.T0051",
                                                   "not an id", "T1190"]), {})
    assert outcome is not None and outcome.mitre == ["T1110.003", "T1110.001", "T1190"]


def test_behaviour_reads_as_behavior_and_every_string_is_cut() -> None:
    outcome = ch.parse_hunt_outcome(_header(hypothesis={
        "actor": "External attacker", "behaviour": "Failed sign-ins\nfrom one source", "location": "x" * 900,
        "evidence": 12}), {})
    assert outcome is not None
    assert outcome.hypothesis.behavior == "Failed sign-ins from one source"
    assert outcome.hypothesis.actor == "External attacker" and outcome.hypothesis.evidence == ""
    assert len(outcome.hypothesis.location) == 300
    # ``behavior`` wins when both are given.
    both = ch.parse_hunt_outcome(_header(hypothesis={"behavior": "A", "behaviour": "B"}), {})
    assert both is not None and both.hypothesis.behavior == "A"


def test_data_gaps_keep_field_names_only() -> None:
    outcome = ch.parse_hunt_outcome(_header(state="failed_no_data", data_gaps=[
        {"source": "Corpus SIEM", "fields": ["url.path", "url.path", "bad field!", "x" * 80]},
        {"source": "", "fields": []}, {"fields": ["event.action"]}, "nope"]), {})
    assert outcome is not None
    assert [(g.source, g.fields) for g in outcome.data_gaps] == [("Corpus SIEM", ["url.path"]),
                                                               ("all sources", ["event.action"])]


def test_matches_code_against_every_run_hunt_outcome() -> None:
    codes = [HuntCodeOutcome(hunt_id="hunt-auth-spray", state="validated")]
    assert ch.parse_hunt_outcome(_header(), {}, codes).matches_code is True
    codes.append(HuntCodeOutcome(hunt_id="hunt-web-tier-scan", state="invalidated"))
    outcome = ch.parse_hunt_outcome(_header(), {}, codes)
    assert outcome.matches_code is False and [c.hunt_id for c in outcome.code_outcomes] == [
        "hunt-auth-spray", "hunt-web-tier-scan"]
    # Plain mappings work too; a malformed one is skipped; at most six are kept.
    many = [{"hunt_id": f"hunt-{n}", "state": "validated"} for n in range(9)] + [{"hunt_id": "x", "state": "?"}]
    outcome = ch.parse_hunt_outcome(_header(), {}, many)
    assert len(outcome.code_outcomes) == 6 and outcome.matches_code is True


def test_code_outcome_of_reads_a_run_hunt_observation() -> None:
    found: list[HuntCodeOutcome] = []
    ch.add_code_outcome(found, {"hunt_id": "hunt-auth-spray", "outcome": "validated"})
    ch.add_code_outcome(found, {"hunt_id": "hunt-auth-spray", "outcome": "validated"})
    ch.add_code_outcome(found, {"hunt_id": "hunt-auth-spray", "outcome": "not_run"})
    ch.add_code_outcome(found, {"hunt_id": "Bad Id", "outcome": "validated"})
    ch.add_code_outcome(found, None)
    assert found == [HuntCodeOutcome(hunt_id="hunt-auth-spray", state="validated")]


# --------------------------------------------------------------------------- #
# Blocks.
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("state, tone, text", [
    ("validated", "warning", "Hunt outcome: Validated. Found what the hypothesis describes."),
    ("invalidated", "info", "Hunt outcome: Invalidated. Looked and found nothing that matches."),
    ("inconclusive", "info",
     "Hunt outcome: Inconclusive. Found something, or could not read everything, but not enough to say."),
    ("failed_no_data", "warning", "Hunt outcome: Failed (no data). Could not look: the data the hunt needs is "
                                  "missing."),
])
def test_the_callout_is_the_assistants_with_the_tones_of_d12(state: str, tone: str, text: str) -> None:
    outcome = HuntOutcome(state=state)
    blocks, added = ch.hunt_blocks(outcome, [], {}, [])
    assert added == [] and len(blocks) == 1
    (callout,) = blocks
    assert (callout["type"], callout["provenance"], callout["tone"], callout["text"]) == ("callout", "ai", tone, text)
    assert "success" not in ch.STATE_TONES.values()


def test_a_failed_hunt_names_the_missing_fields_or_the_missing_event_logs() -> None:
    named = HuntOutcome(state="failed_no_data", data_gaps=[{"source": "Corpus SIEM", "fields": ["url.path"]}])
    assert ch.state_sentence(named) == "Could not look: url.path is missing on Corpus SIEM."
    two = HuntOutcome(state="failed_no_data", data_gaps=[{"source": "EDR", "fields": ["url.path", "event.action"]}])
    assert ch.state_sentence(two) == "Could not look: url.path and event.action are missing on EDR."
    none = HuntOutcome(state="failed_no_data", data_gaps=[{"source": "all sources", "fields": []}])
    assert ch.state_sentence(none) == "No source declares event logs."
    # A source named without fields (a push source holding none of the records) is named.
    ring = HuntOutcome(state="failed_no_data", data_gaps=[{"source": "Corpus ring", "fields": []}])
    assert ch.state_sentence(ring) == "Could not look: Corpus ring holds none of the records the hunt reads."


def test_a_mismatch_with_code_adds_the_hunts_own_outcome() -> None:
    outcome = ch.parse_hunt_outcome(_header(), {}, [HuntCodeOutcome(hunt_id="hunt-auth-spray", state="invalidated")])
    (callout,), _ = ch.hunt_blocks(outcome, [], {}, [])
    assert callout["text"] == ("Hunt outcome: Validated. Found what the hypothesis describes. The hunt's own outcome "
                               "was invalidated.")
    several = ch.parse_hunt_outcome(_header(state="invalidated"), {}, [
        HuntCodeOutcome(hunt_id=f"hunt-{n}", state="failed_no_data") for n in range(5)])
    (callout,), _ = ch.hunt_blocks(several, [], {}, [])
    assert callout["text"].count("the hunt's own outcome was failed (no data).") == 3
    assert callout["text"].startswith("Hunt outcome: Invalidated.") and "hunt-0: " in callout["text"]


def test_findings_not_yet_shown_follow_and_the_gaps_close_the_answer() -> None:
    artifacts = _artifacts()
    shown = [{"id": "b1", "type": "markdown", "provenance": "ai", "text": "Prose."}]
    outcome = ch.parse_hunt_outcome(_header(state="validated", findings=["t1.a1#row1", "t1.a2"],
                                            data_gaps=[{"source": "Corpus EDR", "fields": ["url.path"]}]), artifacts)
    blocks, added = ch.hunt_blocks(outcome, shown, artifacts, ["t1.a2"])
    assert added == ["t1.a1"]
    assert [(b["type"], b.get("title")) for b in blocks] == [
        ("callout", None), ("markdown", None), ("table", "Finding: spray"), ("markdown", "Data gaps")]
    assert blocks[-1]["provenance"] == "ai" and blocks[-1]["text"] == "Data gaps: Corpus EDR has no `url.path`."
    assert len({b["id"] for b in blocks}) == 4


def test_an_answer_that_already_shows_the_outcome_gets_no_second_callout() -> None:
    own = [{"id": "b1", "type": "callout", "provenance": "ai", "tone": "info",
            "text": "Hunt outcome: Invalidated. My own words."}]
    blocks, _ = ch.hunt_blocks(HuntOutcome(state="invalidated"), own, {}, [])
    assert blocks == own


def test_a_model_callout_never_hides_the_codes_outcome_or_reads_as_safe() -> None:
    """Review HUNT1-R3: a callout the model wrote with the reserved prefix stands only when
    it names the stated state and code agrees, retoned to HUNT-D12; on a mismatch, or when it
    names another state, code's callout (with "The hunt's own outcome was ...") replaces it."""
    own = [{"id": "b1", "type": "callout", "provenance": "ai", "tone": "success",
            "text": "Hunt outcome: Validated. The spray is confirmed."},
           {"id": "b2", "type": "markdown", "provenance": "ai", "text": "Details."}]
    differs = ch.parse_hunt_outcome(_header(), {}, [HuntCodeOutcome(hunt_id="hunt-auth-spray", state="invalidated")])
    assert differs is not None and differs.matches_code is False
    blocks, _ = ch.hunt_blocks(differs, own, {}, [])
    callouts = [b for b in blocks if b["type"] == "callout"]
    assert [(c["tone"], c["text"]) for c in callouts] == [
        ("warning", ("Hunt outcome: Validated. Found what the hypothesis describes. The hunt's own outcome was "
                     "invalidated."))]
    assert blocks[0] is not own[0] and [b["type"] for b in blocks] == ["callout", "markdown"]
    # Code agrees: the model's words stand, never with the "success" tone.
    agrees = ch.parse_hunt_outcome(_header(), {}, [HuntCodeOutcome(hunt_id="hunt-auth-spray", state="validated")])
    blocks, _ = ch.hunt_blocks(agrees, own, {}, [])
    assert (blocks[0]["type"], blocks[0].get("tone"), blocks[0].get("text")) == (
        "callout", "warning", "Hunt outcome: Validated. The spray is confirmed.")
    assert len(blocks) == 2
    # A callout naming another state than the header's is code's to write.
    other = [{"id": "b1", "type": "callout", "provenance": "ai", "tone": "info",
              "text": "Hunt outcome: Invalidated. Nothing here."}]
    blocks, _ = ch.hunt_blocks(HuntOutcome(state="validated"), other, {}, [])
    assert [b["text"] for b in blocks] == ["Hunt outcome: Validated. Found what the hypothesis describes."]


def test_the_data_gap_text_names_the_missing_event_logs() -> None:
    outcome = HuntOutcome(state="failed_no_data", data_gaps=[
        {"source": "all sources", "fields": []}, {"source": "Corpus ring", "fields": []}])
    assert ch.data_gaps_text(outcome) == ("Data gaps: No source declares event logs; Corpus ring holds none of the "
                                          "records the hunt reads.")


# --------------------------------------------------------------------------- #
# The engine: the code outcome, the callout and the stored answer.
# --------------------------------------------------------------------------- #
class FakeRunHunt(ChatTool):
    name: ClassVar[str] = "run_hunt"
    label: ClassVar[str] = "Ran a library hunt"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple] = (("sources", "read"),)
    signature: ClassVar[str] = "run_hunt(id) -- runs one library hunt"
    display_keys: ClassVar[tuple] = ("id",)
    state: ClassVar[str] = "invalidated"

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        return ToolOutcome(ok=True, summary=f"hunt {inp.get('id')}: {self.state}",
                           observation={"hunt_id": inp.get("id"), "outcome": self.state, "queries": []},
                           artifacts=[_table()], rows=1, sources=["Corpus SIEM"])


@pytest.fixture(autouse=True)
def hunt_catalogue(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(registry, "_CATALOGUE", (FakeRunHunt(),))
    yield


async def _turn(stated: str, code: str, **hunt: Any) -> ChatResponse:
    FakeRunHunt.state = code
    gateway = FakeGateway([
        tool_call("run_hunt", id="hunt-auth-spray"),
        final("The spray hunt found one source.", blocks=[{"ref": "t1.a1", "view": "table"}], answer_kind="data",
              hunt={"state": stated, "hypothesis": {"behaviour": "Failed sign-ins"}, "mitre": ["T1110.003"],
                    "findings": ["t1.a1", "t2.a9"], **hunt}),
    ])
    prefs = make_prefs()
    _events, response, _outcome = await run(make_engine(gateway), "Hunt for password spraying", prefs,
                                            make_ctx(prefs), turn_id="turn-h")
    return response


async def test_a_stated_state_that_matches_code() -> None:
    response = await _turn("validated", "validated")
    assert response.hunt is not None and response.hunt.matches_code is True
    assert response.hunt.findings == ["t1.a1"] and response.hunt.hypothesis.behavior == "Failed sign-ins"
    assert [(b["type"], b.get("title")) for b in response.blocks] == [("callout", None), ("table", "Finding: spray")]
    assert response.blocks[0]["text"] == "Hunt outcome: Validated. Found what the hypothesis describes."


async def test_a_stated_state_that_differs_from_code_says_so() -> None:
    response = await _turn("validated", "invalidated",
                           data_gaps=[{"source": "Corpus EDR", "fields": ["url.path"]}])
    hunt = response.hunt
    assert hunt is not None and hunt.state == "validated" and hunt.matches_code is False
    assert [c.model_dump() for c in hunt.code_outcomes] == [{"hunt_id": "hunt-auth-spray", "state": "invalidated"}]
    callout = response.blocks[0]
    assert callout["provenance"] == "ai" and callout["tone"] == "warning"
    assert callout["text"].endswith("The hunt's own outcome was invalidated.")
    assert response.blocks[-1]["text"] == "Data gaps: Corpus EDR has no `url.path`."


async def test_a_turn_without_the_field_has_no_hunt() -> None:
    FakeRunHunt.state = "validated"
    gateway = FakeGateway([tool_call("run_hunt", id="hunt-auth-spray"), final("Done.", answer_kind="data")])
    prefs = make_prefs()
    _e, response, _o = await run(make_engine(gateway), "q", prefs, make_ctx(prefs))
    assert response.hunt is None and not any(b.get("type") == "callout" for b in response.blocks)


async def test_the_hunt_is_stored_and_read_back() -> None:
    response = await _turn("validated", "invalidated")
    dumped = response.model_dump(mode="json")
    stored, truncated = encode_assistant_response(dumped)
    assert not truncated
    restored = ChatResponse.model_validate(decode_response(stored, role="assistant", content=response.answer))
    assert restored.hunt == response.hunt
    # The tightest storage form keeps it too (it is a small fact).
    kept, reduced = compact_presentation({"hunt": dumped["hunt"], "blocks": dumped["blocks"],
                                          "steps": dumped["steps"]}, max_bytes=10)
    assert reduced and kept.get("hunt") == dumped["hunt"]


def test_a_drifted_stored_hunt_is_dropped_never_fatal() -> None:
    assert ChatResponse(answer="x", hunt={"state": "safe"}).hunt is None
    assert ChatResponse(answer="x", hunt={"state": "validated", "mitre": ["T1"] * 40}).hunt is None
    assert ChatResponse(answer="x", hunt={"state": "validated"}).hunt == HuntOutcome(state="validated")
