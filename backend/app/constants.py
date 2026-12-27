"""Stable constants and enums shared across the suite.

Keeping these in one place means the data contracts (Section 7 of the spec) and
the policy boundaries (Section 6.4) are defined exactly once.
"""

from __future__ import annotations

from enum import Enum
from typing import Literal, get_args

# --------------------------------------------------------------------------- #
# Elasticsearch indices OWNED by the backend (Section 7).
# These are write targets that use the management credential, NEVER the
# read-only agent key. Date-suffixed indices are written through a write alias
# created from the index template.
# --------------------------------------------------------------------------- #
CASES_INDEX = "tlsoc-agent-cases"
AUDIT_INDEX = "tlsoc-agent-audit"
USAGE_INDEX = "tlsoc-agent-usage"
# Non-secret, UI-editable preferences (Section 5/8.5) and the durable cursor
# (Section 6.1) live in single-doc bookkeeping indices.
CONFIG_INDEX = "tlsoc-agent-config"
CURSOR_INDEX = "tlsoc-agent-cursor"

# Write aliases (rollover-friendly). The template maps `<index>-*`; the backend
# writes through `<index>-000001` behind the `<index>` alias on first boot.
CASES_WRITE_ALIAS = CASES_INDEX
AUDIT_WRITE_ALIAS = AUDIT_INDEX
USAGE_WRITE_ALIAS = USAGE_INDEX

# Read patterns for queries/dashboards.
CASES_READ_PATTERN = f"{CASES_INDEX}-*"
AUDIT_READ_PATTERN = f"{AUDIT_INDEX}-*"
USAGE_READ_PATTERN = f"{USAGE_INDEX}-*"

# Singleton doc ids for the single-doc bookkeeping indices.
CONFIG_DOC_ID = "preferences"
CURSOR_DOC_ID = "primary"

# Operator MEMORY (durable facts the agents remember). Backend-agnostic: stored
# as a single KV document (one JSON list of entries) under this namespace/key, so
# it needs NO new ES index / SQL table / migration. The ES backend stores it as a
# doc in the existing CONFIG_INDEX; the SQL backend uses the shared KV table.
MEMORY_NS = "memory"
MEMORY_KEY = "entries"
MEMORY_DOC_ID = "memory"      # ES doc id within CONFIG_INDEX

# Operator-managed RUNBOOK Markdown. Bundled runbooks remain packaged under
# ``app/runbooks``; additions created in the Console are persisted in the shared
# backend-agnostic KV store so they survive container/image upgrades without a new
# index, table, or migration. The stored document is a bounded id -> Markdown map.
RUNBOOKS_NS = "runbooks"
RUNBOOKS_KEY = "documents"

# Operator-managed PLAYBOOK Markdown. Packaged procedures stay immutable files;
# Console-authored procedures live in this backend-agnostic KV document so image
# replacement/container recreation cannot silently discard them. The exact wire
# namespace is new application-owned state (no new ES index / SQL migration).
PLAYBOOKS_NS = "playbooks"
PLAYBOOKS_KEY = "documents"

# Agent-DRAFTED proposals awaiting human approval (HITL). Stored exactly like the
# operator MEMORY set — one KV document (a single JSON list) under this namespace/
# key — so it needs NO new ES index / SQL table / migration. The ES backend stores
# it as a doc in the existing CONFIG_INDEX; the SQL backend uses the shared KV table.
PROPOSALS_NS = "proposals"
PROPOSALS_KEY = "entries"
PROPOSALS_DOC_ID = "proposals"   # ES doc id within CONFIG_INDEX

# Multi-USER store (Wave 1: real users for login + RBAC). Stored exactly like the
# operator MEMORY / agent PROPOSAL sets — ONE KV document (a single JSON list) under
# this namespace/key — so it needs NO new ES index / SQL table / migration. The ES
# backend stores it as a doc in the existing CONFIG_INDEX; the SQL backend uses the
# shared KV table.
USERS_NS = "users"
USERS_KEY = "entries"
USERS_DOC_ID = "users"   # ES doc id within CONFIG_INDEX

# Session registry (Wave 3: sessions & access policy — login/idle/absolute TTL +
# revocation + per-session metadata). Stored exactly like the operator MEMORY /
# agent PROPOSAL / multi-USER sets — ONE KV document (a single JSON list of session
# rows) under this namespace/key — so it needs NO new ES index / SQL table /
# migration. The ES backend stores it as a doc in the existing CONFIG_INDEX; the
# SQL backend uses the shared KV table. The JWT signature stays the root of trust;
# this registry only ADDS revocation + idle/absolute expiry + per-session metadata
# on top of a validly-signed access token.
SESSIONS_NS = "sessions"
SESSIONS_KEY = "entries"
SESSIONS_DOC_ID = "sessions"   # ES doc id within CONFIG_INDEX

# Per-USER personal preferences (Wave 7: pervasive customization — saved views,
# table column state, theme mode, last-used list state, pinned default views, a
# misc prefs bag). Stored exactly like the operator MEMORY / agent PROPOSAL /
# multi-USER / SESSION sets — ONE KV document (a single JSON object keyed by
# user_id) under this namespace/key — so it needs NO new ES index / SQL table /
# migration. The ES backend stores it as a doc in the existing CONFIG_INDEX; the
# SQL backend uses the shared KV table. The ``default`` bucket is used as the
# user_id when auth is OFF, so the no-auth profile still has personal prefs.
USER_PREFS_NS = "user_prefs"
USER_PREFS_KEY = "buckets"
USER_PREFS_DOC_ID = "user_prefs"   # ES doc id within CONFIG_INDEX
# The bucket key used when there is no authenticated principal (auth OFF).
USER_PREFS_DEFAULT_BUCKET = "default"

# Per-USER Workspace chat history.  This is intentionally separate from the
# per-case collaboration thread: Workspace conversations are owned by one
# principal, while case chat remains attached to the case thread. Each principal
# uses a hashed KV partition; the legacy root id now holds the partition registry
# and supports lazy migration from the former shared document. No new index/table
# migration is required on either ES or SQL.
CHAT_CONVERSATIONS_NS = "chat_conversations"
CHAT_CONVERSATIONS_KEY = "conversations"
CHAT_CONVERSATIONS_DOC_ID = "chat_conversations"

# --------------------------------------------------------------------------- #
# Round 3 KV-store namespaces (collaboration / notifications / RBAC / pricing /
# shift-handoff). Every one follows the SAME single-KV-document pattern as the
# Wave-1..7 namespaces above (MEMORY / PROPOSALS / USERS / SESSIONS / USER_PREFS):
# one JSON document under ``<NS>/<KEY>`` so each needs NO new ES index / SQL table /
# migration. The ES backend stores each as a doc in the existing CONFIG_INDEX; the
# SQL backend uses the shared KV table. Later waves OWN the store classes over these.
# --------------------------------------------------------------------------- #
# Per-case threaded discussion (CaseMessage list). Keyed per case so a hot case
# thread doesn't bloat one global doc — the store keys by case_id within the NS.
CASE_THREAD_NS = "case_thread"
CASE_THREAD_KEY = "threads"
CASE_THREAD_DOC_ID = "case_thread"      # ES doc id within CONFIG_INDEX

# Per-case activity timeline (CaseActivity list) — append-only audit of human/ai
# collaboration events surfaced beside the thread.
CASE_ACTIVITY_NS = "case_activity"
CASE_ACTIVITY_KEY = "activity"
CASE_ACTIVITY_DOC_ID = "case_activity"  # ES doc id within CONFIG_INDEX

# Per-case checklist / tasks (CaseTask list).
CASE_TASKS_NS = "case_tasks"
CASE_TASKS_KEY = "tasks"
CASE_TASKS_DOC_ID = "case_tasks"        # ES doc id within CONFIG_INDEX

