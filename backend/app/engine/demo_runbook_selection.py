"""Selection facts for the seeded Demo history (Round 21, R21-RBS SPEC 5.10, RBS-D17).

The seeded Demo cases never pass through the pipeline, which stamps ``Case.selection_facts``
from a cluster's member events. This module gives each seeded case the facts live extraction
would read from its storyline's events, so Compare and the other methods have facts on the
Demo history from the first paint:

* A case whose rule is a storyline's (a Demo source's native rule for it,
  ``demo_generator.NATIVE_RULE_TO_STORY``, or the generator's own ``demo_<story>``): the facts
  ``runbook_select.extract_selection_facts`` reads from that storyline's events as the case's
  own Demo source renders them (``NativeDemoSource.storyline_raw``). Every Demo source but
  QRadar names the event by the storyline's name and carries its techniques; a QRadar offense
  names it by its rule value (dropped as equal to the case's rule) and carries no technique.
  A storyline rule on no Demo source reads the generator's per-event names
  (``demo_generator._STORY_RULE_NAMES``) and the storyline's techniques.
* Any other seeded case (the noisy-scanner tune cases, a source's low-confidence native alert,
  routine telemetry): an empty recorded object (``recorded_at`` set, empty lists), never
  ``None``, so the honesty line on Compare counts only cases created before this release.

Seeded runs and seeded guidance stay Rules and write no selection record. Pure and
deterministic for a seed; no store, no model, no network.
"""

from __future__ import annotations

import logging
import random
from functools import lru_cache
from typing import Any, Iterable

from ..models import CaseSelectionFacts
from ..utils import iso_now

logger = logging.getLogger("tlsoc.engine.demo_runbook_selection")

#: The instant the storyline events are rendered at (any fixed value: the names and techniques
#: do not depend on it).
_RENDER_AT_MILLIS = 1_767_225_600_000
_DEMO_STORY_PREFIX = "demo_"


def _story_of(rule_values: Iterable[str]) -> str | None:
    """The storyline a seeded case's rule values belong to, or ``None``."""
    from . import demo_generator as gen

    for value in rule_values:
        if not isinstance(value, str):
            continue
        story = gen.NATIVE_RULE_TO_STORY.get(value)
        if story:
            return story
        if value.startswith(_DEMO_STORY_PREFIX) and value[len(_DEMO_STORY_PREFIX):] in gen._STORYLINE_BY_ID:  # noqa: SLF001
            return value[len(_DEMO_STORY_PREFIX):]
    return None


def _source_key(source_id: Any) -> str | None:
    from .demo_sources import DEMO_SOURCE_SPECS

    for key, spec in DEMO_SOURCE_SPECS.items():
        if spec.source_id == source_id:
            return key
    return None


@lru_cache(maxsize=64)
def _storyline_events(source_key: str, story_id: str) -> tuple[Any, ...]:
    """The events ``source_key`` emits for one ignition of ``story_id`` (rendered once)."""
    from ..config import Preferences
    from . import demo_generator as gen
    from .demo_sources import NativeDemoSource

    story = gen._STORYLINE_BY_ID[story_id]  # noqa: SLF001 - same Demo world
    source = NativeDemoSource(source_key)
    return tuple(source.storyline_raw(story, random.Random(0), _RENDER_AT_MILLIS, Preferences()))


def _case_rule_values(case: Any) -> list[str]:
    values: list[str] = [str(v) for v in (getattr(case, "rule_ids", None) or []) if v]
    trigger = getattr(case, "trigger_reason", None)
    if trigger is not None:
        values += [str(v) for v in [getattr(trigger, "rule_value", ""), *(getattr(trigger, "rule_values", None) or [])] if v]
    return values


def demo_selection_facts(case: Any) -> CaseSelectionFacts:
    """The selection facts of a seeded Demo case (module docstring). Never ``None``."""
    from . import demo_generator as gen
    from .runbook_select import extract_selection_facts

    recorded_at = str(getattr(case, "created_at", "") or "") or iso_now()
    values = _case_rule_values(case)
    story = _story_of(values)
    if story is None:
        return CaseSelectionFacts(recorded_at=recorded_at)
    key = _source_key(getattr(case, "source_id", None))
    if key is not None:
        return extract_selection_facts(_storyline_events(key, story), rule_values=values, recorded_at=recorded_at)
    folded = {v.casefold() for v in values}
    names = [n for n in gen._STORY_RULE_NAMES.get(story, ())[:5] if n.casefold() not in folded]  # noqa: SLF001
    techniques = list(gen._STORYLINE_BY_ID[story].techniques)  # noqa: SLF001
    return CaseSelectionFacts(recorded_at=recorded_at, rule_names=names, source_techniques=techniques)


def stamp_demo_selection_facts(cases: Iterable[Any]) -> int:
    """Set :func:`demo_selection_facts` on every seeded case that has none, before the cases
    are saved. Returns the cases stamped. Never raises for one case."""
    stamped = 0
    for case in cases:
        if getattr(case, "selection_facts", None) is not None:
            continue
        try:
            case.selection_facts = demo_selection_facts(case)
            stamped += 1
        except Exception as exc:  # noqa: BLE001 - one case's facts never stop the others
            logger.warning("Demo selection facts not stamped on %s: %s",
                           str(getattr(case, "case_id", ""))[:80], exc)
    return stamped


__all__ = ["demo_selection_facts", "stamp_demo_selection_facts"]
