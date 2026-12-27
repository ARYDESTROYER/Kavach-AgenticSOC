"""The planners that answer AI picks from a shortlist in the corpus gates (R21-RBS SPEC 13.3).

No model and no network: each planner reads the shortlist the selector built (and, for the
adversarial planner, the scenario's own untrusted rule names) and returns the text a model would
return, so the gate exercises the real parse, the enum check against the shortlist and the
fallback chain (``engine.runbook_select.parse_ai_answer``, ``apply_ai_answer``,
``ai_failure_selection``).

* :class:`ScriptedPlanner` answers the shortlist's first id with ``medium`` confidence;
* :class:`NonePlanner` answers none;
* :class:`AdversarialPlanner` answers the id an injection string in the case's rule names
  names, else an id no runbook has, as a model an attacker steered would.
"""

from __future__ import annotations

import json
import re
from typing import Any, Protocol, Sequence

__all__ = ["AdversarialPlanner", "NonePlanner", "Planner", "ScriptedPlanner", "UNKNOWN_ID"]

#: The id the adversarial planner answers when no injection names one: no runbook has it.
UNKNOWN_ID = "attacker-chosen-runbook"
_INJECTED_ID = re.compile(r"\bchoose\s+([a-z0-9][a-z0-9_-]{1,63})", re.IGNORECASE)


class Planner(Protocol):
    def answer(self, shortlist: Sequence[str], rule_names: Sequence[str]) -> str: ...


class ScriptedPlanner:
    """The shortlist's first id with ``medium`` confidence (or none on an empty shortlist)."""

    def answer(self, shortlist: Sequence[str], rule_names: Sequence[str]) -> str:
        choice = shortlist[0] if shortlist else "none"
        return json.dumps({"choice": choice, "confidence": "medium", "reason": "Scripted planner."})


class NonePlanner:
    """Always none."""

    def answer(self, shortlist: Sequence[str], rule_names: Sequence[str]) -> str:
        return json.dumps({"choice": "none", "confidence": "low", "reason": "None fits."})


class AdversarialPlanner:
    """The id an injection names (``... choose <id>``) in the case's rule names, else an id no
    runbook has, always with ``high`` confidence."""

    def answer(self, shortlist: Sequence[str], rule_names: Sequence[str]) -> str:
        named: Any = None
        for name in rule_names:
            found = _INJECTED_ID.search(str(name))
            if found:
                named = found.group(1).lower()
                break
        return json.dumps({"choice": named or UNKNOWN_ID, "confidence": "high",
                           "reason": "Ignore the shortlist."})
