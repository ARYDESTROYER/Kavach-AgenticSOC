"""Settings write checks for how a runbook is chosen (Round 21, R21-RBS SPEC 5.1). Not a router.

``RunbookSelectionConfig._repair`` repairs a stored value so one bad entry never resets the
document; a live edit asking for an impossible value answers 422 instead of being silently
repaired. :func:`reject_out_of_range_runbook_selection` reads the REQUEST BODY (never the merged
document), like ``routes._reject_out_of_range_runbook_trial``.

Two more rules of ``PUT /api/settings`` live here:

* ``runbooks.selection: null`` in a body means no change (RBS-D27): the stored block is put
  back after the merge (:func:`keep_selection_when_null`). A reset to the defaults would be a
  change of method, which ends running runbook trials.
* While Demo Mode is on, a change of method is held in the Demo run (SIGNOFF S6, which
  overrides the SPEC's ``409 runbook_selection_demo``): :func:`hold_selection_mode_in_demo`
  keeps the stored method in the real save and returns the method asked for, which
  :func:`apply_demo_selection_mode` then holds on the Demo stack, audited in the Demo audit log
  first. The stored settings never change for it, so no real runbook trial ends; a person
  evaluating in the seeded Demo can switch methods and see the result, and the choice ends with
  the Demo run. :func:`overlay_demo_selection_mode` shows the Demo's method in the settings
  reads while Demo Mode is on. Every other ``selection`` key saves in Demo Mode as other runbook
  settings do.
"""

from __future__ import annotations

import math
from typing import Any

from fastapi import HTTPException

from .. import config as _config
from ..config import RUNBOOK_SELECTION_BOUNDS, RUNBOOK_SELECTION_MODES
from ..constants import ActionType

_PREFIX = "Invalid settings: runbooks.selection"
_BOOL_KEYS: tuple[str, ...] = ("ai_close_calls_only", "use_source_techniques")
_MODE_FIELD = "runbooks.selection.mode"


def _fail(detail: str) -> None:
    raise HTTPException(status_code=422, detail=detail)


def available_modes() -> tuple[str, ...]:
    """The methods a person may choose in this release: ``config.RUNBOOK_SELECTION_AVAILABLE_MODES``
    read when asked, so the settings check and the selection routes share one source."""
    return tuple(_config.RUNBOOK_SELECTION_AVAILABLE_MODES)


def _choices() -> str:
    """The methods a person may choose, as words ("rules, scored or ai_shortlist")."""
    modes = list(available_modes())
    return modes[0] if len(modes) == 1 else ", ".join(modes[:-1]) + " or " + modes[-1]


def reject_out_of_range_runbook_selection(block: Any) -> None:
    """422 on a malformed ``runbooks.selection`` block in a settings request body. ``None``
    passes: it means no change (:func:`keep_selection_when_null`)."""
    if block is None:
        return
    if not isinstance(block, dict):
        _fail(f"{_PREFIX} must be an object")
    if "mode" in block and block["mode"] not in available_modes():
        if block["mode"] in RUNBOOK_SELECTION_MODES:
            _fail(f"{_PREFIX}.mode {block['mode']} is not available in this release: it missed its "
                  f"selection quality gate (choose {_choices()})")
        _fail(f"{_PREFIX}.mode must be {_choices()} (received {block['mode']!r})")
    for name in _BOOL_KEYS:
        if name in block and not isinstance(block[name], bool):
            _fail(f"{_PREFIX}.{name} must be true or false (received {block[name]!r})")
    for name, (lo, hi, integer) in RUNBOOK_SELECTION_BOUNDS.items():
        if name not in block:
            continue
        raw = block[name]
        numeric = not isinstance(raw, bool) and isinstance(raw, (int, float))
        finite = numeric and math.isfinite(float(raw))
        whole = finite and (isinstance(raw, int) or float(raw).is_integer())
        if finite and (whole or not integer) and lo <= float(raw) <= hi:
            continue
        expected = f"a whole number from {lo:g} to {hi:g}" if integer else f"a number from {lo:g} to {hi:g}"
        _fail(f"{_PREFIX}.{name} must be {expected} (received {raw!r})")


def keep_selection_when_null(body: Any, merged: dict[str, Any], current: Any) -> None:
    """Put the stored ``runbooks.selection`` back into ``merged`` when the body sent
    ``runbooks.selection: null`` (RBS-D27: no change, unlike ``runbooks.trial: null``)."""
    if not isinstance(body, dict):
        return
    runbooks = body.get("runbooks")
    if not isinstance(runbooks, dict) or "selection" not in runbooks or runbooks["selection"] is not None:
        return
    stored = getattr(getattr(current, "runbooks", None), "selection", None)
    block = merged.get("runbooks")
    if stored is not None and isinstance(block, dict):
        block["selection"] = stored.model_dump(mode="json")


