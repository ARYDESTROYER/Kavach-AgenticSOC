---
title: Configuration reference
description: Configuration authorities, environment wiring, durable preferences, runtime-only secrets, and state backends in Agentic SOC 0.2.
---

# Configuration reference

Agentic SOC 0.2 separates credentials and process wiring from validated application
preferences. Keep that boundary intact: a secret is never an ordinary setting.

## Configuration authorities

| Authority | Examples | Persistence | Managed through |
|---|---|---|---|
| Backend environment | state URL, provider keys, auth signing key, TLS paths | Deployment-owned | Process environment or `.env` |
| Organization preferences | sources, feeds, models, correlation, budgets, automation, branding, RBAC | Selected Agentic SOC state backend | Agentic SOC Console or `/api/settings*` |
| User preferences | theme, saved views, table layouts, personal dashboards | Selected Agentic SOC state backend | Agentic SOC Console or `/api/prefs/user`, `/api/views*`, `/api/dashboards*` |
| Runtime secret tier | wizard-submitted global keys and per-source/channel/provider secrets | Process memory only unless also supplied at boot | Secret-setting API routes |

`backend/app/config.py` defines both `Secrets` and `Preferences`. The settings schema
is available at `GET /api/settings/schema`; `GET /api/settings/{section}` returns a
validated section, while `GET`/`PUT /api/settings` operate on the preference document.

## Environment names

The backend reads **unprefixed** names, case-insensitively. For example:

```dotenv
STATE_BACKEND=postgres
STATE_DB_URL=postgresql+asyncpg://tlsoc:password@postgres:5432/tlsoc
AUTH_ENABLED=true
AUTH_JWT_SECRET=<stable-random-secret>
OPENAI_API_KEY=<secret>
```

The repository's Compose files accept selected root `.env` names prefixed with
`TLSOC_` and explicitly map them into the backend container. For example,
`TLSOC_OPENAI_API_KEY` becomes `OPENAI_API_KEY`. A prefixed variable has no effect
unless the selected Compose service maps it. Use `.env.example` and the Compose file
as the authority for those mappings.

Unknown values are ignored by the Pydantic settings loader. Validate spelling by
checking the relevant configured boolean or health/configuration surface rather than
assuming that a process-start succeeded with the intended value.

Release identity is the deliberate exception to the ordinary unprefixed settings
rule. The image/build pipeline passes these names directly:

| Variable | Meaning |
|---|---|
| `TLSOC_VERSION` | Compose image tag/build argument; must match the code's Semantic Version (`0.2.2`) |
| `TLSOC_RELEASE_CHANNEL` | `testing` by default; set to `stable` only for the accepted `main`/tag build |
| `TLSOC_BUILD_SHA` | Exact source commit embedded in `/api/health/build-info`, image metadata, and newly produced operational records. The shipped Compose and demo wrappers derive it from the checkout via `scripts/lib/build-identity.sh`; a value supplied by the supervised bootstrap, or pinned to a non-empty, non-`unknown` value in `.env`, is used unchanged. Only when every source is absent does it remain the literal `unknown` |
| `TLSOC_BUILD_DATE` | Build timestamp embedded in `/api/health/build-info` and image metadata, derived on the same terms as `TLSOC_BUILD_SHA`. Supply BOTH or neither: a half-stamped pair identifies no reproducible build |
| `TLSOC_SOURCE_URL` | Dockerfile build argument for the canonical source URL embedded in OCI image metadata; the reference Compose files currently use the Dockerfile's repository default |

The release channel is independent of SemVer: both the accepted Testing candidate and
its Stable promotion are application `0.2.2`. Promotion changes provenance/channel,
not the source version.

`GET /api/health/build-info` answers two deliberately different questions about the
same revision:

* `provenance_complete` / `provenance_missing`: **was it stamped at all?** Any
  non-blank, non-`unknown` value passes, so a tarball, Nix, Bazel, or CI build
  identifier counts as honest provenance.
* `provenance_advisories`: **is it an exact source revision an upgrade can be
  pinned to?** A build may be complete and still carry
  `commit_sha_not_exact_source_revision` (an abbreviated revision, a `<sha>-dirty`
  suffix, a tag name, a build number) or `build_identity_partially_stamped` (only one
  of the SHA/date pair supplied). Supervised updates require an exact 40-character
  commit id, so the advisory is what explains a refusal that the completeness fields
  alone cannot. Both are also logged as startup warnings; neither blocks boot.

Never derive the SHA from an abbreviated `git rev-parse --short`: it is not an exact
object id, so the resulting build is complete but unpinnable. `scripts/check_version.py`
fails the build if a shipped script or document does.

The Console compiles version/channel/SHA/date into its own build and displays an
always-visible `vX.Y.Z · Testing|Stable` badge. Opening the badge compares Console
and `/api/health/build-info` identities. A channel/version/known-SHA mismatch is
shown as Testing; Stable is never inferred from SemVer or a branch name.

New cases copy this non-secret identity once as immutable creation-build
`app_version` and `build_sha`. New append-only audit and usage rows copy the build
that first writes them; idempotent retries preserve that first-writer stamp. Updating
or re-investigating a case never replaces its creation-build identity, and legacy
records remain `null` rather than being backfilled by the first upgraded build that
touches them. These additive fields do not require a version bump or SQL migration.

## Common backend environment variables

