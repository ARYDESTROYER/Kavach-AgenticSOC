"""Round 20 (LOGS SPEC 5.9, LOGS-D15, INV-05): the investigator log access comparison.

The comparison measures reading all log sources (``investigator_logs.mode`` ``v2``) against
the original log access (``v1``) on live traffic before anyone switches it on. It is a trial
on the Round 17 machinery (``engine/runbook_trial_shadow.py``) whose ``subject`` is
``investigator_mode``, stored in the ``runbook_trials`` namespace under the reserved id
:data:`~app.constants.INVESTIGATOR_MODE_TRIAL_ID` (a runbook id can never start with ``@``,
so no runbook route can name it). It samples first investigations that ran in ``v1`` and runs
the same case again in a separate investigation in ``v2``, with the live run's own guidance
pinned, so the two arms differ in their log access only.

Every trial path that assumes a runbook has a stated behaviour for it (SPEC 5.9, table):

* sampling: handled before the library read and the self-healing end on read; a candidate
  for every live run while it runs, tier :data:`MODE_TRIAL_TIER` so it ranks after every
  runbook trial and samples only a case no runbook trial sampled; a live run that did not run
  in ``v1`` is a skip counted under :data:`SKIP_INVESTIGATOR_MODE`;
* the end: once the live settings read ``v2``, the comparison ends ``mode_changed`` at the
  next sampling read (or the next read of the comparison), with an Inbox notice; a separate
  investigation already running finishes and is recorded;
* guidance: the separate investigation's catalog holds only the live run's incumbent version
  (read from the live catalog, the library or the bundled built-ins), or nothing when the live
  run had none; a version that cannot be read excludes the pair ``guidance_unavailable``;
* audit: the durable step, read and run rows target the setting
  (:func:`target`), never a runbook; notices link to the Settings anchor
  (:data:`SETTINGS_URL`) and go to a starter who holds ``settings:read`` and ``cases:read``;
* views: only through ``GET /api/investigator-logs/comparison``; runbook listings never show
  it and ``runbooks.trial.max_active_trials`` never counts it.

Nothing here touches a case or reaches ``decide()`` (#3); the separate investigation's spend
is the runbook trials' (one gateway, the ``runbook_trial`` surface, inside the daily budget,
#6). Pure helpers apart from :func:`resolve_incumbent` (a library read) and
:func:`end_if_mode_changed` (a store write).
"""

from __future__ import annotations

import logging
from typing import Any, Mapping

from ..constants import INVESTIGATOR_MODE_TRIAL_ID
from ..models import AuditTarget, RunbookTrialMeta, RunbookTrialSettings

logger = logging.getLogger("tlsoc.engine.investigator_mode_trial")

#: The trial subject of the comparison (``RunbookTrialMeta.subject``).
MODE_SUBJECT = "investigator_mode"
#: The comparison's reserved trial key (``runbook_trials`` ``trial:@investigator-logs``).
MODE_TRIAL_ID = INVESTIGATOR_MODE_TRIAL_ID
#: The tier the comparison's candidate carries: below every runbook trial's (tier 0 or more),
#: so it takes only a case no runbook trial sampled.
MODE_TRIAL_TIER = -1
#: The "version" a comparison stores: the mode it trials (``v2``).
MODE_TRIAL_VERSION = 2
#: The skip reason of a live run that did not run in ``v1``.
SKIP_INVESTIGATOR_MODE = "investigator_mode"
#: The end reason once investigations read all sources.
END_MODE_CHANGED = "mode_changed"
#: The exclusion when the live run's guidance cannot be given to the separate investigation.
EXCLUDED_GUIDANCE = "guidance_unavailable"
#: Where every notice of the comparison links (the Settings group's anchor), in the form the
#: Console's router reads (``settingsSectionHash``: ``#/settings?s=<section>&a=<anchor>``).
SETTINGS_URL = "/settings?s=advanced&a=advanced-investigator-logs"
#: The audit target of every durable row the comparison writes.
TARGET_TYPE = "setting"
TARGET_ID = "investigator_logs"
TARGET_LABEL = "Investigator log access"

#: The reading words of the comparison (the runbook trial's reading, named for the setting).
READING_WORDS: dict[str, str] = {
    "trial_ahead": "Reading all sources ahead",
    "trial_behind": "Reading all sources behind",
    "no_clear_difference": "No clear difference",
    "not_enough_evidence": "Not enough evidence yet",
}