# Per-user in-app notification inbox (InAppNotification list), keyed by recipient.
INBOX_NS = "inbox"
INBOX_KEY = "items"
INBOX_DOC_ID = "inbox"                  # ES doc id within CONFIG_INDEX

# Per-user notification preferences (NotificationPref), keyed by user.
NOTIF_PREFS_NS = "notif_prefs"
NOTIF_PREFS_KEY = "prefs"
NOTIF_PREFS_DOC_ID = "notif_prefs"      # ES doc id within CONFIG_INDEX

# Operator-defined custom RBAC roles (CustomRole list). NOTE: custom roles ALSO
# ride on ``Preferences.rbac.custom_roles`` (config tier); this KV namespace is
# reserved for any out-of-band/admin-managed role set a later wave may want to keep
# off the Preferences doc. Wave 1 of Round 3 resolves the effective matrix.
CUSTOM_ROLES_NS = "custom_roles"
CUSTOM_ROLES_KEY = "roles"
CUSTOM_ROLES_DOC_ID = "custom_roles"    # ES doc id within CONFIG_INDEX

# Operator price overrides for the LLM cost ledger (model -> per-token override),
# layered ON TOP OF the built-in pricing catalog (PRICE OVERLAY).
PRICE_OVERLAY_NS = "price_overlay"
PRICE_OVERLAY_KEY = "overlay"
PRICE_OVERLAY_DOC_ID = "price_overlay"  # ES doc id within CONFIG_INDEX

# Shift handoff / standup attention-queue acknowledgements (ShiftAck +
# ActionItem lists) — the running standup handoff log.
SHIFT_HANDOFF_NS = "shift_handoff"
SHIFT_HANDOFF_KEY = "handoff"
SHIFT_HANDOFF_DOC_ID = "shift_handoff"  # ES doc id within CONFIG_INDEX

# --------------------------------------------------------------------------- #
# Round 4 KV-store namespaces (campaign clustering / anomaly baseline sketches /
# batch-inference jobs / threshold tuning). Every one follows the SAME single-KV-
# document pattern as the Wave-1..7 + Round-3 namespaces above: one JSON document
# under ``<NS>/<KEY>`` so each needs NO new ES index / SQL table / migration. The ES
# backend stores each as a doc in the existing CONFIG_INDEX; the SQL backend uses the
# shared KV table. Later waves OWN the store classes over these.
# --------------------------------------------------------------------------- #
# Cross-case CAMPAIGN clustering (Campaign list) — related cases grouped by shared
# entities/MITRE into a running campaign.
CAMPAIGNS_NS = "campaigns"
CAMPAIGNS_KEY = "campaigns"
CAMPAIGNS_DOC_ID = "campaigns"          # ES doc id within CONFIG_INDEX

# Anomaly-detection BASELINE sketch state (BaselineState per keyed series) — the
# compact Welford/EWMA/t-digest sketches the detection engine warms over time.
BASELINE_NS = "baseline"
BASELINE_KEY = "baseline"
BASELINE_DOC_ID = "baseline"            # ES doc id within CONFIG_INDEX

# BATCH-inference jobs (BatchJob list) — submitted/polling/retrieving provider batch
# jobs (Anthropic/OpenAI batch APIs) awaiting async result retrieval.
BATCH_JOBS_NS = "batch_jobs"
BATCH_JOBS_KEY = "jobs"
BATCH_JOBS_DOC_ID = "batch_jobs"        # ES doc id within CONFIG_INDEX

# Durable operator jobs (server-owned long operations).  The complete registry is
# one strict-CAS document in the existing state-backend KV, so this introduces no
# Elasticsearch index, SQL table, or migration.
JOBS_NS = "jobs"
JOBS_KEY = "jobs"
JOBS_DOC_ID = "jobs"                    # ES doc id within CONFIG_INDEX

# Frozen investigation fixtures for the replay harness: one bounded CATALOG document
# plus a FIXED-SIZE ring of body slots, over the SAME shared KV every other Round-3/4
# store uses — no new Elasticsearch index, SQL table, or migration.  A fixed slot ring
# rather than one key per fixture because :class:`app.stores.base.KVStore` has no delete
# primitive: per-fixture keys would leave an unbounded tail of tombstones, while slot
# ``seq % ring_size`` is simply overwritten.  The ES adapter composes ``<ns>:<key>`` doc
# ids for both, so no per-document id mapping is required.
REPLAY_FIXTURES_NS = "replay_fixtures"
REPLAY_FIXTURES_KEY = "catalog"
REPLAY_FIXTURE_SLOT_PREFIX = "slot-"    # body key = f"{PREFIX}{index:04d}"

# Threshold TUNING state (per-rule tuning suggestions + counters) — the nightly
# auto-tuner's proposed threshold adjustments awaiting apply/shadow-eval.
TUNING_NS = "tuning"
TUNING_KEY = "tuning"
TUNING_DOC_ID = "tuning"                # ES doc id within CONFIG_INDEX

# --------------------------------------------------------------------------- #
# Round 5 KV-store namespace (custom DASHBOARDS). Follows the SAME single-KV-
# document pattern as every namespace above: one JSON document under ``<NS>/<KEY>``
# whose value is ``{"dashboards": {"<user_id>": {"<dash_id>": <DashboardLayout>}}}``
# so it needs NO new ES index / SQL table / migration. Per-user keyed (like the
# INBOX / USER_PREFS namespaces): a user's custom dashboards live under their
# normalised user_id bucket ('default' when auth is OFF). ADVISORY presentation
# state only — never feeds ``case_manager.decide()`` (#3); every dashboard/widget
# name is PLAIN data the UI render-escapes (#9).
# --------------------------------------------------------------------------- #
DASHBOARDS_NS = "dashboards"
DASHBOARDS_KEY = "dashboards"
DASHBOARDS_DOC_ID = "dashboards"        # ES doc id within CONFIG_INDEX

# --------------------------------------------------------------------------- #
# Round 7 KV-store namespace (durable NOISE-REDUCTION counters). Mirrors the same
# single-KV-document pattern as BASELINE_NS above: one JSON document under
# ``<NS>/<KEY>`` (the ES backend stores it in CONFIG_INDEX, the SQL backend in the
# shared KV table) so it needs NO new ES index / SQL table / migration. Holds the
# durable raw-alert-by-severity ingest counters ("total alerts by severity → what
# the AI reduced it to") that back the Noise-Reduction funnel. Counters are advisory
# presentation state only — they NEVER feed ``case_manager.decide()`` (#3) and the
# increments are fail-open so they never slow or break the poll/ingest path.
# --------------------------------------------------------------------------- #
NOISE_NS = "noise_counters"
NOISE_KEY = "noise_counters"
NOISE_DOC_ID = "noise_counters"         # ES doc id within CONFIG_INDEX

# --------------------------------------------------------------------------- #
# RAG CORPUS HEALTH — the durable record of the last knowledge projection.
# --------------------------------------------------------------------------- #
# Same single-KV-document pattern as NOISE_NS above: no new ES index, SQL table or
# migration. ``RagService.last_projection`` is IN-PROCESS only, so the evidence of a
# corpus collapse died with the container both times it happened in production — and
# a restart is exactly what an operator does when they notice something is wrong.
# This document persists the last projection outcome and the last REFUSAL so the
# condition survives that restart and can be reported on a health surface.
# Advisory observability only: never read by ``case_manager.decide()`` (#3), and
# every read/write is fail-open so a store glitch can never break seeding.
RAG_HEALTH_NS = "rag_health"
RAG_HEALTH_KEY = "rag_health"
RAG_HEALTH_DOC_ID = "rag_health"        # ES doc id within CONFIG_INDEX

# Intentional RAG corpus migrations (``stores.rag_corpus_migration``): one KV document
# per knowledge source, keyed by the source name, naming the document-id scheme a
# build projects and the schemes it replaced on purpose. The projection guard reads
# it so a deliberate source replacement, in either direction of an upgrade or a
# rollback, is never mistaken for corpus loss. Same zero-migration KV pattern.
RAG_CORPUS_MIGRATION_NS = "rag_corpus_migration"

