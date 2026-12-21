"""Round 20 (LOGS SPEC 4.16, LOGS-D25): pre-send rows in the readers that list tool steps.

Every agent read writes one ``ES_QUERY`` row BEFORE it is sent (``tool_input.status`` is
``"sent"``, R20-D5). Its outcome is recorded later by either

- a ``TOOL_CALL`` row of the same run whose ``tool_input.log_reads[]`` names its ``read_id``
  (the investigator), or
- a later ``ES_QUERY`` row with the same ``tool_input.read_id`` and no ``"sent"`` status (chat's
  end-of-call rows).

Readers that list tool steps (the rationale, the Timeline's Investigate stage, the trace spans
and the case trace route) fold the pre-send rows first, so three tool calls over four sources
read as three steps, not fifteen: a pre-send row with an outcome is dropped; an orphan (the run
or turn ended after the send) is kept unchanged for the caller to label :data:`ORPHAN_LABEL`.
The Audit log and its export show every row as stored. Pure: no I/O, never raises.
"""

from __future__ import annotations

from typing import Any, Iterable, Mapping, Sequence

from ..constants import PRE_SEND_STATUS

ORPHAN_LABEL = "Read sent; no outcome recorded"

_ES_QUERY = "es_query"
_TOOL_CALL = "tool_call"


def _get(row: Any, key: str) -> Any:
    if isinstance(row, Mapping):
        return row.get(key)
    return getattr(row, key, None)


def _action(row: Any) -> str:
    value = _get(row, "action_type")
    return str(getattr(value, "value", value) or "").lower()


def _input(row: Any) -> Mapping[str, Any]:
    value = _get(row, "tool_input")
    return value if isinstance(value, Mapping) else {}


def is_pre_send_row(row: Any) -> bool:
    """An ``ES_QUERY`` row written before its read was sent (``tool_input.status == "sent"``)."""
    return _action(row) == _ES_QUERY and _input(row).get("status") == PRE_SEND_STATUS


def _source(value: Any) -> str | None:
    return str(value) if value not in (None, "") else None


def outcome_keys(rows: Iterable[Any]) -> set[tuple[str | None, str, str | None]]:
    """``(run_id, read_id, source_id)`` of every read whose outcome a row records: each entry of a
    ``TOOL_CALL`` row's ``tool_input.log_reads`` and each chat end-of-call ``ES_QUERY`` row that
    names a ``read_id``."""
    keys: set[tuple[str | None, str, str | None]] = set()
    for row in rows:
        run_id = _source(_get(row, "run_id"))
        action = _action(row)
        tool_input = _input(row)
        if action == _TOOL_CALL:
            for entry in tool_input.get("log_reads") or ():
                if isinstance(entry, Mapping) and entry.get("read_id"):
                    keys.add((run_id, str(entry["read_id"]), _source(entry.get("source_id"))))
        elif action == _ES_QUERY and tool_input.get("status") != PRE_SEND_STATUS and tool_input.get("read_id"):
            keys.add((run_id, str(tool_input["read_id"]), _source(_get(row, "source_id"))))
    return keys


def _has_outcome(row: Any, keys: set[tuple[str | None, str, str | None]]) -> bool:
    tool_input = _input(row)
    read_id = tool_input.get("read_id")
    if not read_id:
        return False
    run_id = _source(_get(row, "run_id"))
    source_id = _source(_get(row, "source_id"))
    if (run_id, str(read_id), source_id) in keys:
        return True
    # A chat read id is unique on its own (``c-`` and 12 hex): its end row may carry the
    # source id the connector announced under a different spelling, or no run id.
    return any(rid == str(read_id) and (sid is None or source_id is None or sid == source_id)
               for (_run, rid, sid) in keys if str(read_id).startswith("c-"))


def fold_pre_send_rows(rows: Sequence[Any]) -> list[Any]:
    """``rows`` without the pre-send rows that have an outcome (order kept). An orphan pre-send
    row (no outcome recorded) is kept unchanged; the caller labels it :data:`ORPHAN_LABEL`."""
    keys = outcome_keys(rows)
    return [row for row in rows if not (is_pre_send_row(row) and _has_outcome(row, keys))]


def fold_for_display(rows: Sequence[Any]) -> list[Any]:
    """:func:`fold_pre_send_rows`, with every remaining (orphan) pre-send row returned as a dict
    copy whose ``tool_output_summary`` reads :data:`ORPHAN_LABEL` (the readers' step text)."""
    out: list[Any] = []
    for row in fold_pre_send_rows(rows):
        if is_pre_send_row(row):
            copy = dict(row) if isinstance(row, Mapping) else dict(getattr(row, "__dict__", {}) or {})
            if not isinstance(row, Mapping) and hasattr(row, "model_dump"):
                copy = row.model_dump(mode="json")
            copy["tool_output_summary"] = ORPHAN_LABEL
            out.append(copy)
        else:
            out.append(row)
    return out


def is_orphan(row: Any, rows: Sequence[Any] | None = None) -> bool:
    """A pre-send row with no outcome among ``rows`` (``None``: assume none)."""
    if not is_pre_send_row(row):
        return False
    if rows is None:
        return True
    return not _has_outcome(row, outcome_keys(rows))


__all__ = ["ORPHAN_LABEL", "fold_for_display", "fold_pre_send_rows", "is_orphan", "is_pre_send_row",
           "outcome_keys"]
