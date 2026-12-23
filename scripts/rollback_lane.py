#!/usr/bin/env python3
"""The N to N-1 rollback acceptance lane, on PostgreSQL.

An image-only rollback (this release N back to the previous release N-1) is the
documented recovery path, so N-1 must boot healthy on the data N wrote. This lane
proves it against a real PostgreSQL server:

1. Boot release N (this checkout's backend) on a fresh scratch database and write the
   data N introduces: an ``audit_export`` job record (a job run to completion), the
   migrated runbook corpus (``runbook-library:`` documents) and ``runbooks.*``
   preferences an operator changed (``investigator_guidance`` and ``auto_attach`` off).
   Stop it gracefully.
2. Boot release N-1 (the commit pinned in ``scripts/rollback_previous_release.json``,
   materialised with ``git archive``) on that exact data and assert: no safe-stop;
   ``/api/health`` and ``/api/health/ready`` answer 200 with no RAG degradation; its
   RAG projection is not refused and serves runbook documents; repeated retrievals do
   not re-embed the corpus; the operator's ``runbooks.*`` choices read back. Stop it
   gracefully (its shutdown rewrites the preferences document).
3. Boot release N again and assert the ``runbooks.*`` choices survived the round trip.

Round 15 (SPEC §3.7) adds, unconditionally: in step 1, a terminal case the AI agent
closed is written through the SQL case repository with a pending auto-close review
sample, then N records a review of it (a review grade, excluded from
``/api/feedback/stats``) and uploads a screenshot to it. In step 2, N-1 makes a full save
of that case (``POST /api/cases/{id}/comment``), which drops the fields it does not know
from the grade (``origin``, ``review_id``) but keeps the case history. In step 3, N
asserts that the grade stays excluded (the history marker alone identifies it) and that
the screenshot still lists and serves.

Round 16 (SPEC §3.7) adds, unconditionally: in step 1, N's stores hold a case whose
risk score carries its recorded inputs (``risk_breakdown.inputs``), the ledger row of
that case's investigation with its price rates, an account with a second-factor
lockout counter, and the What's new marker of the personal preferences. In step 2, N-1
reads each of them (the case, the case's spend, the account list, the preferences) and
rewrites the case (a comment), the account (a display name) and the preferences (a
theme). In step 3, N reads the rewritten case: when N-1 does not define the recorded
inputs it dropped them, and N reads "not recorded" (no ``inputs``, today's weights)
with the score and its factors unchanged. The ledger row keeps its rates (rows are
append-only), the lockout counter reads reset when N-1 does not define it, and the
What's new marker survives (``misc`` is a free dictionary in every release). An N-1
that defines a field (the self-forward scenario) must keep it instead.

Round 17 adds, unconditionally: in step 1, N sets the investigator guidance limit
(``runbooks.investigator_guidance_max_chars``) to 9,000 characters and publishes an
operator runbook whose investigator guidance is longer than the default 6,000 (and the
3,000 that held through 0.2.0); every field of it stays within 0.2.0's field limits. In
step 2, N-1 reads the runbook (the live version N published) and the settings. In step
3, N reads the runbook unchanged; the limit reads 9,000 when N-1 defines it or keeps
unknown preference keys (``preferences_roundtrip``, 0.2.0 and later), and the default
6,000 when N-1's graceful stop rewrote the preferences from an older schema (a release
before 0.2.0), so the runbook then reads as guiding people only.

Round 19 (REL-D16) adds, unconditionally: in step 1, an open Event activity case
written through the SQL case repository that counts 1,250 member events and keeps the
newest 5 (``member_count`` above the retained list), with their event times, the
eviction floor, ``origin_role`` ``event`` and a ``routing`` record (gate
``no_signal``); N's ``events_routing`` changed through its settings route (mode
``volume``, ``asset_cooldown_hours`` 48); and one stored Test connection report (the
``source_tests`` namespace) for a source id with no source behind it. In step 2, N-1
reads the case and makes a full save of it (a comment); its graceful stop rewrites the
preferences, and it has no reader for the report. In step 3, N reads the case: when N-1
does not define the Round 19 fields it dropped them, so ``member_count`` reads the
retained list (5, not 1,250: the case validator holds the count up to the list),
``origin_role`` and ``routing`` read absent and the forwarding read's ``recorded`` is
null (the Console says "not recorded"), and the event times and floor are gone;
``events_routing`` keeps the operator's choices when N-1 defines it or keeps unknown
preference keys; the report document reads back byte-identical and is served as
planted. An N-1 that defines the fields (the self-forward scenario) must keep them.

Readings with the ``v0.2.0`` pin (``forward_contract`` true, 2026-12-16, on a local
PostgreSQL 16, both scenarios passed): the review grade kept its own marker through
0.2.0's save and stays excluded, and the screenshot lists and serves; the risk case
kept its recorded inputs, the ledger row its rates, the lockout counter and the What's
new marker survived; the 9,000-character guidance limit survived (0.2.0 keeps unknown
preference keys), so the long runbook guides the investigator; the synthetic future
data was tolerated and preserved; 0.2.0's save dropped the Round 19 case fields
(``member_count`` 5, origin role and routing not recorded), the ``events_routing``
choices survived its preferences rewrite, and the source test report read back
unchanged.

Round 20 (HUNT SPEC 9.1 item 64) adds, unconditionally: in step 1, N saves a daily event
review plan through its own schedule route (``hunting`` with a 21-day history), and writes
a finished ``hunt_run`` job row and the ``hunts`` documents of one report (the schedule,
the report core and detail, and the index) through its own stores. In step 2, N-1 boots
healthy on them (a release that does not know the ``hunt_run`` kind skips the row). In
step 3, N serves the report again, and the plan as N-1 left it: the 21-day history when N-1
defines ``hunting`` or keeps unknown preference keys, the default 14 otherwise (the DEPLOY
rollback line).

Round 21 (KGD-D9) adds, unconditionally: in step 1, N saves a Teams notification channel
whose free ``config`` holds ``payload_format: "adaptive_card"`` through ``PUT /api/settings``
(the channel's address is left unset, so nothing is sent). In step 2, N-1 boots healthy and
reads the settings with the channel, and its graceful stop rewrites the preferences. In step
3, N reads the channel back with ``payload_format`` still ``adaptive_card``: a channel's
``config`` is a free dictionary in 0.2.0 and later. The lane has no network, so it proves the
round trip, not delivery; ``backend/tests/test_notifications_teams.py`` pins both formats.

Round 21 (RBS D-27) adds, unconditionally: in step 1, a case whose ``selection_facts``
record the detection's rule names and source techniques, written through the SQL case
repository; an operator runbook published through N's routes whose Applies when names one
``pattern:`` rule that matches the case's rule; and ``runbooks.selection.min_score`` changed
through N's settings route. N serves the facts (its case selection read says the facts were
recorded) and its match preview gives the case to the runbook. In step 2, N-1 reads the case
and makes a full save of it (a comment), and reads the runbook with its rule as written; its
match preview compares a ``pattern:`` entry as a literal when it has no pattern matcher, so the
case does not get the runbook there. In step 3, N reads the case: when N-1 does not define the
selection facts its save dropped them, and the case selection read says "not recorded"; the
runbook's rule reads back unchanged and N's match preview gives the case to it again;
``min_score`` keeps the operator's value when N-1 defines the block or keeps unknown preference
keys. An N-1 that defines the facts (the self-forward scenario) must keep them.

With ``"forward_contract": true`` in the pin file (set it once N-1 is a release that
carries the forward-compatibility contract: tolerated unknown job kinds, preserved
unknown preference keys, corpus-migration markers), the lane also plants synthetic
FUTURE data after step 1 (a job of a kind no release knows, unknown preference keys, a
marker-identified corpus under a newer id scheme) and asserts N-1 tolerates and
preserves it.

The default run has two scenarios, each on its own scratch database:

* ``pinned``: the steps above with the pinned release as N-1;
* ``self-forward``: the same steps with THIS checkout as N-1 and the synthetic future
  data always planted. This gates this build's own forward contract (it is the next
  release's N-1), so reverting it fails the lane even while the pinned release is one
  that natively understands everything N writes.

``--previous-release`` or ``--previous-backend`` runs that one rehearsal instead, and
``--pinned-only`` skips the self-forward scenario.

Every boot is a real ``uvicorn app.main:app`` process (auth off, mock model, no
Elasticsearch, no Redis). Each boot's log is kept in the work directory and printed on
failure. The lane creates and drops its own scratch database; nothing is written to
the database the URL names.

Usage (from the repository root, in the backend's Python environment)::

    python scripts/rollback_lane.py \\
        --database-url postgresql+asyncpg://tlsoc:password@127.0.0.1:5432/tlsoc

Exit status 0 when every assertion holds, 1 otherwise. A previous release whose
``backend/requirements.txt`` differs from this checkout's gets its own virtual
environment (``pip install`` needs the package index), unless ``--previous-python``
names one.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import re
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
PIN_FILE = Path(__file__).resolve().parent / "rollback_previous_release.json"

READY_TIMEOUT_S = 180.0
STOP_TIMEOUT_S = 90.0
JOB_TIMEOUT_S = 120.0
#: Log lines that fail the lane wherever they appear.
SAFE_STOP_MARKERS = (
    "entering safe-stop",
    "started in factory-reset recovery safe-stop",
)
REFUSAL_MARKERS = ("RAG projection REFUSED", "RAG vector-space migration REFUSED")
SEEDED_MARKER = "RAG seeded with"
#: The operator's runbook choices the lane sets on N and expects back.
RUNBOOK_CHOICES = {"investigator_guidance": False, "auto_attach": False}
#: Synthetic future data (``forward_contract``).
FUTURE_KIND = "rollback_lane_future_kind"
FUTURE_SECTION = "rollback_lane_future_section"
FUTURE_RUNBOOK_KEY = "rollback_lane_future_switch"
FUTURE_SCHEME = "runbook-rollback-lane-future:"
FUTURE_CHUNKS = 300
#: The Round 15 plants (SPEC §3.7): a terminal agent-closed case in the review sample.
REVIEW_CASE_ID = "case-rollback-lane-review"
REVIEW_CASE_NUMBER = "CASE-ROLLBACK-LANE"
REVIEW_ID = "acr-rollback-lane"
REVIEW_EVENT = "auto_close_review"
SCREENSHOT_CAPTION = "Rollback lane screenshot"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
#: The Round 16 plants (SPEC §3.7).
RISK_CASE_ID = "case-rollback-lane-risk"
RISK_CASE_NUMBER = "CASE-ROLLBACK-LANE-RISK"
RISK_COMMENT = "Saved again by the previous release (recorded risk inputs)."
RISK_FACTORS = ("volume", "velocity", "reputation", "diversity", "asset_criticality", "total")
#: The scoring cluster of the risk case: 12 events over 6 minutes, two rules, an IP
#: entity whose reputation came from enrichment.
RISK_EVENTS = 12
RISK_SPAN_MS = 360_000
RISK_RULES = ("rollback-lane-rule-a", "rollback-lane-rule-b")
RISK_REPUTATION = 40.0
#: The case's one ledger row: an investigator call on the default model.
USAGE_ROLE = "investigator"
USAGE_PROMPT_TOKENS = 1_200
USAGE_COMPLETION_TOKENS = 300
USAGE_RATE_FIELDS = (
    "input_rate_per_million", "output_rate_per_million", "cache_read_rate_per_million",
    "cache_write_rate_per_million", "cache_write_ttl", "price_basis",
)
#: The account with a second-factor lockout: ten failures, N's lock threshold.
LOCKED_USER = "rollback-lane-locked"
LOCKED_USER_FAILURES = 10
LOCKED_USER_LOCK_MINUTES = 60
LOCKED_USER_DISPLAY_NAME = "Renamed by the previous release"
#: The What's new preference keys (``UserPrefs.misc``) and the theme N-1 writes.
WHATS_NEW_SEEN_KEY = "whats_new_seen"
WHATS_NEW_AUTO_KEY = "whats_new_auto"
WHATS_NEW_LATEST = BACKEND / "app" / "whats_new_latest.json"
PREVIOUS_THEME = "dark"
#: How the source of a release names each Round 16 field (``previous_defines``).
DEFINES_RISK_INPUTS = "class RiskInputs("
DEFINES_MFA_LOCKOUT = "mfa_failed_count"
#: The Round 17 plants: an operator runbook whose investigator guidance is longer than
#: the default limit, Published on N under a raised limit. Built from a built-in (its
#: live definition, under another id) with added Check steps, each within 0.2.0's field
#: limits (a step title of 160 characters, 300 of focus, escalate and benign text, 40
#: steps), so N-1 reads it as it reads any other runbook.
LONG_RUNBOOK_ID = "rollback-lane-long-guidance"
LONG_RUNBOOK_TITLE = "Rollback lane: long investigator guidance"
LONG_RUNBOOK_BASE = "brute-force-password-spray"
LONG_RUNBOOK_EXTRA_STEPS = 6
PREVIOUS_STEP_TITLE_CHARS = 160
PREVIOUS_GUIDANCE_FIELD_CHARS = 300
PREVIOUS_MAX_STEPS = 40
#: The investigator guidance limits: the floor (the fixed limit through 0.2.0), the
#: default and the value the lane sets, and the setting's key under ``runbooks``.
GUIDANCE_FLOOR = 3_000
GUIDANCE_DEFAULT = 6_000
GUIDANCE_SETTING = 9_000
GUIDANCE_SETTING_KEY = "investigator_guidance_max_chars"
#: How a release's ``app/config.py`` names the setting (``previous_defines``), and the
#: module of a release that keeps unknown preference keys when it saves them.
DEFINES_GUIDANCE_SETTING = "investigator_guidance_max_chars"
KEEPS_UNKNOWN_PREFERENCES = Path("app") / "preferences_roundtrip.py"
#: Round 20 (HUNT): the planted daily event review run and the plan's history length.
HUNT_RUN_ID = "hunt-0123456789ab"
HUNT_JOB_ID = "job-rollback-lane-hunt"
HUNT_HISTORY_DAYS = 21
HUNT_HISTORY_DEFAULT = 14
DEFINES_HUNTING = "class HuntingConfig"
#: The update id grammar (``models.DISMISSED_INTRO_ID_PATTERN``).
UPDATE_ID_PATTERN = r"[a-z0-9][a-z0-9_.:-]{0,63}"
#: The Round 19 plants (REL-D16): an Event activity case whose ``member_count`` is above
#: its retained member list, with a routing record and an origin role; an operator's
#: ``events_routing`` choices; one stored Test connection report.
EVENTS_CASE_ID = "case-rollback-lane-events"
EVENTS_CASE_NUMBER = "CASE-ROLLBACK-LANE-EVENTS"
EVENTS_COMMENT = "Saved again by the previous release (event activity)."
EVENTS_RETAINED = 5
EVENTS_MEMBER_COUNT = 1_250
EVENTS_ROLE = "event"
EVENTS_FIELDS = ("member_count", "member_event_millis", "member_floor_millis", "origin_role", "routing")
EVENTS_ROUTING_CHOICES = {"mode": "volume", "asset_cooldown_hours": 48}
EVENTS_ROUTING_DEFAULTS = {"mode": "signal", "asset_cooldown_hours": 24}
SOURCE_TEST_SOURCE_ID = "rollback-lane-source"
#: How a release's source names each Round 19 field (``previous_defines``).
DEFINES_MEMBER_COUNT = "member_count: int"
DEFINES_EVENTS_ROUTING = "class EventsRoutingConfig("


# Round 21 (KGD-D9): a Teams channel with the Adaptive Card payload format and no address.
TEAMS_CHANNEL_ID = "rollback-lane-teams"
TEAMS_CHANNEL_NAME = "Rollback lane Teams"
TEAMS_PAYLOAD_FORMAT = "adaptive_card"

# Round 21 (RBS D-27): a case with recorded selection facts, a runbook whose Applies when names
# one ``pattern:`` rule matching the case's rule, and a changed ``runbooks.selection`` value.
SELECTION_CASE_ID = "case-rollback-lane-selection"
SELECTION_CASE_NUMBER = "CASE-ROLLBACK-LANE-SELECTION"
SELECTION_COMMENT = "Saved again by the previous release (selection facts)."
SELECTION_RULE = "rollback-lane-pattern-alpha"
SELECTION_RULE_NAME = "Rollback lane: password spray across many accounts"
SELECTION_TECHNIQUE = "T1110.003"
SELECTION_FACT_FIELDS = ("recorded_at", "rule_names", "source_techniques")
PATTERN_RUNBOOK_ID = "rollback-lane-pattern"
PATTERN_RUNBOOK_TITLE = "Rollback lane: a pattern rule"
PATTERN_RUNBOOK_BASE = "scanning-reconnaissance"
PATTERN_RULE = "pattern:rollback-lane-pattern-*"
SELECTION_MIN_SCORE = 0.55
SELECTION_MIN_SCORE_DEFAULT = 0.40
DEFINES_SELECTION_FACTS = "class CaseSelectionFacts("
DEFINES_RUNBOOK_SELECTION = "class RunbookSelectionConfig("
DEFINES_PATTERN_RULES = "def glob_match("
PATTERN_MATCHER_MODULE = "engine/runbook_match.py"


class LaneFailure(AssertionError):
    """One lane assertion failed."""


@dataclass(frozen=True)
class Pin:
    previous_release: str
    forward_contract: bool


def load_pin(path: Path = PIN_FILE) -> Pin:
    """The pinned previous release. The SHA must be a full 40-character commit id."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{path.name} must hold a JSON object")
    sha = str(data.get("previous_release") or "")
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError(f"{path.name}: previous_release must be a full 40-character commit id")
    forward = data.get("forward_contract", False)
    if not isinstance(forward, bool):
        raise ValueError(f"{path.name}: forward_contract must be true or false")
    return Pin(previous_release=sha, forward_contract=forward)


