"""Wire models of hunting (Round 20 HUNT, HUNT SPEC 4.4).

Kept apart from ``app.models`` (the ``models_sources.py`` pattern): it imports nothing
from ``app.models``, which gains only the line ``ChatResponse.hunt`` from here. Every
string a model, a log or a person supplied is plain data (#9) and is cut to its bound by
the code that builds these models (``agents/chat_hunt.py``); the bounds below are counted
in characters and enforced again by the validators.

Part 1 (HUNT-07) holds the hunt outcome of a chat answer. The daily event review's
models (reports, leads, the schedule) join this module in part 2.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

#: The four outcomes of a hunt (HUNT SPEC 4.10.2, 4.12.2). A fifth state is never read.
HuntState = Literal["validated", "invalidated", "inconclusive", "failed_no_data"]
HUNT_STATES: tuple[str, ...] = ("validated", "invalidated", "inconclusive", "failed_no_data")

HYPOTHESIS_CHARS = 300
MAX_OUTCOME_MITRE = 8
MAX_OUTCOME_FINDINGS = 12
MAX_OUTCOME_DATA_GAPS = 8
MAX_GAP_FIELDS = 8
GAP_SOURCE_CHARS = 120
GAP_FIELD_CHARS = 64
MAX_CODE_OUTCOMES = 6
HUNT_ID_CHARS = 64
#: ``tN.aK`` or ``tN.aK#rowM`` (an artifact of this turn, optionally one of its rows).
FINDING_REF_PATTERN = r"^t[1-9][0-9]{0,2}\.a[1-9][0-9]{0,2}(?:#row[1-9][0-9]{0,3})?$"


class HuntHypothesis(BaseModel):
    """ABLE: actor, behaviour, location, evidence. ``behavior`` is the wire key; the
    Console shows it as "Behaviour" and the header parser reads ``behaviour`` too."""

    model_config = ConfigDict(extra="ignore")

    actor: str = Field(default="", max_length=HYPOTHESIS_CHARS)
    behavior: str = Field(default="", max_length=HYPOTHESIS_CHARS)
    location: str = Field(default="", max_length=HYPOTHESIS_CHARS)
    evidence: str = Field(default="", max_length=HYPOTHESIS_CHARS)


class HuntDataGap(BaseModel):
    """A source the hunt could not read for lack of data, with the fields it lacks (an
    empty list: the source, or no source, holds the record kind at all)."""

    model_config = ConfigDict(extra="ignore")

    source: str = Field(max_length=GAP_SOURCE_CHARS)
    fields: list[str] = Field(default_factory=list, max_length=MAX_GAP_FIELDS)


class HuntCodeOutcome(BaseModel):
    """The outcome code computed for one ``run_hunt`` call of the turn."""

    model_config = ConfigDict(extra="ignore")

    hunt_id: str = Field(max_length=HUNT_ID_CHARS)
    state: HuntState


class HuntOutcome(BaseModel):
    """A hypothesis hunt's outcome as the answer states it (HUNT-07, HUNT SPEC 4.10.3).

    ``state`` is the model's reading, so the Console marks it as the assistant's. When
    the turn ran ``run_hunt``, ``code_outcomes`` holds what code computed for each run
    and ``matches_code`` says whether the stated state equals every one of them (``None``
    when no ``run_hunt`` ran)."""

    model_config = ConfigDict(extra="ignore")

    state: HuntState
    hypothesis: HuntHypothesis = Field(default_factory=HuntHypothesis)
    mitre: list[str] = Field(default_factory=list, max_length=MAX_OUTCOME_MITRE)
    findings: list[str] = Field(default_factory=list, max_length=MAX_OUTCOME_FINDINGS)
    data_gaps: list[HuntDataGap] = Field(default_factory=list, max_length=MAX_OUTCOME_DATA_GAPS)
    code_outcomes: list[HuntCodeOutcome] = Field(default_factory=list, max_length=MAX_CODE_OUTCOMES)
    matches_code: bool | None = None


__all__ = [
    "FINDING_REF_PATTERN", "HUNT_STATES", "HuntCodeOutcome", "HuntDataGap", "HuntHypothesis", "HuntOutcome",
    "HuntState",
]
