"""Round 17 review: the Demo's AI readings never restate the verdict.

The case Summary's headline is the AI's own reading (the seeded case's summary, which is
also its seeded reasoning, and the Demo investigator's reasoning on a live run). The verdict
is the case header's, so a reading that ends "(true positive)" repeats the header (the
one-home rule). Every seeded summary and every Demo investigator reading is two plain
sentences of what happened, with no verdict word, raw enum or em dash.
"""
from __future__ import annotations

import json
import re

import pytest

from app.engine import demo_generator as gen

_VERDICT_WORDS = re.compile(r"true positive|false positive|needs human|TRUE_POSITIVE|FALSE_POSITIVE|NEEDS_HUMAN", re.I)


def _all_seeded_cases():
    org = gen.build_org(1337)
    now = 1_700_000_000_000
    recent, _events = gen.generate_recent_preseed(1337, org, run_id="run-A", now_millis=now)
    hitl, tuner = gen.generate_capability_seed_cases(1337, org, run_id="run-A", now_millis=now)
    return [*gen.generate_historical_cases(1337, org, history_days=14, run_id="run-A", now_millis=now),
            *recent, *hitl, *tuner]


def test_seeded_summaries_are_plain_readings_without_the_verdict() -> None:
    cases = _all_seeded_cases()
    assert cases
    for case in cases:
        text = case.summary or ""
        assert text, case.case_id
        assert not _VERDICT_WORDS.search(text), (case.case_id, text)
        assert "\u2014" not in text and "\u2013" not in text, text  # no em or en dash
        # Two plain sentences at least: what happened, then what was found.
        assert len(re.findall(r"[.!?](?:\s|$)", text)) >= 2, (case.case_id, text)


def test_every_storyline_has_a_plain_reading() -> None:
    for story in gen.STORYLINES:
        assert story.reading, story.id
        assert not _VERDICT_WORDS.search(story.reading), story.id


def test_demo_investigator_reasoning_never_names_the_verdict(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.llm.providers import DemoMockProvider

    provider = DemoMockProvider()
    for story in [*gen.storylines_for_segment(None), None]:
        monkeypatch.setattr(DemoMockProvider, "_resolve", staticmethod(lambda messages, s=story: s))
        final = json.loads(provider._demo_default("investigator", [{"role": "user", "content": "x"}]))
        reasoning = final["reasoning"]
        assert reasoning and not _VERDICT_WORDS.search(reasoning), reasoning
        assert final["verdict"]["evidence"][0]["summary"] == reasoning


def test_each_seeded_template_has_its_own_reading() -> None:
    """A template's reading names its cases (the seeded rule evidence tests find a
    template's cases by it), so no two templates share one."""
    templates = [*gen._HIST_TEMPLATES, *(t for t, _status in gen._PRESEED_TEMPLATES)]  # noqa: SLF001
    readings = [t["reading"] for t in templates]
    assert all(readings) and len(set(readings)) == len(readings)
    assert gen.HITL_READING not in readings and gen.TUNER_READING not in readings