def scratch_url(database_url: str, database: str) -> str:
    """``database_url`` naming ``database`` instead (credentials kept)."""
    from sqlalchemy.engine import make_url

    return make_url(database_url).set(database=database).render_as_string(hide_password=False)


def scan_log(text: str) -> dict[str, int]:
    """Counts of the lines the lane judges a boot by."""
    lines = text.splitlines()
    return {
        "safe_stop": sum(1 for line in lines if any(m in line for m in SAFE_STOP_MARKERS)),
        "refused": sum(1 for line in lines if any(m in line for m in REFUSAL_MARKERS)),
        "seeded": sum(1 for line in lines if SEEDED_MARKER in line),
    }


def audit_export_body(key: str, *, now: float | None = None) -> dict[str, Any]:
    """An ``audit_export`` submit body covering everything written so far."""
    instant = time.gmtime(now if now is not None else time.time() + 60)
    return {
        "kind": "audit_export",
        "idempotency_key": key,
        "params": {
            "format": "jsonl",
            "scope": "all",
            "from": "2000-01-01T00:00:00Z",
            "to": time.strftime("%Y-%m-%dT%H:%M:%SZ", instant),
        },
    }


def tiny_png(width: int = 2, height: int = 2) -> bytes:
    """A small, valid RGB PNG built with the standard library (the screenshot plant)."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(kind + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", crc)

    rows = b"".join(b"\x00" + b"\x1f\x6f\xd0" * width for _ in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return PNG_SIGNATURE + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def screenshot_body() -> dict[str, Any]:
    """A ``POST /api/cases/{id}/files`` body the backend accepts."""
    return {
        "data_base64": base64.b64encode(tiny_png()).decode("ascii"),
        "content_type": "image/png",
        "thumbnail_base64": None,
        "filename": "rollback-lane.png",
        "caption": SCREENSHOT_CAPTION,
    }


def review_body() -> dict[str, Any]:
    """A ``POST /api/cases/{id}/review`` body: the reviewer agrees with the AI."""
    return {"classification": "false_positive", "note": "", "elapsed_ms": 1000}


def review_case_doc(now_iso: str) -> dict[str, Any]:
    """The terminal case the AI agent closed (first decision record an agent close)."""
    return {
        "case_id": REVIEW_CASE_ID,
        "case_number": REVIEW_CASE_NUMBER,
        "title": "Rollback lane: an automatic close in the review sample",
        "cluster_signature": "sig-rollback-lane-review",
        "source_surface": "automated_scan",
        "rule_ids": ["rollback-lane-rule"],
        "entity": {"type": "ip", "value": "198.51.100.7"},
        "verdict": "FALSE_POSITIVE",
        "confidence": 0.93,
        "risk_score": 12.0,
        "status": "closed",
        "decision_by": "agent",
        "disposition": "false_positive",
        "created_at": now_iso,
        "updated_at": now_iso,
        "status_history": [{"from_status": "new", "to_status": "closed", "by": "agent", "at": now_iso}],
        "history": [{
            "ts": now_iso, "event": "decision", "status": "closed", "decision_by": "agent",
            "escalate": False, "rationale": "FALSE_POSITIVE auto-closed",
        }],
    }


def review_events(case: dict[str, Any]) -> list[dict[str, Any]]:
    """The case's ``auto_close_review`` history events (the rollback-safe marker)."""
    return [
        event for event in (case.get("history") or [])
        if isinstance(event, dict) and event.get("event") == REVIEW_EVENT
    ]


def review_marker_note(case: dict[str, Any]) -> str:
    """Which path kept the review grade excluded after N-1's full save, for the results:
    the grade's own marker (N-1 knows ``origin``) or the history event alone (N-1 dropped
    the unknown fields, the case the rollback-safe marker exists for, D6.7)."""
    grades = [g for g in (case.get("feedback") or []) if isinstance(g, dict)]
    if grades and all(g.get("origin") == REVIEW_EVENT for g in grades):
        return "release-n again: the review grade kept its own marker through N-1's save"
    return "release-n again: N-1's save dropped the grade's marker; the history event alone kept it excluded"


def whats_new_marker(path: Path = WHATS_NEW_LATEST) -> str:
    """The newest update id bundled with this build (``whats_new_latest.json``), the
    value an account that saw What's new holds in ``misc.whats_new_seen``."""
    data = json.loads(path.read_text(encoding="utf-8"))
    marker = str((data or {}).get("latest_update_id") or "") if isinstance(data, dict) else ""
    if not re.fullmatch(UPDATE_ID_PATTERN, marker):
        raise ValueError(f"{path.name}: latest_update_id {marker!r} is not an update id")
    return marker


def previous_defines(backend: Path, token: str, *, module: str = "models.py") -> bool:
    """Whether the backend at ``backend`` defines a stored field, read from its
    ``app/<module>`` (``app/models.py`` unless named; ``token`` is how the source names
    it). A release that does not define a field drops it when it rewrites a document
    (Pydantic's default ``extra`` handling); one that defines it keeps it. The lane
    expects exactly that."""
    try:
        source = (backend / "app" / module).read_text(encoding="utf-8")
    except OSError as exc:
        raise LaneFailure(f"the previous backend has no readable app/{module} ({exc})") from exc
    return token in source


def previous_matches_patterns(backend: Path) -> bool:
    """Whether the backend at ``backend`` matches ``pattern:`` rules in Applies when (Round 21,
    ``glob_match`` in ``app/engine/runbook_match.py``). One without the matcher, or without the
    module at all (a release before Round 14's runbooks), compares the entry as a literal."""
    if not (backend / "app" / PATTERN_MATCHER_MODULE).is_file():
        return False
    return previous_defines(backend, DEFINES_PATTERN_RULES, module=PATTERN_MATCHER_MODULE)


def previous_keeps_unknown_preferences(backend: Path) -> bool:
    """Whether the backend at ``backend`` keeps preference keys it does not define when
    it saves the preferences document (``app/preferences_roundtrip.py``, the forward
    contract every release from 0.2.0 carries). One without it rewrites the document
    from its own schema at its graceful stop, so an unknown key is dropped."""
    return (backend / KEEPS_UNKNOWN_PREFERENCES).is_file()


def _filler(lead: str, limit: int) -> str:
    """Investigator guidance text of at most ``limit`` characters, cut at a word."""
    words = (
        f"{lead}: the source address, its network zone, the accounts it tried, the hosts it "
        "reached afterwards, the reputation the enrichment returned and the sign-in history "
        "of each account over the last seven days, read together before any conclusion is "
        "drawn about whether the activity was expected"
    )
    return words if len(words) <= limit else words[:limit].rsplit(" ", 1)[0]


def long_guidance_definition(base: dict[str, Any]) -> dict[str, Any]:
    """The Round 17 plant (:data:`LONG_RUNBOOK_ID`): ``base`` (a built-in's live
    definition, as N's detail route serves it) under another id and title, with
    :data:`LONG_RUNBOOK_EXTRA_STEPS` added Check steps whose text fills 0.2.0's field
    limits, so its investigator guidance is longer than :data:`GUIDANCE_DEFAULT` and
    N-1 still reads every field. Pure."""
    definition = json.loads(json.dumps(base))
    definition["id"] = LONG_RUNBOOK_ID
    definition["title"] = LONG_RUNBOOK_TITLE
    steps = list(definition.get("steps") or [])
    # After the last Investigate step, so the phases stay in order.
    at = max((i + 1 for i, s in enumerate(steps) if s.get("phase") in ("triage", "investigate")), default=len(steps))
    added: list[dict[str, Any]] = []
    for index in range(1, LONG_RUNBOOK_EXTRA_STEPS + 1):
        added.append({
            "id": f"rollback-lane-check-{index}",
            "phase": "investigate",
            "kind": "check",
            "title": f"Rollback lane check {index}: is the activity consistent with an approved task?",
            "focus": _filler(f"Focus {index}", PREVIOUS_GUIDANCE_FIELD_CHARS),
            "escalate_if": _filler(f"Escalate {index}", PREVIOUS_GUIDANCE_FIELD_CHARS),
            "benign_if": _filler(f"Benign {index}", PREVIOUS_GUIDANCE_FIELD_CHARS),
            "required": False,
            "evidence": "note",
        })
    definition["steps"] = steps[:at] + added + steps[at:]
    return definition


def risk_cluster_doc(now_ms: int) -> dict[str, Any]:
    """The scoring cluster of the risk case (``models.Cluster``), ending at ``now_ms``."""
    return {
        "signature": "sig-rollback-lane-risk",
        "entity": {"type": "ip", "value": "203.0.113.9"},
        "group_by": "ip",
        "rule_values": list(RISK_RULES),
        "member_event_ids": [f"rollback-lane-event-{index}" for index in range(RISK_EVENTS)],
        "first_seen_millis": now_ms - RISK_SPAN_MS,
        "last_seen_millis": now_ms,
        "count": RISK_EVENTS,
    }


