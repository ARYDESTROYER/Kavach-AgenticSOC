"""Round 20 HUNT-03 (HUNT SPEC 4.10.4): the Demo answers the hunt promptbooks' first steps at $0.

The REAL ``ChatEngine`` runs over the seeded Demo stack (the demo gateway delegating to
``engine.demo_chat``): "Run the hunt <id> over the last 7 days." runs ``run_hunt`` on the Demo's
Elasticsearch (ECS logs) source, "Which process names ran on at most two hosts ..." runs
``hunt_analyze`` with the rare primitive, and "Which hunts are in the hunt library?" lists the
library. Each answer is pinned: its outcome, its candidates, the sources it could not hunt
(HUNT-D37), its blocks and its chips. The Demo corpus is anchored on the wall clock, so a figure
that the background events make (a kind count, the number of new sign-in pairs) is matched by
pattern; the storyline figures (the spray, the scan, the rare processes) are exact. "Walk me
through this morning's review" needs the Demo reports, which arrive with HUNT part 2.
"""

from __future__ import annotations

import re
from types import SimpleNamespace
from typing import Any

import pytest
import pytest_asyncio

import app.llm.providers as providers
from app.agents.chat_tools.registry import catalogue_grant_pairs
from app.engine import demo_chat
from app.models import ChatRequest, ChatResponse
from tests.test_chat_tools_support import build_demo_state

#: The sentence a Demo simulator carries when a hunt cannot read it (HUNT-D37); since the review of
#: the Round 20 integration (DEMO-3, DOC-10) the simulators' own sentence, never the one that names
#: push sources as read (the simulators are push sources).
NOT_HUNTED = ("Not hunted: Splunk Enterprise Security (HEC), IBM QRadar SIEM, Wazuh Manager (endpoint telemetry), "
              "Network & Linux (RFC 5424 Syslog) and 1 other source. Demo simulators are not hunted; in the Demo, "
              "hunting reads the Elasticsearch (ECS logs) source.")


@pytest_asyncio.fixture
async def demo_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    yield state
    await state.shutdown()


async def _turn(state: Any, question: str, grants: frozenset[tuple[str, str]] | None = None) -> ChatResponse:
    grants = catalogue_grant_pairs() if grants is None else grants
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(tlsoc=state)), cookies={}, headers={})
    ctx = await state.build_chat_tool_context(request, ChatRequest(message=question), grants=grants)
    return await state.chat_engine.chat(question, state.execution_prefs, tool_context=ctx, origin="starter")


def _steps(response: ChatResponse) -> list[tuple[Any, Any, Any]]:
    return [(s.tool, s.params, s.status) for s in response.steps if s.kind == "tool"]


def _blocks(response: ChatResponse) -> list[tuple[Any, Any]]:
    return [(b.get("type"), b.get("title")) for b in response.blocks]


# --------------------------------------------------------------------------- #
# Routing (pure).
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("question, intent, hunt_id", [
    ("Run the hunt hunt-auth-spray over the last 7 days.", "hunt_run", "hunt-auth-spray"),
    ("Run the hunt hunt-new-signin-source over the last 7 days.", "hunt_run", "hunt-new-signin-source"),
    ("Run the hunt hunt-web-exploit-then-upload over the last 7 days.", "hunt_run", "hunt-web-exploit-then-upload"),
    ("Run the hunt hunt-multi-technique-source over the last 7 days.", "hunt_run", "hunt-multi-technique-source"),
    ("Run the hunt hunt-web-tier-scan over the last 7 days.", "hunt_run", "hunt-web-tier-scan"),
    ("run hunt `hunt-auth-fail-then-success` for the last 30 days", "hunt_run", "hunt-auth-fail-then-success"),
    ("Which process names ran on at most two hosts in the last 7 days?", "hunt_rare", None),
    ("Show me rare processes this week", "hunt_rare", None),
    ("Which hunts are in the hunt library?", "hunt_library", None),
])
def test_the_promptbook_first_steps_route_to_the_hunt_tools(question: str, intent: str, hunt_id: str | None) -> None:
    ask = demo_chat.classify(question)
    assert (ask.intent, ask.hunt_id) == (intent, hunt_id)


def test_a_how_to_question_about_hunting_stays_a_help_question() -> None:
    assert demo_chat.classify("How do I run the hunt hunt-auth-spray?").intent == "help"


def test_a_case_scoped_chat_never_routes_to_a_hunt() -> None:
    view = demo_chat.PromptView(case_scoped=True)
    assert demo_chat.classify("Run the hunt hunt-auth-spray over the last 7 days.", view).intent != "hunt_run"