| Group | Variables | Notes |
|---|---|---|
| State | `STATE_BACKEND`, `STATE_DB_URL`, `ES_STORE_ENABLED` | Selects Agentic SOC-owned persistence; does not select a log source |
| Elasticsearch wiring | `ES_URL`, `ES_CA_CERT`, `ES_VERIFY_CERTS`, `ES_REQUEST_TIMEOUT` | Used by the implicit Elastic source and/or Elastic state backend |
| Elasticsearch keys | `ES_API_KEY`, `ES_MGMT_API_KEY` | Read-only log key and separate `tlsoc-agent-*` management key; lifecycle apply additionally needs cluster `manage_ilm`, `manage_index_templates`, and `monitor` |
| LLMs | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `LITELLM_API_KEY`; Azure, Bedrock, and Vertex fields | Every call still goes through the Agentic SOC gateway and cost ledger |
| Enrichment | provider-specific API keys plus `EMBEDDING_API_KEY` | Keyless providers need no key; enabled/keyed filtering happens at dispatch |
| Cache | `REDIS_URL` | Enrichment caching degrades to an in-process cache when Redis is unavailable |
| Server | `BACKEND_HOST`, `BACKEND_PORT`, `LOG_LEVEL` | Uvicorn bind and logging configuration |
| Job artifacts | `JOBS_ARTIFACT_DIR` (legacy merge Compose: `TLSOC_JOBS_ARTIFACT_DIR`) | Private ZIP root; local and updater-managed standalone default `./data/job-artifacts`, legacy merge Compose default `/var/lib/agentic-soc/jobs` on `agentic-soc-job-artifacts` |
| Release identity | `TLSOC_VERSION`, `TLSOC_RELEASE_CHANNEL`, `TLSOC_BUILD_SHA`, `TLSOC_BUILD_DATE`, `TLSOC_SOURCE_URL` | Direct prefixed build metadata; channel/SHA/date also reach the API runtime as non-secret identity. Source URL is an OCI-only Docker build argument and is not mapped from `.env` by the reference Compose files |
| Authentication | `AUTH_ENABLED`, `AUTH_JWT_SECRET`, `AUTH_TOKEN_HOURS`, `AUTH_COOKIE_SECURE`, bootstrap user fields | Use a stable signing key and secure cookies behind HTTPS |
| Security middleware | `SECURITY_HEADERS_ENABLED`, `RATE_LIMIT_ENABLED`, `RATE_LIMIT_CAPACITY`, `RATE_LIMIT_REFILL_PER_SECOND`, `CSRF_ENABLED` | Headers default on; rate limiting and CSRF default off |
| Secret maps | `CONNECTOR_SECRETS`, `SSO_CLIENT_SECRETS`, `NOTIFICATION_SECRETS` | JSON objects parsed directly by the backend; mapping support differs by Compose file |
| MFA protection | `MFA_OBFUSCATION_KEY` | Stable key for TOTP-secret obfuscation; distinct from user preferences |
| Audit client address | `TRUSTED_PROXIES` | Proxies whose forwarded address the audit log believes; default `tlsoc-webui`, the bundled Web UI service |

The reference standalone Compose file maps the SSO and notification JSON maps. It
does **not** map a `TLSOC_CONNECTOR_SECRETS` variable in 0.2. To boot per-source
connector secrets from the environment, pass the backend's unprefixed
`CONNECTOR_SECRETS` explicitly or add a deliberate Compose mapping.

`JOBS_ARTIFACT_DIR` is not a StateStore selector. Job metadata and CAS leases remain in
the selected state backend; only downloadable ZIP bytes live in this directory. The
server creates private modes, verifies size/SHA-256 at download, and retains at most 50
attached artifacts. Changing the path does not migrate old files. See
[Background jobs](../operations/background-jobs.md).

The updater-managed standalone Compose file is intentionally byte-pinned by its v1
upgrade protocol and does not gain a new volume in this release. Its files survive a
backend process or ordinary container restart, but not a container replacement. Use a
reviewed Compose override/bind mount when that installation needs longer retention;
do not repurpose the updater control/state volumes.

### Trusted proxies for the audit log

The audit log records each request's client address. `TRUSTED_PROXIES` is a comma list
of host names, IP addresses or CIDR ranges. Only when a request arrives from one of them
does the backend read `X-Forwarded-For`, and then it records the rightmost entry that is
not itself a trusted proxy (it reads at most the last 32 entries; an entry it cannot
parse stops the walk and the connection address is recorded instead). Any other request
is recorded with its connection address, whatever headers it carries, and the raw header
is kept beside it, labelled as untrusted, cut to its last 256 characters when longer.

The default, `tlsoc-webui`, is the bundled Web UI service, so the standalone (agnostic)
Compose stack needs no setting. The legacy ELK attachment has no Web UI service: run the
Web UI there as `tlsoc-webui` on the backend's network, or set `TRUSTED_PROXIES` to the
proxy that fronts the backend, or every audit row records that proxy's address as the
client. A deployment with another proxy or a load balancer in front adds it here. Host names are resolved at startup and every 5 minutes; a name that does not
resolve yet (the Web UI starts after the backend is healthy) is retried within seconds,
and a name that stops resolving keeps its last addresses for three rounds. The setting
is audit metadata only and never grants access. Uvicorn's own `FORWARDED_ALLOW_IPS`
(loopback by default) only affects Uvicorn's scheme handling; the audit log does not
trust an address Uvicorn rewrote from a loopback peer.

## State backends

`STATE_BACKEND` controls only Agentic SOC-owned state: cases, audit, usage, preferences,
cursors, users/sessions, collaboration, baselines, campaigns, rule versions, and
knowledge/vector records. Connector credentials and external telemetry remain outside
that store.

| Value | Connection | 0.2 behavior |
|---|---|---|
| `postgres` | `postgresql+asyncpg://...` | Recommended standalone persistent profile; pgvector backs vector retrieval |
| `elasticsearch` | `ES_URL` plus `ES_MGMT_API_KEY` | Stores state in dedicated `tlsoc-agent-*` indices; the default when running the backend directly |
| `sqlite` | `sqlite+aiosqlite:///path/to/tlsoc.db` | Single-node file-backed profile; defaults to `./tlsoc.db` if the URL is omitted |

The standalone Compose stack fixes the backend to PostgreSQL and derives
`STATE_DB_URL` from `TLSOC_PG_*`. The legacy ELK merge uses Elasticsearch state.
When the Elasticsearch state path cannot initialize, the current implementation can
degrade to in-memory state; monitor readiness and do not mistake that fallback for
durable operation.

## Own-state storage lifecycle

`Preferences.storage_lifecycle` records a desired lifecycle for Agentic SOC-owned
state. Its default is 180 days Hot, 90 more days Warm, then a desired AWS S3 Glacier
Flexible Retrieval archive beginning at day 270. Deletion is not supported and is
always off.

```json
{
  "storage_lifecycle": {
    "enabled": true,
    "hot_days": 180,
    "warm_days": 90,
    "archive_target": "aws_glacier",
    "glacier_storage_class": "GLACIER",
    "delete_after_archive": false
  }
}
```

This is desired policy, not a cross-provider promise. The status/preview API reports
the effective state and blockers before any mutation:

