"""Round 20 integration (HUNT-D13, CHATUI D19): the hunt promptbooks the chat's prompt library lists.

The six promptbooks are plain data in ``webui/src/lib/hunt-prompts.ts``, mapped through
``book(slug, 'hunt', ...)`` at the end of the chat's ``STARTER_PROMPTS`` (the Vitest tests pin
that they list under All prompts and under Hunt). This test reads the same file, so a promptbook
whose wording drifts fails here: each first step routes to a hunt in the Demo planner (``run_hunt``
with a hunt of the built-in library, or ``hunt_analyze``'s rare values), and every tool a
promptbook names is a chat tool the catalogue has, including the tools its first step runs.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio

import app.llm.providers as providers
from app.agents.chat_tools.registry import get_tool
from app.engine import demo_chat
from tests.test_chat_tools_support import build_demo_state
from tests.test_demo_chat_e2e import _prior as _prior_exchange
from tests.test_demo_chat_e2e import _tool_steps, _turn

REPO = Path(__file__).resolve().parents[2]
PROMPTS = REPO / "webui" / "src" / "lib" / "hunt-prompts.ts"
LIBRARY = REPO / "backend" / "app" / "hunts" / "library"

_ENTRY = re.compile(
    r"slug:\s*'(?P<slug>[^']+)',\s*title:\s*'(?P<title>[^']+)',\s*steps:\s*\[\s*'(?P<first>[^']+)',"
    r".*?\],\s*tools:\s*\[(?P<tools>[^\]]*)\]",
    re.DOTALL,
)


def _promptbooks() -> list[dict[str, object]]:
    text = PROMPTS.read_text(encoding="utf-8")
    body = text.split("export const HUNT_PROMPTS", 1)[1]
    found = []
    for match in _ENTRY.finditer(body):
        tools = re.findall(r"'([a-z_]+)'", match.group("tools"))
        found.append({"slug": match.group("slug"), "title": match.group("title"),
                      "first": match.group("first"), "tools": tools})
    return found


PROMPTBOOKS = _promptbooks()


def test_the_file_holds_the_six_hunt_promptbooks() -> None:
    assert [p["slug"] for p in PROMPTBOOKS] == [
        "hunt-password-spray", "hunt-new-sign-in-sources", "hunt-web-exploit-upload",
        "hunt-one-source-several-attacks", "hunt-web-tier-scan", "hunt-rare-processes",
    ]


@pytest.mark.parametrize("book", PROMPTBOOKS, ids=[str(p["slug"]) for p in PROMPTBOOKS])
def test_each_first_step_routes_to_a_hunt_in_the_demo_planner(book: dict[str, object]) -> None:
    ask = demo_chat.classify(str(book["first"]))
    assert ask.intent in ("hunt_run", "hunt_rare"), (book["slug"], ask.intent)
    if ask.intent == "hunt_run":
        # A hunt of the built-in library, by its id.
        assert ask.hunt_id and (LIBRARY / f"{ask.hunt_id}.toml").is_file(), ask.hunt_id
    # The tools the first step runs are among the tools the promptbook names, so the library
    # offers it only to a caller who may run them (fail closed).
    assert set(demo_chat._INTENT_TOOLS[ask.intent]) <= set(book["tools"]), book["slug"]


@pytest.mark.parametrize("book", PROMPTBOOKS, ids=[str(p["slug"]) for p in PROMPTBOOKS])
def test_every_tool_a_promptbook_names_is_a_chat_tool(book: dict[str, object]) -> None:
    assert book["tools"], book["slug"]
    for name in book["tools"]:
        assert get_tool(str(name)) is not None, (book["slug"], name)


# --------------------------------------------------------------------------- #
# Review of the integration (F2): every promptbook runs to its end in the Demo. Step 2 asks
# about what the hunt found and step 3 for the hunt report; both follow the hunt earlier in
# the conversation (the planner re-runs it from its digest), never an unrelated lookup.
# --------------------------------------------------------------------------- #
def _steps_of(slug: str) -> list[str]:
    text = PROMPTS.read_text(encoding="utf-8")
    report = re.search(r"HUNT_REPORT_STEP =\s*'(?P<step>[^']+)'", text)
    assert report is not None
    body = text.split(f"slug: '{slug}'", 1)[1]
    listed = body.split("steps: [", 1)[1].split("],", 1)[0]
    steps = []
    for item in re.findall(r"'([^']+)'|(HUNT_REPORT_STEP)", listed):
        steps.append(item[0] or report.group("step"))
    return steps


def test_each_promptbook_has_three_steps_ending_in_the_hunt_report() -> None:
    for book in PROMPTBOOKS:
        steps = _steps_of(str(book["slug"]))
        assert len(steps) == 3 and steps[0] == book["first"], book["slug"]
        assert steps[2].startswith("Create a hunt report with these sections: Hypothesis, Scope and data,")


def _prior(question: str, intent_calls: list[tuple[str, tuple[tuple[str, str], ...], str]]) -> Any:
    from app.engine.demo_chat import PriorCall, PromptView

    return PromptView(prior_questions=[question], prior_calls=[
        PriorCall(key="m1", tool=tool, args=args, outcome=outcome) for tool, args, outcome in intent_calls])


_SPRAY = ("run_hunt", (("id", "hunt-auth-spray"), ("window", "now-7d")),
          "hunt hunt-auth-spray: validated; 4 candidates from 1 of 6 sources (last 7 days)")
_RARE = ("hunt_analyze", (("primitive", "rare"), ("field", "process.name"), ("window", "now-7d")),
         "2 candidates from 1 of 6 sources (last 7 days)")
_REPORT = ("Create a hunt report with these sections: Hypothesis, Scope and data, Queries run, Findings, "
           "Outcome, Recommendations, Data gaps.")


def test_a_question_about_what_the_hunt_found_follows_that_hunt() -> None:
    view = _prior("Run the hunt hunt-auth-spray over the last 7 days.", [_SPRAY])
    ask = demo_chat.classify("For each source address it found, did any sign-in succeed afterwards?", view)
    assert ask.intent == "hunt_follow" and ask.hunt_id == "hunt-auth-spray" and ask.hunt_window == "now-7d"
    rare = _prior("Which process names ran on at most two hosts in the last 7 days?", [_RARE])
    ask = demo_chat.classify("What else did the hosts that ran them do over the same 7 days?", rare)
    assert ask.intent == "hunt_follow" and ask.hunt_id is None and ask.field == "process.name"
    # Without a hunt earlier in the conversation the same words are no hunt follow-up.
    assert demo_chat.classify("For each source address it found, did any sign-in succeed afterwards?",
                              demo_chat.PromptView()).intent != "hunt_follow"


def test_the_report_step_reports_the_earlier_hunt_in_the_listed_sections() -> None:
    view = _prior("Run the hunt hunt-auth-spray over the last 7 days.", [_SPRAY])
    ask = demo_chat.classify(_REPORT, view)
    assert ask.intent == "hunt_run" and ask.hunt_id == "hunt-auth-spray" and ask.report == "hunt" and ask.save
    # "Scope and data" stays one heading; "and" separates only the last two of a list.
    assert ask.headings == ("Hypothesis", "Scope and data", "Queries run", "Findings", "Outcome",
                            "Recommendations", "Data gaps")
    assert demo_chat.classify("Build a report with these sections: Summary, Findings and Next steps.",
                              view).headings == ("Summary", "Findings", "Next steps")
    rare = demo_chat.classify(_REPORT, _prior("Which process names ran on at most two hosts?", [_RARE]))
    assert rare.intent == "hunt_rare" and rare.report == "hunt"
    # A hunt report that names its own subject is that hunt, not the earlier one.
    assert demo_chat.classify("Build a hunt report on lateral movement", view).intent != "hunt_run"
    assert demo_chat.classify("Create a hunt report on 203.0.113.9 with these sections: Summary, Findings.",
                              view).intent != "hunt_run"


@pytest_asyncio.fixture
async def demo_state(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    yield state
    await state.shutdown()


#: What step 2 investigates in the seeded Demo, by promptbook (None: the hunt found nothing).
_FOLLOWED = {
    "hunt-password-spray": ("ip", "192.0.2.150"), "hunt-new-sign-in-sources": ("user", "akulkarni"),
    "hunt-web-exploit-upload": None, "hunt-one-source-several-attacks": None,
    "hunt-web-tier-scan": ("ip", "192.0.2.200"), "hunt-rare-processes": ("host", "appsrv02"),
}


@pytest.mark.parametrize("book", PROMPTBOOKS, ids=[str(p["slug"]) for p in PROMPTBOOKS])
async def test_every_promptbook_runs_to_its_end_in_the_demo(demo_state, book: dict[str, object]) -> None:
    slug = str(book["slug"])
    first, second, third = _steps_of(slug)
    prior: list[Any] = []
    one = await _turn(demo_state, first, origin="user", prior=list(prior))
    hunt_tool = "run_hunt" if "run_hunt" in [s.tool for s in _tool_steps(one)] else "hunt_analyze"
    assert hunt_tool in [s.tool for s in _tool_steps(one)]
    prior.append(_prior_exchange(first, one, 1))

    # Step 2: the same hunt again, then its top candidate in the logs (or, when the hunt found
    # nothing, an answer that says so); never an unrelated lookup.
    two = await _turn(demo_state, second, origin="user", prior=list(prior))
    tools = [s.tool for s in _tool_steps(two)]
    assert tools[0] == hunt_tool and all(s.status == "ok" for s in _tool_steps(two)), tools
    assert not {"app_help", "search_cases"} & set(tools), tools
    assert "could not map" not in two.answer and "could not read any data" not in two.answer
    followed = _FOLLOWED[slug]
    if followed is None:
        assert "investigate_entity" not in tools
        assert "found no candidate to follow up" in two.answer
    else:
        kind, value = followed
        step = next(s for s in _tool_steps(two) if s.tool == "investigate_entity")
        assert step.params.get("value") == value and step.params.get("kind") == kind, step.params
        assert f"`{value}`" in two.answer.split("\n\n", 1)[0]
        assert two.blocks and two.blocks[0]["type"] == "entity"
    if slug == "hunt-password-spray":
        assert "Outcomes: " in two.answer and "`success`" in two.answer
    if slug == "hunt-web-tier-scan":
        assert "no candidate matched its finding `access`" in two.answer
    prior.append(_prior_exchange(second, two, 2))

    # Step 3: the report of that hunt, in the sections the step lists, saved to Reports; never
    # a report anchored on an unrelated case.
    three = await _turn(demo_state, third, origin="user", prior=list(prior))
    assert [s.tool for s in _tool_steps(three)] == [hunt_tool]
    assert "CASE-" not in three.answer and "highest-risk open case" not in three.answer
    report = next(b for b in three.blocks if b.get("type") == "report")
    hunt_id = str(_tool_steps(one)[0].params.get("id") or "")
    assert report["title"] == (f"Hunt report: {hunt_id}" if hunt_tool == "run_hunt"
                               else "Hunt report: rare process names")
    headings = [s["heading"] for s in report["sections"]]
    assert headings[:3] == ["Hypothesis", "Scope and data", "Queries run"], headings
    assert {"Findings", "Outcome", "Recommendations", "Data gaps"} <= set(headings), headings
    text = json.dumps(report)
    assert "Re-run this" in text and "demo-" not in report["title"]
    assert three.answer.endswith("The full report is below, and it is being saved to your Reports.")
