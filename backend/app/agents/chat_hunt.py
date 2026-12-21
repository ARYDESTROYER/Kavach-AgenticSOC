"""The hunt outcome in a chat answer (Round 20, HUNT-07, HUNT SPEC 4.10.3, HUNT-D12).

A hypothesis hunt ends with one state in the final header's ``hunt`` field. This module
reads that field (:func:`parse_hunt_outcome`), compares the stated state with the
outcomes code computed for the turn's ``run_hunt`` calls, and materialises the outcome as
block kinds that already render (:func:`hunt_blocks`): a ``callout`` marked as the
assistant's (``provenance: ai``; the state is the model's reading, never a code
verdict), the findings as the turn's own artifacts, and a ``markdown`` block naming the
data gaps.

Nothing here reads a source, calls a model or changes a case (#3, #6). Every string the
model wrote is display-sanitised and cut to its bound; a value that does not validate is
dropped, never repaired into something else, and the field as a whole is dropped when its
state is not one of the four.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from ..models_hunts import (
    GAP_FIELD_CHARS,
    GAP_SOURCE_CHARS,
    HUNT_ID_CHARS,
    HUNT_STATES,
    HYPOTHESIS_CHARS,
    MAX_CODE_OUTCOMES,
    MAX_GAP_FIELDS,
    MAX_OUTCOME_DATA_GAPS,
    MAX_OUTCOME_FINDINGS,
    MAX_OUTCOME_MITRE,
    HuntCodeOutcome,
    HuntDataGap,
    HuntHypothesis,
    HuntOutcome,
)
from .blocks import MAX_BLOCKS_PER_MESSAGE, MaterialiseOptions, display_text, to_blocks, validate_blocks

logger = logging.getLogger("tlsoc.agents.chat_hunt")

#: The header key (HUNT SPEC 4.10.2).
HEADER_KEY = "hunt"
#: The words of each state in the callout ("Hunt outcome: Validated.").
STATE_WORDS: dict[str, str] = {
    "validated": "Validated", "invalidated": "Invalidated", "inconclusive": "Inconclusive",
    "failed_no_data": "Failed (no data)",
}
#: The state sentences (HUNT SPEC 6.5, slot outcomes; also the chat callout's).
STATE_SENTENCES: dict[str, str] = {
    "validated": "Found what the hypothesis describes.",
    "invalidated": "Looked and found nothing that matches.",
    "inconclusive": "Found something, or could not read everything, but not enough to say.",
}
#: Failed (no data): the first gap that names fields, else a gap that names none.
FAILED_FIELDS_SENTENCE = "Could not look: {fields} are missing on {source}."
FAILED_FIELD_SENTENCE = "Could not look: {fields} is missing on {source}."
FAILED_NO_EVENTS_SENTENCE = "No source declares event logs."
#: A gap that names a source but no field (a push source that holds none of the records the
#: hunt reads: none in the window, or no history), worded as the data-gaps block words it.
FAILED_SOURCE_SENTENCE = "Could not look: {source} holds none of the records the hunt reads."
FAILED_GENERIC_SENTENCE = "Could not look: the data the hunt needs is missing."
#: The mismatch sentence (HUNT-D12), once per differing hunt, at most three.
CODE_DIFFERS_SENTENCE = "The hunt's own outcome was {state}."
CODE_DIFFERS_NAMED_SENTENCE = "{hunt_id}: the hunt's own outcome was {state}."
MAX_DIFFER_SENTENCES = 3
#: The callout's lead words, which also tell whether the blocks already show the outcome.
CALLOUT_PREFIX = "Hunt outcome:"
#: The tones of HUNT-D12. Never ``success``, which would read as "safe".
STATE_TONES: dict[str, str] = {
    "validated": "warning", "invalidated": "info", "inconclusive": "info", "failed_no_data": "warning",
}
DATA_GAPS_TITLE = "Data gaps"

_REF_RE = re.compile(r"^(t[1-9][0-9]{0,2}\.a[1-9][0-9]{0,2})(?:#row([1-9][0-9]{0,3}))?$")
_MITRE_RE = re.compile(r"^T[0-9]{4}(?:\.[0-9]{3})?$")
_FIELD_RE = re.compile(r"^[A-Za-z0-9_@][A-Za-z0-9_.@-]{0,63}$")
_HUNT_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
_BLOCK_ID_RE = re.compile(r"^b([0-9]{1,4})$")


# --------------------------------------------------------------------------- #
# Code outcomes
# --------------------------------------------------------------------------- #
def code_outcome_of(observation: Any) -> HuntCodeOutcome | None:
    """The outcome a ``run_hunt`` observation states (``run_hunt_outcome``), as a model."""
    from .chat_tools.hunt import run_hunt_outcome

    if not isinstance(observation, Mapping):
        return None
    found = run_hunt_outcome(observation)
    if found is None or not _HUNT_ID_RE.fullmatch(found["hunt_id"]):
        return None
    return HuntCodeOutcome(hunt_id=found["hunt_id"][:HUNT_ID_CHARS], state=found["state"])  # type: ignore[arg-type]


def add_code_outcome(outcomes: list[HuntCodeOutcome], observation: Any) -> None:
    """Keep the code outcome of one ``run_hunt`` call (a repeated identical one once, at
    most :data:`MAX_CODE_OUTCOMES`)."""
    found = code_outcome_of(observation)
    if found is None or found in outcomes or len(outcomes) >= MAX_CODE_OUTCOMES:
        return
    outcomes.append(found)


# --------------------------------------------------------------------------- #
# Parsing the header field
# --------------------------------------------------------------------------- #
def _text(value: Any, limit: int) -> str:
    return display_text(value, limit) if isinstance(value, str) else ""


def _hypothesis(raw: Any) -> HuntHypothesis:
    if not isinstance(raw, Mapping):
        return HuntHypothesis()
    behaviour = raw.get("behavior")
    if not isinstance(behaviour, str) or not behaviour.strip():
        behaviour = raw.get("behaviour")
    return HuntHypothesis(
        actor=_text(raw.get("actor"), HYPOTHESIS_CHARS), behavior=_text(behaviour, HYPOTHESIS_CHARS),
        location=_text(raw.get("location"), HYPOTHESIS_CHARS), evidence=_text(raw.get("evidence"), HYPOTHESIS_CHARS),
    )


def _mitre_ids() -> frozenset[str]:
    from ..hunts.catalog import mitre_ids

    try:
        return mitre_ids()
    except Exception:  # noqa: BLE001 -- without the bundle no id can be checked, so none is kept
        logger.warning("the bundled ATT&CK corpus could not be read", exc_info=True)
        return frozenset()


def _mitre(raw: Any) -> list[str]:
    if not isinstance(raw, (list, tuple)):
        return []
    known = _mitre_ids()
    out: list[str] = []
    for item in raw[:64]:
        if not isinstance(item, str):
            continue
        tid = item.strip().upper()
        if _MITRE_RE.fullmatch(tid) and tid in known and tid not in out:
            out.append(tid)
        if len(out) >= MAX_OUTCOME_MITRE:
            break
    return out


def _row_count(artifact: Any) -> int | None:
    data = getattr(artifact, "data", None)
    rows = data.get("rows") if isinstance(data, Mapping) else None
    return len(rows) if isinstance(rows, list) else None


def _findings(raw: Any, artifacts: Mapping[str, Any]) -> list[str]:
    """Refs of this turn's artifacts (``tN.aK``), optionally one of a table's rows
    (``tN.aK#rowM``, M counted from 1); an unknown ref or row is dropped."""
    if not isinstance(raw, (list, tuple)):
        return []
    out: list[str] = []
    for item in raw[:64]:
        if not isinstance(item, str):
            continue
        ref = item.strip()
        match = _REF_RE.fullmatch(ref)
        if match is None or match.group(1) not in artifacts or ref in out:
            continue
        if match.group(2) is not None:
            rows = _row_count(getattr(artifacts[match.group(1)], "artifact", None))
            if rows is None or int(match.group(2)) > rows:
                continue
        out.append(ref)
        if len(out) >= MAX_OUTCOME_FINDINGS:
            break
    return out


def _data_gaps(raw: Any) -> list[HuntDataGap]:
    if not isinstance(raw, (list, tuple)):
        return []
    out: list[HuntDataGap] = []
    for item in raw[:32]:
        if not isinstance(item, Mapping):
            continue
        source = _text(item.get("source"), GAP_SOURCE_CHARS)
        fields_raw = item.get("fields")
        fields: list[str] = []
        if isinstance(fields_raw, (list, tuple)):
            for name in fields_raw[:32]:
                value = name.strip() if isinstance(name, str) else ""
                if _FIELD_RE.fullmatch(value) and len(value) <= GAP_FIELD_CHARS and value not in fields:
                    fields.append(value)
                if len(fields) >= MAX_GAP_FIELDS:
                    break
        if not source and not fields:
            continue
        out.append(HuntDataGap(source=source or "all sources", fields=fields))
        if len(out) >= MAX_OUTCOME_DATA_GAPS:
            break
    return out


def parse_hunt_outcome(header: Mapping[str, Any] | None, artifacts: Mapping[str, Any],
                       code_outcomes: Sequence[HuntCodeOutcome | Mapping[str, Any]] = ()) -> HuntOutcome | None:
    """``header.hunt`` as a :class:`HuntOutcome`, or ``None`` when absent or its state is
    not one of the four.

    ``artifacts`` are this turn's (``{"t2.a1": TurnArtifact, ...}``); a finding ref that is
    not one of them is dropped, like a block ref. ATT&CK ids outside the bundled corpus are
    dropped. ``code_outcomes`` are the outcomes code computed for the turn's ``run_hunt``
    calls (at most six): ``matches_code`` is true when the stated state equals every one,
    false when it differs from any, ``None`` when there is none. Never raises."""
    try:
        raw = header.get(HEADER_KEY) if isinstance(header, Mapping) else None
        if not isinstance(raw, Mapping):
            return None
        state = raw.get("state")
        state = state.strip().lower() if isinstance(state, str) else ""
        if state not in HUNT_STATES:
            return None
        codes: list[HuntCodeOutcome] = []
        for item in code_outcomes:
            model = item if isinstance(item, HuntCodeOutcome) else _code_model(item)
            if model is not None and model not in codes:
                codes.append(model)
            if len(codes) >= MAX_CODE_OUTCOMES:
                break
        matches: bool | None = None
        if codes:
            matches = all(c.state == state for c in codes)
        return HuntOutcome(
            state=state,  # type: ignore[arg-type]
            hypothesis=_hypothesis(raw.get("hypothesis")), mitre=_mitre(raw.get("mitre")),
            findings=_findings(raw.get("findings"), artifacts), data_gaps=_data_gaps(raw.get("data_gaps")),
            code_outcomes=codes, matches_code=matches,
        )
    except Exception:  # noqa: BLE001 -- the outcome is presentation; an answer never fails on it
        logger.warning("the hunt outcome could not be read", exc_info=True)
        return None


def _code_model(item: Any) -> HuntCodeOutcome | None:
    if not isinstance(item, Mapping):
        return None
    hunt_id, state = item.get("hunt_id"), item.get("state")
    if not isinstance(hunt_id, str) or not _HUNT_ID_RE.fullmatch(hunt_id) or state not in HUNT_STATES:
        return None
    return HuntCodeOutcome(hunt_id=hunt_id, state=state)


# --------------------------------------------------------------------------- #
# Blocks
# --------------------------------------------------------------------------- #
def _join(items: Sequence[str]) -> str:
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


def _code_words(fields: Iterable[str]) -> list[str]:
    return [f"`{f}`" for f in fields]


def state_sentence(outcome: HuntOutcome) -> str:
    """The callout's sentence for the stated state (a failed hunt names its first gap)."""
    if outcome.state != "failed_no_data":
        return STATE_SENTENCES[outcome.state]
    named = next((g for g in outcome.data_gaps if g.fields), None)
    if named is not None:
        template = FAILED_FIELD_SENTENCE if len(named.fields) == 1 else FAILED_FIELDS_SENTENCE
        return template.format(fields=_join(named.fields), source=named.source)
    if any(g.source == "all sources" for g in outcome.data_gaps):
        return FAILED_NO_EVENTS_SENTENCE
    if outcome.data_gaps:
        return FAILED_SOURCE_SENTENCE.format(source=outcome.data_gaps[0].source)
    return FAILED_GENERIC_SENTENCE


def code_state_word(state: str) -> str:
    return STATE_WORDS.get(state, state).lower()


def callout_text(outcome: HuntOutcome) -> str:
    """"Hunt outcome: {State}. {sentence}" and, when the stated state differs from code's,
    one sentence per differing hunt (at most three)."""
    parts = [f"{CALLOUT_PREFIX} {STATE_WORDS[outcome.state]}. {state_sentence(outcome)}"]
    differing = [c for c in outcome.code_outcomes if c.state != outcome.state]
    named = len(outcome.code_outcomes) > 1
    for code in differing[:MAX_DIFFER_SENTENCES]:
        word = code_state_word(code.state)
        parts.append(CODE_DIFFERS_NAMED_SENTENCE.format(hunt_id=code.hunt_id, state=word) if named
                     else CODE_DIFFERS_SENTENCE.format(state=word))
    return " ".join(parts)


def data_gaps_text(outcome: HuntOutcome) -> str:
    """"Data gaps: ..." from the stated gaps (sources and field names only)."""
    lines: list[str] = []
    for gap in outcome.data_gaps:
        source = gap.source.replace("`", "'")
        if gap.fields:
            lines.append(f"{source} has no {_join(_code_words(gap.fields))}")
        elif source == "all sources":
            lines.append(FAILED_NO_EVENTS_SENTENCE.rstrip("."))
        else:
            lines.append(f"{source} holds none of the records the hunt reads")
    return "Data gaps: " + "; ".join(lines) + "."


def _is_outcome_callout(block: Mapping[str, Any]) -> bool:
    """A callout that speaks for the hunt outcome (its text starts with the reserved
    :data:`CALLOUT_PREFIX`)."""
    return (block.get("type") == "callout" and isinstance(block.get("text"), str)
            and block["text"].lstrip().startswith(CALLOUT_PREFIX))


def _next_ids(blocks: Sequence[Mapping[str, Any]]) -> Iterable[str]:
    highest = 0
    stack: list[Mapping[str, Any]] = list(blocks)
    while stack:
        block = stack.pop()
        match = _BLOCK_ID_RE.fullmatch(str(block.get("id") or ""))
        if match:
            highest = max(highest, int(match.group(1)))
        for section in block.get("sections") or []:
            if isinstance(section, Mapping):
                stack.extend(b for b in section.get("blocks") or [] if isinstance(b, Mapping))
    n = highest
    while True:
        n += 1
        yield f"b{n}"


def hunt_blocks(outcome: HuntOutcome, blocks: Sequence[dict[str, Any]], artifacts: Mapping[str, Any],
                shown_refs: Sequence[str]) -> tuple[list[dict[str, Any]], list[str]]:
    """The answer's blocks with the hunt outcome materialised (HUNT SPEC 4.10.3):

    * a callout first (``provenance: ai``, the tones of HUNT-D12), unless a block already
      shows the outcome. The prefix "Hunt outcome:" speaks for the outcome, so a callout the
      model wrote with it stands only when it names the stated state and code does not
      disagree, and then with the tone of HUNT-D12 (never ``success``, which reads as
      "safe"); any other such callout is replaced by code's, which says "The hunt's own
      outcome was ..." when the stated state differs from code's;
    * then each finding the blocks do not show yet, as its artifact's default view;
    * then a markdown block "Data gaps: ..." when the outcome names gaps.

    Returns ``(blocks, refs)``: the validated blocks and the finding refs added. Never
    raises: on any failure the blocks come back unchanged."""
    try:
        ids = _next_ids(blocks)
        own = [b for b in blocks if _is_outcome_callout(b)]
        stands = (bool(own) and outcome.matches_code is not False
                  and own[0]["text"].lstrip().startswith(f"{CALLOUT_PREFIX} {STATE_WORDS[outcome.state]}."))
        head: list[dict[str, Any]] = []
        if stands:
            kept = [dict(b, tone=STATE_TONES[outcome.state], provenance="ai") if b is own[0] else b
                    for b in blocks if b is own[0] or not _is_outcome_callout(b)]
        else:
            kept = [b for b in blocks if not _is_outcome_callout(b)]
            head.append({"type": "callout", "id": next(ids), "provenance": "ai",
                         "tone": STATE_TONES[outcome.state], "text": callout_text(outcome)})
        tail: list[dict[str, Any]] = []
        added: list[str] = []
        shown = set(shown_refs)
        room = MAX_BLOCKS_PER_MESSAGE - len(kept) - len(head) - (1 if outcome.data_gaps else 0)
        for ref in outcome.findings:
            base = ref.split("#", 1)[0]
            if base in shown or base in added or room <= 0:
                continue
            entry = artifacts.get(base)
            if entry is None:
                continue
            made = to_blocks(entry.artifact, MaterialiseOptions(block_id=next(ids),
                                                                from_step=getattr(entry, "from_step", None)))
            if made:
                tail.extend(made)
                added.append(base)
                room -= len(made)
        if outcome.data_gaps:
            tail.append({"type": "markdown", "id": next(ids), "provenance": "ai", "title": DATA_GAPS_TITLE,
                         "text": data_gaps_text(outcome)})
        validated, _dropped = validate_blocks([*head, *kept, *tail])
        return validated, added
    except Exception:  # noqa: BLE001 -- presentation only: the answer keeps its own blocks
        logger.warning("the hunt outcome blocks could not be built", exc_info=True)
        return list(blocks), []


__all__ = [
    "CALLOUT_PREFIX", "HEADER_KEY", "STATE_SENTENCES", "STATE_TONES", "STATE_WORDS", "add_code_outcome",
    "callout_text", "code_outcome_of", "data_gaps_text", "hunt_blocks", "parse_hunt_outcome", "state_sentence",
]