# --------------------------------------------------------------------------- #
# Operator-added CUSTOM MODELS (self-hosted / LiteLLM / vLLM / Ollama — any
# OpenAI-compatible endpoint) registered at RUNTIME from the UI, so a local model
# can be added with no rebuild. Same single-KV-document pattern as PRICE_OVERLAY_NS
# above: one JSON document under ``<NS>/<KEY>`` (the ES backend stores it in
# CONFIG_INDEX, the SQL backend in the shared KV table) so it needs NO new ES index /
# SQL table / migration. The value is ``{"models": {"<id>": {label, base_url,
# provider, context_window, input_per_million, output_per_million}}}`` — all
# NON-SECRET config data the UI render-escapes (#9/#10); the optional endpoint API
# key lives in the SECRET tier (``Secrets.litellm_api_key``), NEVER here. Advisory to
# the model catalog + the LLM cost LEDGER only — it NEVER feeds
# ``case_manager.decide()`` (#3).
# --------------------------------------------------------------------------- #
CUSTOM_MODELS_NS = "custom_models"
CUSTOM_MODELS_KEY = "models"
CUSTOM_MODELS_DOC_ID = "custom_models"  # ES doc id within CONFIG_INDEX

# --------------------------------------------------------------------------- #
# Chat REPORTS (chat revamp SPEC §9.1). Per-user report documents built from
# Workspace chat answers. Same zero-migration KV pattern as every namespace above,
# but ONE document per report plus ONE small per-user index document, so opening a
# report never loads another user's (or another report's) items. With the ES
# backend each (namespace, key) is the CONFIG_INDEX doc ``reports:<key>``; the
# store composes ``key = "<user-hash>:<report-id>"`` for a report and
# ``"<user-hash>:<REPORTS_INDEX_KEY>"`` for the index, so the ES doc id reads
# ``reports:<user-hash>:<report-id>`` exactly as the spec names it. Raw usernames
# never appear in a key (the hash is the chat-history partition hash). Report
# content is presentation data only: it never feeds ``case_manager.decide()`` (#3).
# --------------------------------------------------------------------------- #
REPORTS_NS = "reports"
REPORTS_INDEX_KEY = "index"
REPORT_ID_PREFIX = "rpt-"
REPORT_ITEM_ID_PREFIX = "rpti-"
MAX_REPORTS_PER_USER = 100
MAX_REPORT_ITEMS = 60  # Round 12 (SPEC D11): monthly/executive reports from chat
MAX_REPORT_DOC_BYTES = 512_000
MAX_REPORT_TITLE_CHARS = 120
MAX_REPORT_NOTE_CHARS = 500
MAX_REPORT_SUMMARY_CHARS = 1_200
MAX_REPORT_NEXT_STEPS = 5

# --------------------------------------------------------------------------- #
# Round 14 RUNBOOKS (SPEC §4.10.6). The one runbook feature replaces the two legacy
# procedure stores (``PLAYBOOKS_NS`` and ``RUNBOOKS_NS`` above, which stay readable
# for one release). Both namespaces use the shared KV store, so there is no new ES
# index, SQL table or migration (#12). On Elasticsearch every document holds one
# opaque canonical-JSON string under a fixed ``runbook_``-prefixed field (the
# reports-store rule), so runbook text never grows the shared mapping.
#
# * ``runbook_library``: ``index`` (the bounded list of runbook summaries),
#   ``rb:<id>`` (every version of one operator runbook) and ``migration`` (the
#   one-shot marker of §4.10.17). Built-in runbooks are package data, never stored.
# * ``runbook_runs``: ``case:<case_id>`` (every run on one case, with live step
#   progress) and ``ledger:<yyyy-mm>`` (one compact row per run, written only on
#   run-level transitions, keyed on the UTC month the run started).
#
# Runbooks and runs are human workflow: neither ever feeds ``case_manager.decide()``
# or ``AutoClosePolicy`` (#3), and automatic closes never read run state.
# --------------------------------------------------------------------------- #
RUNBOOK_LIBRARY_NS = "runbook_library"
RUNBOOK_LIBRARY_INDEX_KEY = "index"
RUNBOOK_LIBRARY_MIGRATION_KEY = "migration"
RUNBOOK_LIBRARY_DOC_KEY_PREFIX = "rb:"
RUNBOOK_RUNS_NS = "runbook_runs"
RUNBOOK_RUNS_CASE_KEY_PREFIX = "case:"
RUNBOOK_RUNS_LEDGER_KEY_PREFIX = "ledger:"
#: Round 17: the compact progress summary written beside each case's run document, so
#: the queue's progress read never loads a whole (up to 10 MiB) run document.
RUNBOOK_RUNS_PROGRESS_KEY_PREFIX = "progress:"

# Audit actors written by the Round 14 runbook feature (SPEC §4.10.9, §4.10.17). The
# selector writes the investigator's ``DECISION`` row naming the winning runbook (the
# successor of the legacy ``playbook_selector`` actor, which stays readable forever);
# the migration writes one ``runbook.migrated`` row per converted legacy document as
# a system actor.
RUNBOOK_SELECTOR_ACTOR = "runbook_selector"
RUNBOOK_MIGRATION_ACTOR = "runbook_migration"

# --------------------------------------------------------------------------- #
# Round 17 RUNBOOK TRIALS. A trial runs a version that is in review in a separate
# investigation beside the normal one, on the same new cases, and compares what
# Agentic SOC would do; people then choose to publish it. One new KV namespace, no new
# index, table or migration (#12); every document holds one opaque canonical-JSON
# string under a fixed ``runbook_trial_``-prefixed field (the reports-store rule).
#
# * ``trial:<runbook_id>``: the current trial and the last 20 ended ones.
# * ``rec:<trial_id>:<page>``: up to 250 sampled cases a page, pages 0 to 7.
# * ``day:<slot>``: one operator day of counts (a ring of 120 slots).
#
# A trial never writes the live case and never feeds ``case_manager.decide()`` (#3).
# Every model call of its separate investigations goes through the one gateway and
# lands on the ``runbook_trial`` usage surface, inside the daily AI budget (#6).
# --------------------------------------------------------------------------- #
RUNBOOK_TRIALS_NS = "runbook_trials"
RUNBOOK_TRIALS_TRIAL_KEY_PREFIX = "trial:"
RUNBOOK_TRIALS_RECORDS_KEY_PREFIX = "rec:"
RUNBOOK_TRIALS_DAY_KEY_PREFIX = "day:"
#: The usage surface of every model and embedding call a trial's separate
#: investigation makes (the Cost page shows it as "Runbook trial").
RUNBOOK_TRIAL_LEDGER_SURFACE = "runbook_trial"
#: The audit actor of a trial's separate investigation (an agent, never a person, so
#: Team activity never counts it).
RUNBOOK_TRIAL_ACTOR = "runbook_trial"
#: Why a case is in the auto-close review queue: the random sample, or a runbook trial
#: that disagreed with an automatic close (a blind request). Kept in the review ledger
#: only, never shown to the reviewer.
REVIEW_REASON_RANDOM = "random"
REVIEW_REASON_RUNBOOK_TRIAL = "runbook_trial"
REVIEW_REASONS: tuple[str, ...] = (REVIEW_REASON_RANDOM, REVIEW_REASON_RUNBOOK_TRIAL)
#: Round 21 (R21-RBS, D5): the usage surface of the one model call runbook selection may make
#: (AI picks from a shortlist, on a close call, before the investigation). Not budget exempt;
#: the Cost page shows it as "Runbook selection" and the case usage view counts it under the
#: pipeline (role router).
RUNBOOK_SELECTION_LEDGER_SURFACE = "runbook_selection"

