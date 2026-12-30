"""SIGNOFF I13 (RBS D-20): the selection code may get faster, but no output may change.

``tests/runbook_selection_digest.py`` runs the selection code over the corpus splits (the tune
split, the first holdout and the second), the CI performance catalogue and its 120 inputs,
seeded random catalogues and inputs, Settings Compare and the match preview's loop, and encodes
every output: picks, tiers, postures, scores, explanations, the sentences a person reads, the
selection records, the ranked candidates in order, the shortlists, the AI paths, Compare's rows
and the match preview's counts and lists. The SHA-256 of that stream was computed from the
selection code as it stood at the round's sign-off (``08248fa4``), before any of the I13 work,
and is pinned here: a change that moves any output moves the digest.

If this fails, the selection code changed what it chooses or says. The I13 work must not do
that; a deliberate change of a method's behaviour is a ruling of its own and re-pins the digest
from the code it approves, with the reason in the Journal.

The digest was pinned while Rules was the only method a person could choose. SIGNOFF I104 then
made Weighted score and AI picks choosable (``config.RUNBOOK_SELECTION_AVAILABLE_MODES``) and
changed no method: the only outputs that moved are Settings Compare's ``available`` flags and
``available_methods``, in its four records. So the pinned digest is checked with the methods
offered at the pin, and a second test checks that the methods offered today move nothing else.
"""

from __future__ import annotations

import sys
from functools import lru_cache
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import runbook_selection_digest as digest  # noqa: E402

from app import config as config_module  # noqa: E402

#: The digest and the record count of ``runbook_selection_digest.records()`` under the
#: selection code at ``08248fa4`` (SIGNOFF I13).
PINNED_DIGEST = "8623d544f52eeddf3be6a932051f433a4a66904260b1d856ece28c3a78fc0588"
PINNED_RECORDS = 13_246
#: The methods a person could choose when the digest was pinned: Rules alone (SIGNOFF W6).
AVAILABLE_AT_PIN: tuple[str, ...] = ("rules",)
#: The fields that say which methods a person may choose, in Settings Compare's answer.
_AVAILABILITY_FIELDS = frozenset({"available", "available_methods"})


@lru_cache(maxsize=2)
def _records_offering(modes: tuple[str, ...]) -> tuple[tuple[str, Any], ...]:
    """Every digest record while ``modes`` are the methods a person may choose."""
    saved = config_module.RUNBOOK_SELECTION_AVAILABLE_MODES
    config_module.RUNBOOK_SELECTION_AVAILABLE_MODES = modes
    try:
        return tuple(digest.records())
    finally:
        config_module.RUNBOOK_SELECTION_AVAILABLE_MODES = saved


def _without_availability(value: Any) -> Any:
    """A strict encoding with Compare's availability fields left out of every model in it."""
    if isinstance(value, list):
        return [_without_availability(v) for v in value]
    if not isinstance(value, dict):
        return value
    out: dict[str, Any] = {}
    for key, item in value.items():
        if key == "dict" and isinstance(item, list):
            out[key] = [[k, _without_availability(v)] for k, v in item if k not in _AVAILABILITY_FIELDS]
        elif key == "set" and "model" in value:
            out[key] = [name for name in item if name not in _AVAILABILITY_FIELDS]
        else:
            out[key] = _without_availability(item)
    return out


def test_digest_pinned_from_the_signoff_code() -> None:
    assert digest.FROZEN_AT == "08248fa4"
    assert digest.DIGEST_SCHEMA == 1


def test_selection_outputs_unchanged_since_signoff() -> None:
    value, count = digest.digest(_records_offering(AVAILABLE_AT_PIN))
    assert count == PINNED_RECORDS
    assert value == PINNED_DIGEST


def test_methods_offered_today_move_only_compare_availability() -> None:
    """SIGNOFF I104 changed which methods a person may choose and no method: with today's
    methods offered, every record but Settings Compare's is the pinned one, and Compare's differ
    only in their ``available`` flags and ``available_methods``, which name today's methods."""
    today_modes = tuple(config_module.RUNBOOK_SELECTION_AVAILABLE_MODES)
    today = _records_offering(today_modes)
    at_pin = _records_offering(AVAILABLE_AT_PIN)
    assert [key for key, _ in today] == [key for key, _ in at_pin]
    moved = [key for (key, a), (_key, b) in zip(today, at_pin) if digest.line(key, a) != digest.line(key, b)]
    assert all(key.startswith("compare:") for key in moved), moved
    assert bool(moved) == (today_modes != AVAILABLE_AT_PIN)
    for (key, a), (_key, b) in zip(today, at_pin):
        assert digest.line(key, _without_availability(a)) == digest.line(key, _without_availability(b)), key
    for key, value in today:
        if key.startswith("compare:"):
            fields = dict(value[0]["fields"]["dict"])
            assert fields["available_methods"] == list(today_modes), key
            flags = {dict(m["dict"])["method"]: dict(m["dict"])["available"] for m in fields["methods"]}
            assert flags == {m: m in today_modes for m in flags}, key


def test_encoding_keeps_types_apart() -> None:
    """The digest's encoding tells a tuple from a list, an integer from a float and one mapping
    order from another, so a value that is equal only after a conversion still counts as a
    change."""
    assert digest.line("k", digest.strict((1, 2))) != digest.line("k", digest.strict([1, 2]))
    assert digest.line("k", digest.strict(0)) != digest.line("k", digest.strict(0.0))
    assert digest.line("k", digest.strict({"a": 1, "b": 2})) != digest.line(
        "k", digest.strict({"b": 2, "a": 1})
    )
