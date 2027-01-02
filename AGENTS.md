# AGENTS.md — Agentic SOC (master context for all agents)

> **New here? Read [`docs/HANDOFF.md`](docs/HANDOFF.md) first** (where we are, how to
> run it, what's done/next), then this file.
>
> **READ THIS FIRST, EVERY SESSION.** This is the single source of truth for the
> project: what it is, how it is built/deployed, the environment, the rules, and
> the current roadmap. It is written for Codex agents (and humans) so any
> fresh session can become productive immediately.
>
> ## ⛔ NON-NEGOTIABLE PROCESS RULE — UPDATE THE JOURNAL
> **Every agent (including the orchestrator) MUST append an entry to
> [`Journal.md`](Journal.md) at the start and end of any work session**, and after
> any meaningful milestone (a feature done, a build produced, a test run, a
> decision, a blocker). The Journal is our shared memory across context resets and
> across sub-agents. If you did work and did not journal it, the work is not done.
> Sub-agents that cannot commit must return their Journal entry in their final
> report so the orchestrator appends it. See the Journal format at the bottom.
>
> **Journal boundary:** product work, repository decisions, milestones, test results,
> and blockers belong in the Journal. Ad-hoc questions about a local deployment,
> localhost URLs/processes, and purely local run/stop/status assistance do **not**.
> Never record local credentials, tokens, host-specific paths, or transient runtime
> details in the Journal.
>
> **Temporary task memory:** a long-running agent may keep a root `memory.md` scratchpad
> to survive context compaction. It is local-only, is ignored by Git, contains no
> secrets, and MUST be deleted when the task is complete. It is never staged,
> committed, or pushed. `Journal.md` remains the durable repository history.

---

## 1. What this is

**Agentic SOC** is a **vendor-agnostic** agentic SOC (Security
Operations Center) triage system. It turns raw alert volume into audited,
cost-metered, human-reviewable cases. It was **built next to** the original
TrustLab / IIT Bombay ELK pipeline and still attaches to it cleanly as a
**read-only consumer**, but it is no longer tied to that one stack:

- **Source-agnostic ingest.** Log sources are pluggable **connectors**
  (`backend/app/connectors/`): pull (Elasticsearch/OpenSearch/Wazuh) + 16 push /
  queue / object-store receivers. Every connector normalises native records into
  **OCSF** (`backend/app/ocsf/`), the canonical internal schema.
- **Selectable state backend.** The suite's OWN bookkeeping runs on Elasticsearch
  (default), PostgreSQL+pgvector, or SQLite via `STATE_BACKEND`.
- **Standalone web UI** is the **primary** surface; the Kibana plugin is archived.

**Naming contract:** **Agentic SOC** is the only product name. Never introduce the
retired prototype name in prose, UI copy, generated documentation, API descriptions,
logs intended for operators, or new identifiers. Existing literal compatibility
contracts keep their current spelling until a separately versioned migration exists:
`TLSOC_*` environment variables, `tlsoc-*` service/image names, `tlsoc-agent-*`
indices, `tlsoc_*` storage/cookie names, `X-TLSOC-*` headers, `tlsoc.connectors`
entry points, existing API fields, and Python/package paths. In documentation, show
those strings only when the exact literal is operationally required; never present
the compatibility namespace as a product or brand. Do not rename a wire identifier
as part of a branding edit, and do not mint new compatibility-prefixed identifiers.

**The retired word `playbook` (Round 14):** playbooks and runbooks are one feature, **Runbooks**,
and Console-authored copy never says "playbook". The word survives only in these accepted wire
identifiers, kept verbatim for compatibility and never renamed: `Case.playbook_id`; the automation
action literal `run_playbook` with `payload.playbook_id` (the rule editor's "Attach a runbook" still
writes them, beside `payload.runbook_id`); the permission aliases `playbooks:read`, `playbooks:run`
and `playbooks:manage` (mapped onto `runbooks:*` in every grant and deny layer on load); the read
aliases `GET /api/playbooks*` for one release (writes and `POST /api/cases/{id}/run-playbook`
answer `410 runbooks_moved`); the audit actors `playbook_selector` and `run_playbook` and
`ActionType.PLAYBOOK`; the chat kind `list_playbooks` and the stored page ref `playbooks`; the
replay field `playbooks_enabled`; the marker tag `<pb>` and the token `end_playbook`; the read-only
legacy KV namespaces `playbooks` and `runbooks`; the config keys `playbooks.enabled` (mapped onto
`runbooks.investigator_guidance`), `playbooks.dir` (read once by the migration) and
`playbooks.llm_select` (accepted on load and dropped); and the deprecated metric field
`playbook_usage`. Stored data (audit rows, transcripts, notes, runbook text) is shown
verbatim, and so is a third-party proper name cited for attribution, such as "the OTRF
ThreatHunter-Playbook (MIT)" in the hunt library (Round 20). Do not mint new `playbook`
identifiers.

The original upstream pipeline (when attached, we do NOT modify it):
```
rsyslog (omkafka) → Kafka → foss-soc-engine → Logstash → Elasticsearch (all-logs-*) → Kibana
```

Components, loosely coupled:
- **Backend** (`backend/`) — FastAPI + LangGraph. ALL the agentic logic:
  connectors + OCSF normalisation, polling/ingestion, correlation, risk scoring,
  the two-tier LLM investigation, the deterministic case manager, tools
  (es_query/enrich/rag), the single LLM gateway + cost ledger, and the suite's own
  state (ES | Postgres | SQLite) behind a `StateStore` abstraction.
- **Web UI** (`webui/`) — the **primary** surface: a standalone Vite + React + TS +
  Tailwind + shadcn/Radix SPA (the first-run wizard + console), talking to the
  backend via an `/api` proxy. Ships in the agnostic compose stack as `tlsoc-webui`
  (nginx). (EUI was removed in the UI overhaul.)
- **Plugin** (`archive/kibana-plugin/`) — **ARCHIVED (2026-06-21)**: the original
  thin Kibana plugin (React + EUI). Retired into `archive/` when we went
  vendor-neutral (the standalone webui is the sole primary surface). It is no longer
  built, tested, or shipped; see `archive/README.md`. Do NOT develop it; if a site
  truly needs the embedded-in-Kibana experience, revive it from the archive.

Authoritative companion docs (keep them in sync when you change behavior):
`docs/HANDOFF.md` (onboarding — START HERE), `README.md` (overview), `DEPLOY.md`
(deploy), `docs/USAGE.md` (use + examples),
`docs/operations/background-jobs.md` (durable work, cancellation, recovery, artifacts),
`docs/TROUBLESHOOTING.md` (failures), `COMPATIBILITY.md` (upstream compatibility),
`docs/ENVIRONMENT.md` (environments), `docs/VIGIL_STUDY.md` (Vigil study + overhaul
plan), `docs/development/ui-standard.md` (current Console visual/interaction
contract), `ROADMAP.md` (work tracking).

## 2. Target versions

- **The webui (the only surface) targets no specific Kibana version** — it is a
  standalone SPA. The suite connects to Elastic/OpenSearch/Wazuh + 16 push sources
  as data sources, independent of any Kibana.
- When attached to a legacy ELK stack, the compatibility target is Elastic/
  Elasticsearch **8.19.12** (read-only consumer); see `COMPATIBILITY.md`.
- The Kibana **plugin** that used to target 8.19.12 / 8.12.2 is **archived** (see
  `archive/kibana-plugin/`); it is no longer built or version-stamped.

## 3. Architecture (end to end)

```
┌────── PRIMARY surface: standalone Web UI (webui/, Vite+React+Tailwind+shadcn) ─────┐
│ SPA: Wizard · Chat + per-user history · Entity Investigation · Case Manager · Standup │
│      Cost · Settings                                                                  │
│ api (webui/src/lib) → /api proxy (nginx) ───────────────────────▶ tlsoc-backend    │
└────────────────────────────────────────────────────────────────────────┬──────────┘
  (LEGACY surface) Kibana plugin → core.http /api/tlsoc/{path*}            │
  → server proxy (server/routes/index.ts) → ${backendUrl}/api/{path} ─────┤
┌──────────────────── tlsoc-backend (FastAPI + LangGraph) ─────────────────┴──────────┐
│ SOURCES (SIEM/EDR/queues/object-stores)                                              │
│   → CONNECTORS  pull (Elastic/OpenSearch/Wazuh) · push/queue/object receivers (16)   │
│   → OCSF normalisation (canonical schema)                                            │
│   → poll(durable cursor) / ingest → correlate (det.) → risk (det.)                   │
│   → cost-gate → router (role model) → investigator (role model, ReAct)                 │
│   → formatter → Case Manager (deterministic close/escalate)                          │
│ tools: es_query (READ-ONLY logs) · enrich (Redis-cached) · rag_retrieve              │
│ single LLM gateway ──▶ usage/cost ledger (every call)                                │
│ StateStore (own bookkeeping): Elasticsearch (tlsoc-agent-*) | PostgreSQL+pgvector |  │
│   SQLite  ── selected by STATE_BACKEND                                               │
└──── read-only key → log surface (e.g. all-logs-*)   ·   own state → StateStore ──────┘
```

Request path detail (memorize it):
- **Primary (webui):** `webui api.get('cases')` → nginx `/api/*` proxy →
  `${BACKEND}/api/cases` → FastAPI route in `backend/app/api/routes.py`.
- **Legacy (Kibana plugin):** `browser TlsocApi.get('cases')` → `core.http GET
  /api/tlsoc/cases` → Kibana route `/api/tlsoc/{path*}` (`server/routes/index.ts`)
  → `fetch(${backendUrl}/api/cases)` (default `http://tlsoc-backend:8088`) → same
  FastAPI route.

**Both proxies forward arbitrary JSON bodies, so additive request fields need NO
proxy change.**

## 4. Repository layout

```
backend/app/
  config.py          Secrets (env-only; incl. STATE_BACKEND/STATE_DB_URL +
                     per-source connector_secrets) + Preferences (UI-editable,
                     fresh completion roles default to OpenAI GPT-5.6 Luna while
                     embeddings remain dedicated and stored overrides are preserved;
                     incl. sources[] SourceInstance list; Round-4:
                     {threshold_tuning,batch,baseline,campaign} config blocks
                     (tuning observer/campaign/baseline ON; tuning writes review-first
                     unless `auto_apply_confirmed` is explicitly enabled; async Batch
                     opt-in; compatible
                     live OpenAI case/alert Flex preference default ON with truthful
                     standard fallback) +
                     release_updates public GitHub source discovery
                     (default repo + main/Testing refs; configurable and cached;
                     mutable refs remain observation-only) + a separate private-
                     socket supervised-update control plane for signed immutable
                     Stable plans on the supported PostgreSQL Compose profile +
                     storage_lifecycle desired policy (Hot 180d + Warm 90d + desired
                     Glacier from day 270; deletion always off; capability-aware) +
                     caps.max_concurrent + chat_agent (chat loop bounds +
                     indicator-lookup policy + Round 13 `dynamic_starters` [live-data
                     suggested questions, default on]; repaired/clamped on load, never
                     rejected; curated editor Settings → General → Chat assistant;
                     Round 14 tripled the Timeouts and capacity defaults through
                     `chat_limits_version` 2; Round 18 `max_log_reads_per_turn`, the
                     per-question log source read cap, default 40, 1 to 400) + runbooks
                     (Round 14 `RunbookConfig`:
                     enabled, auto_attach, fallback, investigator_guidance, rag_corpus,
                     AI suggest and step drafts, distinct approver, step approvals,
                     review cadence; the retired `playbooks.*` and `rag.use_runbooks`
                     keys are accepted on load: mapped by meaning, read once by
                     the migration, or dropped when they had no effect) +
                     `Secrets.trusted_proxies` (Round 14 `TRUSTED_PROXIES`: the only
                     peers whose forwarded header names the audit client address)
                     + Round 15 `team_activity` (TeamActivityConfig: one switch, on by
                     default; off, the team routes answer `409 team_activity_off`) +
                     `auto_close_review` (AutoCloseReviewConfig: enabled, sample_rate,
                     daily_cap, per_rule_daily_cap, expiry_days; repaired on load, 422
                     on an out-of-range write)
                     + Round 19 `events_routing` (EventsRoutingConfig: `mode` `signal`,
                     the default, or `volume`, the Round 10 routing score gate;
                     `severity_signal`, `mitre_rule_signal`, `asset_criticality_min`,
                     `asset_cooldown_hours`, `attach_save_seconds` and
                     `changed_on_upgrade`, which the load migration sets only when an
                     enabled source declares an Events feed; repaired on load, 422 on an
                     out-of-range write through `api/events_routing_settings.py`) +
                     `BudgetConfig.events_share` (0.6: investigations of event clusters
                     stop at that share of the AI budget)
                     + Round 20 `investigator_logs` (InvestigatorLogsConfig: `mode` `v1`,
                     the default, the case's own source over 24 hours, or `v2`, every
                     browsable source; `sources`, `max_window` (30d), `opening_read`,
                     `max_tool_calls` 8, `max_tokens` 120,000, `timeout_seconds` 300,
                     `enrich_counterparts` (off); repaired on load, 422 on an
                     out-of-range write through `api/investigator_logs_settings.py`),
                     `caps.max_log_reads_per_investigation` (12) and
                     `caps.max_log_reads_per_minute_per_source` (120, the shared
                     per-source limiter), `hunting` (HuntingConfig, the daily event
                     review's plan only: schedule, sources, read and time limits, lead
                     caps, methods, lead triage, watchlist, spend, suppression days;
                     repaired on load and, through `repair_hunting_sources`, on every
                     save in `state._apply_prefs_locked`, so a deleted source never
                     stays in `hunting.sources`; edited only through `PUT /api/hunts/schedule`,
                     `409 hunting_moved` from `PUT /api/settings`) and
                     `NotificationTriggers.on_daily_review` (off)
                     + Round 21 `runbooks.selection` (RunbookSelectionConfig: `mode`
                     `rules`, the default, today's Applies when matcher, or `scored`
                     (Weighted score), `similar` (Similar description) or `ai_shortlist`
                     (AI picks from a shortlist); `min_score`, `similar_min_score`,
                     `similar_margin`, `ai_close_calls_only`, `ai_shortlist_size`,
                     `use_source_techniques`; repaired on load, 422 on an out-of-range
                     write through `api/runbook_selection_settings.py`;
                     `RUNBOOK_SELECTION_AVAILABLE_MODES = ("rules", "scored",
                     "ai_shortlist")` since SIGNOFF I104: G1 leaves out a guided must-not
                     pick Rules makes too, a rule set after the second holdout was read, so
                     Weighted score and AI picks pass every gate there and Similar
                     description misses G10
                     (`engine/runbook_selection_eval/gate.GATES_MISSED_HOLDOUT2`); a stored
                     `similar` reads `rules` on load and a write asking for it answers
                     422) + `Secrets.abusech_auth_key` (Round 21: the
                     URLhaus, ThreatFox and MalwareBazaar providers are queried only once
                     it is set) + the Teams channel's `payload_format` (Round 21:
                     `adaptive_card` for a Workflows webhook, else the older MessageCard)
                     + BrandingConfig.login_*
                     bounded plain-text white-label [validator rejects any `<`, #9];
                     AutomationRule → CaseAutomationRule (alias kept, wire key
                     `threshold_automation` unchanged))
  build_identity.py Non-secret current-build normalization plus immutable Case
                     creation-build and first-append audit/usage stamping; legacy
                     provenance is never backfilled
  constants.py       enums (incl. SourceType/IngestMode/CursorKind + OCSF_VERSION),
                     index names, verdict/role/action types, untrusted fences; Round 20
                     `RECORD_KINDS` (`alert`, `event`, `undeclared`), the read classes of
                     the limiter (`chat`, `investigation`, `review`), `PRE_SEND_STATUS`,
                     `JobKind.HUNT_RUN` (`hunt_run`), `HUNTS_NS` (`hunts`),
                     `HUNT_LEDGER_SURFACE` (`hunt`), `HUNT_ACTOR` (`daily_event_review`)
                     and `NotificationCategory.HUNT_REPORT` (`hunt_report`); Round 21
                     `RUNBOOK_SELECTION_LEDGER_SURFACE` (`runbook_selection`, the usage
                     surface of the one model call AI picks may make; not budget exempt)
  models.py          Pydantic data contracts (Case/AuditDoc/UsageDoc/Cursor/
                     RawEvent/...); Case build provenance is nullable+immutable,
                     `retrieval_history_status` is the authoritative lifetime marker,
                     `retrieval_observation_status` proves a completed measurement,
                     and `knowledge_used` retains its backward-compatible array shape;
                     Round 13 chat starters section (ChatStarter + ChatStarterRef,
                     ChatCatchUp, ChatStartersInfo, ChatStarterEvent) and the
                     `UserPrefs.misc` `chat_suggest_start`/`chat_suggest_follow_ups`
                     switches (absent = on); Round 15 `FeedbackEntry.origin`/`review_id`
                     (the auto-close review grade marker, read through
                     `engine/review_origin.is_review_grade`); Round 16
                     `RiskBreakdown.inputs` (`RiskInputs`: what a score was computed from
                     plus the weights in force; unreadable reads as `None`, so a case
                     reads "not recorded"), `InvestigationView`/`InvestigationsActive`,
                     `TraceSpanDetail` with `TraceSpan.detail`/`cost_basis`, the six
                     `UsageDoc` rate fields with `price_basis`, `CaseEventsPage`/
                     `CaseUsagePage`, `Citation.case_number`, `User.mfa_failed_count`/
                     `mfa_locked_until`, and the `UserPrefs.misc` `whats_new_seen`/
                     `whats_new_auto` keys (absent auto = on); Round 18 `LogEventView`
                     (the View event read); Round 19 `RawEvent.role_declared`,
                     `CaseRouting` and the Case fields `origin_role`, `member_count`,
                     `member_event_millis`, `member_floor_millis` and `routing`,
                     `CaseEventsPage.member_total`, the Logs explorer block after
                     `LogEventView` (`LogQueryParse`, `LogExploreResult`,
                     `LogHistogramResult`, `LogFieldsResult`, `LogFieldCatalog`,
                     `LogValuesResult`, `LogContextResult`), the audit target type `logs`,
                     the runbook trial telemetry, records filter, trials overview, Move
                     back to trial and Performance models, and the
                     `UserPrefs.misc` `table_density`/`time_zone` keys (an unknown value
                     is removed, never rejected); Round 20 `EvidenceEventRef`,
                     `EvidenceQuery` and the evidence item's `event_refs`, `read_refs` and
                     `queries`, `InvestigationRead`, `InvestigationRunRef`,
                     `InvestigationReadsView`, the `InvestigatorLogsComparison` models,
                     `record_kind` on log rows, `ChatResponse.hunt` and the audit target
                     type `hunt`; Round 21 the runbook selection models (`SelectionRecord`,
                     `SelectionFactor`, `SelectionAi`, `RecordedGuidance`,
                     `RecordedAiChoice`, `CaseSelectionFacts` as `Case.selection_facts`
                     [bounded; a case created before it reads "not recorded"],
                     `CaseSelectionComparison`, `SelectionComparison`,
                     `SelectionTrialsAffected`), `RunbookCandidate.group` `in_trial` with
                     `RunbookCandidateTrial` (RBT), and the `UserPrefs.misc` tour keys
                     `tours_seen` (finished tours, at most 30, audited), `tours_offer` (the
                     one-time offer `whats_new.py` stamps on a new account) and
                     `tours_auto` (absent = on)
  models_hunts.py    Round 20 (HUNT, the `models_sources.py` pattern): the hunt outcome,
                     the daily event review's report, leads, schedule, plan reads, metrics
                     and library models (`HuntPromoted` carries `assignee` and
                     `assignee_kept`, whether Promote kept an open case's owner)
  models_health.py   Round 20 (HEALTH): the Health page's reading (`RuntimeHealth`, its
                     sections and checks) and the support summary (`HealthSupportSummary`);
                     Round 21 appends `steps_skipped`, the 46th check, a note that names the
                     fail-open counts of the last hour and never changes the verdict
  models_sources.py  Round 19 (SRC): the Test connection, source page and key check wire
                     models (`SourceTestRequest`, `SourceTestGroupResult`, the stored
                     `SourceTestReport`, `SourceKeyPosture`, `ReceiverStatus`, the parse
                     preview, `SourceInsights`), kept apart from `models.py`; Round 21
                     the insights' `held_back` count (`{count, at_least, latest_at,
                     checked_at}`) and manifests that carry `presets`
  whats_new.py       Round 16 (D7): the newest release-notes update id this build ships
                     (`whats_new_latest.json`, generated by `scripts/build_release_notes.py`),
                     stamped on every new account (`POST /api/users`, the SSO create
                     branch, `POST /api/setup/account`) best effort; fail-open, no model
                     call, one key in the existing `user_prefs` document
  utils.py           dotted_get, time helpers, extract_json, coerce_float, round_half_up,
                     ...
  evidence_fields.py The ONE definition of which raw-record paths count as case
                     evidence: the ECS default projection, the wildcard/whole-record
                     mode, the bulky rule-METADATA drop order, the per-event size
                     budget, and the free-text search-field derivation. Imported by
                     the prompt seam (agents/prompts.render_cluster), the es_query
                     tool and the connector's `contains` filter so the three cannot
                     drift; overridable globally (Preferences) and per source. It
                     never fences — callers pass the projection to `fence_block` (#9)
                     — and is per-cluster evidence only, never an #7 aggregate surface
  ocsf/              OCSF canonical schema: model (OCSFEvent + unmapped/raw_data) ·
                     ecs (ECS→OCSF mapping) · generic_to_ocsf
  connectors/        base (Connector/PullConnector/PushReceiver SPI) · registry
                     (built-ins + tlsoc.connectors entry points) · elastic ·
                     opensearch · wazuh · entity_fields (Round 18: pure entity
                     validation, kind inference, the role fields per kind, one exact
                     clause per field typed from `_field_caps` [term on ip and keyword,
                     the `.keyword` twin of text, CIDR only on ip fields, never a non-IP
                     value on an ip field], the KQL rendering and the Python matcher;
                     compiled as `LogFilterQuery.entity_any` beside `rule_any`; the
                     connectors cache field capabilities 10 min on the read-only client)
                     · filter_grammar (Round 19, ROADMAP HUNT-04: the Logs query
                     language, pure: a moded lexer and parser with UTF-16 positions,
                     `check_query` against field capabilities, `compile_dsl` with bound
                     values, the KQL rendering, `evaluate` (the linear-time Python match
                     for rings and the Demo simulators), `condition_text`/`values_text`,
                     `ISSUE_MESSAGES` and `FieldPolicy.MODEL`); elastic stamps
                     `RawEvent.role_declared` in `_tag_events` and sets
                     `last_poll_window_truncated` (Round 19); since Round 20 its read
                     paths match a data stream's backing index to its feed by the stream's
                     name (`_feed_for_read_index`; the poll path is unchanged)
                     · presets (Round 21, SRC: 16 vendor presets and 10 held rows as
                     trusted, validated data over the connectors already shipped, listed
                     on `ConnectorManifest.presets`; a source stores only
                     `config.preset_id`, which no engine module reads, #3) ·
                     future_dated (Round 21, FIX-D6 and FIX-D7: every poll read is bounded
                     at its start by this server's clock, and one background count per
                     source of the events dated after it, the held-back count, lives in
                     process memory only); base gains `ConnectorManifest.read_support`
                     and `AuthField.generate` (KGD), and receivers/formats the records
                     list (`records_path`) and severity value maps
                     (`clean_severity_value_map`, at most 32 entries, values 0 to 1000,
                     an integer outside that range refused before conversion)
                     · demo (DemoPullConnector: seeded OCSF;
                     TEST-ONLY, directly instantiated by tests, NOT auto-registered —
                     runtime Demo Mode uses demo_sources/demo_runtime) · receivers/ (webhook ·
                     syslog · queues · objectstore · formats · common) — 16 push receivers
  es/                base (ABC) · client (real, two-key; since Round 16 it reads index
                     templates, so an upgraded deployment gains the additive mappings) ·
                     fake (in-memory) · fake_sampling (Round 20, HUNT-10: the in-memory
                     client's opt-in strict mode, a clock and the sampling features the
                     hunting primitives use) · querybuilder · indices (templates +
                     bootstrap; one additive bootstrap extension per contract: audit;
                     config, which since Round 20 adds every missing property of
                     `CONFIG_MAPPING`, among them the eight never-indexed `hunt_*_json`
                     fields; and, since Round 16, cases with `risk_breakdown.inputs`
                     stored and never indexed and an explicit `awaiting_reason`, since
                     Round 19 `member_count` as `long`, and since Round 20
                     `evidence.event_refs`, `evidence.read_refs` and `evidence.queries`,
                     the last stored and never indexed and left out when its mapping
                     cannot be proven, and since Round 21 `selection_facts`, stored and
                     never indexed by the same rule) · source_connection (Round 19, D38: the ONE
                     connection resolver; a key is sent only to the address it was saved
                     for, the client is built from the address the checks compared (a URL
                     parsers read two ways, or an IPv4 address in an unusual numeric form,
                     is refused), and a client that cannot be built is an
                     `UnbuildableLogClient`, never the shared client; an environment
                     `CONNECTOR_SECRETS` key is bound to its source id) + Round 19
                     read-only client methods on `_ro`
                     only (`info_logs`, `authenticate_logs`, `authinfo_logs`,
                     `has_privileges_logs`, `resolve_index_logs`, `index_settings_logs`,
                     `field_caps_logs(include_unmapped=)`)
  llm/               gateway (THE cost-ledger choke point; since Round 16 every ledger
                     row records the rates behind its cost and its `price_basis`) ·
                     providers (Round-4:
                     cache-token extraction + guarded OpenAI `service_tier='flex'` +
                     wired `with_retry`) · pricing (Round-4: `Codex-opus-4-8`
                     corrected $15/$75 → $5/$25 ctx→1M; cache rates applied — read
                     0.1× / write 1.25×[5m]/2×[1h], batch 0.5×; non-cache math
                     byte-identical) · batch (Round-4: `BatchProvider` SPI — Anthropic
                     Message Batches + OpenAI Batch; results UNORDERED → keyed
                     by `custom_id`, one UsageDoc/result at 0.5× #6) · readiness
                     (Round 15: `ai_runtime_status`, whether the router and investigator
                     models can be called with the credentials held; the setup wizard's
                     `ai_runtime_ready`; never a model call)
  tools/             base (MCP-shaped, + ToolTier safety tier) · es_query · enrich ·
                     rag (hybrid BM25+vector retrieval; import/list/get/delete +
                     stats; Round-3 TRUSTED-allowlist fencing — only built-in/verified
                     corpus is trusted, imported docs are fenced UNTRUSTED, #9) ·
                     vectorstore (+ list_documents/list_chunks/delete_document/stats)
  enrichment/        EnrichmentProvider SPI (Round 3): base (ABC + manifest) · registry
                     (built-ins + tlsoc.enrichers entry-point, filtered by toggle+key) ·
                     dispatch (enrich_indicator: type-routed IP/domain/hash/url/email,
                     fail-open, Redis-cached) · aggregate (fuse — default max() byte-
                     identical, weighted fusion opt-in) · providers/ (38 registered
                     classes; +17 in Round 3: abuseipdb · virustotal · greynoise ·
                     shodan · shodan_internetdb · censys · binaryedge · ipinfo · otx ·
                     pulsedive · spur · xforce · urlscan · hibp · projecthoneypot ·
                     abusech [urlhaus/threatfox/malwarebazaar = 3 classes] · rdap;
                     +19 in Round 11: keyless-on circl_hashlookup · dshield · onionoo,
                     keyless-off spamhaus · cymru_mhr · robtex · crt_sh, keyed-off
                     crowdsec · google_safebrowsing · ipqualityscore · ipdata · apivoid ·
                     maltiverse · securitytrails · criminalip · netlas · hybrid_analysis ·
                     metadefender · emailrep; quota-safe keyless ones default-on; every
                     manifest carries setup_steps + example rendered as provider-card
                     setup guides)
  realtime.py        multiplexed SSE EventBus (Round 3): in-process asyncio pub/sub +
                     bounded per-subscriber ring + Last-Event-ID replay + heartbeat;
                     GET /api/events (default ON; polling is the graceful fallback);
                     frames published AFTER save, never before decide(); Round 16
                     `publish_many` (one event, one id, on several topics) and the
                     `case.investigation` frame on `cases`, `cases:{id}` and the new
                     `investigations` topic (ids and enums only); Round 19 `activity: true`
                     on a `case.changed` frame of an Event activity case
  engine/            correlation (multi-strategy + opt-in cross-source linking) ·
                     risk · cost_gate · case_manager (AutoClosePolicy; decide() pure) ·
                     signatures · poller · poller_manager (Round-4: PollerManager IS
                     state.poller — fans out over EVERY enabled PULL source, per
                     {source.id}:{feed.id} cursor + legacy-"primary"-collision guard +
                     per-signature in-flight lock so concurrent sources never dup a
                     case #4; single/zero-source path byte-identical) ·
                     ingest (push/queue → OCSF) · Round 14 runbooks (one feature;
                     the retired playbook engine and reference runbooks are gone):
                     runbook_model (pure: phases/steps, validation, native
                     Markdown, investigator rendering) · runbook_match (pure,
                     deterministic Applies when selection) · runbook_lookup (pure
                     lookup validation + structured binding) · runbook_catalog
                     (library views + governance transitions) · runbook_runs
                     (per-case runs, steps, read-only lookups, AI help; never
                     changes the case, #3) · runbook_migration (one-shot startup
                     conversion of stored legacy procedures) · Round 17 runbook trials:
                     runbook_trial (pure: which versions can be trialled, the
                     as-if-published catalog and population, the pre-verdict preview,
                     the salted sample and its automatic rate, the spend rules on the
                     budget's UTC day, the self-healing end, viewer visibility and the
                     audit row shapes) · runbook_trial_stats (pure: paired figures, the
                     exact McNemar reading with the interim and final thresholds, the
                     People column and the incumbent breakdown, blinding; never a score)
                     · runbook_trial_shadow (the separate investigation: after a first
                     investigation is saved and decided, the pipeline's post-decision
                     hook hands a snapshot to a sampled trial; it runs on an isolated
                     stack beside the live run [own case store, audit, bus, a frozen
                     retrieval view without the trialled runbook, the live connector
                     anchored to the live run's start], through the one gateway on the
                     `runbook_trial` usage surface, inside the daily budget with its own
                     caps, and never writes the live case #3/#6; each step, each dry-run
                     lookup and the run are audited append-only; sampling is serialised
                     so the caps hold, benign shortcuts are counted and never stored;
                     reset cancels it, a restart excludes it, Demo pauses real trials and
                     a real run Demo interrupts is excluded as `demo_paused`;
                     `read_labels` is the one people's-label read) · demo_runbook_trial (Demo only: one
                     in-memory runbook in trial, a copy of a built-in, with deterministic
                     records over the seeded cases, served through a read-only library
                     view beside the real store; never writes the real library or trials)
                     · demo_elastic (Round 18: the Demo "Elasticsearch (ECS logs)" source
                     behind the real ElasticConnector over the in-memory client; read only,
                     never polled, listed with the Demo sources; since Round 19 it serves
                     the `demo_event_logs` corpus in two declared feeds, types
                     `@timestamp` as a date and sets `client.log_date_fields`)
                     · chunking · case_id (customizable
                     case-XXXX nomenclature; KV sequence + template) ·
                     time_windows (Round 12: the ONE window grammar — all time,
                     now-N[d|w|M|y], calendar tokens, ISO ranges — resolved in
                     `SlaPolicy.timezone`; zero-filled calendar buckets, ISO weeks) ·
                     case_aggregate (Round 12: EXACT case/usage aggregation for chat and
                     dashboards — ES composite + calendar date_histogram and SQL GROUP BY
                     push-downs via the optional `CaseRepository.aggregate`, else a
                     bounded streaming fold that keeps only counters; partial results are
                     marked, never presented as exact) ·
                     metrics (verdict/status mix + Round-3 posture: MTTA/MTTR/dwell
                     p50/p90 from status_history, SLA/aging, period-over-period +
                     evidence-qualified case-level knowledge-reference coverage;
                     never quality/per-run; unavailable lifetime history/truncation
                     stay null, not-measured cases stay out of the denominator; Round 16:
                     the pure `sla_case_reading`, the ONE home of the per-case clock
                     rules, `lifecycle_samples`, `mttr_lifecycle` and `mttr_by_decider`
                     behind `GET /api/metrics/explain`) ·
                     mitre_coverage (Case.mitre vs the 697-corpus → per-tactic % +
                     ATT&CK Navigator v4.5 layer export) ·
                     shift_report (deterministic attention queue + SLA/aging + workload
                     + deltas for the forward Standup; aggregate-only #7) ·
                     priority (read-time severity/impact/urgency/priority derivation —
                     advisory, never feeds decide()) ·
                     precedent (pure rule-identity precedent authority: canonical
                     rule_identity · per-rule PrecedentDistribution · evaluate_precedent_signal
                     [EVIDENCE promotion only — rule identity is the gate, similarity alone
                     never qualifies, unconfirmed tier never promotable] ·
                     match_analyst_rule_policy [operator "declared benign" → deterministic
                     $0 close under DecisionBy.ANALYST_POLICY, evaluated BEFORE any verdict
                     so decide() is untouched #3, excluded from every agent-performance
                     statistic and invisible to analyst_confirmed_outcome] ·
                     stratified_selection [round-robin precedent window so one rule's bulk
                     analyst action cannot starve the rest] · evaluate_futility) ·
                     budget (pure pre-flight BudgetGate; over-budget → NEEDS_HUMAN) ·
                     threshold_automation (#3-safe rule actions → HITL proposal) ·
                     threat_context (IOC reputation + MITRE + related cases, fail-open) ·
                     mitre (bundled ATT&CK technique lookup) ·
                     demo_generator (seeded OCSF org+baseline+MITRE storylines) ·
                     demo_runtime (deterministic mock LLM + sandboxed policy — Demo Mode) ·
                     demo_chat (pure Demo chat planner: plays the model for chat turns
                     and report summaries from the real prompts, $0, deterministic;
                     Round 13: answers every starter and case chip from the fenced
                     value, titles, anchored follow-ups) ·
                     chat_starters (Round 13: dynamic $0 starter families over the
                     caller's ChatToolContext and grants: ranking, visit/shift state,
                     catch-up line, case chips, evergreen set; a background refresher
                     for the hunt/auto-close-health readings; never a model call, never
                     a log read #1/#6/#7; case families skipped under object scope) ·
                     report_digest (bounded, deterministic, fenced digest a report
                     summary reads; aggregates only, never raw logs #7) ·
                     threshold_tuner (Round-4: nightly deterministic tuning observer —
                     per-rule FP uses independent analyst-confirmed outcomes only, with
                     Wilson-LB + min-samples + EWMA + shadow-eval; bounded +1
                     correlation-n/severity_floor changes route to a HITL Proposal by
                     default, suppression always does, and explicit confirmed-evidence
                     auto-apply remains opt-in; audit/rollback; NEVER imports
                     decide()/risk/signature; observer default ON) ·
                     campaigns (Round-4: daily deterministic shared-entity graph →
                     full-set reconciled `Campaign` objects, references case_ids only,
                     never re-clusters #4) ·
                     baseline (Round-4: online EWMA/EWMV + 168 hour-of-week buckets +
                     bounded t-digest + modified-z |M|>3.5 + 3×-period warm-up, H=14d;
                     pure producer) · event_detection (Round-4: EVENT-feed cheap-first
                     funnel pre-aggregate→rules→anomaly→batched configured-router detection →
                     candidates re-enter the SAME correlate/decide pipeline #3/#4,
                     #9-fenced, #7 aggregate-only) · forwarding (Round-4: explain_forwarding
                     — read-only auto-forward-gate explainer) · reset (Round-4: tiered
                     cases/sources/factory reset, NEVER wipes env secrets) ·
                     contrast (pure WCAG contrast/AA-foreground utilities for operator
                     branding, dependency-free, fail-open) · sample_analysis (deterministic
                     field-mapping suggestion from a pasted sample record — no LLM, no
                     persistence of the sample itself, #9-safe) · storage_lifecycle
                     (explicit capability preview + Job-only apply; Elasticsearch ILM
                     only for append-only audit+usage; no case rollover/delete/Glacier
                     mutation) ·
                     jobs (durable in-process runner over strict-CAS registry + 5m
                     renewable leases; actor-scoped Inbox/SSE progress, cooperative
                     cancellation, restart recovery, terminal compaction, verified
                     persistent ZIP artifacts; process-local concurrency does not make
                     the application multi-replica safe) · investigation_gate
                     (process-local foreground-priority cap reserving ingest headroom) ·
                     agent_improvement (read-only aggregate comparison of the last 7
                     complete UTC days against the preceding 28; insufficient evidence
                     stays explicit and never becomes a composite score) · Round 15:
                     team_activity (pure fold of audit rows into per-person, per-day work
                     counts for Team activity: structured and legacy rows, people kinds,
                     bulk counts, the acknowledge median, 92-day windows, partial flags;
                     never imported by agents or tools, #7) · case_images (stdlib PNG,
                     JPEG and WebP structure check and metadata strip; never decodes
                     pixels) · auto_close_review (the seeded, capped sampler of automatic
                     closes, the post-decision `ReviewSampler` hook, `None` in replay, and
                     the summary and metrics folds; runs after `apply()`, never touches
                     `decide()` #3) · review_origin (`is_review_grade`, the rollback-safe
                     review-grade marker every statistics consumer reads) · Round 16:
                     risk_explain (pure `explain_risk` and `factors_from_inputs`: the
                     inputs behind a score, recorded as `RiskBreakdown.inputs` beside
                     `compute_risk` at its three call sites; `engine/risk.py` stays
                     byte-identical and a property test holds the two together, #3) ·
                     investigation_registry (process-local, memory-only registry of the
                     queued and running AI runs: trigger, requester, phase, outcome;
                     `case.investigation` frames carry ids and enums only #7; never
                     raises into a run and never feeds a decision #3) · sla_reading (the
                     per-case SLA reading served by the triage route, built on
                     `metrics.sla_case_reading`, the ONE home of the clock rules) · stats
                     (one unrounded Wilson interval for the tuner, the auto-close review
                     and agent improvement). None of the four imports
                     `engine/case_manager.py` (the Round 16 spine guard) · Round 19:
                     events_routing (EVR: the routing predicate for clusters from feeds
                     declared as Events: six signals, `route_decision`, `routing_record`,
                     the Event activity predicate and its history marks, the events share
                     and `EventRoutingContext`; routing only, no model or provider call,
                     every sentence built in code, #3/#6/#9) · case_members (the newest
                     1,000 member references, `member_count`, the eviction floor, hourly
                     attach history and `EventAttachBuffer`) · demo_event_activity (the
                     Demo's three Event activity cases from its declared event records,
                     with the role split and routing counters the seed writes beside them,
                     `DemoRoutingContext` at $0, `connector_reader`) · forwarding (nine
                     gates, the routing keys and the decision as recorded) · log_explore
                     (EVT: the Logs explorer over the read-only connector methods: targets,
                     merged paging with a signed cursor, compact rows, the histogram,
                     field statistics, the catalog, values and context; nothing to a
                     model, #7) · demo_event_logs (the deterministic Demo events corpus,
                     about 5,000 ECS documents over 14 days) · source_test (SRC: Test
                     connection's five groups, C1 to C18 and C21 to C23, the error
                     classifier, stop rules, deadlines, the run registry and the stored
                     report's trimming) · receiver_test and receiver_status (the receiver
                     checks R1 to R6, the parse preview and the process-local receiver
                     state) · source_insights (a source page's volume, polls, cases,
                     feeds, last test and key posture) · source_posture (the key check at
                     save and a refresher that re-checks a key whose last check is over six
                     hours old, started at startup, after a source change and from
                     `GET /api/sources/health`, stopped at shutdown) ·
                     runbook_performance (TRIAL: the pure fold and reader behind a
                     published runbook's Performance view) · demo_inbox (UIX: the Demo
                     Inbox seed) · Round 20: record_kind (LOGS: a record's kind from its
                     feed's declared role, `alert`, `event` or `undeclared`, never guessed)
                     · source_read_limiter (one token bucket per source and process at
                     `caps.max_log_reads_per_minute_per_source`, chat first, then
                     investigations, then the review) · read_audit (the pre-send
                     `ES_QUERY` rows and their outcomes for the readers that list tool
                     steps) · investigator_eval (the offline corpus lane, v1 against v2
                     on HUNT's scenarios) · investigator_mode_trial (the investigator log
                     access comparison on the Round 17 trial machinery, the reserved
                     trial id `@investigator-logs`) · runtime_health (HEALTH: the running
                     process's own figures, memory only, empty after a restart) ·
                     health_assess (pure: the 45-check catalogue, the verdict, the viewer
                     filter and the support summary) · the daily event review (HUNT):
                     hunt_grammar (the model's filter conditions under
                     `FieldPolicy.MODEL`), hunt_primitives (distinct, sequence, first
                     seen, rare, sample, the sweep, the rarity history and hour of week; at
                     most 12 requests a read), hunt_reader (one read per source on the
                     limiter, audited before it is sent), hunt_targets, hunt_rotation,
                     hunt_plan (the read plan and readiness from the stored source tests),
                     hunt_schedule (the 06:00 tick, the strict-CAS day claim, the owner
                     check, pauses and missed days), hunt_jobs, hunt_run (the `hunt_run`
                     handler, the methods and finalize), hunt_scoring and hunt_review
                     (pure: points, caps, lead identity, the random review and the
                     telemetry check), hunt_leads (grades, Promote, suppressions,
                     metrics), hunt_triage (REV-08 lead triage, off by default, on its
                     own tagged ledger and spend guard through the one gateway; its
                     `TriageAudit` stamps each row's `outcome` and `actor_type` when the
                     writer names none),
                     hunt_notify, hunt_standup, hunt_health, demo_hunts (the Demo's seven
                     reports, computed in the background when Demo Mode turns on) and
                     hunt_eval/ (corpus, gate, planner, canaries: the evaluation corpus
                     and the CI gates); correlation `cluster_for_entity` (the trigger reason for
                     a caller-chosen entity) and chat_starters
                     `EVENT_ORIGIN_HISTORY_READ_LIMIT` (200). None of them imports
                     `engine/case_manager.py` at module level · Round 21: runbook_select
                     (RBS: one selector for every place a runbook is chosen, `select` and
                     `select_all` over the method in force: `rules` [the Applies when
                     matcher, unchanged in choice, the default], `scored`, `similar` and
                     `ai_shortlist` [the one method that may ask a model, on close calls
                     only, through the one gateway on the `runbook_selection` surface]; a
                     pick that is not confident attaches for people only and guides
                     nobody; `extract_selection_facts`; compiled Applies when and selection
                     forms cached per definition and by content in
                     `runbook_match.DefinitionCache`; since Round 21 an Applies when rule
                     id starting with `pattern:` is a rule name pattern) ·
                     runbook_selection_eval/ (the offline corpus: the tune split in
                     `corpus.py`, `holdout.json` and `holdout2.json`, each written by an
                     agent that saw no code and pinned by hash; `gate.py` with G1 to G11
                     [since SIGNOFF I104 G1 leaves out a guided must-not pick Rules makes
                     too, `SplitReport.must_not_shared_with_rules`, a rule set after the
                     second holdout was read], `GATES_MISSED` and `GATES_MISSED_HOLDOUT2`;
                     `planner.py` with the
                     scripted, none and adversarial planners; no model call, no log read) ·
                     demo_runbook_selection (the selection facts of the seeded Demo cases)
                     · runbook_trial_running (RBT: the one read-only reader of running
                     runbook trials, for Start runbook, the attach path and the trial
                     chips) · fail_open (FIX-D13: named counts of the background steps
                     allowed to fail, one-minute buckets in process memory, read by the
                     Health note `steps_skipped`); priority `reads_by_severity_values` (a
                     receiver holding a usable severity value map reads by it and ignores
                     its ladder maximum, I12). None of them imports `engine/case_manager.py`
  engine/replay/     the replay harness (Item I): text (the ONE unmeasurability +
                     limitations statement, byte-identical in every output) · params
                     (the submit contract; `extra=forbid` makes a comparison against
                     logged history INEXPRESSIBLE, not merely discouraged) · fixtures
                     (forward capture; bounded slot ring over the SAME shared KV, no new
                     index/table/migration; log-bearing half stored as ONE opaque JSON
                     string so attacker-named fields never become KV field NAMES;
                     the source field-mapping overlay travels with the fixture and a
                     conflicting multi-source cluster is not captured; evicted slots are
                     scrubbed and the purge sweeps the ring's high-water slot space;
                     oversize/overlong fixtures skipped WHOLE; strict content-hash load,
                     mismatch or foreign schema = unavailable, never substituted)
                     · stack (per-CELL isolated stack on the DemoStack pattern with a
                     REAL gateway, a frozen capture-anchored log source, a frozen corpus
                     + memory + enrichment cache, a dual usage store tagging the real
                     ledger with the single low-cardinality `replay` surface [Round 17:
                     the surface and the isolated case store's tags are parameters, so
                     runbook trials reuse them], and a spend
                     limiter checked pre-flight on an estimate) · scoring (offline
                     production `decide()` (#3-safe, read-only), two-sided exact-binomial
                     McNemar over discordant cells, MEASURED self-consistency floor
                     compared NET-against-NET; insufficient evidence ships its counts and
                     no rate/p-value, and never becomes a score) · job (the durable
                     handler; the bound is per JOB, CANCELS rather than overruns, is
                     observed at every CELL boundary, and refuses to resume across a
                     worker restart rather than spend a second ceiling)
  threat/            mitre_techniques.json (bundled ATT&CK, 697 techniques) +
                     refresh_mitre.py + SOURCE.md (data corpus, not live fetch)
  knowledge/         generated Help Center corpus for chat's product answers
                     (app_docs/aliases/console_map/manifest .json — regenerate with
                     `npm run gen:console-map` then scripts/build_app_knowledge.py) +
                     manifest-verified fail-closed loader, BM25F index, $0 answer
  runbooks/library/  the 12 built-in runbooks (package data, read-only, versioned by
                     the release; operator runbooks live in the runbook_library store)
  hunts/             Round 20 (HUNT): catalog.py and usecases/HUC-NN-*.toml (18 hunt use
                     cases with a validator; 9 tested in the gate, 9 drafts) and library.py
                     with library/*.toml (six built-in hunts, the outcome rule, ES|QL for
                     copy); package data
  auth/              passwords (PBKDF2) · tokens (stdlib HS256 JWT) · service
                     (multi-user + 6-role RBAC + permission matrix + require_permission) ·
                     mfa (stdlib RFC-6238 TOTP + recovery codes) · oidc (Google/
                     Microsoft/generic SSO via code-exchange + userinfo) · session_limits
                     (Round 12: the ONE builder of standard vs Remember-me session limits;
                     a remembered session is never looser than ordinary sign-ins)
  notifications/     channel (NotificationChannel SPI) · email (stdlib SMTP, now incl.
                     an SES preset + IAM-key→SMTP-password HMAC ladder) · webhook
                     (Slack/Teams/generic/PagerDuty/Telegram) · resend (Resend HTTPS
                     API channel) ·
                     dispatch (per-condition triggers + dedup/rate-limit/digest) ·
                     templates (stdlib mustache-subset renderer + 6 preloaded,
                     overridable templates, the sixth `daily_review` since Round 20;
                     header_safe/text_safe); Round 20 `dispatch_daily_review`
  middleware/        security_headers · csrf · rate_limit (Starlette middleware)
  agents/            prompts · router · investigator · formatter · chat (ONE engine #5:
                     bounded read-only agent loop + byte-identical compatibility mode) ·
                     chat_protocol (final-header parser, live-text state machine, notices,
                     replay digest, observation shrink) · chat_events (NDJSON stream
                     events + protocol constants) · blocks (answer-block schema,
                     validation, artifact → block materialisation, honest views) ·
                     chat_tools/ (read-only tool registry: logs · cases · metrics ·
                     intel · ops · app_help/app_status · Round 12: stats [`case_stats`,
                     exact counts/breakdowns/comparisons over every case] · periods
                     [`compare` periods + the comparison artifact] · recall
                     [`recall_observation`, reads a shortened observation back, never raw
                     rows] · Round 18: log_entity [`investigate_entity`, the entity
                     profile in one call: matched-as counts, counterparts, a role
                     timeline, the newest events, per-source query blocks with Query DSL,
                     related cases] and `log_fields` [field names per source from the
                     cached caps], plus `entity`/`entity_kind`/`entity_role` and the
                     Round 18 group fields on `search_logs` and `log_stats`, a 7-day
                     entity default with one widen to 30 days, the per-question read cap
                     `chat_agent.max_log_reads_per_turn` and one `ES_QUERY` audit row per
                     source read; per-tool RBAC, whitelisted aggregate observations #7,
                     indicator taint ledger #9) · chat_entity (Round 12: "Ask AI" entity
                     questions — strict per-kind value grammar, server-worded question,
                     value fenced as untrusted, origin `starter`; `prompt_question` also
                     renders Round 13 starter turns) · chat_starter_text (Round 13: the
                     curated starter templates, slot grammars, render/parse, the
                     `entity_ref`-fenced prompt form, reason and catch-up wording) ·
                     chat_role_lookalikes (Round 13: vendored UTS #39 confusables of the
                     role-word letters and the colon, data for the starter role-marker
                     refusal; no new dependency) ·
                     chat_followups (Round 13: pure anchored follow-up selector, at most
                     3 per answer, no model call; `chat_protocol.parse_title` reads the
                     first answer's conversation title) · standup ·
                     graph (LangGraph) · pipeline · common · personas (multi-agent roster)
                     · Round 20: investigator_logs (LOGS: investigator log access v2, one
                     adapter per investigation over the chat log tools and
                     `surrounding_events`, the opening read, the case window and its
                     widening ladder, the read cap, grounded citations and the fail-safe;
                     v1 keeps `es_query` with its pre-send row) · chat_hunt (the hunt
                     outcome: parse, compare with code, blocks) · chat_tools/hunt
                     (`hunt_analyze`, `run_hunt`, `hunt_library`, `hunt_reports`) and the
                     `record_kind` filter on the log lookups
  stores/            base (abstract repositories — backend-agnostic StateStore) ·
                     cases · usage · ledger_claims (ES keyed Audit/Usage first-writer
                     authority in the non-rolling config index; rolling projection
                     recovery across rollover, no new index) · config_store · cursor_store · users (UserStore
                     over KV — multi-user, no new index/table) · sessions
                     (SessionStore over KV — sid registry, idle/absolute/revocation,
                     refresh rotation) · user_prefs (UserPrefsStore over KV — personal
                     saved views/columns/terminology/theme, keyed by user) · memory
                     (MemoryStore over the KVStore — durable operator facts with
                     approved/pending review state; only approved entries are trusted;
                     EsKVStore/SqlKVStore adapters, no new index) · chat_conversations
                     (per-user Workspace transcripts; server history is authoritative on
                     resume; no new index/table; on Elasticsearch it and case_thread write
                     one-way opaque rows, keyed on SQL — see the DEPLOY.md rollback note;
                     Round 12: full-text per-exchange `x-` documents so nothing is
                     truncated or removed, `a-` archive pages, the running conversation
                     summary `s-`, step observations `o-` for the step inspector, and a
                     per-owner live-state `v-` doc for leases/status/unread — every one a
                     fixed set of `chat_`-prefixed fields holding one opaque string) ·
                     chat_feedback (Round 12: per-user answer ratings, one opaque KV doc
                     per user in the `chat_feedback` namespace; never used for training) ·
                     chat_starters (Round 13: per-user suggestion state, one strict-CAS
                     KV doc per user in the `chat_starters` namespace, one opaque
                     `chat_starters_json` field ≤ 8 KB: visit clock, opaque keys,
                     counters, hidden-for-a-day families; never question text; cleared
                     with the user and by factory reset) ·
                     reports (owner-
                     scoped chat reports: one strict-CAS KV doc per report + a per-user
                     index, opaque report_-prefixed fields; no new index/table) ·
                     proposals ·
                     runbook_library (Round 14: every operator runbook version +
                     the migration marker; KV only, no new index/table) ·
                     runbook_runs (per-case runs + the monthly run ledger; KV only)
                     · runbook_trials (Round 17: the `runbook_trials` KV namespace: the
                     current and ended trials per runbook, record pages that stop at
                     2,000 and never evict, a 120-day ring of day counts, an active
                     index; strict CAS, opaque `runbook_trial_`-prefixed fields; cleared
                     by the cases reset; Round 19 adds a `recent` index hint, 90 days and
                     at most 50, for the Trials panel) · source_tests (Round 19: the
                     `source_tests` KV namespace: one secret-free last Test connection
                     report per source, at most 48 KiB, strict CAS, opaque
                     `source_test_`-prefixed fields; cleared by the sources reset and the
                     factory reset) · hunts (Round 20: the `hunts` KV namespace: the daily
                     event review's schedule, report core and detail, the index (90 days,
                     at most 200 rows, and its `expired` list of runs whose report, lead
                     day and metrics documents `HuntStore.purge_expired` removes, 40 a
                     call, at most 200 held), the lead
                     index, lead day documents, metrics months and suppressions; strict
                     CAS, byte bounds with fixed trimming, eight opaque `hunt_*_json`
                     fields; the cases and sources resets remove its reports, leads and
                     metrics and keep the schedule and suppressions, the factory reset
                     clears it, and it is exported in the `hunts` group)
                     · case_files (Round 15: case screenshots in the `case_files` KV
                     namespace: a strict-CAS per-case index, write-once image and
                     thumbnail documents, an organisation usage total; never on the Case
                     document, never read by a model) · auto_close_review (Round 15: the
                     strict-CAS review ledger, one `ledger` document holding a ring of
                     2,000 picks and 90 days of daily counts)
                     · legacy_procedures (read-only decoder of the two retired
                     procedure namespaces for the migration and legacy export) ·
                     8 Round-3 KV stores (same zero-migration pattern, no new index/
                     table): case_thread · case_activity · case_tasks (per-case
                     collaboration #4) · inbox (per-user fan-out, ~200/user ring) ·
                     notif_prefs (in-app #8) · custom_roles (#6) · price_overlay
                     (per-model price overrides #9) · shift_handoff (Standup acks +
                     action items #11) · 4 Round-4 KV stores (same zero-migration
                     pattern): tuning (per-rule FP tuning state + rollback) · campaigns
                     (full-set active-view reconciliation + durable success anchor) ·
                     baseline (per-signature online stats) · batch_jobs (resume-safe,
                     per-`custom_id` retrieved-dedup → exactly-one UsageDoc/result #6) ·
                     jobs (one strict-CAS bounded registry document; self-scoped jobs,
                     leases, intent idempotency, item state, bounded failures,
                     audit-before-visible transitions/reconciliation, and sanitized
                     factory receipt; a privacy failure stays fenced and permits only
                     a fresh authorized factory retry; no new index/table) ·
                     2 Round-5 KV stores (same zero-migration pattern): dashboards
                     (per-user custom dashboards) · rule_versions (rule version ledger +
                     rollback) · noise_counters (Round-7: durable per-hour raw-alert-by-
                     severity tallies backing the Noise-Reduction funnel; Round 19: a
                     sparse hourly role split and routing counters (pooled), a
                     per-source `events_ingested_total`, `read_routing_by_day`
                     and `clear_source`) · custom_models
                     (Round-9: operator-registered self-hosted/LiteLLM OpenAI-compatible
                     models, $0-priced) · audit/audit_log (ES-backed) · sql/ (engine ·
                     models · repositories · vectorstore — SQLite/Postgres+pgvector)
  api/               routes.py (the base router; incl. /sources, /auth+/users+/auth/mfa+
                     /auth/sso, /auth/refresh+/auth/reauth, /sessions+/admin/sessions,
                     /account/me+/me/avatar, /demo/*, /proposals, /settings/schema,
                     POST /chat + per-user /chat/conversations list/detail/rename/delete;
                     Round-4: acknowledge → INVESTIGATING + GET /api/logs [unified
                     scatter-gather over browse-capable sources] + /cases/{id}/forwarding
                     + /sources/health) + **57 `routes_*.py` feature routers** (Round 12 added routes_chat_library and routes_chat_entity; Round 13 added routes_chat_starters; Round 14 added routes_audit, routes_rule_summary and routes_case_runbooks; Round 15 added routes_rbac, routes_team, routes_case_files and routes_auto_close_review; Round 16 added routes_investigations, routes_case_events and routes_case_usage; Round 17 added routes_runbook_trials; Round 18 added routes_log_event; Round 19 added routes_event_activity, routes_logs_explore, routes_nav, routes_source_insights and routes_source_test; Round 20 added routes_health, routes_hunts and routes_investigator_logs; Round 21 added routes_runbook_selection), ALL
                     auto-discovered at boot (`main.py::discover_feature_routers()` walks
                     `app.api.routes_*`, requires a top-level `router: APIRouter` — no
                     manual registration needed): Round-3's routes_metrics ·
                     routes_standup · routes_enrichment · routes_models · routes_inapp ·
                     routes_cases_collab · routes_triage · routes_roles; Round-4's
                     routes_tuning · routes_campaigns · routes_baseline · routes_batch ·
                     routes_reset [deprecated direct mutation returns 410; canonical
                     admin + fresh-auth tiered reset is a Job and never wipes env secrets] ·
                     routes_setup [OOBE first-admin, strong-pw, self-locking]; Round-5's
                     routes_rules [Detection & Rules editor/versioning] ·
                     routes_dashboards [per-user custom dashboards] + **4 more extracted
                     from the base router** — routes_notifications [`/notifications/*`],
                     routes_prefs [`/branding`, `/prefs/*`, `/terminology`, `/views*`],
                     routes_rag [`/rag/*`, `/memory*`; direct RAG import and precedent
                     bootstrap remain executable OpenAPI-deprecated compatibility
                     primitives], routes_search [`/search`; Round 14 moved `/audit` to
                     routes_audit] (none of these paths remain in `routes.py`; there is no
                     `/branding/presets` endpoint). All paths byte-identical across the
                     decomposition; +`POST /api/triage/preview-decision` [rule Test/Preview
                     that NEVER calls decide()/bills the LLM #3/#6] + typed baseline/
                     campaign/batch config endpoints + routes_export [legacy bounded
                     `POST /api/admin/export`; default fresh-auth server-assembled
                     `/api/admin/export/archive` (one fully assembled-before-response ZIP
                     with per-scope NDJSON +
                     terminal manifest); and advanced resumable `/api/admin/export/segment`
                     + `/cancel`; secret-free supported application-state scopes behind
                     `data_export:export`, with bounded cases/audit/usage pages (and the
                     documented KV-catalog materialization limit), ES PIT consistency,
                     actor/scope/snapshot-bound signed cursors, explicit weaker-backend
                     semantics, and Intelligence catalog export (manifest schema 2 since
                     Round 14: the runbook library with every operator version, the
                     read-only legacy procedure groups, safe bundled refs, and
                     `case_runbook_runs` listed with `rows_dropped`); direct archive and
                     segment are executable OpenAPI-deprecated compatibility primitives,
                     while Console/user workflows submit Jobs]
                     + routes_storage
                     [`GET/PUT /api/storage/lifecycle`, pure preview; deprecated direct
                     apply returns 410 and canonical fresh-auth apply is a Job limited
                     to supported owned-state targets];
                     routes_replay [`GET /api/replay/fixtures` catalog METADATA only
                     (never a fixture body — it is unfenced raw log data, #9) +
                     `DELETE /api/replay/fixtures`; running a replay is the
                     `replay_experiment` Job, never an endpoint];
                     routes_runbooks [Round 14: the governed runbook library under
                     `runbooks:read`, `runbooks:manage` and `runbooks:publish`: list (new
                     shape; `?shape=v1` is a one-release read alias), detail, versions,
                     Markdown export, draft save and discard, duplicate, submit,
                     revision-checked publish (optional distinct approver), reject,
                     retire, restore, reviewed, version restore as a draft, import,
                     validate, match preview (changes nothing), metrics; old-shape writes
                     answer `410 runbooks_moved`; audit-first, `409 runbook_demo_readonly`
                     in Demo Mode; targeted reindex stays direct and the full-catalog
                     reindex is executable but OpenAPI-deprecated; Round 19 `GET
                     /api/runbooks/{id}/performance` under `runbooks:read` and
                     `cases:read`] · routes_releases
                     [public Stable/Testing source discovery only] · routes_schedulers
                     [read-only threshold-tuner/campaign/Batch cadence-loop health plus
                     event-driven `baseline_producer` `on_ingest` health] ·
                     routes_telemetry [query-backed, versioned telemetry-gap evidence;
                     connector absence alone never creates a recommendation] ·
                     routes_diagnostics [read-only precedent/migration/auto-close health +
                     per-rule precedent distribution and futility findings] ·
                     routes_analyst_policy [`/api/rules/analyst-policies*` operator
                     "declared benign" CRUD under rules:read/manage] ·
                     routes_jobs [`POST/GET /api/jobs`, self-scoped list/detail/cancel,
                     verified artifact download, related permission-scoped LLM Batch
                     and scheduler projections; successful submit/retry/cancel plus
                     terminal Inbox/SSE are audit-confirmed before response/projection;
                     new local Batch rows freeze a strict,
                     generation-bound effective-`models:read` Inbox audience (max 200),
                     while legacy/unselected rows remain list-only] ·
                     routes_chat [`POST /api/chat/stream` NDJSON, `GET /api/chat/context`,
                     `POST /api/chat/turns/{id}/cancel`, `GET /api/chat/topics/{id}`; the
                     PROCESS-LOCAL turn registry + per-user/global concurrency (12/48
                     since Round 14, was 4/16; 429 `chat_busy`); Round 12: `GET /api/chat/turns/active`, the bounded
                     per-turn event ring + `GET /api/chat/turns/{id}/events?after=`
                     rejoin, owner-only `chat.turn` SSE frames, lease heartbeat,
                     `POST /api/chat/turns/{id}/seen` (an outcome shown on one console:
                     owner-only `chat.read` naming the turn, stores nothing),
                     server-side report save from the answer header; `/api/chat`
                     delegates here] · routes_chat_library [Round 12: answer feedback,
                     step inspector, message paging, mark-read (+ owner-only
                     `chat.read` SSE frame)] · routes_chat_entity
                     [Round 12: `POST /api/chat/entity-question` for Ask AI chips] ·
                     routes_chat_starters [Round 13: `GET /api/chat/starters`
                     (home/thread/case suggestions, 60 s per-caller cache, pure read, no
                     audit) + `POST /api/chat/starters/events` (viewed/used/dismissed,
                     opaque keys, 30/min)] ·
                     routes_audit [Round 14: `GET /api/audit` (scopes, search,
                     signed cursor, honest totals; every old parameter keeps its
                     meaning), `/api/audit/count`, `/api/audit/records/{record_id}`;
                     audit:view; Demo split; coalesced `audit_view` rows] ·
                     routes_rule_summary [Round 14: `GET /api/rules/summary`, one rule's
                     picture in seven sections, each with its own grant and status; exact
                     where a source counts all of its data, "at least" where it cannot (a
                     live-tail ring, a sample, a failed shard), a top list the store
                     approximates across shards said so; cases all time; no model call] ·
                     routes_case_runbooks [Round 14: runbook runs on a case (attach,
                     steps, approvals, read-only lookups under the caller's grants, the
                     AI draft and suggestion), `POST /api/runbooks/progress` and
                     `/lookup-test`; audit-first; `case.runbook` frames on `runbooks`] ·
                     routes_runbook_trials [Round 17: `GET /api/runbooks/{id}/trial`
                     (the reading, both arms, the People column; costs need `cost:view`;
                     60 s per-viewer cache), `/trial/records` (blinded, signed cursor),
                     `/trial/preview`, and Start trial and Stop trial under
                     `runbooks:publish`; an ineligible version answers `422
                     runbook_trial_ineligible`; audit-first; Round 19: `/trial/telemetry`,
                     records filters with a keyset cursor, the preview's `mode=start|return`
                     and estimates, `POST /api/runbooks/{id}/return-to-trial` under
                     `runbooks:publish` (library first, then the trial, an audited revert
                     when the trial cannot start; four audit actions) and `GET
                     /api/runbook-trials` (running and recently ended trials)] ·
                     routes_rbac [Round 15: `GET/PUT /api/rbac`, the role-based access
                     switch: stored Super admin role, strict fresh sign-in, audited as a
                     settings change to RBAC; `PUT /api/settings` answers `409
                     rbac_switch_moved`] · routes_team [Round 15: `GET /api/team/activity`,
                     `/people`, `/people/{username}/events` under `team:view`, a role floor
                     while RBAC is off, the `team_activity` switch, 60 s per-viewer cache,
                     coalesced `team.viewed` rows] · routes_case_files [Round 15: list,
                     add, delete and serve case screenshots; a 3 MiB bounded route class,
                     dedup, per-person rate bound, strict content headers, audit-first] ·
                     routes_auto_close_review [Round 15: `POST /api/cases/{id}/review`
                     (audit first, one grade, never the case's status or disposition),
                     `GET /api/cases/{id}/review` (one case's review state, repaired
                     on read), `GET /api/auto-close-review/summary`, `GET
                     /api/metrics/auto-close-review`; `case.review` frames] ·
                     routes_investigations [Round 16: `GET /api/investigations/active`
                     under `cases:read`, the queued, running and recently finished AI
                     runs from the process-local registry (`process_local: true`), the
                     requester's name only for `users:manage`, the Demo registry while
                     Demo is on] · routes_case_events [Round 16: `GET
                     /api/cases/{id}/events` under `cases:read` and `sources:read`, the
                     case's own raw events re-read through `fetch_by_keys` (index
                     and id together) or `fetch_by_ids` on the read-only client
                     (#1), paged, with `aged_out`,
                     `push_source_not_retrievable` or `source_unavailable`; coalesced
                     `case.events_viewed` rows] · routes_case_usage [Round 16: `GET
                     /api/cases/{id}/usage` under `cases:read` and `cost:view`, the case's
                     ledger rows with investigation, case chat and other totals,
                     reconciled against `token_cost`; reads the ledger only, #6] ·
                     routes_log_event [Round 18: `GET /api/logs/event?source_id=&id=&index=`
                     under `sources:read`, one raw event for the View event sheet, re-read
                     with `fetch_by_keys` or `fetch_by_ids` on the read-only client (#1) or
                     from a push ring, `not_found`, `source_unavailable` or `aged_out`,
                     Demo-aware, coalesced `logs.event_viewed` rows, never sent to a
                     model] ·
                     routes_event_activity [Round 19: `GET /api/events-routing`
                     (`cases:read`; source names need `sources:read`) and the Event
                     activity actions `POST /api/cases/{id}/event-activity/suppression`
                     (`cases:write`, a pending proposal from a sample of the case's own
                     events) and `/allowlist` (`settings:manage`), each audited before it
                     is saved; `409 event_activity_required`, `409 single_rule_required`,
                     `409 rule_is_module` (the allowlist, for a value read from the
                     default rule field `event.module`, which the triage read reports as
                     `rule_kind`), `422 events_not_readable` and `422
                     suppression_not_derivable`; beside
                     it the forwarding explainer adds the routing keys, `recorded` and
                     `unknown_reason`, `Case.routing` carries `held`, and the triage SLA
                     reading adds `start_source`] · routes_logs_explore [Round 19: the
                     Logs explorer, seven routes under `/api/logs/explore` (`POST parse`, `search`,
                     `histogram`, `fields`, `values`; `GET catalog`, `context`) under
                     `sources:read` on the read-only client (#1): a signed cursor, a newer
                     call on the same viewer, route and lane supersedes the one in flight
                     (`409 logs_superseded`), at most 12 calls in flight per viewer and
                     32 per process
                     (`429 logs_busy`), one coalesced `logs.searched` row per viewer,
                     query and sources every ten minutes; never sent to a model] ·
                     routes_source_test [Round 19: `POST /api/sources/test`
                     (`sources:manage`, one group a request under one `run_id`, one
                     `source.tested` row a request), `GET /api/sources/{id}/test`
                     (`sources:read`, the stored report), `POST /api/sources/parse-preview`
                     (never ingests) and the key checks a save calls (`422
                     source_key_too_powerful`, `422 source_key_required`)] ·
                     routes_source_insights [Round 19: `GET /api/sources/{id}/insights`
                     under `sources:read`, its cases block under `cases:read`] ·
                     routes_nav [Round 19: `GET /api/nav/counts`, the Approvals rail count
                     under `proposals:read`, never audited, 0 when the store cannot be
                     read] · case_labels and events_routing_settings (Round 19 helpers, not
                     routers: Knowledge's resolved-case labels and the Event routing
                     settings checks) ·
                     routes_investigator_logs [Round 20: `GET
                     /api/cases/{case_id}/investigation-reads` under `cases:read` (one
                     run's reads from the case's audit rows; queries, Logs links and event
                     references need `sources:read`; never audited) and the comparison,
                     `GET /api/investigator-logs/comparison` (`settings:read` and
                     `cases:read`) and `POST .../start` and `/stop` (`settings:manage`,
                     audited first); investigator_logs_settings is its write check, not a
                     router] · routes_hunts [Round 20: 21 routes under `/api/hunts`
                     (`hunts:read`, `hunts:run`, `hunts:manage`, with role floors while
                     RBAC is off, `403 hunts_role_required`): the schedule and its plan,
                     preview, enable (a fresh sign-in and `sources:read`) and disable, Run
                     now (`POST /runs`, `202`), reports, their rows, downloads and purge,
                     leads, grades, Promote and Investigate, suppressions, metrics and the
                     library; every write audited first; `api/routes.py` serves the `hunts`
                     realtime topic, `api/routes_jobs.py` refuses `hunt_run` (`422
                     hunt_run_not_submittable`) and `api/routes_standup.py` adds
                     `daily_review`] · routes_health [Round 20: `GET /api/health/runtime`
                     and `GET /api/health/runtime/support` under `settings:read` (each
                     group, field and check also needs its own grant), one shared reading
                     built at most every 5 seconds, writing nothing and calling no network;
                     the support summary after one coalesced `health.support_copied` row
                     per viewer every ten minutes] · routes_runbook_selection [Round 21:
                     three read routes that call no model, write nothing and are not
                     audited: `GET /api/cases/{case_id}/runbooks/selection` (`runbooks:read`
                     and `cases:read`, each method's pick on the case now), `POST
                     /api/runbook-selection/compare` (every method over the last 500 cases
                     of 30 days, before the verdict, in a worker thread under a process
                     limiter of 2, `429 runbook_compare_busy`, a 30 s cache per viewer and
                     body; the AI estimate's dollars need `cost:view`) and `GET
                     /api/runbook-selection/trials-affected` (`settings:read`, the running
                     trials a change of method would end); runbook_selection_settings is
                     the `PUT /api/settings` write check, not a router: 422 on an
                     out-of-range block or a method this release does not offer,
                     `runbooks.selection: null` changes nothing, and in Demo Mode a change
                     of method is held in the Demo run and never stored] ·
                     routes_reports [`/api/reports*` owner-scoped reports,
                     server-resolved add, one-call AI summary with dry-run estimate;
                     Round 12: `from-answer`, `from-conversation`, 60 items,
                     "(continued)" sections] ·
                     mounted in main.py · deps (require_auth + require_permission +
                     require_fresh_auth + custom-role union enforcement + session check;
                     since Round 16 the server-side forced password change, `403
                     password_change_required` outside a short self-service list) ·
                     cost_text (Round 16: read-time withholding of the spend figure in the
                     timeout, decision, runbook AI and budget refusal audit rows for a
                     viewer without `cost:view`; evidence and other rows never rewritten) ·
                     state.py (DI hub; exposes enrichment_registry + event_bus; since Round
                     16 the investigation registry and the per-case write locks, real and
                     Demo; since Round 20 the per-source read limiter, the Health sampler and
                     the fourth scheduler loop, `_hunt_scheduler_loop`, with its
                     `daily_event_review` health row) · main.py
backend/tests/       offline tests (fake ES + mock LLM; SQL store on SQLite) — green
                     (Round 21 helpers, never shipped: runbook_selection_golden.py, the
                     golden Rules table, and runbook_selection_digest.py, the digest of
                     every selection output pinned from `08248fa4` for I13)
webui/               PRIMARY surface: standalone Vite+React+TS+Tailwind+shadcn/Radix SPA
  package.json       Node 22; Tailwind + Radix primitives; `npm run build` bundles the
                     version-matched Help Center, then runs tsc --noEmit + Vite
  src/               main.tsx · styles/theme.css (design tokens + Round-3 allow-listed
                     theme tokens + material chrome vars + Round-5: Radix slate+blue base +
                     3 orthogonal semantic axes severity/status/verdict each token/-fg/-text,
                     MEASURED WCAG-AA both themes, Okabe-Ito+viridis chart ramps, self-hosted
                     Inter+JetBrains Mono) · ui/* (shadcn/Radix primitives) · soc/
                     (App/AppShell/router/nav/theme/auth; Round-5: registry.tsx [the single
                     FEATURES[] registry deriving nav+routes+palette] · rules/* [Detection &
                     Rules home + polymorphic editor + condition builder] · dashboard/*
                     [custom-dashboard builder/grid/widget registry, LAZY react-grid-layout] ·
                     hooks/*; pages/* incl. Users/Security/Approvals/Knowledge/Memory + Round-3
                     Models/Roles/Inbox + Analytics (Metrics tabs Operational/Performance/
                     Posture, deep-linkable; Agent effectiveness and Cost are their own
                     pages since Round 14) + Jobs (personal durable application work,
                     related permission-scoped LLM Batch rows with bounded new-job Inbox
                     audience/outbox projection, list-only scheduler health;
                     global SSE observer + polling fallback + deduplicated terminal toasts;
                     Effectiveness owns the full Agent-health diagnostics while Overview
                     is degradation-only; Cost exposes actual Standard/Flex/Batch/
                     Unconfirmed ledger tiers) + CaseDetail chips/trace/collab +
                     CaseManager (canonical detail workspace; Active/Mine/Review/All
                     split-pane queue, persisted accessible desktop resize, selection +
                     permission-gated bulk work submitted as immutable background-job
                     snapshots; since Round 16 no page header, the `[` queue fold and
                     the counted empty pane, and a six-tab detail (Summary (the Brief
                     until Round 17), Evidence, AI investigation, Response, Activity, Chat
                     on Alt+1 to Alt+6; Round 17 `casedetail/summary/**` draws the
                     Summary as Panel modules with two side sheets) under a
                     118 px header with the case facts inspector (`]`); Cases list
                     hands an opened row to the exact Case Manager record) + Chat
                     (searchable 264px desktop history rail/mobile Sheet, newest-first
                     durable per-user transcripts, one docked composer; Case Manager
                     chat stays separate and case-scoped) + Reports.tsx (the Reports
                     library route) + chat-activity/** (Round 12: the tiny ENTRY-SAFE
                     activity store [useSyncExternalStore] behind the chat-nav glyph,
                     the optional brand ring, the tab-title prefix and the "Answer ready"
                     notice; ActivityEffects is lazy) + chat/** (the lazy chat package:
                     turn-runner [Round 12: module-level runs that DETACH instead of
                     aborting on navigation and re-attach via the event ring],
                     chat-api/ndjson/
                     stream-events, useChatEngine/useChatConversations/useChatContext,
                     composer/, message/, workspace/, empty/, shortcuts/, blocks/ [answer
                     renderers + chart kit], report/ [panel, library, exports], starters/
                     [Round 13: useChatStarters, StartScreen, StarterCard, CatchUpLine,
                     ThreadCatchUp, CategoryPills, CaseStarterChips, greeting]) +
                     Docs (same-origin, version-matched Help Center discovery hub) +
                     Round 14: Dashboards.tsx (the Dashboards library and boards:
                     dashboard/Library, BoardView, builtins.ts with the four built-ins) ·
                     Audit.tsx + components/audit/** (scopes, inspector side sheet, export
                     dialog on the audit_export job) · RuleLink + RuleSheet (one rule sheet
                     from every rule name) · Runbooks.tsx + runbooks/** (editor/, run/,
                     shared/; Round 17 trial/: the lazy TrialPanel [reading, comparison,
                     disagreements, People, incumbents, rules, sampled cases], the Start,
                     Stop and Publish-from-trial dialogs, useTrialView, text and explain)
                     + Personas.tsx + casedetail/RunbookPanel (the Response tab and
                     the Next step card); the Scans page is gone (`#/scans` redirects to
                     Case Manager's Closed by the AI agent filter) + Round 15:
                     TeamActivity.tsx + team/** (per-day chart, person sheet; since Round
                     19 the shared range picker in whole days and the range in the
                     address; lib/api-team.ts, lib/types-team.ts) · RbacSwitchPanel.tsx (the
                     Role-based access group on Roles & permissions; lib/api-rbac.ts) ·
                     casedetail/files/** (screenshot gallery and lightbox, drop zone and
                     paste, upload queue, canvas re-encode; lib/api-case-files.ts) ·
                     casedetail/review/ReviewCard.tsx (the auto-close review card;
                     lib/api-reviews.ts) · effectiveness/AutoCloseReviewModule.tsx (the
                     Agent effectiveness module) + Round 16: investigations/** (the AI run
                     store behind an entry-safe `count.ts`, AiRunChip, AiRunPopover,
                     AiRunMark, AiQueueNotice, AiRunCloseNotice, ReinvestigateDialog,
                     aiRunText, announce; lib/api-investigations.ts) · whats-new/** (the
                     entry-safe WhatsNewGate, the lazy WhatsNewHost and WhatsNewDialog,
                     decide.ts, the ReleaseRail, HighlightRow and ReleaseFigure, the
                     generated release-notes.gen.json) + WhatsNew.tsx (the Communication
                     page) · design-system/explain/** (ExplainTrigger, ExplainPanel; its
                     own subpath, never the entry) + lib/explain/** (the builders that
                     print explain.contract.json: risk, decision, triage, sla, stats, cost,
                     rounding, times, text) · components/metrics-explain/** (MetricExplain,
                     TimingExplain, SamplesSheet; lib/api-metrics-explain.ts) ·
                     casedetail/explain/** (RiskExplain, RiskDerivation, DecisionExplain,
                     FactExplain) · casedetail/records/** (CaseEvents, CaseUsageButton,
                     AllFieldsSheet, FindingsList, AwaitingReason, NotificationsSent,
                     usageFormula; lib/api-case-records.ts) · casedetail/EvidencePanel,
                     triageReads, caseSheet (Round 17: the case's own side sheets) ·
                     casedetail/summary/** (Round 17: SummaryPanel, SummaryModule,
                     DecisionRecordSheet, BuildStorySheet, model; Round 18 redrew it as a
                     visual overview: SituationBand [gate meter, risk composition, SLA
                     clocks], AiSummaryModule [key findings], ResponseModule,
                     AttackChainModule, ActivityModule [two lanes], ScopeModule,
                     RelatedModule, parts, the pure *-model.ts files and
                     useSummaryEvents [the lazy `/events?limit=50` read under
                     `sources:read`]) · lib/attack-tactics.ts (Round 18: the ATT&CK tactic
                     order, its own lazy chunk) · design-system/panel-link (Round 18: one
                     PanelLink grammar, its own subpath) ·
                     components/JsonTree (moved from the case
                     page) · components/auth/ssoErrors.ts (fixed sentences for each
                     `sso_error` code; ThemeModePill is gone) · Round 17 (R17-SIGN):
                     components/auth/LoginAuthBackdrop (its own lazy chunk) and
                     ShineButton restored, OtpCodeInput (one code field drawn as
                     boxes, 3+3 for the default six digits and up to 4+4 for
                     eight), CodeStep and ReauthCode (lazy chunks: the Enter your code
                     step and the Confirm your identity code entry) and codeChecks ·
                     skip-link.ts · hooks/useElementWidth ·
                     sources-primary.ts (`canBePrimary`) + Round 19: sources/** (SRC, lazy:
                     SourcePage [seven tabs, `#/sources?sourceId=&tab=`], page/ [Overview,
                     Configuration, the Demo summary, openEvent on the one EventSheet],
                     sections/, test/ [TestPanel, useSourceTestRun, CheckRow, evidence,
                     SampleViewer, copyReport], add/ [AddSourceFlow, AddSourceSteps,
                     WizardSourceFlow], draft, save, status, explain; lib/api-sources.ts,
                     lib/types-sources.ts; the SourceEditor dialog is retired, the
                     ConnectorPicker rewritten and lib/connectors.ts gone) ·
                     components/logs/** (EVT: EventTable [the one event table, for Logs,
                     case Evidence and a source's Events tab (which reads the explorer's
                     search): column registry, windowed above 400 rows, one tab stop],
                     EventSheet [the one
                     event viewer, Surrounding events], LogLevelBadge, event-columns,
                     event-fields, SurroundingEvents, EventPhoneList, SearchInLogs,
                     source-types, and explorer/** [LogsExplorer, QueryBar, SourceStrip,
                     VolumeChart, FieldSidebar, EntityBand, compose, live-tail,
                     explorer-url, legacy-link]; lib/api-logs.ts, lib/types-logs.ts,
                     lib/query-text.ts with its golden table query-text.contract.json;
                     UnifiedLogsSheet, LogEventSheet and SourceLogsSheet are gone) · Event
                     activity (EVR:
                     casedetail/queue-events, casedetail/records/EventActivityActions,
                     settings/event-routing, EventRoutingPanel, NoiseEventLane,
                     BudgetEventsShare; lib/case-members.ts, lib/api-events-routing.ts,
                     lib/events-share.ts, lib/explain/events.ts) · runbooks/trial/**
                     (TRIAL: TrialChooser, MoveBackDialog, TrialProgress,
                     TrialTelemetryView with TrialOutcomes, TrialBreakdownsView,
                     TrialOverTime, TrialSample and TrialCharts, CaseInspector,
                     useTrialTelemetry, explain-telemetry), runbooks/performance/**,
                     runbooks/library/TrialsPanel, runbooks/shared/TrialsLinkRow and
                     runbooks/editor/trialAffordance; the in-memory NavOpts `runbookView`,
                     `trialTab`, `runbookAction` and `runbookPanel`, and the Team `range`
                     address key (`#/team?range=`) ·
                     UI foundations (UIF): lib/time.ts (`@/lib/time`, lazy only, the
                     viewer's zone), soc/appearance.ts (table density and time zone),
                     TimeText, ui/side-sheet.tsx (SideSheet `inspector` and `task`),
                     CaseStatus (badges.tsx), DemoNotice, SeverityWord and the console
                     grammar guard's per-package allow files (`__tests__/guard-allow/`) ·
                     UIX: LoadingNumeral, strip-density, DelayedLoadingState,
                     ReleaseDetails (the lazy release popover body), nav-counts/ (the
                     Approvals rail count; lib/api-nav.ts), hooks/useDelayedFlag and
                     useRowPad, `__tests__/uix-files.ts` with the copy-spelling and
                     relative-time guards; TimeRangePicker `custom: 'days'` and
                     `showCodes` (off unless a page opts in); ui/select.tsx makes the page
                     inert while a list is open; DemoProvider remembers its last answer for
                     layout only (`soc.demo.active-hint`) and DemoIndicator reserves the
                     chip's place + Round 20: chat/** rebuilt (CHATUI: one centred column;
                     message/ProcessLine, process-text, ActionRow, AnswerList,
                     AssistantMark, late-content; blocks/BlockFrame and
                     placeholder-geometry, renderers/RecordKind, KindView and EventList,
                     charts/KindShare; workspace/StartLayout, InspectorHost, ScopeLine and
                     useDockGlide; composer/OfflineLine; lead.ts and field-text.ts;
                     record-kind-words.ts over `@/lib/record-kind`) · lib/record-kind.ts
                     (LOGS: the one home of the kind words, filter words and glyph names)
                     and components/logs/RecordKindGlyph · pages/casedetail/reads/** (the
                     AI investigation tab's read list) and casedetail/records/FindingRefs ·
                     pages/settings/investigator-logs.tsx with its comparison panel and
                     explain; lib/api-investigator-logs.ts · hunts/** (HUNT, lazy: the
                     Hunts page with Reports, Leads, Schedule and Metrics, the lead card and
                     actions, the enable dialog; the `hunts` registry child of Workspace),
                     lib/api-hunts.ts, types-hunts.ts, hunt-prompts.ts (the six hunt
                     promptbooks), hunt-zone.ts and soc/jobs/job-kind.ts · health/**
                     (HEALTH, lazy: HealthSection, HealthToolbar, StatusPanel,
                     SubsystemStrip, HealthTrend, CopyDiagnostics, useRuntimeHealth, copy,
                     format, explain, health-view, parts, groups/**) with
                     pages/settings/health.tsx, lib/types-health.ts, lib/api-health.ts and
                     lib/provider-labels.ts + Round 21: runbooks/selection/** (RBS:
                     SelectionCards, ConfirmMethodChange, CompareMethodsSheet, WhySelection,
                     SelectionDetailsSheet, OtherMethods, FactorBars, method-words, config,
                     case-line, factor-text) with pages/settings/runbooks-selection.tsx (How
                     a runbook is chosen, its own lazy chunk) and lib/explain/selection.ts
                     · runbooks/run/picker.ts (RBT: Start runbook's pure picker rules, the
                     In trial group and the one pre-selection rule) · key-guides/** (KGD:
                     KeyGuideTrigger, KeyGuidePanel, GuideFigure, HowToConnect,
                     ConnectorGuideList, GeneratedSecret, SetupHelpText, core, lookup,
                     patterns, token, read-support, marks and the generated
                     guides.gen.json and guide-index.gen.json; lazy behind each trigger,
                     never on first paint) · tours/** (TOUR: the engine [runner, plan,
                     place, anchors, layers, marker, storage, entry], TourHost, TourCard,
                     TourSheet, Spotlight, OfferToast, TourStart, ToursPanel, copy,
                     catalog.json and catalog.ts [the one source of tour ids, which the
                     release notes generator and a backend parity test read too] and the
                     seven tours under defs/), soc/onboarding.ts (helpers What's new and the
                     tours share) and whats-new/OnboardingHosts.tsx (the lazy hosts the
                     entry gate loads) · sources/ presets.ts, preset-lookup.ts, PresetMark,
                     add/PresetSetup and ParsePreviewPanel, browse/BrowseConnectors,
                     ConnectorDetail and GuideSlot, sections/PushRoleSection and
                     sections/severity-values.contract.json (the golden table of usable
                     severity values that a backend test and a Console test both read,
                     I18) · design-system/category-mark.tsx, assets/category-marks.ts and
                     mark-geometry.tsx (SRC: ten category marks beside ten redrawn source
                     marks, no vendor logos, lazy only) · UIL: components/RegionLoadingState
                     (useLoadingTurn) and PageBodyFrame · UIG1: components/fact-words,
                     system-states and pages/casedetail/queue-rail.ts · UIG2:
                     components/kpi-strip-phone.ts, components/logs/explorer/source-width.ts
                     and hunts/page-wait.ts +
                     settings/* data-driven section files grouped into five panels [was a
                     2673-line god-file, now a section registry; includes Organization
                     Storage & retention capability/status/preview/apply]; components/* incl. Can RBAC
                     guard, MfaSetupCard, QRCode, NotificationsEditor, RiskGauge, palette +
                     Round-3 NavSidebar, NotificationBell, GlassSurface, SettingsGrid/Card,
                     theme-tokens resolver, MitreHeatmap, TraceTimeline,
                     CaseThread, EnrichmentProvidersEditor, BrandingEditor + ~15 Round-5
                     shared primitives Field/SegmentedControl/ConfirmDialog/NumberField/
                     LabeledSlider/SecretField/TagInput/IconButton/PageContainer/
                     TimeRangePicker/collapsible/typography) · lib/ (api etc.) · test/
  Dockerfile         nginx image (tlsoc-webui) with the /api proxy
archive/             FROZEN legacy code (not built/tested/shipped) — see archive/README.md
  kibana-plugin/     the retired Kibana plugin (tlsoc_agentic_triage/ + dist/ + BUILD.md)
deploy/              docker-compose.agnostic.yml (Postgres+Redis+backend+webui) ·
                     docker-compose.tlsoc.yml (legacy ELK merge) · mappings/ (Round 19:
                     tlsoc-agent-cases.template.json gains `member_count` as `long`; Round
                     20 the evidence references; Round 21 `selection_facts`, stored and
                     never indexed) ·
                     dashboards/
docs/                USAGE.md · TROUBLESHOOTING.md · ENVIRONMENT.md · VIGIL_STUDY.md ·
                     HANDOFF.md · research/2026-06-round2/ · research/2026-06-round3/
                     (PROPOSAL.md + IMPLEMENTATION.md) · research/2026-07-round4/
                     (PROPOSAL.md + RESEARCH-SYNTHESIS.md + understand/ maps +
                     IMPLEMENTATION.md) · research/2026-07-round5/ (PROPOSAL.md +
                     DESIGN_STANDARD.md + IMPLEMENTATION.md + AUDIT_FINDINGS.md +
                     RESEARCH_* + understand/ maps) · releases/notes/<version>.json
                     (Round 16: the curated What's new notes, schema 1, one file per
                     release, kept out of the Help Center bundle) ·
                     research/2026-11-round16/ (SPEC.md, research/, review/bug-hunt.md,
                     acceptance/) · research/2026-12-round19/ (Round 19: one folder per
                     package with its SPEC (and, for all but ui-foundations, its critique
                     and part two hand-off; measurement scripts in events, events-routing,
                     sources and ui; ui/AS-BUILT.md), and hunting/PLAN.md) ·
                     research/2026-12-round20/ (Round 20: logs, hunt, chatui, health and
                     rel, each with its SPEC, critique, hand-offs and as-built notes) ·
                     research/2026-12-round21/ (Round 21: the seven research notes, PLAN,
                     SIGNOFF, the wave, W3FIX and INT records, the entry ledger and one
                     folder per package with its SPEC, critique, as-built note and
                     measurement scripts; its README indexes it) · guides/keys/*.toml
                     (Round 21, KGD: the key guide data, one file per guide, outside the
                     Help Center build) · stylesheets/fonts/ (Round 20: the Help
                     Center's self-hosted JetBrains
                     Mono and Inter, the Console's Fontsource WOFF2 files, with their SIL
                     Open Font License texts)
scripts/             Round 16 build_release_notes.py (stdlib generator with `--check`:
                     writes webui/src/soc/whats-new/release-notes.gen.json,
                     backend/app/whats_new_latest.json and docs/releases/whats-new.md;
                     rejects HTML, raw URLs and hidden characters) beside check_version,
                     check_docs, build_docs_bundle (the `/docs/<old line>/` redirect stubs),
                     build_app_knowledge and the rollback lane; the read-only operator
                     probes probe_entity_fields.py (Round 18), probe_source_test.py and
                     probe_log_explore.py (Round 19) and probe_hunt_sampling.py (Round 20),
                     which CI cannot run without a real cluster; Round 20
                     build_hunt_usecases.py (writes docs/analyst/hunt-use-cases.md,
                     `--check` in CI), measure_investigator_tokens.py and screenshots/
                     (REL: the documentation screenshot pipeline, take.py, capture.mjs,
                     manifest.json and steps.json; never shipped); Round 21
                     build_key_guides.py (the key guides from `docs/guides/keys/*.toml`:
                     the schematic drawings, `docs/sources/keys.md`,
                     `docs/administration/keys.md` and the Console's guide data, `--check`
                     in CI) with test_build_key_guides.py, check_guide_links.py (the guides'
                     official links over the network, by hand before a release, never in
                     CI) and measure_runbook_selection.py (the RBS D-20 timings against
                     their design targets)
.env.example  README.md  DEPLOY.md  COMPATIBILITY.md  AGENTS.md  Journal.md  ROADMAP.md
LICENSE       Apache-2.0 (Round 16), with byte-identical copies in backend/ and updater/
```

## 5. The 12 non-negotiables (never regress these)

1. Read-only, scoped ES key for the agent's log access; **never** `kibana_system`
   or the `elastic` superuser. Two physically separate ES clients
   (`es/client.py`): `_ro` (read-only `all-logs-*`) and `_mgmt` (`tlsoc-agent-*`).
2. Every agent action audited, append-only (`tlsoc-agent-audit-*`).
3. Verdict from the LLM; **the close/escalate decision is made by deterministic
   code against the operator-configured `AutoClosePolicy`** — never by raw LLM
   output and never by runbook text (`engine/case_manager.py`, `decide()` is a pure
   fn over `(verdict, confidence, risk_score, policy)`). Auto-close is a tunable,
   per-verdict-class policy (enable/min-confidence/max-risk/objection-window):
   FALSE_POSITIVE on above a bar by default; **TRUE_POSITIVE auto-close is an
   explicit opt-in, OFF by default**; **NEEDS_HUMAN never auto-closes (code-enforced,
   not policy-tunable)**. A runbook can recommend but can never change this policy; runbook
   runs and the open-steps close reason are human workflow that automatic closes never read.
4. Durable polling cursor (no skip / no dup); cases idempotent by cluster
   signature (`engine/poller.py`, `engine/signatures.py`).
5. ONE chat engine, two entry points (`agents/chat.py`). Workspace history is a
   per-user navigation/persistence layer; Case Manager chat remains case-scoped and
   never enters personal Workspace history.
6. 100% of LLM calls through ONE gateway → usage/cost ledger (`llm/gateway.py`).
7. Aggregate-then-summarise (never raw logs to a model) (`agents/standup.py`).
8. Enrichment Redis-cached (`tools/enrich.py`, `cache.py`).
9. Log-derived values are UNTRUSTED DATA in prompts — fenced + labelled
   (`agents/prompts.py`, `UNTRUSTED_OPEN/CLOSE`). Applies to chat context,
   selections, queries — anything attacker-influenceable. The OCSF `unmapped`
   catch-all and `raw_data` (`ocsf/model.py`) carry source-controlled values and
   are treated as UNTRUSTED the same way. Imported and resolved-case RAG remains
   fenced; only curated allow-listed sources and approved human-governed memory may
   enter trusted context. Agent-authored memory starts pending and is never trusted
   until an authorized human approves it.
10. Sane defaults; only keys + data scope required to run (`config.py`). **Since
    Round 10, "sane defaults" means smart-autopilot-ON out of the box** (comprehensive
    ingestion plus tuning observation, campaigns, and baseline producers enabled by
    default). Threshold changes are review-first and learn only from independent
    analyst-confirmed outcomes; the observer being ON is not an outcome-supervised
    auto-write claim. This posture never touches #3: `decide()` stays the sole
    close/escalate authority, and the events gate is **routing-only**: since Round 19 a
    cluster from a feed declared as Events goes to an investigation only on a signal (an
    allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a
    cached known-bad address, a warm baseline anomaly, or a busy critical asset with a
    sign beyond volume) unless `events_routing.mode` is `volume` (the Round 10 routing
    score gate), records whose feed declares no role keep the Round 10 gate, and
    investigations of event clusters stop at `budget.events_share` (60%) of the AI
    budget, leaving deferred candidates in Active; it reads `compute_routing_risk()` in
    `engine/risk.py` and never
    changes scoring or `decide()`. Round 12 adds two chat defaults under the same rule: chat
    questions run without per-question caps (`chat_agent.limits_mode="unlimited"`,
    correctness guards only), and chat sits outside the daily and monthly AI budget
    (metered, with an optional chat-only daily cap and no monthly chat bound); neither
    touches `decide()`. The daily event review is the one automatic job that stays off by
    default (Round 19 D22): it reads the customer's SIEM on a schedule, so an operator turns
    it on after a passing source test. Round 20's investigator log access keeps
    `investigator_logs.mode` at `v1`, the original access, until an operator chooses `v2`,
    which reads every log source; neither touches `decide()` or the routing gate. Round 21's
    runbook selection keeps `runbooks.selection.mode` at `rules`, today's Applies when
    matcher, by default; an operator may choose Weighted score or AI picks from a shortlist
    instead (`RUNBOOK_SELECTION_AVAILABLE_MODES`, since SIGNOFF I104 under a G1 rule set
    after the second holdout was read; AI picks asks a model only through the one gateway,
    inside the daily AI budget), and Similar description is held back; a runbook guides
    people and the investigator and never touches `decide()`.
11. Spine first & tested (Gate 1); breadth degrades gracefully (Gate 2).
12. Read-only consumer; upstream untouched; cold-deployable.

### Record provenance and retrieval-evidence contract

- A Case's nullable `app_version` and `build_sha` identify its creation build and are
  immutable across later updates or re-investigation. Every new append-only AuditDoc
  and UsageDoc identifies its first append build; idempotent retries preserve that
  first writer. Elasticsearch CaseStore and the SQL Case repository stamp only an
  absent document/row as a defensive fallback; updates restore the existing stored
  provenance, including legacy `null`. Legacy rows are never backfilled.
- `retrieval_history_status` is authoritative for the Case lifetime. A legacy Case
  remains `unavailable` after a modern run because missing earlier history cannot be
  reconstructed. `knowledge_used` always remains an array for wire compatibility;
  `retrieval_observation_status` (`measured`, `not_measured`, or `unavailable`) is
  authoritative for whether that array represents a completed observation. Explicit
  `[]` is a measured zero only when the observation status is `measured`. Latest-run
  procedure provenance separately reports `measured`, `not_attempted`, or `unavailable`
  plus a reason. Fail-soft last-known-good or partial-query context may still inform the
  investigator, but any unverified/failed group keeps that run unavailable and does not
  advance the Case observation to measured.
- Retrieval analytics report case-level reference coverage only. They never claim
  retrieval quality or per-run hit rate. A mixed legacy/instrumented cohort or truncated
  read keeps the headline `null` and unavailable. A history-complete cohort with no
  measured observation is insufficient evidence; individual `not_measured` cases are
  excluded from an otherwise measurable denominator rather than counted as zero.
- Recorded explanations (Round 16) follow the same rule. A new risk score records its inputs
  and the weights in force in `risk_breakdown.inputs`, written beside `compute_risk` by the
  pure `engine/risk_explain.py`; the case manager's DECISION audit row records the gate it
  compared in `tool_input.gate`, and the decision history entry carries the run's `run_id`.
  Nothing reads either to decide (#3), `engine/risk.py` and `decide()` stay byte-identical,
  and a case scored or decided before 0.2.0 reads "not recorded" or "re-derived with today's
  policy", never a fabricated record.
- This contract arrived with the never-tagged 0.1.13 candidate and ships in 0.2.0; it is
  additive: no SQL migration and no historical backfill. PostgreSQL/SQLite use existing
  JSON documents. Elasticsearch bootstrap creates missing templates/indices and never
  auto-remaps or reindexes them; its only changes to an existing template or index are
  three additive mapping extensions, one per contract (audit, config and, since 0.2.0,
  cases: `risk_breakdown.inputs` stored and never indexed, and an explicit
  `awaiting_reason`; Round 19 adds `member_count` as `long` and Round 20 the evidence
  references `evidence.event_refs`, `evidence.read_refs` and `evidence.queries` to the same
  cases extension, and Round 21 `selection_facts`, stored and never indexed, and the config
  extension gains every missing config property, the eight
  `hunt_*_json` fields among them), and a property that exists is never changed.

## 6. Environment (build/dev sandbox AND deploy target)

See `docs/ENVIRONMENT.md` for the full detail. Summary:

### 6a. This build/dev sandbox (Codex on the web)
- Preserve work deliberately. Commit and publish only when the user or maintainer
  has explicitly authorized that repository mutation; a local verification pass does
  not by itself authorize a push.
- Tooling: `/opt/node22` (Node 22) default on PATH — **fine for the `webui` build**,
  WRONG for the Kibana **plugin** build (use the nvm per-version pin at
  `/opt/nvm/nvm.sh`); Python 3.11 + `backend/.venv`; Docker daemon can be started
  (`sudo dockerd &`) but **image registries are BLOCKED** (docker.elastic.co +
  Docker Hub blobs incl. `pgvector/pgvector` 403) — you CANNOT pull ES/Kibana/
  Postgres images or run any compose stack here.
- Network: `github.com`, `pypi.org`, `registry.npmjs.org`, `nodejs.org` reachable.
  BLOCKED by the egress allowlist: container registries, some Chrome/Playwright
  CDNs (`edgedl.me.gvt1.com`, `cdn.playwright.dev`,
  `playwright.download.prss.microsoft.com`), `ci-stats.kibana.dev` (telemetry).
- **webui (primary surface) builds fully here:** `cd webui && npm install &&
  npm run build`; this first builds the installed `/docs/<major.minor>/` Help Center
  from the pinned MkDocs requirements (bootstrapping ignored `.docs-venv/` when
  needed), then runs `tsc --noEmit && vite build`. `npm run build:app` is the
  app-only typecheck/Vite command and `npm run docs:check` validates an existing
  documentation artifact. No browser/Playwright is required for the static gate.
- **Backend tests run fully offline:** `pytest -q` (fake ES + mock LLM). The SQL
  state backend is testable on **SQLite** (sqlalchemy+aiosqlite) — no Postgres
  needed; asyncpg/pgvector are imported lazily.
- Kibana source checkouts live in `/tmp` (e.g. `/tmp/kibana-8.19`, bootstrapped).
  Keep them warm; `rm -rf` an unused one if disk is tight (~18-22GB free).
- **Consequence:** we verify the supported webui statically (tsc + vite) and the
  backend via offline tests; an archived-plugin revival requires its own unsupported
  unzip/manifest checks. Building/running the
  Docker images (agnostic or legacy compose) is a DEPLOY step.

### 6b. Deploy target (separate session) — two shapes
- **Agnostic stack** (`deploy/docker-compose.agnostic.yml`): Postgres+pgvector
  (`tlsoc-postgres`) + Redis + `tlsoc-backend` (`STATE_BACKEND=postgres`) +
  `tlsoc-webui` (nginx, port 8080). **No Elasticsearch for the app's own state;**
  connect SIEM/EDR sources from the wizard.
- **Existing ELK attachment** (`deploy/docker-compose.tlsoc.yml`): `tlsoc-backend`
  (`STATE_BACKEND=elasticsearch`, own state in `tlsoc-agent-*`) joins an existing
  `TLSOCDockerDeploy` stack (`elasticsearch`/`kibana`/`logstash`/`kafka`, 8.19.12,
  TLS via `./certs/`), reaches `https://elasticsearch:9200` by container name,
  mounts `./certs/ca/ca.crt:ro`; logs in `all-logs-*` (wizard default data view may
  be `fosstlsoc-logs-*` — confirm live). Run the supported standalone webui
  separately; the archived plugin is not built, tested, or shipped.
- Backend env names are **UNPREFIXED** (`ES_API_KEY`/`STATE_BACKEND`/
  `STATE_DB_URL`/…); compose maps `.env` `TLSOC_*` → them (see ENVIRONMENT.md §2.3).
- Global secrets via `.env` (`TLSOC_*`); wizard-pushed global secrets are IN-MEMORY
  only (lost on restart). Per-source connector secrets via the wizard /
  `POST /api/sources/{id}/secrets` — also the in-memory secret tier. Since Round 19 (D38) a
  key is used only at the address it was saved for: a key lost at a restart shows as lost
  and is never replaced by the deployment's key, changing a saved source's address needs
  the key for the new address (`422 source_key_required`, also on `PUT /api/settings`),
  choosing the deployment's connection clears the source's own key, and saving the primary
  source never rewrites the deployment's own Elasticsearch connection. Moving the
  deployment's `es_url` to another endpoint through `POST /api/setup/secrets` needs, in the
  same request, the key for the new address or a null for each key the deployment holds,
  and no source may use the deployment's address with a key of its own (`422
  deployment_key_required`); a new or changed key sent in a source's config goes to the
  in-memory tier (`PUT /api/settings` refuses one, `422 source_secret_in_settings`), and an
  environment `CONNECTOR_SECRETS` key is bound to its source id, not an address.

## 7. Build / run / test cheatsheet

```bash
# Backend tests (offline; MUST stay green). Latest recorded full run: 19,133 tests (see Journal for the exact current count)
cd backend && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
python -m pytest -q                         # -> latest recorded full run: 19,091 passed, 42 skipped, 0 failed (INT.md section 23.10) with proxy/AWS vars unset (see Journal)

# Backend run locally (in-memory store, mock LLM if no keys)
uvicorn app.main:app --port 8088

# Web UI + installed Help Center build, tests, and lint (Node 22)
cd webui && npm install && npm run build   # MkDocs bundle + tsc --noEmit + Vite -> webui/dist/
npm run docs:check                         # validate app 0.2.2 against bundled docs 0.2
npm run test:strict                        # -> latest recorded full run: 13,087 passed, 1 skipped / 1,091 files with the stamped build in place; zero stderr/console output
npm run lint                               # 0 errors, 0 warnings; jsx-a11y at error

# Shipping backend acceptance also runs `python -m pip check` inside the final
# non-root image; a clean source virtual environment does not substitute for this.

# One-command demo (backend :8088 AUTH ENABLED + webui dev :5173; login Admin / Admin@123)
./scripts/run-demo.sh

# Full agnostic stack (DEPLOY target — NOT runnable in this sandbox: images blocked)
cp .env.example .env   # set TLSOC_PG_PASSWORD + at least one LLM key
./scripts/agentic-soc-compose.sh up -d --build   # webui on :8080

# NOTE: the Kibana plugin is ARCHIVED (archive/kibana-plugin/) and no longer built.
# The standalone webui above is the sole supported surface. To revive the plugin,
# see archive/kibana-plugin/BUILD.md — it is a do-it-yourself exercise.
```

## 8. Conventions

- **Python:** `from __future__ import annotations`, type hints, module docstrings,
  Pydantic v2 (`model_dump(mode="json")` for ES writes). Async throughout.
  Never let an LLM/ES/tool error drop an alert → route to NEEDS_HUMAN.
- **TS/React (webui, the only surface):** functional components + hooks.
  Stack is **Vite + React + TypeScript + Tailwind CSS + shadcn-style primitives on
  Radix UI** — **NOT @elastic/eui** (EUI was fully removed in the UI overhaul). NO
  new npm deps without a deliberate decision — **zero new deps except the deliberate
  lazy `motion`** (12.42.2, Round 10: route/tab/KPI animation, behind `LazyMotion`/
  `domAnimation`, never in the entry chunk). `npm run build` is the supported full
  artifact build (Help Center + `tsc --noEmit` + Vite); use `npm run build:app`
  only when intentionally checking the SPA without rebuilding docs. (The archived
  Kibana plugin's old `@kbn/*`/EUI conventions no longer apply.)
- **UI design system (the suite's shared look — use it, don't re-roll it):**
  - **Design tokens** live in `webui/src/styles/theme.css` as CSS custom properties
    (dual light/dark "command-center" theme) consumed through Tailwind; semantic
    colours (verdict/status/risk) come from `webui/src/soc/components/palette.ts`.
  - **Low-level primitives** are the shadcn/Radix components under `webui/src/ui/*`
    (`button`, `card`, `dialog`, `select`, `tabs`, `table`, `tooltip`, `sheet`,
    `skeleton`, `popover`, `hover-card`, `badge`, … — wrap Radix, do not fork them).
  - **Cross-cutting design-system exports** live under
    `webui/src/design-system/*`: the one Console material (`MaterialBar`,
    `materialBar`/`materialThick`, `useScrollEdge`, the per-user Reduce transparency
    override in `transparency.ts`; Round 12), the one centered `LoadingState`/`LoadingGlyph`
    feedback grammar, original theme-adaptive `SourceMark` asset catalog, and the
    JSON-serializable `DESIGN_SYSTEM_CATALOG`. Import from `@/design-system`; do not
    invent a page-local blocking loader or source mark. The catalog is an input for
    future agent/MCP tooling; version 0.2.2 does **not** ship an MCP server. Since Round
    16 the Explain kit (`ExplainTrigger`, `ExplainPanel`) is its own subpath,
    `@/design-system/explain`, which never reaches the entry chunk.
  - **SOC-domain components** live in `webui/src/soc/components/*`
    (`PageHeader`, `KpiTile`/`StatCard`, `DataTable`, `EmptyState`, `RiskGauge`,
    `CaseHoverCard`, `ChatPanel`, `ChatHistoryRail`, `badges.tsx`, `charts.tsx`,
    `Can.tsx` RBAC guard,
    `LoadingBar`/`Stagger` motion, `HelpTip`, editors for sources/notifications/
    branding/MFA). Pages are `webui/src/soc/pages/*`; shell/nav/router/theme/auth in
    `webui/src/soc/{AppShell,nav,router,theme,auth}.tsx`. Compose these everywhere so
    the console stays consistent (8px grid, WCAG AA).
  - The enforceable visual contract is `docs/development/ui-standard.md`; package
    boundaries, asset rules, and catalog evolution are in
    `docs/development/design-system.md`.
- **Backend↔webui contract:** additive request/response fields are safe (the nginx
  `/api` proxy forwards arbitrary JSON). Keep `webui/src/lib/types.ts` in sync with
  `models.py`.
- **Secrets:** env only; UI shows booleans (`configured ✓`) never values.
- **Tests:** add/keep offline tests; `pytest -q` green (latest recorded full run: 19,091 passed, 42 skipped; 0 failed with the sandbox's proxy and AWS variables unset) +
  `npm run build` clean + `npm run test:strict` (latest recorded full run: 13,087 passed, 1 skipped / 1,091 files with the stamped build in place) +
  `npm run lint` (0 errors, jsx-a11y at error) before
  every commit. (Counts rise each round — see `Journal.md` for the exact current totals.)
- **Git:** active branch `Testing`. Commit focused changes; push when asked. The
  canonical remote branches are `Testing` for integration and `main` for Stable
  promotion (on 2026-12-02 the repository's default branch, maintainer action M1). Keep the documented pull-request gates and the required
  `CI passed` aggregate enforced through repository settings; branch names alone
  do not prove acceptance.
- **CI/CD acceptance (non-negotiable):** `.github/workflows/ci.yml` exposes twenty-one
  independently diagnosable quality lanes (Round 20 added the Hunt evaluation gate) plus
  the fail-closed `CI passed` aggregate. The aggregate must be required on both `Testing`
  and `main`, and the exact candidate must pass it on `Testing`, on the resulting `main`
  commit, and on the immutable release tag. Stable application artifacts and versioned documentation
  both wait for that exact tag's successful `CI passed` result. Never merge, tag, or publish with a required lane
  failed, pending, skipped, or cancelled. Never remove, soften, mark
  `continue-on-error`, or bypass a gate merely to make a release green; fix the
  underlying contract. Workflow-policy/ShellCheck validation, fatal Python static
  correctness, deploy/updater contracts, real PostgreSQL+pgvector/Redis acceptance,
  and all three shipping image builds remain independent so an early failure cannot
  hide a later release blocker. External actions use reviewed immutable commit SHAs;
  service and Dockerfile base images use reviewed multi-platform digests; every job has an explicit timeout and least-
  privilege permissions. When a supported runtime, artifact, or release contract is
  added, extend the gate, fail-closed aggregate, and documentation in the same candidate.
- **Release identity and update UI:** the shell always shows `vX.Y.Z · Testing|Stable`; its
  popover reconciles the immutable Console stamp with public backend build-info.
  Any known version/channel/SHA mismatch downgrades to Testing. `run-demo.sh`
  derives Stable only for literal `main`; Docker release builds explicitly stamp
  `TLSOC_RELEASE_CHANNEL`, SHA, and date. On the separately bootstrapped reference
  PostgreSQL Compose deployment, a built-in super-admin may authorize a newer
  compatible Stable release only after the backend and isolated updater return a
  signed, digest-pinned, rollback-capable preflight. Progress is durable through the
  planned backend/Web reconnect; backup, identity/readiness verification, and
  automatic in-flight rollback are updater responsibilities. Known unsaved drafts
  block the action. The browser and ordinary backend never receive the Docker socket,
  host commands, registry credentials, arbitrary artifacts, or migration logic.
  Older deployments need one manual bootstrap, which may reuse a compatible idle
  supervisor or replace only an inspectable idle incompatible one. Active/unreadable
  supervisor state fails closed. The updater never transports the base Compose file.
  The 0.1.x protocol freezes its version-invariant bytes through
  `deploy/update-base-v1.sha256`; release versions and digests belong only in the
  signed generated override. Any base edit requires a new protocol/bootstrap path.
  Target release pins remain in a private pending override through self-handoff,
  backend-writer quiescence, and verified backup. They are promoted to updater-private
  and host-visible active overrides only after cancellation closes at the switch
  boundary. `scripts/agentic-soc-compose.sh` shares the updater lifecycle lock: it
  permits inspection but refuses mutating or unknown Compose commands while a durable
  job is active. Startup clears a leftover marker only when it names an exact durable
  terminal job; unknown or malformed state remains fail-closed.
  Bootstrap restores preserved pins only before `/v1/jobs`; ownership passes to the
  supervisor before submission, and one private unpredictable per-release start key is
  reused until the exact job is observed terminal. Preflight/job records embed their
  idempotency keys and startup repairs missing lookup indexes from durable truth.
  Its restartable, idempotent self-replacement helper resumes or restores the exact
  prior supervisor after ordinary helper-process, Docker-daemon, and host restarts;
  loss of the trusted host or Docker metadata/storage remains manual. Unsupported
  stacks, non-durable secrets, or unsupported state transitions fail closed as
  manual-upgrade-required.
  PostgreSQL and Redis infrastructure versions remain operator-managed. A separate
  same-origin `/release.json` compatibility fallback only activates a coherent pair
  that an external deployment system has already installed; it is not an alternate
  pull, restart, backup, or rollback path.
  A separate **Source available** section of the release badge's popover (since Round
  19, marked by a dot on the badge; it was an amber notice beside the badge) may come
  from cached `GET /api/releases/upstream` metadata for the operator-configured public
  GitHub repository and Stable/Testing refs. Stable branch HEAD is observation-only; the exact annotated `vVERSION` tag
  commit is the candidate identity. Discovery is a review link only, suppresses
  downgrades, and can never authorize an install or change the updater's host-pinned
  publisher identity.
- **Release discipline:** every supported release is cut from a fully verified
  `main` commit and receives exactly one immutable annotated `vX.Y.Z` tag matching
  the root `VERSION`. A Testing candidate is never tagged Stable. Before promotion,
  update `VERSION`, `[Unreleased]`/release notes, compatibility/deployment guidance,
  the matching `docs/releases/` page, and all generated/build metadata in the same
  candidate. Re-run the complete gate on the resulting `main` commit, then create and
  push the tag from that exact SHA. Never move or reuse a published tag; issue a new
  patch version for corrections. Documentation publication follows the same tag and
  major.minor release line. Keep exactly one active top-level `[Unreleased]` section
  in `CHANGELOG.md`. In the final frozen release-preparation change, convert its
  contents to the intended version/date and immediately open a fresh `[Unreleased]`;
  promote, verify, and tag that exact prepared tree without leaving a Testing snapshot
  presented as an already-published release. The full checklist is
  `docs/releases/channels.md`.

## 9. Sub-agent workflow (how we parallelize)

- Delegate context-heavy or isolated work to Opus sub-agents (builds, tests, docs,
  isolated modules). Give each agent: the exact files, interfaces, acceptance, and
  "run pytest/tsc until green." Sequence agents that touch shared files
  (`models.py`, `config.py`, `routes.py`, plugin `app.tsx`) to avoid edit
  conflicts; parallelize only non-overlapping work.
- Each sub-agent MUST end its report with a **Journal entry** (see format) for the
  orchestrator to append, since sub-agents don't commit.
- The orchestrator owns cross-cutting contracts and integration, reviews diffs,
  runs the final build + tests, and updates the Journal. It commits or publishes
  only when that repository mutation is explicitly authorized.
- Agents may use the ignored root `memory.md` only as temporary task scratch; the
  orchestrator deletes it before handoff. Local-runtime questions are answered to the
  user directly and are not converted into Journal milestones.

## 10. Current status & roadmap

**Round 21 is the newest work**: nine packages on branch `claude/round21` (from `dfbcd6bf`, the
0.2.1 re-date on `Testing`; `origin/Testing` merged in at `c6293fdc` after the 0.2.1 records were
re-dated to 2026-12-23, PR #164). They fold into the untagged **0.2.2** Testing candidate on
documentation line 0.2. Seven research notes and the round plan came first, then nine
specifications, each critiqued independently and revised, and the sign-off (SIGNOFF S1 to S20);
the packages were built in three waves, each part reviewed through two lenses and fixed, then an
integration review of the wave 3 tree from eight lenses (22 findings, 20 confirmed) and fix tracks
under rulings I1 to I105, each checked by an adversarial verifier. What shipped: runbook selection
(RBS), one selector for every place a runbook is chosen, with four methods built (Rules, Weighted
score, Similar description and AI picks from a shortlist), **How a runbook is chosen** in Settings
with Compare methods, **Why this runbook** on each case and the selection facts recorded on the
case; Rules stays the default, and since the user's answer to the G1 question on 2026-12-30
(I104) Weighted score and AI picks can be chosen too, under a G1 rule set after the second holdout
was read that leaves out a misleading pick Rules makes too, while Similar description, which
missed G10 there, shows only in Compare methods and in the explanation; trial runbooks in
Start runbook (RBT), listed under In trial (not published yet) with the reason for people who
manage or publish runbooks; key guides, "Where do I find this?" (KGD), 12 ready and 2 held, from
schematic drawings, this Console's screenshots and official links, with the abuse.ch providers
queried only once their key is set and a Teams Workflows payload; 16 vendor presets over the
existing receivers, the records list and severity value maps, Browse connectors (also in Demo
Mode) and ten category marks beside ten redrawn source marks, no vendor logos (SRC); one loading
language (UIL), one fact grammar with the Case Manager queue rail for unanswered Critical and High
cases (UIG1) and one header grammar with Hunts and Logs on panels (UIG2); seven guided tours,
offered once to new accounts (TOUR); and the fork review's fixes: bounded polls with held-back
counts, ignored carve-outs muted on every read, feed rule scopes, quiet updater disconnects,
fail-open counts on Health and a portability guard (FIX). See the Round 21 bullet in the round
summary below; the notes, specifications, as-built notes and merge records are in
`docs/research/2026-12-round21/`, which its README indexes.

**The 0.2.1 release preparation is the newest release work** (2026-12-21, re-dated 2026-12-22, 2026-12-23 and 2027-01-01;
tagged and published on 2027-01-01): the user approved the 0.2.1 release. Round 20 merged into
`Testing` as `6a2bd975` (PR #159, 2026-12-17), and that push run passed every CI lane and the
`CI passed` aggregate. The frozen
release preparation (REL SPEC section 5.5, `docs/research/2026-12-round20/rel/SPEC.md`), on
branch `claude/release-0.2.1-prep` from that commit, moves the `[Unreleased]` notes under
`## [0.2.1] - 2027-01-01` and opens an empty `[Unreleased]`; marks the What's new notes
released on the **intended tag date 2027-01-01** (re-dated from 2026-12-21, then 2026-12-22 and 2026-12-23, when the tag slipped,
REL-D25; the Round 20 update `0.2.1.2026-12-r20` takes that date, the three earlier updates keep
2026-12-03, 2026-12-09 and 2026-12-14, and no update id changes); finalises
`docs/releases/0.2.1.md` (the evidence that exists, the pending list and the maintainer actions
M1 to M7, of which M7 is not required because the release and Documentation workflows, the
bootstrap script and the updater code are unchanged since v0.2.0 except the updater's version);
and flips every release-status statement to 0.2.1 as the current release (SPEC section 5.4).
After the browser matrix on a Stable-stamped build of the prepared head, the preparation merged
into `Testing` as `92ff4810` (PR #160) and was promoted to `main` as `1575c0d2` (PR #161) on
2026-12-21, but the tag was not pushed that day, so the records were re-dated to 2026-12-22
through `Testing` (REL-D25) and `1575c0d2` is never tagged; the re-dated records merged as
`dfbcd6bf` (PR #162) and were promoted as `4ef76639` (PR #163), whose `main` run and browser
check passed, but no tag was pushed on 2026-12-22 either, so the records were re-dated to
2026-12-23 and `4ef76639` is never tagged. The 2026-12-23 re-date merged into `Testing` as
`1d5362b2` (PR #164) and was promoted to `main` as `1212b34e` (PR #165) on 2026-12-23, whose tree
equalled `Testing`'s; the `main` CI and Documentation runs passed, and the browser check of a
Stable-stamped build of the new `main` commit `1212b34e` (`RECEIPT_STAGE=main`, What's new
reading "Released 23 Dec 2026") passed. No tag was pushed on 2026-12-23 either, so `1212b34e`
is never tagged, and on 2026-12-31 the maintainer chose 2027-01-01 (UTC) as the tag day. By then
`Testing` held the 0.2.2 work (Round 21, merged as `e8adb96e`, PR #166), so a tree-replacement
promotion would have put 0.2.2 on `main`. The maintainer chose, on 2026-12-31, to re-date the
records on `Testing` first (REL-D25) and then open a pull request into `main` from `1212b34e`
that carries only the re-date, its records and, since 2027-01-01, the calendar test fix (six
Console tests that assumed the run year was 2026 and two backend tests that assumed a run date
before 2026-12-28, whose clocks `Testing` had pinned in Round 21; test files only), so 0.2.1
ships as accepted on 2026-12-23 apart from its dates.
`main`'s tree then no longer equals `Testing`'s: a one-off exception, made because `Testing`
holds the 0.2.2 work, to the promotion rule of `docs/releases/channels.md` (promote the accepted
`Testing` tree with no content change). The re-date's pull request into `Testing` (pull request
168, from `dfedfa75`, where pull request 167 merged the Round 21 follow-ups on 2026-12-31)
merged as `afcf7289` on 2026-12-31, and its push run passed. The pull request into `main` (pull
request 169) was opened on 2027-01-01 UTC, since a `main` backend test that reads the run date
fails in the last days of December, and its first CI run failed the calendar tests above. With
the fix carried in, pull request 169 passed every check on its head `1d47bc3f` (the `CI passed`
aggregate at 07:02Z; the two Stable documentation jobs skip on a pull request) and was
squash-merged into `main` on 2027-01-01 at 07:03Z as `3099f94a`, whose tree equals that head's;
its `main` push runs passed (CI run 53104342791, `CI passed` at 07:35Z, and the Documentation
run). The browser check of a Stable-stamped build of the new `main` commit `3099f94a`
(`RECEIPT_STAGE=main`, What's new reading "Released 1 Jan 2027"; REL SPEC sections 5.6 step 6
and 5.9) passed: 44 of 44 checks and 632 loads with 0 unexplained errors and 0 serious or
critical axe findings; its receipt is in `docs/research/2026-12-round20/rel/acceptance/`. An
independent verifier passed every Console, identity and date check and failed only a check it
added beyond the walk: axe on the Help Center's What's new page (47 focusable links without a
name around the screenshots kept for the other theme, and in Light a text contrast of 4.12 to
4.34:1 that runs site-wide). Both predate 0.2.1, and the maintainer chose to tag that day and
fix them in 0.2.2 (`docs/releases/known-limitations.md`, Version 0.2.1). The calendar test fix
merged into `Testing` as `3f671b60` (pull request 170) at 09:26Z, and its push runs passed. The
maintainer pushed the annotated `v0.2.1` tag (M4) on 2027-01-01 UTC at 19:46Z: tag object
`86fa621c81d581d66a8f8ba379308d68c2eca935` on the commit
`3099f94a988e6731263e802356c7dc82dee8c95e`. Its CI run (53190112424, 22 of 22 jobs), its Stable
release images and update plan run (53190112460) and its Documentation run (53190112426) passed:
the three dual-platform images were built, signed keyless and verified, pulled anonymously for
linux/amd64 and linux/arm64 with their release labels checked, and attested; the signed update
plan and its Sigstore bundle were verified and published on the GitHub Release "Agentic SOC
v0.2.1" (20:35Z, assets `upgrade-plan.json` and `upgrade-plan.sigstore.json`) with the Stable
`v0.2.1` image tags; and the 0.2 Help Center was published as Stable with the `latest` and
`stable` aliases. The published digests are, for the backend,
`sha256:ddc765530de6e3cfd28701485fbc677b1606eb2e1462d0fca2e6992d8b2210f6`, for the webui,
`sha256:4f03a351fb615ff9699dceb3ad9a2ba31878dcd1e6dad920ce844706310214dc`, and for the updater,
`sha256:2f4ea45e70d92929f61c9855793b3066da80c76f07607d845f1a5aba8fea70db`, under
`ghcr.io/arydestroyer/kavach-agenticsoc/`. These facts are recorded in a records change on
`Testing` (REL-D26), in `docs/releases/0.2.1.md` and in the REL AS-BUILT. v0.2.1 is published
and signed; canonical acceptance (M5: the v0.1.1 bootstrap, the Console update from a
bootstrapped 0.2.0 with the supervisor's self-replacement, and the rollback to 0.2.0) is the
maintainer's and open for 0.2.0 and 0.2.1, so v0.1.1 remains the last Stable release verified as
installable (REL-D15). Next: M5; M6 (the iOS zoom check), which has no recorded result; the Help
Center accessibility fix, with axe added to the release walk's Help Center checks, in 0.2.2; and
ruling I46's later test pins, which `Testing` has and `main` lacks, reach `main` with 0.2.2 (on
`main`'s tree one case of `test_runbook_trial_shadow.py` fails from 2027-01-30, five of
`test_investigator_mode_trial.py` from 2027-03-16, one each of `test_hunt_demo.py` and
`test_hunt_finalize_resume.py` from 2027-04-01 and one of `test_runbook_stores.py` from
2027-10-01, UTC).

**Round 20 preceded Round 21**: five packages on branch `claude/round20` (from `92ace0fe`,
Round 19's merge into `Testing`, PR #158), each specified, critiqued independently and revised,
built in parts, reviewed and fixed, then merged with a chat integration agent and an integration
review of the merged tree from six lenses (48 findings, 42 confirmed, fixed in three tracks with
their own verifiers, whose 14 new problems were fixed too), folding into the same untagged
**0.2.1** Testing candidate (no version change): investigations that can read every log source,
opt-in (`investigator_logs.mode`, `v1` by default), with an audit row written before every agent
read is sent, one read limit per source and process, and the record kind (alert, event or
undeclared) on every row chat and the investigator see (LOGS); threat hunting in chat and the
daily event review at 06:00, off by default, with the Hunts page (HUNT); the chat page rebuilt
(CHATUI); a Health page in Settings (HEALTH); and the release work: the rollback lane pinned to
v0.2.0, a screenshot pipeline, the setup wizard's one primary action and these records (REL). See
the Round 20 bullet in the round summary below; the specs and as-built notes are in
`docs/research/2026-12-round20/` (`logs/`, `hunt/`, `chatui/`, `health/`, `rel/`). **Round 19**
was a UI foundations package and five packages on branch `claude/round19` (from `b35d7587`,
Round 18's merge into `Testing`; merged into `Testing` as `92ace0fe`, PR #158), each reviewed
twice and fixed (UIF built first in one part, the five packages each in two parts), then merged with two
integration agents fixing the seams and an integration review of the merged tree (42 confirmed
findings, fixed in five groups with five more items found on the way, 47 in all), folding into
the same untagged **0.2.1** Testing candidate
(no version change): event logs beside alerts, sent to an investigation on a signal, with Event
activity in Case Manager and an events share of the AI budget (EVR); a Logs explorer with one
query language and one event table and sheet (EVT); a page for each source and a Test connection
of 21 checks for an Elasticsearch source (receiver checks R1 to R6 for a push source), with
every saved key bound to its own address (SRC; an environment `CONNECTOR_SECRETS` key is bound
to its source id); runbook trial telemetry, Move back to trial and a
Performance view (TRIAL); and a standardisation sweep with measured smoothness (UIF and UIX);
plus the plan for investigator log access and a daily event review
(`docs/research/2026-12-round19/hunting/PLAN.md`). See the Round 19 bullet in the round summary
below; the specs and as-built notes are in `docs/research/2026-12-round19/` (`events-routing/`,
`events/`, `sources/`, `runbook-trials/`, `ui/`, `ui-foundations/`, `hunting/`). **Round 18**
(three packages, each independently reviewed, merged on branch `claude/round18` from `d1533adc`
and into `Testing` as `b35d7587`, PR #157, with an integration review of the merged tree and its
fixes, 24 confirmed findings) folded into the same untagged **0.2.1** Testing candidate (no
version change): chat log querying on Elasticsearch, so "investigate all logs from this IP" (or
user, host, domain, hash, URL) finds every event that holds the value in any role with the exact
query per source (LOGQ), a visual case Summary in place of the Round 17 text layout (SUM), and a
round of interface fixes from a heuristic sweep (UIX), plus the threat hunting plan for the team
(`docs/research/2026-12-round18/hunting/PLAN.md`). See the Round 18 bullet in the round summary
below; the specs and as-built notes are in `docs/research/2026-12-round18/` (`chat-log-query/`,
`case-summary/` with its measurement script, `ui-ux/`). **Round 17** (four packages, each
independently reviewed, merged on branch `claude/round17` from `2e5f1835` and into `Testing` as
`d1533adc`, PR #155) opened the **0.2.1** Testing candidate (documentation line 0.2): the
earlier sign-in page with an Enter your code step (R17-SIGN), the case Summary in place of the
Brief (R17-SUM), most runbook text fields and lists ten times larger with the guidance limit as
a setting (R17-LIM), and runbook trials, In trial then Published (R17-TRIAL). See the Round 17
bullet in the round summary below; the Summary's measurement script is in
`docs/research/2026-12-round17/case-summary/`. **Round 16** was built on branch `claude/round16`
(from `3cfd5c0` on `Testing`) and merged into `Testing` as `72eafaf4` (PR
#144), heading to the 0.2.0 release: the AI
agent's work shown live on a case, a cleaner and segregated Case Manager, a quiet sign-in page,
every number explainable on hover or click, every stored record reachable, a What's new screen
and a Communication page that tracks every release, the 81 confirmed bug-hunt fixes, version
0.2.0 under the `ARYDESTROYER/Kavach-AgenticSOC` identity, and the Apache-2.0 license; see
the Round 16 bullet in the round summary below and `docs/research/2026-11-round16/SPEC.md`,
whose §8 "As built" records the contract resolutions, what each package shipped and the known
limitations. It was built as the SPEC's 25 work packages, some in parts (WP05, WP15E, WP16
and WP18) and one added integration package (WP11I), each in its own worktree and
independently reviewed: a security package first, the version move, the contracts, seven bug
packages by file ownership, the feature packages, the integration packages, then records,
screenshots and the frozen release preparation. Round 15 (a Console switch for role-based access,
honest setup-wizard copy, a Team activity page, screenshots on cases, a random review of
automatically closed cases and a cleaner Case Manager) was built on branch `claude/round15`
(from `c4227bd` on `Testing`) as a foundation package, five feature packages, an entry package,
an integration package and a records package, each independently reviewed, then a cross-cutting
review of the integrated tree (50 candidate findings, 46 confirmed and fixed), and merged into
`Testing` as `3cfd5c0` (PR #143); see
`docs/research/2026-11-round15/SPEC.md`, whose §8 "As built" records what shipped, the contract
resolutions, the known limitations and the closing gates. Round 14 (one console grammar, a Dashboards library, an audit log you
can use, rule drill-down and one Runbooks feature that replaces playbooks) was built on
branch `claude/round14` (from `1cf20a7`, after Round 13 merged into `Testing`) and merged into
`Testing`; see the Round 14 bullet in the round summary below and
`docs/research/2026-10-round14/SPEC.md`, whose §11 "As built" records what shipped, the
contract resolutions and the known limitations. Round 13 (chat: dynamic $0 starters, anchored
follow-ups, conversation titles from the first answer, a neater chat) merged into `Testing`
through PR #132; see its bullet below and `docs/research/2026-10-round13/SPEC-chat.md`. Round 12
(chat without limits, the working indicator, Remember me, report downloads, the Overview
and Case Manager redesigns) merged into `Testing` as `db8d935` (PR #131); see its bullet
below and `docs/research/2026-10-round12/SPEC.md`.

**History: Round 10 was a behavior change, not just a UI/UX pass.** It is committed on
`Testing` (including `9010443`). On top of it, a **backend
deep-audit hardening pass (2026-07-14/15)** fixed **47 verified findings** (0 crit / 10
high / 24 med / 13 low) from a 24-auditor + adversarial-verify Workflow — one atomic
commit per finding on `Testing` (`c5516e5`→`abd0385`), local only, not tagged or pushed.
See the "Deep-audit hardening" bullet in the round summary and the 2026-07-15 `Journal.md`
entry. The product release is now Version **`0.2.1`** (documentation line 0.2), the first patch
on top of 0.2.0, into which the never-tagged 0.1.13 candidate folded: its changes integrated and
passed acceptance on `Testing`, reached the Stable `main` branch as `3099f94a` (pull request
169, the one-off exception described in the 0.2.1 release preparation paragraph above), and that
commit carries the immutable `v0.2.1` tag since 2027-01-01. Version 0.2.2 (Round 21) is the
Testing candidate that follows it. Use `git log -1`, `VERSION`, and the latest `Journal.md`
entry for the exact current snapshot rather than an embedded HEAD hash. Round 9c (`559ce88`, PR
#27) is historical;
`feature/round7-ui-overhaul` (Rounds 7–8) merged via PR #23/#24, Round 9 via PR #25,
Round 9b via PR #26. Round 10 ("Autopilot & Comprehensive Ingestion + motion.dev")
flips the suite from "opt-in automation" to **comprehensive ingestion + smart-
autopilot defaults ON out of the box** — see the Round-10 bullet below.

**Release topology:** the remote now exposes canonical `Testing` and `main` (`main` was
the default branch on 2026-12-02, maintainer action M1; on 2026-11-27 it was still
`Testing`), and has `v0.1.1` as the last verified installable Stable tag.
The immutable `v0.1.4` and `v0.1.5` tags are failed, non-installable publication
records. The immutable `v0.1.6` and `v0.1.7` tags are fully published and signed
artifact records, but their canonical bootstrap acceptance failed before a usable
supervisor was established: 0.1.6 at the macOS Bash 3.2 host path and 0.1.7 at the
Docker Desktop dropped-capability control-socket boundary. Both are superseded and
are not supported bootstrap sources. The immutable `v0.1.8` publication corrected
the control-socket boundary but canonical bootstrap failed when cosign 3 tried to
initialize its default TUF cache beneath the updater's read-only `/root`; it too is
bootstrap-blocked and superseded. The immutable `v0.1.9` tag passed exact-tag CI and
its release workflow built, pushed, signed, and anonymously read all three image
digests, but its capability-free supervisor could not traverse the runner's mode-0700
signed-plan fixture. The workflow therefore failed closed before attestations, GitHub
Release assets, Stable convenience tags, or documentation publication; `v0.1.9` is
historical and non-installable and must never be moved or reused. The immutable
`v0.1.10` tag passed protected source and exact-tag CI, but its release job timed
out while target emulation ran the architecture-neutral Web Console builder; no
complete signed artifact set, canonical plan assets, GitHub Release, Stable tags,
or Stable documentation were published. It is historical, non-installable, and
must never be moved or reused. The immutable `v0.1.11` tag passed all image and
signed-plan verification, including inside the constrained updater, but post-verification
fixture cleanup failed before attestations, canonical Release assets, Stable aliases,
or Stable documentation; it is historical, non-installable, and must never be moved
or reused. The immutable `v0.1.12` tag then passed protected source and exact-tag
CI, published the complete public signed release (all three dual-platform digest
images, attestations, canonical plan and bundle, GitHub Release, Stable aliases,
and Stable documentation), and verified anonymous reads and keyless signatures.
Canonical v0.1.1 bootstrap nevertheless failed closed before application mutation
because both legacy application images omit the state-schema label and the updater
compared one normalized absence with one raw absence. It is cryptographically valid
but bootstrap-blocked, superseded, and not a supported installation source.
Version 0.1.13 was never tagged; its legacy bootstrap correction folds into 0.2.0. Version
0.2.0 is the first release of the 0.2 line: the immutable `v0.2.0` tag was created on
2026-12-02 from the fully verified promoted commit `57eab676`, and its signed plan, public
GitHub Release and anonymously readable image digests were published the same day. It
becomes installable only after canonical runtime acceptance (a v0.1.1 bootstrap on
PostgreSQL Compose with `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` set
first, maintainer action M5) passes. Version 0.2.0 changes no state schema, updater
protocol, signed-plan schema, process privilege, or frozen-base bytes; it moves the update trust root, the GHCR namespace and the
OCI source label to the `ARYDESTROYER/Kavach-AgenticSOC` identity (artifacts of v0.1.12 and
earlier stay valid under the former one). Repository-level branch
protection, required-check, and `github-pages` environment policy remain administrator
controls and must be verified independently of source changes; SPEC §4.11 lists the
maintainer actions M1 to M7 the 0.2.0 release depends on (among them the default branch back
to `main`, done, and a required dress rehearsal in a disposable repository). Version 0.2.1 is the
current release: the immutable annotated `v0.2.1` tag was created on 2027-01-01 from `3099f94a`
(pull request 169, which carries the re-date, its records and the calendar test fix onto
`1212b34e`, the preparation promoted on 2026-12-23, which is never tagged), and its signed plan,
public GitHub Release, anonymously readable image digests and Stable documentation were
published the same day, as the 0.2.1 release preparation paragraph above says; it becomes
installable only after canonical acceptance (M5) passes; it changes no state schema, updater
protocol, signed-plan schema, process privilege or frozen-base bytes,
keeps the `ARYDESTROYER/Kavach-AgenticSOC` update repository, and adds three key-value
namespaces: `runbook_trials` (Round 17), which a cases reset clears, `source_tests` (Round 19),
which the sources and factory resets clear, and `hunts` (Round 20), whose reports, leads and
metrics the cases and sources resets remove while the review's schedule and suppressions stay,
and which a factory reset clears. Version 0.2.2 is the Testing candidate Round 21 builds on
`claude/round21`, untagged; it adds no key-value namespace, index or table, and one additive cases
mapping property, `selection_facts`, stored and never indexed.

**Process rule (Round 16): every update that reaches users adds a What's new entry with
screenshots.** The entry goes into `docs/releases/notes/<VERSION>.json` (schema 1, one curated
file per release, screenshots under `docs/assets/releases/<VERSION>/`), and
`scripts/build_release_notes.py` regenerates the Console notes, the backend's newest update id
and the Help Center's What's new page (`--check` keeps them current). `scripts/check_version.py`
enforces it: every ref needs the notes file for the current version, and `main`, a `v*` tag or
a pull request into `main` also need the notes marked released, dated like the dated CHANGELOG
heading, with every update dated. Update ids never change once published.

**Elasticsearch bootstrap exceptions:** bootstrap creates what is missing and never remaps or
reindexes, with three additive exceptions, one per contract: the audit mapping (Round 14), the
config index (Round 15's `case_file_data`; since Round 20 it adds every property of the config
mapping the index lacks, the eight `hunt_*_json` fields of the `hunts` namespace among them,
stored as text and never indexed) and, since Round 16, the cases index (`risk_breakdown.inputs`
stored and never indexed, and an explicit `awaiting_reason`; Round 19 adds `member_count` as
`long` and Round 20 the evidence references, `evidence.event_refs` as an object of keywords,
`evidence.read_refs` as a keyword and `evidence.queries` stored and never indexed, which a case
leaves out while the mapping cannot be proven to hold it, and Round 21 `selection_facts`, stored
and never indexed by the same rule; so it is still one additive extension per contract, and a
property that exists is never changed). The
shipped client reads index templates since Round 16, so an upgraded deployment gains them; a
client that cannot read a template leaves the recorded inputs out and the case reads "not
recorded" (`backend/app/es/indices.py`).

**Round 14 baseline (2026-11-06, closing gates on the integrated tree; Round 14 SPEC §11.4
"Final gates"):** backend **12,461 pytest** tests: 12,450 passed, 6 skipped, 0 errors and 5
failed, the five sandbox-only environment tests, whose four files pass 55 of 55 with the
sandbox's proxy and AWS variables unset (CI runs without them); ruff fatal clean. webui
`npm run test:strict` **8,576 Vitest** specs passed, 1 skipped (the dist-required case outside
the build lane), 0 failed / 652 files, with zero stderr and no captured console output, and its
5 contract checks pass. Full docs+app build clean (3,523 modules, no warnings); entry chunk
**337,163 B** against `PRE_REVAMP_ENTRY_BYTES` 336,216 B (lowered by WP-GEN from 377,070 B):
947 B over the baseline, 77 B inside the 337,240 B budget and 62,837 B under the 400,000 B
ceiling, so no rebase (Round 14 SPEC §11.1 "Entry bundle"); the first-paint assertions, motion
off the entry path among them, pass on the built `dist/`. eslint **0 errors, 0 warnings**; the
design gates pass (37 tokens, contrast on 166 axes in both themes, no new arbitrary text sizes or
raw hex, chart ramps colour-vision separable, 364 login accent composites); `check:types` without
drift (293 paths); `docs:check`, `check_version`, `check_ci_contract` (3 workflows, 3 shipping
Dockerfiles), `check_docs` (84 pages) and `build_app_knowledge --check` (877 chunks) pass.

**Round 21 baseline (2026-12-27, the gates on `claude/round21` at `028a6dd2`, after the merges of
rulings I79 to I84 (the Sources list holding the rows each action saves and no longer offering Make
primary on a receiver whose connector lists its ingest modes, the state store pages naming the cases
that run in memory, the read-claim guard's narrowed denials and written limits, three pages counting
the 38 enrichment providers, the usage guide's router count and the `SECURITY.md` diagram) and the
regenerated knowledge corpus; `docs/research/2026-12-round21/INT.md` section 21; ruling I89's setup
wizard change followed at `1dfbac32`, checked on `8f1f994d`, ruling I94's at `295922bb`, checked on
`e9eb55aa`, ruling I97's at `5e6f97e5`, checked on `954feac6`, ruling I100's at `7117d3da`, checked
on `94d5ef27`, and ruling I102's at `8bcd2451`, checked on `386ffa87`, in section 22; ruling I104's
selection gate, settings and Console change at `9ec58062` to `d4e2feda`, checked on `d4e2feda` and
again on `e14bbaf8`, in section 23):** backend
**19,118 pytest** collected: 19,076 passed, 42 skipped, 0 failed and 0 errors with the sandbox's
proxy and AWS variables unset as CI runs, in 2,746 s, with no test reaching the 900 s faulthandler
bound, and once more in CI order (`python -m pytest -q` with the repository's `addopts` and the
session heap freeze of ruling I69) with the same counts in 2,776 s; on `e14bbaf8`, after I104's gate
and settings change and the I105 pages, **19,133** collected: 19,091 passed, 42 skipped, 0 failed,
the same way, in 2,591 s (the I104 gate verifier's run on `d4e2feda`, with the AWS variables set,
read 19,076 passed, 42 skipped and 3 failed: two sandbox cases that pass with them unset and the
Help Center case I105 then changed). Ruff fatal clean with 0.16.9 and
with the CI pin 0.12.5. webui **13,073 Vitest** specs passed, 1 skipped / 1,090 files, in three
`npm run test:strict` runs in a row with the stamped build in place, each with exit 0, 0 bytes of
stderr and no captured console output, and on `8f1f994d`, with I89's three new cases, one more run
read 13,076 passed, 1 skipped / 1,091 files, the same way, with the entry chunk unchanged, and on
`e9eb55aa`, with I94's fourth case, one more run read 13,077 passed, 1 skipped / 1,091 files, the
same way, and on `954feac6`, with I97's two cases, one more run read 13,079 passed, 1 skipped /
1,091 files, the same way, and on `94d5ef27`, with I100's two cases (one in the wizard's file, one
in `LoadError`'s), one more run read 13,081 passed, 1 skipped / 1,091 files, the same way, and on
`386ffa87`, with I102's case, one more run read 13,082 passed, 1 skipped / 1,091 files, the same
way, and on `e14bbaf8`, with I104's Console cases, one more run read 13,087 passed, 1 skipped /
1,091 files, the same way; full
docs+app build clean, stamped as CI builds it (3,908 modules, 286 chunks, no warnings); entry chunk
**310,547 B**, 0 B from `40ec7e2e` (I80's `canBePrimary` change is
in the entry and adds no bytes, so the W1 acceptance of up to 64 B that I80 allows is not drawn on),
8,439 B inside the 318,986 B budget (the `PRE_REVAMP_ENTRY_BYTES` baseline 317,962 B plus 1,024 B,
which Round 21 did not change) and under the 400,000 B ceiling, 206 B more than the closing figure
of 310,341 B: 152 B inside the 160 B ruling I51 allows the source revision work, with the setup
wizard's refusal path in its own lazy `sources-refusal` chunk (847 B), and 54 B for the wizard's
part of ruling I65, which ruling I71 accepts under W1 as a correctness fix, with no package
allowance or reserve spent (INT.md sections 20.1, 20.12 and 21.11), and on `e9eb55aa` **310,607 B**,
60 B more for I94's wizard change (the Make primary in flight held in the eager setup wizard and
passed to its Data sources step), which ruling I94 accepts under W1 as a correctness fix with its
own ENTRY-LEDGER row, 8,379 B inside the budget (INT.md section 22.9), and on `954feac6`
**310,616 B**, 9 B more for I97's wizard change (the Make primary in flight added to what disables
the wizard's Close and its last step's Apply changes or Launch Agentic SOC), which ruling I97
accepts the same way, 8,370 B inside the budget (INT.md section 22.11), and on `94d5ef27`
**310,701 B**, 85 B more for I100's wizard change (the guards that keep the wizard's finish and exit
from running while a Make primary saves, and the `retryDisabled` prop on the shared `LoadError` for
the finish error's Try again), which ruling I100 reports as over 64 B and accepts the same way,
8,285 B inside the budget (INT.md section 22.13), and on `386ffa87` **310,722 B**, 21 B more for
I102's wizard change (the wizard's transition state passed to its Data sources step, so every row's
Make primary waits while the wizard changes step, completes setup or closes), under 64 B with its
own ENTRY-LEDGER row, 8,264 B inside the budget (INT.md section 22.15), and on `d4e2feda` and
`e14bbaf8` the same 310,722 B, since I104's Console change is in lazy chunks (INT.md section 23.10);
bundle-first-paint 43 of 43
with `REQUIRE_DIST_BUILD=1`; eslint **0 errors, 0 warnings**; the design gates (37 tokens, contrast
on 430 axes, colour-vision checks for 3 dichromacies, 365 login accent composites), `check:types`
(no drift, 358 paths), `docs:check` (app 0.2.2, docs 0.2), `check_version` (with and without the
testing channel), `check_docs` (103 pages), `check_ci_contract` (3 workflows, 3 Dockerfiles) and
every `--check` generator (the knowledge corpus, 1,612 chunks with the five breadcrumb warnings
INT.md section 6 names; the release notes, 4 releases, newest update `0.2.2.2026-12-r21`; the key
guides, 12 ready, 2 held, 30 drawings; the hunt use cases, 18) pass; the dash check over the round's
diff and commit messages reads 0 and the spine diff against `dfbcd6bf` is empty. The lanes ran again
on `028a6dd2`, the way INT.md section 9 records them, on a scratch PostgreSQL 16.15 and Redis
7.0.15: the PostgreSQL and Redis acceptance boot and 29 of its 31 tests (the two pgvector failures
need CI's `pgvector/pgvector:pg16` image), the verdict stability gate (7), the rollback lane's 64
unit tests and both scenarios (the pinned v0.2.0 `57eab676` and self-forward, 74 ok lines), the Hunt
evaluation gate (159), the CI policy tests (84), the docs lane, the 0.2.2 wheel (494 files, 57
feature routers) and the SQLite smoke; the deploy and updater contracts and actionlint with
ShellCheck stand from `c6293fdc`, since no deploy, updater, workflow or shell file changed;
Bootstrap portability (macOS Bash 3.2) and the image builds did not run here (the registries are
blocked). Pull request 166 passed CI on its last head `79852774` and was merged into `Testing` as
`e8adb96e` on 2026-12-27, whose push run passed; the commits after `79852774` went into pull
request 167 into `Testing`, pushed at `e0dcc478`, `c38ef85e` and `75c290fe` on 2026-12-27, at
`579267c3` on 2026-12-28 and, with the commits after `579267c3`, at `e4bf6ba8` on 2026-12-30, each
of which passed CI, and the maintainer merged it into `Testing` as `dfedfa75` on 2026-12-31. Rulings
I87 to
I103, the last follow-up batches, keep the I79 release point and the I80 fallback as built, turn
every
row's Make primary off in the setup wizard while one saves, with the wizard holding the save in
flight so a Data sources step left and opened again still waits, and its Close, Apply changes,
Launch Agentic SOC and the finish error's Try again waiting until the save settles, and its Make
primary waiting while the wizard changes step, completes setup or closes (I89, I94, I97, I100 and
I102, done, with a page reload or a session that ends as I97's residual), settle NP-DOCS-V7-2,
NP-DOCS-V8-1, NP-DOCS-V9-4 and NP-DOCS-V10-1 (I90, I91, I95, I98) and record them (I92, I96, I99,
I101, I103). Rulings I104 and I105 answer the G1 question: G1 leaves out a guided must-not pick
Rules makes too, a rule set after the second holdout was read, so Weighted score and AI picks from a
shortlist can be chosen and Similar description stays held back by G10 (INT.md section 23). Open:
nothing classed fix for the orchestrator, and the roadmap items INT.md sections 22.15 and 23.12
list.

**Round 20 baseline (2026-12-17, Round 20 closing gates on `claude/round20` at `4d42bd53`, which
holds every Round 20 change after the integration review fixes, the release records and the
images):** backend **17,510 pytest** passed, 32 skipped and 0 failed with the sandbox's proxy
and AWS variables unset as CI runs; ruff fatal clean over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`
and `scripts` (the CI-pinned ruff 0.12.5); webui **11,881 Vitest** specs passed, 22 skipped / 969
files with zero stderr or captured console output (the 22 are the first-paint cases that need a
built `dist/`, run without a build as CI does; with the stamped build in place the same suite reads
11,901 passed and 1 skipped); full docs+app build clean (3,828 modules; entry chunk **318,063 B**
built stamped as CI builds it, 318,017 B unstamped, inside the 318,986 B budget, the
`PRE_REVAMP_ENTRY_BYTES` baseline 317,962 B plus 1,024 B, which Round 20 did not change, and under
the 400,000 B ceiling; bundle-first-paint 34 of 34 with `REQUIRE_DIST_BUILD=1`; the Chat route
326,139 B against its 330,000 B budget); eslint **0 errors, 0 warnings**; the design gates (37
tokens, contrast on 290 axes, colour-vision separable chart ramps, 365 login accent composites),
`check:types` (no drift, 355 paths), `docs:check`, `check_docs` (98 pages), the knowledge corpus
(1,522 chunks), `check_version`, the release notes (newest update `0.2.1.2026-12-r20`), the hunt
use cases (18), the CI contract (3 workflows, 3 shipping Dockerfiles) and the rollback lane (its 49
unit tests, and the pinned `v0.2.0` and self-forward scenarios on a local PostgreSQL 16) pass. The
Console budgets were measured again on an idle four-CPU machine
(`docs/research/2026-12-round20/rel/AS-BUILT.md`): axe and the reduced-motion check read 0 on all
34 pages in both themes, every chat page budget passes (M1 to M10; the route header and the
longest task on a five-run repeat, after the first run read the light route header at 110.9 ms
against 100) and the Chat page no longer moves on a first load (0, from 0.102); the Cases cold
load and interaction delay, the Knowledge route header, the 2,000-case cold loads (Case
Manager's among them) and the Runbooks first-load layout shift still read over there, where the
Round 19 build measured in the same hour reads about the same or slower, and at 2,000 cases the
Cases route is ready about 24 ms later than on the Round 19 build (196 to 226 ms against 200),
as `docs/releases/known-limitations.md` records.

**Round 19 baseline (2026-12-14, Round 19 closing gates on `claude/round19` after the integration
review fixes, the leftovers, the chat open-list fix and the records):** backend **15,538 pytest**
passed, 31 skipped and 0 failed with the sandbox's proxy and AWS variables unset as CI runs; ruff
fatal clean over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts`; webui
**11,113 Vitest** specs passed, 21 skipped / 905 files with zero stderr or captured console output
(the 21 are the first-paint cases that need a built `dist/`, run without a build as CI does; they
pass in the build lane); full docs+app build clean (3,750 modules; entry chunk **316,622 B** built
stamped as CI builds it, 316,576 B unstamped, inside the 318,986 B budget, the
`PRE_REVAMP_ENTRY_BYTES` baseline 317,962 B plus 1,024 B, which Round 19 did not change, and under
the 400,000 B ceiling; bundle-first-paint 33 of 33 with `REQUIRE_DIST_BUILD=1`); eslint **0
errors, 0 warnings**; the design gates (37 tokens, contrast on 270 axes, colour-vision separable
chart ramps, 365 login accent composites), `check:types` (no drift), `docs:check`, `check_docs`
(91 pages), the knowledge corpus (1,310 chunks), `check_version`, the release notes (newest
update `0.2.1.2026-12-r19`) and the CI contract (3 workflows, 3 shipping Dockerfiles) pass.
The Console budgets were measured again on the integrated tree on an idle four-CPU machine
(`docs/research/2026-12-round19/ui/MEASURE.md`): axe and the reduced-motion check read 0 on every
page in both themes, opening Sources from What's new reads 84 to 90 ms against 200, and the Logs
explorer passes all 15 of its budgets; the 2,000-case Cases and Standup cold loads (382 to 498 ms
against 400), the Cases interaction delay at that scale (96 to 128 ms against 120) and the Chat and
Runbooks first-load layout shift (0.102, and 0.095 to 0.106, against 0.1) still read over, as
`docs/releases/known-limitations.md` records.

**Round 18 baseline (2026-12-09, Round 18 closing gates on `claude/round18` after the integration
fixes and the records):** backend **14,631 pytest** passed, 29 skipped and 0 failed with the
sandbox's proxy and AWS variables unset as CI runs; ruff fatal clean; webui **10,340 Vitest** specs
passed, 21 skipped / 822 files with zero stderr or captured console output (the 21 are the
first-paint cases that need a built `dist/`, run without a build as CI does; they pass in the
build lane); full docs+app build clean (3,662 modules; entry chunk **318,690 B** built stamped as
CI builds it, 318,644 B unstamped, inside the 318,986 B budget, the `PRE_REVAMP_ENTRY_BYTES`
baseline 317,962 B plus 1,024 B, which Round 18 did not change, and under the 400,000 B ceiling;
bundle-first-paint 33 of 33 with `REQUIRE_DIST_BUILD=1`); eslint **0 errors, 0 warnings**; the
design gates (37 tokens, contrast on 250 axes, colour-vision separable chart ramps, 365 login
accent composites), `check:types` (no drift), `docs:check`, `check_docs` (91 pages), the knowledge
corpus (1,185 chunks), `check_version`, the release notes (newest update `0.2.1.2026-12-r18`) and
the CI contract (3 workflows, 3 shipping Dockerfiles) pass.

**Round 17 baseline (2026-12-02, Round 17 closing gates after the review fixes on PR #155):**
backend **14,493 pytest** passed, 29 skipped and 0 failed with the sandbox's proxy and AWS
variables unset as CI runs; ruff fatal clean; webui **10,247 Vitest** specs passed, 1 skipped /
813 files with zero stderr or captured console output; full docs+app build clean (3,650 modules;
entry chunk **318,805 B** measured unstamped with `npm run build`, inside the 318,986 B budget,
the `PRE_REVAMP_ENTRY_BYTES` baseline 317,962 B plus 1,024 B, which Round 17 did not change, and
under the 400,000 B ceiling; bundle-first-paint 33 of 33); eslint **0 errors, 0 warnings**; the
design gates (contrast on 218 axes, 365 login accent composites), `check:types` (no drift),
`docs:check`, `check_docs` (91 pages), the knowledge corpus (1,150 chunks), `check_version`,
the release notes and the CI contract pass. On the 0.2.1 records tree before the review fixes
the figures were the same except 14,469 pytest, 10,238 Vitest specs / 812 files, an entry chunk
of 318,629 B and 1,145 chunks; on the integrated tree `d4c01945` before the records they were
those except 10,236 Vitest specs, 90 pages and 1,161 chunks.

**Round 16 baseline (2026-11-26, Round 16 closing gates, Round 16 SPEC §8.4):** backend **14,043 pytest**
passed, 29 skipped and 0 failed (27 PostgreSQL-only tests skip offline and run in the PostgreSQL
lane, and 2 audit tests need Elasticsearch point-in-time snapshots), with the sandbox's proxy and
AWS variables unset as CI runs (with them set, the 5 sandbox-only environment tests fail);
webui **9,955 Vitest** specs passed, 19 skipped (the cases that need `dist/`, run without a build as
CI does) / 786 files with zero stderr or captured console output, full docs+app build clean (3,622
modules; entry chunk 318,008 B with the build SHA and date stamped, inside the +1,024 B budget over
the `PRE_REVAMP_ENTRY_BYTES` baseline 317,962 B that Round 16 ratcheted down, and under the
400,000 B ceiling; motion remains lazy and off the entry path); eslint **0 errors, 0 warnings**; **zero new webui runtime
deps except the deliberate lazy `motion`** (12.42.2). The 0.x line (0.1 and 0.2) adds only
the explicitly pinned connector/SQL packaging dependencies required by its advertised
`full` image; the `core` image remains available. Round 16 lowered the
`PRE_REVAMP_ENTRY_BYTES` baseline to 317,962 B, the final tree measured with `npm run
build:app` (318,008 B stamped as CI builds it), 11,118 B below the Round 15 baseline
(Round 16 SPEC §8.1 "Entry bundle"). `engine/case_manager.py` `decide()` stays **byte-identical** to
the pre-Round-5 baseline `27f0983`; `engine/risk.py` / `engine/signatures.py`
**untouched** by Round 10 (the new risk gate is routing-only, #3); every round's
router/Settings decomposition kept all API paths byte-identical. The 12
non-negotiables (§5) held through every round — **#10 "sane defaults" now explicitly
means smart-autopilot-ON by default** (see §5, item 10). Test counts rise each
round — treat the figures above as the current verified snapshot and check
`Journal.md` for the current one before citing a different number.

### Round-by-round summary

Full prose detail for every round lives in `CHANGELOG.md` (append-only) and
`Journal.md` (append-only); design rationale for a round lives in its
`docs/research/2026-0X-roundN/` folder where one exists. This is a pointer index, not
a retelling — do not re-derive round detail from here.

- **Rounds 1–2** — the vendor-agnostic pivot (OCSF canonical schema, connector SPI,
  SQL `StateStore`, Wazuh, the standalone webui) + the 7-wave SOC overhaul (multi-user
  RBAC/OOBE, MFA/SSO, case status+disposition taxonomy, pluggable notifications,
  multi-source Auto-Correlate, threshold automation + threat-context, consolidated
  Settings) + Round 2 (account self-service, sessions + token policy, Settings-centric
  IA, Demo Mode, per-feed sources, Resend/SES + templates, per-user customization,
  command palette / global search / bulk actions / audit viewer). See `CHANGELOG.md`
  ("Waves 1–7", "Round 2") + `docs/research/2026-06-overhaul/` +
  `docs/research/2026-06-round2/`.
- **Round 3** (`bffe4b8`→`3610147`) — 12 requests: expandable nav, richer Settings,
  deeper branding/material, per-case human+AI collaboration, a posture dashboard +
  MITRE coverage, fine-grained custom-role RBAC, **+17 new enrichment providers (19
  total)**, in-app notifications, a standardized Models page, a forward-looking
  Standup, clearer cases + a ReAct trace timeline — plus a shipped security fix (RAG
  fencing inverted to a TRUSTED allowlist: `runbook`/`mitre`/`suppression` only,
  imported docs stay UNTRUSTED-fenced, OWASP LLM01). `docs/research/2026-06-round3/`.
- **Round 4** (`068ede4`→`1df27ac`) — "fix the logic, fine-tune the product": 3
  confirmed bugs fixed (single-source poller → `poller_manager.py` now fans out over
  every enabled PULL source; `Codex-opus-4-8` mispriced $15/$75 → corrected $5/$25 +
  cache/batch pricing applied; `acknowledge` now sets `INVESTIGATING`) + 12 requests
  (two-tier ALERT/EVENT ingestion, adaptive threshold auto-tuning, daily campaign
  correlation, entity baselining, LLM batch/flex pricing, a unified log view, tiered
  reset + fresh OOBE, login white-label). A 16-dimension audit found 16 confirmed
  issues, all fixed. `docs/research/2026-07-round4/`.
- **Round 5** (`5ab7c05`→`05552c7`) — "UI/UX overhaul + rules customization + custom
  dashboards + loose coupling": 9 goals G1–G9 — a cohesive measured-WCAG-AA color
  system (G1), ONE shadcn/Radix/Tailwind design standard (G2), a decluttered
  data-driven Settings (G3, 2673→575 LOC, 6→5 nav groups), a wide-real-estate
  dashboard (G4) with a compact ~52 px header (G5), a **Detection & Rules** editor
  with a version ledger + a pure-what-if preview that never bills the LLM (G6),
  **custom per-user dashboards** (G7), a single `FEATURES[]` registry + restored code
  splitting (G8, entry 537→264 kB), and an accessibility pass + 16-dimension audit
  (G9, 9 must-fix resolved). `docs/research/2026-07-round5/`.
- **Round 6** (one commit, 2026-07-02) — "fleet glitch-hunt + integration polish": a
  ~500-agent Opus fleet audited every webui file → 464 real findings, 423 fixed (47
  verified-not-real): custom-dashboard view-mode packing, `PageContainer` as the
  single width authority, the rules version ledger actually recording, one unified
  `SecretField` everywhere, WCAG-AA contrast fixes in both themes, an
  `AutomationNudge` beginner journey. `docs/research/2026-07-round6/`.
- **Round 7** (`850600f`→`7355a9a`, PR #23) — Overview became the **Security Command
  Center** (Active Risk Index + honest MTTA/MTTR/Dwell + live-delta KPIs); a
  durable-counter **Noise-Reduction** funnel (`GET /api/metrics/noise-reduction` +
  `stores/noise_counters.py`); a shared `source|ai|code` provenance tag; CaseDetail
  retold 8→5 tabs as a story ending in the pinned deterministic `DecisionCard`.
  `docs/research/2026-07-round7/`.
- **Round 8** (`58745fa`→`91aae40`, PR #24) — UI cleanup + glitch fixes: the risk
  index in its own card, the Cases sticky-header double-nested-overflow bug fixed, a
  horizontal QRadar-style Sankey ribbon for Noise-Reduction (superseded twice since —
  see Round 9/9b below), a de-carded plain header, reinvestigate rebuilding from
  stored evidence when the log window aged out. `docs/research/2026-07-round8/`.
- **Round 9** (`709e758`→`26c4266`, PR #25, 2026-07-05) — an 11-ask UI/UX overhaul:
  removed the redundant in-page tab strips that duplicated the left nav; Overview
  dropped LLM Spend from the hero (→5 alert/case KPIs) with a bigger Active Risk Index
  card; Noise-Reduction redesigned to horizontal aligned stage bars (a Sankey is wrong
  for a linear reduction); **Sources** rebuilt as a QRadar-style "Log Source
  Management" DataTable; CaseDetail's Investigation tab split into **Timeline**
  (what-happened + trace) and Investigation; Login/Wizard jank fixed; a **local /
  self-hosted LiteLLM (OpenAI-compatible) model provider** shipped
  (`POST/DELETE /api/llm/models/custom`, `POST /api/llm/providers/test`, $0 pricing,
  `litellm_api_key` secret). Also fixed a pre-existing bug: `POST /api/sources`
  dropped `configured_secrets`/`created_at` on every toggle/bulk/make-primary (now
  carried forward, regression-tested). No `docs/research/` folder (done
  efficiency-first) — see `Journal.md`'s 2026-07-05 Round-9 entry + git log
  `709e758..26c4266`.
- **Round 9b** (`71153f2`→`b0d8747`, PR #26, 2026-07-05 later) — hover-to-expand
  sidebar; Noise-Reduction reverted flat-bars→ribbon (prettier, per-stage hover
  detail); CaseDetail redesign (Timeline = "what happened" only; Investigation = AI
  assessment + pinned `DecisionCard` + full trace); Sheet widened to
  `max-w-[min(98vw,1400px)]` + "Open in new tab"; Overview → a Decision-Brief hero +
  a SOURCE SAYS/AGENT FOUND/CODE DECIDED provenance row. No research folder — see
  `Journal.md`'s Round-9b entry.
- **Round 9c** (`20118a7`→`2cc94c5`, PR #27, 2026-07-06, historical) — the dashboard
  rebuilt from scratch (Prisma/XSIAM-style); real **MTTD** (`Case.first_seen_millis` →
  case creation) and first-human-response from the **ACK/MTTA clock** (NOT dwell — a
  same-round bug caught and fixed so an AI auto-close is never counted as a human
  response); a burndown chart; noise-counters gained a terminal "closed by human"
  stage; the Cases list rebuilt (6-tile summary strip, monogram Assignee column). No
  research folder — see `Journal.md`'s Round-9c entry.
- **Round 10** (2026-07-09, committed to `Testing`) —
  "Autopilot & Comprehensive Ingestion + motion.dev": a **behavior change** — the
  suite now reads+reasons over everything and observes/recommends tuning **by default**;
  tuning writes are review-first unless confirmed-evidence auto-apply is explicitly enabled.
  **Comprehensive ingestion** — `background_scan_enabled` default TRUE; every event
  from every source is correlated + risk-scored + made visible; EVENTS-role clusters
  auto-forward to investigation via a deterministic risk gate at
  `risk_score >= auto_investigate_risk_floor` (default 70; below-floor stays a $0
  candidate, never dropped, #4) (Round 19: that volume gate is `events_routing.mode =
  "volume"` and still applies to undeclared feeds; the default `signal` mode forwards
  declared event clusters on signals only, event activity nobody picked up sits outside
  Active and SLA, and member lists keep the newest 1,000); ALERTS-role feeds bypass the
  gate and correlate
  `mode=EVERY`; one concurrency-safe global per-tick budget
  (`caps.max_auto_investigations_per_tick=25`) is shared across concurrent pull sources
  in the manager fan-out; each direct push batch enforces the same configured cap
  locally. Cap-deferred candidates drain on later ticks and investigations remain
  sequential within each handler; the daily budget is the GLOBAL spend bound for the
  pipeline (investigations, standup, scans, report summaries). **Since Round 12, Workspace
  and Case Manager chat are deliberately outside it** (`llm/gateway.py`
  `BUDGET_EXEMPT_SURFACES`: a `role=chat` call on `surface="chat"` is never blocked and its
  spend is excluded from what the gate measures, for both `budget.daily_usd` and
  `budget.monthly_usd`); chat's only spending bound is the optional daily
  `chat_agent.chat_daily_cap_usd` (off by default; there is no monthly chat bound), and
  every chat call is still ledgered through the one gateway (#6). **Autopilot smart
  defaults** (default-ON, $0/#3-safe) — threshold tuning (shadow-eval forced on),
  campaigns, cross-source correlation, SLA policy, priority matrix, realtime SSE, the
  threshold-automation engine (empty rule set), baseline (producer + a new
  silent-source detector); a new `Preferences.autopilot_profile` dial
  (conservative/balanced/aggressive, default balanced) scales risk-floor/daily-budget/
  cap together; batch, warning-only budget mode, and default notify/playbook rules stay
  opt-in. **Default budget backstop** — `BudgetConfig` is enabled by default
  ($10/day, 80% soft-warn, `on_exceed="block"`; an over-budget call routes to
  NEEDS_HUMAN, never closes, #3). **Migration** — a stored pre-overhaul config
  auto-adopts the new ON defaults behind an `autopilot_config_version` marker + a
  one-time banner; the `AutomationNudge` inverted into an "autopilot is on — here's
  what it's doing" reassurance card; pre-existing explicit opt-outs preserved.
  **Coverage observability** — a per-source last-poll snapshot + a new
  `GET /api/sources/coverage` rollup + `AuditDoc.source_id` filtering + a Sources
  coverage banner/Overview tile/Noise-Reduction "awaiting" stage. **motion.dev** —
  ONE new lazy runtime dep (`motion` 12.42.2, replacing the Round-5-removed
  `framer-motion`) behind `LazyMotion`/`domAnimation`, landing in an ~83.85 kB lazy
  chunk (entry was 281.44 kB at the time of Round 10; it is 371,859 B at the Round 13
  chat gates, against the 400 kB ceiling in `bundle-first-paint.test.ts` — check the artifact, not this
  line), animating route transitions, CaseDetail tabs, Cases
  bulk-bar/row reflow, the nav rail, and KPI count-ups — reduced-motion honored.
  Built research(vendor+standards) → code (5 batches) → adversarial verify (5 major +
  6 minor found) → fix (all) → re-verify. No research folder (efficiency-first) — see
  `Journal.md`'s Round-10 entry.
- **Deep-audit hardening** (`c5516e5`→`abd0385`, 2026-07-14/15, on `Testing`, local/not
  pushed) — a 24-subsystem-auditor Workflow over the whole backend (~200 files) with
  every finding adversarially re-verified → **47 fixes, one atomic commit each** (no
  co-author). Clusters: `#9` fence provenance-label injection; authZ on setup-secrets /
  investigate / overview / chat / case-thread edit-delete; OIDC browser-bound state +
  verified-email linking; KV lost-update CAS (`kv_mutate` + real `put_if`); durable
  object-store/Kinesis cursors; non-PIT pagination cap; poller no-duplicate-closed-cluster
  + drain fairness; MTTA human-ack-only; timestamp/ModSec/severity-scale/batch-cache
  correctness; SSE + cache + rate-limit + lock-registry bounds. **#3 verified clean —
  `decide()` untouched.** Green: 1942 pytest / webui 1349 Vitest unchanged. See the
  2026-07-15 `Journal.md` entry + the matching `CHANGELOG.md` Development snapshot.
- **Round 11** (2026-08-22, on `claude/dashboard-user-management-improvements-av091r`,
  PR to `Testing`) — 10 operator requests in five groups, each built/tested by its own
  sub-agent and adversarially reviewed: the landing dashboard renamed **Cyber Defence
  Center** + hover/focus trendlines on every metric with an honest series (new
  `GET /api/metrics/trends` cohort buckets) + FP-rate compare-chip removal + a
  token-only design pass; the FP%/auto-closed slowness fixed at the root (a shared
  single-flight 5s case-page cache in `api/metrics_shared.py` collapsing a 5-endpoint
  ×5,000-doc fan-out to one scan, `count_created_since` push-down, ~31% faster
  posture math byte-identical, stale-while-revalidate on window change); **admin-
  mandated MFA enforced inside the login phase** (per-user `mfa_required` +
  pending-token-gated `enroll-setup`/`enroll-confirm`, env-admin lockout fixed);
  richer user creation (display_name/email/phone/custom_roles at creation, live
  role-permission summary + inline custom-role fine-graining); **19 new enrichment
  providers (38 total) with manifest setup_steps/example setup guides**; and the
  TOTP QR encoder made ISO/IEC 18004-conformant (version-info blocks for v≥7,
  format-copy order, Reed-Solomon off-by-one — QR scanning works now). See the
  2026-08-22 `Journal.md` entries.
- **Chat revamp** (2026-10-07→09, PR #129 into `Testing`) — Workspace Chat rebuilt as a
  read-only multi-lookup analyst assistant with blocks, citations, reports and a live
  token meter; see `docs/research/2026-10-chat-revamp/SPEC.md` (A1–A38) and `BLOCKS.md`.
- **Round 12** (2026-10-10→, branch `claude/round12`, PR to `Testing`) — 11 operator asks,
  17 decisions, the round SPEC's 16 work packages (WP-FEAT ran as A and B, and WP-GEN
  regenerated the generated artefacts), each implement → two adversarial reviews → fix:
  **chat without limits** (`chat_agent.limits_mode="unlimited"` by default with a one-time
  `chat_limits_version` migration; loop guards instead of caps; automatic continuation;
  a running conversation summary in a `CONVERSATION_SUMMARY` untrusted fence and
  `recall_observation`; Stop abandons the in-flight call; chat OUTSIDE the daily and
  monthly AI budget with an optional chat-only daily cap); **exact aggregates** for chat
  and dashboards (`engine/case_aggregate.py`, `engine/time_windows.py`, `case_stats`, any
  window incl. all time and calendar periods, comparisons; store-wide dashboard totals
  exact at any size, window figures exact up to 20,000 cases per window and lower
  bounds beyond it); `AUTH_TOKEN_HOURS` capped at 144 h; chat features (clarify, zero-result suggestions, reports saved
  from the answer header, step inspector, answer ratings, Add to case, prompt library +
  promptbooks, `/compact`, Ask AI entity chips, conversation width, chart Group by/zoom/
  image download); the **agent-working indicator** + live rejoin (process-local turn
  registry, per-turn event ring, owner-only `chat.turn` and `chat.read` SSE); **Remember me**
  (server-bounded 6/12/24 h sessions, browser-managed passwords, browser-session cookie
  otherwise, registry-aware `/auth/me`); reliable report downloads + Word/Excel; Overview
  and Case Manager redesigns with the **analyst-classification headline** (`caseOutcome`,
  the "closed as FP still Undetermined" fix, disposition on every terminal path); Apple
  design foundations. `decide()` untouched (#3); every new call still one gateway call
  and one UsageDoc (#6). Records: `docs/research/2026-10-round12/SPEC.md` (decisions +
  "As built"), chat-revamp SPEC amendments A39+, and the Round 12 `Journal.md` entries.
- **Round 13, chat** (2026-10-17→23, same branch, merged into `Testing` through PR #132): the operator asked for a
  neater chat and dynamic suggestions. **Dynamic $0 starters** computed by code from the
  suite's own state under each viewer's grants (`engine/chat_starters.py`,
  `agents/chat_starter_text.py`, `GET /api/chat/starters`, `POST /api/chat/starters/events`,
  the `chat_starters` KV namespace; no model call, no log read; a referenced value fenced as
  `entity_ref` live and on replay, origin `starter`): a bottom-anchored start stack with a
  greeting, a "Since …" catch-up line, 3 or 4 ranked cards with Hide for a day, and
  category pills; a catch-up line in an open thread; up to three Case Manager case chips;
  `chat_agent.dynamic_starters` and two personal switches default on. **Anchored
  follow-ups** (`agents/chat_followups.py`, at most 3, no extra call); **conversation
  titles** from the first answer's header; a 42rem **reading column** with compact and wide
  blocks and a 38rem prose measure; quiet block headers and one shared scope line; the cost
  on the meta row with tokens in the usage card; a calmer composer, run log and history
  rail; Demo answers every starter and chip. `decide()` untouched (#3). Records:
  `docs/research/2026-10-round13/SPEC-chat.md` (§10 "As built"), chat-revamp SPEC
  amendments A64 to A68, BLOCKS amendments 32 and 33, and the Round 13 `Journal.md` entries.
- **Round 14** (2026-10-25→29, branch `claude/round14`, PR to `Testing`): nine operator asks.
  The automatic sign-out notice no longer states the session length; the Audit log is a
  server-paged page with three scopes, search, an inspector side sheet and an audited CSV or
  JSON Lines export (`audit:export`, fresh sign-in; `routes_audit`, new record fields, request
  ids and before/after `changes` on every writer, audit before visible); the Overview entry
  opens a **Dashboards library** (the Cyber Defence Center, marked Default and still the
  landing page, plus SOC operations, Detection and data health and Executive summary, and the
  viewer's own boards; `GET /api/metrics/breakdown`); the Overview's two band headers are
  gone; the chat Timeouts and capacity defaults are tripled (`chat_limits_version` 2); every
  rule name opens one **rule sheet** (`RuleLink`, `GET /api/rules/summary`, "Open all in
  Logs"), and Logs and Cases take an exact rule filter; severity breakdowns use named levels
  with top rules and Split by; a docked navigation rail and the Overview's panels and header on
  every page, grouped Settings; and playbooks and runbooks are merged into **one Runbooks
  feature** (phased procedures with five step kinds, deterministic matching with a reason, a
  per-case run with a Next step card, Draft, In review, Published and Retired versions, 12
  built-ins, a one-shot audited migration, `runbooks:run` and `runbooks:publish`, the
  investigator reads only Published text; `/api/playbooks*` reads stay as aliases for one
  release and writes answer 410). `decide()` untouched (#3); every new model call goes through
  the gateway (#6); storage is KV only (#12). Records: `docs/research/2026-10-round14/SPEC.md`
  (§11 "As built"), chat-revamp SPEC amendments A69 to A73, BLOCKS amendments 36 to 39, and the
  Round 14 `Journal.md` entries.
- **Round 15** (2026-11-23→24, branch `claude/round15`, PR to `Testing`): six operator asks. A
  **role-based access switch** on Roles & permissions (`PUT /api/rbac`; only a stored Super admin,
  with a strict fresh sign-in; `PUT /api/settings` answers `409 rbac_switch_moved`); truthful
  **setup-wizard** wording (`llm/readiness.py` `ai_runtime_status`; Ready for live triage needs a
  source and a provider the default investigation models can call); **Team activity**
  (`#/team`, `team:view`, a pure fold of audit rows into per-person, per-day counts with a chart,
  a person sheet and a CSV; counts with context, never a ranking or score); a **stronger close**
  (the disposition asked once, Actions taken, Rate the AI collapsed, no `actual_outcome` with the
  grade) and **screenshots** on cases (PNG, JPEG or WebP, structure checked and metadata stripped,
  20 per case, 20 MiB per case, 2 MiB each, never sent to a model); an **auto-close review** (about
  5% of automatic closes, at most 10 a day and 3 per rule, classified before comparing with the AI,
  kept out of agent statistics, an Effectiveness module with a Wilson interval from 30 reviews);
  and a calmer **Case Manager** (one control band, two-line rows, one primary action plus Take
  action, five tabs, an eight-section facts rail; Round 16 replaced them with six tabs and the
  case facts inspector). Human case work writes structured audit rows
  (`case.acknowledged` to `case.graded`), re-investigation keeps people's work, and Super admin
  accounts are for Super admins only. `decide()` untouched (#3); no new model call (#6); storage
  is KV only (#12); no new dependency; the entry baseline ratcheted down to 329,080 B. Records:
  `docs/research/2026-11-round15/SPEC.md` (§8 "As built") and the Round 15 `Journal.md` entries.
- **Round 16** (2026-11-24 to 26, branch `claude/round16` from `3cfd5c0`, PR to `Testing`, then
  release 0.2.0): ten operator asks. **Visible AI work**: a server registry of queued and
  running AI runs (`engine/investigation_registry.py`, process local, `GET
  /api/investigations/active`, `case.investigation` frames on a new `investigations` topic), the
  case header chip "AI working · m:ss" with a popover of the five steps and who started the run,
  the queue row mark, the Case Manager navigation count, close and bulk dialogs that warn the
  run's result will replace a close made now (the run's result stays authoritative, D10), Inbox
  notices when a manual run ends or replaces a close (`case.close_replaced`), a non-blocking
  Reinvestigate (`wait=false` answers `202`; `409 investigation_running`; a closed case is
  reinvestigated in place or answers `409 open_case_exists`), a per-case write lock shared by the
  pipeline, the case actions and the collaboration writers, and one multiplexed EventSource per
  page. **A
  segregated Case Manager**: no page header, the `[` queue fold, a counted empty pane, six tabs
  one lane each (Brief, Evidence, AI investigation, Response, Activity, Chat on Alt+1 to Alt+6;
  Alt+2, Alt+4 and Alt+5 changed meaning), a 118 px header with one meta strip and the case facts
  inspector (`]`, six sections). **A quiet sign-in page** on Console tokens with "Remember me" and
  no duration (the D9 subject removal retired the login accents gate). **Explainable numbers**:
  the Explain kit (`@/design-system/explain`: a hover line and a click panel with inputs, steps,
  rounding, provenance and Copy calculation), recorded risk inputs (`engine/risk_explain.py`,
  `RiskBreakdown.inputs`) and the recorded decision gate, a server SLA reading
  (`engine/sla_reading.py` on `metrics.sla_case_reading`), one Wilson interval
  (`engine/stats.py`), and `GET /api/metrics/explain` behind the dashboard figures. **Every record
  reachable**: `GET /api/cases/{id}/events` (the case's own raw events re-read on the read-only
  client, #1) and `/usage` (every model call with its rates; ledger rows now record their rates
  and `price_basis`), View all fields, trace Details, history reasons. **What's new and
  Communication**: the Notifications navigation group is now Communication (Inbox and What's
  new; the group id stays `notifications`), a once-per-update welcome that new accounts start
  with marked seen (`backend/app/whats_new.py`), a release tracker page and a generated Help
  Center page from
  `docs/releases/notes/`. **The bug hunt**: 81 confirmed ids, 75 fixes and 6 merged duplicates,
  among them the read gates on 18 GET routes with a CI coverage rule, the server-enforced forced
  password change, the MFA lock, Super-admin-only single sign-on, the SLA clock on agent-closed
  cases, the deferred drain at scale, Demo Mode that never reads a tenant source, and eleven
  accessibility fixes. **Release 0.2.0**: version 0.2.0 and documentation line 0.2 with
  `/docs/0.1/` redirect stubs, the `ARYDESTROYER/Kavach-AgenticSOC` identity (the bootstrap
  refuses an `.env` without it), the Apache-2.0 license, Dependabot on `Testing`. Three new
  feature routers (46 in all), the cases index joins audit and config as an additive
  Elasticsearch bootstrap exception, and the What's new process rule above. An acceptance
  pass then checked each operator ask from the operator view in the seeded Demo and reported
  66 gaps; seven fix packages, each reviewed, confirmed and fixed them, with WP17D for the
  release tracker screenshots and FXF for the reviews' leftovers (SPEC §8.6). `decide()` and
  `engine/risk.py` byte-identical (#3); no new model call (#6); KV only, no new namespace (#12);
  no new dependency. Records: `docs/research/2026-11-round16/SPEC.md` (§8 "As built"), the
  bug hunt in `docs/research/2026-11-round16/review/bug-hunt.md`, the acceptance pass in
  `docs/research/2026-11-round16/acceptance/acceptance-pass.md`, and the Round 16
  `Journal.md` entries.
- **Round 17** (2026-12-02, branch `claude/round17` from `2e5f1835`, heading to 0.2.1): four
  operator asks, built as four packages, each independently reviewed, then merged and gated
  together. **The sign-in page and the code step** (R17-SIGN): the operator asked for the
  earlier sign-in look and an aesthetic one-time-code page. The Round 15 identity canvas
  returns (one slab on a warm canvas, the `LoginAuthBackdrop` tiles as their own lazy chunk,
  which stop after 30 seconds, the shine button and 48px fields with edges at 3:1) beside the
  Round 16 appearance group and behaviours, and the `login accents` gate returns as step 6 of
  `npm run gates`; an account with two-factor sign-in gets the **Enter your code** step
  (`OtpCodeInput`, one field drawn as two groups of boxes, three and three for the default six
  digits, and checked once at the last digit, `CodeStep` as its own chunk, a recovery code instead, Change account, no resend), the
  MFA setup card confirms with the same boxes, and `POST /api/auth/reauth` now checks the code
  or a recovery code for such an account under the sign-in lock (`401 reauth_required` with
  `code_required` or `bad_code`, `429 mfa_locked`). **The case Summary** (R17-SUM): the
  operator found the Brief cluttered and asked for a premium summary page in the manner of
  Microsoft Sentinel and Cortex. The first case tab is the **Summary** again (id `overview`,
  `tab=summary` accepted in a link): `casedetail/summary/**` draws the AI summary as the hero,
  then Next step, Decision, Detection, Context and a five-row Timeline as design-system
  `Panel` modules on a `@container/summary` grid (one, two or three columns by pane width;
  from 64rem the Next step sits beside the hero and no module spans a wide, sparse band); the
  Decision record (a flat list) and "How this case was built" open in non-modal side sheets
  that return focus to their opener only when dismissed, never dismiss a modal case, and never
  block the case's keyboard (`casedetail/caseSheet.ts`); the decision line never says the AI
  closed a case; the triage read gains `mitre` and `mitre_total` from the bundled corpus (read
  only, no enrichment call); the AI investigation tab carries the recommendation line;
  `OverviewPanel` and `DecisionLane` are gone. **Runbook fields ten times larger** (R17-LIM):
  runbook text fields and content lists ten times larger except the titles, while identifiers,
  fixed-vocabulary values such as the case statuses, the six phases, lookup bounds and the
  library's capacity keep their limits (a step's instructions 20,000 characters, 400 steps, the
  Markdown file 640 KiB; 20 MiB per runbook's history, 10 MiB per case's runs and 5 MiB per library request, which the bundled
  Web UI proxy allows on `/api/runbooks`), and the investigator guidance limit is a setting,
  `runbooks.investigator_guidance_max_chars` (6,000 characters by default, 3,000 to 30,000): a
  Published version over it guides people only and is no longer refused at publish, and the
  case queue reads a small per-case progress summary instead of each case's runs. **Runbook
  trials** (R17-TRIAL, three parts and a review fix round): the operator asked to run a
  runbook beside the normal investigation on the cases it matches, measure whether it does
  better over time, and then move it from trial to the standard state. A version in review
  goes **In trial** (opt-in, `runbooks:publish`), then **Published**: a sampled new case gets
  a separate investigation with the trial version's guidance on an isolated stack
  (`engine/runbook_trial*.py`, the `runbook_trials` KV namespace, `routes_runbook_trials`),
  compared case by case with the live run and with people's classifications. The reading is
  one of Trial ahead, No clear difference, Trial behind or Not enough evidence yet (an exact
  McNemar test on the classified disagreements, 0.01 until the target and 0.05 after; one
  trial-only missed threat reads Trial behind at once), with a People column labelled
  "Comparison, not cause" and a breakdown by the guidance the normal investigation had. A
  version the investigator would not be given cannot start (`422 runbook_trial_ineligible`,
  explained before the click); both answers stay hidden while a case is open or its review is
  pending; a trial disagreeing with an automatic close may ask for a blind review, counted
  apart from the random sample. Sampling is serialised so the daily caps hold; the router's
  benign shortcuts are counted, never stored; a live run the time cap stopped (the
  investigator's own stop included, `CaseBudget.time_capped`) is never sampled; each Lookup
  dry run read is audited. The Console's Trial view is its own lazy chunk
  (`webui/src/soc/runbooks/trial/**`); the Settings **Trials** group edits `runbooks.trial`;
  the Demo seeds one runbook in trial (`engine/demo_runbook_trial.py`). Spend goes through the
  one gateway on the `runbook_trial` surface inside the daily budget, stopping at 80% of it
  and at its own caps (#6); the live case is never written and `decide()`, `engine/risk.py`
  and `engine/signatures.py` are untouched (#3); every shadow action is audited (#2); log
  values stay fenced (#9); one new KV namespace, `runbook_trials`, and no new index or table
  (#12); no new dependency. A randomised human arm is a known limitation; the round's others
  are in `docs/releases/known-limitations.md` under Version 0.2.1.
- **Round 18** (2026-12-08 to 09, branch `claude/round18` from `d1533adc`, folding into the
  untagged 0.2.1 candidate): three operator asks, built as three packages, each reviewed and
  fixed, then merged, reviewed again as one tree (24 confirmed findings, all fixed or left to
  these records) and gated together. **Chat log querying on Elasticsearch** (LOGQ): the
  operator asked that chat investigate "all logs from this IP" on the main SIEM. A new pure
  `connectors/entity_fields.py` searches a value (IP or CIDR, user, host, domain, hash, URL) in
  every role field of its kind (`source.ip`, `destination.ip`, `client.ip`, `server.ip`,
  `host.ip`, `related.ip` and the source's own mapped fields), one exact clause per field
  typed from `_field_caps` on the read-only key (cached ten minutes), compiled as
  `LogFilterQuery.entity_any` for Elastic, OpenSearch and Wazuh and matched in Python
  elsewhere; a source that cannot search the value is `not_searchable`, never an exact zero.
  Chat gains `investigate_entity` (the entity profile in one call: matched-as counts, top
  counterparts without the value itself, a role timeline, the newest events, per-source Query
  blocks with the native Query DSL, related cases) and `log_fields`, and `search_logs` and
  `log_stats` take the entity and new fixed group fields; an entity question reads 7 days and
  widens once to 30; `chat_agent.max_log_reads_per_turn` (40) bounds a question's source
  reads, the forwarding re-read included; every source read is one `ES_QUERY` audit row with
  `source_id`, `query_text` and its window, recorded before it is sent (#2). The analyst gets
  **View event** (`GET /api/logs/event`, `api/routes_log_event.py`, the 48th feature router,
  read-only client, coalesced `logs.event_viewed` rows, never sent to a model) and **Open in
  Logs** with the entity filter; the model still gets counts, top values and at most five
  fenced sample rows (#7, #9; chat-revamp SPEC A74, BLOCKS amendment 40). Demo Mode gains an
  **Elasticsearch (ECS logs)** source (`engine/demo_elastic.py`, the real connector over the
  in-memory client, read only) and routes entity questions; `scripts/probe_entity_fields.py`
  lets an operator check their mapping, since CI has no real Elasticsearch. **A visual case
  Summary** (SUM): the operator found the Summary "just text". It is now an incident overview
  of hand-built graphics on Panels (`webui/src/soc/pages/casedetail/summary/**`): a Situation
  band (the verdict's confidence against today's auto-close bar with the combined result, the
  risk composition from the recorded factors ending at the score, the SLA clocks), the AI
  summary with Key findings, the runbook Response strip, the Attack chain counting techniques
  (tactic order in `webui/src/lib/attack-tactics.ts`), Activity on two lanes with their own
  scales, Scope as a who-to-what flow from a lazy `/events?limit=50` read under
  `sources:read`, and Related cases from the triage read's new `related` (case store only, at
  most five); the inspector's factor disclosure is gone, the phone case header has one
  overflow menu, and the one-home rule lets the Summary draw the instruments behind the
  header's chips. Measured by `docs/research/2026-12-round18/case-summary/measure-case-summary.mjs`
  (A1 to A7, light, dark and forced colours). **Interface fixes** (UIX, from a 25-item
  heuristic sweep): a 3:1 keyboard highlight in menus, selects and the palette (a new contrast
  gate pair), palette Enter on the first row on screen, Case Manager on the queue below the
  1280px split, queue status words whole, the Metrics Operational range on LLM spend,
  distinct disposition colours (a CVD gate set), trend charts with a scale, the Settings
  section "Correlation, risk, auto-close" (id `detection`), the sign-in **Use these**, 24px
  checkbox targets and one `PanelLink` grammar. The integration review brought the entry chunk
  back inside its budget, escaped the KQL rendering of id reads, counted the forwarding
  re-read against the read cap, named every entity row's source, showed query blocks only for
  sources whose query held the value, and let "All related" land on the cases it counts.
  `decide()`, `engine/risk.py` and `engine/signatures.py` untouched (#3); no model call added
  (#6); no new KV namespace, index, table or dependency (#12). The round's limitations are in
  `docs/releases/known-limitations.md` under Version 0.2.1; the hunting December MVP and
  January backlog are ROADMAP section L.

- **Round 19** (2026-12-12 to 13, branch `claude/round19` from `b35d7587`, folding into the
  untagged 0.2.1 candidate): five operator asks, built as a UI foundations package (UIF) and
  five packages from six specifications, each critiqued independently; UIF was built first,
  reviewed twice and fixed, and each of the five packages was built in two parts, reviewed twice
  (contract and experience) and fixed, then merged in the order EVR, SRC, EVT, TRIAL, UIX, with
  two integration agents fixing the seams (decisions D1 to D46). **Event logs beside alerts**
  (EVR): the operator said event logs, not only forwarded alerts, were about to flow in. A
  cluster from a feed declared as Events goes to a paid investigation only on a signal
  (`engine/events_routing.py`: an allowlisted rule, a detection rule mapped to ATT&CK, a high or
  critical event, a cached known-bad address, a warm baseline anomaly, or a busy critical asset
  with a sign beyond volume; `events_routing.mode`, default `signal`, `volume` keeps the Round
  10 gate); records whose feed declares no role keep the Round 10 gate (D41); a cluster no
  signal sent stays a candidate as **Event activity**, a fifth Case Manager scope outside
  Active, the SLA tiles and the response clock, with **Why is this waiting?**, Suppress similar
  and the allowlist (`api/routes_event_activity.py`; never for a module value, `409
  rule_is_module`) and a link to set asset criticality;
  `budget.events_share` (0.6) stops event investigations at that share of the AI budget, never
  routing to `NEEDS_HUMAN`; a case keeps its newest 1,000 member references and counts every
  event it attached in `member_count` (`engine/case_members.py`); `GET /api/cases` gains
  `activity`, `compact` and the `member_count` sort; the first noise stage reads "Records
  ingested"; Settings → Advanced → Event routing, the Budget card and a Metrics routing panel.
  **The Logs explorer** (EVT): one query language (`connectors/filter_grammar.py`, ROADMAP
  HUNT-04) compiled to the Query DSL with bound values and to a linear-time Python match, seven
  `/api/logs/explore` routes (`api/routes_logs_explore.py`, `engine/log_explore.py`, coalesced
  `logs.searched` rows), one `EventTable` (Logs, case Evidence and a source's Events tab) and
  one `EventSheet` (those and chat), Surrounding events, Live, the field sidebar, the entity band,
  autocomplete, keys and a phone list, and a Demo corpus of about 5,000 ECS documents over 14
  days (`engine/demo_event_logs.py`). **Sources** (SRC): the operator asked for a detailed
  source page and a Test connection that tests everything and shows what it sees. Each source
  has a lazy page (`webui/src/soc/sources/**`, seven tabs); Test connection runs 21 checks in
  five groups (`engine/source_test.py`, `api/routes_source_test.py`) and receiver checks R1 to
  R6 with a parse preview, its last report kept in the new KV namespace `source_tests`; a
  stepped Add a source flow replaces the retired `SourceEditor`; `GET
  /api/sources/{id}/insights` (`api/routes_source_insights.py`); one connection resolver binds
  every saved key to its address (`es/source_connection.py`, D38, a #1 fix; an environment
  `CONNECTOR_SECRETS` key to its source id), a too-powerful key is
  refused at save (D9) and re-checked once its last check is over six hours old (at startup,
  after a source change or on the next health read); OpenSearch and Wazuh read an honest "this
  backend reads Elasticsearch only" (D37). New audit actions `source.tested`,
  `source.key_refused` and `source.key_checked` (system), `routing.forwarded` and
  `routing.events_share_reached`, and `logs.searched` with the target type `logs`. **Runbook
  trials** (TRIAL): the operator asked why there was no button to start a trial and why a
  published runbook could not go back. The trial control is always present with its reason;
  **Move back to trial** copies the live text to a new version in review and trial (D28, `POST
  /api/runbooks/{id}/return-to-trial`, four audit actions); a trial's view gains telemetry in
  six sections with a side-by-side case inspector (`GET /api/runbooks/{id}/trial/telemetry`),
  the library a Trials panel (`GET /api/runbook-trials`) and Completed and Median to complete
  columns, and a published runbook a Performance view (`engine/runbook_performance.py`).
  **Standardisation** (UIF and UIX): `@/lib/time` with the viewer's zone, the Appearance group
  (table density, time zone), the range picker with calendar and custom ranges, side sheet
  kinds, `CaseStatus`, `SeverityWord`, `DemoNotice`, a calmer top bar, the Approvals rail count
  (`api/routes_nav.py`), loading that holds its place, British spelling with a guard, and
  `docs/research/2026-12-round19/ui/measure-smoothness.mjs` with per-page budgets. **Research
  only**: investigator log access and a daily event review at 06:00
  (`docs/research/2026-12-round19/hunting/PLAN.md` and its critique; ROADMAP section L). The
  integration fixed the seams (the one event sheet everywhere, open-case figures without Event
  activity, the `member_count` sort field and mapping, the Demo's Event activity cases and its
  date fields, an inert page behind an open select, the Team range in the address), then an
  integration review of the merged tree from four lenses (42 of 43 findings confirmed) was
  fixed in five groups, with five more items found on the way (47 in all): the key-address rule
  holds on every path (one address for the check and the client, link-local in any written
  form, the legacy test, type changes, settings removals and resets, no new key kept in a source's
  config with `422 source_secret_in_settings`, and the deployment's keys kept at its address
  with `422 deployment_key_required`); open Event activity is left out of the open figures,
  chat's `case_stats` and the open breakdown charts included after the review's leftovers
  (chat's open-and-closed split, the top rules' **Open now**, the rule sheet's **Still open**
  and chat's open filter asked for `event_activity_open` still count it), and MTTA, dwell, MTTR, the response trend and Team activity's time to
  acknowledge start when a case left it; a module value reads as **Module** and is never
  allowlisted as a detection rule (`rule_kind` on the triage read, `409 rule_is_module`); Logs
  search reads push sources; a source's Events tab uses the one event table and
  `SourceLogsSheet` is removed; the Demo writes its role split and its Inbox follows what the
  product sends; the rule sheet says alerts, events or records by what a rule matched
  (`alerts.record_kind`); and every time names its zone. Five feature routers (53 in all),
  one KV namespace (`source_tests`) and the additive `member_count` mapping; `decide()`,
  `engine/risk.py` and `engine/signatures.py` untouched (#3); no model call added (#6); no new
  index, table or dependency (#12). The round's limitations are in
  `docs/releases/known-limitations.md` under Version 0.2.1.
- **Round 20** (2026-12-16 to 17, branch `claude/round20` from `92ace0fe`, folding into the
  untagged 0.2.1 candidate): the operator asked that event ingestion stay and that the
  investigator browse every log and event in the SIEM to investigate alerts better, that chat
  tell alerts from event logs, for the 06:00 daily event review, a sleek and clean chat page, a
  Health page in Settings, and records complete and true because 0.2.1 goes to `main` after
  `Testing`. Five packages from five specifications, each critiqued independently and revised
  (round decisions R20-D1 to R20-D5), built in parts, reviewed and fixed, merged in the order
  LOGS part 1, HUNT part 1 items 1 to 3, HEALTH, REL part 1, HUNT parts 1 and 2, LOGS part 2,
  CHATUI, the REL part 2a code fixes, the chat integration with LOGS and HUNT, and HUNT part 3,
  then an integration review of the merged tree from six lenses (48
  findings, 42 confirmed, fixed in three tracks with their own verifiers). **Investigator log
  access** (LOGS): `investigator_logs.mode`, `v1` (the original access) by default and `v2`
  opt-in (`agents/investigator_logs.py`), gives the investigator chat's log tools across every
  browsable source, an opening read by code of the case's entity, host and user, the case window
  widened to 24 hours, 7 days and 30 days with reasons, `caps.max_log_reads_per_investigation`
  (12) and v2's own tool-call, token and time caps, and grounded citations: evidence items carry
  `event_refs`, `read_refs` and `queries` (the cases mapping extension), and the AI
  investigation tab lists **What the investigator read** (`GET
  /api/cases/{case_id}/investigation-reads`); **Compare with your analysts' classifications**
  runs v2 beside v1 on sampled cases on the Round 17 trial machinery
  (`/api/investigator-logs/comparison`, `engine/investigator_mode_trial.py`), and an offline
  corpus lane measures reach and grounding (`engine/investigator_eval.py`; v2 evidence recall
  0.956 against v1's 0.000 on the scripted planner); the default stays `v1` (LOGS-D2). Every
  agent log read (chat, investigations, the daily review, trial investigations) writes its
  `ES_QUERY` audit row before it is sent (#2, `engine/read_audit.py`) and shares one read limit
  per source and process (`engine/source_read_limiter.py`,
  `caps.max_log_reads_per_minute_per_source`, 120). Every row and aggregate chat and the
  investigator see carries its **record kind**, alert, event or undeclared, from its feed's
  declared role (`engine/record_kind.py`; the Logs Kind column and chart split, the event
  sheet's kind line, chat's Records by kind; an alerts-filtered chat answer opens its alerts in
  Logs with the alerts role, and the Kind legend leaves out a kind with no records). **Threat
  hunting and the daily event review** (HUNT): chat gains `hunt_analyze`, `run_hunt`,
  `hunt_library` and `hunt_reports`, a `## Threat hunting` prompt section and six promptbooks,
  and a hunt outcome checked by code (`agents/chat_hunt.py`); six built-in hunts and 18 use
  cases, 9 tested (`backend/app/hunts/`); an evaluation corpus and a CI lane, the Hunt
  evaluation gate (`engine/hunt_eval/`); and the **daily event review** at 06:00 in the SLA
  zone, off by default (D22), owned by the person who turns it on after a passing source test,
  a `hunt_run` job of seven methods with read, time and lead caps, leads with grades, Promote
  (a case held for a person), Investigate and Mark benign, lead triage by the investigator off by
  default (REV-08, on the `hunt` usage surface), the **Hunts** page under Workspace
  (`webui/src/soc/hunts/**`), the `daily_review` notice template, a Standup line, a Jobs row
  and a Health row; `hunts:read`, `hunts:run` and `hunts:manage`; 21 routes under `/api/hunts`
  (`api/routes_hunts.py`); the review is edited only through `PUT /api/hunts/schedule` (`PUT
  /api/settings` answers `409 hunting_moved`) and its job is never submitted directly (`422
  hunt_run_not_submittable`). **The chat page rebuilt** (CHATUI): one centred column, a
  centred composer on a new chat, one process line per answer, answers on panels with legends
  that carry totals, one inspector panel per conversation, an offline notice, and the
  conversation width bounding charts and tables (Comfortable 48rem, Wide 72rem, Full width the
  default). **Health** (HEALTH): Settings → Organization → Health (`settings:read`), a verdict
  with reasons, a state for each part and one hour and 24 hour trends from 45 checks
  (`engine/runtime_health.py`, `engine/health_assess.py`, `api/routes_health.py`: `GET
  /api/health/runtime` and `/api/health/runtime/support`, `health.support_copied`). **Release
  work** (REL): the rollback lane boots the published v0.2.0 (`57eab676`) against data written
  by this release and back, both scenarios passing; the screenshot pipeline
  (`scripts/screenshots/`); the setup wizard's one filled primary action; `run-demo.sh` keeps
  its cache in memory; the Help Center serves its own fonts. The integration review fixed
  record kinds in the Demo planner, rule names on module-ruled sources, the Demo's review dates,
  Promote's owner and count, the zone change warning, triage evidence without `sources:read`,
  source deletion leaving the review's plan, old report documents purged, chart dates day first
  and the Logs chart's Kind split; a third-party name cited for attribution stays verbatim. Three
  feature routers (56 in all), one KV namespace (`hunts`, its eight fields in the config mapping
  extension), the cases evidence fields, one scheduler loop, one job kind (`hunt_run`) and one CI
  lane (21 in all); `decide()`, `engine/risk.py`, `engine/signatures.py` and
  `engine/case_manager.py` untouched (#3); every model call through the one gateway (#6); no new
  index, table or dependency (#12). The round's limitations are in
  `docs/releases/known-limitations.md` under Version 0.2.1.
- **Round 21** (2026-12-22 to 27, branch `claude/round21` from `dfbcd6bf`, with `origin/Testing`
  merged in at `c6293fdc` and again at `6d9b9f24`, after pull request 166 was merged as
  `e8adb96e`, and the work since in pull request 167, merged as `dfedfa75` on 2026-12-31, folding
  into the untagged 0.2.2 candidate on
  documentation line 0.2):
  eight asks (better runbook choice with a setting to switch methods, trial runbooks missing from
  Start runbook, research on learning from people's runbook overrides, a standard interface with
  more sources and marks and calmer loading, key guides, a guided tour, a review of a fork's
  `Testing` branch, the highest quality). Seven research notes (RBSEL, TRBUG, RBOVR, UIX,
  KEYGUIDE, TOUR, EXT), a plan (D1 to D20; the four questions for the user are still open, and
  each package built on the recommended default: no trial version started by hand, no vendor
  logos or screenshots, presets over the existing receivers, the fork's autorun not built), nine
  specifications with independent critiques and a
  sign-off, three build waves and an integration with its own review. **Runbook selection** (RBS):
  `engine/runbook_select.py` is one selector for the investigator's guidance, the attachment, Start
  runbook's Best match, the editor's match preview, trial populations and Compare; four methods are
  built behind `runbooks.selection.mode` (Rules, Weighted score, Similar description, and AI picks
  from a shortlist, which asks a model on close calls only, through the one gateway on the
  `runbook_selection` surface); Settings shows **How a runbook is chosen** with **Compare
  methods** (`api/routes_runbook_selection.py`), each case shows **Why this runbook** and records
  `Case.selection_facts`, and Applies when takes `pattern:` rule name patterns with editor
  warnings. An offline corpus with two holdouts written by agents that saw no code and gates G1 to
  G11 (`engine/runbook_selection_eval/`) decides what can be chosen: on the second holdout every
  method other than Rules guided with a must-not runbook on one scenario (G1), the exact-match pick
  Rules makes there too, and Similar description also missed G10; on 2026-12-30 the user answered
  the G1 question ("Count G1 against Rules"), so since SIGNOFF I104 G1 leaves out a guided
  must-not pick Rules makes too, a rule set after the second holdout was read, and
  `RUNBOOK_SELECTION_AVAILABLE_MODES` holds Rules, Weighted score and AI picks (W6, W19, I40,
  I104).
  The selection code meets every SPEC 11 target on an idle machine with every output
  byte-identical to the signed-off code (a pinned digest over 13,246 records, I13); under definition
  churn it reads from about the same to about 13 percent higher at p95 than before its caches, and
  Rules alone about 11 to 16 percent higher (I22, I39). **Trial runbooks in Start
  runbook** (RBT): `engine/runbook_trial_running.py`; the In trial (not published yet) group with
  its reason for people who manage or publish runbooks; a Published version marked when its next
  version is in trial; `409 runbook_state` on a direct start, with the in-trial sentence for those
  people; one pre-selection rule. **Key guides** (KGD): 14 guides in `docs/guides/keys/*.toml`,
  12 ready and 2
  held (OpenSearch and Wazuh), built by `scripts/build_key_guides.py` into 30 schematic drawings,
  two Help Center pages and the Console's lazy **Where do I find this?** panels
  (`webui/src/soc/key-guides/**`); the abuse.ch providers are queried only once their Auth-Key is
  set, and Teams gains a Workflows payload. **Sources** (SRC): 16 vendor presets over the existing
  receivers (10 held), the records list and severity value maps (a mapped value reads as the band
  of its own name; a source holding a usable map ignores its ladder maximum, and a save that would
  hold both answers `422 source_severity_map_invalid`), the Windows evidence fields for the
  Elasticsearch preset, **Browse connectors** also in Demo Mode, ten category marks beside ten
  redrawn source marks with no vendor logos and a trademark notice, the HEC manifest's real
  address, and on the source page saves that send the revision their draft started from, header
  saves refused when someone else changed the source and the saved name in the toast (I30 to I34),
  the Sources list's switches and bulk actions and the setup wizard's Make primary refused the
  same way (I41), and a save built on the reading from before someone else's Make primary, a save
  for a source someone else removed and the Add flow's Save mappings refused too (I47 to I49),
  the list's own saves no longer refused as someone else's change in the cases I50, I56 and I72
  cover (Make primary waits for the row's save in flight and for a save in flight of the primary
  source it replaces, a bulk action waits right before each save, and every list save is built on
  the viewer's own earlier saves), a row's switch and Make primary held while any action of that
  row is saving and on the primary source a Make primary replaces until its save lands, and Make
  primary no longer offered on a receiver whose connector lists its ingest modes (I79, I80),
  the setup wizard's Make primary off on every row while one saves, as long as the viewer stays on
  the step (I89), and a tuning change to a feed's severity floor, its rollback and a settings change
  give the source a new revision (I63, I64), with the wizard's Add flow taking `demoted` too (I65).
  **The interface** (UIL, UIG1, UIG2): one loading language (L1 to L12: a page draws its own
  outline, with one ring where its data is coming), one fact grammar (states as glyph and words,
  numbers as figures, the queue rail only for unanswered Critical and High cases, one vocabulary
  for system rows) and one header grammar (Hunts and Logs on panels, one zone spelling, phone
  strips). **Guided tours** (TOUR): seven tours, offered once to new accounts and reachable from
  What's new, the Help Center's tours page, the palette and page help; `tours_seen` audited; a ring
  with a light dim on desktop and the ring alone on phones. **Fork fixes** (FIX, EXT A1 to A6, B3,
  B8): the event-born deferred drain's PostgreSQL casts, every poll read bounded at its start with
  held-back counts of future-dated events (Test connection's C24), ignored carve-outs muted on
  every read, feed rule scopes, quiet updater disconnects, fail-open counts behind the Health note
  `steps_skipped` and a portability guard over shipped content. **Integration** (INT): a review of
  the wave 3 tree through eight lenses (22 findings, 20 confirmed, 2 refuted), four fix tracks,
  then rulings I11 to I105 in further tracks and a last batch the orchestrator built (the severity
  held-both reading, the selection performance and its churn cost, the source page's save window and
  revisions, the Sources list's revisions, flaky tests fixed at their roots, a clock sweep of the
  backend tests, the copied verifier problems, Console cases that waited for the wrong thing or
  relied on their file's order, the documentation's read claims, the UDP self check, the realtime
  cancellation and a session heap freeze for the backend suite, the KV store registries letting a
  dropped store go, the health pages' state store and setup status sentences, the Sources list's
  held rows, Make primary on a receiver, the state store pages' in-memory cases, the read-claim
  guard's narrowed denials, the provider and router counts, the setup wizard's Make primary, held by
  the wizard under I94, waited for by its Close and finish button under I97 and by the finish
  error's Try again under I100, and waiting while the wizard changes step, completes setup or
  closes under I102,
  the deployment and environment guides' provider counts and the deployment guide's pointer to the
  key guides, and G1 counted against Rules on the user's answer under I104, a rule set after the
  second holdout was read, with Weighted score and AI picks joining the methods that can be chosen),
  each checked by an adversarial verifier, with browser rechecks. One feature router
  (57 in all), one usage surface (`runbook_selection`), one additive cases mapping property
  (`selection_facts`), no new KV namespace, index, table, CI lane or dependency; `decide()`,
  `engine/risk.py` and `engine/signatures.py` untouched (#3); every model call through the one
  gateway (#6). The round's limitations go in `docs/releases/known-limitations.md` under Version
  0.2.2.

**Auth is DEFAULT OFF** (`Secrets.auth_enabled`) so the no-auth profile and the
offline test suite keep working unchanged; `TLSOC_AUTH_ENABLED=true` turns on the
full built RBAC/MFA/SSO/session stack and seeds **Admin / Admin@123** (change it
immediately for any real deployment).

**Remaining work / backlog:** see `ROADMAP.md` for the live tracker. Known open items:
the opt-in row-level data-scope hook (`can_object()`, shipped OFF), the OCSF
classification/observables surfacing + a 1.4→1.8 version bump, ARQ workers + KEDA
scale-out + a Helm chart + OTEL/Grafana (Epoch E — see
`docs/AGNOSTIC_ARCHITECTURE.md`), and native Splunk / Sentinel / QRadar / Chronicle /
CrowdStrike / SentinelOne / Defender pull connectors (reserved in the `SourceType`
enum, not yet built). The ranked Round 16 backlog (a free local-model path, one-command
install, source presets for the free stacks, restart-safe source secrets, no-loss push and
the rest) is `ROADMAP.md` section K, from the Round 16 SPEC §7.

Every item ends with: `pytest -q` green (keep the count current), `webui` build
clean, docs updated, and **Journal updated**. Commit or publish only when the user
or maintainer has intentionally authorized publication.

---

## Journal entry format (copy into Journal.md)

```
### YYYY-MM-DD HH:MMZ — <agent/role> — <short title>
- Context: <what you set out to do / which roadmap item>
- Did: <concrete changes: files, endpoints, decisions>
- Tests: <pytest/tsc/build results>
- Status: <done | in-progress | blocked: why>
- Next: <handoff for the next agent>
```