# --------------------------------------------------------------------------- #
# Round 15 KV namespaces (SPEC §3.4, D5.1, D6.4). Same zero-migration KV pattern as
# every namespace above (#12): no new ES index, SQL table or migration, and every
# document a fixed, namespace-prefixed set of at most six top-level fields with its
# payload in opaque JSON (or the base64 content field).
#
# * ``case_files``: screenshots on a case (``case:<case_id>`` index, write-once
#   ``blob:<file_id>`` and ``thumb:<file_id>`` content, optional ``usage`` totals).
#   Never on the ``Case`` document, never read by a model (#7, #9).
# * ``auto_close_review``: the one strict-CAS ``ledger`` document of the random
#   auto-close review sample. Human workflow only: never read by ``decide()`` (#3).
# --------------------------------------------------------------------------- #
CASE_FILES_NS = "case_files"
AUTO_CLOSE_REVIEW_NS = "auto_close_review"
# Round 19 (SRC, sources SPEC 4.9, D11): the last test report and key check of each
# source, one secret-free document per source (``s-<sha256(source_id)>``), at most 48
# KiB, cleared by deleting the source, the sources reset and the factory reset.
SOURCE_TESTS_NS = "source_tests"

# Round 15 (SPEC D6.7, D6.9): the one token that marks an auto-close review. It is the
# ``FeedbackEntry.origin`` of a review grade, the ``event`` of the case history entry
# that names it (``{event, review_id, feedback_ts, analyst, ts, agrees}``), and the only
# value ``CaseAction.review_via`` accepts.
AUTO_CLOSE_REVIEW_ORIGIN = "auto_close_review"
AUTO_CLOSE_REVIEW_EVENT = "auto_close_review"
REVIEW_VIA_AUTO_CLOSE_REVIEW = "auto_close_review"

# Round 15 (SPEC D4.2): what a person did about a case, as a fixed vocabulary. Optional
# on a lifecycle action (``CaseAction.actions_taken``), at most
# :data:`CASE_ACTIONS_TAKEN_MAX` values, an unknown value answers 422. Stored on the
# ``analyst_action`` history entry and in the structured audit row's ``changes``;
# shown in the case Markdown export. Plain data a person chose: never model text, and
# never read by ``decide()`` (#3).
CaseActionTaken = Literal[
    "no_action_needed",
    "blocked_indicator",
    "isolated_host",
    "disabled_account",
    "reset_credentials",
    "removed_malware",
    "patched_or_hardened",
    "notified_owner",
    "escalated_externally",
    "tuned_detection",
    "other",
]
CASE_ACTIONS_TAKEN: tuple[str, ...] = get_args(CaseActionTaken)
CASE_ACTIONS_TAKEN_MAX = 8
#: The words the case Markdown export uses for each value (sentence case, plain).
CASE_ACTIONS_TAKEN_LABELS: dict[str, str] = {
    "no_action_needed": "No action needed",
    "blocked_indicator": "Blocked an indicator",
    "isolated_host": "Isolated a host",
    "disabled_account": "Disabled an account",
    "reset_credentials": "Reset credentials",
    "removed_malware": "Removed malware",
    "patched_or_hardened": "Patched or hardened",
    "notified_owner": "Notified the owner",
    "escalated_externally": "Escalated outside the SOC",
    "tuned_detection": "Tuned the detection",
    "other": "Other",
}

# Round 15 (SPEC D7.1): the structured audit ``action`` each human case-work row now
# carries. ``action_type``, ``surface`` and ``result_summary`` of these rows stay
# byte-identical; the read API's event families map onto them
# (``audit.query.EVENT_FAMILY_ALIASES``) so a filter by the old family still finds the
# new rows.
CASE_LIFECYCLE_AUDIT_ACTIONS: dict[str, str] = {
    "acknowledge": "case.acknowledged",
    "close": "case.closed",
    "confirm_fp": "case.fp_confirmed",
    "resolve": "case.resolved",
    "reopen": "case.reopened",
    "escalate": "case.escalated",
    "deescalate": "case.deescalated",
    "hold": "case.held",
    "resume": "case.resumed",
    "set_disposition": "case.disposition_set",
    "set_status": "case.status_set",
}
CASE_ASSIGNED_AUDIT_ACTION = "case.assigned"
CASE_TAGGED_AUDIT_ACTION = "case.tagged"
CASE_COMMENTED_AUDIT_ACTION = "case.commented"
CASE_GRADED_AUDIT_ACTION = "case.graded"
CASE_COLLAB_AUDIT_ACTIONS: tuple[str, ...] = (
    CASE_ASSIGNED_AUDIT_ACTION,
    CASE_TAGGED_AUDIT_ACTION,
    CASE_COMMENTED_AUDIT_ACTION,
)
#: A bulk action's audit rows carry ``run_id = "<prefix><id>"`` (SPEC D7.3): the
#: existing ``batch_id`` of ``POST /api/cases/bulk`` and the ``bulk-<job_id>`` of the
#: ``case_lifecycle``, ``case_assign`` and ``case_tag`` jobs. Legacy rows are never bulk.
BULK_RUN_ID_PREFIX = "bulk-"

# --------------------------------------------------------------------------- #
# Invisible / reordering code points (chat revamp SPEC §7.6 + BLOCKS.md amendment 4).
#
# ONE code-point table shared by the prompt-side marker normaliser
# (``agents/prompts._neutralise_markers``, which renders these as visible escapes)
# and the display-side sanitiser (``agents/blocks.display_text``, which strips them),
# and pinned to the webui ``displayText()`` through ``answer-blocks.contract.json``
# ("invisible_ranges"). It is the Unicode Default_Ignorable_Code_Point set
# (DerivedCoreProperties.txt) plus the controls and separators that render as
# nothing or reorder text:
#
# * C0 EXCEPT TAB/LF/CR (ordinary whitespace that fenced payloads and Markdown must
#   keep), DEL and C1;
# * the soft hyphen, the combining grapheme joiner, the Arabic letter mark, the Hangul
#   fillers (U+115F/1160, U+3164, U+FFA0 — "letters" that draw nothing), the Khmer
#   inherent vowels and the Mongolian free variation selectors/vowel separator;
# * the zero-width space/joiners, LRM/RLM, the line/paragraph separators, every bidi
#   embedding/override/isolate, the word joiner and invisible operators;
# * the variation selectors (U+FE00-FE0F; also used to smuggle bytes behind an
#   emoji), the BOM, the reserved specials and interlinear-annotation controls;
# * the shorthand-format and musical-symbol format controls, and the whole TAG
#   block plus the variation-selector supplement (U+E0000-E0FFF: tag characters
#   spell hidden ASCII that a model reads and a reviewer cannot see).
#
# These are exactly the code points that let a forged ``<<<END_...>>>`` marker hide
# from a regex, smuggle text past a human reader, or render differently from what a
# reviewer reads. Ranges are sorted and disjoint; three of them are astral, so every
# generator of a regex class from this table must emit astral-safe escapes
# (``\U%08x`` here, ``\u{...}`` with the ``u`` flag in JS).
# --------------------------------------------------------------------------- #
INVISIBLE_TEXT_RANGES: tuple[tuple[int, int], ...] = (
    (0x0000, 0x0008),
    (0x000B, 0x000C),
    (0x000E, 0x001F),
    (0x007F, 0x009F),
    (0x00AD, 0x00AD),
    (0x034F, 0x034F),
    (0x061C, 0x061C),
    (0x115F, 0x1160),
    (0x17B4, 0x17B5),
    (0x180B, 0x180F),
    (0x200B, 0x200F),
    (0x2028, 0x202E),
    (0x2060, 0x206F),
    (0x3164, 0x3164),
    (0xFE00, 0xFE0F),
    (0xFEFF, 0xFEFF),
    (0xFFA0, 0xFFA0),
    (0xFFF0, 0xFFFB),
    (0x1BCA0, 0x1BCA3),
    (0x1D173, 0x1D17A),
    (0xE0000, 0xE0FFF),
)