| State backend | Effective 0.2.0 behavior |
|---|---|
| Elasticsearch | Explicit Apply can install ILM for append-only `tlsoc-agent-audit-*` and `tlsoc-agent-usage-*` only, after the cluster/privilege/tier probe succeeds |
| PostgreSQL | Advisory; no built-in partitions, tablespace movement, or archive scheduler |
| SQLite | Export-only; no row-level Hot/Warm lifecycle inside one database file |

Mutable cases and live metadata stay Hot on every backend. Connected SIEM/log
retention remains under the source owner and is never changed by this preference.
The Elasticsearch ILM policy has no delete phase and no Glacier phase. Archive needs
a separate immutable export + manifest + checksum + restore-validation workflow;
never transition an Elasticsearch snapshot-repository prefix to Glacier.

## Upstream release discovery

`Preferences.release_updates` controls bounded observation of the public source
repository. It is enabled on fresh installations with this configuration:

```json
{
  "release_updates": {
    "enabled": true,
    "repository_url": "https://github.com/ARYDESTROYER/Kavach-AgenticSOC",
    "stable_branch": "main",
    "testing_branch": "Testing",
    "check_interval_minutes": 360
  }
}
```

Only a canonical public `https://github.com/owner/repository` URL is accepted. A stored
value that names the old repository, `ARYDESTROYER/Agentic-Kibana` in any letter case,
is read as `https://github.com/ARYDESTROYER/Kavach-AgenticSOC`; any other value is kept
as stored. Branch
refs are bounded and reject ambiguous Git syntax. The discovery client is pinned to
`api.github.com`, rejects redirects and oversized/malformed responses, and reads the
branch head plus root `VERSION`. Stable discovery additionally requires the exact
annotated `vVERSION` tag and dereferences it to an immutable commit; branch HEAD stays
observation-only. The interval is 15 minutes to 7 days. This
preference grants no clone, pull, execution, deployment, restart, promotion, rollback,
or migration capability. It is discovery metadata only. A separately bootstrapped,
host-pinned update supervisor may act on a newer Stable release only after the backend
derives the canonical GitHub Release asset URLs and the supervisor independently
validates the signed plan, trusted publisher, exact image digests, and local
compatibility. Changing this observation repository never silently retargets an
already installed supervisor.

Fork operators may change the repository and either release branch in **Settings →
Organization → Updates & releases**. Save the preference before running a manual
check. The same-origin `/release.json` and backend readiness identity remain the final
authority for activating a successfully installed Console build. Installation
authority stays in the private host supervisor described in
[Upgrades](../operations/upgrades.md), never in this preference or the browser.

## Durable preferences

Every `Preferences` field has a default. Major blocks include:

- sources, feeds, OCSF field mappings, polling, and data scope;
- correlation, risk, rules, baselines, campaigns, threshold tuning, and autopilot;
- model routing, concurrency caps, batch processing, budgets, pricing overlays, and the
  chat assistant's bounds;
- deterministic auto-close policy, the auto-close review sample, analyst rule policies,
  case ID format, priority, and SLA targets;
- runbooks, RAG, memory, enrichment, threat context, personas, and analyst-precedent
  promotion, window fairness, and futility reporting;
- auth policy, MFA/SSO metadata, RBAC, sessions, the Team activity page, notifications,
  and realtime events;
- branding, terminology, themes, saved views, dashboard defaults, and the desired
  own-state storage lifecycle;
- public release-source discovery repository, Stable/Testing refs, and cache interval.

`PUT /api/settings` deep-merges a JSON object and validates the resulting complete
preferences model. Prefer small section-specific changes and re-read after updating.
A malformed value is rejected rather than persisted. General preference updates do
not provide a universal revision history in 0.2; detection rules have their own
version ledger and rollback endpoints.

### Chat assistant bounds

`chat_agent` controls Workspace and Case Manager chat. Edit it under
**Settings → General → Chat assistant**. Unlike most blocks, an out-of-range or malformed
stored value is clamped into its range (or replaced by the default) instead of rejected,
so one bad knob can never reset the whole preferences document. None of these knobs can
widen what chat may do; the assistant is read-only by construction.

`limits_mode` decides whether the per-question limits apply at all:

- `unlimited` (default): a question runs until the assistant answers or the user presses
  Stop. `max_model_calls`, `max_tool_calls`, `turn_token_ceiling`,
  `final_reserve_tokens`, `turn_timeout_s`, `final_max_tokens`, and `observation_chars`
  are kept but not applied. Correctness guards still apply: an identical lookup is never
  re-run in one question, three model steps without progress force a final answer, a
  model call that stays silent for `model_step_timeout_s` is retried once, and a hidden
  runaway fuse (200 model calls or 60 minutes per question) makes the assistant answer
  from what it gathered. Each model step asks for the model's maximum output on a
  streaming provider; a provider that answers in one blocking request (Azure OpenAI,
  Bedrock, Vertex) gets 4,000 output tokens per step, and a longer answer continues in
  further steps.
- `bounded`: the behaviour before this build's chat changes (the earlier per-question
  limits), with every knob below applied as a per-question limit.

