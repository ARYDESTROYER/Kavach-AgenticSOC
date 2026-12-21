"""The daily review's canary harness and its rotation override (HUNT SPEC 4.12.6).

Every ``review`` corpus (``build_corpus(..., profile="review")``) injects one canary of
each of five kinds into the reviewed day; each kind has the review slot expected to
find it and a recall gate over the lane's seeds. Two slots depend on the review's
rotation: slot 3 reads one rotating field a day and slots 5 and 6 run the rotation's
top two library hunts. So that the conditional gates have enough qualifying seeds, the
harness passes a :class:`RotationOverride` that cycles them evenly: seed ``i`` reads the
slot 3 field ``i mod 5`` and the library pair ``i mod 3`` (10 to 17 qualifying seeds out
of 50). Production passes no override (HUNT SPEC 4.12.2, "Library rotation").

This module holds what part 1 builds: the override, the per-seed rotation, the canary
table and the seed count. The run itself (one review per seed and the recall per canary)
joins it with the review engine in part 2 (``engine/hunt_run.py``).
"""

from __future__ import annotations

import os
from dataclasses import dataclass

#: The fields slot 3 rotates over, in order (HUNT SPEC 4.12.5b).
SLOT3_FIELDS: tuple[str, ...] = (
    "process.name", "dns.question.name", "url.domain", "user_agent.original", "event.action",
)
#: The three pairs of built-in hunts the canary harness cycles slots 5 and 6 through, so
#: every built-in hunt runs on a third of the seeds.
LIBRARY_PAIRS: tuple[tuple[str, str], ...] = (
    ("hunt-auth-fail-then-success", "hunt-new-signin-source"),
    ("hunt-auth-spray", "hunt-web-exploit-then-upload"),
    ("hunt-multi-technique-source", "hunt-web-tier-scan"),
)
#: ``HUNT_CANARY_SEEDS`` in the environment: 5 in the full offline suite, 50 in the lane
#: (HUNT-D26; never below 30 in the lane).
DEFAULT_CANARY_SEEDS = 5
LANE_MIN_SEEDS = 30


@dataclass(frozen=True)
class RotationOverride:
    """A fixed rotation for one review: slot 3's field and slots 5 and 6's hunts."""

    slot3_field: str
    library_hunts: tuple[str, str]

    def __post_init__(self) -> None:
        if self.slot3_field not in SLOT3_FIELDS:
            raise ValueError(f"slot3_field must be one of {', '.join(SLOT3_FIELDS)}")
        if len(self.library_hunts) != 2 or self.library_hunts[0] == self.library_hunts[1]:
            raise ValueError("library_hunts names two different hunts")

    def library_slot(self, hunt_id: str) -> int | None:
        """5 or 6 when ``hunt_id`` runs in this rotation, else ``None``."""
        if hunt_id == self.library_hunts[0]:
            return 5
        if hunt_id == self.library_hunts[1]:
            return 6
        return None


def rotation_for_seed(i: int) -> RotationOverride:
    """Seed ``i`` reads slot 3 field ``i mod 5`` and library pair ``i mod 3``."""
    return RotationOverride(SLOT3_FIELDS[i % len(SLOT3_FIELDS)], LIBRARY_PAIRS[i % len(LIBRARY_PAIRS)])


def canary_seeds(env: dict[str, str] | None = None) -> int:
    """The number of canary seeds to run: ``HUNT_CANARY_SEEDS`` or 5."""
    raw = (env if env is not None else os.environ).get("HUNT_CANARY_SEEDS", "")
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_CANARY_SEEDS
    return value if value > 0 else DEFAULT_CANARY_SEEDS


@dataclass(frozen=True)
class CanaryKind:
    """One canary kind: what is injected, the slot expected to find it, and its gate."""

    kind: str
    injected_as: str
    expected_slot: str
    gate: str
    #: The recall a qualifying seed set must reach.
    min_recall: float


CANARY_KINDS: tuple[CanaryKind, ...] = (
    CanaryKind("watchlist_ip", "an outside address the test puts on the watchlist, with 5 connections",
               "1, the indicator sweep (an exact search)", "recall 1.0", 1.0),
    CanaryKind("first_seen_signin", "a user's successful sign-in from a new /24",
               "2, the success sign-in pair kind (ranked first)", "recall at least 0.95", 0.95),
    CanaryKind("rare_process", "a process name on one host, 3 events",
               "3 on seeds whose rotating field is process.name; 4 when sampled",
               "recall at least 0.9 on the seeds where slot 3 read process.name", 0.9),
    CanaryKind("fail_then_success", "6 failures then a success for one user from one address within 30 minutes",
               "5 or 6 when hunt-auth-fail-then-success runs; 4 when its events are sampled",
               "recall at least 0.9 on the seeds where that hunt ran", 0.9),
    CanaryKind("burst", "a host's DNS queries for new names under one new domain, about 20 times its usual "
               "rate for an hour", "4: rarity and busy pass the floor", "recall at least 0.8", 0.8),
)
CANARY_KIND_NAMES: tuple[str, ...] = tuple(k.kind for k in CANARY_KINDS)
#: The most false leads one run on the canary-free review corpus may report.
MAX_FALSE_LEADS_PER_RUN = 10


def expected_slot(kind: str, rotation: RotationOverride | None) -> tuple[int, bool]:
    """``(slot, counts_for_the_gate)`` for one canary under ``rotation``. Without a
    rotation (production) the conditional kinds name their fallback slot and do not
    count for their conditional gate."""
    if kind == "watchlist_ip":
        return 1, True
    if kind == "first_seen_signin":
        return 2, True
    if kind == "burst":
        return 4, True
    if kind == "rare_process":
        if rotation is not None and rotation.slot3_field == "process.name":
            return 3, True
        return 4, False
    if kind == "fail_then_success":
        slot = rotation.library_slot("hunt-auth-fail-then-success") if rotation is not None else None
        if slot is not None:
            return slot, True
        return 4, False
    raise ValueError(f"unknown canary kind {kind!r}")
