# R21-KGD: key guides ("Where do I find this?")

Package R21-KGD of Agentic SOC Round 21, version 0.2.2 Testing candidate. Specification for the
builder. Sources: the round plan (PLAN sections 2.5, 3 D14 to D17, 4 question 2, 5.2 R21-KGD, 5.3,
5.5, 5.6, 5.9 item 5, 5.10, 5.11), the research note KEYGUIDE (findings F1 to F17, the guide schema
in its section 8, the generator, the first guides in its section 9), and the code at `dfbcd6bf`
(`origin/Testing`). Every code claim below was read in that tree. Vendor steps were checked on
22 December 2026 against the official pages named in each guide; where a step could not be checked
it is marked "verify at capture" in this specification only, never in user copy.

Decisions are numbered KGD-D1 onwards. Words in **bold** are Console copy, exactly as shipped.
Guide text in section 8 is user copy too and ships as written.

Revised after the independent critique (`KGD/CRITIQUE.md`, 24 items, 6 major). Every item was
checked again in the code at `dfbcd6bf`; section 18 records how each was resolved, and the body
below already carries the changes.

---

## 0. Summary

The operator asked for screenshot guides where the Add a source flow says where to find a key.
Before any picture, five things the Console says today are wrong or missing: two different key
requests on one Elasticsearch form (one mints `tlsoc_*` names in the customer's cluster), the
Elasticsearch request shown for OpenSearch and Wazuh, curated connector setup text rendered
nowhere, abuse.ch described as keyless when abuse.ch has required an Auth-Key since 30 June 2025,
and a Teams channel that asks for a retired connector webhook.

KGD fixes those, then adds guides:

1. **Guide data** in `docs/guides/keys/*.toml`, validated and turned by one stdlib generator
   (`scripts/build_key_guides.py`, `--check` in the docs lane) into light and dark SVG drawings,
   two Help Center pages and two JSON files for the Console.
2. A lazy **Where do I find this?** panel directly under each credential field that has a guide:
   numbered text steps (always complete), code with **Copy**, a picture viewer (inline from a
   38rem panel, behind **See the picture** below it), the official link, **Open in Help Center**
   and a **Checked on** stamp.
3. Twelve ready guides this round: Elasticsearch read-only key, Elastic Cloud endpoint, webhook
   token, Splunk HEC token, Azure Event Hubs connection string, VirusTotal, AbuseIPDB, abuse.ch,
   GreyNoise, OpenAI, Anthropic, Teams Workflows webhook. OpenSearch and Wazuh are written and held.
   Microsoft Entra and Google single sign-on are a stretch.
4. Pictures are schematic drawings of the vendor's screen (never vendor screenshots or logos) plus
   crops of our own Console from the screenshot pipeline's fresh scene.

No route, no grant, no audit action, no realtime frame, no KV namespace, no index, table or mapping,
no Preferences key, no model call, no new dependency and 0 B in the entry chunk.

---

## 1. Scope and non-scope

**User ask served:** item 5, "In log sources addition in certain places ie where it says 'Where
to find api key' also add screen shotted guides." Plan decisions D14 (HEC alias deferred; the HEC
manifest stops claiming drop-in compatibility), D15 (abuse.ch shows Needs key and stays off until a
key exists; Teams gains an additive Workflows payload mode; both disclosed), D16 (schematic SVG
frames, our own Console crops, official links, no vendor screenshots; priority: the source flow,
then enrichment and AI keys; single sign-on and notifications as a stretch), D17 (Demo shows
Browse connectors; KGD supplies its guide list). Plan section 2.5 items 1 to 5.

**In scope, part 1 (backend, scripts, docs; wave 1)**

* Findings F1 (one read-only key request), F2 (OpenSearch and Wazuh honesty, `read_support`),
  F3 data (setup text as plain numbered steps, rewritten), F6 (abuse.ch needs a key, and an
  unanswered lookup is marked `no_answer`), F7 (VirusTotal licence), F8 (Teams `payload_format`),
  F9 (HEC copy and address), F10 (the unused webhook URL path field removed), F11 data
  (`AuthField.generate`), F14 (Elastic Cloud copy), F15 (example host), F17 (AbuseIPDB link).
* The guide data, the generator, its test runner, a link checker run by hand, the generated pages,
  drawings and JSON, the docs lane step, the CI contract line, the anchored bundle exclusion and
  its test.
* Stale "keyless" records for abuse.ch outside the Help Center: `SECURITY.md`, the `config.py`
  comments, the `abusech.py` module docstring and the `deploy/docker-compose.tlsoc.yml` comment
  (never `deploy/docker-compose.agnostic.yml`, the frozen updater base, KGD-D27).
* One additive rollback lane scenario (a Teams channel with `payload_format`).
* Backend tests and the docs named in section 14.

**In scope, part 2 (Console; wave 2, after UIL and SRC part 2 merge)**

* The `webui/src/soc/key-guides/**` module; the triggers on every surface in section 5.10; F3
  rendering, F4, F5, F11 (Generate a token), F13 (Secret keys and the wizard's AI step), F16; the
  Teams channel's message format and copy; the body of SRC's `GuideSlot.tsx` (the guide list on
  the Browse connectors card, contract C1); the shared abuse.ch key state fix and the wider
  provider sheet in the enrichment editor.
* Console crops through `scripts/screenshots/` (fresh scene), the first-paint guard case, the Demo
  visibility check, docs that describe the old disclosure.
* Stretch, only after everything above is green: Microsoft Entra and Google single sign-on guides
  on the Single sign-on provider card (F12).

**Not in scope**

* A HEC-compatible `/services/collector` route (D14, ROADMAP).
* Vendor screenshots or vendor logos anywhere (D16, question 2). Operator-uploaded source icons.
* Readable OpenSearch or Wazuh (their guides are held, KGD-D6).
* Kafka, AWS, Google Cloud, Pub/Sub, RabbitMQ, NATS, MQTT, Redis, Resend, SES and Slack guides
  (KEYGUIDE P3: not verified). They keep their rewritten setup text (F3).
* Models page provider guidance (KEYGUIDE inventory row 7): it already points to Secret keys.
* Any change to how keys are stored. Console-saved keys stay in the in-memory secret tier; the
  guides say so, and that the Console installs no update until such a key is in `.env` (KGD-D18).
* The queue consumer defaults `tlsoc-agentic-triage` and `tlsoc-1` (Kafka and Redis Streams
  consumer group, MQTT client id, Redis Streams consumer). Changing them would start a new
  consumer group and lose or replay committed offsets (#4); they are accepted compatibility
  literals until a versioned migration (KGD-D24, ROADMAP).
* Escaping Markdown in Teams message values (both formats render a Markdown subset today;
  KGD-D26, ROADMAP).

---

## 2. Claims checked, and corrections to the research

### 2.1 Checked in the code (all hold unless the row says otherwise)

| Claim | Where | Result |
|---|---|---|
| F1: the key field's `help_code` names `tlsoc-readonly` and `tlsoc_ro` on `all-logs-*` | `backend/app/connectors/elastic.py` lines 1097 to 1111 | Holds |
| F1: the disclosure names `agentic-soc-read` on `logs-*` | `webui/src/soc/sources/sections/ConnectionSection.tsx` lines 26 to 31, 121 to 131 | Holds |
| F2: the disclosure keys on `es_url` | `sources/draft.ts` line 129 (`manifestIsElasticFamily`) | Holds |
| F2: OpenSearch help promises basic auth | `connectors/opensearch.py` lines 56 to 92 | Holds |
| F3: `setup_help` only declared in the Console | `webui/src/lib/types.ts` line 627; no renderer | Holds |
| F3: 7 connectors carry curated `setup_help`, the rest get `_default_setup_help` | elastic, opensearch, wazuh, webhook (HEC copies it), syslog, kafka, s3; `connectors/registry.py` lines 73 to 110 | Holds |
| F5: help shown inline and again in a popover | `sources/sections/fields.tsx` lines 103 to 107, 126, 156, 275 | Holds |
| F6: abuse.ch trio keyless, default on, `secret_fields=[]` | `enrichment/providers/abusech.py` lines 63 to 86, 130 to 154, 200 to 223 | Holds, and the key exists only as the environment secret `Secrets.abusech_auth_key` (`config.py` line 169): nothing in the Console can set it today |
| F7: VirusTotal "copy the free public API key" | `enrichment/providers/virustotal.py` lines 35 to 76 | Holds |
| F8: Teams posts a legacy `MessageCard` | `notifications/webhook.py` lines 127 to 151 | Holds |
| F9: only `POST /api/ingest/{source_id}` is served | `api/routes.py` line 1538; no `/services/collector` anywhere | Holds |
| F9: HEC copies the webhook's `setup_help` and claims "an existing HEC pipeline forwards to us with no change" | `connectors/receivers/webhook.py` lines 237 to 262 | Holds |
| F10: the webhook `path` field (`/webhook`) is read by nothing | `webhook.py` lines 127 to 131; `engine/receiver_test.py` line 240 reads `path` only for the file connector | Holds |
| F13: Secret keys give no location | `pages/settings/keys.tsx` lines 15 to 23 | Holds |
| F15: example host `tlsoc.example.com` | `docs/sources/http-syslog.md` line 37 | Holds |
| F16: the access key id popover covers the next label | `HelpTip.tsx` `PopoverContent align="start"` | Holds; resolved by KGD-D4 |
| F17: AbuseIPDB link `/account/api` | `abuseipdb.py` line 47 | Holds |
| Enrichment key route accepts only manifest secret keys | `api/routes_enrichment.py` lines 515 to 583 | Holds: declaring `abusech_auth_key` on the trio lets the Console set it with no route change |
| Registry runs a key-gated provider only with its key | `enrichment/registry.py` `for_indicator`, `key_present` | Holds |
| Saving one provider's key updates only that provider's row | `EnrichmentProvidersEditor.tsx` `onSecretConfigured` | Holds; a shared key (abuse.ch) would leave two rows saying Needs key. Fixed in part 2 |
| The Demo's Elasticsearch source renders the Connection section read-only | `SourcePage.tsx` line 437 (`DemoSourceSummary` only for push or manifest-less Demo sources); `demo_elastic.py` `source_type` `elasticsearch` | Holds: the Demo shows the key field, so a guide can show there |
| The Help Center bundle is served under the Console in development | `webui/package.json` `predev` runs `docs:bundle`; the shared seeded Demo serves `/docs/0.2/` | Holds |
| Every public docs page must be in the nav | `scripts/check_docs.py` lines 168 to 171 | Holds |
| `sources/` and `administration/` pages enter the chat knowledge corpus | `scripts/build_app_knowledge.py` `GUIDE_PREFIXES` | Holds |

Checked again after the critique:

| Claim | Where | Result |
|---|---|---|
| `exclude_docs` is a gitignore spec: `guides/` (trailing slash only) matches any folder named `guides`, `/guides/` only `docs/guides/` | `mkdocs.yml` 102 to 116; the docs environment (mkdocs 1.6.1, pathspec 1.1.1): `guides/` matches `assets/guides/g/open-light.svg`, `/guides/` does not | Holds; `releases/notes/` is anchored already (a slash in the middle) |
| The Elasticsearch default pattern is `all-logs-*` | `elastic.py` `data_view_pattern` default and placeholder; `config.py` `Preferences.data_view_pattern` (line 5394) | Holds |
| A new pull draft holds the manifest default in `draft.pattern`, and Connect comes before Data | `draft.ts` line 352; `AddSourceSteps.tsx` `PULL_STEPS` | Holds |
| The Elasticsearch pattern help names `fosstlsoc-logs-*` | `elastic.py` line 1148 | Holds; KGD rewrites it in `manifest()` |
| Queue defaults mint `tlsoc` names | `queues.py` 104, 119, 686, 697, 784, 785, 802, 803 | Holds; left unchanged (KGD-D24) |
| A Console-saved key blocks a supervised update until `.env` holds it | `engine/update_service.py` `_RUNTIME_SECRET_FIELDS` (every key the guides name, `abusech_auth_key` included) and `_dynamic_secret_fields` | Holds |
| An abuse.ch lookup with a wrong key reads as a clean miss, and the miss is cached | `_common.py` `http_json_soft`; `abusech.py` 96 to 103; `dispatch.py` caches every `ok=True` result for `cache_ttl_seconds` (6 hours by default) | Holds |
| The enrichment provider sheet is 28rem with 24 px side padding | `EnrichmentProvidersEditor.tsx` 258 and 266; `ui/sheet.tsx` `default: max-w-md`, `wide: max-w-[46rem]` | Holds |
| A Settings row caps its content at 42rem (41.5rem from 1280px), also after UIG2 | `SettingsGrid.tsx` `SETTINGS_ROW_CONTENT_MAX_WIDTH`; UIG2 SPEC 5.8 keeps it | Holds |
| A featured crop must render the Console's 14 px body text at 11 px or more, 16:10, at most 752 by 470 CSS px | `scripts/screenshots/take.py` REL-D32 (`DIALOG_FIGURE_PX` 592) | Holds |
| `deploy/docker-compose.agnostic.yml` is hashed whole against `deploy/update-base-v1.sha256` | `scripts/check_version.py` around 361 to 374 | Holds; `docker-compose.tlsoc.yml` is checked for markers only |
| `InlineText` with exactly `**bold**` and `` `code` `` exists | `webui/src/soc/whats-new/InlineText.tsx` and its test | Holds; KGD reuses it |
| React is 18.3.1, so `inert` is a plain attribute | `webui/package.json`; `NavSidebar.tsx` spreads `{ inert: '' }` | Holds |
| The notification channel `config` is a free dict in v0.2.0 too | `config.py` at `57eab676` (`config: dict[str, Any]`) | Holds |

### 2.2 Corrections

1. **Teams payloads (KEYGUIDE F8).** Microsoft Learn ("Create an Incoming Webhook", updated
   28 October 2026) says Office 365 connector webhooks were retired in May 2026 and that **Workflows
   webhooks accept both Adaptive Card and MessageCard payloads** (a MessageCard renders without its
   action buttons). So the failure is the retired connector address the Console asks for, not the
   payload. The fix that matters is the copy and the guide; the Adaptive Card mode stays additive
   (D15) because it is the current format.
2. **Anthropic key page.** The current page is `platform.claude.com/keys/api-keys` (KEYGUIDE said
   `/settings/keys`). Key kinds are Developer API keys and Admin API keys; the dialog may first
   offer other ways to connect (**Somewhere else**).
3. **VirusTotal wording.** The official page says "The Public API must not be used in commercial
   products or services" and "limited to 500 requests per day and a rate of 4 requests per
   minute". KEYGUIDE's extra phrase about business workflows is not on that page and is dropped.
4. **OpenAI.** The cited help article does not say whether a user-owned key can be viewed again.
   The guide says to copy it when shown, and nothing more.
5. **Where the guide data lives (PLAN 5.2, KEYGUIDE 8.2).** Not `backend/app/guides/keys/`.
   Nothing at runtime reads guides (the Console bundles its own JSON; chat reads the Help Center
   pages), so a backend module would ship as package data nobody imports, or fail in the wheel.
   The data follows the What's new precedent: generator input under `docs/`, excluded from the
   Help Center bundle (KGD-D1).
6. **Palette (KEYGUIDE 4.3 lesson 5).** The generator does not parse `theme.css`: its tokens
   resolve through `var()` chains and HSL triplets that only the Node contrast gate resolves.
   The generator holds a fixed two-theme palette and checks its own contrast (KGD-D3).
7. **The (?) popover (KEYGUIDE 7.1).** No "Show the steps" link inside a popover: the connector
   field popover is retired (KGD-D4).
8. **PLAN 5.3** says the nav is in `docs/mkdocs.yml`: it is the root `mkdocs.yml`. It also gives
   KGD `sources/sections/hints.ts`: that file holds the field-mapping hints of a test run; KGD does
   not edit it and returns it to SRC (KGD-D20). It asks SRC to add a predicate to `draft.ts` for
   KGD: replaced by a manifest field (KGD-D6).
9. **Elastic Cloud button label.** "Direct endpoint" and the copy button's label could not be
   checked; the guide says "copy the Elasticsearch endpoint" (verify at capture).
10. **Kibana privileges switch.** Elastic's current page does not name it; Kibana 8 calls it
    **Control security privileges** (verify at capture). The guide names it as the Kibana 8 label.
11. **The pattern in the one request (KEYGUIDE F1).** KEYGUIDE and the Console disclosure used
    `logs-*`. The connector's default and the deployment's default are both `all-logs-*`, so a key
    on `logs-*` cannot read a default source, and Test connection's read check says so. The one
    request names `all-logs-*`, and the Console writes the source's own patterns in when it knows
    them (KGD-D5, KGD-D15).
12. **"No manifest mints `tlsoc` names" was too broad.** The queue consumer defaults do, and must
    stay (KGD-D24). The rule KGD enforces covers key requests, help, examples and setup text.

---

## 3. Decisions

| Id | Decision |
|---|---|
| KGD-D1 | Guide data is TOML under `docs/guides/keys/`, generator input like `docs/releases/notes/`, excluded from the Help Center bundle by the anchored `exclude_docs` entry `/guides/` (never `guides/`, which would also drop `docs/assets/guides/**`) and `NON_BUNDLED_DOC_DIRS`. A test proves the generated pictures stay in the bundle. The backend cross-checks the data in a test that loads the generator by path. |
| KGD-D2 | Figures are schematic SVG drawings generated from data, plus crops of our own Console. No vendor screenshot, logo or vendor-hosted image, in the Console or the Help Center (D16). Every drawing says **A drawing, not a screenshot**. |
| KGD-D3 | The drawing palette is fixed in the generator (section 5.3) and checked there: text 4.5:1 on every surface it sits on, callout circles 3:1 on the frame background. |
| KGD-D4 | The (?) popover on connector fields is retired, in every `FieldRow` branch (text, secret, select, number, switch). Help text stays under the field; `help_link` becomes an inline **Learn more** link; `help_code` becomes a **Show an example** disclosure with **Copy**; both sit under the field's help line, never beside a label or a switch. A field with a ready guide shows **Where do I find this?** instead of its example. Fixes F1 (second snippet), F4, F5 and F16. |
| KGD-D5 | One request constant, `READ_ONLY_KEY_REQUEST` in `connectors/elastic.py`, names the default pattern `all-logs-*` and is the manifest's `help_code`; the guide's code bodies must equal it (a test parses both). The Console's `READ_ONLY_KEY_HELP` and its disclosure are deleted. |
| KGD-D6 | `ConnectorManifest.read_support`: `supported` (default) or `not_yet`. OpenSearch and Wazuh are `not_yet`; their guides are held; the Connection section says they cannot be read yet. SRC uses the same field for its catalogue word instead of a local set or a `draft.ts` predicate (cross-package contract C2). |
| KGD-D7 | `setup_help` is plain numbered text (format in 5.7.3). The seven curated texts and the default are rewritten to the copy rules. The Console renders it as text, never markup: on the Browse connectors card for every connector, after its guides; in the Connection section only for a connector with no ready guide on any of its connection fields (there the guides already sit under the fields). |
| KGD-D8 | The abuse.ch trio becomes key-gated (`abusech_auth_key`), toggles stay on, no config migration: they run as soon as the key is saved and show **Needs key** until then (D15). A lookup abuse.ch does not answer (a wrong or revoked key, an outage) stays a neutral result, as today, but is marked `query_status: "no_answer"` so **Try a lookup** shows it. |
| KGD-D9 | Teams channel config gains `payload_format`: `adaptive_card` or `message_card`. Absent or any other value sends the MessageCard exactly as today. The Console writes `adaptive_card` for new Teams channels. |
| KGD-D10 | No HEC alias route (D14). HEC gets its own description, setup text and token help naming the real address and the `Splunk` header. The unused webhook `path` field is removed, not wired. |
| KGD-D11 | `AuthField.generate`: `""` or `token`. The webhook and HEC token and the HMAC shared secret carry `token`. The Console generates 32 random bytes in the browser and shows the value once with **Copy**. |
| KGD-D12 | At most one ready guide per target (surface, id, field). The Console finds guides by target from a small generated index; there is no API. Two generated Help Center pages: source keys, other keys. |
| KGD-D13 | Console crops carry no numbered callouts, so a step's text is the same with or without its crop. |
| KGD-D14 | Pictures show in a viewer when the panel's content box is at least 38rem (608 px). Drawings are 640 px wide with 12 px as their smallest text, so it renders at 11.4 px or more; Console crops are captured 608 CSS px wide and shown no wider than that, so Console text keeps its own size. No figure is ever shown wider than its own width. Below 38rem, each step with a picture shows **See the picture**, which opens it full size. Per surface at 1440 by 900: the source Connection section, the setup wizard, Settings rows (42rem cap, 41.5rem from 1280px, less the panel's 2rem padding) and the Teams card show the viewer; the enrichment provider sheet does too, because a provider with a guide opens the sheet at `wide` (46rem); a phone (390 px) never does. |
| KGD-D15 | The Elasticsearch key guide's code may use the index patterns it is for: the Console replaces `["all-logs-*"]` with the patterns this source reads (or, in Settings, Secret keys, the deployment's pattern), when it knows them and each is safe (5.9.4). |
| KGD-D16 | A connection field with a ready guide spans the full width of the Connection grid, so its guide opens full width directly under it. |
| KGD-D17 | Guides in scope: G1 to G12 ready, `opensearch-read-user` and `wazuh-read-user` held (section 8.2). Single sign-on guides S1 and S2 are a stretch. The Teams guide is in scope because the Teams copy changes. |
| KGD-D18 | Every enrichment and AI key guide ends by saying a key saved in the Console lasts until the backend restarts, naming the environment variable that keeps it, and that the Console installs no update until the key is there (`engine/update_service.py` refuses a supervised update while an in-memory key differs from `.env`). The literal `TLSOC_` name is operationally required (naming contract). |
| KGD-D19 | Official links only, `https`, hosts on the allowlist in 5.2; they open in a new tab with no referrer. Images are same-origin Help Center files only. |
| KGD-D20 | KGD does not edit `sources/sections/hints.ts` (PLAN 5.3 lists it by mistake). |
| KGD-D21 | The second page, **Where to find other keys**, sits under Administer, Console administration. |
| KGD-D22 | `scripts/check_guide_links.py` checks official links over the network; it runs by hand before a release, never in CI (CI egress is restricted). |
| KGD-D23 | The guide component and its data are lazy. 0 B in the entry chunk (PLAN 5.5). |
| KGD-D24 | KGD's naming rule covers what it writes and shows: no key request, help, example, description or setup text mints a `tlsoc` name outside a `TLSOC_` variable. Existing stored defaults stay: the Kafka and Redis Streams consumer group `tlsoc-agentic-triage`, the MQTT client id `tlsoc-agentic-triage` and the Redis Streams consumer `tlsoc-1` are accepted compatibility literals (AGENTS naming contract), because a new name starts a new consumer group and loses or replays committed offsets (#4). A versioned migration goes to ROADMAP. |
| KGD-D25 | Inline marks in guide and setup text render through the existing `webui/src/soc/whats-new/InlineText.tsx` (Round 16, the same two marks, text nodes only), imported, not copied or moved. |
| KGD-D26 | The Teams Adaptive Card carries the same text as the MessageCard. Both render a Markdown subset in Teams, so a log-derived value such as an entity can show as a link in either format: the same exposure as today, recorded as a known limitation with a ROADMAP line for escaping in both formats. The MessageCard stays byte for byte as today. |
| KGD-D27 | `deploy/docker-compose.agnostic.yml` is never edited (the frozen updater base, hashed whole by `scripts/check_version.py`); its stale "keyless" comment stays and the records say so. `deploy/docker-compose.tlsoc.yml` gets the corrected comment. |