| Key | Default | Range | Applies in | Meaning |
|---|---|---|---|---|
| `limits_mode` | `unlimited` | `unlimited`, `bounded` | Always | Whether the per-question limits apply |
| `max_model_calls` | 5 | 1–12 | Bounded | Model calls per question, including the final answer |
| `max_tool_calls` | 10 | 1–40 | Bounded | Lookups per question |
| `turn_token_ceiling` | 60,000 | 4,000–1,000,000 | Bounded | Input plus output tokens across one question's model calls |
| `final_reserve_tokens` | 12,000 | 1,000–200,000 | Bounded | Tokens always kept inside the ceiling for writing the answer |
| `final_max_tokens` | 4,000 | 256–32,000 | Bounded | Output tokens for the final answer |
| `observation_chars` | 6,000 | 1,500–60,000 | Bounded | Characters of aggregated lookup results sent to the model per step |
| `turn_timeout_s` | 90 | 10–600 | Bounded | Wall-clock seconds per question; no new lookup starts after it, and a model call then gets at most the time left (at least 30 seconds) |
| `max_parallel` | 12 | 1–24 | Both | Lookups run side by side in one step; in Bounded mode never more than `max_tool_calls` (applied at run time, the stored value is kept) |
| `tool_timeout_s` | 45 | 1–120 | Both | Seconds one lookup may take; aggregate lookups (case counts and breakdowns, log statistics, metrics, and cost) get up to 10 minutes, never less than this value |
| `model_step_timeout_s` | 900 | 5–1,800 | Both | Seconds one model call may stay silent before it counts as stalled and is retried once |
| `max_concurrent_turns_per_user` | 12 | 1–24 | Both | Questions one user may run at once (Workspace and case chat together) |
| `max_concurrent_turns_global` | 48 | 1–100 | Both | Questions one backend process runs at once |
| `max_indicator_lookups` | 3 | 0–10 | Both | Third-party indicator lookups per question; 0 turns the lookup off |
| `max_indicator_lookups_per_conversation` | 10 | 0–50 | Both | Third-party indicator lookups per conversation |
| `max_log_reads_per_turn` | 40 | 1 to 400 | Both | Log source reads one question may make (one lookup reading one source counts once); a lookup past it is not run, and the answer says "Not read: this question reached its limit of N log source reads". Repaired and clamped on load |
| `chat_daily_cap_usd` | `null` | ≥ 0 | Both | Optional daily chat spending limit in US dollars (UTC day); `null` or 0 is off |
| `default_stream_mode` | `steps` | `steps`, `text` | Both | Live mode for viewers who have not chosen one |
| `allow_text_streaming` | `true` | `true`, `false` | Both | Allow answers to be typed out word by word |
| `animated_brand` | `true` | `true`, `false` | Both | Turn a ring around the logo while chat works (a custom logo itself never moves) |
| `dynamic_starters` | `true` | `true`, `false` | Both | New chats open with suggested questions computed by code from data each viewer can read, at no AI cost; off serves only the everyday questions and no catch-up line |
| `internal_domains` | `[]` | ≤ 100 suffixes | Both | Domain suffixes never sent to enrichment providers |
| `allow_email_lookup` | `false` | `true`, `false` | Both | Allow e-mail addresses to be sent to enrichment providers |
| `chat_limits_version` | 2 | 0–2 | Always | Internal marker of the staged limits migration below |

The editor shows `allow_text_streaming` and `default_stream_mode` as one **Typed-out
answers** control: **Off** stores `allow_text_streaming: false` and
`default_stream_mode: steps`; **Allowed (off by default)** stores `true` and `steps`;
**Allowed (on by default)** stores `true` and `text`. `dynamic_starters` is repaired like
`animated_brand`: only an explicit off value turns it off, and a stored block without
the key reads as on.

Chat is outside the AI budget (`budget`), both `budget.daily_usd` and
`budget.monthly_usd`: a chat call is never blocked by either and its spend is not counted
toward either. `chat_daily_cap_usd` is the only spending bound for chat; there is no
monthly chat bound.

**Staged migration.** A stored `chat_agent` block is migrated when it is read, once per
step above its `chat_limits_version` (a block without the marker is version 0), and then
stamped with the current version, so a later choice is never re-decided.

- **Version 1** (Round 12). An explicit `limits_mode` is kept. Otherwise the block becomes
  `bounded` if any of the seven per-question knobs differs from its shipped default (5,
  10, 60,000, 12,000, 4,000, 6,000, and 90 seconds) and `unlimited` if not. In a stored
  block, the old defaults of three knobs move to the new ones: `model_step_timeout_s` 30
  to 300 (only when the block becomes `unlimited`), `max_concurrent_turns_per_user` 2 to
  4, and `max_concurrent_turns_global` 8 to 16.
- **Version 2** (Round 14). Every "Timeouts and capacity" default is tripled, in both
  modes: `max_parallel` 4 to 12, `tool_timeout_s` 15 to 45, `model_step_timeout_s` 300 to
  900, `max_concurrent_turns_per_user` 4 to 12 and `max_concurrent_turns_global` 16 to
  48. A stored value moves only when it equals the Round 12 default. A Bounded question
  is still cut at its remaining time, so a longer stall timeout never lengthens it.

Each step moves only a value that equals the default of the release the block was stored
by; a value an administrator chose is kept through every later step, even when it
happens to equal a later default (a block from before Round 12 that chose 4 questions per
user keeps 4). Only blocks stored as a whole are migrated. One limitation: an
administrator who deliberately chose exactly the default of the release that stored the
block cannot be told apart from it, and that value moves once. The client's five-minute
wait for a free chat slot is unchanged, and the report summary wait stays capped at 280
seconds, below the Web UI proxy's 300-second limit.

### Runbooks

`runbooks` holds the switches of the one Runbooks feature, edited under **Settings →
Integrations → Runbooks**. None of them changes the close or escalate decision: that is
made in code against the case policy, which never reads a runbook. Investigator guidance
does change what the agent sees, so it can change the verdict the agent returns, and with
it which cases the policy closes automatically.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | The feature: the library, runs on cases and investigator guidance. Off stops every run write (`409 runbook_state`) |
| `auto_attach` | `true` | Attach the matching Published runbook to each case that needs a person |
| `fallback` | `true` | Attach the Generic incident runbook when nothing else matches. It is a checklist for people and is never given to the investigator as guidance; while `rag_corpus` is on, its text stays in the knowledge search like any Published runbook |
| `investigator_guidance` | `true` | Give the Published runbook that specifically matches a case (its rules, techniques or other conditions; never the Generic incident fallback) to the investigator as trusted, advisory guidance. `false` removes the runbook block and the runbook's search phrases from every investigation |
| `rag_corpus` | `true` | Index Published runbooks for the knowledge search |
| `ai_suggest` | `true` | Offer **Suggest a runbook** on a case (one metered model call per click) |
| `ai_step_drafts` | `true` | Offer **Draft note** on a step (one metered model call per click) |
| `require_distinct_approver` | `false` | Nobody who wrote or edited a version may publish it |
| `step_approvals` | `false` | Honour the approver role an Action or Record step names |
| `review_every_days_default` | 180 | Review cadence of a new operator runbook, 30 to 730 days |
| `investigator_guidance_max_chars` | 6,000 | How many characters of a Published runbook's investigator guidance the investigator may read, 3,000 to 30,000. A version over it is published for people only and never given to the investigator (a fallback never is, at any length). Each 1,000 characters adds about 250 tokens to every investigation step, so raise `caps.max_tokens` with it. The one-shot migration and the built-ins keep the 3,000 floor |
| `runbooks_config_version` | 1 | Internal marker of the one-time mapping below |

Stored values are repaired, never rejected: a malformed switch takes its default, and an
out-of-range cadence or guidance limit is clamped. A settings write with a guidance limit
outside 3,000 to 30,000 answers `422`.