def test_the_plans_send_the_library_id_and_the_window_the_question_names() -> None:
    view = demo_chat.PromptView(granted=("run_hunt", "hunt_analyze", "hunt_library"))
    ask = demo_chat.classify("Run the hunt hunt-web-tier-scan over the last 30 days.")
    calls = demo_chat._PLANS["hunt_run"](view, ask, 0)
    assert [(c.tool, c.input) for c in calls] == [("run_hunt", {"id": "hunt-web-tier-scan", "window": "now-30d"})]
    ask = demo_chat.classify("Which process names ran on only one host in the last 7 days?")
    calls = demo_chat._PLANS["hunt_rare"](view, ask, 0)
    assert [(c.tool, c.input) for c in calls] == [
        ("hunt_analyze", {"primitive": "rare", "field": "process.name", "max_hosts": 1, "window": "now-7d"})]
    # No window named: the promptbooks' 7 days.
    ask = demo_chat.classify("Run the hunt hunt-auth-spray")
    assert demo_chat._PLANS["hunt_run"](view, ask, 0)[0].input == {"id": "hunt-auth-spray", "window": "now-7d"}


def test_every_hunt_intent_is_titled_and_names_its_tools() -> None:
    for intent in ("hunt_run", "hunt_rare", "hunt_library"):
        assert intent in demo_chat._INTENT_TITLES and intent in demo_chat._FINALS and intent in demo_chat._PLANS
    assert demo_chat._INTENT_TOOLS["hunt_run"] == ("run_hunt",)
    assert demo_chat._INTENT_TOOLS["hunt_rare"] == ("hunt_analyze",)


# --------------------------------------------------------------------------- #
# Answers over the seeded Demo (the real engine).
# --------------------------------------------------------------------------- #
async def test_password_spraying_is_validated_with_its_source_and_query_blocks(demo_state) -> None:
    question = "Run the hunt hunt-auth-spray over the last 7 days."
    first = await _turn(demo_state, question)
    second = await _turn(demo_state, question)
    assert first.answer == second.answer and _blocks(first) == _blocks(second)
    assert _steps(first) == [("run_hunt", {"id": "hunt-auth-spray", "window": "now-7d"}, "ok")]
    answer = first.answer
    assert answer.startswith("The hunt **Password spraying from one source** (`hunt-auth-spray`) in the last 7 days "
                             "is **validated**.\n\nHypothesis:")
    # The outcome callout carries the state sentence; the prose does not repeat it.
    assert "The hunt found what its hypothesis describes." not in answer
    assert "Hypothesis: Failed sign-ins from one source across several accounts." in answer
    assert "- Finding `spray`: **1 candidate**, the top one `192.0.2.150` (180 events, 30 distinct values)." in answer
    assert re.search(r"- Context `then_success`: \*\*(at least )?[\d,]+ candidates?\*\*", answer)
    assert "This hunt read event logs only." in answer
    assert "It read 1 of 6 sources." in answer and NOT_HUNTED in answer
    assert "push sources only" not in answer
    # HUNT-07: the outcome first, as the assistant's reading, then the tables and queries.
    assert _blocks(first) == [("callout", None), ("table", "Finding: spray"), ("table", "Context: then_success"),
                              ("query", "Query: spray"), ("query", "ES|QL")]
    callout = first.blocks[0]
    assert (callout["provenance"], callout["tone"]) == ("ai", "warning")
    assert callout["text"] == "Hunt outcome: Validated. Found what the hypothesis describes."
    assert first.hunt is not None and first.hunt.state == "validated" and first.hunt.matches_code is True
    assert [c.model_dump() for c in first.hunt.code_outcomes] == [{"hunt_id": "hunt-auth-spray", "state": "validated"}]
    assert first.hunt.mitre == ["T1110.003", "T1110.001"] and len(first.hunt.findings) == 1
    assert first.hunt.hypothesis.behavior == "Failed sign-ins from one source across several accounts"
    esql = [b for b in first.blocks if b.get("type") == "query"][-1]
    assert esql.get("language") == "esql" and "// hunt-auth-spray: spray (finding)" in esql.get("query", "")
    assert first.follow_ups[:2] == ["Run the hunt hunt-auth-fail-then-success over the last 7 days",
                                    "Which process names ran on at most two hosts in the last 7 days?"]
    assert first.answer_kind == "data" and first.notice is None
    # Metered through the one gateway as a simulated $0 call (#6).
    assert first.usage is not None and first.usage.calls >= 1


async def test_new_sign_in_sources_lists_the_new_pairs(demo_state) -> None:
    response = await _turn(demo_state, "Run the hunt hunt-new-signin-source over the last 7 days.")
    answer = response.answer
    assert "(`hunt-new-signin-source`) in the last 7 days is **validated**." in answer
    assert re.search(r"- Finding `new_pairs`: \*\*[\d,]+ candidates?\*\*, the top ", answer), answer
    assert "used by no other `user.name` before" in answer
    assert ("table", "Finding: new_pairs") in _blocks(response)