#: Inbox notices (plain sentences; never a figure to a starter who could not read them).
COMPLETE_TITLE = "The investigator log comparison is complete"
COMPLETE_BODY = ("Sampling has stopped. Open Settings, Advanced, Investigator log access to read "
                 "the comparison.")
COMPLETE_BODY_SCOPED = ("Sampling has stopped. The comparison's figures are hidden while row-level "
                        "data scope is on.")
COMPLETE_BODY_NO_ACCESS = "Sampling has stopped. Your current access does not include the comparison's figures."
MISSED_THREAT_TITLE = "Reading all sources would have closed a confirmed threat"
MISSED_THREAT_BODY = ("With investigations reading all sources, Agentic SOC would have closed a case that "
                      "people confirmed as a threat. Open Settings, Advanced, Investigator log access to "
                      "read the comparison.")
READING_TITLE = "The investigator log comparison now reads {words}"
READING_BODY = "Open Settings, Advanced, Investigator log access to read why."
MODE_CHANGED_TITLE = "The investigator log comparison ended"
MODE_CHANGED_BODY = "The comparison ended because investigations now read all sources."


class GuidanceUnavailable(RuntimeError):
    """The live run's guidance version could not be read (the library failed, or the version
    is gone), so the pair cannot isolate the mode and is excluded."""


def is_mode_trial(meta: Any) -> bool:
    """True for the investigator log access comparison (by subject, or by its reserved id)."""
    if meta is None:
        return False
    return (str(getattr(meta, "subject", "") or "") == MODE_SUBJECT
            or str(getattr(meta, "runbook_id", "") or "") == MODE_TRIAL_ID)


def target() -> AuditTarget:
    """The audit target of the comparison's durable rows (SPEC 5.9)."""
    return AuditTarget(type=TARGET_TYPE, id=TARGET_ID, label=TARGET_LABEL)


def live_mode(prefs: Any) -> str:
    """``investigator_logs.mode`` of ``prefs`` (``v1`` when unreadable)."""
    logs = getattr(prefs, "investigator_logs", None)
    mode = str(getattr(logs, "mode", "v1") or "v1")
    return mode if mode in ("v1", "v2") else "v1"


def settings_for(config: Any, *, target_pairs: int, min_days: int, max_cases_per_day: int) -> RunbookTrialSettings:
    """The settings a comparison snapshots (SPEC 4.7 route 3): the three numbers of the start
    body, ``max_days`` and ``disagreement_review`` from ``runbooks.trial``, the sample rate
    automatic and no Lookup dry run (there is no trial runbook to run lookups of)."""
    return RunbookTrialSettings(
        target_pairs=int(target_pairs), min_days=int(min_days),
        max_days=int(getattr(config, "max_days", 90) or 90),
        sample_rate=None, max_cases_per_day=int(max_cases_per_day),
        lookup_dry_run=False,
        disagreement_review=bool(getattr(config, "disagreement_review", True)),
    )


def new_meta(*, trial_id: str, actor: str, settings: RunbookTrialSettings, now: str) -> RunbookTrialMeta:
    """A new comparison (SPEC 4.7 route 3: ``version`` 2, ``content_hash`` empty, subject
    ``investigator_mode``)."""
    return RunbookTrialMeta(
        trial_id=trial_id, runbook_id=MODE_TRIAL_ID, version=MODE_TRIAL_VERSION, content_hash="",
        started_at=now, started_by=actor, settings=settings, subject=MODE_SUBJECT,  # type: ignore[arg-type]
    )


def should_end(meta: RunbookTrialMeta | None, prefs: Any) -> bool:
    """True when a comparison that has not ended must end ``mode_changed``: the live settings
    read ``v2``, so there is nothing left to compare against."""
    return (meta is not None and is_mode_trial(meta) and meta.phase != "ended"
            and live_mode(prefs) == "v2")


async def end_if_mode_changed(store: Any, meta: RunbookTrialMeta | None, prefs: Any, *, at: str,
                              env: Any = None) -> RunbookTrialMeta | None:
    """End ``meta`` ``mode_changed`` when :func:`should_end` says so, and send the starter the
    notice once (with ``env``, a ``TrialEnv``). Returns the ended copy, or None when nothing
    changed. Never raises (a store refusal is retried at the next read)."""
    if not should_end(meta, prefs):
        return None
    assert meta is not None
    from . import runbook_trial as RT

    ended = RT.ended(meta, reason=END_MODE_CHANGED, by=None, at=at)
    try:
        saved = await store.end(meta.runbook_id, ended)
    except Exception as exc:  # noqa: BLE001 - the next read retries
        logger.info("investigator log comparison end skipped: %s", exc)
        return None
    if saved is None:
        return None
    if env is not None:
        from .runbook_trial_shadow import notify_mode_changed

        await notify_mode_changed(env, ended)
    return ended


