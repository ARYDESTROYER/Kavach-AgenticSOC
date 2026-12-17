"""Which library hunts the daily review runs (Round 20, HUNT SPEC 4.12.2 "Library rotation",
plan B.2.1). Pure: the caller reads the cases, the detection coverage and the field
capabilities; this module only scores.

Per enabled, ready hunt:

* 3 points when one of its techniques is the most common in the last 7 days of cases (the
  Hunt starter's reading, ``engine/chat_starters.py``); a sub-technique matches its parent;
* 2 points when it has no detection coverage (one of its techniques is uncovered,
  ``engine/mitre_coverage.py``);
* 2 points when every field it needs is present on a target source;
* plus ``min(days since it last ran, 14) / 7`` (a hunt that never ran counts 14 days).

Ties break by a hash of the reviewed date and the hunt id. A hunt that is not ready (no
target source holds its fields) is skipped and reported as a data gap. The optional fixed
order is used only by the Demo and the canary harness; every real run passes none.
"""

from __future__ import annotations

import hashlib
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

MAX_DAYS = 14


@dataclass(frozen=True)
class RotationHunt:
    """What the rotation knows about one library hunt."""

    hunt_id: str
    mitre: tuple[str, ...]
    ready: bool = True
    fields_present: bool = True
    days_since_last_run: int | None = None
    enabled: bool = True


@dataclass
class RotationPick:
    hunt_id: str
    score: float
    components: dict[str, float] = field(default_factory=dict)
    skipped: bool = False
    reason: str | None = None
    tie: str = ""

    def as_dict(self) -> dict[str, Any]:
        return {"hunt_id": self.hunt_id, "score": round(self.score, 4), "components": dict(self.components),
                "skipped": self.skipped, "reason": self.reason}


def _matches(technique: str, top: str) -> bool:
    a, b = technique.upper(), top.upper()
    return a == b or a.startswith(b + ".") or b.startswith(a + ".")


def tie_break(reviewed_date: str, hunt_id: str) -> str:
    return hashlib.sha256(f"{reviewed_date}|{hunt_id}".encode()).hexdigest()


def rotate(hunts: Sequence[RotationHunt], *, reviewed_date: str, top_technique: str | None = None,
           uncovered: Collection[str] = (), fixed_order: Sequence[str] | None = None) -> list[RotationPick]:
    """Every enabled hunt scored and ordered, best first; not-ready hunts last, ``skipped``
    with the reason "no target source holds its fields". With ``fixed_order`` (the Demo and
    the canary harness only) the ready hunts follow that order instead of their scores."""
    picks: list[RotationPick] = []
    uncovered_set = {t.upper() for t in uncovered}
    for h in hunts:
        if not h.enabled:
            continue
        if not h.ready:
            picks.append(RotationPick(h.hunt_id, 0.0, skipped=True, reason="no target source holds its fields",
                                      tie=tie_break(reviewed_date, h.hunt_id)))
            continue
        components: dict[str, float] = {}
        if top_technique and any(_matches(t, top_technique) for t in h.mitre):
            components["top_technique"] = 3.0
        if any(t.upper() in uncovered_set for t in h.mitre):
            components["no_detection"] = 2.0
        if h.fields_present:
            components["fields_present"] = 2.0
        days = MAX_DAYS if h.days_since_last_run is None else max(0, min(int(h.days_since_last_run), MAX_DAYS))
        components["since_last_run"] = round(days / 7, 4)
        picks.append(RotationPick(h.hunt_id, sum(components.values()), components,
                                  tie=tie_break(reviewed_date, h.hunt_id)))
    ready = [p for p in picks if not p.skipped]
    skipped = sorted((p for p in picks if p.skipped), key=lambda p: p.hunt_id)
    if fixed_order is not None:
        rank: Mapping[str, int] = {hid: i for i, hid in enumerate(fixed_order)}
        ready.sort(key=lambda p: (rank.get(p.hunt_id, len(rank)), p.tie))
    else:
        ready.sort(key=lambda p: (-p.score, p.tie))
    return ready + skipped


def top_two(picks: Sequence[RotationPick], slots: int = 2) -> list[str]:
    """The hunts the library slots run (slots 5 and 6)."""
    return [p.hunt_id for p in picks if not p.skipped][: max(0, int(slots))]


__all__ = ["MAX_DAYS", "RotationHunt", "RotationPick", "rotate", "tie_break", "top_two"]