def _class_escape(code_point: int) -> str:
    # ``\uXXXX`` only addresses the BMP: padding an astral code point to four digits
    # would silently mean "U+E000 followed by '0'", so astral ones use ``\UXXXXXXXX``.
    return f"\\u{code_point:04x}" if code_point <= 0xFFFF else f"\\U{code_point:08x}"


# The same ranges as a regex character-class body (``f"[{INVISIBLE_TEXT_CLASS}]"``).
INVISIBLE_TEXT_CLASS = "".join(
    _class_escape(lo) if lo == hi else f"{_class_escape(lo)}-{_class_escape(hi)}"
    for lo, hi in INVISIBLE_TEXT_RANGES
)


class Verdict(str, Enum):
    """LLM-produced verdict (Section 7.1). The verdict is a *recommendation*."""

    FALSE_POSITIVE = "FALSE_POSITIVE"
    TRUE_POSITIVE = "TRUE_POSITIVE"
    NEEDS_HUMAN = "NEEDS_HUMAN"


class CaseStatus(str, Enum):
    """Lifecycle of a case (Section 7.1). DECISION is deterministic code.

    Two-axis model (see docs/research/.../STATUS_TAXONOMY.md): this is the
    LIFECYCLE axis; the investigative outcome is the separate :class:`Disposition`.
    The three ORIGINAL string values (``open``/``needs_human``/``closed``) are kept
    BYTE-FOR-BYTE so stored cases load unchanged and ``decide()`` (#3) is untouched;
    the richer states below are ADDED additively and reached via analyst lifecycle
    actions + the existing ``escalate`` flag — never by rewriting the deterministic
    decision. ``NEEDS_HUMAN`` is a RETAINED, deprecated alias of "open · awaiting
    analyst" (the UI renders it that way)."""

    NEW = "new"                    # created, not yet investigated (candidate / pre-LLM)
    OPEN = "open"                  # retained — investigated, awaiting analyst
    NEEDS_HUMAN = "needs_human"    # retained alias of "open · awaiting analyst" (decide() still uses it)
    INVESTIGATING = "investigating"  # an analyst / re-investigation is actively working it
    ESCALATED = "escalated"        # marked for analyst escalation; never a displayed tier
    ON_HOLD = "on_hold"            # paused (awaiting info / maintenance / third party)
    RESOLVED = "resolved"          # worked to completion, pending final close / audit
    CLOSED = "closed"              # retained — terminal


# Lifecycle statuses that count as STILL OPEN for the case-signature idempotency
# lookup (Non-negotiable #4 / find_open_by_signature). Any non-terminal status must
# attach to its existing case rather than spawn a duplicate; only RESOLVED + CLOSED
# are terminal. This is the single source of truth for "is this case still live?",
# used by BOTH the ES and SQL case stores so the F8 statuses don't break dedupe.
OPEN_CASE_STATUSES: tuple[str, ...] = (
    CaseStatus.NEW.value,
    CaseStatus.OPEN.value,
    CaseStatus.NEEDS_HUMAN.value,
    CaseStatus.INVESTIGATING.value,
    CaseStatus.ESCALATED.value,
    CaseStatus.ON_HOLD.value,
)
# Terminal statuses (a case here is DONE; a new occurrence opens a fresh case).
TERMINAL_CASE_STATUSES: tuple[str, ...] = (
    CaseStatus.RESOLVED.value,
    CaseStatus.CLOSED.value,
)
#: Round 19 (EVR, D16): a case keeps at most this many member keys, ids and times (the newest);
#: ``Case.member_count`` counts all.
CASE_MEMBER_KEYS_MAX = 1000
#: Round 19 (EVR, C16): at most this many hourly ``attach`` history entries; older ones fold into one
#: rolled-up entry.
CASE_ATTACH_HOURS_MAX = 168


class Disposition(str, Enum):
    """Investigative OUTCOME (verdict-class) axis — the analyst-confirmable,
    reportable classification on/after close. Orthogonal to :class:`CaseStatus`
    (lifecycle). Defaulted to ``None`` on the Case so old stored cases load
    unchanged; the LLM ``Verdict`` is unchanged and still feeds ``decide()``."""

    TRUE_POSITIVE = "true_positive"
    FALSE_POSITIVE = "false_positive"
    BENIGN = "benign"
    SUSPICIOUS = "suspicious"
    DUPLICATE = "duplicate"
    UNDETERMINED = "undetermined"


class FeedbackOutcome(str, Enum):
    """Human-confirmed outcome accepted by the analyst feedback endpoint.

    This is deliberately broader than :class:`Disposition`: evaluation can record a
    true/false negative even when that classification is not a live case disposition.
    Keeping the vocabulary here makes the HTTP contract explicit and prevents arbitrary
    strings from silently becoming tuner ground truth.
    """

    TRUE_POSITIVE = "true_positive"
    FALSE_POSITIVE = "false_positive"
    TRUE_NEGATIVE = "true_negative"
    FALSE_NEGATIVE = "false_negative"
    UNKNOWN = "unknown"


class SourceSurface(str, Enum):
    """Where a case originated (Section 7.1)."""

    INVESTIGATE = "investigate"
    AUTOMATED_SCAN = "automated_scan"
    CHAT = "chat"


class DecisionBy(str, Enum):
    AGENT = "agent"          # FP auto-close only, under strict conditions
    ANALYST = "analyst"      # human action
    SYSTEM = "system"        # deterministic routing (e.g. fail-to-human)
    # An operator's explicit, audited, revocable per-rule declaration ("this detection
    # is benign in my estate"), applied deterministically with NO LLM call. It is
    # deliberately its OWN owner rather than a flavour of the three above:
    #   * not ``agent``   — no model produced it, so it must never count as agent
    #                       performance (automation rate, auto-close health, noise
    #                       funnel, agent-improvement evidence);
    #   * not ``analyst`` — ``engine.analyst_outcomes.analyst_confirmed_outcome`` would
    #                       then read it as INDEPENDENT ground truth and the tuner and
    #                       precedent corpus would train on the automation's own output;
    #   * not ``system``  — it is an operator decision, not deterministic routing.
    ANALYST_POLICY = "analyst_policy"


class Role(str, Enum):
    """The four model roles (Section 6.4). Every LLM call is tagged with one."""

    ROUTER = "router"
    INVESTIGATOR = "investigator"
    FORMATTER = "formatter"
    STANDUP = "standup"
    CHAT = "chat"            # the shared chat engine (Surface 1/2 follow-up)
    OVERVIEW = "overview"    # single-event AI overview (Feature 2)
    EMBEDDING = "embedding"  # embedding calls also pass through the gateway


# Roles whose usage belongs to the deterministic case-investigation pipeline.
# Case.token_cost historically represents these calls only; case-scoped Chat and
# overview rows remain visible in the global ledger but must not inflate it.
CASE_PIPELINE_USAGE_ROLES: tuple[str, ...] = (
    Role.ROUTER.value,
    Role.INVESTIGATOR.value,
    Role.FORMATTER.value,
)