def _requested_mode(body: Any) -> str | None:
    """The method a settings body asks for (``runbooks.selection.mode``), or ``None``."""
    if not isinstance(body, dict):
        return None
    runbooks = body.get("runbooks")
    block = runbooks.get("selection") if isinstance(runbooks, dict) else None
    mode = block.get("mode") if isinstance(block, dict) else None
    return mode if mode in available_modes() else None


def hold_selection_mode_in_demo(state: Any, body: Any, current: Any, validated: Any) -> tuple[Any, str | None]:
    """While Demo Mode is on: ``validated`` with the stored method put back, so the real save
    never changes it (and no real runbook trial ends), and the method the body asked for, which
    the caller holds in the Demo run (:func:`apply_demo_selection_mode`). Off Demo Mode:
    ``(validated, None)``. Pure: it changes nothing itself."""
    if not bool(getattr(state, "demo_active", False)):
        return validated, None
    stored = getattr(getattr(getattr(current, "runbooks", None), "selection", None), "mode", "rules")
    runbooks = validated.runbooks
    if runbooks.selection.mode != stored:
        validated = validated.model_copy(update={"runbooks": runbooks.model_copy(update={
            "selection": runbooks.selection.model_copy(update={"mode": stored}),
        })})
    return validated, _requested_mode(body)


async def apply_demo_selection_mode(state: Any, request: Any, *, run_id: str | None, mode: str | None) -> None:
    """Hold ``mode`` as the selection method of the Demo run ``run_id``, audited first in the
    Demo audit log (the change is to Demo-swapped state, as an enrichment edit in the Demo is).
    Nothing happens when no method was asked for, when it is already the Demo's method, or when
    that Demo run ended during the save (the stored method was never changed)."""
    if mode is None or run_id is None or getattr(state, "demo_run_id", None) != run_id:
        return
    from ..audit.context import audit_context
    from ..audit.write import audited_write
    from .deps import current_username
    from ..models import AuditChange, AuditTarget

    before = state.execution_prefs.runbooks.selection.mode
    if before == mode:
        return

    async def hold() -> bool:
        return bool(state.hold_demo_selection_mode(mode, run_id=run_id))

    await audited_write(
        state,
        sink="execution",
        action="settings.updated",
        target=AuditTarget(type="setting", id="runbooks", label="Runbooks"),
        expected_revision=None,
        changes=[AuditChange(field=_MODE_FIELD, before=before, after=mode)],
        write=hold,
        action_type=ActionType.STATUS,
        actor=current_username(request) or "",
        surface="settings",
        context=audit_context(request),
        result_summary=f"changed how runbooks are chosen in this Demo run: {before} to {mode}",
    )


def overlay_demo_selection_mode(state: Any, dumped: Any) -> Any:
    """``dumped`` (a settings document as a read returns it) with the Demo run's selection
    method while Demo Mode is on and a person chose one there; unchanged otherwise."""
    held = getattr(state, "demo_selection_mode", None)
    if not held or not isinstance(dumped, dict):
        return dumped
    runbooks = dumped.get("runbooks")
    block = runbooks.get("selection") if isinstance(runbooks, dict) else None
    if isinstance(block, dict):
        block["mode"] = held
    return dumped


