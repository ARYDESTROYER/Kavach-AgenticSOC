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
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import runbook_selection_digest as digest  # noqa: E402

#: The digest and the record count of ``runbook_selection_digest.records()`` under the
#: selection code at ``08248fa4`` (SIGNOFF I13).
PINNED_DIGEST = "8623d544f52eeddf3be6a932051f433a4a66904260b1d856ece28c3a78fc0588"
PINNED_RECORDS = 13_246


def test_digest_pinned_from_the_signoff_code() -> None:
    assert digest.FROZEN_AT == "08248fa4"
    assert digest.DIGEST_SCHEMA == 1


def test_selection_outputs_unchanged_since_signoff() -> None:
    value, count = digest.digest()
    assert count == PINNED_RECORDS
    assert value == PINNED_DIGEST


def test_encoding_keeps_types_apart() -> None:
    """The digest's encoding tells a tuple from a list, an integer from a float and one mapping
    order from another, so a value that is equal only after a conversion still counts as a
    change."""
    assert digest.line("k", digest.strict((1, 2))) != digest.line("k", digest.strict([1, 2]))
    assert digest.line("k", digest.strict(0)) != digest.line("k", digest.strict(0.0))
    assert digest.line("k", digest.strict({"a": 1, "b": 2})) != digest.line(
        "k", digest.strict({"b": 2, "a": 1})
    )