class ActionType(str, Enum):
    """Audit action types (Section 7.2)."""

    PROMPT = "prompt"
    ES_QUERY = "es_query"
    TOOL_CALL = "tool_call"
    VERDICT = "verdict"
    DECISION = "decision"
    ERROR = "error"
    POLL = "poll"
    SCAN = "scan"
    FEEDBACK = "feedback"      # analyst graded an AI verdict (eval loop)
    COLLAB = "collab"          # analyst comment / tag / assignment
    STATUS = "status"          # analyst case-lifecycle transition (hold/resume/resolve/escalate/set_disposition/...)
    CONTEXT = "context"        # the injected investigation context (RAG/memory/enrichment) — explainability
    PROPOSAL = "proposal"      # agent drafted / human approved-rejected a HITL proposal
    AUTOMATION = "automation"  # a post-decision threshold-automation action (tag/recommend/notify/run_playbook/request_approval) — NEVER sets status (#3)
    PLAYBOOK = "playbook"        # operator-authored Markdown playbook create/update/reload (recommendation context only, #3)
    RUNBOOK = "runbook"          # operator-authored RAG runbook knowledge create/update/delete (#3-safe)
    NOTIFICATION = "notification"  # an outbound notification send attempt (email/slack/teams/webhook/...)
    USER_MGMT = "user_mgmt"        # user-management action (create/update/delete/role/password reset)
    AUTH_EVENT = "auth"            # login success/failure, logout, password change (auth events)
    ACCESS_DENIED = "access_denied"  # an authenticated caller was denied by the RBAC policy
    # --- Round 3 collaboration / notifications (additive; all ADVISORY audit rows —
    # none of these ever feeds the deterministic case decision, #3). ---
    THREAD_POST = "thread_post"    # a human/ai message posted to a case thread (collaboration)
    REACTION = "reaction"          # a reaction added/removed on a case message
    TASK_UPDATE = "task_update"    # a case task created / reassigned / status-changed
    INAPP_NOTIFY = "inapp_notify"  # an in-app notification delivered to a user inbox
    # --- Round 4 (additive; both ADVISORY audit rows — neither ever feeds the
    # deterministic case decision, #3). ---
    TUNING = "tuning"              # a threshold-tuning suggestion applied / shadow-evaluated
    RESET = "reset"                # an operator reset of cases/sources/factory state
    DATA_EXPORT = "data_export"    # privileged, secret-free portable application-state export
    JOB = "job"                    # durable operator-job lifecycle transition
    SYSTEM_UPDATE = "system_update"  # operator-authorized supervised app update / rollback
    # --- Chat revamp (additive; ADVISORY audit row — never feeds decide(), #3). ---
    REPORT = "report"              # a chat report created / edited / summarised / deleted
    # --- Round 14 (additive; never feeds decide(), #3). ---
    # A person searched or opened the audit log (SPEC D8): one row per user per
    # distinct filter set per 5 minutes, always written to the control audit.
    AUDIT_VIEW = "audit_view"


class UserRole(str, Enum):
    """SOC operator roles for multi-user RBAC (Wave 1). Distinct from the LLM
    :class:`Role` (model roles). The permission matrix that maps each role to
    ``resource:action`` grants lives in ``app/rbac/policy.py`` (DEFAULT_MATRIX),
    and is operator-overridable via ``Preferences.rbac.roles``."""

    SUPER_ADMIN = "super_admin"
    SOC_MANAGER = "soc_manager"
    ANALYST_TIER2 = "analyst_tier2"
    ANALYST_TIER1 = "analyst_tier1"
    RESPONDER = "responder"
    AUDITOR = "auditor"


class ToolTier(str, Enum):
    """Capability tier for a tool — a declarative authorisation firewall, ported
    from Vigil's safe/managed/requires_approval/forbidden model and generalising
    non-negotiable #3 (a TRUE_POSITIVE is never auto-closed; irreversible actions
    need a human).

    Today every Agentic SOC tool is ``SAFE`` (read-only logs / cached enrichment / RAG),
    but this tier travels with the tool definition so the moment a write/response
    tool is added the investigator can gate it WITHOUT touching agent logic:

    * ``SAFE``              — read-only; an autonomous agent may call freely.
    * ``MANAGED``          — mutates our OWN state (e.g. annotate a case); allowed
                              autonomously but always audited.
    * ``REQUIRES_APPROVAL`` — an outward/irreversible action (isolate host, block
                              IP, disable user); the agent may only PROPOSE it — a
                              human approves before it executes.
    * ``FORBIDDEN``        — never permitted to an autonomous agent (e.g. close a
                              case, approve an action) — hard-blocked in code.
    """

    SAFE = "safe"
    MANAGED = "managed"
    REQUIRES_APPROVAL = "requires_approval"
    FORBIDDEN = "forbidden"


class CorrelationMode(str, Enum):
    """Per-rule correlation mode (Section 6.2)."""

    EVERY = "every"          # investigate every occurrence (N=1 rare/high-sev)
    THRESHOLD = "threshold"  # investigate when >= N within window, grouped
    NEVER = "never"          # manual only


class EntityType(str, Enum):
    IP = "ip"
    USER = "user"
    HOST = "host"
    # Richer cross-source correlation keys (Wave 5 / F6). These are ADDITIVE: the
    # per-source auto/IP/HOST/USER/RULE fallback ladder is unchanged (RULE is still
    # the always-resolvable terminal fallback). FILE_HASH/DOMAIN are NOT part of the
    # per-rule grouping ladder — they are extra entity keys the OPT-IN cross-source
    # pass may group on (engine/correlation.cross_source_correlate).
    FILE_HASH = "file_hash"
    DOMAIN = "domain"
    # Fallback grouping key when an event carries no IP/USER/HOST (entity-agnostic
    # correlation). A RULE-grouped cluster keys on the rule name + a coarse time
    # bucket so an in-scope event is NEVER silently dropped just because every
    # standard entity field is null (see engine/correlation.resolve_entity).
    RULE = "rule"


# Indicator kind for ENRICHMENT (Round 3 multi-provider threat-intel). Distinct
# from :class:`EntityType` (correlation grouping keys): EntityType drives how events
# CLUSTER; IndicatorKind classifies a single observable so the right enrichment
# providers are queried (an IP → GreyNoise/Shodan/AbuseIPDB; a file hash →
# VirusTotal/MalwareBazaar/ThreatFox; a domain → URLhaus/RDAP; …). The overlapping
# members (IP/DOMAIN/FILE_HASH/HOST) intentionally MIRROR EntityType so a correlation
# entity maps cleanly onto an enrichment indicator; URL + EMAIL are enrichment-only.
class IndicatorKind(str, Enum):
    IP = "ip"
    DOMAIN = "domain"
    URL = "url"
    FILE_HASH = "file_hash"
    EMAIL = "email"
    HOST = "host"


# Author of a collaboration message / activity event (Round 3 case threads). Keeps
# the human vs AI vs system distinction the UI badges and the audit trail records.
class AuthorType(str, Enum):
    HUMAN = "human"
    AI = "ai"
    SYSTEM = "system"


# In-app notification category (Round 3 inbox). Each notification is filed under one
# category so the inbox + per-user NotificationPref can filter/route per category.
class NotificationCategory(str, Enum):
    CASE_NEW = "case_new"
    CASE_ESCALATED = "case_escalated"
    CASE_RESOLVED = "case_resolved"
    MENTION = "mention"
    ASSIGNMENT = "assignment"
    APPROVAL = "approval"
    SYSTEM = "system"
    DIGEST = "digest"
    # Round 20 (HUNT-D16): the daily event review finished or was paused. On for the
    # review's owner and whoever started a run; off for every other reader until they
    # turn it on (``engine/hunt_notify.py``).
    HUNT_REPORT = "hunt_report"


# Visual "material" / density mode for the themed UI shell (Round 3 theming). The
# branding default theme + per-user theme select between a calm ``quiet`` surface and
# a high-contrast ``command`` (command-center) surface. Carried as plain config data.
class Material(str, Enum):
    QUIET = "quiet"
    COMMAND = "command"


# Lifecycle of a cross-case CAMPAIGN (Round 4 campaign clustering). A campaign groups
# related cases (shared entities / MITRE) into a running incident: ``open`` while
# active, ``monitoring`` once contained but still watched, ``resolved`` when closed.
# Carried as plain data; ADVISORY — never feeds the deterministic case decision (#3).
class CampaignStatus(str, Enum):
    OPEN = "open"
    MONITORING = "monitoring"
    RESOLVED = "resolved"