---

## 4. Files, ownership and merge position

### 4.1 Part 1 (wave 1; PLAN merge order FIX, RBT, RBS part 1, **KGD part 1**, SRC part 1, UIL)

Owned (new):

* `docs/guides/keys/*.toml` (one file per guide, section 8).
* `scripts/build_key_guides.py`, `scripts/test_build_key_guides.py`, `scripts/check_guide_links.py`.
* Generated: `docs/sources/keys.md`, `docs/administration/keys.md`,
  `docs/assets/guides/<guide-id>/<frame-id>-{light,dark}.svg`,
  `webui/src/soc/key-guides/guides.gen.json`, `webui/src/soc/key-guides/guide-index.gen.json`.
* `backend/tests/test_key_guides.py`, `backend/tests/test_round21_kgd_manifests.py`,
  `backend/tests/test_round21_enrichment_keys.py`, `backend/tests/test_notifications_teams.py`.

Owned (edits):

* `backend/app/connectors/base.py`: `AuthField.generate`, `ConnectorManifest.read_support`
  (additive; SRC part 1 adds `ConnectorManifest.presets` after KGD part 1 merges and rebases).
* `backend/app/connectors/elastic.py`: only the new module constant `READ_ONLY_KEY_REQUEST` (above
  the class) and `ElasticConnector.manifest()` (the `es_url`, `es_api_key` and `data_view_pattern`
  fields, `docs_url`, `setup_help`). Rebase on FIX's merged tree first (FIX owns the rest of the
  file, PLAN 5.3). This edit is in **part 1**: FIX SPEC 14.3 and its file table say "part 2" and
  are corrected at sign-off.
* `backend/app/connectors/opensearch.py`, `wazuh.py`: manifests only.
* `backend/app/connectors/receivers/webhook.py`: manifests, the HEC docstring. SRC never edits it.
* `backend/app/connectors/receivers/syslog.py`, `queues.py` (Kafka setup text, Event Hubs field
  help; no default changes, KGD-D24), `objectstore.py` (S3 setup text): manifests only.
* `backend/app/connectors/registry.py` (shared with SRC part 1): `_default_setup_help` only. KGD
  merges first; SRC rebases its `_with_browse` change (presets and the `records_path` field) on it.
* `backend/app/enrichment/providers/abusech.py`: manifests, the module docstring and the
  `no_answer` mark in the three lookups (KGD-D8). `virustotal.py`, `abuseipdb.py`, `greynoise.py`:
  manifests only.
* `backend/app/notifications/webhook.py`: `TeamsChannel.send` and the module docstring.
* `backend/app/config.py`: comments and docstrings only: the `NotificationChannelConfig`
  docstring, the `Secrets` comment above the Round 3 keys and above `abusech_auth_key`, and the
  `EnrichmentConfig` block comment and the three `# keyless` trailing comments on `use_urlhaus`,
  `use_threatfox` and `use_malwarebazaar` (FIX and RBS own the rest; a comment edit cannot change
  behaviour; rebase if it conflicts).
* `SECURITY.md`: the enrichment egress paragraph's abuse.ch sentence only.
* `deploy/docker-compose.tlsoc.yml`: the Round 3 enrichment comment only (its version markers are
  untouched). Never `deploy/docker-compose.agnostic.yml` (KGD-D27).
* `scripts/rollback_lane.py` and `scripts/test_rollback_lane.py`: one additive, unconditional
  Round 21 KGD scenario (11.1), after RBT's addition (RBT merges before KGD part 1).