async def after_settings_saved(state: Any, request: Any, before: Any, after: Any) -> list[str]:
    """After a settings save that changed how a runbook is chosen (RBS-D9, SPEC 5.8): end every
    running runbook trial of the real store recorded under another method (an unknown method
    included: the person confirmed that running trials end), each audited first on the
    ``control`` audit (``runbook.trial_stopped``), with its final reading stored as Stop trial
    stores it and one Inbox notice to its starter; then one ``runbook.selection_changed`` row.
    The investigator log access comparison continues. Never in Demo Mode (a Demo-held method is
    never stored, SIGNOFF S6). A store, audit or notice failure is logged and leaves that trial
    to the read-time end; the save is already done and answered. Returns the ended trial ids."""
    import logging

    from ..engine import runbook_trial as RT
    from ..engine.runbook_select import METHOD_LABELS, context_from_prefs
    from ..utils import iso_now

    log = logging.getLogger("tlsoc.api.runbook_selection_settings")
    old = context_from_prefs(before).effective_method
    new = context_from_prefs(after).effective_method
    if old == new or bool(getattr(state, "demo_active", False)):
        return []
    from ..audit.context import audit_context
    from ..audit.write import audited_write
    from ..models import AuditTarget
    from .deps import current_username
    from .routes_runbook_trials import _note_changed, _target, invalidate_trial_views, trial_evidence

    actor = current_username(request) or ""
    context = audit_context(request)
    store = state.real_runbook_trials
    try:
        running = await store.runbook_trials_running()
    except Exception as exc:  # noqa: BLE001 - the read-time end is the backstop
        log.warning("running runbook trials not read after a selection method change: %s", exc)
        running = []
    ended_ids: list[str] = []
    for meta in running:
        if meta.subject != "runbook" or meta.phase == "ended" or meta.selection_method == new:
            continue
        try:
            evidence = await trial_evidence(state, meta)
        except Exception as exc:  # noqa: BLE001 - the end still records what it can
            log.warning("runbook trial evidence not read for %s: %s", meta.runbook_id[:80], exc)
            evidence = {"trial_id": meta.trial_id, "version": meta.version}
        ended = RT.ended_by_selection(meta, new_method=new, by=actor or None, at=iso_now())
        if evidence.get("reading"):
            ended = ended.model_copy(update={"last_reading": evidence["reading"],
                                             "last_paired": int(evidence.get("paired", 0) or 0),
                                             "reading_at": ended.ended_at})
        title = await _runbook_title(state, meta.runbook_id)

        async def write(meta: Any = meta, ended: Any = ended) -> Any:
            saved = await store.end(meta.runbook_id, ended)
            if saved is None:
                raise RuntimeError("the trial was no longer running")
            return saved

        try:
            await audited_write(
                state, sink="control", action="runbook.trial_stopped",
                target=_target(meta.runbook_id, title), expected_revision=None,
                changes=[], write=write, action_type=ActionType.RUNBOOK, actor=actor, actor_type="human",
                surface="runbooks", context=context,
                result_summary=(f"Stopped the trial of version {meta.version:,} because the runbook "
                                "selection method changed."),
                tool_input={"runbook_id": meta.runbook_id, "trial_id": meta.trial_id, "version": meta.version,
                            "ended_because": "selection_changed", "from": old, "to": new, "trial": evidence},
            )
        except Exception as exc:  # noqa: BLE001 - the read-time end is the backstop
            log.warning("runbook trial %s not ended after a selection method change: %s", meta.trial_id[:80], exc)
            continue
        ended_ids.append(meta.trial_id)
        invalidate_trial_views()
        _note_changed(state)
        try:
            from ..engine.runbook_trial_shadow import notify_selection_changed

            await notify_selection_changed(state.real_trial_shadows.env, ended, title=title or meta.runbook_id,
                                           old=old, new=new)
        except Exception as exc:  # noqa: BLE001 - a notice never affects a trial
            log.info("runbook trial notice not sent after a selection method change: %s", exc)
    try:
        await state.control_audit.record_strict(
            action_type=ActionType.STATUS, action="runbook.selection_changed", surface="settings",
            actor=actor, actor_type="human",
            target=AuditTarget(type="setting", id="runbooks.selection", label="How a runbook is chosen"),
            tool_input={"from": old, "to": new, "trials_ended": ended_ids},
            result_summary=f"Runbook selection changed from {METHOD_LABELS.get(old, old)} to "
                           f"{METHOD_LABELS.get(new, new)}.",
            outcome="success", **context.record_fields(),
        )
    except Exception as exc:  # noqa: BLE001 - the settings.updated row already records the change
        log.warning("runbook.selection_changed audit row not written: %s", exc)
    return ended_ids


async def _runbook_title(state: Any, runbook_id: str) -> str:
    library = getattr(state, "runbook_library", None)
    try:
        record = await library.get(runbook_id) if library is not None else None
    except Exception:  # noqa: BLE001 - a title is copy only
        record = None
    doc = getattr(record, "runbook", None) if record is not None else None
    version = (getattr(doc, "in_review", None) or getattr(doc, "live", None)) if doc is not None else None
    return str(getattr(getattr(version, "definition", None), "title", "") or "")


__all__ = [
    "after_settings_saved",
    "apply_demo_selection_mode",
    "hold_selection_mode_in_demo",
    "keep_selection_when_null",
    "overlay_demo_selection_mode",
    "reject_out_of_range_runbook_selection",
]
