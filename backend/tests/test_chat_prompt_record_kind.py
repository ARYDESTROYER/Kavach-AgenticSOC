"""Round 20 (LOGS SPEC 4.9, A6, part 1): the chat system prompt tells alerts from event logs.

The "## Alerts and event logs" section sits before "## Lookup results"; the log tool signatures
take ``record_kind``; ``search_cases`` takes ``origin``; observations carry the per-kind sentence.
The Demo planner's wording and its pinned transcripts are part 1 step B.
"""

from __future__ import annotations

from app.agents.chat_tools.registry import get_tool
from app.agents.prompts import CHAT_AGENT_SYSTEM, render_chat_agent_system
from app.engine.record_kind import kinds_sentence


def test_the_section_is_in_the_chat_system_prompt() -> None:
    for prompt in (CHAT_AGENT_SYSTEM, render_chat_agent_system("", case_scoped=True)):
        assert "## Alerts and event logs" in prompt
        assert prompt.index("## Alerts and event logs") < prompt.index("## Lookup results")
        section = prompt.split("## Alerts and event logs", 1)[1].split("## Lookup results", 1)[0]
        for words in ("record_kind", "alert", "event", "undeclared", "group_by record_kind",
                      "Never call undeclared records alerts or events", "origin_role", "search_cases"):
            assert words in section, words
        assert chr(0x2014) not in section and chr(0x2013) not in section


def test_the_log_tools_name_the_kind_filter_and_cases_the_origin() -> None:
    for name in ("search_logs", "log_stats", "investigate_entity"):
        assert "record_kind" in get_tool(name).signature, name
    assert "origin" in get_tool("search_cases").signature
    assert "origin_role" in get_tool("case_stats").signature


def test_the_kind_sentence_the_observations_carry() -> None:
    assert kinds_sentence({"alert": 3, "event": 41}) == "3 alerts and 41 events"
    assert kinds_sentence({"alert": 1, "event": 1, "undeclared": 2}) == (
        "1 alert, 1 event and 2 records whose feed declares no role")