def risk_case_doc(now_iso: str, breakdown: dict[str, Any], token_cost: float) -> dict[str, Any]:
    """The open case whose score carries its recorded inputs (``breakdown`` is the
    stored ``RiskBreakdown``, ``inputs`` included) and whose investigation cost one
    ledger row."""
    return {
        "case_id": RISK_CASE_ID,
        "case_number": RISK_CASE_NUMBER,
        "title": "Rollback lane: a risk score with its recorded inputs",
        "cluster_signature": "sig-rollback-lane-risk",
        "source_surface": "automated_scan",
        "rule_ids": list(RISK_RULES),
        "entity": {"type": "ip", "value": "203.0.113.9"},
        "verdict": "NEEDS_HUMAN",
        "confidence": 0.5,
        "risk_score": float(breakdown["total"]),
        "risk_breakdown": breakdown,
        "token_cost": token_cost,
        "status": "open",
        "decision_by": "agent",
        "escalate": True,
        "created_at": now_iso,
        "updated_at": now_iso,
        "history": [{
            "ts": now_iso, "event": "decision", "status": "open", "decision_by": "agent",
            "escalate": True, "rationale": "NEEDS_HUMAN escalated",
        }],
    }


def risk_factors(case: dict[str, Any]) -> dict[str, Any]:
    """The stored score and its five factors and total, as a case read serves them."""
    breakdown = case.get("risk_breakdown") or {}
    return {"risk_score": case.get("risk_score"), **{key: breakdown.get(key) for key in RISK_FACTORS}}


def risk_weight_basis(stages: Any) -> str:
    """``weight_basis`` of the risk stage of ``GET /api/cases/{id}/stages``: the weights
    recorded at scoring, or today's when the case holds no recorded inputs."""
    for stage in (stages or {}).get("stages") or []:
        if isinstance(stage, dict) and stage.get("id") == "risk":
            calculation = ((stage.get("state") or {}).get("risk_calculation")) or {}
            return str(calculation.get("weight_basis") or "")
    return ""


def usage_rates(row: dict[str, Any]) -> dict[str, Any]:
    """The price inputs a ledger row carries (``None`` where a row has none)."""
    return {key: row.get(key) for key in USAGE_RATE_FIELDS}


def round16_plant_docs(now: Any) -> dict[str, Any]:
    """The risk case and its ledger row as this build writes them (``now`` is an aware
    ``datetime``), and the values every later read must give back: the score and its
    factors, the recorded inputs, the cost and the row's rates.

    The inputs are recorded beside ``compute_risk`` exactly as the pipeline does
    (``explain_risk`` over the same cluster, weights and reputation), and the row
    carries the rates ``pricing.rates_for`` resolves for the default investigator model,
    the catalog price the gateway records. Needs this checkout's backend importable."""
    _backend_on_path()
    from app.config import Preferences  # noqa: PLC0415
    from app.engine.risk import compute_risk  # noqa: PLC0415
    from app.engine.risk_explain import explain_risk  # noqa: PLC0415
    from app.llm.pricing import cost_for, rates_for  # noqa: PLC0415
    from app.models import Case, Cluster, UsageDoc  # noqa: PLC0415

    now_iso = now.isoformat()
    prefs = Preferences()
    cluster = Cluster.model_validate(risk_cluster_doc(int(now.timestamp() * 1000)))
    breakdown = compute_risk(cluster, prefs, RISK_REPUTATION)
    breakdown.inputs = explain_risk(
        cluster, prefs, RISK_REPUTATION, reputation_source="enrichment", scored_at=now_iso,
    )
    model = prefs.model_for(USAGE_ROLE).model
    rates = rates_for(model)
    cost = cost_for(model, USAGE_PROMPT_TOKENS, USAGE_COMPLETION_TOKENS)
    usage = UsageDoc(
        ts=now_iso, surface="investigation", case_id=RISK_CASE_ID, role=USAGE_ROLE, model=model,
        prompt_tokens=USAGE_PROMPT_TOKENS, completion_tokens=USAGE_COMPLETION_TOKENS,
        total_tokens=USAGE_PROMPT_TOKENS + USAGE_COMPLETION_TOKENS, cost=cost,
        input_rate_per_million=rates.input_per_million,
        output_rate_per_million=rates.output_per_million,
        cache_read_rate_per_million=rates.cache_read_per_million,
        cache_write_rate_per_million=rates.cache_write_per_million,
        cache_write_ttl=rates.cache_write_ttl, price_basis="catalog",
    ).model_dump(mode="json")
    case = Case.model_validate(
        risk_case_doc(now_iso, breakdown.model_dump(mode="json"), token_cost=cost)
    ).model_dump(mode="json")
    return {
        "case": case,
        "usage": usage,
        "factors": risk_factors(case),
        "inputs": case["risk_breakdown"]["inputs"],
        "cost": cost,
        "rates": usage_rates(usage),
    }


def events_case_doc(now_ms: int) -> dict[str, Any]:
    """The Round 19 plant (:data:`EVENTS_CASE_ID`): an open Event activity case that
    counts :data:`EVENTS_MEMBER_COUNT` member events and keeps the newest
    :data:`EVENTS_RETAINED` of them, with their event times, the eviction floor, the
    origin role and the routing decision as recorded (no signal fired). Pure."""
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(now_ms / 1000))
    keys = [f"all-logs-events-rollback-lane:{index}" for index in range(EVENTS_RETAINED)]
    return {
        "case_id": EVENTS_CASE_ID,
        "case_number": EVENTS_CASE_NUMBER,
        "title": "Rollback lane: event activity with more members than it keeps",
        "cluster_signature": "sig-rollback-lane-events",
        "source_surface": "automated_scan",
        "rule_ids": ["rollback-lane-event-rule"],
        "entity": {"type": "host", "value": "rollback-lane-host"},
        "member_event_ids": [key.split(":", 1)[1] for key in keys],
        "member_event_keys": keys,
        "origin_role": EVENTS_ROLE,
        "member_count": EVENTS_MEMBER_COUNT,
        "member_event_millis": [now_ms - (EVENTS_RETAINED - index) * 60_000 for index in range(EVENTS_RETAINED)],
        "member_floor_millis": now_ms - 3_600_000,
        "routing": {
            "mode": "signal", "gate": "no_signal", "forwarded_by": None, "fired": [], "rank": 0,
            "role_declared": True, "decided_at_ms": now_ms,
            "signals": [
                {"signal": "severity", "state": "below", "value": 2.0, "threshold": 3.0},
                {"signal": "asset", "state": "below", "value": 40.0, "threshold": 70.0},
            ],
        },
        "risk_score": 18.0,
        "status": "new",
        "created_at": now_iso,
        "updated_at": now_iso,
    }


def events_fields(case: dict[str, Any]) -> dict[str, Any]:
    """The Round 19 fields of a case read (``None`` where a read has none)."""
    return {key: case.get(key) for key in EVENTS_FIELDS}


def source_test_report(now_iso: str) -> dict[str, Any]:
    """The Round 19 plant: one stored Test connection report (``SourceTestReport``) for
    :data:`SOURCE_TEST_SOURCE_ID`, no source behind it. Pure."""
    return {
        "schema_version": 1,
        "source_id": SOURCE_TEST_SOURCE_ID,
        "run_id": "run-rollback-lane",
        "actor": "rollback-lane",
        "started_at": now_iso,
        "finished_at": now_iso,
        "source_type": "elasticsearch",
        "endpoint": None,
        "config_hash": "sha256:rollback-lane",
        "complete": True,
        "overall": "warnings",
        "counts": {"pass": 1, "warn": 1},
        "checks": [
            {"id": "C1", "group": "connection", "title": "Address", "status": "pass",
             "summary": "The address resolves.", "duration_ms": 3, "metrics": {}},
            {"id": "C16", "group": "data", "title": "First poll", "status": "warn",
             "summary": "The first poll starts 60 minutes back.", "duration_ms": 1, "metrics": {"minutes": 60}},
        ],
    }


def teams_channel() -> dict[str, Any]:
    """The Round 21 KGD plant: a Teams channel whose free ``config`` names the Adaptive
    Card payload format. It has no address (no ``url`` and no secret), so nothing is sent."""
    return {
        "id": TEAMS_CHANNEL_ID,
        "type": "teams",
        "enabled": True,
        "name": TEAMS_CHANNEL_NAME,
        "config": {"payload_format": TEAMS_PAYLOAD_FORMAT},
    }


def selection_case_doc(now_iso: str) -> dict[str, Any]:
    """The Round 21 RBS plant (:data:`SELECTION_CASE_ID`): an open case whose rule
    (:data:`SELECTION_RULE`) the pattern runbook's rule matches, with its selection facts
    recorded (the detection's rule name and one source technique). Pure."""
    return {
        "case_id": SELECTION_CASE_ID,
        "case_number": SELECTION_CASE_NUMBER,
        "title": "Rollback lane: a case with recorded selection facts",
        "cluster_signature": "sig-rollback-lane-selection",
        "source_surface": "automated_scan",
        "rule_ids": [SELECTION_RULE],
        "entity": {"type": "ip", "value": "198.51.100.21"},
        "risk_score": 30.0,
        "status": "new",
        "created_at": now_iso,
        "updated_at": now_iso,
        "selection_facts": {
            "version": 1,
            "recorded_at": now_iso,
            "rule_names": [SELECTION_RULE_NAME],
            "source_techniques": [SELECTION_TECHNIQUE],
        },
    }


def selection_fields(case: dict[str, Any]) -> dict[str, Any] | None:
    """The recorded selection facts of a case read (``None`` when the case has none)."""
    facts = case.get("selection_facts")
    if not isinstance(facts, dict):
        return None
    return {key: facts.get(key) for key in SELECTION_FACT_FIELDS}


def pattern_runbook_definition(base: dict[str, Any]) -> dict[str, Any]:
    """The Round 21 RBS plant (:data:`PATTERN_RUNBOOK_ID`): ``base`` (a built-in's live
    definition, as N's detail route serves it) under another id and title, applying only to
    cases whose rule matches :data:`PATTERN_RULE`. Every field stays within 0.2.0's limits
    (a rule id of 1 to 256 characters), so N-1 reads it. Pure."""
    definition = json.loads(json.dumps(base))
    definition["id"] = PATTERN_RUNBOOK_ID
    definition["title"] = PATTERN_RUNBOOK_TITLE
    definition["applies_when"] = {"rule_ids": [PATTERN_RULE]}
    return definition


def preview_case_ids(preview: Any) -> list[str]:
    """The case ids a match preview gives to the previewed runbook ("Gets it")."""
    rows = preview.get("gets_it") if isinstance(preview, dict) else None
    return [str(row.get("case_id") or "") for row in rows or [] if isinstance(row, dict)]


def check(condition: bool, message: str) -> None:
    if not condition:
        raise LaneFailure(message)


def _backend_on_path() -> None:
    """Make this checkout's backend importable (the planting and reading helpers)."""
    if str(BACKEND) not in sys.path:
        sys.path.insert(0, str(BACKEND))


# --------------------------------------------------------------------------- #
# Processes and HTTP
# --------------------------------------------------------------------------- #
def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


#: The backends listen on loopback: never route those requests through a proxy.
_LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _http(method: str, url: str, body: Any = None, timeout: float = 30.0) -> tuple[int, Any]:
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header("Accept", "application/json")
    if data is not None:
        request.add_header("Content-Type", "application/json")
    try:
        with _LOCAL.open(request, timeout=timeout) as response:
            raw = response.read()
            status = response.status
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        status = exc.code
    try:
        return status, json.loads(raw.decode("utf-8") or "null")
    except ValueError:
        return status, raw.decode("utf-8", "replace")


