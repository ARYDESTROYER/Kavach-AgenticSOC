"""Round 20 HUNT-03 (HUNT SPEC 4.10.2, 9.1 items 25 and 26): the chat prompt's hunting section and the
hunt tools in the catalogue.

The section appears once, after "## Alerts and event logs" and before "## Lookup results", points
back at the record-kind definitions instead of repeating them, and the rendered prompt is
deterministic. The header documents the ``hunt`` field. The hunt tools sit in ``TOOL_ORDER`` after
``log_fields``, count as log reads and need ``sources:read``.
"""

from __future__ import annotations

from app.agents.chat_tools.registry import LOG_TOOLS, TOOL_ORDER, catalogue, render_tool_signatures
from app.agents.prompts import render_chat_agent_system

#: The record-kind definition sentence the "Alerts and event logs" section owns.
KIND_DEFINITION = "alert (a detection a SIEM, EDR or rule already raised"


def _system() -> str:
    return render_chat_agent_system(render_tool_signatures(catalogue()))


def test_the_hunting_section_appears_once_in_its_place() -> None:
    system = _system()
    assert system.count("## Threat hunting") == 1
    alerts, hunting, lookups = (system.index(h) for h in ("## Alerts and event logs", "## Threat hunting",
                                                          "## Lookup results"))
    assert alerts < hunting < lookups
    section = system[hunting:lookups]
    assert "Actor, Behaviour, Location and Evidence (ABLE)" in section
    assert "validated, invalidated, inconclusive or failed_no_data" in section
    assert '"No candidates" means nothing matched in these sources, fields and window, never "no threat".' in section
    assert ("Hypothesis, Scope and data, Queries run, Findings,\n  Outcome, Recommendations, Data gaps"
            in section)
    # The record kinds are defined once, in "Alerts and event logs"; the hunting section points back.
    assert system.count(KIND_DEFINITION) == 1 and KIND_DEFINITION not in section
    assert "as \"Alerts and event\n  logs\" above defines them" in section
    assert "playbook" not in section.lower()


def test_the_header_documents_the_hunt_field() -> None:
    system = _system()
    line = next(line for line in system.splitlines() if line.startswith("- hunt: "))
    assert '"state": "validated|invalidated|inconclusive|failed_no_data"' in line
    assert '"hypothesis": {"actor", "behavior", "location", "evidence"}' in line


def test_the_rendered_prompt_is_deterministic() -> None:
    assert _system() == _system()


def test_the_hunt_tools_are_in_the_catalogue_in_order() -> None:
    names = [t.name for t in catalogue()]
    for name in ("hunt_analyze", "run_hunt", "hunt_library"):
        assert name in names
    assert TOOL_ORDER.index("log_fields") < TOOL_ORDER.index("hunt_analyze") < TOOL_ORDER.index("run_hunt") \
        < TOOL_ORDER.index("hunt_library")
    # The two that read sources count against the per-question log read cap.
    assert {"hunt_analyze", "run_hunt"} <= set(LOG_TOOLS) and "hunt_library" not in LOG_TOOLS
    by_name = {t.name: t for t in catalogue()}
    for name in ("hunt_analyze", "run_hunt", "hunt_library"):
        assert ("sources", "read") in tuple(by_name[name].requires), name
    signatures = render_tool_signatures(catalogue())
    assert "hunt_analyze(primitive=distinct|sequence|first_seen|rare|sample" in signatures