@pytest.mark.parametrize("hunt_id, name, finding", [
    ("hunt-web-exploit-then-upload", "Web exploitation attempts, then an upload", "seq"),
    ("hunt-multi-technique-source", "One source behind several kinds of attack", "multi"),
])
async def test_a_hunt_that_finds_nothing_says_it_is_not_the_same_as_no_threat(
        demo_state, hunt_id: str, name: str, finding: str) -> None:
    response = await _turn(demo_state, f"Run the hunt {hunt_id} over the last 7 days.")
    answer = response.answer
    assert answer.startswith(f"The hunt **{name}** (`{hunt_id}`) in the last 7 days is **not validated**. Nothing "
                             "matched in these sources, fields and window, which is not the same as no threat.")
    assert f"- Finding `{finding}`: **0 candidates**." in answer
    assert ("query", "ES|QL") in _blocks(response)
    # Invalidated: an info callout and no finding (nothing matched).
    assert _blocks(response)[0] == ("callout", None)
    assert (response.blocks[0]["tone"], response.blocks[0]["text"]) == (
        "info", "Hunt outcome: Invalidated. Looked and found nothing that matches.")
    assert response.hunt is not None and (response.hunt.state, response.hunt.findings) == ("invalidated", [])


async def test_the_web_tier_scan_shows_the_scan_and_no_access_after_it(demo_state) -> None:
    response = await _turn(demo_state, "Run the hunt hunt-web-tier-scan over the last 7 days.")
    answer = response.answer
    assert "is **not validated**" in answer
    assert "- Context `ports`: **1 candidate**, the top one `192.0.2.200` (80 events, 80 distinct values)." in answer
    assert "- Finding `access`: **0 candidates**." in answer
    assert _blocks(response)[:2] == [("callout", None), ("table", "Context: ports")]
    # The query the outcome rests on (the finding, access) has its block (review HUNT1-R5).
    assert ("query", "Query: access") in _blocks(response) and ("query", "ES|QL") in _blocks(response)
    assert response.hunt is not None and response.hunt.state == "invalidated" and response.hunt.matches_code is True


async def test_rare_process_names_list_the_rarest_with_their_hosts(demo_state) -> None:
    response = await _turn(demo_state, "Which process names ran on at most two hosts in the last 7 days?")
    assert [(t, p.get("primitive"), p.get("field")) for t, p, _s in _steps(response)] == [
        ("hunt_analyze", "rare", "process.name")]
    answer = response.answer
    assert answer.startswith("**2 process names** ran on at most 2 hosts in the last 7 days, the rarest first:")
    assert "- `php-fpm` (on 1 host, 1 event)" in answer and "- `rundll32.exe` (on 1 host, 7 events)" in answer
    assert re.search(r"This hunt read [\d,]+ alerts? and [\d,]+ events\.", answer) and NOT_HUNTED in answer
    assert _blocks(response)[:2] == [("table", "Rare process names"), ("chart", "Top candidates")]
    assert response.hunt is None
    assert response.follow_ups[:1] == ["Run the hunt hunt-multi-technique-source over the last 7 days"]


async def test_the_hunt_library_lists_the_six_hunts_and_where_they_can_run(demo_state) -> None:
    response = await _turn(demo_state, "Which hunts are in the hunt library?")
    assert _steps(response) == [("hunt_library", {}, "ok")]
    answer = response.answer
    assert answer.startswith("The hunt library holds **6 hunts**.")
    assert ("- `hunt-auth-spray`, Password spraying from one source (T1110.003, T1110.001): ready on "
            "Elasticsearch (ECS logs).") in answer
    assert _blocks(response) == [("table", "Hunt library")]


async def test_an_unknown_hunt_id_is_said_plainly(demo_state) -> None:
    response = await _turn(demo_state, "Run the hunt hunt-nope over the last 7 days.")
    assert _steps(response) == [("run_hunt", {"id": "hunt-nope", "window": "now-7d"}, "error")]
    assert response.answer.startswith("The hunt library holds no hunt `hunt-nope`.")
    assert "did not complete" not in response.answer


async def test_without_the_sources_grant_the_hunt_is_not_run(demo_state) -> None:
    grants = frozenset(p for p in catalogue_grant_pairs() if p != ("sources", "read"))
    response = await _turn(demo_state, "Run the hunt hunt-auth-spray over the last 7 days.", grants)
    assert not [s for s in _steps(response) if s[0] == "run_hunt"]
    assert "192.0.2.150" not in response.answer


def test_the_console_promptbooks_first_steps_all_route_to_a_hunt() -> None:
    """``webui/src/lib/hunt-prompts.ts`` and the planner agree: every promptbook's first step is a
    hunt the Demo answers."""
    from pathlib import Path

    source = (Path(__file__).resolve().parents[2] / "webui" / "src" / "lib" / "hunt-prompts.ts").read_text("utf-8")
    firsts = re.findall(r"steps: \[\s*'([^']+)'", source)
    assert len(firsts) == 6, firsts
    intents = [demo_chat.classify(text).intent for text in firsts]
    assert intents == ["hunt_run"] * 5 + ["hunt_rare"], list(zip(firsts, intents))