# State of an async BATCH-inference job (Round 4 batch LLM). A job is ``submitted`` to
# a provider batch API, then ``polling`` for completion, ``retrieving``/``retrieved``
# as results come back, ``errored`` on provider failure, or ``expired`` past its TTL.
class BatchJobState(str, Enum):
    SUBMITTED = "submitted"
    POLLING = "polling"
    RETRIEVING = "retrieving"
    RETRIEVED = "retrieved"
    ERRORED = "errored"
    EXPIRED = "expired"


class JobKind(str, Enum):
    """Registered server-owned long-operation kinds."""

    CASE_REINVESTIGATE = "case_reinvestigate"
    CASE_LIFECYCLE = "case_lifecycle"
    CASE_ASSIGN = "case_assign"
    CASE_TAG = "case_tag"
    DATA_EXPORT_ARCHIVE = "data_export_archive"
    DATA_EXPORT_SEGMENT = "data_export_segment"
    PRECEDENT_BOOTSTRAP = "precedent_bootstrap"
    RUNBOOK_REINDEX = "runbook_reindex"
    RAG_IMPORT = "rag_import"
    RAG_REBUILD = "rag_rebuild"
    TIERED_RESET = "tiered_reset"
    STORAGE_LIFECYCLE_APPLY = "storage_lifecycle_apply"
    REPLAY_EXPERIMENT = "replay_experiment"
    # Round 14 (SPEC §4.5.6): one CSV or JSON Lines file of the audit rows that match
    # the Audit page's filters, oldest first, at most 100,000 rows.
    AUDIT_EXPORT = "audit_export"
    # Round 20 (HUNT-D24): one run of the daily event review. Created only by the
    # schedule loop and ``POST /api/hunts/runs``, never through ``POST /api/jobs``.
    HUNT_RUN = "hunt_run"


class JobStatus(str, Enum):
    """Durable lifecycle of a server-owned operator job."""

    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    PARTIAL = "partial"
    FAILED = "failed"
    CANCELLED = "cancelled"


# How a candidate case was surfaced for triage (Round 4 detection sources). ``detection``
# is a signature/correlation match; ``anomaly`` is a statistical baseline deviation;
# ``rule`` is an explicit operator rule. ADVISORY provenance only — never feeds #3.
class DetectionSource(str, Enum):
    DETECTION = "detection"
    ANOMALY = "anomaly"
    RULE = "rule"


# Scope of an operator RESET action (Round 4). ``cases`` clears the case store only;
# ``sources`` clears configured sources/feeds; ``factory`` is a full reset to defaults.
# Carried as plain data; the action itself is audited (:attr:`ActionType.RESET`).
class ResetScope(str, Enum):
    CASES = "cases"
    SOURCES = "sources"
    FACTORY = "factory"


# Per-source entity-resolution strategy for correlation (Preferences.entity_strategy
# default + SourceInstance.config["entity_strategy"] override). ``auto`` tries
# IP → HOST → USER → RULE so a case always forms; the others pin one entity (with
# RULE as the always-present fallback so an event is never dropped).
class EntityStrategy(str, Enum):
    AUTO = "auto"
    IP = "ip"
    HOST = "host"
    USER = "user"
    RULE = "rule"


# Role a configured index pattern / feed plays for a source (multi-feed sources).
# ``events`` patterns keep the correlate→auto-forward-allowlist behaviour;
# ``alerts`` patterns are SIEM-generated detections every one of which the operator
# wants triaged, so alerts-role clusters are AUTO-FORWARDED (bypass the allowlist).
# ``ignore`` patterns are dropped entirely at ingest (a per-feed mute) — they are the
# ONLY role that skips ingest; a below-severity_floor event on an events/alerts feed is
# never dropped (it still registers a candidate + live-tail, just not auto-forwarded).
class IndexRole(str, Enum):
    EVENTS = "events"
    ALERTS = "alerts"
    IGNORE = "ignore"


#: Round 19 (EVR): ``Case.origin_role`` values. Absent (None): created before 0.2.1, or members from a
#: feed with no declared role.
ORIGIN_ROLES: tuple[str, ...] = ("alert", "event", "mixed")
#: Round 19 (EVR, D13): ``events_routing.mode`` and ``events_routing.severity_signal`` values.
EVENTS_ROUTING_MODES: tuple[str, ...] = ("signal", "volume")
EVENTS_SEVERITY_SIGNALS: tuple[str, ...] = ("high", "critical", "off")
#: Round 19 (EVR): signals in evaluation and display order, and the deferred-drain rank of each
#: (higher drains first).
ROUTING_SIGNALS: tuple[str, ...] = ("allowlist", "rule", "severity", "reputation", "anomaly", "asset")
ROUTING_SIGNAL_RANK: dict[str, int] = {
    "allowlist": 7, "reputation": 6, "severity_critical": 5, "anomaly": 4, "rule": 3,
    "severity_high": 2, "asset": 1,
}

# --------------------------------------------------------------------------- #
# Round 20 (LOGS): investigator log access v2, alerts versus event logs, the source
# read limiter and the audit row written before each agent read is sent.
# --------------------------------------------------------------------------- #
#: A record's kind, from its feed's declared role (``engine/record_kind.py``): ``alert``
#: (a feed declared as alerts), ``event`` (a feed declared as event logs, or a Demo
#: simulator's telemetry) or ``undeclared`` (nothing declares it). Never inferred.
RecordKindName = Literal["alert", "event", "undeclared"]
RECORD_KINDS: tuple[str, ...] = ("alert", "event", "undeclared")
#: The read limiter's classes, highest priority first (``engine/source_read_limiter.py``).
READ_CLASS_CHAT = "chat"
READ_CLASS_INVESTIGATION = "investigation"
READ_CLASS_REVIEW = "review"
READ_CLASSES: tuple[str, ...] = (READ_CLASS_CHAT, READ_CLASS_INVESTIGATION, READ_CLASS_REVIEW)
#: The reserved trial id of the investigator log access comparison (a runbook id cannot
#: start with ``@``).
INVESTIGATOR_MODE_TRIAL_ID = "@investigator-logs"
INVESTIGATOR_OPENING_TOOL = "opening_read"
#: R1 to R99, optionally a sample row .1 to .5.
INVESTIGATOR_READ_REF_PATTERN = r"^R([1-9][0-9]?)(?:\.([1-5]))?$"
#: ``tool_input.status`` of an ``ES_QUERY`` row written before the read is sent.
PRE_SEND_STATUS = "sent"
#: Chat read ids: "c-" and 12 hex characters.
CHAT_READ_ID_PATTERN = r"^c-[0-9a-f]{12}$"
#: The v2 bounds that set the token default (LOGS-D17).
INVESTIGATOR_OBSERVATION_CHARS = 6_000
OPENING_READ_CHARS = 2_500
PROMPT_DIGEST_TOKENS = 12_000
#: A backing index of a data stream (LOGS-D26).
DATA_STREAM_BACKING_INDEX_PATTERN = r"^\.ds-(?P<stream>.+)-\d{4}\.\d{2}\.\d{2}-\d{6}$"

# --------------------------------------------------------------------------- #
# Round 20 (HUNT): the daily event review (HUNT SPEC 4.2). ``JobKind.HUNT_RUN`` and
# ``NotificationCategory.HUNT_REPORT`` are members of their enums above.
# --------------------------------------------------------------------------- #
#: The KV namespace of the review's schedule, reports, leads, metrics and suppressions
#: (``stores/hunts.py``).
HUNTS_NS = "hunts"
#: The ledger surface of the review's model calls (REV-08 lead triage): never ``chat``, so
#: the AI budget always counts it.
HUNT_LEDGER_SURFACE = "hunt"
#: The audit actor of the review's reads and service rows (actor_type ``service``).
HUNT_ACTOR = "daily_event_review"


class UsageOutcome(str, Enum):
    OK = "ok"
    ERROR = "error"
    CAPPED = "capped"