* `backend/tests/test_shipped_content_portable.py` (FIX's B8 guard, merged first): one
  `CONTENT_SETS` entry for `docs/guides/keys/*.toml` (contract C6).
* Existing tests that pin changed behaviour: `test_ingest_customization.py`,
  `test_round3_wave2_enrichment.py` (named in 11.1).
* `webui/src/lib/types.ts` (`AuthField.generate`, `ConnectorManifest.read_support`), regenerated
  `webui/openapi.json` and `webui/src/lib/api-types.gen.ts`.
* `mkdocs.yml` (two nav lines, one `exclude_docs` line), `scripts/build_docs_bundle.py`
  (`NON_BUNDLED_DOC_DIRS` gains `guides`; the bundle check requires the guide images, 11.2),
  `scripts/test_build_docs_bundle.py` (the anchored exclusion test and the image check, 11.2), `.github/workflows/ci.yml` (docs lane, two
  commands), `scripts/check_ci_contract.py` (`DOCS_GENERATED_CHECKS` gains one command),
  `scripts/test_check_ci_contract.py` if it pins it.
* Docs: `docs/sources/http-syslog.md` (shared with SRC part 1: KGD merges first and edits the HEC
  section and the example host; SRC rebases its new Syslog "Message format" subsection on it, and
  SRC SPEC 2.1's "KGD's edits rebase on it" is corrected at sign-off), `docs/sources/pull.md`
  (OpenSearch and Wazuh paragraph only), `docs/intelligence/enrichment.md`,
  `docs/administration/notifications.md`, `docs/ENVIRONMENT.md`, `docs/TROUBLESHOOTING.md`,
  `docs/USAGE.md`, `DEPLOY.md`, `.env.example` (abuse.ch lines only), regenerated
  `backend/app/knowledge/*.json`.

Read only: `scripts/build_release_notes.py` (imported for its text rules and WebP reader),
`scripts/screenshots/manifest.json` (part 1 only reads it), `deploy/docker-compose.agnostic.yml`,
every other connector and provider.

### 4.2 Part 2 (wave 2; PLAN merge order SRC part 2, **KGD part 2**, UIG1, ...)

Starts after UIL merges (the loading rules L1 to L12 and their guard rules). Rebases on SRC part 2
before merge. Owned:

* New `webui/src/soc/key-guides/**` (section 5.9) and its `__tests__/`.
* `webui/src/soc/sources/sections/ConnectionSection.tsx`, `sections/fields.tsx` (PLAN 5.3).
* `webui/src/soc/components/HelpTip.tsx` (delete `ConnectorFieldHelp` only).
* After UIL: `components/EnrichmentProvidersEditor.tsx`, `pages/settings/keys.tsx`,
  `pages/wizard/RuntimeReviewSteps.tsx`, `components/NotificationsEditor.tsx`, and for the stretch
  `pages/Security.tsx`.
* `webui/src/soc/sources/browse/GuideSlot.tsx`: its body only (SRC part 2 creates the file and
  renders it on the Browse connectors card; contract C1).
* `webui/src/soc/pages/settings/settings-sections.ts`: one prop on the `keys` entry
  (`logPatterns: ctx.prefs.data_view_pattern`). KGD part 2 merges before UIG2, which rebases its
  width changes on it.
* `webui/src/soc/__tests__/bundle-first-paint.test.ts` (one additive case, after UIL's).
* `scripts/screenshots/take.py` (`OUT_PREFIXES`), `steps.json`, `manifest.json`, `capture.mjs`
  (new steps only), then REC.
* Generated Console crops `docs/assets/guides/console/*.webp`; TOML edits adding console figures;
  regenerated pages and JSON.
* Docs describing the old disclosure: `INSTALL.md`, `docs/getting-started/first-run.md`,
  `docs/sources/pull.md`, `docs/sources/event-logs-by-push.md`; console map and knowledge corpus
  regenerated.
* `docs/research/2026-12-round21/kgd/check-guides.mjs` (the Demo visibility check, 13).

**Cross-package contracts**

* C1 (SRC part 2, SRC SPEC 4.9): SRC creates `soc/sources/browse/GuideSlot.tsx` exporting
  `GuideSlot({ manifest }: { manifest: ConnectorManifest })`, returning `null`, and renders
  `<GuideSlot manifest={m} />` in `ConnectorDetail`. KGD part 2 owns that file's body from then
  on: `return <ConnectorGuideList manifest={manifest} />`. No line in SRC's card files changes and
  no sign-off is needed. SRC part 2 merges before KGD part 2.
* C2 (SRC part 2): the Add a source picker and Browse connectors read `manifest.read_support`
  (in `types.ts` from KGD part 1, which merges before SRC part 1); the local `NOT_READ_YET` set in
  `ConnectorPicker.tsx` is replaced by `read_support === 'not_yet'`. SRC adds **no** predicate to
  `draft.ts` for KGD (SRC SPEC 2.2 and 4.9 named `manifestIsElasticsearch`): KGD's F2 fix deletes
  the disclosure that keyed on `es_url` and needs no predicate. Checked in INT.
* C3 (UIL): KGD part 2 uses UIL's `LoadingState` with its CSS reveal and `LoadingGlyph size="xs"`;
  adds no allow-file entries to the four new guard rules.
* C4 (REC): KGD hands the records text in section 14.
* C5 (TOUR): the tour may anchor on `[data-tour="key-guide-trigger"]`, which KGD part 2 sets on the
  trigger under the Elasticsearch key field only.
* C6 (FIX, B8 portability guard): the guide data's path is `docs/guides/keys/*.toml`, not
  `backend/app/guides/keys/*.toml` as FIX SPEC 14.3 says. It joins `CONTENT_SETS` as a `strict` set
  (every string value of the parsed TOML scanned). The guides already pass it: their hosts are
  `example.com` names and vendor documentation hosts, they hold no IPv4 address, internal host
  suffix, e-mail address or Demo organisation name. The two generated pages reach B8 through the
  knowledge corpus set (`examples`). KGD part 1 adds the set line, since FIX merges first.
* C7 (SRC part 1): `docs/sources/http-syslog.md` and `connectors/registry.py` are edited by both;
  KGD part 1 merges first and SRC part 1 rebases (4.1).

---

## 5. Contracts

### 5.1 Guide data (`docs/guides/keys/<guide-id>.toml`)

One file per guide. The file stem equals `guide.id`. Unknown keys anywhere are refused.

```toml
schema = 1

[guide]
id = "elasticsearch-read-key"        # ^[a-z0-9][a-z0-9-]{2,47}$, equals the file stem
title = "Create a read-only Elasticsearch API key"
status = "ready"                      # "ready" or "held"
page = "sources"                      # "sources" or "administration"
order = 10                            # 1 to 999; order on its page, then id
verified_on = 2026-12-22              # a TOML date, not in the future
verified_against = "Kibana 8.19 and the Elastic API key documentation"
warnings = ["..."]                    # 0 to 3
see = []                              # 0 to 3 ids of ready guides on any page

[[guide.applies_to]]                  # 1 to 6
surface = "source"                    # source | enrichment | secret | notification | sso
id = "elasticsearch"
field = "es_api_key"                  # see the target rules below

[[guide.links]]                       # 0 to 3
label = "Elasticsearch API keys"
href = "https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys"
publisher = "Elastic documentation"

[[guide.steps]]                       # 1 to 8
text = "..."
[guide.steps.code]                    # optional
language = "json"                     # json | bash | yaml | http | text
body = """..."""
patterns = "all-logs-*"               # optional, KGD-D15
[guide.steps.figure]                  # optional, exactly one of frame or console
frame = "open"                        # a frame id of this guide
# console = "guide-elastic-connect"   # a screenshot pair id (part 2), with alt below
# alt = "..."

[[guide.frames]]                      # 0 to 6 drawings (5.3)
id = "open"
...
```

Field rules (the generator refuses a breach and names file and field):

| Field | Type | Rule |
|---|---|---|
| `schema` | int | `1` |
| `id` | str | `^[a-z0-9][a-z0-9-]{2,47}$`, equals the stem, unique |
| `title` | str | 8 to 80 characters, plain text (below), sentence case is reviewed, not checked |
| `status` | str | `ready` or `held`. A held guide is validated and never rendered, indexed or linked |
| `page` | str | `sources` when any target has `surface = "source"`, else `administration` |
| `order` | int | 1 to 999 |
| `verified_on` | date | not after the generator's today |
| `verified_against` | str | 8 to 120, plain text |
| `warnings` | list[str] | 0 to 3, each 10 to 200, plain text |
| `see` | list[str] | 0 to 3, each the id of another **ready** guide |
| `applies_to` | list | 1 to 6 targets; no target in two ready guides |
| `links` | list | 0 to 3; `label` 4 to 80, `publisher` 4 to 60, `href` per 5.2 |
| `steps` | list | 1 to 8 |
| `steps[].text` | str | 1 to 600, plain text with inline marks |
| `steps[].code.body` | str | 1 to 2,000 characters, at most 40 lines, each at most 100 characters, printable ASCII and newline only, no tab, no trailing space |
| `steps[].code.patterns` | str | optional; requires `["<patterns>"]` to appear in `body` exactly as written |
| `steps[].figure` | table | `frame` (an id in `frames`) or `console` (part 2) with `alt` 40 to 300 |
| `frames` | list | 0 to 6, each used by exactly one step |

**Plain text** (every text field except code bodies): the rules of `build_release_notes.check_text`
(no em or en dash, no no-break space, no hidden character, no `<`, `>` or `\`, no raw URL by its
regular expression, no Markdown link or block syntax, never "playbook", never "Round"), plus:
no word `tlsoc` in any case unless it is part of an environment variable name matching
`TLSOC_[A-Z0-9_]+`. **Inline marks** in step text: `**UI name**` and `` `code` ``, balanced, not
nested; the Console and the pages render nothing else. A step that shows a drawing names every
callout of that drawing as `(n)` in its text, and a step names no `(n)` its drawing lacks; a step
without a drawing names none. Alt texts: 40 to 300 characters, never starting "image of",
"picture of", "photo of" or "screenshot of".

**Code bodies**, frame row `value`s and frame `code` text follow the code rules, not the
plain-text rules: printable ASCII only, so they may hold `<`, `>`, `{`, `://` and placeholders,
but no `tlsoc` outside an environment variable name and no credential-shaped value. The generator
refuses a code line matching
`(?i)(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[A-Za-z0-9+/_-]{20,}` unless the value is
`YOUR_TOKEN` or `YOUR_KEY`, and refuses a frame `value` of 20 or more characters drawn only from
the base64 and base64url alphabets unless it is one of the two drawing placeholders:
`dGhpcyBpcyBhbiBleGFtcGxlIGtleQ==` (base64 of "this is an example key") and
`0123456789abcdef0123456789abcdef`.

**Targets** (`applies_to`), checked by `backend/tests/test_key_guides.py` against the live
registries, not by the stdlib generator:

| `surface` | `id` must be | `field` |
|---|---|---|
| `source` | a registered `SourceType` value | required: a key in that manifest's `auth_fields` or `config_fields` |
| `enrichment` | a registered provider `name` | optional: one of its `secret_fields` keys; absent matches every field of that provider |
| `secret` | an attribute of `Secrets` | forbidden |
| `notification` | a `NotificationChannelConfig.type` literal | forbidden |
| `sso` | `google` or `microsoft` | required: `client_id`, `client_secret` or `tenant` |

A held guide may target only a source whose manifest says `read_support = "not_yet"`.

### 5.2 Official link hosts

`href` must be `https://`, have no user info, no port, no query string, and a host in this exact
set (a new host is a reviewed edit to the constant `LINK_HOSTS` in the generator):

`www.elastic.co`, `docs.opensearch.org`, `documentation.wazuh.com`, `docs.virustotal.com`,
`docs.abuseipdb.com`, `abuse.ch`, `threatfox.abuse.ch`, `bazaar.abuse.ch`, `urlhaus.abuse.ch`,
`docs.greynoise.io`, `help.openai.com`, `platform.openai.com`, `platform.claude.com`,
`learn.microsoft.com`, `support.microsoft.com`, `support.google.com`, `docs.fluentbit.io`,
`vector.dev`.

A fragment is allowed. A vendor domain written in step text (for example
`` `virustotal.com/gui/my-apikey` ``) is code, never a link.

### 5.3 Drawings (frames)

```toml
[[guide.frames]]
id = "form"                                  # ^[a-z0-9][a-z0-9-]{0,31}$, unique in the guide
title = "Step 3: name the key and limit it to reading"   # 8 to 80, plain text
alt = "A drawing of ..."                     # 40 to 300
path = ["Kibana", "Stack Management", "API keys", "Create API key"]   # 1 to 5 crumbs, each 1 to 32, joined at most 80
heading = "Create API key"                   # optional, at most 40
menu = [                                     # optional, 0 to 9 items
  { label = "API keys", hot = true, id = "keys" },
]
rows = [                                     # 1 to 8 rows
  { kind = "field",  id = "name", label = "Name", value = "agentic-soc-read" },
  { kind = "select", label = "Type", value = "User API key" },
  { kind = "toggle", id = "privileges", label = "Control security privileges", on = true },
  { kind = "code",   id = "descriptors", text = "..." },
  { kind = "note",   text = "..." },
  { kind = "button", id = "go", label = "Create API key", primary = true, align = "right" },
]
callouts = [ { n = 1, at = "name" }, { n = 2, at = "privileges" }, { n = 3, at = "descriptors" } ]
```

Rendering, deterministic and integer only:

* Width 640 (KGD-D14: 12 px text renders at 11.4 px in the narrowest viewer, 608 px). Height is
  the content height rounded up to a multiple of 8, at least 240; a frame taller than 560 is
  refused.
* **Estimated text width.** The generator never measures text; it estimates it, only to refuse a
  frame that would not fit and to place callouts (KEYGUIDE lesson 3: a drawing must not depend
  on a font's real width). Estimate = characters times 7.2 px for 13 px text, 7.6 px for 13 px
  bold, 6.6 px for 12 px, 9.2 px for 16 px bold and 7.2 px for 12 px monospace, computed in tenths
  of a pixel and rounded up to a whole pixel; a box adds 16 px of padding, a button 32 px, a
  toggle 44 px (36 px track and 8 px gap). The factors are wider
  than system sans-serif fonts' average, so real text ends inside the estimate.
  `test_build_key_guides.py::test_text_estimate` pins them.
* A 36 px top bar: three 8 px dots from x 16, then from x 72 the crumbs joined by ` / ` in 12 px
  muted text, at most 80 characters joined (72 + 80 x 6.6 = 600). Never a product name in a logo
  shape and never a logo.
* A 216 px left menu when `menu` is set: items 30 px apart, labels from x 16, each at most 22
  characters (refused otherwise), the `hot` item drawn on the highlight fill with an accent edge
  and bold text. At most one `hot` item.
* Content starts at x 24 (x 236 with a menu) and ends at x 604; the 36 px gutter from 604 to 640
  holds callouts only. So content is 580 px wide, or 368 px with a menu.
* Limits, each refused when passed (a longer field value is cut with "..." by the author, not the
  generator): field and select values at most 48 characters (48 x 7.2 + 16 = 362 fits 368);
  button labels at most 40; headings at most 40; notes wrap on words at 84 characters, or 54 with
  a menu, at most 2 lines; code lines at most 60 characters, or 48 with a menu, at most 8 lines.
  Every row is also checked against its estimate, so a long label next to a long value is refused
  too.
* Row heights: note 24 per line, field and select 52 (label above a 28 px box), toggle 30, code 14
  plus 18 per line, button 44.
* Callouts: a circle of radius 11 with a 12 px bold numeral and a 2 px leader. For a field,
  select, code or note row and for a right-aligned button, the circle sits in the gutter at x 622
  and the leader runs from x 604. For a left-aligned button or a toggle, the circle's centre is
  the estimated right edge plus 29 (an 18 px gap and the radius), at most x 622. For a menu item,
  the circle's centre is x 202, inside the menu (a 22-character bold label ends by x 184). `at`
  names a row `id` or a menu item `id`. Circles never overlap (refused), never leave the frame
  (refused), and numbers run 1 upward without gaps.
* Text sizes: heading 16 bold, body 13, muted, notes, crumbs, code and the mark 12. Fonts:
  `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` and
  `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`. Code lines carry
  `xml:space="preserve"`.
* Bottom right, 12 px muted: **A drawing, not a screenshot**.
* The root is `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 H" width="640" height="H"
  role="img" aria-labelledby="t d">` with `<title id="t">` (the frame title) and `<desc id="d">`
  (the alt). The output contains no `<script>`, `<foreignObject>`, `<image>`, `href`, `xlink`,
  `style=` attribute with `url(`, or external reference (checked on the bytes).
* At most 16,384 bytes per file.

Palette (light, dark). Starting values; the generator refuses a palette that fails the bars:

| Name | Light | Dark | Bar |
|---|---|---|---|
| `bg` frame | `#ffffff` | `#121821` | |
| `chrome` bar and menu | `#f1f3f6` | `#1a2230` | |
| `line` edges (decorative) | `#c9d0da` | `#3a4558` | none |
| `text` | `#1c2330` | `#e6ebf2` | 4.5 on bg, chrome, hi, code |
| `muted` | `#4d5766` | `#a3aebe` | 4.5 on bg and chrome |
| `accent` button fill, hot edge | `#1d4ed8` | `#7aa2ff` | |
| `accentfg` text on accent | `#ffffff` | `#0b1220` | 4.5 on accent |
| `hi` hot item fill | `#e8f0fe` | `#1d2a44` | |
| `code` code fill | `#f6f8fa` | `#0e141c` | |
| `call` callout circle and leader | `#b45309` | `#f59e0b` | 3.0 on bg and chrome |
| `callfg` callout numeral | `#ffffff` | `#111827` | 4.5 on call |

Measured with the WCAG formula on these values: light text 15.8 on bg, muted 6.6 on chrome,
accentfg 6.7, callfg 5.0, call 4.5 on chrome; dark text 13.3 on chrome, muted 7.1 on chrome,
accentfg 7.5, callfg 8.3, call 7.4 on chrome.

### 5.4 The generator (`scripts/build_key_guides.py`)

Stdlib only (`tomllib`, `json`, `re`, `pathlib`, `argparse`, `datetime`, `html`, `unicodedata`,
`importlib`, `sys`). It imports `check_text`, `_webp_size` and `NotesError` from
`scripts/build_release_notes.py` (same folder) and wraps their errors as `GuideError`.

```
python scripts/build_key_guides.py                     # validate, write every output
python scripts/build_key_guides.py --check             # validate, render in memory, compare
python scripts/build_key_guides.py --today 2026-12-22  # the date the age rules use
python scripts/build_key_guides.py --root PATH         # another tree (tests)
```

* Inputs: `docs/guides/keys/*.toml`; for console figures, `scripts/screenshots/manifest.json`
  (the pair `<shot>-light`, `<shot>-dark`, scene `fresh`, outputs under
  `docs/assets/guides/console/`, crop box exactly `[608, 380]`, refused otherwise) and the WebP
  files' headers.
* Outputs (ready guides only): every drawing in both themes; `docs/sources/keys.md` and
  `docs/administration/keys.md` (5.6); `guides.gen.json` and `guide-index.gen.json` (5.5).
* Determinism: guides ordered by `page`, `order`, `id`; JSON written with `indent=2`,
  `ensure_ascii=False`, a final newline; SVG and Markdown with `\n` line ends and a final newline.
  Two runs on one tree produce identical bytes.
* `--check` exits 1 when data is invalid, an output is missing or differs, a stale `*.svg` sits
  under `docs/assets/guides/` outside `console/`, or a `*.webp` under `docs/assets/guides/console/`
  is not used by any ready guide (each named). Exit 2 for a setup error (no `tomllib`, unreadable
  folder). Exit 0 otherwise.
* Caps, refused: an SVG over 16,384 B; one guide's images (its SVGs plus its console WebPs) over
  614,400 B; all guide images over 4,194,304 B; a console WebP over 250,000 B or wider than
  2,880 px.
* Age: a ready guide whose `verified_on` is more than 180 days before `--today` (default: today
  in UTC) prints `<id> was checked <n> days ago. Check it again before the next release.` to
  standard error and still exits 0. Outputs never depend on today.
* Contrast: the palette bars of 5.3, computed with the WCAG 2 relative luminance formula; a
  failure names the pair and the ratio.

### 5.5 Generated Console data

`webui/src/soc/key-guides/guide-index.gen.json` (small; imported by hosts through `lookup.ts`):

```ts
export type GuideSurface = 'source' | 'enrichment' | 'secret' | 'notification' | 'sso';
export interface KeyGuideIndexEntry {
  surface: GuideSurface;
  id: string;
  field: string | null;   // null: any field (enrichment without a field)
  guide: string;          // guide id
  title: string;          // the guide's title (for labelled triggers)
  help: string;           // Help Center path with anchor (the chunk-failure link needs it)
}
export interface KeyGuideIndexFile { schema: 1; generator: 'scripts/build_key_guides.py'; entries: KeyGuideIndexEntry[] }
```

`webui/src/soc/key-guides/guides.gen.json` (imported only by the lazy panel):

```ts
// src under assets/guides/. width and height are CSS pixels: an SVG's viewBox size (640 by H), a
// console WebP's header size divided by its manifest target's scale (2), so 608 by 380.
export interface KeyGuideImage { src: string; width: number; height: number }
export interface KeyGuideFigure {
  kind: 'schematic' | 'console';
  title: string;           // the frame title; for a console crop the fixed "In this Console"
  alt: string;
  light: KeyGuideImage;
  dark: KeyGuideImage;
}
export interface KeyGuideStep {
  text: string;
  code: { language: 'json' | 'bash' | 'yaml' | 'http' | 'text'; body: string; patterns: string | null } | null;
  figure: KeyGuideFigure | null;
}
export interface KeyGuide {
  id: string;
  title: string;
  verified_on: string;     // YYYY-MM-DD
  verified_against: string;
  warnings: string[];
  steps: KeyGuideStep[];
  links: { label: string; href: string; publisher: string }[];
  help: string;            // Help Center path with anchor, e.g. "sources/keys/#elasticsearch-read-key"
  see: { id: string; title: string; help: string }[];
}
export interface KeyGuidesFile { schema: 1; generator: 'scripts/build_key_guides.py'; guides: KeyGuide[] }
```

These types live in `webui/src/soc/key-guides/types.ts` (part 2); part 1 generates the JSON only.

### 5.6 Help Center pages

Both pages are generated. Each starts with YAML front matter (`title`, `description`), then the
comment `<!-- Generated by scripts/build_key_guides.py from docs/guides/keys; do not edit. -->`,
then exactly one H1 (`scripts/check_docs.py` requires it), then the intro paragraph, then its
guides in order. Per guide:

````markdown
## <title> {#<guide-id>}

*Checked on <D Month YYYY> against <verified_against>.*

!!! warning
    <one paragraph per warning>

1. <step text, inline marks kept as Markdown>

    ```<language>
    <body>
    ```

    ![<alt>](../assets/guides/<guide-id>/<frame>-light.svg#only-light)
    ![<alt>](../assets/guides/<guide-id>/<frame>-dark.svg#only-dark)

**See also:** [<title>](<link>) ...          (only when `see` is set)

**Official documentation:** [<label>](<href>) (<publisher>) ...   (only when links exist)
````

A console figure uses the same two lines with `../assets/guides/console/<shot>-light.webp` and
`-dark.webp`. A **See also** link is `#<id>` when the other guide is on the same page and
`../<sources|administration>/keys.md#<id>` when it is on the other one (both pages sit one folder
below `docs/`). Code bodies render inside fences unchanged; a `patterns` placeholder is shown as
written.

* `docs/sources/keys.md`: front matter title **Where to find source keys**, H1 `# Where to find
  source keys`; description "Step by step, where to create or find each key, token and address a
  source needs."; intro paragraph: "Each guide shows where to create or find a key, token or
  address, and where it goes in Agentic SOC. The numbered steps are complete on their own. The
  drawings show where things are on the vendor's screen; they are not screenshots. Where a guide
  ends in this Console, its last picture shows it. Vendor screens change, so each guide says when
  it was last checked."
* `docs/administration/keys.md`: front matter title **Where to find other keys**, H1 `# Where to
  find other keys`; description "Where to create the keys for enrichment providers, AI models,
  Teams alerts and single sign-on."; the same intro with "a key, token or address" replaced by "a
  key or address".
* Nav (`mkdocs.yml`): under Connect data sources, after Support matrix, `- Where to find source
  keys: sources/keys.md`; under Console administration, after Notifications, `- Where to find
  other keys: administration/keys.md`.
* `exclude_docs` gains `/guides/`, anchored to `docs/`, under a comment saying why: a pattern with
  only a trailing slash matches a folder of that name at any depth, so `guides/` would also drop
  `docs/assets/guides/**`, every drawing and crop, with no warning from a strict build.
  `scripts/build_docs_bundle.py` `NON_BUNDLED_DOC_DIRS` becomes `("releases/notes", "guides")`.

### 5.7 Backend contracts

#### 5.7.1 `connectors/base.py`

```python
class AuthField(BaseModel):
    ...
    # Round 21 (KGD-D11): the Console may offer to generate this secret ("token": 32 random
    # bytes, base64url). "" offers nothing. Additive; plugin manifests leave it unset.
    generate: Literal["", "token"] = ""

class ConnectorManifest(BaseModel):
    ...
    # Round 21 (KGD-D6): whether this backend can read the source. "not_yet": the connector is
    # registered but its reads fail (OpenSearch and the Wazuh indexer speak a different key
    # scheme). The Console says so on the connection form and in the catalogue.
    read_support: Literal["supported", "not_yet"] = "supported"
```

`GET /api/connectors` and `/api/connectors/{type}` return both (no route change). `types.ts`:
`generate?: '' | 'token'` on `AuthField`; `read_support?: 'supported' | 'not_yet'` on
`ConnectorManifest` (absent reads as `supported`).

#### 5.7.2 `connectors/elastic.py`

```python
#: Round 21 (KGD-D5): the one read-only key request the Console, the manifest and the key guide
#: show. It grants read and view_index_metadata on the log patterns and nothing else (#1). It
#: names the default pattern (``data_view_pattern``'s default); the Console writes a source's own
#: patterns in when it knows them.
READ_ONLY_KEY_REQUEST = (
    "POST /_security/api_key\n"
    "{\n"
    '  "name": "agentic-soc-read",\n'
    '  "role_descriptors": {\n'
    '    "agentic_soc_read": {\n'
    '      "cluster": [],\n'
    '      "indices": [\n'
    "        {\n"
    '          "names": ["all-logs-*"],\n'
    '          "privileges": ["read", "view_index_metadata"]\n'
    "        }\n"
    "      ]\n"
    "    }\n"
    "  }\n"
    "}"
)
```

Manifest changes (everything else unchanged):

* `docs_url` and `es_api_key.help_link`:
  `https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys`.
* `es_api_key.help_code = READ_ONLY_KEY_REQUEST`, `help_code_language = "json"`.
* `es_url.help`: "The address of the Elasticsearch HTTP API, for example https://elasticsearch:9200
  on the deployment's network. For Elastic Cloud, use the deployment's Elasticsearch endpoint, not
  its Cloud ID."
* `es_api_key.help`: "A key that can only read the log indices. Never use kibana_system or the
  elastic superuser. Stored write-only."
* `data_view_pattern.help` (it named `fosstlsoc-logs-*`): "The index pattern or data view the
  agent reads, read-only. Separate several patterns with commas, for example
  logs-*,all-logs-*." Its default, placeholder and link are unchanged.
* `setup_help`: section 8.0, connector E.

#### 5.7.3 Setup text format (all connectors)

`setup_help` is plain text: one step per line, each line `N. ` then text; inline `**UI name**` and
`` `code` `` only; no heading, no italics, no link, no em or en dash, no "#1"-style references. The
Console renders lines starting `N. ` as an ordered list and any other line as a paragraph; it
strips a leading run of `#` and a space (plugin Markdown), and shows every other character as text.
The rewritten texts are in 8.0. `_default_setup_help(m)` returns:

```
1. Fill in the required fields: <required labels, comma separated>.        (only when any)
N. <secret labels> <is|are> stored write-only and never shown again.       (only when any)
N. Use a credential with the least access this source needs to read or receive, never an administrator.
N. Save the source, then open its Test tab.
```

(A queue consumer needs more than read: SQS deletes received messages, Pub/Sub acknowledges them
and a Kafka consumer commits offsets, so the default line asks for the least access, not read
only.)

#### 5.7.4 OpenSearch and Wazuh (`read_support = "not_yet"`)

* OpenSearch `es_api_key.help`: "A credential that can only read the log indices, never an
  administrator. This backend cannot read OpenSearch yet, so the source reads no data today."
* Wazuh `es_api_key.help`: "A credential that can only read the wazuh-alerts-* indices, never an
  administrator. This backend cannot read the Wazuh indexer yet, so the source reads no data
  today."
* Wazuh `es_url.help`: "The Wazuh indexer's address, port 9200 by default, not the Wazuh
  dashboard."
* OpenSearch `docs_url`: `https://docs.opensearch.org/latest/security/access-control/users-roles/`.
* `setup_help`: 8.0, connectors O and W.

#### 5.7.5 Webhook and HEC

* Webhook `config_fields`: the `path` field is removed. A stored `path` value stays in stored
  configs, is read by nothing and is never shown.
* Webhook `token`: `help` "A secret you create. Senders send it in the Authorization header as
  Bearer followed by the token."; `help_code` unchanged; `generate = "token"`.
* Webhook `shared_secret`: `help` "A secret you create and share with the sender, which signs the
  exact request body with it (HMAC-SHA256)."; `help_code` unchanged; `generate = "token"`.
* Webhook `description`: "Universal HTTP(S) push address. Accepts JSON, NDJSON, CEF, LEEF, GELF or
  key=value bodies from any SIEM, EDR, SOAR or cloud service. For the Splunk HEC envelope, use the
  HEC connector."
* HEC manifest is built from the webhook's with its own `auth_fields` (a deep copy; the webhook's
  list is never mutated): the `token` field's `label` "HEC token", `help` "A secret you create.
  Senders send it in the Authorization header as Splunk followed by the token.", `help_code`
  "Authorization: Splunk <your-token>", `generate = "token"`. The stored key stays `token`, so
  saved HEC sources keep their token.
* HEC `description`: "Accepts the Splunk HTTP Event Collector envelope at this Console's
  /api/ingest/ address for the source, not at /services/collector. Senders authenticate with
  Authorization: Splunk and the token, so use a sender whose full address you can set."
* HEC `setup_help`: 8.0, connector H. Webhook `setup_help`: 8.0, connector K.
* The `HECReceiver` docstring loses "so an existing HEC pipeline forwards to us with no change" and
  says it accepts the envelope at `/api/ingest/<source-id>`.
* No change to `verify_auth`, `handle_request`, the ingest route, dedup or cursors (#4).

#### 5.7.6 Event Hubs (`queues.py`)

* `connection_string.help`: "The connection string of a Listen-only shared access policy on the
  event hub. It ends with EntityPath= and the event hub's name."
* `eventhub_name.help`: "The event hub's name, the same as EntityPath in the connection string."

#### 5.7.7 Enrichment manifests

abuse.ch trio (F6, KGD-D8), each of `URLhausProvider`, `ThreatFoxProvider`,
`MalwareBazaarProvider`:

```python
secret_fields=[ProviderSecretField(
    key="abusech_auth_key", label="abuse.ch Auth-Key", required=True,
    help=("One free key for URLhaus, ThreatFox and MalwareBazaar, sent as the Auth-Key header. "
          "Saving it here sets it for all three."),
    help_link="https://auth.abuse.ch/",
)],
keyless=False,
free_tier="Free with an abuse.ch Auth-Key",
default_enabled=True,      # the use_* toggles stay on; key_present gates every run
```

* Descriptions: URLhaus "abuse.ch database of malicious URLs and hosts. Needs a free abuse.ch
  Auth-Key."; ThreatFox "abuse.ch database of indicators of compromise: addresses, domains, URLs
  and file hashes. Needs a free abuse.ch Auth-Key."; MalwareBazaar "abuse.ch database of malware
  samples, looked up by file hash. Needs a free abuse.ch Auth-Key."
* `docs_url`: `https://urlhaus.abuse.ch/api/`, `https://threatfox.abuse.ch/api/`,
  `https://bazaar.abuse.ch/api/`.
* `setup_steps` (all three): "Sign in at auth.abuse.ch with an X, LinkedIn, Google or GitHub
  account."; "Connect a second sign-in method as a backup, then select Save profile."; "In the
  Optional section, create your personal Auth-Key and paste it into the key field below. One key
  serves URLhaus, ThreatFox and MalwareBazaar."; "To check the key, look up a domain you have not
  looked up recently in Try a lookup on the Enrichment page. If URLhaus shows no_answer, abuse.ch
  did not answer, most often because the key is wrong."; "A key saved here lasts until the
  backend restarts. To keep it, set
  TLSOC_ABUSECH_AUTH_KEY in the deployment's .env file; until then, the Console installs no
  update."
* `_auth_headers` is unchanged, and the registry never constructs a lookup without the key. The
  three lookups gain one mark (KGD-D8): when `http_json_soft` returns `None` (any transport or HTTP
  error, a 401 for a wrong or revoked key among them), the result stays exactly today's neutral
  clean miss (`ok=True`, `score=0`, `malicious=False`, no `error`, so the legacy reputation path
  and its inputs to risk are unchanged, #3) but carries `raw={"query_status": "no_answer"}`
  instead of `{"query_status": ""}`. An answered lookup keeps abuse.ch's own status
  (`no_results`, `ok` and so on). Like every `ok=True` result it is cached for
  `cache_ttl_seconds` (#8, unchanged), which the guide's check step allows for.
* The module docstring says the trio needs the free Auth-Key since abuse.ch made it mandatory on
  30 June 2025, runs only when the key is set, and marks an unanswered lookup `no_answer`.
* `EnrichmentConfig.use_urlhaus`, `use_threatfox`, `use_malwarebazaar` stay `True`.
* Health's enrichment line (`runtime_health.py`, read only) now counts the trio under **need a
  key** until the key is saved; no Health check changes. A deployment that already sets
  `TLSOC_ABUSECH_AUTH_KEY` sees no change at all.

VirusTotal (F7): `description` "Verdicts from many antivirus engines and scanners. The score is the
share that call it malicious, from 0 to 100."; `free_tier` "4 lookups a minute and 500 a day with
the free public key, which must not be used in commercial products or services"; secret `help`
"Your VirusTotal API key. The free public key must not be used in commercial products or
services, so check VirusTotal's terms before using it at work."; `setup_steps`: "Sign in to
VirusTotal and open your API key page, virustotal.com/gui/my-apikey."; "Copy the key and paste it
into the key field below."; "The free public key allows 4 lookups a minute and 500 a day and must
not be used in commercial products or services. Check VirusTotal's terms before using the free
key at work."; "A key saved here lasts until the backend restarts. To keep it, set
TLSOC_VIRUSTOTAL_API_KEY in the deployment's .env file; until then, the Console installs no
update."

AbuseIPDB (F17): secret `help_link` `https://www.abuseipdb.com/account/api/keys`; `help` "Your
AbuseIPDB API key, sent as the Key header."; `description` "Crowd-reported IP abuse reputation:
an abuse confidence from 0 to 100."; `free_tier` "1,000 checks a day with a free key, reset at
midnight UTC"; `setup_steps`: "Create a free AbuseIPDB account and open API keys,
abuseipdb.com/account/api/keys."; "Create a key and paste it into the key field below. The free
plan allows 1,000 checks a day, reset at midnight UTC."; "The provider is on by default and starts
looking up addresses as soon as the key is saved."; "A key saved here lasts until the backend
restarts. To keep it, set TLSOC_ABUSEIPDB_API_KEY in the deployment's .env file; until then, the
Console installs no update."

GreyNoise: `free_tier` "A small weekly allowance with a free Community key; the GreyNoise page
shows the current figure"; `setup_steps`: "Create a free GreyNoise account and open
viz.greynoise.io/account/api-key, then select View API Key."; "Copy the key and paste it into the
key field below."; "GreyNoise is off by default. Turn it on after you save the key."; "A key saved
here lasts until the backend restarts. To keep it, set TLSOC_GREYNOISE_API_KEY in the
deployment's .env file; until then, the Console installs no update."

No other provider changes. No `EnrichmentConfig` default changes.

#### 5.7.8 Teams (`notifications/webhook.py`, KGD-D9)

`TeamsChannel.send` reads `self._config.get("payload_format")`. Exactly `"adaptive_card"` sends:

```python
{
    "type": "message",
    "attachments": [{
        "contentType": "application/vnd.microsoft.card.adaptive",
        "contentUrl": None,
        "content": {
            "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
            "type": "AdaptiveCard",
            "version": "1.4",
            "body": [
                {"type": "TextBlock", "text": event.subject[:300], "weight": "Bolder",
                 "size": "Medium", "wrap": True},
                {"type": "FactSet", "facts": [{"title": label, "value": str(val)}, ...]},  # only when facts
                {"type": "TextBlock", "text": event.text[:4000], "wrap": True},          # only when text
            ],
        },
    }],
}
```

The facts are the same five (Severity, Risk, Verdict, Status, Entity) in the same order and with
the same empty-value rule as today. Any other value, or no value, sends today's MessageCard
unchanged (a test pins the dict byte for byte). The same `_post` (status code only in the
detail, never the URL). The module docstring names both formats.
`NotificationChannelConfig` docstring adds: "`teams` also takes `payload_format`
(`adaptive_card` for a Workflows webhook, `message_card` for the older format; absent means
`message_card`)."

Repair and bounds: `config` is a free dict today and stays one. There is no validator: a value
other than `adaptive_card` is read as the older format on every send. The Console writes only the
two values. Older servers ignore the key; older Consoles keep it when they edit the channel (they
spread `config`); v0.2.0 keeps it through a settings save (`config: dict[str, Any]` there too),
which the rollback lane scenario proves (11.1).

Text exposure (KGD-D26): the card's text and fact values are the same `text_safe` strings the
MessageCard carries. Teams renders a Markdown subset in a `TextBlock`, a `FactSet` value and a
MessageCard section alike, so a log-derived value such as an entity written as `[x](...)` can
show as a link in either format. That is today's exposure, not a new one; KGD records it as a
known limitation and a ROADMAP line (escape `[`, `]`, `(`, `)`, `*`, `_` in both formats in one
change, with the MessageCard pin updated deliberately).

### 5.8 What does not change

No route, no grant, no RBAC change, no audit action (viewing a guide, copying code and generating a
token write nothing; saving a key keeps its existing audited path: `source.*` rows,
`enrichment.secrets_updated`, the settings secret rows), no realtime frame, no KV namespace, no
Elasticsearch index, template or mapping, no SQL table, no `Preferences` key (`payload_format` is
inside an existing free channel `config`), no Demo data, no model call, no new npm or Python
dependency.

### 5.9 Console module (`webui/src/soc/key-guides/`, part 2)

| File | Contents |
|---|---|
| `types.ts` | 5.5 types |
| `lookup.ts` | `findGuide(surface, id, field?)` returning a `KeyGuideIndexEntry` or `null` (exact target first; for `enrichment`, an entry with `field: null` matches any field) and `guidesForConnector(manifest) => KeyGuideIndexEntry[]` (one per connection field with a guide, in field order). Imports `guide-index.gen.json` only |
| `KeyGuideTrigger.tsx` | The trigger and its expanding region; lazy-loads the panel |
| `KeyGuidePanel.tsx` | Default export; imports `guides.gen.json` |
| `GuideFigure.tsx` | The picture, its lightbox and its fallback |
| `SetupHelpText.tsx` | Renders `setup_help` per 5.7.3 |
| `ConnectorGuideList.tsx` | For Browse connectors (C1, rendered by SRC's `GuideSlot`): the connector's guides as labelled triggers, then, for every connector, `SetupHelpText` in a closed `<details>` **How to connect** (KGD-D7) |
| `GeneratedSecret.tsx` | The once-shown generated value with **Copy** |
| `token.ts` | `generateToken(): string`: `crypto.getRandomValues(new Uint8Array(32))`, base64url, no padding (43 characters) |
| `patterns.ts` | `applyPatterns(body, placeholder, patterns) => { body: string; applied: boolean }` |
| `index.ts` | Re-exports `KeyGuideTrigger`, `findGuide`, `ConnectorGuideList`, `SetupHelpText`, `GeneratedSecret`, `generateToken` |

Inline marks render through the existing `@/soc/whats-new/InlineText` (KGD-D25): KGD imports it
and adds no copy. Both of its importers are lazy, so it stays off the entry chunk (the first-paint
case in 10 checks the entry, not the module).

#### 5.9.1 `KeyGuideTrigger`

```ts
interface KeyGuideTriggerProps {
  surface: GuideSurface;
  id: string;
  field?: string;
  /**
   * Index patterns the Elasticsearch key guide may write into its code (KGD-D15), and whose they
   * are: the source's (default) or, on Settings, Secret keys, the deployment's.
   */
  patterns?: { values: string[]; of: 'source' | 'deployment' };
  /** Button text; default **Where do I find this?** (Browse connectors passes the guide title). */
  label?: string;
  /** Heading level of the guide title inside the panel; default 4. */
  headingLevel?: 3 | 4 | 5;
  className?: string;
}
```

* Returns `null` when `findGuide` finds nothing. Never needs a grant: it is help, shown wherever
  the field is shown, read-only and Demo included.
* A text button (the design system's link-styled `Button variant="link" size="sm"`, at least 24 px
  high) with a chevron that turns 180 degrees when open (CSS, 150 ms, none under reduced motion),
  `aria-expanded`, `aria-controls` naming the region.
* The region is a `div` with `role="region"` and `aria-label` set to the index entry's `title`
  (it exists before the chunk loads and when the chunk fails). It expands in place with a CSS
  grid-rows transition of 150 ms (none under reduced motion), never `motion`. It mounts the panel
  through `React.lazy(retryingLoader(() => import('./KeyGuidePanel')))`.
* **Closed means unreachable.** While closed the region carries `inert` (spread as
  `{ inert: '' }`, the React 18 form `NavSidebar.tsx` uses) and `aria-hidden="true"`, and once the
  150 ms collapse ends (at once under reduced motion, where there is no transition) also `hidden`.
  Opening removes `hidden` first, then `inert` and `aria-hidden`, then runs the transition. So no
  link or button inside a closed guide is focusable or announced.
* While the chunk loads: a frame of `min-height: 8rem` holding UIL's `LoadingState` with the label
  **Loading the steps** and UIL's CSS reveal (nothing for 200 ms), L1, L3, L5, L8.
* If the chunk fails: a small error boundary in `KeyGuideTrigger.tsx`, `GuideChunkBoundary` (the
  `chat/blocks/BlockBoundary.tsx` pattern: `getDerivedStateFromError` sets `failed`, no rethrow),
  wraps the `Suspense` and renders **The steps could not load. Reload the page to try again.** and
  the **Open in Help Center** link (built from the index entry, so it needs no chunk). The app's
  `soc/ErrorBoundary.tsx` is not used: it has no fallback prop and draws a page-level panel.
* Closing keeps the panel mounted (state kept) and unreachable as above; focus stays on the
  trigger.

#### 5.9.2 `KeyGuidePanel`

Layout inside a container (`@container/keyguide`, set on the panel root, so its queries measure
the content box), on the panel surface grammar (`surface-panel` class, 8 px grid, 16 px padding):

1. Title (heading at `headingLevel`), then muted **Checked on {D Mon YYYY} against
   {verified_against}.** (the date through `formatDay(`${verified_on}T12:00:00Z`, { zone: 'UTC' })`).
2. Warnings: one `Callout` of the warning tone holding each warning as a paragraph.
3. Steps: an `<ol>` of the steps' text (`InlineText`). A step with code shows a `<pre><code>`
   block (horizontal scroll, `tabIndex={0}`, `aria-label` **Code for step {n}**) and a **Copy**
   button (`aria-label` **Copy the code for step {n}**) that copies the shown body with
   `copyText` and toasts **Copied**. When patterns were applied, a muted line under the code:
   **Uses the index patterns this source reads.** (`of: 'source'`) or **Uses the index patterns
   this deployment reads.** (`of: 'deployment'`).
4. Pictures, the panel's content box at least 38rem (KGD-D14): one viewer under the list for the
   steps that have a figure. Each image is shown at its data width (640 for a drawing, 608 for a
   crop) or the viewer's width, whichever is smaller, never wider. Caption **Step {n}. {figure
   title}**, counter **Picture {i} of {k}**, buttons
   **Previous picture** and **Next picture** (disabled at the ends), **Enlarge**. The step items
   with a figure carry a small text button **See the picture** (`aria-label` **See the picture for
   step {n}**) that selects it in the viewer and scrolls the viewer into view (`block: 'nearest'`,
   no smooth scroll under reduced motion); focus stays on the pressed button. A visually hidden
   polite live region says **Picture {i} of {k}: step {n}** on every change. The first picture is
   `loading="eager"`, the rest `lazy`. Image `width` and `height` come from the data. Changing
   pictures cross-fades in 120 ms (none under reduced motion). Under a schematic picture, muted:
   **A drawing of where things are, not a screenshot.** Under a console crop: **From this
   Console.**
5. Pictures, content box under 38rem: no viewer; **See the picture** opens the lightbox directly.
6. Footer: each link as `<a target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">`
   with an external-link icon and the visually hidden **(opens in a new tab)**, text
   **{publisher}: {label}**; then **Open in Help Center** to
   `docsArticleUrl(guide.help, CONSOLE_RELEASE_IDENTITY.version)`; then **See also: {title}** for
   each `see` entry (a Help Center link too).

`GuideFigure`: `useTheme().isDark` picks `dark`, else `light`; `src` through
`docsAssetUrl(image.src, CONSOLE_RELEASE_IDENTITY.version)`. The lightbox is `ui/dialog`
(the `ReleaseFigure` pattern): `DialogTitle` the figure title, `DialogDescription` (visually
hidden) the alt, the image up to `min(96vw, 1440px)` by 75dvh, focus back to the opener on close.
An image that fails to load is replaced by the muted line **The picture is not available here. The
steps are complete without it.** and its **Enlarge** button is removed.

The panel never calls `/api`; it fetches only same-origin images under `/docs/`.

#### 5.9.3 `SetupHelpText`

`<SetupHelpText text={manifest.setup_help} />`: lines split on `\n`, trimmed, empty lines
dropped; `^\d+\.\s` lines grouped into one `<ol>` in order; other lines as `<p>`; a leading
`#{1,6}\s` stripped; inline marks through `InlineText`. Never `dangerouslySetInnerHTML`.

#### 5.9.4 Patterns (KGD-D15)

`applyPatterns(body, placeholder, patterns)`: the input list is first trimmed, emptied entries
dropped, entries starting with `-` dropped (an exclusion in a data view string means nothing in
role descriptors) and entries holding `:` dropped (a cross-cluster pattern needs
`remote_indices`, which the one request does not grant), then de-duplicated in order. When
`placeholder` is set, 1 to 20 entries remain, none is exactly `*` (a key on every index is never
written in; the placeholder shows instead), each is 1 to 255 characters matching `^[^"\\\s,]+$`,
and the body contains `["<placeholder>"]`, every occurrence of that token is replaced by
`JSON.stringify(entries)` (compact) and `applied` is true; otherwise the body is returned
unchanged with `applied` false.

The hosts pass, in order of preference:

* `ConnectionSection` (`of: 'source'`): the unique non-empty `pattern` of the draft's feeds whose
  role is not `ignore`; else, when the draft has no feeds, `draft.pattern` split on commas (the
  manifest default `all-logs-*` prefilled on a new source, so the Connect step, which comes before
  Choose data, shows the pattern the source reads unless Choose data changes it; the saved
  `data_view_pattern` on a saved source); else nothing.
* `KeysSection` (`of: 'deployment'`), for `es_api_key` only: the new optional prop `logPatterns`,
  which `settings-sections.ts` fills from `ctx.prefs.data_view_pattern`, split on commas.

G1 step 3 says the key must cover every pattern the source or deployment reads, including any
chosen later, so the text stays true whether or not a substitution happened.

#### 5.9.5 `GeneratedSecret` (F11)

In `FieldRow`, a `password` or secret `textarea` field with `generate === 'token'`, not disabled,
shows under the input a `Button variant="outline" size="sm"`: **Generate a token** for `token`,
**Generate a secret** for `shared_secret` (any other key: **Generate a token**). When a value is
already saved the label starts **Generate a new** (**Generate a new token**, **Generate a new
secret**). A click calls `generateToken()`, writes it with `setSecret(f.key, value)` and shows:

* label **Your new token** (or **Your new secret**), the value in a `<code>` block, **Copy**;
* **Copy it now and give it to the sender. After you save, it is never shown again.**;
* when a value was already saved, also **Saving replaces the saved one, so update the sender
  too.**;
* a polite live region: **A new token is ready. Copy it now.** (or secret).

The box disappears when the field's draft no longer equals the generated value, and on save. The
value is never logged, never put in the URL, storage or a toast.

### 5.10 Surfaces and placement

| Surface | File | Where the trigger goes | Target |
|---|---|---|---|
| Add a source, Connect or Configure; source page Configuration; setup wizard Data sources | `sections/fields.tsx` via `ConnectionSection.tsx` | Under the field's help line, before any example. The field spans both columns (KGD-D16) | `('source', manifest.source_type, f.key)` |
| Same, connectors with no ready guide on any connection field | `ConnectionSection.tsx` | A closed `<details>` **How to connect** with `SetupHelpText` at the end of the section | |
| Same, `read_support === 'not_yet'` | `ConnectionSection.tsx` | `<Callout intent="warning" title="Not read by this backend yet">` at the top of the section, body from 8.1 (the Callout has no info intent; `Alert variant="info"` fails the grammar guard) | |
| Settings, Secret keys | `pages/settings/keys.tsx` | In the row's content box (the Settings row cap, KGD-D14), under the field, for `es_api_key` (with `patterns` of the deployment, 5.9.4), `openai_api_key`, `anthropic_api_key`, `abuseipdb_api_key`, `virustotal_api_key` | `('secret', key)` |
| Setup wizard, AI step | `pages/wizard/RuntimeReviewSteps.tsx` | Under the OpenAI and Anthropic fields | `('secret', key)` |
| Enrichment provider sheet | `EnrichmentProvidersEditor.tsx` | In the Key section, under each key field. A provider with a guide (`findGuide('enrichment', name)` non-null) opens the sheet at `size="wide"` (46rem), every other provider at `default` as today, so the width never changes while the sheet is open. The **How to set up** list is hidden only when at least one rendered key field shows a trigger | `('enrichment', provider.name, field.key)` |
| Alerting and notifications, Teams channel card | `NotificationsEditor.tsx` | Directly under the secret field, spanning the card's content width (outside any two-column field grid) | `('notification', 'teams')` |
| Browse connectors card (Demo) | SRC's `browse/GuideSlot.tsx`, body owned by KGD (C1) | `ConnectorGuideList`: guides, then **How to connect** for every connector | |
| Single sign-on provider card (stretch) | `pages/Security.tsx` | Under **Client ID** for Microsoft and Google | `('sso', type, 'client_id')` |

`FieldRow` changes (KGD-D4), in every branch: no `ConnectorFieldHelp`; `help` as today; under it
one line holding `help_link` as a muted inline **Learn more** link (external, new tab, no
referrer, visually hidden **(opens in a new tab)**); when the field has no guide and has
`help_code`, a closed `<details>` **Show an example** with the code (`help_code_language` as the
code's label) and **Copy**, after that line; when the field has a guide, the trigger in the same
place instead of the example. Per branch:

* Generic text, password, textarea and select fields: the line and the disclosure follow the
  field's help paragraph.
* Number fields: `NumberField` loses its `labelAction` (the prop stays in `NumberField`'s API, the
  call stops passing it); it keeps `description={f.help}`, and the line and the disclosure follow
  the `NumberField` in a wrapper `div` with the same `space-y-1.5` rhythm.
* Switch fields: nothing next to the switch and its label any more; the line and the disclosure
  follow `{help}` under the switch row.

Fields with a guide set `data-guide-field="<key>"` on their wrapper (the screenshot pipeline's
anchor).

`ConnectionSection` changes: `READ_ONLY_KEY_HELP` and the disclosure deleted; the patterns of
5.9.4 passed to the Elasticsearch key trigger (`of: 'source'`); the read-support Callout; **How to
connect** under the rule above; the receiver **Address** block gets
`data-testid="ingest-address"`.

`KeysSection` changes: the optional prop `logPatterns?: string`; `settings-sections.ts` passes
`logPatterns: ctx.prefs.data_view_pattern` (one line, 4.2).

`EnrichmentProvidersEditor` changes: the sheet width rule above; `onSecretConfigured(name, key,
configured, keyPresent)` updates every provider whose `secret_fields` include `key` (their
`configured` flag; their `key_present` becomes `keyPresent` only for providers whose other
required keys are configured, which for the abuse.ch trio is every one), so saving the abuse.ch
key on one panel turns all three to **Key set**. The Key section gets
`data-testid="enrichment-provider-keys"`.

`NotificationsEditor` Teams changes: `CHANNEL_META.teams` `secretLabel` **Workflows webhook URL**,
`secretHelp` **The address a Teams Workflows webhook gives you. Stored write-only as a secret.**,
`note` **Microsoft retired the Office 365 connector webhooks in May 2026. Create a Workflows
webhook in Teams and paste its address here.** A **Message format** select (Teams only) with
**Adaptive Card (Workflows)** (`adaptive_card`) and **Message card (older format)**
(`message_card`); its help **Workflows webhooks accept both. Adaptive Card is the current format;
choose the older one only for a receiver that needs it.**; a channel whose config has no
`payload_format` shows **Message card (older format)**, which is what it sends. `addChannel('teams')`
writes `{ payload_format: 'adaptive_card' }`.

`RuntimeReviewSteps`: the key fields' container gets `data-testid="wizard-ai-keys"`.

---

## 6. The twelve non-negotiables

| # | How KGD holds it | Test |
|---|---|---|
| 1 | Every source guide asks for the least access: the one request grants `read` and `view_index_metadata` on the log patterns, `cluster: []`, and never writes in a bare `*`; Event Hubs Listen only; OpenSearch and Wazuh held; every guide names the superuser and `kibana_system` as never. The D9 key check stays the gate. No key request, help, example, description or setup text mints a `tlsoc` name (KGD-D24; the existing queue consumer defaults stay as accepted compatibility literals) | `test_key_guides.py::test_read_only_request_grants_read_only`, `::test_elastic_guide_code_equals_manifest_request`, `test_round21_kgd_manifests.py::test_no_connector_help_mints_compatibility_names`, `patterns.test.ts` |
| 2 | No new action; nothing a guide does is recorded or needs to be; key saves keep their audited paths | `KeyGuidePanel.test.tsx::makes no API request`; existing secret-route audit tests unchanged |
| 3 | No change to `decide()`, risk or routing. Fewer enrichment providers run without a key (the trio was answering without results since abuse.ch made the key mandatory); an unanswered abuse.ch lookup stays the same neutral result, only its `raw` mark changes; threat context fails open as before | `test_round21_enrichment_keys.py::test_trio_not_dispatched_without_key`, `::test_unanswered_lookup_is_marked_and_neutral`; the verdict-stability lane |
| 4 | No ingest change: the removed webhook `path` field was never read; the ingest route, dedup and cursors are untouched | `test_round21_kgd_manifests.py::test_webhook_ingest_ignores_a_stored_path` |
| 5 | Chat answers "where do I find my key" from the regenerated Help Center corpus through the one engine; no new chat path | `test_app_knowledge.py` after regeneration; `test_key_guides.py::test_guide_pages_are_in_the_knowledge_corpus` |
| 6 | No model call anywhere in KGD | `test_key_guides.py::test_generator_imports_only_stdlib` (AST of the generator) |
| 7 | Untouched | none |
| 8 | Enrichment caching unchanged: manifests change, and the abuse.ch `no_answer` result is cached like every `ok=True` result, as today's empty status was | existing `test_round3_wave2_enrichment.py` cache tests |
| 9 | Guide text is fixed, trusted copy, validated at generation (no markup, no raw URL, no hidden character) and rendered as text with two inline marks; `setup_help` and manifest help render as text; the only substituted value is the person's own patterns, checked and shown inside code, never executed; nothing log-derived enters a guide or a model. The Adaptive Card carries the same `text_safe` text as the MessageCard and has the same exposure: Teams renders a Markdown subset in both, so a log-derived entity can show as a link in either (KGD-D26, a known limitation, not a new path) | `test_build_key_guides.py::test_refuses_markup_and_urls`, the existing `whats-new/__tests__/InlineText.test.tsx`, `SetupHelpText.test.tsx`, `patterns.test.ts`, `test_notifications_teams.py::test_adaptive_card_uses_the_same_text` |
| 10 | Defaults: abuse.ch toggles stay on and now need a key (disclosed); new Teams channels use the Adaptive Card; existing channels unchanged | `test_round21_enrichment_keys.py::test_trio_key_gated_default_on`, `NotificationsEditor` test |
| 11 | Gates in section 15 every part | |
| 12 | Static files only: no storage, no index, table, KV or mapping, no dependency; the backend stays a read-only consumer; the frozen updater base `deploy/docker-compose.agnostic.yml` is not touched (KGD-D27); cold-deployable, and v0.2.0 reads what this release writes | `test_build_key_guides.py::test_generator_imports_only_stdlib`; `npm ls` unchanged; `check_version.py`; the rollback lane's KGD scenario |

---

## 7. Demo behaviour at $0

Guides are static: no request but same-origin images, no model call, nothing written. In the
seeded Demo the user sees:

* **Settings, Integrations, Enrichment**: URLhaus, ThreatFox and MalwareBazaar read **Needs key**
  (their switches stay on); every provider panel with a guide (VirusTotal, AbuseIPDB, URLhaus,
  ThreatFox, MalwareBazaar, GreyNoise) opens the sheet at its wide width and shows **Where do I
  find this?** in its Key section. At desktop width (1440 by 900) the guide shows its drawings
  and its Console crop in the viewer; at phone width (390 by 844) each step with a picture shows
  **See the picture**, which opens it (KGD-D14). The existing note **Keys are saved for real,
  also in Demo Mode, and stay after it ends.** stays.
* **Sources, Elasticsearch (ECS logs), Configuration** (read-only): **Where do I find this?** under
  **Elasticsearch URL** (Elastic Cloud endpoint) and **API key (read-only)** (read-only key, with
  the Demo source's feed patterns written into the code and **Uses the index patterns this source
  reads.**); pictures in the viewer at desktop width; no **Generate** buttons (read-only).
* **Browse connectors** (SRC, D17): each connector card lists its guides, then **How to connect**;
  OpenSearch and Wazuh show the cannot-read line.
* **Settings, Secret keys** and **Alerting and notifications**: the triggers of 5.10, pictures in
  the viewer at desktop width. On Secret keys the Elasticsearch key guide writes the deployment's
  pattern into the code and says **Uses the index patterns this deployment reads.**
* Add a source stays hidden in Demo Mode (unchanged).

Demo determinism: nothing in KGD reads Demo state except `readOnly`; the generated JSON is the same
in every run.

---

## 8. Copy

All copy follows British spelling, sentence case, plain words, no em or en dash, no "playbook",
the naming contract (`TLSOC_` only inside environment variable names) and the loading rules L1 to
L12. Vendor UI labels are written as the vendor shows them, in bold.

### 8.0 Rewritten `setup_help` (KGD-D7)

**E (Elasticsearch)**
```
1. **Elasticsearch URL**: the address of the Elasticsearch HTTP API, for example `https://elasticsearch:9200` on the deployment's network. For Elastic Cloud, the deployment's Elasticsearch endpoint, not its Cloud ID.
2. **API key (read-only)**: a key that can only read the log indices. Never use `kibana_system` or the `elastic` superuser. The guide **Create a read-only Elasticsearch API key** shows how to create one.
3. **CA certificate (PEM)**: paste the PEM text, or a path mounted into the backend, when the cluster uses a private CA.
4. Select **Test connection**. A key with more access than reading is refused.
```

**O (OpenSearch)**
```
1. This backend cannot read OpenSearch yet. You can save the source, and Test connection says that it reads Elasticsearch only.
2. **OpenSearch URL**: the address of the OpenSearch HTTP API; for Amazon OpenSearch Service, the domain endpoint.
3. **Credential (read-only)**: a user that can only read the log indices, never an administrator.
```

**W (Wazuh)**
```
1. This backend cannot read the Wazuh indexer yet. You can save the source, and Test connection says that it reads Elasticsearch only.
2. **Wazuh indexer URL**: the indexer's address, port 9200 by default, not the Wazuh dashboard.
3. **API key / token (read-only)**: a user that can only read `wazuh-alerts-*`, never an administrator.
4. The field mapping is filled in for Wazuh's alert fields, such as `data.srcip`, `agent.name`, `rule.id` and `rule.level`.
```

**K (Generic webhook)** (keeps "ingest" for the existing test)
```
1. Save the source to get its address: `POST /api/ingest/<source id>` on this Console's address.
2. Choose **Authentication**: `bearer` (the sender sends `Authorization: Bearer` and the token) or `hmac` (the sender signs the body with a shared secret). Use `none` only behind a trusted proxy.
3. Create the token or secret yourself, for example with **Generate a token** or **Generate a secret**, and save it with the source. It is never shown again.
4. Point the sender at the address. It can send JSON, NDJSON, CEF, LEEF, GELF or key=value bodies; the format is detected.
5. Open the source's **Test** tab to see the first delivery.
```

**H (Splunk HEC)**
```
1. Save the source to get its address: `POST /api/ingest/<source id>` on this Console's address. Splunk forwarders and the Fluent Bit `splunk` output post to `/services/collector` and cannot reach it, so use a sender whose full address you can set.
2. Choose **Authentication** `bearer`, create a long random token, for example with **Generate a token**, and save it with the source.
3. Point the sender at the address with the header `Authorization: Splunk` and the token, sending HEC event envelopes, one JSON object per line.
4. Open the source's **Test** tab to see the first delivery.
```

**S (Syslog)** (keeps "syslog" and "mounted certificate")
```
1. **Bind address** and **Port**: where this backend listens, `0.0.0.0:514` by default. Ports below 1024 need the `CAP_NET_BIND_SERVICE` capability; a high port such as `5514` avoids that.
2. **Protocol**: `udp` (simplest, can lose messages), `tcp` (reliable) or `tls` (encrypted TCP with a mounted certificate and private key).
3. **TLS certificate path** and **TLS private-key path**: for `tls`, mount the certificate and key into the backend read-only and enter their paths. Add a **Client CA path** and turn on **Require client certificate** when senders must present certificates.
4. Point devices and hosts at this address and port with syslog. RFC 5424 and RFC 3164 messages are both read.
5. UDP and TCP have no sign-in of their own, so limit who can reach the port on the network.
```

**F (Kafka)**
```
1. **Bootstrap servers**: the brokers as `host:port`, separated by commas.
2. **Security protocol**: `SASL_SSL` for most managed clusters. Then **SASL mechanism**, **SASL username** and **SASL password**. The password is stored write-only.
3. **Topic** and **Consumer group**: the topic to read and a stable group id. Offsets are committed after each message is processed; there is no exactly-once promise.
4. **Offset reset**: `latest` reads only new messages; `earliest` reads the topic from its start on the first connection.
5. This connector needs the `confluent-kafka` package in the backend image.
```

**3 (AWS S3)**
```
1. **AWS region**, **Bucket** and **Key prefix**: where the log objects are written.
2. Credentials: prefer the host's IAM role and leave the keys blank. Otherwise use an access key that can only read the bucket and prefix (`s3:GetObject` and `s3:ListBucket`). The secret key is stored write-only.
3. **Discovery mode**: `list` reads new objects in key order; `sqs-notification` reads S3 `ObjectCreated` events from a queue, so set its URL.
4. Files ending in `.gz` are decompressed; JSON, NDJSON, CEF and LEEF are read.
5. This connector needs the `boto3` package in the backend image.
```

### 8.1 Console strings (part 2)

| Where | Text |
|---|---|
| Trigger | **Where do I find this?** |
| Loading | **Loading the steps** |
| Chunk failed | **The steps could not load. Reload the page to try again.** |
| Stamp | **Checked on {D Mon YYYY} against {verified_against}.** |
| Code | **Copy**, toast **Copied**, `aria-label` **Copy the code for step {n}**, **Code for step {n}** |
| Patterns applied | **Uses the index patterns this source reads.**; on Secret keys **Uses the index patterns this deployment reads.** |
| Viewer | **Step {n}. {title}**, **Picture {i} of {k}**, **Previous picture**, **Next picture**, **Enlarge**, live **Picture {i} of {k}: step {n}** |
| Step button | **See the picture**, `aria-label` **See the picture for step {n}** |
| Under a drawing | **A drawing of where things are, not a screenshot.** |
| Under a crop | **From this Console.** |
| Missing image | **The picture is not available here. The steps are complete without it.** |
| Footer | **{publisher}: {label}** with **(opens in a new tab)**, **Open in Help Center**, **See also: {title}** |
| Field example | **Show an example**, **Learn more** |
| Setup text | **How to connect** |
| Not read yet, OpenSearch | **This backend cannot read OpenSearch yet. You can save the source, but Test connection will say that it reads Elasticsearch only.** |
| Not read yet, Wazuh | **This backend cannot read the Wazuh indexer yet. You can save the source, but Test connection will say that it reads Elasticsearch only.** |
| Generate | **Generate a token**, **Generate a secret**, **Generate a new token**, **Generate a new secret**, **Your new token**, **Your new secret**, **Copy it now and give it to the sender. After you save, it is never shown again.**, **Saving replaces the saved one, so update the sender too.**, live **A new token is ready. Copy it now.** / **A new secret is ready. Copy it now.** |
| Secret keys help (`keys.tsx`) | `es_api_key` **Read-only key for the deployment's own log indices.**; `openai_api_key` **Default runtime for GPT-5.6 Luna completion roles and embeddings.** (unchanged); `abuseipdb_api_key` **IP reputation. The same key as on its enrichment panel.**; `virustotal_api_key` **File, URL and IP reputation. The same key as on its enrichment panel.** |
| Teams | 5.10 |

The Browse connectors list (C1) uses each guide's title as the trigger label. The guide region's
`aria-label` is the guide's title too (5.9.1).

Every setup step, setup text line and guide step in 8.0 to 8.2 names Console labels exactly as the
manifests and pages show them (checked on `dfbcd6bf`: **CA certificate (PEM)**, **Security
protocol**, **SASL mechanism**, **SASL username**, **SASL password**, **Bearer token**, **HMAC
shared secret**, **Authentication**, **Connection string**, **Event Hub name**, **Elasticsearch
read-only API key**); `test_round21_kgd_manifests.py::test_setup_text_names_real_labels` checks
every `**...**` in the connector setup text against its manifest's field labels or a short list of
page words (**Test**, **Test connection**, **Address**, **Generate a token**, **Generate a
secret**, the guide titles).

### 8.2 Guides

Each guide below is the TOML content. `verified_on` is 2026-12-22 for every guide unless stated.
"Console crop" marks the step that gains a console figure in part 2 (its alt is given; the step
text does not change, KGD-D13).

#### G1 `elasticsearch-read-key` (sources, order 10, ready)

* title: Create a read-only Elasticsearch API key
* verified_against: Kibana 8.19 and the Elastic API key documentation
* applies_to: `source/elasticsearch/es_api_key`, `secret/es_api_key` (the text below is true on
  both surfaces; the Console writes the source's or the deployment's patterns into the code,
  KGD-D15)
* warnings: "Kibana shows the key only once. Copy it before you close the page." / "Never use the
  elastic superuser, kibana_system or a key with more than read access. Agentic SOC refuses a key
  that can write, delete or manage the log indices when you save a source."
* links: Elastic documentation: Elasticsearch API keys
  (`https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys`); Elastic API
  reference: Create an API key
  (`https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-security-create-api-key`)
* steps:
  1. "Sign in to Kibana as a user who may create API keys and can read the log indices. A key never
     has more access than the user who creates it."
  2. "Open **API keys** (1): it is under **Stack Management** in the main menu, or type API keys in
     the search. Then select **Create API key** (2)." Frame `open`.
  3. "Name the key `agentic-soc-read` (1) and keep the type **User API key**. Turn on the option
     that sets the key's privileges yourself (2); in Kibana 8 it is **Control security
     privileges**. Paste these role descriptors (3). `names` lists the index patterns the key may
     read. It must cover every pattern the source or the deployment reads; if you choose other
     patterns later, create a key that covers them." Frame `form`. Code (json, patterns
     `all-logs-*`):
     ```
     {
       "agentic_soc_read": {
         "cluster": [],
         "indices": [
           {
             "names": ["all-logs-*"],
             "privileges": ["read", "view_index_metadata"]
           }
         ]
       }
     }
     ```
  4. "Select **Create API key**, then copy the **Encoded** value (1). Agentic SOC sends it as
     `Authorization: ApiKey` followed by that value." Frame `copy`.
  5. "Without the Kibana form, run this request in **Dev Tools** and copy `encoded` from the
     answer." Code (json, patterns `all-logs-*`): exactly `READ_ONLY_KEY_REQUEST`.
  6. "Paste the value into the read-only key field: **API key (read-only)** on a source, or
     **Elasticsearch read-only API key** in **Settings**, **Secret keys**. On a source, select
     **Test connection**: its identity and privileges checks confirm that the key can read and
     nothing more." Console crop `guide-elastic-connect`, alt "The Connection section of Add a
     source in this Console: the Elasticsearch URL field and below it the API key (read-only)
     field, each with Where do I find this? under it."
* frames:
  * `open`: title "Step 2: open API keys"; alt "A drawing of Kibana's Stack Management menu with
    API keys highlighted (1) and the Create API key button at the top of the API keys page (2).";
    path Kibana / Stack Management / API keys; menu Ingest, Data, Alerts and Insights, Security,
    API keys (hot, `keys`), Roles, Users; heading API keys; rows: note "Your keys are listed here.";
    button `create` "Create API key" primary; callouts 1 `keys`, 2 `create`.
  * `form`: title "Step 3: name the key and limit it to reading"; alt "A drawing of the Create API
    key form: the name agentic-soc-read (1), the switch that sets the key's privileges turned on
    (2) and role descriptors that allow read and view_index_metadata on all-logs-* (3)."; path
    Kibana / Stack Management / API keys / Create API key; heading Create API key; rows: field
    `name` Name = agentic-soc-read; select Type = User API key; toggle `privileges` "Control
    security privileges" on; code `descriptors` (4 lines, the longest 56 characters, inside the
    60 limit of a frame without a menu: `{ "agentic_soc_read": {`, `  "cluster": [],`,
    `  "indices": [{ "names": ["all-logs-*"],`,
    `    "privileges": ["read", "view_index_metadata"] }] } }`); button "Create API key" primary
    right; callouts 1 `name`, 2 `privileges`, 3 `descriptors`.
  * `copy`: title "Step 4: copy the Encoded value"; alt "A drawing of the new key: the Encoded
    format chosen and the key's value with a Copy button (1), under a note that the key is shown
    only once."; path Kibana / Stack Management / API keys; heading Copy your key; rows: note "This
    is the only time the key is shown."; select Format = Encoded; field `value` API key =
    dGhpcyBpcyBhbiBleGFtcGxlIGtleQ==; button Copy; callouts 1 `value`.

#### G2 `elastic-cloud-endpoint` (sources, order 20, ready)

* title: Find your Elastic Cloud endpoint
* verified_against: Elastic Cloud Hosted and the Elastic connection details documentation
* applies_to: `source/elasticsearch/es_url`
* warnings: "Paste the Elasticsearch endpoint, not the Cloud ID. The Cloud ID is for Beats and
  Logstash."
* see: `elasticsearch-read-key`
* links: Elastic documentation: Find your connection details
  (`https://www.elastic.co/docs/solutions/search/search-connection-details`); Elastic
  documentation: API key types (`https://www.elastic.co/docs/deploy-manage/api-keys`)
* steps:
  1. "In the Elastic Cloud console, open your deployment and select **Manage**. Under
     **Application endpoints**, copy the **Elasticsearch** endpoint (1). In Kibana, **Help** then
     **Connection details** shows the same endpoint." Frame `endpoint`.
  2. "Paste it into **Elasticsearch URL**. A hosted deployment uses a public certificate, so leave
     **CA certificate (PEM)** empty." Console crop `guide-elastic-connect` (alt as G1 step 6).
  3. "Create the key in the deployment's Kibana with the guide Create a read-only Elasticsearch
     API key. Do not use the API key that **Connection details** offers: it gets your own
     privileges, and Agentic SOC refuses a key with more than read access."
  4. "Do not use an Elastic Cloud API key from the organisation settings. It manages your Cloud
     organisation and cannot read a deployment's data."
* frames: `endpoint`: title "Step 1: copy the Elasticsearch endpoint"; alt "A drawing of a
  deployment's Manage page in the Elastic Cloud console: under Application endpoints, the
  Elasticsearch endpoint with a Copy button (1)."; path Elastic Cloud / Deployments /
  my-deployment / Manage; heading Application endpoints; rows: field Kibana =
  https://my-deployment.kb.example.com; field `es` Elasticsearch =
  https://my-deployment.es.example.com; button Copy; note "A Cloud ID is not an endpoint.";
  callouts 1 `es`.

#### G3 `receiver-token` (sources, order 30, ready)

* title: Create a token for a webhook source
* verified_against: Agentic SOC 0.2.2 and the Fluent Bit and Vector HTTP output documentation
* applies_to: `source/webhook/token`
* warnings: "Agentic SOC never shows a saved token again. Copy it for the sender before you save."
* links: Fluent Bit documentation: HTTP output
  (`https://docs.fluentbit.io/manual/pipeline/outputs/http`); Vector documentation: HTTP sink
  (`https://vector.dev/docs/reference/configuration/sinks/http/`)
* steps:
  1. "No vendor issues this token: you create it. Select **Generate a token** under **Bearer
     token**, or run `openssl rand -base64 32`."
  2. "Set **Authentication** to `bearer`, copy the token for the sender and save the source."
  3. "Copy the **Address** the saved source shows. It is this Console's address followed by
     `/api/ingest/` and the source ID." Console crop `guide-webhook-address`, alt "A saved Generic
     Webhook source's Connection section in this Console: the Address, ending in
     /api/ingest/edr-webhook, with its Copy button."
  4. "Point the sender at that address with the header `Authorization: Bearer` followed by the
     token. For Fluent Bit, use its `http` output:" Code (yaml):
     ```
     pipeline:
       outputs:
         - name: http
           match: '*'
           host: soc.example.com
           port: 443
           uri: /api/ingest/edr-webhook
           tls: on
           format: json
           header:
             - Authorization Bearer YOUR_TOKEN
     ```
  5. "For Vector, use the `http` sink with `uri` set to the address, `encoding.codec` set to
     `json`, and `auth.strategy` set to `bearer` with the token."
  6. "Open the source's **Test** tab. The receiver checks show the first delivery."

#### G4 `hec-token` (sources, order 40, ready)

* title: Create a token for a Splunk HEC source
* verified_against: Agentic SOC 0.2.2
* applies_to: `source/hec/token`
* warnings: "Agentic SOC does not serve /services/collector. Splunk forwarders and the Fluent Bit
  splunk output add that path, so they cannot send here. Use a sender whose full address you can
  set."
* links: none
* steps:
  1. "No vendor issues this token: you create it. Select **Generate a token** under **HEC
     token**, or run `openssl rand -base64 32`."
  2. "Set **Authentication** to `bearer`, copy the token for the sender and save the source."
  3. "Copy the **Address** the saved source shows. It is this Console's address followed by
     `/api/ingest/` and the source ID."
  4. "Point a sender whose full address you can set at that address, with the header
     `Authorization: Splunk` followed by the token. Send HEC event envelopes, one JSON object per
     line:" Code (http):
     ```
     POST https://soc.example.com/api/ingest/splunk-hec
     Authorization: Splunk YOUR_TOKEN
     Content-Type: application/json

     {"event": {"message": "Synthetic check"}, "time": 1766400000, "host": "web-01"}
     ```
  5. "Open the source's **Test** tab to see the first delivery."

#### G5 `event-hubs-connection` (sources, order 50, ready)

* title: Get an Azure Event Hubs connection string
* verified_against: the Microsoft Learn page on Event Hubs connection strings
* applies_to: `source/azure_event_hub/connection_string`
* warnings: "Use a policy with Listen only. Never use the namespace's RootManageSharedAccessKey,
  which can manage every event hub in the namespace."
* links: Microsoft Learn: Get an Event Hubs connection string
  (`https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-get-connection-string`)
* steps:
  1. "In the Azure portal, open the Event Hubs namespace, select **Event Hubs** under
     **Entities** and open the event hub Agentic SOC should read."
  2. "Select **Shared access policies** (1) under **Settings** and add a policy (2) with
     **Listen** (3) only. An event hub has no policy until you add one." Frame `policy`.
  3. "Select the policy and copy **Connection string-primary key** (1). It ends with
     `EntityPath=` and the event hub's name." Frame `copy`.
  4. "Paste it into **Connection string**, and the event hub's name into **Event Hub name**. Both
     name the same event hub." Console crop `guide-eventhub-connect`, alt "The Connect step of Add
     a source for Azure Event Hubs in this Console: the Connection string field with Where do I
     find this? under it, then the Event Hub name field."
* frames:
  * `policy`: title "Step 2: add a Listen-only policy"; alt "A drawing of an event hub's page in
    the Azure portal: Shared access policies selected in the menu (1), the Add button (2) and a
    new policy with only Listen ticked (3)."; path Azure portal / Event Hubs namespace / Event
    Hubs / security-logs; menu Overview, Consumer groups, Shared access policies (hot,
    `policies`), Properties; heading Shared access policies; rows: button `add` "Add" primary;
    field Policy name = agentic-soc-listen; toggle `listen` "Listen" on; note "Manage and Send
    stay off."; callouts 1 `policies`, 2 `add`, 3 `listen`.
  * `copy`: title "Step 3: copy the connection string"; alt "A drawing of the policy's keys: the
    Connection string-primary key field with a Copy button (1), its value ending in
    EntityPath=security-logs."; path Azure portal / Event Hubs / security-logs /
    agentic-soc-listen (62 characters joined, inside the 80 limit); heading agentic-soc-listen;
    rows: field Primary key = `********` (printable ASCII, the code rules refuse bullet
    characters); field `cs` Connection string-primary key =
    `Endpoint=sb://...;EntityPath=security-logs`; button Copy; callouts 1 `cs`.

#### G6 `virustotal-key` (administration, order 10, ready)

* title: Find your VirusTotal API key
* verified_against: the VirusTotal API documentation
* applies_to: `enrichment/virustotal`, `secret/virustotal_api_key`
* warnings: "The free public API allows 4 lookups a minute and 500 a day and must not be used in
  commercial products or services. Check VirusTotal's terms before using the free key at work."
* links: VirusTotal documentation: Public vs Premium API
  (`https://docs.virustotal.com/reference/public-vs-premium-api`); VirusTotal documentation: API
  overview (`https://docs.virustotal.com/reference/overview`)
* steps:
  1. "Sign in to VirusTotal, open your profile menu and select **API key** (1). The page is
     `virustotal.com/gui/my-apikey`. Copy the key (2)." Frame `apikey`.
  2. "Paste it into **VirusTotal API key** on the VirusTotal enrichment panel and select
     **Save**." Console crop `guide-enrichment-virustotal`, alt "The VirusTotal enrichment panel
     in this Console: the Key section with the VirusTotal API key field and its Save button."
  3. "A key saved in the Console lasts until the backend restarts. To keep it, set
     `TLSOC_VIRUSTOTAL_API_KEY` in the deployment's `.env` file; until then, the Console installs no update."
* frames: `apikey`: title "Step 1: open API key and copy it"; alt "A drawing of the VirusTotal
  profile menu with API key highlighted (1) and the API key page showing the key with a Copy
  button (2)."; path VirusTotal / API key; menu Profile, Settings, API key (hot, `key`), Sign out;
  heading API key; rows: field `value` API key = 0123456789abcdef0123456789abcdef (an obvious
  placeholder); button `copy` Copy; callouts 1 `key`, 2 `copy`.

#### G7 `abuseipdb-key` (administration, order 20, ready)

* title: Create an AbuseIPDB API key
* verified_against: the AbuseIPDB API documentation
* applies_to: `enrichment/abuseipdb`, `secret/abuseipdb_api_key`
* links: AbuseIPDB documentation: API documentation (`https://docs.abuseipdb.com/`)
* steps:
  1. "Create a free AbuseIPDB account and open **API keys** (1), at
     `abuseipdb.com/account/api/keys`. Create a key (2) and copy it." Frame `keys`.
  2. "Paste it into **AbuseIPDB API key** on the AbuseIPDB enrichment panel and select **Save**.
     The free plan allows 1,000 checks a day, reset at midnight UTC." Console crop
     `guide-enrichment-abuseipdb`, alt "The AbuseIPDB enrichment panel in this Console: the Key
     section with the AbuseIPDB API key field and its Save button."
  3. "A key saved in the Console lasts until the backend restarts. To keep it, set
     `TLSOC_ABUSEIPDB_API_KEY` in the deployment's `.env` file; until then, the Console installs no update."
* frames: `keys`: title "Step 1: create a key"; alt "A drawing of the AbuseIPDB account page with
  API keys highlighted in its menu (1) and a button that creates a key (2)."; path AbuseIPDB /
  Account / API keys; menu Account, API keys (hot, `keys`), Plans; heading API keys; rows: note
  "Keys are sent as the Key header."; button `create` "Create key" primary; callouts 1 `keys`, 2
  `create`.

#### G8 `abusech-auth-key` (administration, order 30, ready)

* title: Create an abuse.ch Auth-Key
* verified_against: the abuse.ch authentication notice and the ThreatFox API page
* applies_to: `enrichment/urlhaus`, `enrichment/threatfox`, `enrichment/malwarebazaar`
* warnings: "Since 30 June 2025 abuse.ch requires an Auth-Key. Without one, URLhaus, ThreatFox and
  MalwareBazaar do not run."
* links: abuse.ch: Community First (`https://abuse.ch/blog/community-first/`); abuse.ch
  documentation: ThreatFox API (`https://threatfox.abuse.ch/api/`)
* steps:
  1. "Sign in at `auth.abuse.ch` with an X, LinkedIn, Google or GitHub account."
  2. "Connect a second sign-in method as a backup and select **Save profile** (1). Then, in the
     **Optional** section, create your personal Auth-Key (2) and copy it." Frame `profile`.
  3. "Paste it into **abuse.ch Auth-Key** on the URLhaus, ThreatFox or MalwareBazaar enrichment
     panel and select **Save**. One key serves all three." Console crop
     `guide-enrichment-urlhaus`, alt "The URLhaus enrichment panel in this Console: the Key
     section with the abuse.ch Auth-Key field and its Save button."
  4. "To check the key, look up a domain you have not looked up recently in **Try a lookup** on
     the Enrichment page (results are cached). If URLhaus shows `no_answer`, abuse.ch did not
     answer, most often because the key is wrong."
  5. "A key saved in the Console lasts until the backend restarts. To keep it, set
     `TLSOC_ABUSECH_AUTH_KEY` in the deployment's `.env` file; until then, the Console installs no update."
* frames: `profile`: title "Step 2: save your profile and create the key"; alt "A drawing of the
  abuse.ch profile page: the Save profile button (1) and, under Optional, the control that
  creates your Auth-Key (2)."; path abuse.ch / Authentication portal / Profile; heading Your
  profile; rows: note "Connected sign-in methods: 2"; button `save` "Save profile" primary; note
  "Optional"; button `key` "Generate Auth-Key"; callouts 1 `save`, 2 `key`. (verify at capture:
  the button label)

#### G9 `greynoise-key` (administration, order 40, ready)

* title: Find your GreyNoise Community API key
* verified_against: the GreyNoise documentation
* applies_to: `enrichment/greynoise`
* links: GreyNoise documentation: Using the Community API
  (`https://docs.greynoise.io/docs/using-the-greynoise-community-api`)
* steps:
  1. "Create a free GreyNoise account and open `viz.greynoise.io/account/api-key`. Select **View
     API Key** (1) and copy the key (2)." Frame `apikey`.
  2. "Paste it into **GreyNoise API key** on the GreyNoise enrichment panel, select **Save** and
     turn the provider on. It stays off until you turn it on." Console crop
     `guide-enrichment-greynoise`, alt "The GreyNoise Community enrichment panel in this Console:
     the Key section with the GreyNoise API key field and its Save button."
  3. "Free accounts get a small weekly allowance of lookups; the GreyNoise page shows the current
     figure. Results are cached, which makes the allowance go further."
  4. "A key saved in the Console lasts until the backend restarts. To keep it, set
     `TLSOC_GREYNOISE_API_KEY` in the deployment's `.env` file; until then, the Console installs no update."
* frames: `apikey`: title "Step 1: show and copy the key"; alt "A drawing of the GreyNoise account
  page: the View API Key button (1) and the key with a Copy button (2)."; path GreyNoise /
  Account / API key; heading API key; rows: button `view` "View API Key"; field `value` API key =
  0123456789abcdef0123456789abcdef; button `copy` Copy; callouts 1 `view`, 2 `copy`.

#### G10 `openai-key` (administration, order 50, ready)

* title: Create an OpenAI API key
* verified_against: the OpenAI help article on API key permissions
* applies_to: `secret/openai_api_key`
* warnings: "Copy the key when it is shown. If you lose it, create a new one."
* links: OpenAI help: Assign API key permissions
  (`https://help.openai.com/en/articles/8867743-assign-api-key-permissions`)
* steps:
  1. "In the OpenAI API platform, choose the project the key belongs to and open **API keys**
     (1). Select **Create new secret key** (2)." Frame `keys`.
  2. "Name the key. If your policy asks for least privilege, choose **Restricted** (1) and allow
     what Agentic SOC uses: model requests and embeddings, plus files and batches if you turn on
     batch pricing." Frame `create`. (verify at capture: the permission names)
  3. "Copy the key and paste it into **OpenAI API key** in the setup wizard's AI step, or in
     **Settings**, **Secret keys**." Console crop `guide-ai-keys`, alt "The AI step of the setup
     wizard in this Console: the OpenAI API key and Anthropic API key fields, each with Where do I
     find this? under it."
  4. "A key saved in the Console lasts until the backend restarts. To keep it, set
     `TLSOC_OPENAI_API_KEY` in the deployment's `.env` file; until then, the Console installs no update."
* frames:
  * `keys`: title "Step 1: open API keys"; alt "A drawing of the OpenAI API platform with a
    project's API keys page highlighted (1) and the Create new secret key button (2)."; path
    OpenAI platform / Project / API keys; menu General, Members, API keys (hot, `keys`), Limits;
    heading API keys; rows: button `create` "Create new secret key" primary; callouts 1 `keys`, 2
    `create`.
  * `create`: title "Step 2: name the key and limit it"; alt "A drawing of the Create new secret
    key dialog: a name, and Restricted chosen under Permissions (1)."; path OpenAI platform /
    Project / API keys / Create new secret key; heading Create new secret key; rows: field Name =
    agentic-soc; select `perm` Permissions = Restricted; button Create secret key primary right;
    callouts 1 `perm`.

#### G11 `anthropic-key` (administration, order 60, ready)

* title: Create an Anthropic API key
* verified_against: the Claude API documentation on getting an API key
* applies_to: `secret/anthropic_api_key`
* warnings: "The Claude Console shows the full key only once." / "An Admin API key cannot call
  Claude. Create a Developer API key."
* links: Anthropic documentation: Get your Claude API key
  (`https://platform.claude.com/docs/en/get-api-key`)
* steps:
  1. "Sign in to the Claude Console and open **API keys** (1), at
     `platform.claude.com/keys/api-keys`. Select **Create key** (2); if the dialog first offers
     other ways to connect, choose **Somewhere else**." Frame `keys`.
  2. "Name the key and choose when it expires; you cannot change that later. Keep yourself as the
     linked account, or choose a service account if you are an organisation admin."
  3. "Copy the key and paste it into **Anthropic API key** in the setup wizard's AI step, or in
     **Settings**, **Secret keys**." Console crop `guide-ai-keys` (alt as G10 step 3).
  4. "A key saved in the Console lasts until the backend restarts. To keep it, set
     `TLSOC_ANTHROPIC_API_KEY` in the deployment's `.env` file; until then, the Console installs no update."
* frames: `keys`: title "Step 1: open API keys"; alt "A drawing of the Claude Console with API keys
  highlighted in its menu (1) and the Create key button (2)."; path Claude Console / API keys;
  menu Workspaces, API keys (hot, `keys`), Usage, Billing; heading API keys; rows: note "A key is
  shown in full only once."; button `create` "Create key" primary; callouts 1 `keys`, 2 `create`.

#### G12 `teams-workflow` (administration, order 70, ready)

* title: Create a Teams Workflows webhook
* verified_against: the Microsoft Learn page on incoming webhooks with Workflows
* applies_to: `notification/teams`
* warnings: "Microsoft retired the Office 365 connector webhooks in May 2026. An address from the
  older Incoming Webhook connector no longer delivers." / "A workflow belongs to the person who
  created it. Add a co-owner so alerts keep arriving if that person leaves."
* links: Microsoft Learn: Create an Incoming Webhook
  (`https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook`)
* steps:
  1. "In Teams, go to the channel that should receive alerts, select **More options** (1) next to
     it, then **Workflows** (2)." Frame `channel`.
  2. "Choose the template **Send webhook alerts to a channel** (1), check its settings and select
     **Save**." Frame `template`.
  3. "Copy the webhook link the workflow shows and paste it into **Workflows webhook URL** on the
     Teams channel here. Keep **Message format** on **Adaptive Card (Workflows)**."
  4. "Select **Send test** to check that an alert arrives."
* frames:
  * `channel`: title "Step 1: open Workflows from the channel"; alt "A drawing of a Teams channel
    list: the More options button next to a channel (1) and its menu with Workflows (2)."; path
    Teams / Security team / alerts; menu Channel notifications, Pin, Workflows (hot, `wf`), Manage
    channel; heading alerts; rows: button `more` "More options"; callouts 1 `more`, 2 `wf`.
  * `template`: title "Step 2: choose the webhook alert template"; alt "A drawing of the Workflows
    templates in Teams with the Send webhook alerts to a channel template marked (1) and a Save
    button."; path Teams / Workflows / Templates; no menu; heading Choose a template; rows:
    button `t` "Send webhook alerts to a channel"; note "The workflow creates a link that accepts
    alerts."; button "Save" primary right; callouts 1 `t`.

#### Held guides (validated, not rendered)

* `opensearch-read-user` (sources, held): applies_to `source/opensearch/es_api_key`; steps from
  KEYGUIDE section 9 "P2, held. OpenSearch", written to the plain-text rules; links
  `https://docs.opensearch.org/latest/security/access-control/users-roles/` and
  `https://docs.opensearch.org/latest/security/access-control/default-action-groups/`; no frames.
* `wazuh-read-user` (sources, held): applies_to `source/wazuh/es_api_key`; steps from KEYGUIDE
  "P2, held. Wazuh indexer" (verify at capture); link
  `https://documentation.wazuh.com/current/user-manual/wazuh-indexer/security.html`; no frames.

#### Stretch S1 `entra-sso` and S2 `google-sso` (administration, orders 80 and 90)

Written in part 2 only if the stretch runs, from KEYGUIDE section 9 "P2. Microsoft Entra ID SSO"
and "P2. Google SSO", targets `sso/microsoft/client_id` and `sso/google/client_id`, one drawing
each at most, one console crop `guide-sso-callback` of the provider card's Callback URL. Warnings:
S1 "Copy the secret's Value, not its Secret ID. Microsoft never shows the value again."; S2
"Google shows a new client's secret only when you create it."

---

## 9. Accessibility

* Keyboard: the trigger, every **Copy**, **See the picture**, **Previous picture**, **Next
  picture**, **Enlarge**, links and the lightbox close are buttons or links in reading order; the
  code blocks are focusable for horizontal scroll. No keyboard trap; Escape closes the lightbox
  only.
* Focus: opening or closing a guide keeps focus on the trigger; picture buttons keep focus where
  they are; the lightbox returns focus to its opener; **Generate** keeps focus on the button. A
  closed guide is `inert`, `aria-hidden` and, after its collapse, `hidden` (5.9.1), so Tab never
  enters it (WCAG 2.4.3, 2.4.7).
* Screen readers: `aria-expanded` and `aria-controls` on the trigger; the region has
  `role="region"` and an `aria-label` from the index entry's title, present before the chunk loads
  and after it fails; steps are an ordered list; the polite live region announces picture changes
  and a generated value; every image has the alt from the data; each SVG has `<title>` and
  `<desc>`; external links say they open in a new tab.
* Callout numbers in a drawing are named in the step text as `(n)`; colour is never the only cue.
* Reduced motion: no chevron turn, no expand transition, no cross-fade, no smooth scroll.
* Forced colours: Console chrome uses tokens that map to system colours; the pictures are images
  and keep their own colours (both palettes pass their own contrast bars); the selected picture is
  named in text (**Picture {i} of {k}**), never by colour.
* Zoom to 400 %: the panel reflows to one column, pictures fall back to **See the picture** under
  38rem, code scrolls inside its block, no horizontal page scroll.
* Phone width (390 px): the same fallback; touch targets at least 24 px.
* Text size in pictures: 12 px is the smallest drawn size; at the 38rem threshold (608 px) a
  640 px drawing renders it at 11.4 px. A Console crop is captured 608 CSS px wide and never shown
  wider, so in the viewer the Console's 12 px help text shows at 12 px; in the What's new dialog
  (592 px) its 14 px body text renders at 13.6 px (REL-D32 holds).
* axe: 0 violations with a guide open on every surface in 5.10, both themes.

---

## 10. Performance

* Entry chunk: 0 B (PLAN 5.5 ledger). `bundle-first-paint.test.ts` gains: **the key guides stay
  off first paint (Round 21, KGD)**: the entry contains neither `Where do I find this?` nor
  `Checked on`; a chunk named `KeyGuidePanel-*.js` exists, is never statically imported by the
  entry and never modulepreloaded, and is under 60,000 B minified.
* Host chunks grow by the trigger, lookup and index: at most 4,000 B minified in total across them.
* The panel chunk with its data: at most 16 KB gzip.
* Help Center: guide images at most 4 MiB in total (generator cap), under 2 MB expected: 30 SVG
  files (15 drawings in two themes: G1 3, G2 1, G5 2, G6 1, G7 1, G8 1, G9 1, G10 2, G11 1, G12 2)
  and 16 WebP files (8 crop pairs, without the stretch).
* CLS: opening a guide is user-initiated; images carry width and height; the loading frame holds
  8rem; the first-load CLS of every touched page stays within UIL's 0.05 budget (measured with
  the Round 19 and 20 scripts on a production build, pages: Sources source page Configuration,
  Settings Integrations Enrichment, Settings Secret keys, Settings Alerting and notifications).
  The wide provider sheet is chosen before the sheet opens, so its width never changes while it is
  open.
* Backend: no new call. Generator under 5 seconds on the CI runner.

---

## 11. Tests

### 11.1 Backend (pytest, offline lane)

`backend/tests/test_key_guides.py` (loads `scripts/build_key_guides.py` with
`importlib.util.spec_from_file_location`):

* `test_every_ready_guide_targets_a_real_field` (5.1 target table against the connector registry,
  the provider registry, `Secrets`, `NotificationChannelConfig`, the SSO types).
* `test_no_target_has_two_ready_guides`.
* `test_held_guides_target_unreadable_connectors_only`.
* `test_elastic_guide_code_equals_manifest_request` (G1 step 5 body equals
  `READ_ONLY_KEY_REQUEST` equals the manifest's `help_code`; G1 step 3 parses to the request's
  `role_descriptors`).
* `test_read_only_request_grants_read_only` (`cluster == []`; every privilege in
  `{"read", "view_index_metadata"}`; the name is `agentic-soc-read`; `names` equals
  `[ElasticConnector.manifest()'s data_view_pattern default]`, so the shown request reads a
  default source).
* `test_guide_data_passes_the_portability_guard` (C6: `docs/guides/keys/*.toml` is in B8's
  `CONTENT_SETS` as `strict`, and B8's rules pass on it).
* `test_enrichment_guides_link_the_providers_vendor` (each enrichment guide has a link on the host
  of the provider's `docs_url` or secret `help_link`, or on the vendor's documentation host in
  5.2).
* `test_guide_pages_are_in_the_knowledge_corpus` (both generated pages appear in
  `app/knowledge/manifest.json`).
* `test_generator_imports_only_stdlib`.

`backend/tests/test_round21_kgd_manifests.py`:

* `test_authfield_generate_defaults_empty_back_compat`.
* `test_manifest_read_support_default_and_unreadable_types` (OpenSearch and Wazuh `not_yet`, every
  other registered connector `supported`; `GET /api/connectors` returns it).
* `test_no_connector_help_mints_compatibility_names` (no `tlsoc` in any case in any registered
  manifest's `description`, `setup_help` or field `help` and `help_code`, outside `TLSOC_` names;
  `default` and `placeholder` values are out of its scope, KGD-D24; a second case pins the
  accepted literals, so a new default minting `tlsoc` fails: the only `tlsoc` defaults are
  Kafka and Redis Streams `group_id`/`group` `tlsoc-agentic-triage`, MQTT `client_id`
  `tlsoc-agentic-triage` and Redis Streams `consumer` `tlsoc-1`).
* `test_setup_help_is_plain_numbered_text` (every registered manifest: each line `N. `, no `#`
  heading, no em or en dash, no `non-negotiable`, no `#1`-style reference).
* `test_setup_text_names_real_labels` (8.1: every `**...**` in a connector's setup text is one of
  its manifest's field labels or a listed page word).
* `test_elastic_pattern_help_names_no_compatibility_index` (the `data_view_pattern` help example
  is `logs-*,all-logs-*`).
* `test_webhook_has_no_path_field`, `test_webhook_ingest_ignores_a_stored_path` (a source saved
  with `config.path = "/webhook"` still ingests at `/api/ingest/<id>`).
* `test_receiver_secrets_offer_generation` (webhook `token` and `shared_secret`, HEC `token`).
* `test_hec_copy_names_the_real_address` (description and setup text name `/api/ingest/` and
  `/services/collector`; HEC token `help_code` says `Splunk`; webhook token says `Bearer`; no
  "with no change" in the class docstring).

Updated `backend/tests/test_ingest_customization.py`: the Elastic test asserts `help_code ==
READ_ONLY_KEY_REQUEST` and the new `help_link`; the curated setup text test keeps its three
assertions.

`backend/tests/test_round21_enrichment_keys.py`:

* `test_trio_key_gated_default_on` (manifests: `keyless` false, one secret `abusech_auth_key`,
  `default_enabled` true, mirrors `EnrichmentConfig`).
* `test_trio_not_dispatched_without_key`, `test_trio_dispatched_with_key` (`for_indicator` for
  domain, URL and hash).
* `test_one_key_marks_all_three_present` (POST `/api/enrichment/providers/urlhaus/secrets`
  `{"secrets": {"abusech_auth_key": "k"}}`, then GET `/api/enrichment/providers`: all three
  `key_present`; the audit row names the key and never its value).
* `test_virustotal_states_the_licence` (quotes the term, says to check the terms, never "needs a
  Premium key") and `test_abuseipdb_links_the_keys_page`.
* `test_unanswered_lookup_is_marked_and_neutral` (each of the three lookups with
  `http_json_soft` returning `None`, as for a 401: `ok` true, `score` 0, `malicious` false,
  `error` none, `raw == {"query_status": "no_answer"}`; an answered `no_results` keeps its own
  status).
* `test_greynoise_setup_states_its_own_default` (no sentence claims every keyed provider is off).
* `test_guides_say_updates_wait_for_env` (every enrichment and AI guide's last step, and every
  changed provider's last setup step, names its `TLSOC_` variable and says the Console installs no
  update until it is there).

Updated `backend/tests/test_round3_wave2_enrichment.py`: the trio moves from the keyless default-on
group to a key-gated default-on group with AbuseIPDB and VirusTotal; the routing test passes
`abusech_auth_key` before expecting MalwareBazaar and ThreatFox for a hash; the domain dispatch
test passes the key.

`backend/tests/test_notifications_teams.py`:

* `test_absent_payload_format_sends_the_message_card_unchanged` (dict pinned to today's).
* `test_message_card_value_sends_the_message_card`, `test_unknown_value_falls_back`.
* `test_adaptive_card_shape` (attachment content type, version 1.4, facts order, empty values
  dropped, subject 300 and text 4,000 cuts).
* `test_adaptive_card_uses_the_same_text` (subject and text equal the MessageCard's).
* `test_detail_never_carries_the_url` (both formats).

Rollback lane (owned, part 1; `scripts/rollback_lane.py` and `scripts/test_rollback_lane.py`).
Round 21 KGD adds, unconditionally, after RBT's scenario: in step 1, N saves a Teams channel whose
`config` holds `payload_format: "adaptive_card"` through `PUT /api/settings` (the channel's
address is left unset, so nothing is sent); in step 2, N-1 (v0.2.0) boots healthy, reads the
settings, and its graceful stop rewrites the preferences; in step 3, N reads the channel back with
`payload_format` still `adaptive_card` (`config` is a free dict in v0.2.0). The lane has no
network, so it proves the round trip, not delivery; delivery of both formats is pinned by
`test_notifications_teams.py`. `test_rollback_lane.py` gains a unit case for the planted channel's
shape. The module docstring gains the Round 21 KGD paragraph.

### 11.2 Scripts (`python scripts/test_build_key_guides.py`, unittest, docs lane)

`test_renders_deterministically` (two renders, identical bytes); `test_check_passes_on_the_tree`;
`test_check_finds_a_stale_svg`; `test_refuses_unknown_keys`; `test_refuses_bad_ids`;
`test_refuses_markup_and_urls` (`<`, a scheme, `www.`, a Markdown link, `**` unbalanced);
`test_refuses_dashes_and_hidden_characters`; `test_refuses_compatibility_names_outside_env_vars`;
`test_refuses_link_hosts_and_shapes` (http, user info, port, query, unknown host);
`test_refuses_code_limits` (length, lines, columns, non-ASCII, tab, a credential-shaped line);
`test_callouts_must_be_named_in_step_text` (missing, extra, and `(n)` without a figure);
`test_refuses_frame_limits` (height, rows, overlapping callouts, a callout outside the frame, two
hot items); `test_refuses_size_caps` (SVG, per guide, total); `test_palette_contrast_bars`
(a failing palette names the pair); `test_svg_contains_no_active_content`;
`test_age_warning_uses_today` (stderr warning at 181 days with `--today`, exit 0);
`test_held_guides_are_not_rendered`; `test_patterns_placeholder_must_appear`;
`test_alt_rules`; `test_console_figure_needs_a_manifest_pair` (part 2, with the `[608, 380]` box);
`test_text_estimate` (the factors of 5.3, rounding up, and a frame refused when a 48-character
value meets a 368 px content width with a long label); `test_frame_limits_at_640` (crumbs over
80 joined, a 23-character menu label, a 49-character code line with a menu, a 41-character
button label, each refused); `test_callout_positions` (gutter x 622 for full-width rows and
right-aligned buttons, estimated edge plus 29 for left buttons and toggles, x 202 in a menu);
`test_check_finds_an_unused_console_webp`; `test_pages_have_one_h1_and_relative_see_links`
(same-page `#id`, other page `../<folder>/keys.md#id`).

`scripts/test_build_docs_bundle.py` gains `test_guides_exclusion_is_anchored`: it reads the
`exclude_docs` block of `mkdocs.yml`, compiles it with `pathspec.gitignore.GitIgnoreSpec` (the
library MkDocs itself uses, installed with `docs/requirements.txt` in the docs lane where this
test runs), and asserts that `guides/keys/g.toml` matches while `assets/guides/g/open-light.svg`
and `assets/guides/console/x.webp` do not. `scripts/build_docs_bundle.py`'s bundle check gains
the reverse of its leak check: when `docs/assets/guides/` holds files, the built bundle must hold
each of them at `<line>/assets/guides/<same path>`, and a missing one is named. It runs in the
docs lane's "Build and revalidate" step and in `npm run docs:check`, so from part 1 the SVGs and
from part 2 the console WebPs are proven to ship; `test_build_docs_bundle.py` covers the check
with a two-file fixture.

### 11.3 Vitest (part 2)

`webui/src/soc/key-guides/__tests__/`:

* `lookup.test.ts`: exact target; enrichment `field: null` matches any field; unknown returns
  null; `guidesForConnector` order; the index has an entry for every 5.10 host target.
* `guides-data.test.ts`: both JSON files parse into the types; every index guide exists; every
  image `src` starts `assets/guides/`; `help` paths start `sources/keys/#` or
  `administration/keys/#`.
* No new `InlineText` test: the existing `whats-new/__tests__/InlineText.test.tsx` covers the
  component KGD reuses (KGD-D25); `SetupHelpText.test.tsx` covers its use in guide text.
* `SetupHelpText.test.tsx`: numbered lines into one ordered list; a heading line stripped; a
  Markdown link, `<script>`, `<b>` and an unbalanced `**` shown as text.
* `patterns.test.ts`: substitution and `applied`; refusal of quotes, backslashes, spaces, commas,
  more than 20 patterns, empty input; no placeholder in the body; `-logs-debug*` and
  `remote:logs-*` dropped; a list holding `*` leaves the placeholder (`applied` false);
  duplicates collapse; `all-logs-*` alone applies (the new-source case).
* `token.test.ts`: 43 characters, base64url alphabet, two calls differ, uses
  `crypto.getRandomValues`.
* `KeyGuideTrigger.test.tsx`: nothing without a guide; `aria-expanded` toggles; focus stays on the
  trigger; the region's `aria-label` is the index title before the chunk loads; the loading frame
  and label; the chunk-failure line with the Help Center link (a rejected import inside
  `GuideChunkBoundary`); **closed guides are unreachable**: open a guide, close it, then Tab from
  the trigger lands on the next control after the guide, and the region carries `inert` and
  `aria-hidden`, and `hidden` after the collapse (at once with reduced motion).
* `KeyGuidePanel.test.tsx`: steps, stamp text for 2026-12-22, warnings, **Copy** with toast
  **Copied**, both patterns lines (`source` and `deployment`), viewer buttons and live text, the
  viewer at a 38rem content box and the fallback just under it, images never wider than their data
  width, the dark image in the dark theme, the image fallback line, the narrow fallback opening
  the dialog, link attributes, the Help Center href
  `/docs/0.2/sources/keys/#elasticsearch-read-key`, `makes no API request` (fetch spy sees no
  `/api`).
* `GeneratedSecret.test.tsx`: labels for token and secret, the replace sentence when saved, the
  box disappears when the field changes, the value never reaches a toast.

Host tests:

* `sources/sections/__tests__/keyguides.test.tsx`: Elasticsearch shows triggers under URL and key,
  both full width, no **How to create a read-only key** and no `tlsoc` in the DOM; **a new
  Elasticsearch draft on the Connect step** (no feeds, `draft.pattern` the manifest default) shows
  `["all-logs-*"]` in the key guide's code with **Uses the index patterns this source reads.**; a
  draft with feeds shows the feed patterns; a draft whose pattern is `*` shows the placeholder and
  no patterns line; read-only mode shows triggers and no Generate; OpenSearch shows the
  cannot-read line, no key guide and **How to connect**; Event Hubs shows the trigger under
  Connection string; the webhook token offers **Generate a token** and the shared secret
  **Generate a secret**.
* `sources/sections/__tests__/sections.test.tsx` updated: no help popovers in any branch;
  **Learn more** and **Show an example** with **Copy** under a text field, under a number field
  (and no `labelAction`) and under a switch's help (nothing beside the switch).
* `sources/browse/__tests__/GuideSlot.test.tsx`: Elasticsearch lists two guides by title, then
  **How to connect**; Generic Webhook lists its guide and **How to connect**; Syslog shows only
  **How to connect**.
* `components/__tests__/HelpTip.test.tsx`: unchanged (`ConnectorFieldHelp` had no test).
* `components/__tests__/EnrichmentProvidersEditor.test.tsx`: a provider with a guide opens the
  sheet at the wide size and one without at the default; the guide in the Key section replaces
  **How to set up**; a provider whose key field shows no trigger keeps **How to set up**; saving
  the abuse.ch key on URLhaus turns ThreatFox and MalwareBazaar to **Key set**.
* `pages/settings/__tests__/keys.composition.test.tsx`: triggers under the five rows; the
  Elasticsearch key guide's code holds the deployment's pattern from `logPatterns` with **Uses the
  index patterns this deployment reads.**
* `pages/__tests__/Wizard.lazy-steps.round15.test.tsx` or a new `RuntimeReviewSteps.keyguides.test.tsx`:
  triggers under OpenAI and Anthropic.
* `soc/__tests__/notifications.test.tsx`: Teams copy, the select, a new Teams channel writes
  `payload_format: 'adaptive_card'`, an old one shows the older format.
* `soc/__tests__/bundle-first-paint.test.ts`: the case in 10.
* Guards: the console grammar guards (UIL's four new rules included), spelling and relative-time
  guards pass with no new allow-file entry.

### 11.4 Compatibility

* Older Console, new server: unknown manifest fields ignored; the trio's new key field renders in
  the existing sheet (generic `secret_fields`); `payload_format` preserved on edit.
* New Console, older server: no `generate` means no Generate button; no `read_support` means
  supported; Markdown `setup_help` renders as text with headings stripped; the abuse.ch guide shows
  only where a key field exists (none on an older server), so no trigger renders and the old
  **How to set up** steps stay (the hide rule needs a rendered trigger, 5.10).
* Covered by `keyguides.test.tsx::older server manifests` and
  `EnrichmentProvidersEditor.test.tsx::older server keyless trio`.

---

## 12. Fresh-scene capture list (part 2)

`OUT_PREFIXES` gains `docs/assets/guides/console/`. Every target is a light and dark pair,
`scene: "fresh"`, `viewport: "desktop"`, `motion: false`, `annotate: []`, `allow: []`,
`crop: { "selector": <anchor>, "box": [608, 380], "top": 16 }`, `used_by` the generated page.
The box is 16:10, inside the pipeline's 752 by 470 limit, and renders the Console's 14 px body
text at 13.6 px in the 592 px What's new dialog (REL-D32); it equals the narrowest viewer
(KGD-D14), so a crop shows at 1:1 in a guide. Anchored 16 px left of its element, it stays inside
the 46rem provider sheet: the Key section starts 24 px inside the sheet, so the box runs from 8 px
to 616 px of the sheet's 736 px and never takes in the scrim or the page behind it.

The fresh steps form a tree in `scripts/screenshots/steps.json` (`fresh.sign-in-code` and
`fresh.health-degraded` both follow `fresh.after-launch`; `fresh.hunts-enable` follows
`fresh.health-degraded`). The new steps chain from **`fresh.hunts-enable`**, in this order:
`fresh.eventhub-connect`, `fresh.enrichment-virustotal`, `fresh.enrichment-abuseipdb`,
`fresh.enrichment-urlhaus`, `fresh.enrichment-greynoise`, then `fresh.webhook-saved` last, the
only step that saves anything. No existing target changes; run with `take.py --scene fresh --only
<ids>`. The two pairs on existing steps (`fresh.connect`, `fresh.ai-runtime`) are new targets on
those steps and change none of their existing targets.

| Pair id | Step (new unless named) | Anchor | Used by |
|---|---|---|---|
| `guide-elastic-connect` | `fresh.connect` (existing) | `[data-guide-field="es_url"]` | G1, G2 |
| `guide-ai-keys` | `fresh.ai-runtime` (existing) | `[data-testid="wizard-ai-keys"]` | G10, G11 |
| `guide-webhook-address` | `fresh.webhook-saved`: Sources, Add a source, Generic Webhook named "EDR webhook" with id `edr-webhook`, Authentication `bearer`, **Generate a token**, save, open the source's Configuration tab | `[data-testid="ingest-address"]` | G3 |
| `guide-eventhub-connect` | `fresh.eventhub-connect`: Add a source, Azure Event Hubs, Connect step; closed without saving | `[data-guide-field="connection_string"]` | G5 |
| `guide-enrichment-virustotal` | `fresh.enrichment-virustotal`: Settings, Integrations, Enrichment, VirusTotal panel | `[data-testid="enrichment-provider-keys"]` | G6 |
| `guide-enrichment-abuseipdb` | `fresh.enrichment-abuseipdb` | same | G7 |
| `guide-enrichment-urlhaus` | `fresh.enrichment-urlhaus` | same | G8 |
| `guide-enrichment-greynoise` | `fresh.enrichment-greynoise` | same | G9 |
| `guide-sso-callback` (stretch) | `fresh.sso-microsoft`: Settings, Single sign-on, add Microsoft, not saved | the Callback URL row | S1, S2 |

Each crop passes the pipeline's privacy scan, its 250,000 B cap and its luminance check.
`fresh.webhook-saved` leaves a saved Generic Webhook source named "EDR webhook" in the fresh
scene: nothing captured before it changes, but any step REC (or a later package) chains after it
sees that source in the Sources list, the source count and the Health page. The hand-off note
tells REC so, and REC chains its own fresh steps from `fresh.hunts-enable` (or another step
before `fresh.webhook-saved`) where the extra source would be wrong.

---

## 13. Visibility check in the Demo

`docs/research/2026-12-round21/kgd/check-guides.mjs` (Playwright, run by hand against a running
seeded Demo whose Console address is the script's first argument; never in CI; reads only):

1. Sign in with the seeded account given on the command line; both themes; 1440 x 900 and 390 x
   844.
2. Settings, Integrations, Enrichment, VirusTotal: the sheet opens at the wide width; open
   **Where do I find this?**; at 1440 x 900 expect the steps, the stamp, the viewer with a loaded
   picture (`naturalWidth > 0`) shown no wider than its data width, and the crop as the last
   picture; axe 0 on the open panel. Close the guide and press Tab from its trigger: focus moves
   past the closed guide.
3. The same on URLhaus (also expect **Needs key** on the three abuse.ch rows before any key, and
   **How to set up** hidden while the guide's trigger shows).
4. Sources, Elasticsearch (ECS logs), Configuration: both triggers; the viewer at 1440 x 900; the
   code shows the Demo source's feed patterns and **Uses the index patterns this source
   reads.**; no Generate button.
5. Settings, Secret keys: the Elasticsearch and OpenAI triggers; the viewer at 1440 x 900; the
   Elasticsearch key code shows the deployment's pattern and **Uses the index patterns this
   deployment reads.**
6. Browse connectors (after C1): Elasticsearch lists two guides then **How to connect**;
   OpenSearch shows the cannot-read line; Generic Webhook lists its guide then **How to
   connect**.
7. Repeat steps 2 and 4 with every `/docs/` request answered 404 by the browser: the steps are
   complete, each picture shows **The picture is not available here. The steps are complete
   without it.**, no console error.
8. Phone width (390 x 844), steps 2 and 4 again: no viewer; each step with a picture shows **See
   the picture**, which opens the dialog with a loaded picture; Escape returns focus to the
   button.

Output: a short report with each check's result, kept in the as-built note.

---

## 14. Docs and records handed on

Part 1 edits (owned): `docs/sources/http-syslog.md` (HEC section: the real address, the
`Splunk` header, why `/services/collector` senders cannot reach it, a link to the new guide; the
example host becomes `soc.example.com`); `docs/sources/pull.md` (OpenSearch and Wazuh cannot be
read yet; their key guides wait); `docs/intelligence/enrichment.md` (abuse.ch needs a free
Auth-Key; the trio shows **Needs key** until it is saved; one key serves all three; a link to
Where to find other keys); `docs/administration/notifications.md` (Teams: Workflows webhooks, the
Message format choice, the retired connector); `docs/ENVIRONMENT.md` lines on the abuse.ch trio and
`TLSOC_ABUSECH_AUTH_KEY`; `docs/TROUBLESHOOTING.md` (abuse.ch lookups need the key; a Teams
connector address stops delivering; an abuse.ch lookup showing `no_answer` usually means a wrong
key; updates from the Console wait for keys saved only in the Console); `docs/USAGE.md`
enrichment paragraph; `DEPLOY.md` lines 171 to 172; `.env.example` lines 124 and 142 (the key is
required for the trio); `SECURITY.md` (the abuse.ch trio defaults on and runs once its free
Auth-Key is set; the other keyless providers stay as written); `deploy/docker-compose.tlsoc.yml`
(the same correction in its comment). `deploy/docker-compose.agnostic.yml` keeps its stale
"keyless" comment because it is the frozen updater base (KGD-D27); the records say so.

Part 2 edits (owned): `INSTALL.md` line 558, `docs/getting-started/first-run.md` line 225,
`docs/sources/pull.md` line 26 and `docs/sources/event-logs-by-push.md` line 113 (the disclosure
becomes **Where do I find this?**); console map and knowledge regenerated.

For REC (text handed in the as-built note):

* CHANGELOG `[Unreleased]`: Added: key guides under every credential field of the source flow and
  on the enrichment, AI key and Teams surfaces, with drawings, our own Console pictures, official
  links and a checked-on date; two Help Center pages; **Generate a token** for webhook and HEC
  sources. Changed: abuse.ch URLhaus, ThreatFox and MalwareBazaar need a free Auth-Key (abuse.ch
  has required one since 30 June 2025) and show Needs key until it is saved; new Teams channels
  send an Adaptive Card to a Workflows webhook; the Elasticsearch key request is one request
  named `agentic-soc-read`; connector setup text is plain steps; OpenSearch and Wazuh say they
  cannot be read yet. Removed: the unused webhook URL path field. Fixed: the HEC connector no
  longer claims stock HEC senders work unchanged. Contracts: `AuthField.generate`,
  `ConnectorManifest.read_support`, Teams `payload_format`.
* What's new highlight: kind `new`, area `platform`, title **Where do I find this?**, summary
  "Step-by-step guides under each key and address field show where to create it, with drawings
  of the vendor's screen and pictures of this Console.", screenshot pair
  `docs/assets/releases/0.2.2/key-guide-{light,dark}.webp` of the Elasticsearch key guide open on
  the Demo source's Configuration tab (REC captures it). A second highlight, kind `improved`,
  area `intelligence`: **abuse.ch needs a key**, "URLhaus, ThreatFox and MalwareBazaar now ask for
  the free abuse.ch Auth-Key, which abuse.ch requires, and show Needs key until it is saved."
* Known limitations (0.2.2): pictures are drawings, not vendor screenshots; vendor screens change
  and each guide shows when it was checked; OpenSearch and Wazuh guides wait for their read path;
  no HEC-compatible `/services/collector` address; Console-saved keys last until the backend
  restarts, and while one differs from `.env` the Console installs no update; an abuse.ch lookup
  that gets no answer (a wrong or revoked key, an outage) is a neutral result marked `no_answer`
  and is cached like any result, so a fixed key shows on new lookups first; Teams renders a
  Markdown subset in both message formats, so a log-derived value can show as a link (as before
  this release); the frozen updater base's compose file still calls the abuse.ch trio keyless in
  a comment; the queue consumer defaults keep their compatibility names; pictures in a guide show
  inline from a 38rem panel, behind **See the picture** below it (phones, narrow windows); the
  Teams older format stays selectable until a tenant check; guides were not checked with a screen
  reader in the sandbox if that remains true.
* ROADMAP: HEC alias path; guides for Kafka, AWS, Google Cloud and the other queues; vendor
  screenshots in the Help Center only after legal review; the link checker in a scheduled job
  with egress; a versioned migration of the queue consumer defaults `tlsoc-agentic-triage` and
  `tlsoc-1` (Kafka and Redis Streams group, MQTT client id, Redis Streams consumer) that keeps
  committed offsets; escaping Markdown (`[`, `]`, `(`, `)`, `*`, `_`) in Teams fact values and
  text for both formats; the frozen compose comment with the next updater base version.
* The CHANGELOG `Changed` entry above also says: the Elasticsearch key request names the default
  pattern `all-logs-*` and the Console writes the source's own patterns in.
* AGENTS.md layout lines: `docs/guides/keys/`, `scripts/build_key_guides.py` (and its test and the
  link checker), `webui/src/soc/key-guides/**`, the two generated pages, `AuthField.generate`,
  `ConnectorManifest.read_support`, Teams `payload_format`, the docs lane step.
* `docs/development/design-system.md`: the key guide component and its rules (text first,
  pictures supplementary, no vendor artwork); `docs/development/ui-standard.md`: the field help
  grammar of KGD-D4.
* Journal entry per part (format in AGENTS.md), returned in the hand-off note.

---

## 15. Build parts and gates

### Part 1 (backend, scripts, docs)

1. `base.py` contracts; `types.ts`; `npm run gen:types`.
2. Manifests (5.7.2 to 5.7.7), the abuse.ch `no_answer` mark, and their tests;
   `READ_ONLY_KEY_REQUEST` after rebasing on FIX.
3. Teams `payload_format` and tests; the rollback lane scenario (rebased on RBT's) and its unit
   case; run the lane.
4. Guide data G1 to G12 (no console figures yet), held guides, the generator, its test runner,
   the link checker; generate; nav, the anchored `exclude_docs` line, `NON_BUNDLED_DOC_DIRS`, the
   bundle image check, the docs lane step (`python scripts/test_build_key_guides.py` and `python
   scripts/build_key_guides.py --check`), `DOCS_GENERATED_CHECKS`; `backend/tests/test_key_guides.py`;
   the B8 `CONTENT_SETS` line (C6).
5. Docs and records of section 14 part 1 (`SECURITY.md`, the `config.py` comments, the
   `docker-compose.tlsoc.yml` comment included); `scripts/build_app_knowledge.py` regenerated.
6. Run `scripts/check_guide_links.py` by hand where egress allows; record its result.

Gates: `pytest -q` green with the count (proxy and AWS variables unset); ruff fatal clean (CI pin)
over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts`; the verdict
stability lane; the rollback lane; `npm run check:types` without drift; `npm run build`;
`npm run test:strict`; `npm run lint`; `npm run gates`; `docs:check`; `scripts/check_docs.py`;
`build_app_knowledge.py --check`; `check_version.py`; `build_release_notes.py --check`;
`build_hunt_usecases.py --check`; `build_key_guides.py --check`; `test_build_key_guides.py`;
`test_build_docs_bundle.py`; the CI contract. Hand-off note `KGD/HANDOFF-part2.md` (what part 2
needs: the JSON shapes, the anchors, the crop list) and a Journal entry.

### Part 2 (Console; after UIL; rebased on SRC part 2)

1. `key-guides/**` and its tests.
2. `fields.tsx`, `ConnectionSection.tsx`, `HelpTip.tsx`; host tests.
3. Enrichment editor (wide sheet, the hide rule, the shared key fix), Secret keys and the
   `settings-sections.ts` prop line, wizard AI step, Teams card; their tests.
4. C1: the body of SRC's `browse/GuideSlot.tsx` and its test (SRC part 2 has merged).
5. Screenshot steps and targets; capture; TOML console figures; regenerate.
6. `bundle-first-paint` case; docs of section 14 part 2; console map and knowledge.
7. Demo visibility check (13); axe and the reduced-motion check on the touched pages in both
   themes; CLS on a production build; stamped entry recorded (must equal the pre-part figure).
8. Stretch S1 and S2 only if every gate above is green.

Gates: all of part 1's, plus the Demo check report. Hand-off note `KGD/AS-BUILT.md` with the
records text of section 14, the measurements, the link check result, the note for REC on the
fresh scene's extra webhook source (12) and a Journal entry.

---

## 16. If the user answers question 2 or 3 otherwise

### If the user answers that vendor screenshots may ship

Still never in the Console (Microsoft's terms forbid screenshots in a product's own interface).
For the Help Center only, after a legal review per vendor: a third figure kind `vendor`
(`{ vendor_shot, alt, licence }`), refused by the validator until then, captured by a local-only
`vendor` scene of the screenshot pipeline that never runs in CI, one licence note per image shown
under it, the vendor's own required credit line (for Microsoft, "Used with permission from
Microsoft."), never cropped where the vendor forbids it. Planned as a ROADMAP item; no part of this
round changes.

### If the user answers that vendor logos may ship

No change to KGD: logos are SRC's marks. Drawings keep text-only product names.

### If the user answers option B for question 3 (one native pull connector this round)

KGD adds one guide for that connector's credential (a Splunk token with a read-only role, a
Microsoft Sentinel app registration with Log Analytics Reader, or a CrowdStrike API client with
read scopes), written to this schema, `status = "held"` until the connector's Test connection
passes in CI, then `ready`. If the connector merges before KGD part 2, part 2 adds it; otherwise
INT or REC does. The link host list gains the vendor's documentation host by a reviewed edit.

Questions 1 and 4 do not affect KGD.

---

## 17. Open points for the critic

1. Whether the Help Center should also link each guide from the support matrix page (not
   specified; one line per connector would help discovery).
2. Whether the setup wizard's Data sources step needs a page-level "Where are my keys?" link to
   `sources/keys/` in addition to the per-field triggers.
3. The OpenAI restricted permission names (G10 step 2) need a capture-time check; if they cannot be
   confirmed, step 2 drops the permission list and keeps "choose **Restricted** if your policy
   asks for least privilege".

The critique left these three open; they stay open for the orchestrator. Point 3 already has its
fallback in G10.

---

## 18. Critique resolutions

Each item of `KGD/CRITIQUE.md` was checked again in the code at `dfbcd6bf` (section 2.1, "Checked
again after the critique"). All 24 hold; none is rejected outright. Two are accepted with a
different fix from the one the critic suggested, and the reason is given.

1. **Accepted.** The entry is `/guides/`, anchored, with a comment saying why (KGD-D1, 5.6).
   Checked with the docs environment: `guides/` matches `assets/guides/**`, `/guides/` does not.
   `test_build_docs_bundle.py::test_guides_exclusion_is_anchored` pins it, and the bundle check now
   requires every file under `docs/assets/guides/` in the built bundle (11.2).
2. **Accepted, with a different placeholder.** The chain is now feeds (role not `ignore`), then
   `draft.pattern` on a new or saved source, then nothing; Secret keys passes the deployment's
   `data_view_pattern` through a new `logPatterns` prop (5.9.4, 5.10). Unlike the critic's
   suggestion, the constant's placeholder becomes `all-logs-*`, not `logs-*`: it is the default of
   both the connector and the deployment, so the request is right even where nothing is
   substituted (the Help Center, an older Console showing `help_code`). G1 step 3 says the key must
   cover every pattern the source or deployment reads, including later ones (KGD-D5, KGD-D15,
   correction 11; `keyguides.test.tsx` covers the Connect step).
3. **Accepted, both halves.** Drawings are 640 px wide and the viewer threshold is 38rem (608 px),
   where 12 px text renders at 11.4 px; a provider with a guide opens the enrichment sheet at
   `wide` (46rem), chosen before it opens; crops use the `[608, 380]` box, which stays inside the
   sheet. Settings rows (about 40rem after the panel's padding) now show the viewer. Sections 7,
   9 and 13 say where the viewer shows and where **See the picture** does (KGD-D14, 5.3, 12).
4. **Accepted.** C1 adopts SRC's `GuideSlot.tsx` seam (KGD owns its body, no edit in SRC's card
   files); C2 drops SRC's `draft.ts` predicate in favour of `read_support`; new C6 gives FIX's B8
   guard the right path (`docs/guides/keys/*.toml`, strict) and says KGD part 1 adds the line; 4.1
   records that the `elastic.py` edit is part 1, so FIX SPEC 14.3 and its file table are corrected
   at sign-off.
5. **Accepted.** KGD rewrites the `data_view_pattern` help example (`logs-*,all-logs-*`) inside
   its `manifest()` edit; the non-negotiable #1 row and the test cover key requests, help,
   examples, descriptions and setup text only; the queue consumer defaults are accepted
   compatibility literals, pinned by a second test case, with a ROADMAP line for a versioned
   migration (KGD-D24, 11.1, 14).
6. **Accepted.** A closed guide carries `inert` (the React 18 spread `NavSidebar.tsx` uses) and
   `aria-hidden`, then `hidden` after its collapse (at once under reduced motion); the region's
   `aria-label` is the index entry's title, present before load and after a failure;
   `KeyGuideTrigger.test.tsx` tabs past a closed guide (5.9.1, 9, 11.3).
7. **Accepted.** G1 keeps the Secret keys target and its text is now true on both surfaces: step
   3 speaks of the source or the deployment, step 6 names both fields and limits Test connection
   to a source, and the too-powerful warning says "when you save a source". Secret keys passes
   the deployment's pattern (item 2).
8. **Accepted.** The three lookups mark an unanswered call `raw={"query_status": "no_answer"}`
   and stay a neutral `ok=True` result, so the legacy reputation path is unchanged (#3); G8 and
   the setup steps gain a check through **Try a lookup**, allowing for the cache (#8); the
   limitation is recorded (KGD-D8, 5.7.7, 11.1, 14).
9. **Accepted.** GreyNoise step 3 reads "GreyNoise is off by default. Turn it on after you save
   the key." and a test refuses the general claim.
10. **Accepted.** Part 1 owns `SECURITY.md`, the `config.py` comments, the `abusech.py` docstring
    and the `docker-compose.tlsoc.yml` comment; `docker-compose.agnostic.yml` is never edited
    (KGD-D27), its stale comment is recorded as a known limitation and a ROADMAP line.
11. **Accepted.** E step 3 and G2 step 2 say **CA certificate (PEM)**; F step 2 names **Security
    protocol**, **SASL mechanism**, **SASL username** and **SASL password**; the default line asks
    for "the least access this source needs to read or receive"; a new test checks every bold
    label in the setup text against the manifests (8.1, 11.1).
12. **Accepted.** Browse connectors shows **How to connect** after the guides for every connector,
    so the E, K and H texts are shown; the enrichment sheet hides **How to set up** only when a
    trigger renders, so an older server keeps its steps (KGD-D7, 5.10, 11.4). E step 2 names the
    guide by title so the text reads right on both surfaces.
13. **Accepted.** Each page has front matter and exactly one H1 (`# Where to find source keys`,
    `# Where to find other keys`); **See also** links are `#id` on the same page and
    `../<folder>/keys.md#id` across; the intro no longer claims every guide ends in a Console
    picture; the count is 30 SVG files from 15 drawings and 16 WebP files (5.6, 10).
14. **Accepted.** KGD imports `webui/src/soc/whats-new/InlineText.tsx` and adds no copy and no
    second test (KGD-D25, 5.9, 11.3).
15. **Accepted** through item 3's design: crops are captured at the 608 px viewer width and never
    shown wider, so Console text keeps its own size in a guide, and REL-D32 holds in the What's
    new dialog (13.6 px); section 9 states both figures.
16. **Accepted.** The new steps chain from `fresh.hunts-enable`, with `fresh.webhook-saved` last;
    the hand-off note tells REC that the scene then holds an extra Generic Webhook source (12, 15).
17. **Accepted (owned).** KGD part 1 owns an additive, unconditional scenario in
    `scripts/rollback_lane.py` with a unit case in `scripts/test_rollback_lane.py`, after RBT's:
    N writes a Teams channel with `payload_format`, v0.2.0 reads and rewrites the preferences, N
    reads the key back. It proves the round trip; delivery is pinned by the Teams unit tests (4.1,
    11.1).
18. **Accepted, and widened.** Entries starting with `-` and entries holding `:` (cross-cluster,
    which needs `remote_indices`) are dropped, duplicates collapse, and a list holding a bare `*`
    leaves the placeholder (5.9.4, `patterns.test.ts`).
19. **Accepted.** 5.10 states every `FieldRow` branch: number fields lose `labelAction` and put
    **Learn more** and **Show an example** after the `NumberField`; switch fields put them after
    the switch's help, never beside the switch; `sections.test.tsx` covers both.
20. **Accepted.** KGD-D6 cites C2. `docs/sources/http-syslog.md` and `connectors/registry.py` are
    in 4.1 as shared with SRC part 1, KGD first and SRC rebasing (new C7); SRC SPEC 2.1's line on
    `http-syslog.md` is corrected at sign-off.
21. **Accepted.** Every enrichment and AI guide, and every changed provider's setup steps, end
    with "To keep it, set `TLSOC_...` in the deployment's `.env` file; until then, the Console
    installs no update." (KGD-D18, a test, a known limitation).
22. **Accepted, one part with a different fix.** G5 shows `********`; 5.3 defines the width
    estimate (7.2, 7.6, 6.6, 9.2 and 7.2 px per character by size, rounded up, plus fixed padding)
    with a pinning test and the callout positions it drives; `--check` reports a console WebP no
    ready guide uses. The chunk failure uses a small `GuideChunkBoundary` in `KeyGuideTrigger.tsx`
    (the `BlockBoundary` pattern), not `soc/ErrorBoundary.tsx`: that boundary has no fallback prop
    and draws a page-level "Something went wrong" panel with Reload and Try again, which is not
    the specified line and Help Center link (5.9.1).
23. **Accepted.** The VirusTotal help, setup step and G6 warning quote the term and add "Check
    VirusTotal's terms before using the free key at work."; the "business SOC needs a Premium
    key" claim is gone, and a test refuses it.
24. **Accepted, first option.** Row 9 now states parity with the MessageCard (both render a
    Markdown subset in Teams); KGD-D26 records it as a known limitation and a ROADMAP line to
    escape both formats in one change, because escaping only the new format would leave today's
    default unchanged and escaping the MessageCard would break its byte-for-byte pin (5.7.8, 6,
    14).