**How a runbook is chosen** (`runbooks.selection`, Round 21; **Settings → Integrations →
Runbooks → Runbooks on cases**). The [selection method](../intelligence/runbooks.md#selection-methods)
that chooses among the Published runbooks.

| Key | Default | Meaning |
|---|---|---|
| `mode` | `rules` | `rules`, `scored` (Weighted score) or `ai_shortlist` (AI picks from a shortlist, which may make a model call on a close call). `similar` (Similar description) is built but not available in this release: a stored value reads `rules`, and a write naming it answers `422` |
| `min_score` | 0.40 | Weighted score's bar to guide the agent, 0.20 to 0.90. A runbook below it but at least half of it is attached for people only |
| `similar_min_score` | 2.5 | Similar description's least similarity, 1 to 10 |
| `similar_margin` | 0.40 | Similar description's lead over the next runbook, 0.05 to 0.70 |
| `ai_close_calls_only` | `true` | AI picks asks the model only on close calls |
| `ai_shortlist_size` | 3 | The runbooks AI picks chooses among, 2 to 5 |
| `use_source_techniques` | `true` | Read technique ids from the detection's own fields; they count for less than techniques declared in Detection & Rules |

`scored` and `ai_shortlist` are available because the corpus check that allows no misleading
runbook (gate G1) leaves out a misleading pick that Rules makes too on the same test case; that
rule was set after the second set of test cases was read. Settings shows a key's field only
under a method that uses it, so under `rules` it shows none of the other keys' fields. A write
still checks and stores them, and Compare methods reads them. Saving a different `mode` ends the
running runbook trials recorded under another method after the save, audited first, and tells
each trial's starter, and while Demo Mode is on a change of method is held in the Demo session,
changes nothing stored and ends no trial. The other keys end no trial.

**Runbook trials** (`runbooks.trial`, Round 17; **Settings → Integrations → Runbooks →
Trials**). A [trial](../intelligence/runbooks.md#trials) runs a version in review in a
separate investigation beside the normal one and compares what Agentic SOC would do. It
never changes a case or a decision. `sample_rate`, `max_cases_per_trial_per_day`,
`target_pairs_default`, `min_days_default`, `max_days`, `lookup_dry_run` and
`disagreement_review` are copied onto a trial when it starts, so a change to them applies to
new trials. Every other key applies at once: the switch pauses every running trial, and the
daily caps, the spend cap, the headroom and the review count bind running trials too.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Runbook trials may run. Off pauses every trial; nothing is sampled or spent |
| `sample_rate` | empty | The share of matching new cases a trial samples, 0.0005 to 1. Empty is automatic: aimed at the per-trial daily cap from yesterday's matching cases |
| `max_cases_per_trial_per_day` | 20 | The most cases one trial investigates separately in a day, 1 to 500 |
| `max_shadow_runs_per_day` | 100 | The most separate investigations all trials run in a day, 1 to 2,000 |
| `daily_spend_usd` | 1.00 | The most all trials may spend in a UTC day, 0.01 to 1,000, inside the daily AI budget |
| `budget_headroom` | 0.8 | No separate investigation starts once the day's AI spend, the next call included, would reach this share of the daily (or monthly) budget, stored as a fraction from 10% to 90%; with no budget limit set, only `daily_spend_usd` applies |
| `max_active_trials` | 5 | The most trials running at once, 1 to 20 |
| `target_pairs_default` | 100 | The paired cases a new trial aims for, 30 to 2,000; the publisher can change it when starting |
| `min_days_default` | 14 | The fewest days a new trial runs before a reading other than Trial behind, 1 to 90 |
| `max_days` | 90 | Days after which a trial stops sampling, 7 to 365 |
| `lookup_dry_run` | `true` | Run the version's read-only lookups on sampled cases the normal investigation sent to a person, and keep only the counts |
| `disagreement_review` | `true` | Ask a person, blind, to review a case closed automatically that the trial would not have closed |
| `max_disagreement_reviews_per_day` | 5 | The most review requests all trials make in a day, 0 to 50, apart from the random sample's caps |
| `require_trial_before_publish` | `false` | Publish an operator runbook version only from a trial |

Stored trial values are repaired the same way: a malformed switch takes its default, and an
out-of-range number is clamped (a whole-number field is cut to a whole number). A settings
write with a trial value outside its range answers `422`. Every separate investigation's
model call goes through the one gateway on its own `runbook_trial` usage surface and counts
inside the daily AI budget.

**Keys accepted from earlier versions.** A stored configuration from before Round 14 is
mapped once, by meaning, when it is read, and then stamped:

| Earlier key | Becomes |
|---|---|
| `playbooks.enabled: false` (procedures off in the investigator) | `runbooks.investigator_guidance: false` |
| `runbooks.enabled: false` (the earlier meaning: stop reference runbook retrieval) | `runbooks.rag_corpus: false` |
| `rag.use_runbooks: false` | `runbooks.rag_corpus: false` |

An earlier `true` maps to nothing, because the new defaults are on, and the new
`runbooks.enabled` is never derived from an earlier key. After the mapping,
`playbooks.enabled` and `rag.use_runbooks` stay readable as mirrors of
`investigator_guidance` and `rag_corpus`: a settings write that changes only a mirror is
carried onto its successor, and a write that names the successor too keeps the
successor's value. A case-automation rule keeps the stored action value `run_playbook`;
it now attaches a runbook (see [Detection and rules](../automation/rules.md)).

### Personal preferences and dashboards

Each user's preferences (`PUT /api/prefs/user`) carry two Round 14 lists in `misc`,
normalised when read (a bad value is removed, never rejected):

| Key | Holds |
|---|---|
| `misc.dashboards_hidden` | Built-in dashboard ids the user hid from the Dashboards library (`builtin:<name>`, at most 8; the Cyber Defence Center cannot be hidden) |
| `misc.dismissed_intros` | Ids of the introductory notes the user dismissed (lower-case ids, at most 50) |
| `misc.whats_new_seen` | The newest release-notes update id the user has seen in **What's new** (the same id grammar); absent means the account predates the feature, so the welcome shows once |
| `misc.whats_new_auto` | `false` turns off the **What's new** welcome after updates (**Show What's new after updates**); absent means on |
| `misc.tours_seen` | The guided tours the user finished, each as the tour id and its version, such as `console.1` (at most 30, newest kept); a tour closed early is not listed |
| `misc.tours_offer` | The one-time offer of a guided tour: the tour id and the showings left (1 to 3), such as `console:3`; absent means no offer is pending |
| `misc.tours_auto` | `false` turns off the one-time tour offer (**Offer guided tours**); absent means on |

A change to `dashboards_hidden`, `dismissed_intros`, `whats_new_seen` or `tours_seen` is
recorded in the audit log before it is saved; the tour offer and its switch are not. A new
account starts with `whats_new_seen` set to the newest update id this build ships, and the
setup wizard sets it when it completes. A new account also starts with `tours_offer` set to
`console:3`, and the first completion of the setup wizard sets it for the person who ran
it; an existing account is never offered a tour. With sign-in off, every caller shares one
set of preferences, so the marker counts once per installation.

The organization's default theme has one home: `branding.default_theme`, edited under
**Settings → Organization → Branding**. The older `customization.default_theme` is read
once on load: while Branding is still at its factory default, a non-`system` value is
copied into Branding, and the older key becomes `system`. A personal
dashboard (`DashboardLayout`) gains two optional fields: `default_window`, the window
its time-range picker starts on (`now-24h`, `now-7d`, `now-30d` or `now-90d`; absent means
the last 24 hours), and `derived_from`, the built-in board it was copied from. A request
with another value is refused (`422`); a stored value a later release added reads as
absent. The built-in boards are defined by the Console and are not stored.

### Session policy and Remember me

`session_policy` sets session lifetimes; edit it under **Settings → Security & access →
Single sign-on & policy**. Its `remember_me` block controls the **Remember me** option on
the sign-in page:

| Key | Default | Range | Meaning |
|---|---|---|---|
| `remember_me.enabled` | `true` | `true`, `false` | Offer Remember me on the sign-in page; turning it off ends existing remembered sessions where an ordinary sign-in would (at the standard token lifetime, `AUTH_TOKEN_HOURS`) |
| `remember_me.duration_seconds` | 86,400 | 3,600–86,400 | How long a remembered device stays signed in; the console offers 6, 12, and 24 hours. Never longer than `absolute_lifetime` |
| `remember_me.idle_seconds` | `null` | 300–86,400 | Optional separate inactivity limit for remembered sessions; `null` uses `idle_timeout` |
| `remember_me.excluded_roles` | `[]` | ≤ 50 roles | Roles that are never remembered |
| `remember_me.allow_insecure_http` | `false` | `true`, `false` | Allow a persistent cookie on plain HTTP when secure cookies are off (not recommended) |

Stored values are repaired, not rejected, but a settings write with an out-of-range or
malformed `remember_me` value is refused with HTTP 422, so an administrator never gets a
looser policy than the one requested. See
[Security hardening](../operations/security.md#session-lifetimes).

### Role-based access

`rbac.enabled` (default `false`) decides whether roles are enforced; while it is off,
every signed-in account is treated as Super admin. It is changed only in **Settings →
Security & access → Roles & permissions** or with `PUT /api/rbac`, by an account whose
stored role is Super admin after a recent sign-in. `PUT /api/settings` answers `409
rbac_switch_moved` to a body that would change it, and changing any other `rbac` field
(`roles`, `resources`, `custom_roles`, `denies`, `default_role`) through it needs
`roles:manage` and a fresh sign-in. See
[Turn on role-based access](../administration/users-rbac.md#turn-on-role-based-access).

### Single sign-on

A `PUT /api/settings` that changes the `sso` block (a provider added, removed or edited in
any field, or `sso.enabled` changed) needs an account whose stored role is Super admin,
with a strict fresh sign-in; so does `POST /api/auth/sso/providers/{provider_id}/secret`.
Anyone else gets `403` with "Only a Super admin can change single sign-on." A provider's
`default_role` and each `group_role_map` value must be a built-in role; a custom role
name is refused with `422` when the provider is saved. A provider saved before 0.2.0 with
a custom role value is kept as stored until it is next changed.

### Team activity

`team_activity` has one switch, edited under **Settings → Security & access → Single
sign-on & policy → Team activity**:

| Key | Default | Meaning |
|---|---|---|
| `team_activity.enabled` | `true` | Show the Team activity page. Off, nobody can open it and its routes answer `409 team_activity_off` |

Reading the page also needs `team:view`, and while role-based access is off a stored role
of Super admin, SOC manager or Auditor. That limit covers this page only and is not an
access control: while role-based access is off every account still holds `audit:view`
and `users:manage`, so it can read the same rows in the Audit log or change its own role.
Turn role-based access on to keep per-person work private. A malformed stored value is
repaired to `true`, never rejected. See [Team activity](../analyst/team-activity.md).

### Auto-close review

`auto_close_review` controls the random review of automatic closes, edited in the
**Auto-close review** group of **Settings → General → Correlation, risk, auto-close**:

| Key | Default | Range | Meaning |
|---|---|---|---|
| `auto_close_review.enabled` | `true` | `true`, `false` | Send a small random sample of the cases the AI agent closed automatically to a person for review |
| `auto_close_review.sample_rate` | 0.05 | 0 to 0.5 | The share of automatic closes picked; each case has a fixed score, and the cases scoring below the rate are picked |
| `auto_close_review.daily_cap` | 10 | 0 to 200 | The most cases picked in one day, in the SLA time zone |
| `auto_close_review.per_rule_daily_cap` | 3 | 1 to 50 | The most cases of one detection rule picked in one day |
| `auto_close_review.expiry_days` | 7 | 1 to 30 | Days a picked case waits before it is shown as expired (it can still be reviewed) |

Stored values are repaired on load (a value out of range is clamped, a malformed one takes
its default), but a settings write with an out-of-range or malformed value is refused
with HTTP 422, so an administrator never gets a value they did not type. None of these
values is read by the close or escalate decision, and a review never changes a case's
status, decider or disposition. See [Auto-close review](../automation/auto-close-review.md).

### Event routing

`events_routing` decides how a cluster from a feed explicitly declared as Events reaches a
paid investigation (Round 19), edited under **Settings → Advanced → Event routing**;
`budget.events_share` is edited on the Budget card on **Models** (**Stop event
investigations at**) and through `PUT /api/budget`:

| Key | Default | Range | Meaning |
|---|---|---|---|
| `events_routing.mode` | `signal` | `signal`, `volume` | `signal`: a cluster goes to an investigation only when a signal fires; `volume`: the Round 10 routing score gate. Records whose feed declares no role keep the routing score gate in both modes |
| `events_routing.severity_signal` | `high` | `high`, `critical`, `off` | The severity signal fires on high or critical events, on critical only, or never, on the source's own scale |
| `events_routing.mitre_rule_signal` | `true` | `true`, `false` | A detection rule mapped to ATT&CK, or a bundled ModSecurity detection, is a signal |
| `events_routing.asset_criticality_min` | 70 | 1 to 100 | The asset criticality from which a busy asset with a sign beyond volume is a signal |
| `events_routing.asset_cooldown_hours` | 24 | 0 to 168 | Hours before the asset signal can send the same cluster signature again |
| `events_routing.attach_save_seconds` | 120 | 30 to 3,600 | How often a busy Event activity case saves the events it gathered |
| `events_routing.changed_on_upgrade` | `false` | `true`, `false` | Set by the upgrade when a feed is declared as Events; cleared when an administrator changes the mode or keeps it |
| `budget.events_share` | 0.6 | 0 to 1 | Investigations of event clusters stop once the day's AI spend, chat excluded, reaches this share of the daily budget (or of the 30-day budget), so alerts keep the rest; 1.0 turns the share off |

A preferences document stored before Round 19 adopts `{"mode": "signal"}` on load, marked
`changed_on_upgrade` only when an enabled source declares an Events feed. Stored values are
repaired on load (an unknown mode reads `signal`, a number out of range is clamped, a
malformed share reads 0.6), but a settings write with an out-of-range or malformed value is
refused with HTTP 422. Routing never changes the risk score or the close or escalate
decision. See [Automation](../automation/index.md#event-routing).

### Investigator log access

`investigator_logs` decides how the automatic investigator reads your logs (Round 20), edited
under **Settings → Advanced → Investigator log access**; the two log read caps sit in
**Per-case caps** on the same page:

| Key | Default | Range | Meaning |
|---|---|---|---|
| `investigator_logs.mode` | `v1` | `v1`, `v2` | `v1`: the original access, `es_query` on the case's own source over the last 24 hours. `v2`: every eligible log source, an opening read, a case window, a read cap and grounded citations. Off (`v1`) by default in 0.2.1 |
| `investigator_logs.sources` | `all` | `all`, `origin` | v2 reads every log source you can browse (the case's own first), or only the case's own |
| `investigator_logs.max_window` | `30d` | `24h`, `7d`, `30d` | No v2 read starts earlier than this before the case's last event |
| `investigator_logs.opening_read` | `true` | `true`, `false` | Read the case's entity, host and user in code before the first step (at most half of the read cap) |
| `investigator_logs.max_tool_calls` | 8 | 2 to 20 | v2 tool calls per investigation; the opening read counts one |
| `investigator_logs.max_tokens` | 120,000 | at least 1,000 | v2 tokens per investigation, prompt and completion together (the original access uses `caps.max_tokens`) |
| `investigator_logs.timeout_seconds` | 300 | at least 30 | v2 time per investigation, in seconds (an estimate: model latency decides it) |
| `investigator_logs.enrich_counterparts` | `false` | `true`, `false` | Send up to 3 addresses read in logs per investigation to your enrichment providers |
| `caps.max_log_reads_per_investigation` | 12 | 1 to 100 | Source reads one v2 investigation may make; one lookup on one source counts once |
| `caps.max_log_reads_per_minute_per_source` | 120 | 10 to 6,000 | The read limiter's refill per source per minute, shared by chat, investigations, the daily event review and trial investigations in that order of priority; counted in each backend process |

`investigator_logs.mode_version` is a migration marker the server keeps (a settings write
never changes it). Stored values are repaired on load (a non-object block reads the defaults,
a number out of range is clamped, a malformed value reads its default), but a settings write
with an out-of-range or malformed value is refused with HTTP 422 naming the key, shown at its
field in Settings. The two log read caps have a maximum because they protect your SIEM; the
other per-case caps have none. Replay runs stay on `v1`. Nothing here changes the risk score
or the close or escalate decision. See
[Investigation](../analyst/investigation.md#what-the-investigator-reads).

### Daily event review

`hunting` holds the daily event review's plan (Round 20). It holds no on or off switch and no
owner: those live with the review's schedule, and the review is off until a person turns it on
(see [Daily event review](../analyst/daily-event-review.md)). The plan is edited only on
**Triage → Workspace → Hunts → Schedule** (`PUT /api/hunts/schedule`); `PUT /api/settings`
that changes it answers `409 hunting_moved`.

| Key | Default | Range | Meaning |
|---|---|---|---|
| `hunting.schedule.local_time` | `06:00` | `HH:MM`, from the ingestion delay after midnight to 23:59 | When the review runs, in its zone |
| `hunting.schedule.timezone` | empty | empty or an IANA zone name | Empty uses the SLA policy's zone (UTC when it has none) |
| `hunting.schedule.days` | all seven | a non-empty set of `mon` to `sun` | Weekdays of the run (the fire date); a skipped day is never reviewed later |
| `hunting.schedule.catch_up_hours` | 12 | 0 to 23 | How late a run may still start after the backend was down, setup was unfinished, its owner could not be checked or a manual run was running |
| `hunting.schedule.ingestion_delay_minutes` | 15 | 0 to 120 | The reviewed window ends no later than now minus this |
| `hunting.sources` | empty | at most 8 source ids | The sources the review reads; turning it on needs at least one |
| `hunting.max_reads_per_run` | 60 | 10 to 400 | Source reads one run may make (one method on one source counts once) |
| `hunting.max_minutes_per_run` | 30 | 5 to 120 | The run's time limit |
| `hunting.read_deadline_seconds` | 20 | 2 to 60 | One read's limit, its wait for the source's read limit included |
| `hunting.max_manual_runs_per_day` | 2 | 0 to 10 | Run now per UTC day, for everyone together |
| `hunting.sample_size` | 200 | 50 to 500 | Events the random review samples |
| `hunting.history_days` | 14 | 3 to 30 | The history first-seen and rare values compare against |
| `hunting.lead_caps.indicators`, `.first_seen`, `.rare`, `.random` | 4, 4, 3, 5 | 0 to 10 | The most leads each method keeps |
| `hunting.lead_caps.library` | 2 | 0 to 5 | The most leads each library hunt keeps; all the caps together, the library's once per library slot, at most 40 |
| `hunting.lead_floor_points` | 25 | 10 to 100 | The score a random review lead needs |
| `hunting.slots.indicators`, `.first_seen`, `.rare`, `.random_review` | `true` | `true`, `false` | Methods 1 to 4 |
| `hunting.slots.library` | 2 | 0 to 2 | Library hunts a run |
| `hunting.slots.lead_triage` | `false` | `true`, `false` | Lead triage by the investigator, off by default |
| `hunting.lead_triage_top_k` | 3 | 1 to 5 | Leads the investigator reads |
| `hunting.watchlist` | empty | at most 200 entries `{kind, value, note}` | Values swept every day: `ip` (an address or range), `user`, `host`, `domain`, `hash` or `url`; a note of at most 200 characters |
| `hunting.spend.per_run_usd` | 0.50 | 0 to 5 | Lead triage spend per run |
| `hunting.spend.daily_usd` | 1.00 | 0 to 20 | Lead triage spend per budget day |
| `hunting.spend.budget_headroom` | 0.8 | 0.10 to 0.90 | No lead triage call once the day's AI spend would reach this share of the daily budget, or the 30-day spend this share of the monthly budget |
| `hunting.suppression_default_days` | 30 | 1 to 180 | Mark benign's default length |
| `hunting.plan_revision` | 0 | 0 or more | Bumped by every save; a save sends the revision it read |
| `notifications.triggers.on_daily_review` | `false` | `true`, `false` | Send each scheduled review's one-line notice and report link to every enabled notification channel (the switch **Daily event review finished** under **Settings → Integrations → Alerting & notifications**) |

Stored values are repaired on load: a malformed value reads its default, a number out of range
is clamped, an unknown zone reads empty, a time earlier than the ingestion delay after midnight
moves to it, an empty day set reads all seven, a watchlist entry that is not valid for its kind
is dropped, lead caps adding up to more than 40 are scaled down, and a source that no longer
exists is dropped from `hunting.sources` (deleting a source, or a sources reset, drops it at
once, not only on the next load). Nothing in `hunting` can make the stored settings fail to
load. With `hunting.schedule.timezone` empty, a change of `sla.timezone` moves the review too;
made while the review is on, it writes a `hunt.schedule_changed` audit row naming any hours it
leaves unreviewed, and the Schedule tab warns about them. A write through the Schedule tab with
an out-of-range or malformed value is refused with `422 hunt_schedule_invalid` naming the field
("06:75 is not a time of day", "The lead limits add up to 44; the most is 40.").

The read limiter's `caps.max_log_reads_per_minute_per_source` (above) is shared: the review reads
at the lowest priority, at most a fifth of each source's refill.

### Discounted alert inference

Fresh preferences use the bundled OpenAI model ID `gpt-5.6-luna` for all six completion roles
(router, investigator, formatter, standup, chat, and overview). Embeddings remain on
the dedicated OpenAI `text-embedding-3-small` model. This changes only newly-created
defaults: persisted role assignments and every alternate provider/model are preserved.
The Chat Completions adapter explicitly uses `reasoning_effort: none` for Luna to
retain the existing non-reasoning latency/cost and function-tool contract.
The bundled short-context Standard ledger rate is configured as $0.20/M input,
$0.02/M cached input, $0.25/M cache write, and $1.20/M output. It is release catalog
metadata, not a provider-invoice guarantee; compare it with current provider pricing
and your account contract before production use.

`batch.prefer_discounted_alerts` defaults to `true`. When an automated-scan or
entity/case investigation uses official OpenAI (no Azure/custom base URL) with a
supported GPT-5, o3, or o4-mini model, the single LLM gateway requests
`service_tier=flex`. The usage ledger applies the discounted rate only when the
provider response actually reports Flex (`processing_tier: flex`); unsupported
providers/models remain standard before the call. `batch.fallback_to_standard`
defaults to `true`, so an OpenAI 429 or Flex/service-tier-specific 400 retries at
standard service and is metered as standard. Chat, standup, embeddings, and
model-test calls are not automatically moved to Flex.

These switches are edited under **Settings → General → Discounted inference** and save
with the other preferences, so changing them needs `settings:manage`. (Before Round 14
they were on the Jobs page and saved through `PUT /api/batch/config`, which needs
`models:manage`; that route still exists.)

The existing `batch.enabled` switch remains the separate, true asynchronous provider
Batch path for the aggregated event-feed funnel. Ordinary case investigations require
an in-band result before deterministic routing can proceed, so they use supported Flex
rather than pretending an asynchronous Batch job has completed. Neither path changes
the deterministic close/escalate authority.

## Secret durability and exposure

| Secret path | Stored where | Survives restart? | Read behavior |
|---|---|---|---|
| Environment/provider key | Deployment environment | Yes, if the deployment retains it | Configured boolean only |
| First-run `/api/setup/secrets` value | Process memory | No | Configured boolean only |
| `/api/sources/{source_id}/secrets` value | Per-source in-memory secret bucket | No, unless separately boot-supplied | Configured field names only |
| `/api/auth/sso/providers/{provider_id}/secret` value | In-memory SSO map | No, unless `SSO_CLIENT_SECRETS` is boot-supplied | Configured boolean by provider |
| `/api/notifications/channels/{channel_id}/secret` value | In-memory channel map | No, unless `NOTIFICATION_SECRETS` is boot-supplied | Configured field names/booleans only |
| User TOTP seed | User record, obfuscated | With the state store | Never returned after the setup flow |

Back up deployment secrets separately from the state database. A state backup alone
cannot restore provider, connector, SSO, notification, JWT-signing, or MFA-protection
keys.

## Safe configuration sequence

1. Select and initialize a durable state backend.
2. Configure HTTPS termination, authentication, a stable JWT secret, and secure cookies.
3. Add one least-privilege source credential and validate its data scope.
4. Configure one model provider and set a daily budget before enabling broad automation.
5. Review deterministic auto-close thresholds, RBAC, receiver authentication, and notification targets.
6. Back up state and deployment secrets through separate controlled procedures.
7. Record `/api/health/build-info` with the deployment inventory, and confirm a newly
   created case plus newly appended audit/usage rows carry that build identity. Do not
   treat `null` legacy provenance or an honest `unknown` SHA as a different build.

See [Operations configuration](../operations/configuration.md),
[Security](security.md), and [Models and spend](../administration/models-spend.md).
