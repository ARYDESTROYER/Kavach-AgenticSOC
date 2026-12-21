"""Round 18 integration review (LIVE-6): the seeded Demo's findings cite events.

The case Summary's Key findings show an event-count chip for a finding that cites events
(``EvidenceItem.event_ids``), and the chip opens Evidence narrowed to them. Every seeded
case's finding cites its first member events, so the Demo shows the chip and its flow.
Citing is no seed draw, so the seeded cases are otherwise as before.
"""
from __future__ import annotations

from app.engine import demo_generator as gen


def _all_seeded_cases():
    org = gen.build_org(1337)
    now = 1_700_000_000_000
    recent, _events = gen.generate_recent_preseed(1337, org, run_id="run-A", now_millis=now)
    hitl, tuner = gen.generate_capability_seed_cases(1337, org, run_id="run-A", now_millis=now)
    return [*gen.generate_historical_cases(1337, org, history_days=14, run_id="run-A", now_millis=now),
            *recent, *hitl, *tuner]


def test_every_seeded_finding_cites_its_first_member_events() -> None:
    cases = _all_seeded_cases()
    assert cases
    for case in cases:
        assert case.evidence, case.case_id
        cited = case.evidence[0].event_ids
        assert cited == case.member_event_ids[:3], case.case_id
        assert 1 <= len(cited) <= 3 and set(cited) <= set(case.member_event_ids)
