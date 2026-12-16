"""HUNT-02 (Round 20 HUNT SPEC 4.12.6, 9.1 item 14; the recall gate of item 72 joins in
part 2): the canary harness.

The rotation override cycles slot 3's five fields and the three library pairs (seed
``i`` reads field ``i mod 5`` and pair ``i mod 3``), so over 50 seeds each conditional
gate has 10 to 17 qualifying seeds. Each canary records the slot expected to find it
under the seed's rotation. ``HUNT_CANARY_SEEDS`` is 5 in the full offline suite and 50
in the lane.
"""

from __future__ import annotations

from collections import Counter

import pytest

from app.engine.hunt_eval.canaries import (
    CANARY_KIND_NAMES,
    CANARY_KINDS,
    LIBRARY_PAIRS,
    SLOT3_FIELDS,
    RotationOverride,
    canary_seeds,
    expected_slot,
    rotation_for_seed,
)
from app.engine.hunt_eval.corpus import build_corpus
from app.hunts.catalog import BUILTIN_HUNT_IDS

NOW = 1_797_333_600_000


def test_the_rotation_override_cycles_the_fields_and_the_pairs() -> None:
    for i in range(50):
        rotation = rotation_for_seed(i)
        assert rotation.slot3_field == SLOT3_FIELDS[i % 5]
        assert rotation.library_hunts == LIBRARY_PAIRS[i % 3]
    assert sorted(h for pair in LIBRARY_PAIRS for h in pair) == sorted(BUILTIN_HUNT_IDS)
    rotations = [rotation_for_seed(i) for i in range(50)]
    process_seeds = sum(r.slot3_field == "process.name" for r in rotations)
    fts_seeds = sum("hunt-auth-fail-then-success" in r.library_hunts for r in rotations)
    assert 10 <= process_seeds <= 17 and 10 <= fts_seeds <= 17
    assert Counter(r.library_hunts for r in rotations) == {LIBRARY_PAIRS[0]: 17, LIBRARY_PAIRS[1]: 17,
                                                          LIBRARY_PAIRS[2]: 16}


def test_a_rotation_is_validated() -> None:
    with pytest.raises(ValueError):
        RotationOverride("process.args", LIBRARY_PAIRS[0])
    with pytest.raises(ValueError):
        RotationOverride("process.name", ("hunt-auth-spray", "hunt-auth-spray"))


def test_expected_slots_follow_the_rotation() -> None:
    assert expected_slot("watchlist_ip", None) == (1, True)
    assert expected_slot("first_seen_signin", None) == (2, True)
    assert expected_slot("burst", None) == (4, True)
    assert expected_slot("rare_process", None) == (4, False)
    assert expected_slot("rare_process", rotation_for_seed(0)) == (3, True)
    assert expected_slot("rare_process", rotation_for_seed(1)) == (4, False)
    assert expected_slot("fail_then_success", rotation_for_seed(0)) == (5, True)
    assert expected_slot("fail_then_success", rotation_for_seed(1)) == (4, False)
    with pytest.raises(ValueError):
        expected_slot("nope", None)


def test_the_canary_table() -> None:
    assert CANARY_KIND_NAMES == ("watchlist_ip", "first_seen_signin", "rare_process", "fail_then_success", "burst")
    gates = {k.kind: k.min_recall for k in CANARY_KINDS}
    assert gates == {"watchlist_ip": 1.0, "first_seen_signin": 0.95, "rare_process": 0.9,
                     "fail_then_success": 0.9, "burst": 0.8}


def test_the_seed_count_comes_from_the_environment() -> None:
    assert canary_seeds({}) == 5
    assert canary_seeds({"HUNT_CANARY_SEEDS": "50"}) == 50
    assert canary_seeds({"HUNT_CANARY_SEEDS": "zero"}) == 5
    assert canary_seeds({"HUNT_CANARY_SEEDS": "-3"}) == 5


@pytest.mark.parametrize("seed", range(canary_seeds()))
def test_each_seed_s_corpus_records_every_canary_and_its_expected_slot(seed: int) -> None:
    rotation = rotation_for_seed(seed)
    c = build_corpus(seed, NOW, profile="review", rotation=rotation)
    assert c.rotation == rotation
    assert tuple(k.kind for k in c.canaries) == CANARY_KIND_NAMES
    index = c.doc_index()
    lo, hi = c.review_window  # type: ignore[misc]
    for canary in c.canaries:
        assert (canary.expected_slot, canary.gate_applies) == expected_slot(canary.kind, rotation)
        assert all(lo <= index[ref].timestamp_ms < hi for ref in canary.event_ids)
    entities = [k.entity for k in c.canaries]
    assert len(set(entities)) == len(entities)