# Router triage buckets (Section 6.3). Only UNCERTAIN/SERIOUS reach the
# expensive investigator.
class TriageBucket(str, Enum):
    BENIGN = "obviously_benign"
    SERIOUS = "needs_strong_model"
    UNCERTAIN = "uncertain"


# The strict verdict JSON schema keys (Section 8.2). The formatter must emit
# exactly these.
VERDICT_KEYS = (
    "verdict",
    "confidence",
    "evidence",
    "mitre",
    "recommended_action",
    "reproduce_query",
)

# Prompt-injection seam (Section 3.3 / 11.9): every log-derived value placed in
# a prompt is wrapped in these labelled, delimited fences so a later hardening
# pass can treat fenced content as untrusted DATA without restructuring.
UNTRUSTED_OPEN = "<<<UNTRUSTED_LOG_DATA>>>"
UNTRUSTED_CLOSE = "<<<END_UNTRUSTED_LOG_DATA>>>"
# Round 12 (SPEC D4): the running conversation summary that replaces older chat
# exchanges. It is model-written from earlier answers and lookups (tainted content),
# so it is UNTRUSTED: these markers wrap an ordinary UNTRUSTED fence, and the single
# marker normaliser (``agents.prompts.neutralise_markers``) rewrites any forged copy of
# either marker found inside a log value, a memory entry, a case comment or the
# summary itself.
CONVERSATION_SUMMARY_OPEN = "<<<CONVERSATION_SUMMARY>>>"
CONVERSATION_SUMMARY_CLOSE = "<<<END_CONVERSATION_SUMMARY>>>"


# --------------------------------------------------------------------------- #
# Vendor-agnostic ingestion (AGNOSTIC_ARCHITECTURE.md).
#
# A "source" is any system we read security events from. Every connector
# normalises its native records into OCSF (the canonical internal schema) before
# the engine ever sees them. ``SourceType`` enumerates the connectors we know
# how to build; ``IngestMode`` enumerates HOW data physically reaches us. A
# single source may support several modes (e.g. Elasticsearch is PULL; Wazuh is
# PULL via its indexer AND PUSH via integratord).
# --------------------------------------------------------------------------- #
class SourceType(str, Enum):
    # Pull-based SIEM / log stores
    ELASTICSEARCH = "elasticsearch"
    OPENSEARCH = "opensearch"
    SPLUNK = "splunk"
    SENTINEL = "sentinel"
    QRADAR = "qradar"
    CHRONICLE = "chronicle"
    # EDR / XDR
    CROWDSTRIKE = "crowdstrike"
    SENTINELONE = "sentinelone"
    DEFENDER = "defender"
    WAZUH = "wazuh"
    # Generic transports / receivers (push, queues, object stores)
    WEBHOOK = "webhook"            # generic HTTP(S) JSON/NDJSON/CEF/LEEF push
    HEC = "hec"                    # Splunk HEC-compatible receiver
    SYSLOG = "syslog"             # RFC 3164 / 5424 over UDP/TCP/TLS
    BEATS = "beats"               # Elastic Lumberjack (Filebeat/Winlogbeat)
    FLUENTD = "fluentd"           # Fluentd/Fluent Bit forward protocol
    OTLP = "otlp"                 # OpenTelemetry logs (gRPC/HTTP)
    KAFKA = "kafka"               # Kafka / Redpanda / Confluent
    PULSAR = "pulsar"
    RABBITMQ = "rabbitmq"
    NATS = "nats"
    MQTT = "mqtt"
    REDIS_STREAMS = "redis_streams"
    AWS_SQS = "aws_sqs"
    AWS_KINESIS = "aws_kinesis"
    AZURE_EVENT_HUB = "azure_event_hub"
    GCP_PUBSUB = "gcp_pubsub"
    S3 = "s3"                      # S3 / Security Lake (OCSF Parquet), object store
    GCS = "gcs"
    AZURE_BLOB = "azure_blob"
    FILE = "file"                  # local file / directory tail
    GENERIC = "generic"


class IngestMode(str, Enum):
    """How events physically arrive. Drives the connector driver the engine uses."""

    PULL = "pull"                  # we poll a search/query API on a durable cursor
    PUSH_HTTP = "push_http"        # we run an HTTP listener; the source POSTs to us
    PUSH_SYSLOG = "push_syslog"    # we run a syslog listener (UDP/TCP/TLS)
    PUSH_SOCKET = "push_socket"    # raw TCP/UDP/gRPC line/stream listener
    QUEUE = "queue"                # we consume a broker (Kafka/SQS/PubSub/...): durable offsets
    OBJECT_STORE = "object_store"  # we list+get objects (S3/GCS/Blob), cursor = key/marker
    STREAM = "stream"              # long-lived provider stream (e.g. CrowdStrike Event Streams)


# Cursor shapes a connector may use to read incrementally without skip/dup.
class CursorKind(str, Enum):
    TIMESTAMP = "timestamp"        # watermark + tiebreaker id (the suite default)
    TOKEN = "token"                # opaque continuation token (session-scoped)
    OFFSET = "offset"              # durable broker/partition offset
    OBJECT_KEY = "object_key"      # last processed object key/marker


# --------------------------------------------------------------------------- #
# OCSF (Open Cybersecurity Schema Framework) — the canonical internal schema.
# We pin a version and store it on every event (classes are renumbered across
# minor versions). Only the small, high-traffic subset of categories/classes the
# triage engine reasons over is enumerated here; the full taxonomy lives in OCSF.
# --------------------------------------------------------------------------- #
OCSF_VERSION = "1.4.0"

# Categories (category_uid)
OCSF_CAT_SYSTEM = 1
OCSF_CAT_FINDINGS = 2
OCSF_CAT_IAM = 3
OCSF_CAT_NETWORK = 4
OCSF_CAT_DISCOVERY = 5
OCSF_CAT_APPLICATION = 6

# Classes (class_uid) — the ones connectors map into most often.
OCSF_CLASS_FILE_ACTIVITY = 1001
OCSF_CLASS_PROCESS_ACTIVITY = 1007
OCSF_CLASS_AUTHENTICATION = 3002
OCSF_CLASS_NETWORK_ACTIVITY = 4001
OCSF_CLASS_HTTP_ACTIVITY = 4002
OCSF_CLASS_SECURITY_FINDING = 2001
OCSF_CLASS_DETECTION_FINDING = 2004
OCSF_CLASS_BASE_EVENT = 0          # fallback when the source class is unknown

# severity_id (OCSF standard 0..6) → a 0..100 score the risk engine uses.
OCSF_SEVERITY_TO_SCORE = {0: 0.0, 1: 10.0, 2: 30.0, 3: 50.0, 4: 75.0, 5: 90.0, 6: 100.0}

# Canonical 5-band SEVERITY ladder (highest → lowest). Names ONLY — the numeric
# cut-points that map a 0..100 magnitude onto these bands live in
# ``engine/priority.py`` (the single source of truth for the 74/48/22/8 cuts), NOT
# here, so there is exactly one place to tune them. Used as the shared band vocabulary
# for the advisory severity axis + the Noise-Reduction funnel's per-band buckets.
SEVERITY_BANDS = ("critical", "high", "medium", "low", "info")

# The DEFAULT ceiling of a source's native severity ladder, used whenever the
# operator has DECLARED none (``config.SourceInstance.severity_scale_max`` is ``None``,
# or the event's source cannot be resolved at all).
#
# 100 is the canonical OCSF ``severity_score`` ceiling every normaliser in
# ``app/ocsf/`` already produces, so an undeclared source projects through the
# IDENTITY. That is the honest default: with no declaration we have no evidence
# that the number means anything other than what it says, and guessing a ladder
# from a value's magnitude is exactly the bug this constant retires.
DEFAULT_SEVERITY_SCALE_MAX = 100.0
