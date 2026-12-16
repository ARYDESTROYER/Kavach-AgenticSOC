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


# --------------------------------------------------------------------------- #
# A6, the Demo planner half (part 1 step B): the right record_kind and words
# --------------------------------------------------------------------------- #
def _plan(question: str, *rounds):
    from app.engine.demo_chat import plan_turn

    from tests.test_demo_chat_planner import prompt

    return plan_turn(prompt(question, *rounds))


def _log_calls(question: str) -> list[dict]:
    from tests.test_demo_chat_planner import tools_of

    return [inp for name, inp in tools_of(_plan(question)) if name in ("search_logs", "log_stats",
                                                                        "investigate_entity")]


def test_the_demo_planner_asks_for_alerts_when_the_question_does() -> None:
    (logs,) = _log_calls("How many alerts did 10.0.0.5 trigger yesterday?")
    assert logs["record_kind"] == "alert" and logs["entity"] == "10.0.0.5"


def test_the_demo_planner_asks_for_event_logs_when_the_question_does() -> None:
    assert _log_calls("Show me the event logs for host web-01") == [{"host": "web-01", "record_kind": "event"}]


def test_the_demo_planner_leaves_the_kind_open_for_an_investigation() -> None:
    calls = _log_calls("Investigate 10.0.0.5")
    assert calls and all("record_kind" not in c for c in calls)


def _answer(question: str, inp: dict, obs: dict) -> str:
    from tests.test_demo_chat_planner import art, call, final_of

    arts = [art("a1", "table", {"columns": [], "rows": []}, "Matching records")]
    _header, body = final_of(_plan(question, [call("search_logs", obs, inp=inp, artifacts=arts, summary="3")]))
    return body


def _obs(**extra) -> dict:
    return {"window": "last 24h", "filters": {"host": "web-01"}, "total": 3, "exact": True,
            "sources": [{"name": "Demo", "status": "ok"}], **extra}


def test_the_demo_answer_counts_in_the_kind_asked_for() -> None:
    body = _answer("Show me the event logs for host web-01", {"host": "web-01", "record_kind": "event"},
                   _obs(record_kind="event", record_kinds={"event": 3}, record_kinds_sentence="3 events"))
    assert body.startswith("**3 event log entries** match host `web-01`")
    alerts = _answer("Show me the alert logs for host web-01", {"host": "web-01", "record_kind": "alert"},
                     _obs(record_kind="alert", record_kinds={"alert": 3}, record_kinds_sentence="3 alerts"))
    assert alerts.startswith("**3 alerts** match host `web-01`")


def test_the_demo_answer_names_the_kinds_of_a_mixed_answer_and_never_calls_undeclared_records_alerts() -> None:
    mixed = _answer("Show me the logs for host web-01", {"host": "web-01"},
                    _obs(record_kinds={"alert": 1, "event": 2}, record_kinds_sentence="1 alert and 2 events"))
    assert "By kind: 1 alert and 2 events." in mixed
    undeclared = _answer("Show me the logs for host web-01", {"host": "web-01"},
                         _obs(record_kinds={"undeclared": 3}, record_kinds_sentence="3 undeclared records"))
    assert "Their feed declares no role, so they are not called alerts or events." in undeclared
    assert "**3 records**" in undeclared and "log event" not in undeclared