@dataclass
class Boot:
    label: str
    process: subprocess.Popen[bytes]
    port: int
    log_path: Path
    log_handle: Any = field(repr=False)

    @property
    def base(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def get(self, path: str) -> tuple[int, Any]:
        return _http("GET", self.base + path)

    def put(self, path: str, body: Any) -> tuple[int, Any]:
        return _http("PUT", self.base + path, body)

    def post(self, path: str, body: Any) -> tuple[int, Any]:
        return _http("POST", self.base + path, body)

    def get_bytes(self, path: str) -> tuple[int, str, bytes]:
        """A raw read (status, content type, bytes): a screenshot's content."""
        request = urllib.request.Request(self.base + path, method="GET")
        try:
            with _LOCAL.open(request, timeout=30.0) as response:
                return response.status, response.headers.get("Content-Type", ""), response.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.headers.get("Content-Type", "") if exc.headers else "", exc.read()

    def log(self) -> str:
        if not self.log_handle.closed:
            self.log_handle.flush()
        return self.log_path.read_text(encoding="utf-8", errors="replace")


class Lane:
    def __init__(self, args: argparse.Namespace, pin: Pin) -> None:
        self.args = args
        self.pin = pin
        self.work = Path(args.work_dir or tempfile.mkdtemp(prefix="rollback-lane-")).resolve()
        self.work.mkdir(parents=True, exist_ok=True)
        self.database = f"tlsoc_rollback_lane_{uuid.uuid4().hex[:12]}"
        self.url = scratch_url(args.database_url, self.database)
        self.previous_backend = (
            Path(args.previous_backend).resolve() if args.previous_backend
            else self.work / "previous" / "backend"
        )
        self.previous_python = args.previous_python or ""
        self.boots: list[Boot] = []
        self.results: list[str] = []
        #: The Round 15 plants: the screenshot's id and the feedback count before the review.
        self.screenshot_id = ""
        self.feedback_baseline = -1
        #: The Round 16 plants as N wrote them (the expected values of every read).
        self.round16: dict[str, Any] = {}
        #: The Round 17 plant as N published it (its live version, hash and length).
        self.round17: dict[str, Any] = {}
        #: The Round 19 plants as N wrote them (REL-D16).
        self.round19: dict[str, Any] = {}
        #: The Round 20 (HUNT) plants as N wrote them.
        self.round20: dict[str, Any] = {}
        #: The Round 21 RBS plants as N wrote them (the case's facts, the runbook's live version).
        self.round21: dict[str, Any] = {}

    # ----- set-up ------------------------------------------------------ #
    def materialise_previous(self) -> None:
        if self.args.previous_backend:
            # A rehearsal against a backend directory (for example this checkout,
            # to exercise the forward contract before it ships in a release).
            self.previous_python = self.previous_python or sys.executable
            return
        sha = self.pin.previous_release
        probe = subprocess.run(
            ["git", "-C", str(ROOT), "cat-file", "-e", f"{sha}^{{commit}}"],
            capture_output=True,
        )
        if probe.returncode != 0:
            subprocess.run(
                ["git", "-C", str(ROOT), "fetch", "--no-tags", "--depth=1", "origin", sha],
                check=True,
            )
        target = self.work / "previous"
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)
        archive = subprocess.run(
            ["git", "-C", str(ROOT), "archive", "--format=tar", sha, "backend"],
            check=True, capture_output=True,
        )
        archive_path = self.work / "previous.tar"
        archive_path.write_bytes(archive.stdout)
        with tarfile.open(archive_path) as bundle:
            try:
                bundle.extractall(target, filter="data")
            except TypeError:  # Python without extraction filters
                bundle.extractall(target)  # noqa: S202 - our own git archive
        archive_path.unlink()
        if self.previous_python:
            return
        previous_requirements = (self.previous_backend / "requirements.txt").read_bytes()
        if previous_requirements == (BACKEND / "requirements.txt").read_bytes():
            self.previous_python = sys.executable
            return
        venv = self.work / "venv-previous"
        subprocess.run([sys.executable, "-m", "venv", str(venv)], check=True)
        python = venv / "bin" / "python"
        subprocess.run(
            [str(python), "-m", "pip", "install", "--quiet", "--requirement",
             str(self.previous_backend / "requirements.txt")],
            check=True,
        )
        self.previous_python = str(python)

    async def _admin(self, statement: str) -> None:
        from sqlalchemy import text
        from sqlalchemy.ext.asyncio import create_async_engine

        engine = create_async_engine(self.args.database_url, isolation_level="AUTOCOMMIT")
        try:
            async with engine.connect() as conn:
                await conn.execute(text(statement))
        finally:
            await engine.dispose()

    def create_database(self) -> None:
        asyncio.run(self._admin(f'CREATE DATABASE "{self.database}"'))

    def drop_database(self) -> None:
        asyncio.run(self._admin(f'DROP DATABASE IF EXISTS "{self.database}" WITH (FORCE)'))

    # ----- boots ------------------------------------------------------- #
    def boot(self, label: str, backend: Path, python: str) -> Boot:
        port = _free_port()
        env = {
            key: value for key, value in os.environ.items()
            if not key.endswith("_API_KEY") and not key.startswith(("STATE_", "POSTGRES_"))
        }
        env.update({
            "STATE_BACKEND": "postgres",
            "STATE_DB_URL": self.url,
            "REDIS_URL": "",
            "ES_STORE_ENABLED": "false",
            "AUTH_ENABLED": "false",
            "LOG_LEVEL": "INFO",
            "JOBS_ARTIFACT_DIR": str(self.work / "job-artifacts"),
            "PYTHONDONTWRITEBYTECODE": "1",
        })
        log_path = self.work / f"{len(self.boots) + 1:02d}-{label}.log"
        handle = log_path.open("wb")
        process = subprocess.Popen(
            [python, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)],
            cwd=str(backend), env=env, stdout=handle, stderr=subprocess.STDOUT,
        )
        boot = Boot(label=label, process=process, port=port, log_path=log_path, log_handle=handle)
        self.boots.append(boot)
        deadline = time.monotonic() + READY_TIMEOUT_S
        last: Any = None
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise LaneFailure(f"{label}: the backend exited during startup ({process.returncode})")
            if scan_log(boot.log())["safe_stop"]:
                raise LaneFailure(f"{label}: the backend entered safe-stop")
            try:
                status, body = boot.get("/api/health/ready")
                last = (status, body)
                if status == 200 and isinstance(body, dict) and body.get("ready") is True:
                    self.results.append(f"{label}: ready")
                    return boot
            except OSError as exc:
                last = exc
            time.sleep(0.5)
        raise LaneFailure(f"{label}: /api/health/ready did not answer 200 ({last!r})")

    def stop(self, boot: Boot) -> None:
        """A graceful stop (the shutdown path an operator's rollback takes)."""
        if boot.process.poll() is None:
            boot.process.send_signal(signal.SIGTERM)
            try:
                boot.process.wait(timeout=STOP_TIMEOUT_S)
            except subprocess.TimeoutExpired:
                boot.process.kill()
                boot.process.wait()
                raise LaneFailure(f"{boot.label}: the backend did not stop gracefully")
        boot.log_handle.close()

    # ----- assertions -------------------------------------------------- #
    def assert_healthy(self, boot: Boot) -> None:
        status, ready = boot.get("/api/health/ready")
        check(status == 200 and ready.get("ready") is True, f"{boot.label}: not ready ({status} {ready})")
        status, health = boot.get("/api/health")
        check(status == 200, f"{boot.label}: /api/health answered {status}")
        check(health.get("status") == "ok", f"{boot.label}: health status {health.get('status')!r}")
        reasons = list(health.get("degraded_reasons") or [])
        check("rag_projection_refused" not in reasons, f"{boot.label}: RAG projection refused")
        check(scan_log(boot.log())["safe_stop"] == 0, f"{boot.label}: safe-stop in the log")

    def runbook_documents(self, boot: Boot) -> list[dict[str, Any]]:
        status, body = boot.get("/api/rag/documents")
        check(status == 200, f"{boot.label}: /api/rag/documents answered {status}")
        return [d for d in body.get("documents", []) if d.get("source") == "runbook"]

    def assert_runbook_choices(self, boot: Boot) -> None:
        status, settings = boot.get("/api/settings")
        check(status == 200, f"{boot.label}: /api/settings answered {status}")
        runbooks = (settings.get("prefs") or settings).get("runbooks") or {}
        for key, value in RUNBOOK_CHOICES.items():
            check(runbooks.get(key) is value, f"{boot.label}: runbooks.{key} is {runbooks.get(key)!r}, expected {value!r}")

    def assert_no_reembedding(self, boot: Boot, documents: list[dict[str, Any]]) -> None:
        """Retrievals serve runbook passages and, after the first projection, never
        re-embed the corpus. The queries are runbook titles from the corpus listing,
        so they match under any embedding (the lane runs on the local fallback)."""
        titles = [str(d.get("title") or "") for d in documents if d.get("title")][:3]
        check(bool(titles), f"{boot.label}: the runbook documents have no titles")
        for title in titles:
            query = urllib.parse.quote(title)
            status, body = boot.get(f"/api/rag/search?q={query}&top_k=20")
            check(status == 200, f"{boot.label}: /api/rag/search answered {status}")
            sources = {str(chunk.get("source")) for chunk in (body or {}).get("chunks", [])}
            check("runbook" in sources, f"{boot.label}: no runbook passage was served for {title!r}")
        counts = scan_log(boot.log())
        check(counts["refused"] == 0, f"{boot.label}: a RAG projection was refused")
        check(counts["seeded"] <= 1, f"{boot.label}: the corpus was projected {counts['seeded']} times")

    def feedback_count(self, boot: Boot) -> int:
        status, stats = boot.get("/api/feedback/stats")
        check(status == 200 and isinstance(stats, dict), f"{boot.label}: /api/feedback/stats answered {status}")
        return int(stats.get("feedback_count") or 0)

    def review_case(self, boot: Boot) -> dict[str, Any]:
        status, case = boot.get(f"/api/cases/{REVIEW_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"{boot.label}: the review case answered {status}")
        return case

    def assert_review_grade_excluded(self, boot: Boot) -> None:
        """The review grade is on the case, marked by its history event, and left out of
        the agreement view (D6.7, D6.8)."""
        case = self.review_case(boot)
        grades = list(case.get("feedback") or [])
        check(len(grades) == 1, f"{boot.label}: the review case holds {len(grades)} grades, expected 1")
        events = review_events(case)
        check(
            len(events) == 1 and events[0].get("review_id") == REVIEW_ID
            and events[0].get("feedback_ts") == grades[0].get("ts"),
            f"{boot.label}: the review history event does not name the grade ({events})",
        )
        count = self.feedback_count(boot)
        check(
            count == self.feedback_baseline,
            f"{boot.label}: /api/feedback/stats counts {count} grades, expected {self.feedback_baseline} (the review excluded)",
        )

    def assert_screenshot_served(self, boot: Boot) -> None:
        status, listing = boot.get(f"/api/cases/{REVIEW_CASE_ID}/files")
        check(status == 200 and isinstance(listing, dict), f"{boot.label}: the screenshot list answered {status}")
        ids = [str(entry.get("id")) for entry in listing.get("files") or []]
        check(ids == [self.screenshot_id], f"{boot.label}: the screenshot list is {ids}, expected [{self.screenshot_id}]")
        status, kind, data = boot.get_bytes(f"/api/cases/{REVIEW_CASE_ID}/files/{self.screenshot_id}/content")
        check(status == 200, f"{boot.label}: the screenshot content answered {status}")
        check(kind.startswith("image/png"), f"{boot.label}: the screenshot was served as {kind!r}")
        check(data.startswith(PNG_SIGNATURE), f"{boot.label}: the screenshot content is not the PNG uploaded")

    def plant_review_case(self, boot: Boot) -> None:
        """SPEC §3.7 on release N: the agent-closed case and its pending sample, written
        directly (the case repository and the ledger's compare-and-set), then a review
        and a screenshot through N's own API."""
        asyncio.run(self._plant_review_case())
        self.feedback_baseline = self.feedback_count(boot)
        status, result = boot.post(f"/api/cases/{REVIEW_CASE_ID}/review", review_body())
        check(status == 200, f"release-n: the review answered {status} {result}")
        check(
            result.get("sampled") is True and result.get("review_id") == REVIEW_ID,
            f"release-n: the review was not recorded as the sampled review ({result})",
        )
        case = self.review_case(boot)
        grades = list(case.get("feedback") or [])
        check(
            len(grades) == 1 and grades[0].get("origin") == REVIEW_EVENT and grades[0].get("review_id") == REVIEW_ID,
            f"release-n: the review grade carries no marker ({grades})",
        )
        check(case.get("status") == "closed" and case.get("decision_by") == "agent",
              "release-n: the review changed the case's status or decider")
        status, upload = boot.post(f"/api/cases/{REVIEW_CASE_ID}/files", screenshot_body())
        check(status in (200, 201), f"release-n: the screenshot upload answered {status} {upload}")
        self.screenshot_id = str(((upload or {}).get("file") or {}).get("id") or "")
        check(bool(self.screenshot_id), f"release-n: the upload named no file ({upload})")
        self.assert_review_grade_excluded(boot)
        self.assert_screenshot_served(boot)

    async def _plant_review_case(self) -> None:
        _backend_on_path()
        from datetime import datetime, timezone  # noqa: PLC0415

        from app.models import Case  # noqa: PLC0415
        from app.stores.auto_close_review import AutoCloseReviewStore, ReviewEntry  # noqa: PLC0415
        from app.stores.sql import SqlKVStore, build_async_engine  # noqa: PLC0415
        from app.stores.sql.repositories import SqlCaseRepository  # noqa: PLC0415

        now = datetime.now(timezone.utc)
        engine = build_async_engine(self.url)
        try:
            repository = SqlCaseRepository(engine)
            # Written as stored data, never announced on a bus (no process listens here).
            repository.publishes_case_events = False
            await repository.save(Case.model_validate(review_case_doc(now.isoformat())))
            entry = ReviewEntry(
                review_id=REVIEW_ID, case_id=REVIEW_CASE_ID, case_number=REVIEW_CASE_NUMBER,
                rule="rollback-lane-rule", sampled_at=now.isoformat(), day=now.date().isoformat(),
                score=0.0, ai_verdict="FALSE_POSITIVE",
            )

            def add(ledger: Any) -> Any:
                if ledger.entry_for_case(REVIEW_CASE_ID) is not None:
                    return None
                ledger.add(entry, now=now, expiry_days=7)
                return ledger

            await AutoCloseReviewStore(SqlKVStore(engine)).update(add)
        finally:
            await engine.dispose()

    # ----- the Round 16 plants (SPEC §3.7) ---------------------------- #
    def plant_round16(self, boot: Boot) -> None:
        """On release N: the risk case and its ledger row and the locked account,
        written directly (N's case repository, ledger and account store), then the
        What's new marker through N's own preferences route. N serves each one back."""
        self.round16 = asyncio.run(self._plant_round16())
        marker = whats_new_marker()
        self.round16["marker"] = marker
        status, body = boot.put("/api/prefs/user", {"misc": {WHATS_NEW_SEEN_KEY: marker, WHATS_NEW_AUTO_KEY: False}})
        check(status == 200, f"release-n: the What's new marker write answered {status} {body}")
        self.assert_risk_case(boot, recorded=True)
        self.assert_usage_rates(boot)
        self.assert_locked_user(boot, kept=True, display_name="")
        self.assert_marker(boot)

    async def _plant_round16(self) -> dict[str, Any]:
        _backend_on_path()
        from datetime import datetime, timedelta, timezone  # noqa: PLC0415

        from app.auth.passwords import hash_password  # noqa: PLC0415
        from app.models import Case, UsageDoc  # noqa: PLC0415
        from app.stores.sql import SqlKVStore, build_async_engine  # noqa: PLC0415
        from app.stores.sql.repositories import SqlCaseRepository, SqlUsageRepository  # noqa: PLC0415
        from app.stores.users import UserStore  # noqa: PLC0415

        now = datetime.now(timezone.utc)
        docs = round16_plant_docs(now)
        engine = build_async_engine(self.url)
        try:
            repository = SqlCaseRepository(engine)
            # Written as stored data, never announced on a bus (no process listens here).
            repository.publishes_case_events = False
            await repository.save(Case.model_validate(docs["case"]))
            await SqlUsageRepository(engine).write_strict(UsageDoc.model_validate(docs["usage"]))
            accounts = UserStore(SqlKVStore(engine))
            if await accounts.get(LOCKED_USER) is None:
                await accounts.create(
                    username=LOCKED_USER, password_hash=hash_password(uuid.uuid4().hex),
                    role="analyst_tier1",
                )
            locked: tuple[int, str, bool] = (0, "", False)
            # N's own failure counter, run to its lock (the second-factor route's path).
            for _ in range(LOCKED_USER_FAILURES):
                locked = await accounts.record_mfa_failure(
                    LOCKED_USER, threshold=LOCKED_USER_FAILURES,
                    lock_minutes=lambda _nth: LOCKED_USER_LOCK_MINUTES, now_iso=now.isoformat(),
                    until_iso=lambda minutes: (now + timedelta(minutes=minutes)).isoformat(),
                )
        finally:
            await engine.dispose()
        check(locked[0] == LOCKED_USER_FAILURES and bool(locked[1]), f"release-n: the account did not lock ({locked})")
        return {
            "factors": docs["factors"],
            "inputs": docs["inputs"],
            "cost": docs["cost"],
            "rates": docs["rates"],
            "lockout": {"mfa_failed_count": locked[0], "mfa_locked_until": locked[1]},
        }

    async def _stored_user(self) -> dict[str, Any] | None:
        """The locked account as this build's account store reads it (the fields a
        route never returns, the lockout counter among them)."""
        _backend_on_path()
        from app.stores.sql import SqlKVStore, build_async_engine  # noqa: PLC0415
        from app.stores.users import UserStore  # noqa: PLC0415

        engine = build_async_engine(self.url)
        try:
            user = await UserStore(SqlKVStore(engine)).get(LOCKED_USER)
            return None if user is None else user.model_dump(mode="json")
        finally:
            await engine.dispose()

    def assert_risk_case(self, boot: Boot, *, recorded: bool, comment: bool = False) -> None:
        """This build reads the risk case: the score and its factors as planted, and
        either the recorded inputs (the weights recorded at scoring) or none at all,
        which the Console reads as "not recorded" (today's weights)."""
        status, case = boot.get(f"/api/cases/{RISK_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"{boot.label}: the risk case answered {status}")
        check(
            risk_factors(case) == self.round16["factors"],
            f"{boot.label}: the risk case's score or factors changed ({risk_factors(case)})",
        )
        inputs = (case.get("risk_breakdown") or {}).get("inputs")
        if recorded:
            check(
                json.dumps(inputs, sort_keys=True) == json.dumps(self.round16["inputs"], sort_keys=True),
                f"{boot.label}: the risk case does not carry the inputs recorded at scoring ({inputs})",
            )
        else:
            check(
                "inputs" not in (case.get("risk_breakdown") or {}),
                f"{boot.label}: the risk case still carries inputs after a rewrite that drops them",
            )
        if comment:
            comments = [str(c.get("body") or "") for c in case.get("comments") or []]
            check(RISK_COMMENT in comments, f"{boot.label}: the previous release's save of the risk case is missing")
        status, stages = boot.get(f"/api/cases/{RISK_CASE_ID}/stages")
        check(status == 200, f"{boot.label}: the risk case's stages answered {status}")
        expected = "recorded_at_scoring" if recorded else "current_preferences"
        basis = risk_weight_basis(stages)
        check(basis == expected, f"{boot.label}: the risk calculation reads weight basis {basis!r}, expected {expected!r}")

    def assert_usage_rates(self, boot: Boot) -> None:
        """The case's one ledger row, served with the rates it was written with."""
        status, page = boot.get(f"/api/cases/{RISK_CASE_ID}/usage")
        check(status == 200 and isinstance(page, dict), f"{boot.label}: the case usage answered {status}")
        rows = list(page.get("rows") or [])
        check(len(rows) == 1, f"{boot.label}: the risk case has {len(rows)} ledger rows, expected 1")
        check(
            usage_rates(rows[0]) == self.round16["rates"],
            f"{boot.label}: the ledger row's rates are {usage_rates(rows[0])}, expected {self.round16['rates']}",
        )
        check(page.get("reconciles") is True, f"{boot.label}: the ledger row does not reconcile with the case cost")

    def assert_locked_user(self, boot: Boot, *, kept: bool, display_name: str) -> None:
        """The account is listed, and this build reads its lockout counter as planted
        (``kept``) or reset, as an older release's rewrite leaves it."""
        status, listing = boot.get("/api/users")
        check(status == 200 and isinstance(listing, dict), f"{boot.label}: the account list answered {status}")
        names = {str(u.get("username")): u for u in listing.get("users") or [] if isinstance(u, dict)}
        check(LOCKED_USER in names, f"{boot.label}: the locked account is not listed")
        check(
            str(names[LOCKED_USER].get("display_name") or "") == display_name,
            f"{boot.label}: the locked account's display name is {names[LOCKED_USER].get('display_name')!r}",
        )
        stored = asyncio.run(self._stored_user()) or {}
        lockout = {key: stored.get(key) for key in ("mfa_failed_count", "mfa_locked_until")}
        expected = self.round16["lockout"] if kept else {"mfa_failed_count": 0, "mfa_locked_until": ""}
        check(lockout == expected, f"{boot.label}: the lockout counter reads {lockout}, expected {expected}")

    def assert_marker(self, boot: Boot, *, theme: str | None = None) -> None:
        """The What's new marker and switch in the personal preferences."""
        status, prefs = boot.get("/api/prefs/user")
        check(status == 200 and isinstance(prefs, dict), f"{boot.label}: the personal preferences answered {status}")
        misc = prefs.get("misc") or {}
        check(
            misc.get(WHATS_NEW_SEEN_KEY) == self.round16["marker"] and misc.get(WHATS_NEW_AUTO_KEY) is False,
            f"{boot.label}: the What's new marker reads {misc.get(WHATS_NEW_SEEN_KEY)!r}, switch {misc.get(WHATS_NEW_AUTO_KEY)!r}",
        )
        if theme is not None:
            check(prefs.get("theme_mode") == theme, f"{boot.label}: the theme reads {prefs.get('theme_mode')!r}")

    def round16_on_previous(self, boot: Boot) -> None:
        """On release N-1: it reads every Round 16 plant, then rewrites the case, the
        account and the preferences through its own routes."""
        status, case = boot.get(f"/api/cases/{RISK_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"release-n-1: the risk case answered {status}")
        check(risk_factors(case) == self.round16["factors"], "release-n-1: the risk case's score or factors changed")
        status, saved = boot.post(
            f"/api/cases/{RISK_CASE_ID}/comment", {"author": "rollback-lane", "body": RISK_COMMENT},
        )
        check(status == 200, f"release-n-1: the comment on the risk case answered {status} {saved}")
        status, summary = boot.get(f"/api/usage/summary?case_id={RISK_CASE_ID}&window_hours=24")
        check(status == 200 and isinstance(summary, dict), f"release-n-1: the case's spend answered {status}")
        check(
            summary.get("call_count") == 1 and summary.get("total_cost") == round(self.round16["cost"], 6),
            f"release-n-1: the case's spend reads {summary.get('call_count')} calls, {summary.get('total_cost')}",
        )
        status, listing = boot.get("/api/users")
        check(status == 200 and isinstance(listing, dict), f"release-n-1: the account list answered {status}")
        names = {str(u.get("username")) for u in listing.get("users") or [] if isinstance(u, dict)}
        check(LOCKED_USER in names, "release-n-1: the locked account is not listed")
        status, body = boot.put(f"/api/users/{LOCKED_USER}", {"display_name": LOCKED_USER_DISPLAY_NAME})
        check(status == 200, f"release-n-1: the account update answered {status} {body}")
        status, prefs = boot.get("/api/prefs/user")
        check(status == 200 and isinstance(prefs, dict), f"release-n-1: the personal preferences answered {status}")
        check(
            (prefs.get("misc") or {}).get(WHATS_NEW_SEEN_KEY) == self.round16["marker"],
            "release-n-1: the What's new marker is not in the preferences it read",
        )
        status, body = boot.put("/api/prefs/user", {"theme_mode": PREVIOUS_THEME})
        check(status == 200, f"release-n-1: the preferences write answered {status} {body}")

    def assert_round16_return(self, boot: Boot) -> list[str]:
        """On release N again, after N-1's rewrites: the reads SPEC §3.7 names. Returns
        the result lines (which path each rewrite took)."""
        keeps_inputs = previous_defines(self.previous_backend, DEFINES_RISK_INPUTS)
        keeps_lockout = previous_defines(self.previous_backend, DEFINES_MFA_LOCKOUT)
        self.assert_risk_case(boot, recorded=keeps_inputs, comment=True)
        self.assert_usage_rates(boot)
        self.assert_locked_user(boot, kept=keeps_lockout, display_name=LOCKED_USER_DISPLAY_NAME)
        self.assert_marker(boot, theme=PREVIOUS_THEME)
        return [
            "release-n again: the risk case kept its recorded inputs through N-1's save" if keeps_inputs
            else "release-n again: N-1's save dropped the risk inputs; the case reads not recorded, score unchanged",
            "release-n again: the ledger row keeps its rates",
            "release-n again: the lockout counter survived N-1's rewrite" if keeps_lockout
            else "release-n again: N-1's rewrite reset the lockout counter",
            "release-n again: the What's new marker survived N-1's preferences write",
        ]

    # ----- the Round 17 plants ------------------------------------------ #
    def plant_round17(self, boot: Boot) -> None:
        """On release N: raise the investigator guidance limit to
        :data:`GUIDANCE_SETTING`, then create and publish :func:`long_guidance_definition`
        through N's own routes. N serves the runbook back as guidance the investigator
        reads (under the raised limit, over the default)."""
        status, body = boot.put("/api/settings", {"runbooks": {GUIDANCE_SETTING_KEY: GUIDANCE_SETTING}})
        check(status == 200, f"release-n: the guidance limit write answered {status} {body}")
        status, base = boot.get(f"/api/runbooks/{LONG_RUNBOOK_BASE}")
        definition = ((base or {}).get("live") or {}).get("definition") if isinstance(base, dict) else None
        check(status == 200 and isinstance(definition, dict), f"release-n: the built-in {LONG_RUNBOOK_BASE} answered {status}")
        status, created = boot.post("/api/runbooks", {"definition": long_guidance_definition(definition)})
        check(status == 201 and isinstance(created, dict), f"release-n: the long runbook create answered {status} {created}")
        draft = created.get("draft") or {}
        status, published = boot.post(f"/api/runbooks/{LONG_RUNBOOK_ID}/publish", {
            "version": draft.get("version"), "expected_revision": created.get("revision"),
            "content_hash": draft.get("content_hash"),
        })
        check(status == 200 and isinstance(published, dict), f"release-n: the long runbook publish answered {status} {published}")
        live = published.get("live") or {}
        chars = int(live.get("prompt_chars") or 0)
        check(
            GUIDANCE_DEFAULT < chars <= GUIDANCE_SETTING,
            f"release-n: the long runbook's guidance is {chars:,} characters, expected over "
            f"{GUIDANCE_DEFAULT:,} and at most {GUIDANCE_SETTING:,}",
        )
        self.round17 = {
            "version": live.get("version"), "content_hash": live.get("content_hash"), "prompt_chars": chars,
        }
        self.assert_long_runbook(boot, budget=GUIDANCE_SETTING)
        self.assert_runbook_choices(boot)

    def assert_long_runbook(self, boot: Boot, *, budget: int) -> None:
        """This build reads the guidance limit as ``budget`` and serves the long runbook
        as N published it, flagged as guiding people only exactly when it is over."""
        status, settings = boot.get("/api/settings")
        check(status == 200 and isinstance(settings, dict), f"{boot.label}: /api/settings answered {status}")
        runbooks = (settings.get("prefs") or settings).get("runbooks") or {}
        check(
            runbooks.get(GUIDANCE_SETTING_KEY) == budget,
            f"{boot.label}: runbooks.{GUIDANCE_SETTING_KEY} is {runbooks.get(GUIDANCE_SETTING_KEY)!r}, expected {budget!r}",
        )
        status, detail = boot.get(f"/api/runbooks/{LONG_RUNBOOK_ID}")
        check(status == 200 and isinstance(detail, dict), f"{boot.label}: the long runbook answered {status}")
        live = detail.get("live") or {}
        check(
            live.get("version") == self.round17["version"] and live.get("content_hash") == self.round17["content_hash"],
            f"{boot.label}: the long runbook's live version is not the one N published ({live.get('version')!r})",
        )
        check(
            int(live.get("prompt_chars") or 0) == self.round17["prompt_chars"],
            f"{boot.label}: the long runbook's guidance reads {live.get('prompt_chars')!r} characters",
        )
        check(detail.get("prompt_budget") == budget, f"{boot.label}: the detail's limit is {detail.get('prompt_budget')!r}")
        over = self.round17["prompt_chars"] > budget
        flag = (detail.get("summary") or {}).get("over_guidance_budget")
        check(flag is over, f"{boot.label}: the long runbook's people-only flag is {flag!r}, expected {over!r}")

    def round17_on_previous(self, boot: Boot) -> None:
        """On release N-1: it reads the long runbook (the live version N published) and
        the settings. N-1 is not asked to write either."""
        status, detail = boot.get(f"/api/runbooks/{LONG_RUNBOOK_ID}")
        check(status == 200 and isinstance(detail, dict), f"release-n-1: the long runbook answered {status}")
        live = detail.get("live") or {}
        check(
            live.get("version") == self.round17["version"] and live.get("content_hash") == self.round17["content_hash"],
            "release-n-1: the long runbook's live version is not the one N published",
        )
        status, _settings = boot.get("/api/settings")
        check(status == 200, f"release-n-1: /api/settings answered {status}")

    def assert_round17_return(self, boot: Boot) -> list[str]:
        """On release N again: the long runbook as N published it, and the limit as N-1
        left it (kept when N-1 defines it or keeps unknown preference keys, the default
        otherwise). Returns the result line."""
        kept = previous_defines(self.previous_backend, DEFINES_GUIDANCE_SETTING, module="config.py") or (
            previous_keeps_unknown_preferences(self.previous_backend)
        )
        self.assert_long_runbook(boot, budget=GUIDANCE_SETTING if kept else GUIDANCE_DEFAULT)
        if kept:
            return [f"release-n again: the {GUIDANCE_SETTING:,}-character guidance limit survived; the long runbook guides the investigator"]
        return [
            f"release-n again: N-1's preferences rewrite dropped the guidance limit; it reads the default "
            f"{GUIDANCE_DEFAULT:,} and the long runbook guides people only"
        ]

    # ----- the Round 19 plants (REL-D16) -------------------------------- #
    def plant_round19(self, boot: Boot) -> None:
        """On release N: the Event activity case and the Test connection report, written
        directly (N's case repository and source test store), then the operator's
        ``events_routing`` choices through N's own settings route. N serves each back."""
        self.round19 = asyncio.run(self._plant_round19())
        status, body = boot.put("/api/settings", {"events_routing": dict(EVENTS_ROUTING_CHOICES)})
        check(status == 200, f"release-n: the events routing write answered {status} {body}")
        self.assert_events_case(boot, kept=True)
        self.assert_events_routing(boot, kept=True)
        self.assert_source_test(boot)

    async def _plant_round19(self) -> dict[str, Any]:
        _backend_on_path()
        from datetime import datetime, timezone  # noqa: PLC0415

        from app.models import Case  # noqa: PLC0415
        from app.models_sources import SourceTestReport  # noqa: PLC0415
        from app.stores.source_tests import source_test_store_for  # noqa: PLC0415
        from app.stores.sql import SqlKVStore, build_async_engine  # noqa: PLC0415
        from app.stores.sql.repositories import SqlCaseRepository  # noqa: PLC0415

        now = datetime.now(timezone.utc)
        case = Case.model_validate(events_case_doc(int(now.timestamp() * 1000)))
        report = SourceTestReport.model_validate(source_test_report(now.isoformat()))
        engine = build_async_engine(self.url)
        try:
            repository = SqlCaseRepository(engine)
            # Written as stored data, never announced on a bus (no process listens here).
            repository.publishes_case_events = False
            await repository.save(case)
            await source_test_store_for(SqlKVStore(engine)).put_report(SOURCE_TEST_SOURCE_ID, report)
        finally:
            await engine.dispose()
        stored = await self._stored_source_test()
        check(isinstance(stored, dict) and bool(stored), "release-n: the source test report was not stored")
        return {
            "fields": events_fields(case.model_dump(mode="json")),
            "keys": list(case.member_event_keys),
            "report": report.model_dump(mode="json"),
            "stored": stored,
        }

    async def _stored_source_test(self) -> Any:
        """The source test document as stored (the raw KV document, ``_rev`` included)."""
        _backend_on_path()
        from app.constants import SOURCE_TESTS_NS  # noqa: PLC0415
        from app.stores.source_tests import key_for  # noqa: PLC0415

        return await self._stored(SOURCE_TESTS_NS, key_for(SOURCE_TEST_SOURCE_ID))

    def assert_events_case(self, boot: Boot, *, kept: bool, comment: bool = False) -> None:
        """This build reads the Event activity case: every Round 19 field as planted
        (``kept``), or, after a rewrite by a release that does not define them, the count
        held up to the retained member list and no origin role or routing record, which
        the Console reads as "not recorded"."""
        status, case = boot.get(f"/api/cases/{EVENTS_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"{boot.label}: the event activity case answered {status}")
        keys = list(case.get("member_event_keys") or [])
        check(keys == self.round19["keys"], f"{boot.label}: the event activity case's member list changed ({keys})")
        fields = events_fields(case)
        if kept:
            check(fields == self.round19["fields"], f"{boot.label}: the Round 19 case fields read {fields}")
        else:
            check(
                fields["member_count"] == len(keys) == EVENTS_RETAINED,
                f"{boot.label}: member_count reads {fields['member_count']}, expected the retained "
                f"list ({EVENTS_RETAINED})",
            )
            check(
                fields["origin_role"] is None and fields["routing"] is None,
                f"{boot.label}: the origin role or routing record survived a rewrite that drops them ({fields})",
            )
            check(
                fields["member_event_millis"] == [] and fields["member_floor_millis"] == 0,
                f"{boot.label}: the member event times survived a rewrite that drops them ({fields})",
            )
        check(
            int(fields["member_count"] or 0) >= len(keys),
            f"{boot.label}: member_count reads below the retained member list",
        )
        if comment:
            comments = [str(c.get("body") or "") for c in case.get("comments") or []]
            check(EVENTS_COMMENT in comments, f"{boot.label}: the previous release's save of the event case is missing")
        status, forwarding = boot.get(f"/api/cases/{EVENTS_CASE_ID}/forwarding")
        check(status == 200 and isinstance(forwarding, dict), f"{boot.label}: the forwarding read answered {status}")
        recorded = forwarding.get("recorded")
        if kept:
            check(
                isinstance(recorded, dict) and recorded.get("gate") == "no_signal"
                and forwarding.get("origin_role") == EVENTS_ROLE,
                f"{boot.label}: the forwarding read lost the recorded decision ({recorded})",
            )
        else:
            check(
                recorded is None and forwarding.get("origin_role") is None,
                f"{boot.label}: the forwarding read still names a recorded decision ({recorded})",
            )

    def assert_events_routing(self, boot: Boot, *, kept: bool) -> None:
        """The operator's ``events_routing`` choices as this build reads them."""
        status, settings = boot.get("/api/settings")
        check(status == 200 and isinstance(settings, dict), f"{boot.label}: /api/settings answered {status}")
        block = (settings.get("prefs") or settings).get("events_routing") or {}
        expected = EVENTS_ROUTING_CHOICES if kept else EVENTS_ROUTING_DEFAULTS
        got = {key: block.get(key) for key in expected}
        check(got == expected, f"{boot.label}: events_routing reads {got}, expected {expected}")

    def assert_source_test(self, boot: Boot) -> None:
        """The stored Test connection report: the document byte-stable, served as planted."""
        stored = asyncio.run(self._stored_source_test())
        check(
            json.dumps(stored, sort_keys=True) == json.dumps(self.round19["stored"], sort_keys=True),
            f"{boot.label}: the source test document changed",
        )
        status, report = boot.get(f"/api/sources/{SOURCE_TEST_SOURCE_ID}/test")
        check(status == 200 and isinstance(report, dict), f"{boot.label}: the source test report answered {status}")
        check(
            json.dumps(report, sort_keys=True) == json.dumps(self.round19["report"], sort_keys=True),
            f"{boot.label}: the source test report reads differently from the one planted",
        )

    def round19_on_previous(self, boot: Boot) -> None:
        """On release N-1: it reads the Event activity case and makes a full save of it (a
        comment). Its graceful stop rewrites the preferences; it has no reader for the
        source test document."""
        status, case = boot.get(f"/api/cases/{EVENTS_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"release-n-1: the event activity case answered {status}")
        check(
            list(case.get("member_event_keys") or []) == self.round19["keys"],
            "release-n-1: the event activity case's member list changed",
        )
        status, saved = boot.post(
            f"/api/cases/{EVENTS_CASE_ID}/comment", {"author": "rollback-lane", "body": EVENTS_COMMENT},
        )
        check(status == 200, f"release-n-1: the comment on the event activity case answered {status} {saved}")

    def assert_round19_return(self, boot: Boot) -> list[str]:
        """On release N again, after N-1's rewrites: the Round 19 reads REL-D16 names.
        Returns the result lines (which path each rewrite took)."""
        keeps_case = previous_defines(self.previous_backend, DEFINES_MEMBER_COUNT)
        keeps_routing = previous_defines(
            self.previous_backend, DEFINES_EVENTS_ROUTING, module="config.py",
        ) or previous_keeps_unknown_preferences(self.previous_backend)
        self.assert_events_case(boot, kept=keeps_case, comment=True)
        self.assert_events_routing(boot, kept=keeps_routing)
        self.assert_source_test(boot)
        return [
            "release-n again: the event activity case kept member_count, its event times, origin role and "
            "routing record through N-1's save" if keeps_case
            else f"release-n again: N-1's save dropped the Round 19 case fields; member_count reads the retained "
                 f"list ({EVENTS_RETAINED}, not {EVENTS_MEMBER_COUNT:,}), origin role and routing read not recorded",
            "release-n again: the events_routing choices survived N-1's preferences rewrite" if keeps_routing
            else "release-n again: N-1's preferences rewrite reset events_routing to its defaults",
            "release-n again: the source test report reads back unchanged",
        ]

    # ----- Round 20 (HUNT): the daily event review ----------------------- #
    def plant_round20(self, boot: Boot) -> None:
        """On release N: the plan through N's own schedule route, then a finished
        ``hunt_run`` job row and one report's ``hunts`` documents through N's stores. N
        serves the report and the plan back."""
        status, schedule = boot.get("/api/hunts/schedule")
        check(status == 200 and isinstance(schedule, dict), f"release-n: /api/hunts/schedule answered {status}")
        status, body = boot.put("/api/hunts/schedule", {
            "plan": {"history_days": HUNT_HISTORY_DAYS},
            "expected_plan_revision": int((schedule.get("plan") or {}).get("plan_revision") or 0),
        })
        check(status == 200, f"release-n: the daily event review plan write answered {status} {body}")
        self.round20 = asyncio.run(self._plant_round20())
        self.assert_hunt_report(boot)
        self.assert_hunt_plan(boot, history_days=HUNT_HISTORY_DAYS)

    async def _plant_round20(self) -> dict[str, Any]:
        _backend_on_path()
        from datetime import datetime, timedelta, timezone  # noqa: PLC0415

        from app.stores.hunts import HuntStore  # noqa: PLC0415
        from app.stores.sql import SqlKVStore, build_async_engine  # noqa: PLC0415

        now = datetime.now(timezone.utc).replace(microsecond=0)
        reviewed = (now - timedelta(days=1)).date().isoformat()
        started = (now - timedelta(minutes=10)).isoformat()
        finished = (now - timedelta(minutes=5)).isoformat()
        engine = build_async_engine(self.url)
        try:
            kv = SqlKVStore(engine)
            registry = await kv.get("jobs", "jobs") or {"jobs": {}, "idempotency": {}, "factory_fence": ""}
            registry["jobs"][HUNT_JOB_ID] = {
                "job_id": HUNT_JOB_ID, "kind": "hunt_run", "actor": "", "actor_generation": "",
                "created_at": started, "started_at": started, "finished_at": finished, "status": "succeeded",
                "request_fingerprint": "a" * 64, "idempotency_key_hash": "b" * 64,
                "params": {"run_id": HUNT_RUN_ID, "kind": "manual", "fire_date": None, "reviewed_date": reviewed,
                           "window_from": started, "window_to": finished, "zone": "UTC", "plan_hash": "c" * 64,
                           "generation": 0},
                "item_states": {"finalize": "succeeded"},
            }
            registry["idempotency"]["b" * 64] = HUNT_JOB_ID
            await kv.put("jobs", "jobs", registry)
            store = HuntStore(kv)
            summary = {"run_id": HUNT_RUN_ID, "kind": "manual", "reviewed_date": reviewed, "fire_date": None,
                       "zone": "UTC", "state": "succeeded", "leads": 0, "new_leads": 0, "data_problems": 0,
                       "started_at": started, "finished_at": finished, "failure_code": None}
            core = {"schema": 1, **{k: v for k, v in summary.items() if k not in ("leads", "new_leads",
                                                                                  "data_problems")},
                    "window": {"from": started, "to": finished, "label": f"{reviewed} (UTC)"}, "owner": "",
                    "sources": [], "slots": [], "leads": [], "partial_flags": [], "trimmed": []}
            await store.write_report(HUNT_RUN_ID, core, {"run_id": HUNT_RUN_ID, "queries": [],
                                                          "random_review": None, "telemetry": []})
            await store.mutate("index", lambda _p, _r: {"rows": [summary]})

            def schedule(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
                payload.setdefault("state", "off")
                payload["manual_runs"] = {"day": now.date().isoformat(), "count": 1}
                return payload

            await store.mutate("schedule", schedule)
        finally:
            await engine.dispose()
        return {"reviewed_date": reviewed}

    def assert_hunt_report(self, boot: Boot) -> None:
        """This build lists the planted report and serves it."""
        status, page = boot.get("/api/hunts/reports")
        items = (page or {}).get("items") if isinstance(page, dict) else None
        check(status == 200 and isinstance(items, list), f"{boot.label}: /api/hunts/reports answered {status}")
        check(any(i.get("run_id") == HUNT_RUN_ID for i in items), f"{boot.label}: the planted report is not listed")
        status, report = boot.get(f"/api/hunts/reports/{HUNT_RUN_ID}")
        check(status == 200 and isinstance(report, dict) and report.get("state") == "succeeded",
              f"{boot.label}: the planted report answered {status}")

    def assert_hunt_plan(self, boot: Boot, *, history_days: int) -> None:
        status, schedule = boot.get("/api/hunts/schedule")
        check(status == 200 and isinstance(schedule, dict), f"{boot.label}: /api/hunts/schedule answered {status}")
        got = int((schedule.get("plan") or {}).get("history_days") or 0)
        check(got == history_days, f"{boot.label}: the plan's history is {got} days, expected {history_days}")
        check(schedule.get("state") in ("off", "paused"), f"{boot.label}: the review is {schedule.get('state')!r}")

    def assert_round20_return(self, boot: Boot) -> list[str]:
        """On release N again: the report as N wrote it, and the plan as N-1 left it."""
        kept = previous_defines(self.previous_backend, DEFINES_HUNTING, module="config.py") or (
            previous_keeps_unknown_preferences(self.previous_backend)
        )
        self.assert_hunt_report(boot)
        self.assert_hunt_plan(boot, history_days=HUNT_HISTORY_DAYS if kept else HUNT_HISTORY_DEFAULT)
        job = asyncio.run(self._stored("jobs", "jobs")) or {}
        row = ((job.get("jobs") or {}) if isinstance(job, dict) else {}).get(HUNT_JOB_ID)
        out = ["release-n again: the daily event review's report reads back"]
        if row is not None:
            check(row.get("kind") == "hunt_run", "release-n again: the hunt_run job row changed kind")
            out.append("release-n again: the hunt_run job row is kept")
        else:
            out.append("release-n again: N-1 rewrote the jobs registry without the hunt_run row it does not know")
        out.append(
            f"release-n again: the plan keeps its {HUNT_HISTORY_DAYS}-day history" if kept else
            "release-n again: N-1's preferences rewrite dropped the plan; it reads the default"
        )
        return out

    # ----- Round 21 (KGD): the Teams payload format ---------------------- #
    def plant_round21_kgd(self, boot: Boot) -> None:
        """On release N: the Teams channel through N's settings route, read back."""
        status, body = boot.put("/api/settings", {"notifications": {"channels": [teams_channel()]}})
        check(status == 200, f"release-n: the Teams channel write answered {status} {body}")
        self.assert_teams_channel(boot)

    def assert_teams_channel(self, boot: Boot) -> None:
        """The Teams channel as this build reads it: present, with its payload format."""
        status, settings = boot.get("/api/settings")
        check(status == 200 and isinstance(settings, dict), f"{boot.label}: /api/settings answered {status}")
        prefs = settings.get("prefs") or settings
        channels = ((prefs.get("notifications") or {}).get("channels") or []) if isinstance(prefs, dict) else []
        channel = next(
            (c for c in channels if isinstance(c, dict) and c.get("id") == TEAMS_CHANNEL_ID), None,
        )
        check(channel is not None, f"{boot.label}: the Teams channel is missing")
        assert channel is not None
        check(channel.get("type") == "teams", f"{boot.label}: the Teams channel reads type {channel.get('type')!r}")
        got = (channel.get("config") or {}).get("payload_format")
        check(
            got == TEAMS_PAYLOAD_FORMAT,
            f"{boot.label}: the Teams channel's payload_format reads {got!r}, expected {TEAMS_PAYLOAD_FORMAT!r}",
        )

    # ----- Round 21 (RBS D-27): selection facts and a pattern rule ------- #
    def plant_round21_rbs(self, boot: Boot) -> None:
        """On release N: the case with recorded selection facts, written directly (N's case
        repository); then ``runbooks.selection.min_score`` through N's settings route, and the
        pattern runbook created and published through N's runbook routes. N serves each back,
        and its match preview gives the case to the runbook."""
        self.round21 = asyncio.run(self._plant_round21_rbs())
        status, body = boot.put("/api/settings", {"runbooks": {"selection": {"min_score": SELECTION_MIN_SCORE}}})
        check(status == 200, f"release-n: the runbook selection write answered {status} {body}")
        status, base = boot.get(f"/api/runbooks/{PATTERN_RUNBOOK_BASE}")
        definition = ((base or {}).get("live") or {}).get("definition") if isinstance(base, dict) else None
        check(status == 200 and isinstance(definition, dict), f"release-n: the built-in {PATTERN_RUNBOOK_BASE} answered {status}")
        status, created = boot.post("/api/runbooks", {"definition": pattern_runbook_definition(definition)})
        check(status == 201 and isinstance(created, dict), f"release-n: the pattern runbook create answered {status} {created}")
        draft = created.get("draft") or {}
        status, published = boot.post(f"/api/runbooks/{PATTERN_RUNBOOK_ID}/publish", {
            "version": draft.get("version"), "expected_revision": created.get("revision"),
            "content_hash": draft.get("content_hash"),
        })
        check(status == 200 and isinstance(published, dict), f"release-n: the pattern runbook publish answered {status} {published}")
        live = published.get("live") or {}
        self.round21["version"] = live.get("version")
        self.round21["content_hash"] = live.get("content_hash")
        self.assert_selection_case(boot, kept=True)
        self.assert_pattern_runbook(boot, matches=True)
        self.assert_selection_block(boot, kept=True)

    async def _plant_round21_rbs(self) -> dict[str, Any]:
        _backend_on_path()
        from datetime import datetime, timezone  # noqa: PLC0415

        from app.models import Case  # noqa: PLC0415
        from app.stores.sql import build_async_engine  # noqa: PLC0415
        from app.stores.sql.repositories import SqlCaseRepository  # noqa: PLC0415

        case = Case.model_validate(selection_case_doc(datetime.now(timezone.utc).isoformat()))
        engine = build_async_engine(self.url)
        try:
            repository = SqlCaseRepository(engine)
            # Written as stored data, never announced on a bus (no process listens here).
            repository.publishes_case_events = False
            await repository.save(case)
        finally:
            await engine.dispose()
        facts = selection_fields(case.model_dump(mode="json"))
        check(facts is not None, "release-n: the selection case was written without its facts")
        return {"facts": facts}

    def assert_selection_case(self, boot: Boot, *, kept: bool, comment: bool = False) -> None:
        """This build reads the selection case: its facts as planted (``kept``), or, after a
        save by a release that does not define them, none; and its case selection read says
        whether the facts were recorded (the Console's "not recorded" line otherwise)."""
        status, case = boot.get(f"/api/cases/{SELECTION_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"{boot.label}: the selection case answered {status}")
        check(
            list(case.get("rule_ids") or []) == [SELECTION_RULE],
            f"{boot.label}: the selection case's rule changed ({case.get('rule_ids')})",
        )
        facts = selection_fields(case)
        if kept:
            check(facts == self.round21["facts"], f"{boot.label}: the selection facts read {facts}")
        else:
            check(facts is None, f"{boot.label}: the selection facts survived a save that drops them ({facts})")
        if comment:
            comments = [str(c.get("body") or "") for c in case.get("comments") or []]
            check(SELECTION_COMMENT in comments, f"{boot.label}: the previous release's save of the selection case is missing")
        status, read = boot.get(f"/api/cases/{SELECTION_CASE_ID}/runbooks/selection")
        check(status == 200 and isinstance(read, dict), f"{boot.label}: the case selection read answered {status}")
        check(
            read.get("facts_recorded") is kept,
            f"{boot.label}: the case selection read says facts_recorded {read.get('facts_recorded')!r}, expected {kept!r}",
        )
        check(
            bool(read.get("note")) is not kept,
            f"{boot.label}: the case selection read's not recorded line is {read.get('note')!r}",
        )

    def assert_pattern_runbook(self, boot: Boot, *, matches: bool) -> None:
        """This build serves the pattern runbook as N published it, its rule as written, and
        its match preview gives the selection case to it exactly when the build matches
        ``pattern:`` rules (``matches``); a build without the matcher compares the entry as a
        literal, which no rule value equals."""
        status, detail = boot.get(f"/api/runbooks/{PATTERN_RUNBOOK_ID}")
        check(status == 200 and isinstance(detail, dict), f"{boot.label}: the pattern runbook answered {status}")
        live = detail.get("live") or {}
        check(
            live.get("version") == self.round21["version"] and live.get("content_hash") == self.round21["content_hash"],
            f"{boot.label}: the pattern runbook's live version is not the one N published ({live.get('version')!r})",
        )
        rules = ((live.get("definition") or {}).get("applies_when") or {}).get("rule_ids")
        check(rules == [PATTERN_RULE], f"{boot.label}: the pattern runbook's rules read {rules!r}")
        status, preview = boot.post("/api/runbooks/match-preview", {"id": PATTERN_RUNBOOK_ID})
        check(status == 200 and isinstance(preview, dict), f"{boot.label}: the match preview answered {status} {preview}")
        gets = preview_case_ids(preview)
        if matches:
            check(SELECTION_CASE_ID in gets, f"{boot.label}: the pattern did not give the selection case the runbook ({gets})")
        else:
            check(
                SELECTION_CASE_ID not in gets,
                f"{boot.label}: a build without the pattern matcher gave the selection case the runbook",
            )

    def assert_selection_block(self, boot: Boot, *, kept: bool) -> None:
        """The operator's ``runbooks.selection`` choice as this build reads it: the changed
        ``min_score`` (``kept``) or its default, with the method still Rules."""
        status, settings = boot.get("/api/settings")
        check(status == 200 and isinstance(settings, dict), f"{boot.label}: /api/settings answered {status}")
        block = ((settings.get("prefs") or settings).get("runbooks") or {}).get("selection") or {}
        expected = SELECTION_MIN_SCORE if kept else SELECTION_MIN_SCORE_DEFAULT
        check(
            block.get("min_score") == expected and block.get("mode") == "rules",
            f"{boot.label}: runbooks.selection reads min_score {block.get('min_score')!r} and mode "
            f"{block.get('mode')!r}, expected {expected!r} and 'rules'",
        )

    def round21_rbs_on_previous(self, boot: Boot) -> None:
        """On release N-1: it reads the selection case and makes a full save of it (a
        comment), and reads the pattern runbook with its rule as written. Its match preview
        gives the case to the runbook only when it has the pattern matcher."""
        status, case = boot.get(f"/api/cases/{SELECTION_CASE_ID}")
        check(status == 200 and isinstance(case, dict), f"release-n-1: the selection case answered {status}")
        check(list(case.get("rule_ids") or []) == [SELECTION_RULE], "release-n-1: the selection case's rule changed")
        status, saved = boot.post(
            f"/api/cases/{SELECTION_CASE_ID}/comment", {"author": "rollback-lane", "body": SELECTION_COMMENT},
        )
        check(status == 200, f"release-n-1: the comment on the selection case answered {status} {saved}")
        self.assert_pattern_runbook(boot, matches=previous_matches_patterns(self.previous_backend))

    def assert_round21_rbs_return(self, boot: Boot) -> list[str]:
        """On release N again, after N-1's save and preferences rewrite: the case's facts
        (kept when N-1 defines them), the pattern runbook matching again, and the selection
        block (kept when N-1 defines it or keeps unknown preference keys). Returns the result
        lines."""
        keeps_facts = previous_defines(self.previous_backend, DEFINES_SELECTION_FACTS)
        keeps_block = previous_defines(
            self.previous_backend, DEFINES_RUNBOOK_SELECTION, module="config.py",
        ) or previous_keeps_unknown_preferences(self.previous_backend)
        literal = not previous_matches_patterns(self.previous_backend)
        self.assert_selection_case(boot, kept=keeps_facts, comment=True)
        self.assert_pattern_runbook(boot, matches=True)
        self.assert_selection_block(boot, kept=keeps_block)
        return [
            "release-n again: the selection case kept its recorded facts through N-1's save" if keeps_facts
            else "release-n again: N-1's save dropped the case's selection facts; its selection read says not recorded",
            "release-n again: the pattern rule reads back as written and gives the case the runbook again"
            + (" (N-1 compared it as a literal)" if literal else ""),
            "release-n again: runbooks.selection kept the operator's min_score" if keeps_block
            else "release-n again: N-1's preferences rewrite reset runbooks.selection to its defaults",
        ]

    # ----- the phases -------------------------------------------------- #
    def phase_n(self) -> None:
        boot = self.boot("release-n", BACKEND, sys.executable)
        self.assert_healthy(boot)
        status, body = boot.put("/api/settings", {"runbooks": dict(RUNBOOK_CHOICES)})
        check(status == 200, f"release-n: settings write answered {status} {body}")
        status, job = boot.post("/api/jobs", audit_export_body(f"rollback-lane-{uuid.uuid4().hex}"))
        check(status in (200, 201, 202), f"release-n: audit export submit answered {status} {job}")
        job_id = str(job.get("job_id") or "")
        deadline = time.monotonic() + JOB_TIMEOUT_S
        state = ""
        while time.monotonic() < deadline:
            status, detail = boot.get(f"/api/jobs/{job_id}")
            state = str((detail or {}).get("status") or "") if status == 200 else ""
            if state in ("succeeded", "partial", "failed", "cancelled"):
                break
            time.sleep(0.5)
        check(state == "succeeded", f"release-n: the audit export ended {state or 'unfinished'}")
        documents = self.runbook_documents(boot)
        check(
            bool(documents) and all(str(d["document_id"]).startswith("runbook-library:") for d in documents),
            "release-n: the runbook corpus is not the migrated runbook-library corpus",
        )
        self.assert_runbook_choices(boot)
        self.plant_review_case(boot)
        self.plant_round16(boot)
        self.plant_round17(boot)
        self.plant_round19(boot)
        self.plant_round20(boot)
        self.plant_round21_kgd(boot)
        self.plant_round21_rbs(boot)
        self.stop(boot)
        self.results.append("release-n: wrote an audit export, the migrated corpus and runbook settings")
        self.results.append("release-n: recorded an auto-close review and a screenshot on an agent-closed case")
        self.results.append(
            "release-n: wrote a case with recorded risk inputs, its rated ledger row, "
            "a locked account and a What's new marker"
        )
        self.results.append(
            "release-n: raised the investigator guidance limit and published a runbook over the default"
        )
        self.results.append(
            "release-n: wrote an event activity case counting more members than it keeps, changed "
            "events_routing and stored a source test report"
        )
        self.results.append("release-n: saved a daily event review plan and wrote a report and its hunt_run job row")
        self.results.append("release-n: saved a Teams channel with the Adaptive Card payload format")
        self.results.append(
            "release-n: wrote a case with recorded selection facts, published a runbook with a pattern "
            "rule and changed runbooks.selection"
        )

    def phase_previous(self) -> None:
        boot = self.boot("release-n-1", self.previous_backend, self.previous_python)
        self.assert_healthy(boot)
        status, _jobs = boot.get("/api/jobs")
        check(status == 200, f"release-n-1: /api/jobs answered {status}")
        documents = self.runbook_documents(boot)
        check(bool(documents), "release-n-1: the corpus holds no runbook documents")
        self.assert_no_reembedding(boot, documents)
        self.assert_healthy(boot)
        self.assert_runbook_choices(boot)
        # A full save of the reviewed case by a build that does not know the grade's
        # Round 15 fields (SPEC §3.7): it keeps the history, not the unknown fields.
        status, saved = boot.post(
            f"/api/cases/{REVIEW_CASE_ID}/comment",
            {"author": "rollback-lane", "body": "Saved again by the previous release."},
        )
        check(status == 200, f"release-n-1: the comment on the review case answered {status} {saved}")
        # The Round 16 plants (SPEC §3.7): read each, then rewrite what N-1 can write.
        self.round16_on_previous(boot)
        # The Round 17 plant: N-1 reads the long runbook and the settings.
        self.round17_on_previous(boot)
        # The Round 19 plants (REL-D16): N-1 reads the event activity case and saves it.
        self.round19_on_previous(boot)
        # The Round 21 KGD plant: N-1 reads the Teams channel with its payload format.
        self.assert_teams_channel(boot)
        # The Round 21 RBS plants (D-27): N-1 saves the selection case and reads the pattern runbook.
        self.round21_rbs_on_previous(boot)
        self.stop(boot)
        self.results.append("release-n-1: healthy on release N data; corpus served; settings intact")
        self.results.append("release-n-1: made a full save of the reviewed case")
        self.results.append(
            "release-n-1: read the risk case, its spend, the locked account and the marker; "
            "rewrote the case, the account and the preferences"
        )
        self.results.append("release-n-1: read the long runbook as N published it, and the settings")
        self.results.append("release-n-1: read the event activity case and made a full save of it")
        self.results.append("release-n-1: read the Teams channel with its payload format")
        self.results.append("release-n-1: made a full save of the selection case and read the pattern runbook")

    def phase_return(self) -> None:
        boot = self.boot("release-n-again", BACKEND, sys.executable)
        self.assert_healthy(boot)
        self.assert_runbook_choices(boot)
        case = self.review_case(boot)
        comments = [str(c.get("body") or "") for c in case.get("comments") or []]
        check(
            "Saved again by the previous release." in comments,
            "release-n again: the previous release's save of the review case is missing",
        )
        self.assert_review_grade_excluded(boot)
        self.assert_screenshot_served(boot)
        round16 = self.assert_round16_return(boot)
        round17 = self.assert_round17_return(boot)
        round19 = self.assert_round19_return(boot)
        round20 = self.assert_round20_return(boot)
        self.assert_teams_channel(boot)
        round21 = self.assert_round21_rbs_return(boot)
        self.stop(boot)
        self.results.append("release-n again: the runbook settings survived the round trip")
        self.results.append(review_marker_note(case))
        self.results.append("release-n again: the review grade stays excluded; the screenshot lists and serves")
        self.results.extend(round16)
        self.results.extend(round17)
        self.results.extend(round19)
        self.results.extend(round20)
        self.results.append("release-n again: the Teams channel keeps payload_format adaptive_card")
        self.results.extend(round21)

    # ----- synthetic future data (forward_contract) -------------------- #
    async def _plant_future(self) -> dict[str, Any]:
        _backend_on_path()
        from app.config import Preferences  # noqa: PLC0415
        from app.llm.providers import _hash_embed  # noqa: PLC0415
        from app.stores.rag_corpus_migration import encode_marker  # noqa: PLC0415
        from app.stores.sql import SqlKVStore, SqlVectorStore, build_async_engine  # noqa: PLC0415
        from app.tools.vectorstore import StoredChunk  # noqa: PLC0415

        engine = build_async_engine(self.url)
        try:
            kv = SqlKVStore(engine)
            registry = await kv.get("jobs", "jobs") or {"jobs": {}, "idempotency": {}, "factory_fence": ""}
            record = {
                "job_id": "job-rollback-lane-future",
                "kind": FUTURE_KIND,
                "actor": "",
                "actor_generation": "",
                "created_at": "2030-01-01T00:00:00+00:00",
                "finished_at": "2030-01-01T00:00:01+00:00",
                "status": "succeeded",
                "request_fingerprint": "f" * 64,
                "idempotency_key_hash": "e" * 64,
                "params": {"future": True},
                "a_field_only_a_future_build_has": [1, 2],
            }
            registry["jobs"][record["job_id"]] = record
            registry["idempotency"][record["idempotency_key_hash"]] = record["job_id"]
            await kv.put("jobs", "jobs", registry)
            prefs = await kv.get("config", "preferences") or {}
            prefs[FUTURE_SECTION] = {"enabled": True}
            prefs.setdefault("runbooks", {})[FUTURE_RUNBOOK_KEY] = "on"
            await kv.put("config", "preferences", prefs)
            await kv.put("rag_corpus_migration", "runbook", encode_marker({
                "contract": 1, "source": "runbook", "scheme": FUTURE_SCHEME,
                "replaced": ["runbook-library:", "runbook:", "seed:runbook"],
            }))
            store = SqlVectorStore(engine)
            for document in await store.list_documents():
                if document.get("source") == "runbook":
                    await store.delete_document(str(document["document_id"]))
            model = Preferences().model_for("embedding").model
            await store.add([
                StoredChunk(
                    text=f"future runbook passage {index}", source="runbook",
                    metadata={"document_id": f"{FUTURE_SCHEME}doc-{index // 4}"},
                    embedding=_hash_embed(f"future runbook passage {index}"),
                    embedding_model=model, dim=256,
                    doc_id=f"{FUTURE_SCHEME}doc-{index // 4}:{index % 4}",
                )
                for index in range(FUTURE_CHUNKS)
            ])
            return record
        finally:
            await engine.dispose()

    async def _stored(self, namespace: str, key: str) -> Any:
        _backend_on_path()
        from app.stores.sql import SqlKVStore, build_async_engine  # noqa: PLC0415

        engine = build_async_engine(self.url)
        try:
            return await SqlKVStore(engine).get(namespace, key)
        finally:
            await engine.dispose()

    def assert_future_preserved(self, record: dict[str, Any]) -> None:
        registry = asyncio.run(self._stored("jobs", "jobs")) or {}
        kept = (registry.get("jobs") or {}).get(record["job_id"])
        check(
            json.dumps(kept, sort_keys=True) == json.dumps(record, sort_keys=True),
            "release-n-1: the future job record was not preserved byte-stable",
        )
        prefs = asyncio.run(self._stored("config", "preferences")) or {}
        check(prefs.get(FUTURE_SECTION) == {"enabled": True}, "release-n-1: a future preference section was dropped")
        check(
            (prefs.get("runbooks") or {}).get(FUTURE_RUNBOOK_KEY) == "on",
            "release-n-1: a future runbook preference was dropped",
        )
        self.results.append("release-n-1: synthetic future data tolerated and preserved")

    # ----- the run ----------------------------------------------------- #
    def run(self) -> int:
        previous = self.args.previous_backend or self.pin.previous_release
        print(f"rollback lane: N-1 = {previous}; work = {self.work}")
        try:
            self.materialise_previous()
        except (OSError, subprocess.CalledProcessError) as exc:
            print(f"rollback lane FAILED: the previous release could not be prepared: {exc}", file=sys.stderr)
            return 1
        self.create_database()
        try:
            self.phase_n()
            future = asyncio.run(self._plant_future()) if self.pin.forward_contract else None
            self.phase_previous()
            if future is not None:
                self.assert_future_preserved(future)
            self.phase_return()
            for boot in self.boots:
                counts = scan_log(boot.log_path.read_text(encoding="utf-8", errors="replace"))
                check(counts["refused"] == 0, f"{boot.label}: a RAG projection was refused")
                check(counts["safe_stop"] == 0, f"{boot.label}: safe-stop in the log")
        except Exception as exc:  # noqa: BLE001 - every failure prints the boot logs
            print(f"rollback lane FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)
            for boot in self.boots:
                if boot.process.poll() is None:
                    boot.process.kill()
                    boot.process.wait()
                print(f"----- {boot.log_path.name} -----", file=sys.stderr)
                print(boot.log_path.read_text(encoding="utf-8", errors="replace")[-20000:], file=sys.stderr)
            return 1
        finally:
            for boot in self.boots:
                if boot.process.poll() is None:
                    boot.process.kill()
                    boot.process.wait()
                if not boot.log_handle.closed:
                    boot.log_handle.close()
            if not self.args.keep_database:
                self.drop_database()
        for line in self.results:
            print(f"  ok  {line}")
        print("rollback lane passed")
        return 0


def plan_scenarios(
    args: argparse.Namespace, pin: Pin
) -> list[tuple[str, argparse.Namespace, Pin]]:
    """The scenarios one run executes: ``(name, args, pin)``. A rehearsal flag runs
    just that rehearsal; otherwise the pinned scenario and the self-forward one (this
    checkout as N-1 on synthetic future data), unless ``--pinned-only``. Each
    scenario gets its own work directory under ``--work-dir`` when one is given."""

    def scoped(name: str, **changes: Any) -> argparse.Namespace:
        values = dict(vars(args))
        if args.work_dir:
            values["work_dir"] = str(Path(args.work_dir) / name)
        values.update(changes)
        return argparse.Namespace(**values)

    if args.previous_backend or args.previous_release:
        return [("rehearsal", args, pin)]
    if args.pinned_only:
        return [("pinned", args, pin)]
    return [
        ("pinned", scoped("pinned"), pin),
        (
            "self-forward",
            scoped("self-forward", previous_backend=str(BACKEND)),
            Pin(previous_release=pin.previous_release, forward_contract=True),
        ),
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--database-url",
        default=os.environ.get("POSTGRES_TEST_DB_URL", ""),
        help="an admin PostgreSQL URL (postgresql+asyncpg://...) used only to create "
             "and drop a scratch database (default: POSTGRES_TEST_DB_URL)",
    )
    parser.add_argument("--work-dir", help="where the previous release and the boot logs go")
    parser.add_argument("--previous-python", help="the interpreter for the previous release")
    parser.add_argument("--keep-database", action="store_true", help="keep the scratch database")
    parser.add_argument(
        "--previous-release",
        help="boot this commit as N-1 instead of the pinned one (a rehearsal; the CI "
             "lane always uses the pin)",
    )
    parser.add_argument(
        "--previous-backend",
        help="boot this backend directory as N-1 instead of a commit (a rehearsal)",
    )
    parser.add_argument(
        "--forward-contract", action="store_true",
        help="plant and check the synthetic future data even if the pin says false",
    )
    parser.add_argument(
        "--pinned-only", action="store_true",
        help="skip the self-forward scenario (this checkout as N-1 on synthetic future "
             "data); the CI lane runs both",
    )
    args = parser.parse_args(argv)
    if not str(args.database_url).startswith("postgresql"):
        parser.error("--database-url (or POSTGRES_TEST_DB_URL) must name a PostgreSQL server")
    pin = load_pin()
    if args.previous_release:
        if not re.fullmatch(r"[0-9a-f]{40}", args.previous_release):
            parser.error("--previous-release must be a full 40-character commit id")
        pin = Pin(previous_release=args.previous_release, forward_contract=pin.forward_contract)
    if args.forward_contract:
        pin = Pin(previous_release=pin.previous_release, forward_contract=True)
    failed: list[str] = []
    for name, scenario_args, scenario_pin in plan_scenarios(args, pin):
        print(f"rollback lane scenario: {name}")
        if Lane(scenario_args, scenario_pin).run() != 0:
            failed.append(name)
    if failed:
        print(f"rollback lane FAILED in: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