def incumbent_ref(incumbent: Mapping[str, Any] | None) -> tuple[str, int | None] | None:
    """``(runbook_id, version)`` of the live run's guidance, or None when it had none."""
    if not incumbent:
        return None
    runbook_id = str(incumbent.get("runbook_id") or "").strip()
    if not runbook_id:
        return None
    version = incumbent.get("version")
    return runbook_id, (int(version) if isinstance(version, int) else None)


async def resolve_incumbent(*, catalog: Any, library: Any, incumbent: Mapping[str, Any] | None) -> Any:
    """The matchable entry of the live run's guidance version (SPEC 5.9, "Guidance of the
    separate investigation"): from the live catalog when that version is the one matching now,
    else from the bundled built-ins or the library's stored version. Returns None when the live
    run had no guidance. Raises :class:`GuidanceUnavailable` when the version cannot be read."""
    ref = incumbent_ref(incumbent)
    if ref is None:
        return None
    runbook_id, version = ref
    entries = tuple(getattr(catalog, "matchable", catalog) or ())
    for entry in entries:
        if getattr(entry, "id", None) == runbook_id and (version is None or int(getattr(entry, "version", 0)) == version):
            return entry
    from .runbook_match import MatchableRunbook
    from .runbook_model import builtin_runbook

    item = builtin_runbook(runbook_id)
    if item is not None:
        if version is None or int(item.version) == version:
            return MatchableRunbook(id=runbook_id, version=int(item.version), definition=item.definition,
                                    origin="builtin")
        raise GuidanceUnavailable(f"built-in {runbook_id} is at another version")
    try:
        record = await library.get(runbook_id)
    except Exception as exc:  # noqa: BLE001 - unreadable guidance excludes the pair
        raise GuidanceUnavailable("the runbook library could not be read") from exc
    doc = getattr(record, "runbook", None) if record is not None else None
    stored = None
    if doc is not None and version is not None:
        try:
            stored = doc.version(int(version))
        except Exception:  # noqa: BLE001
            stored = None
    if stored is None or getattr(stored, "definition", None) is None:
        raise GuidanceUnavailable(f"{runbook_id} version {version} is not stored")
    origin = str(getattr(doc, "origin", "operator") or "operator")
    return MatchableRunbook(
        id=runbook_id, version=int(stored.version), definition=stored.definition,
        origin="imported" if origin == "imported" else "operator",
        published_at=getattr(stored, "published_at", None),
    )


def guidance_matches(observed_id: str | None, observed_version: int | None, guidance: Any) -> bool:
    """Whether the separate investigation selected the live run's guidance (the entry its
    catalog held), or selected nothing when the live run had none."""
    if guidance is None:
        return not observed_id
    return (observed_id == getattr(guidance, "id", None)
            and (observed_version is None or observed_version == int(getattr(guidance, "version", 0) or 0)))


def reading_words(reading: str | None) -> str:
    return READING_WORDS.get(str(reading or ""), "")


__all__ = [
    "COMPLETE_BODY", "COMPLETE_BODY_NO_ACCESS", "COMPLETE_BODY_SCOPED", "COMPLETE_TITLE", "END_MODE_CHANGED",
    "EXCLUDED_GUIDANCE", "GuidanceUnavailable", "MISSED_THREAT_BODY", "MISSED_THREAT_TITLE",
    "MODE_CHANGED_BODY", "MODE_CHANGED_TITLE", "MODE_SUBJECT", "MODE_TRIAL_ID", "MODE_TRIAL_TIER",
    "MODE_TRIAL_VERSION", "READING_BODY", "READING_TITLE", "READING_WORDS", "SETTINGS_URL",
    "SKIP_INVESTIGATOR_MODE", "TARGET_ID", "TARGET_LABEL", "TARGET_TYPE", "end_if_mode_changed",
    "guidance_matches", "incumbent_ref", "is_mode_trial", "live_mode", "new_meta", "reading_words",
    "resolve_incumbent", "settings_for", "should_end", "target",
]
