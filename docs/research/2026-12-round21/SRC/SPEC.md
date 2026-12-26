# R21-SRC: vendor presets, receiver changes, category marks and Browse connectors

Package R21-SRC of Agentic SOC Round 21 (version 0.2.2 Testing candidate, documentation line 0.2).
Two build parts: part 1 backend (wave 1), part 2 Console (wave 2). Written against the tree at
`dfbcd6bf` (origin/Testing, 0.2.1 re-dated) and the shared seeded Demo of that tree. Revised on
22 December 2026 after an independent critique (`CRITIQUE.md`, 31 items); section 18 records how
each item was resolved.

Inputs: PLAN sections 2.4, 3 (D12, D13, D14, D17, D20), 4 (questions 2 and 3), 5.2 (R21-SRC), 5.3,
5.4, 5.5, 5.6; UIX section 4 (sources and logos) and V5, V10, V11; KEYGUIDE F9; EXT B6; the FIX, KGD,
UIL, UIG1 and UIG2 SPECs written beside this one. Every code claim below was checked in the tree,
several by running the code; where a research note or the first draft was wrong, section 1.3 says
so. Vendor steps were checked against vendor documentation on 22 December 2026 (section 5, with
citations); the few items no public page settles are listed in 5.5 with what changes if each fails.

---

## 0. Summary

* **Presets.** Seventeen named starting points over connectors we already ship (twelve over
  receivers we have, four over the records envelope this package adds, one over the Elasticsearch
  pull connector). A preset is static data in `backend/app/connectors/presets.py`, listed on its base
  connector's manifest, applied to the draft by the Console when a person chooses it (visible and
  editable before save), and remembered only as a non-secret `config.preset_id`. Nine more are held
  with reasons (5.4). Every count the product shows is derived from the data, so a preset held at
  build time changes no copy.
* **Receiver and severity fixes that presets depend on.**
  1. **Severity read once.** A push event's severity is projected onto 0 to 100 when it is
     normalised; every later reader then projected it again with the same declared ceiling, so a
     push source with a ceiling read every event as Critical (verified by running the code). The
     ceiling resolver is split so readers of a stored push event use the identity (SRC-D23). This
     also fixes the bug for push sources people configured by hand.
  2. **Time.** A pushed record whose own time cannot be read today lands at epoch 0 (every RFC 3164
     line and every CEF line over syslog). It now takes, in order, a time read from the message (CEF
     `rt`, LEEF `devTime`, the RFC 5424 header, each only with a time zone), the queue's own time
     for a broker or object store, or the time Agentic SOC received it.
  3. **Records envelope.** `{"Records": [...]}` and `{"records": [...]}` read as one record per entry.
  4. **Severity value map.** Turns a vendor's words or inverted scale (Suricata priority 1 is the
     highest) into numbers on the source's ladder.
  5. **S3 notification keys** are URL-decoded.
* **Logos.** No vendor logos. Ten vendor-evocative marks are redrawn as category drawings with their
  ids kept; ten new category marks back the presets; a trademark notice and a written policy.
* **Browse connectors.** In Demo Mode, and for anyone who cannot manage sources (on the empty Sources
  page too), the Sources page offers the same catalogue read only, with each preset's sender steps,
  a $0 parse preview of its synthetic sample, and Connect disabled with the reason.
* **Source page.** The header follows the page header slot rules (state in `controls`, one primary
  action, the rest in one overflow menu), the one-line Status panel becomes an About panel that is
  the one home of the source's facts, the chart labels stop printing the zone at both ends, and
  FIX's held-back counts are shown on the Overview, the Feeds tab and the Test panel.
* **Entry bytes.** The mark catalogue is in the entry chunk today (through two eager imports of the
  design-system barrel). Those two imports move to the loading subpath and the new marks live in a
  subpath that is never in the entry, so the entry gets smaller; a dist check proves no mark id is
  left in it (SRC-D24).

---

## 1. Scope, decisions above it, and corrections

### 1.1 Scope (user ask 4: "More log sources and logos", plus D17 for ask 5's visibility)

In: presets wave 1 over existing receivers (minus GitHub, stock HEC senders, Suricata as UIX wrote
it); the records envelope (`records_path`) and the severity value map from wave 2; the Windows
Security preset for the Elasticsearch pull connector (EXT B6); create-time `preset_id`; the time
fallback chain (SRC-D9, SRC-D26, SRC-D27); severity read once for push sources (SRC-D23); S3
notification key decoding (SRC-D10); a push role control (SRC-D11); twenty marks and the policy;
Browse connectors (D17); the source page header and About panel (UIX V10), source page time formats
(UIX V5), the Sources table type cell without its chip (UIX V11); FIX's held-back counts on the
Overview and Feeds tabs and a view for FIX's check C24 in the Test panel.

Out: new pull connectors (question 3 default A); the HEC alias path and HEC presets (D14, KEYGUIDE
F9); delimited-with-header parsing (VPC Flow Logs, PAN-OS default CSV); the CrowdStrike FDR message
shape; the Okta event hook handshake; the ASA message id parser; operator-uploaded source icons;
vendor screenshots; key guides (KGD); `event.code` in the global evidence list (deferred by PLAN
2.8); storing a push event's projected magnitude instead of its OCSF level score (1.3 item 13,
ROADMAP); readable option labels for manifest select fields (KGD owns field rendering); any change to
`decide()`, `engine/risk.py`, `engine/signatures.py` or `engine/case_manager.py`; any edit to the
frozen `deploy/docker-compose.agnostic.yml`.

Decisions followed: D12 (logos), D13 (sources), D14 (HEC held), D17 (Browse in Demo), D20 (0.2.2).
Questions 1 and 4 do not affect this package. Questions 2 and 3 are handled in section 16.

### 1.2 Decisions taken in this SPEC

| Id | Decision |
|---|---|
| SRC-D1 | A preset is applied by the Console to the draft when chosen; the person sees and can change every seeded value before saving. The server validates `config.preset_id` and applies only one seed it alone can compute (SRC-D16). Rationale: no hidden server rewriting of what a person cleared on purpose; API clients read the same preset data from `GET /api/connectors` and can apply it themselves. |
| SRC-D2 | `config.preset_id` is set only when a source is created, through `POST /api/sources` or as a source new to the list in `PUT /api/settings`. On every later save, through either route, the server keeps the stored value and ignores a request value (no error), so an older Console or an API client that drops the key cannot erase it. A save that changes the source's type drops `preset_id` when its preset's base type no longer matches. The Console ignores a `preset_id` whose base type differs from the source's type. |
| SRC-D3 | Seventeen presets ship when every build check in 5.5 passes; nine are held (5.4), among them CrowdStrike Falcon SIEM Connector, whose setup documentation needs a customer sign-in (the generic CEF preset covers its CEF output). |
| SRC-D4 | Fortinet FortiGate uses FortiOS `set format cef`, not the default key=value format (running the parser shows the default format over syslog is read as an RFC 3164 message only, and its `level` words read as severity 0). Fortinet's CEF priority ladder runs from 1 (Debug) to 8 (Emergency), so P2 declares a ceiling of 8. |
| SRC-D5 | Every CEF or LEEF preset pins the message format (`format_hint: "cef"` or `"leef"`). A non-CEF line sent to such a source becomes a text record with no severity (Informational). The syslog manifest's format select gains `cef`, `leef` and `kv`. |
| SRC-D6 | Each syslog preset seeds its own unprivileged port (5514 to 5519). Its first step says the backend must publish that port. The Console refuses a save that would put two enabled syslog sources on the same port, socket class and bind address (the second listener could not bind), resolving unsaved defaults (port 514, UDP, all addresses). The server does not check; the receiver's R4 check reports a listener that could not bind. |
| SRC-D7 | The records envelope is a non-secret source config key `records_path` applied in `PayloadReceiver` before record ordinals are assigned. The registry adds its field to every payload receiver's manifest except syslog, so `webhook.py` (KGD's) is not edited. The server refuses `records_path` on a pull source or a syslog source. |
| SRC-D8 | The severity value map is a source config key `severity_value_map`, applied inside `generic_to_ocsf` through a new keyword argument. Map values are numbers on the source's ladder (the declared ceiling, if any, is applied after the map). A preset seeds either a ceiling (a numeric ladder) or a map onto 0 to 100 (words or an inverted ladder), never both. The stored record is never changed, so event ids do not move. `"*"` maps any value not listed. The server refuses the key on a pull source. |
| SRC-D9 | A pushed record whose own time cannot be read takes, in order: a time read from the message (SRC-D26), the queue's own time (SRC-D27), or the time Agentic SOC received it. The record and its event id are unchanged; `metadata.original_time` still holds the raw text. Pull connectors are unaffected. The fallback time reaches the normaliser through a context variable, so `webhook.py` is not edited and the Demo simulators can pass their own clock. Needs orchestrator sign-off because it changes behaviour for existing push sources (#10); see 4.11. |
| SRC-D10 | S3 presets require the S3 notification queue (`mode: sqs-notification`), because list mode reads object keys after the last key it processed and CloudTrail and GuardDuty write keys out of order. The S3 receiver URL-decodes notification keys, as Amazon S3 encodes them. |
| SRC-D11 | A push source gets a role control (Alerts or Events) in the Configure step and the Configuration tab, writing `config.role`, which ingest already reads (`engine/ingest.py` `_push_source_role`, `engine/events_routing.py` `push_role_declared`). Choosing Alerts shows a warning that each record becomes its own case. |
| SRC-D12 | The ten new marks are category marks each backing at least one shipped preset. UIX's email, DNS, web proxy and SaaS audit marks are not drawn, since no preset would use them. Every mark keeps a unique geometry, and the four groups of look-alike drawings in the first draft (laptops, monitors, clouds, dotted channels) are redrawn so each mark has its own silhouette (7.2, 7.3). |
| SRC-D13 | A source started from a preset shows its preset's category mark in the Sources list and the Browse catalogue. Display only, in the Console. |
| SRC-D14 | Browse connectors appears wherever Add source does not: in Demo Mode, and for a viewer without `sources:manage`, including the empty Sources page. |
| SRC-D15 | The source page uses `PageHeader` under the header slot rules UIG2 writes (H1 to H6); the Overview's Status panel becomes an About panel and is the one home of the source's facts. |
| SRC-D16 | The Windows Security preset adds evidence fields. When a source is created with that `preset_id` and its request carries no `config.evidence_fields`, the server writes the preset's twelve paths followed by the current global `evidence_fields` (normalised, at most 64, so any cut falls on the global tail), unless the global list is the wildcard `["*"]`, which already covers them. The written list is a copy: later edits to the global list do not reach this source (Review says so). |
| SRC-D17 | Presets ride on the manifest (`ConnectorManifest.presets`), as PLAN 5.2 says. All presets together serialise to at most 48 KiB (a test). Every manifest gets its own deep copy of its presets. |
| SRC-D18 | Vendor steps were checked on 22 December 2026 against the pages each preset cites. The items no public page settles are listed in 5.5 with what changes if each fails; the builder checks them and either updates the preset or moves it to held. Every count in copy, docs, tests and the Demo walk is derived from the data, and an empty product group is not shown. |
| SRC-D19 | The catalogue ends with a plain list of reserved connector types that are not built, with their marks. It is computed: the source types the Console knows (the mark catalogue, less `generic`) that have no manifest in `GET /api/connectors`. |
| SRC-D20 | Suricata and Zeek presets ship over HTTP through a log shipper (Fluent Bit), not the local file receiver: the file receiver reads a path inside the backend container, which a sensor host rarely shares. |
| SRC-D21 | Parse preview gains an optional request field `severity_scale_max` and a per-event `time_source`. The Console sends the new field only to a server whose manifests carry `presets` (older servers forbid extra fields). |
| SRC-D22 | No new audit action, route, KV namespace, index, table, mapping, realtime frame or Preferences key. `preset_id`, `records_path`, `severity_value_map` and `role` appear in the existing `source.created` and `source.updated` rows' `changes`. Generated files (`webui/openapi.json`, `webui/src/lib/api-types.gen.ts`, the knowledge corpus, the console map) are regenerated after each merge, never hand-edited. |
| SRC-D23 | **Severity read once.** `engine/priority.py` gains `declared_severity_scale_max(inst)` (today's body: the declared or seeded ceiling, else 100) and `is_push_source(inst)`. `severity_scale_max_for_source(inst)`, the resolver every reader of a stored `RawEvent.severity` calls, returns the identity (100) for a push source, whose stored severity is already on 0 to 100, and `declared_severity_scale_max(inst)` otherwise. `generic_to_ocsf`'s own projection (the one place a push value is read on its native ladder) calls `declared_severity_scale_max`. One function split in a file no Round 21 package owns, with orchestrator sign-off (4.11); every reader is fixed at once (events routing, the noise counters, the case band, Logs rows and filters, chat's severity breakdowns, the rule sheet, hunt leads). Pull sources are unchanged. |
| SRC-D24 | **Entry chunk.** The category marks live in `design-system/assets/category-marks.ts` and render through `design-system/category-mark.tsx`, a subpath the barrel does not re-export. Both catalogue maps are built inside `/* @__PURE__ */` calls. UIL is asked to import `LoadingState` from `@/design-system/loading` in `Wizard.tsx` and `NotificationBell.tsx` (the only two entry modules that import the barrel); if UIL's merged tree still imports the barrel there, SRC part 2 makes those two one-line changes with orchestrator sign-off. A dist check proves the built entry holds no mark id. |
| SRC-D25 | **Cisco ASA over UDP.** P4 seeds UDP. Cisco documents that an ASA logging over TCP blocks new connections through the firewall while it cannot reach the syslog server unless `logging permit-hostdown` is set; Agentic SOC's listener is down on every restart and after any update that drops a published port. The preset warns anyone who switches to TCP. |
| SRC-D26 | **Time read from the message.** `formats.message_time_ms(record)` reads, without changing the record: CEF `rt`, then LEEF `devTime`, each as epoch milliseconds or `MMM dd yyyy HH:mm:ss[.SSS]` followed by a time zone (`UTC`, `GMT`, `Z` or an offset), then the RFC 5424 header timestamp. A time without a zone is not read (it would be guessed). |
| SRC-D27 | **Queue time.** Kafka (message timestamp), Amazon Kinesis (approximate arrival time), Azure Event Hubs (enqueued time), Google Cloud Pub/Sub (publish time) and S3 notifications (the notification's `eventTime`) pass that time as the fallback for the payload, so a backlog read after an outage is not dated at the moment it was read. Other receivers use the time Agentic SOC received the payload. |
| SRC-D28 | **Source page header.** `controls` holds the status as a `StatusDot` with its word (a state, UIG2 H1 and H6). `actions` holds one button: **Test now** (filled) for `sources:manage`, else **Open in Logs** (outline). Everything else is one **More actions** overflow menu (Open in Logs when Test now is the primary, Make primary, Turn on or off, Remove source). The Primary label and the role state move into the About panel. Until UIG2's `menu` slot merges, the overflow sits after the primary in `actions`; UIG2 moves it into `menu` (UIG2 4.4 item 1). |
| SRC-D29 | **One link rule.** Preset links follow KGD SPEC 5.2's rule exactly (https, no user info, no port, no query string, a fragment allowed) or are `help:` links to a Help Center article. The host set differs (vendor documentation for presets), so `PRESET_LINK_HOSTS` stays in `presets.py`, which the backend validates at import and which cannot import KGD's stdlib generator; a test holds the two rules together (13.1). |
| SRC-D30 | **Palo Alto Networks CEF.** Palo Alto Networks publishes CEF formats up to PAN-OS 10.0 and says it does not provide or support CEF guidance for later releases, although the formats may still work. P1 ships with that warning (and a note that the formats can exceed the 2,048 characters the Custom Log Format tab accepts). If the orchestrator prefers not to point people at an unsupported format, P1 moves to held with the follow-up "Delimited parser or a key=value custom format"; nothing else in this SPEC changes, because counts are derived. |

### 1.3 Corrections to the research notes and to the first draft

1. **Push time (all notes missed it).** `parse_es_timestamp` cannot read an RFC 3164 timestamp
   (`Dec 22 10:00:00`) and `parse_cef` strips the syslog header, so every RFC 3164 record and every
   CEF line over syslog becomes an event at `timestamp_millis == 0` (run against
   `SyslogReceiver.parse` on this tree). `RawEvent.entity_value` buckets rule clusters by
   `timestamp_millis // 300000`, so all such events of one rule share bucket 0. UIX's claim that the
   presets "can ship as write-time seeds over existing receivers with no storage change" is wrong
   without SRC-D9.
2. **A declared ceiling on a push source is applied twice (first draft and the critique).**
   `generic_to_ocsf` projects the raw value with the source's ceiling; `RawEvent.from_ocsf` stores
   the OCSF level's score (10, 30, 50, 75, 90, 100); `events_routing._member_band`,
   `Ingest._record_ingest_noise`, `priority.severity_band_from_events`, `log_rows.log_row`, chat's
   severity tallies and the rule sheet then project that score with the same ceiling again. Run on
   this tree, a syslog source with `format_hint: cef` and a ceiling of 10 bands CEF 8, CEF 1 and a
   plain text line all `critical`. The critique named three readers; there are more, which is why
   SRC-D23 fixes the resolver rather than the readers.
3. **Severity ceiling.** A CEF source without a declared ceiling projects CEF severity 8 as 8 of 100
   (Informational), because the undeclared ceiling is 100 (`engine/priority.py`
   `severity_scale_max_for_source`). CEF presets declare their ladder (10, or 8 for FortiGate).
4. **FortiGate.** UIX's key=value wave 1 row does not work (SRC-D4). Fortinet's CEF priority levels
   run 1 to 8 (Fortinet log message reference, "CEF priority levels", the opposite of the product's
   own levels), not 0 to 10 as the first draft assumed.
5. **Palo Alto Networks.** The vendor's CEF guidance stops at PAN-OS 10.0 (SRC-D30). The 10.0 guide
   gives CEF severity as an integer 0 to 10 ("Always 1 for traffic, config, user-id, authentication,
   and HIP events") and `rt` as `MMM dd yyyy HH:mm:ss` or epoch milliseconds.
6. **GuardDuty.** UIX's "discovery list or SQS" is wrong for list: GuardDuty names each export object
   with a random UUID, so `list_objects_v2(StartAfter=marker)` skips every object whose name sorts
   before the marker. Same for CloudTrail, which can deliver late. SRC-D10. The first draft's sample
   paired `PORT_PROBE` with `networkConnectionAction`; GuardDuty puts a port probe's callers in
   `portProbeAction.portProbeDetails[]` and only NETWORK_CONNECTION findings use
   `networkConnectionAction.remoteIpDetails` (GuardDuty API reference, `Action`). An updated finding
   keeps its ID ("Count" and "Updated at", GuardDuty finding details), and Agentic SOC's native id
   identity makes the second delivery the same event, which `merge_members` does not count again: an
   update adds nothing to the case (the first draft said it "joins the case").
7. **Suricata over File or Kafka.** Suricata has no native Kafka output, and the file receiver reads a
   path inside the backend container. SRC-D20.
8. **Zeek.** UIX maps only `id.orig_h`. Zeek's JSON `ts` is epoch seconds and is not one of the
   generic time aliases, so the preset also seeds `time_field: ts`.
9. **Category marks share geometry.** UIX policy point 4 (CrowdStrike, SentinelOne and Defender take
   the endpoint mark) breaks `design-system.test.tsx` "covers every built-in connector with a unique
   stable asset and geometry". SRC-D12.
10. **Defender XDR.** `DeviceNetworkEvents` has no `AccountName` column; the user is
    `InitiatingProcessAccountName` (Microsoft Learn, table reference, updated 5 December 2026).
11. **Entry chunk (first draft).** "Entry bytes: 0" was false: the Round 19 production entry's source
    map holds `design-system/assets/source-marks.ts` and `design-system/source-mark.tsx`, because
    `Wizard.tsx` and `NotificationBell.tsx` import `LoadingState` from the barrel and
    `source-marks.ts` builds a top-level `new Map`. SRC-D24.
12. **No push role in the Console.** The Round 19 role choice (D40) covers pull feeds only; a push
    source shows "Role not declared" with no control to fix it. SRC-D11.
13. **A push event's band rounds to its OCSF level (pre-existing, recorded, not fixed here).** With
    the ceiling applied once, a push event bands as a pull event of the same raw value would, except
    that the stored score is the OCSF level's: on a ladder of 10, raw 0 reads Low (pull: Info), raw 2
    and 4 read one band higher, raw 7 reads Critical (pull: High). This predates Round 21 and affects
    every push source; storing the projected magnitude is a ROADMAP item for the orchestrator.
14. **LEEF `devTime`.** It is already aliased to `timestamp` (`formats.py` `_LEEF_ALIASES`) and read
    when it is ISO; the gap is the non-ISO forms, which SRC-D26 reads when they carry a zone.
15. Confirmed as written: KEYGUIDE F9 (HEC serves only `/api/ingest/{source_id}`; held, D14); the
    PAN-OS default syslog format is comma-separated; Azure Monitor and Defender XDR deliver
    `{"records": [...]}` per Event Hubs message; Google Cloud routes one `LogEntry` JSON object per
    Pub/Sub message; the Wazuh ceiling seed exists in `config.py` (`SEEDED_SCALE_SOURCE_TYPE`, a pull
    type); `GET /api/connectors` is not Demo-gated, so Browse works in Demo; the Demo's push sources
    are overlay rows, not `SourceInstance`s, so SRC-D23 does not change any Demo figure.

---

## 2. Files, ownership and merge position

### 2.1 Part 1 (backend, wave 1; merges fifth: after FIX, RBT, RBS part 1 and KGD part 1, before UIL)

KGD part 1 merges first and edits several of these files' manifests; SRC part 1 rebases on its
merged tree (KGD SPEC 4.1, contract C7).

Owned and edited:

| File | Change |
|---|---|
| `backend/app/connectors/presets.py` (new) | Models, the presets, `presets_for(source_type)` (deep copies), `find_preset(id)`, `PRESET_LINK_HOSTS`, `check_link`, text validators, `WINDOWS_EVIDENCE_FIELDS` |
| `backend/app/connectors/base.py` | `ConnectorManifest.presets` (after KGD's `AuthField.generate` and `ConnectorManifest.read_support`) |
| `backend/app/connectors/registry.py` | `_with_browse` attaches presets and the `records_path` field (after KGD's `_default_setup_help` edit) |
| `backend/app/connectors/receivers/formats.py` | `unwrap_records`, `severity_key`, `RECORDS_PATH_RE`, `clean_severity_value_map`, `message_time_ms` |
| `backend/app/connectors/receivers/common.py` | `prepare_records`, `normalise_ocsf`, the fallback-time context (`fallback_clock`), `_emit_payload` and `_normalise_records` changes |
| `backend/app/connectors/receivers/syslog.py` | the `format_hint` field's options, label and help (after KGD's setup text) |
| `backend/app/connectors/receivers/queues.py` | transport times in the Kafka, Kinesis, Event Hubs and Pub/Sub consume loops (after KGD's manifest text) |
| `backend/app/connectors/receivers/objectstore.py` | `unquote_plus` on notification keys; the notification's `eventTime` as transport time (after KGD's setup text) |
| `backend/app/ocsf/ecs.py` | `generic_to_ocsf` keyword arguments `severity_map`, `fallback_time_ms`; `record_time_ms`; `_severity_scale` calls `declared_severity_scale_max` |
| `backend/app/engine/priority.py` | **named exception, orchestrator sign-off**: `declared_severity_scale_max`, `is_push_source`, the resolver split (SRC-D23). No other line. |
| `backend/app/engine/demo_sources.py` | **named exception, orchestrator sign-off**: one `with fallback_clock(signal.timestamp_millis, "received"):` around the parse in `_render_and_parse` (4.2) |
| `backend/app/engine/receiver_test.py` | `parse_preview` through `normalise_ocsf`, `severity_scale_max`, `time_source` |
| `backend/app/models_sources.py` | `ReceiverParseRequest.severity_scale_max` |
| `backend/app/api/routes.py` | named helper `_check_source_config_extras` and the SRC-D16 seed inside `upsert_source`; one call to `check_source_config_extras_in_settings` beside `keep_config_secrets_in_settings` in the settings write (RBS edits this file first) |
| `backend/app/api/routes_source_test.py` | `check_source_config_extras_in_settings(current, validated)` beside `keep_config_secrets_in_settings` |
| `webui/src/lib/types.ts` | `ConnectorPreset`, `ConnectorManifest.presets` (after KGD's `read_support`) |
| `webui/src/lib/types-sources.ts` | `ReceiverParseRequest.severity_scale_max`, parse event `time_source` |
| `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | regenerated (`npm run gen:types`; `ReceiverParseRequest` is a typed request body) |
| `docs/sources/presets.md` (new), `docs/sources/index.md`, `docs/sources/queues-object-stores.md`, `docs/sources/feeds-mapping.md`, `mkdocs.yml` (one nav line) | Help Center |
| `docs/sources/http-syslog.md` | a "Message format" subsection and a "Publish the port" subsection under Syslog, rebased on KGD's HEC and example host edits |
| `DEPLOY.md` | section 3.6 (push ports): the preset ports and the note that a supervised update needs the override applied again |
| `backend/app/knowledge/*.json` | regenerated (`scripts/build_app_knowledge.py`) |
| Tests in section 13.1 | |

### 2.2 Part 2 (Console, wave 2; merges first in wave 2, after UIL and FIX have merged)

UIL edits `sources/add/AddSourceSteps.tsx` and `add/WizardSourceFlow.tsx` (their Suspense fallbacks)
and `design-system/index.ts`, `catalog.ts` and `__tests__/design-system.test.tsx` in wave 1; FIX adds
the reserved C24 row to `sources/test/useSourceTestRun.ts`. SRC part 2 starts from their merged tree.

| File | Change |
|---|---|
| `webui/src/soc/components/ConnectorPicker.tsx` | rewritten catalogue; `read_support` replaces the local `NOT_READ_YET` set (KGD C2) |
| `webui/src/soc/sources/presets.ts` (new) | `applyPreset`, `presetById`, `notBuiltYet`, words and group order |
| `webui/src/soc/sources/PresetMark.tsx` (new) | `SourceOrPresetMark`: the category mark for a known preset, else the source mark |
| `webui/src/soc/sources/draft.ts` | port conflict problem; 422 code to field mapping |
| `webui/src/soc/sources/add/AddSourceSteps.tsx`, `add/AddSourceFlow.tsx`, `add/WizardSourceFlow.tsx` | presets in the flow, `sources` prop, the publish-port line |
| `webui/src/soc/sources/add/PresetSetup.tsx`, `add/ParsePreviewPanel.tsx` (new) | sender steps, sample preview |
| `webui/src/soc/sources/sections/PushRoleSection.tsx` (new), `sections/OtherSections.tsx` | role control; severity values in `SeveritySection` (push only) |
| `webui/src/soc/sources/browse/BrowseConnectors.tsx`, `browse/ConnectorDetail.tsx`, `browse/GuideSlot.tsx` (new) | Browse connectors; `GuideSlot` returns `null` and KGD part 2 owns its body (KGD C1) |
| `webui/src/soc/sources/SourcePage.tsx`, `page/OverviewTab.tsx`, `page/ConfigurationTab.tsx`, `page/tabs.tsx` | header, About panel, Started from, time labels, held-back rows on the Feeds tab |
| `webui/src/soc/sources/test/evidence.tsx` | a view for C24's evidence |
| `webui/src/soc/sources/test/useSourceTestRun.ts` | only if FIX's revision moves the reserved C24 row here (FIX critique item 18): the row `{ id: 'C24', title: 'Future-dated events' }` after C8 and its Vitest case |
| `webui/src/soc/sources/sections/hints.ts` | owned by SRC again (KGD-D20); no edit planned |
| `webui/src/soc/pages/Sources.tsx` | Browse button (header and empty state), marks, type cell chip |
| `webui/src/design-system/assets/source-marks.ts` | ten redraws; `/* @__PURE__ */` maps |
| `webui/src/design-system/assets/category-marks.ts`, `design-system/category-mark.tsx` (new) | the category catalogue and `CategoryMark` (a subpath, not re-exported by the barrel) |
| `webui/src/design-system/catalog.ts` | a separate `categoryAssets` key |
| `webui/src/soc/pages/Wizard.tsx`, `webui/src/soc/components/NotificationBell.tsx` | only if UIL's merged tree still imports the barrel there: the one import line each (SRC-D24) |
| `webui/src/soc/__tests__/bundle-first-paint.test.ts` | one additive case, after UIL's and before KGD part 2's (PLAN 5.3 order) |
| `docs/development/design-system.md` | logo policy, category marks |
| Console map and knowledge corpus | regenerated |
| Tests in section 13.2 | |

### 2.3 Read only

`sources/sections/ConnectionSection.tsx`, `sections/fields.tsx`, `components/HelpTip.tsx` (KGD
part 2); the body of `sources/browse/GuideSlot.tsx` once SRC part 2 has merged (KGD);
`connectors/receivers/webhook.py`, `connectors/elastic.py`, `opensearch.py`, `wazuh.py` (KGD, FIX);
`config.py` (FIX, RBS); `engine/ingest.py`, `engine/events_routing.py`, `engine/noise_counters.py`,
`engine/log_rows.py`, `engine/severity_levels.py` (fixed through the resolver, not edited),
`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`, `evidence_fields.py`;
`engine/source_test.py` and `engine/source_insights.py` (FIX); `lib/time.ts`, `soc/appearance.ts`
and `components/PageHeader.tsx` (UIG2); `deploy/docker-compose.agnostic.yml` (frozen).

---

## 3. Contracts: preset data

### 3.1 Python models (`backend/app/connectors/presets.py`)

```python
PresetCategory = Literal[
    "firewall", "endpoint", "identity", "cloud_audit", "threat_finding",
    "ids", "network_monitor", "host_events", "structured_log", "log_pipeline",
]
PresetCapability = Literal["fields_mapped", "partly_mapped", "message_only"]
PresetRole = Literal["alerts", "events"]
MAPPING_KEYS = ("time_field", "source_ip_field", "user_field", "host_field",
                "rule_field", "rule_name_field", "severity_field", "message_field")

class PresetLink(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    label: str            # 1..120 chars
    href: str             # https on PRESET_LINK_HOSTS under KGD 5.2's rule, or "help:<article path>"
    publisher: str        # 1..60 chars, e.g. "Palo Alto Networks documentation"

class ConnectorPreset(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str               # ^[a-z0-9][a-z0-9-]{2,62}$, unique
    name: str             # 1..80
    vendor: str           # 1..60 (for search and the notice)
    category: PresetCategory
    base_type: SourceType # a registered built-in
    summary: str          # one sentence, 1..160, ends with "."
    capability: PresetCapability
    unmapped_note: str = ""          # 0..240, required unless fields_mapped
    keywords: tuple[str, ...] = ()   # 0..12, each 1..40, lower case
    config: dict[str, Any] = {}      # non-secret seeds (3.3)
    field_mapping: dict[str, str] = {}  # keys from MAPPING_KEYS, values field paths 1..256
    severity_scale_max: float | None = None   # > 0, finite; never with config.severity_value_map
    role: PresetRole
    data_view_pattern: str | None = None      # pull presets only
    evidence_fields_extra: tuple[str, ...] = ()  # pull presets only, 0..20 paths
    steps: tuple[str, ...]           # 1..8, each 1..400
    warnings: tuple[str, ...] = ()   # 0..3, each 1..240
    sample: str                      # synthetic, 1..2048 bytes UTF-8
    sample_content_type: str | None = None   # for HTTP presets, e.g. "application/x-ndjson"
    links: tuple[PresetLink, ...]    # 1..3
    verified_on: str                 # ISO date, "2026-12-22"
    verified_against: str            # 1..160, the pages and product versions checked
```

`PRESETS: tuple[ConnectorPreset, ...]` is built at import. `presets_for(source_type) ->
list[ConnectorPreset]` returns deep copies (`model_copy(deep=True)`) of those whose `base_type`
matches, in `PRESETS` order, so no caller can change a preset for the process (the models are
frozen, their dicts are not). `find_preset(preset_id) -> ConnectorPreset | None` returns a copy too.

`PRESET_LINK_HOSTS = frozenset({"docs.paloaltonetworks.com", "docs.fortinet.com",
"sc1.checkpoint.com", "www.cisco.com", "docs.aws.amazon.com", "docs.cloud.google.com",
"learn.microsoft.com", "docs.suricata.io", "docs.zeek.org", "www.elastic.co",
"docs.fluentbit.io", "vector.dev"})`. A new host is a reviewed edit to this constant.

Text rules, enforced by `_check_text` at import and by tests, for `name`, `summary`,
`unmapped_note`, `steps`, `warnings`, `verified_against`, link labels: no `<` or `>`, no `http://`
or `https://`, no em dash or en dash, no retired word, no compatibility prefix `tlsoc`, no tab or
control character. Backtick pairs mark code spans and nothing else; an odd number of backticks
fails. A failure raises at import (a programming error caught by every test run).

Samples are data, not copy, so the text rules do not apply to `sample`. A sample is at most 2,048
bytes, parses with its base receiver, and uses only documentation or private addresses
(192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 10.0.0.0/8) and `example.com` names.

Link rule (`check_link(href) -> bool`): either `https://` with no user info, no port and no query
string (a fragment is allowed) and a host in `PRESET_LINK_HOSTS`, which is KGD SPEC 5.2's rule with
SRC's host set; or `help:` followed by a Help Center article path (letters, digits, `/`, `-`, `_`,
an optional `#` fragment of the same characters), which the Console resolves with `docsArticleUrl`.

`WINDOWS_EVIDENCE_FIELDS` is the Windows preset's `evidence_fields_extra` (5.2, P17).

### 3.2 Manifest and listing

* `base.py`: `ConnectorManifest.presets: list[ConnectorPreset] = Field(default_factory=list)`.
  `base.py` imports `ConnectorPreset` from `presets.py`; `presets.py` imports only `constants` and
  Pydantic (no cycle).
* `registry.py` `_with_browse`: after the existing augmentation, `m.presets =
  presets_for(m.source_type)` (fresh copies per manifest) inside its own `try` (fail open to `[]`), so
  `GET /api/connectors` and `GET /api/connectors/{type}` carry them. Plugin connectors get `[]`.
* `_with_browse` also appends the `records_path` field (3.4) to the manifest of every
  `PayloadReceiver` subclass except `SyslogReceiver`, unless the manifest already declares that key.
* `read_support` (KGD part 1) is on the same manifests; SRC reads it in the Console (6.1).
* Size: `len(json.dumps([p.model_dump(mode="json") for p in PRESETS]))` at most 49,152 bytes.

### 3.3 Preset `config` seeds

Allowed keys in a preset's `config`: any `auth_fields` or `config_fields` key of the base manifest
whose field is not `secret`, plus `records_path` and `severity_value_map`. `preset_id` and `role`
are never in a preset's `config`: the Console adds `preset_id`, and copies the preset's `role` into
`config.role` for a push preset (for a pull preset it is the feed suggestion). A preset never sets
both `severity_scale_max` and `config.severity_value_map`. A test builds the registry and checks
every preset against these rules.

### 3.4 Source `config` keys this package reads or validates

| Key | Type | Written by | Read by | Bounds and repair |
|---|---|---|---|---|
| `preset_id` | string | the Console at create (SRC-D1) | the Console only (labels, marks) | create (either route): must name a preset whose `base_type` is the source's type, else `422 source_preset_unknown`; update (either route): the stored value is kept and a request value ignored, and a type change drops it when the base type no longer matches (SRC-D2) |
| `records_path` | string | preset or person | `PayloadReceiver.prepare_records` | payload receivers other than syslog only; `^[A-Za-z_][A-Za-z0-9_]{0,63}$`; else `422 source_records_path_invalid`; `""` removes the key; a stored invalid value is ignored at read |
| `severity_value_map` | object string to number | preset or person | `generic_to_ocsf` through receivers | push sources only; 1..32 entries; keys `^(\*|[a-z0-9_.-]{1,32})$` after lower-casing; values finite numbers 0..1000, not booleans; else `422 source_severity_map_invalid`; `null` or `{}` removes the key; keys are stored lower-cased; invalid stored entries are dropped at read |
| `role` | `"alerts"`, `"events"`, `"ignore"` | preset or the role control | ingest (unchanged) | not validated here (unchanged behaviour) |
| `format_hint` | string | existing | existing | the syslog select gains `cef`, `leef`, `kv` |

The new `records_path` manifest field (registry-added, group `Format`):
`AuthField(key="records_path", label="Records list field", type="string", default="", placeholder="Records", help=...)`
with the help sentence in section 10.

### 3.5 TypeScript mirror (`webui/src/lib/types.ts`)

```ts
export type PresetCategory = 'firewall' | 'endpoint' | 'identity' | 'cloud_audit' | 'threat_finding'
  | 'ids' | 'network_monitor' | 'host_events' | 'structured_log' | 'log_pipeline';
export type PresetCapability = 'fields_mapped' | 'partly_mapped' | 'message_only';
export interface PresetLink { label: string; href: string; publisher: string }
export interface ConnectorPreset {
  id: string; name: string; vendor: string; category: PresetCategory; base_type: string;
  summary: string; capability: PresetCapability; unmapped_note: string; keywords: string[];
  config: Record<string, unknown>; field_mapping: Partial<Record<MappingKeyName, string>>;
  severity_scale_max: number | null; role: 'alerts' | 'events'; data_view_pattern: string | null;
  evidence_fields_extra: string[]; steps: string[]; warnings: string[]; sample: string;
  sample_content_type: string | null; links: PresetLink[]; verified_on: string; verified_against: string;
}
// ConnectorManifest gains:
  /** Round 21: vendor presets over this connector (absent on an older server). */
  presets?: ConnectorPreset[];
```

`MappingKeyName` is the union of the eight mapping keys (defined beside `FieldMappingsExtra`).
`GET /api/connectors` returns a plain dict, so `presets` adds nothing to the generated types; the
parse preview body (`ReceiverParseRequest`) is typed, so `openapi.json` and `api-types.gen.ts` are
regenerated and `check:types` passes with them.

---

## 4. Contracts: behaviour, routes and seams

### 4.1 `generic_to_ocsf` (`backend/app/ocsf/ecs.py`)

New keyword-only arguments, both defaulting to `None`, so every existing caller is byte-identical:

* `severity_map: Mapping[str, float] | None`. After `raw = _mapped_or_first(record,
  prefs.severity_field, _SEV_ALIASES)`: when `severity_map` is set, `k = severity_key(raw)`; if `k`
  is in the map the score is `map[k]`; else if `raw` is not `None` and `"*"` is in the map the score
  is `map["*"]`; else the score is `coerce_float(raw, 0.0)` as today. The score is then projected
  with the declared ceiling as today.
* `fallback_time_ms: int | None`. When `ts` is `None` (no alias found, or unparseable) and
  `fallback_time_ms` is a positive integer, `time = fallback_time_ms`; `metadata.original_time` stays
  `_as_str(ts_raw)`.

`record_time_ms(record, prefs) -> int | None` (new, exported): the record's own time exactly as
`generic_to_ocsf` reads it (`_mapped_or_first(record, prefs.time_field, _TS_ALIASES)` and
`parse_es_timestamp`), so the normaliser can tell which time an event took.

`_severity_scale(prefs, connector_id)` calls `declared_severity_scale_max` (SRC-D23); for every
pull source this is the same number as before.

`severity_key(value)` (`formats.py`): `None` and booleans give `None`; an `int`, or a `float` with an
integral value, gives `str(int(value))`; another `float` gives `format(value, "g")`; a string gives
`value.strip().lower()`; anything else `None`.

### 4.2 `PayloadReceiver` and the time chain (`backend/app/connectors/receivers/common.py`)

* `fallback_clock(ms: int, source: Literal["transport", "received"])`: a context manager setting a
  `contextvars.ContextVar` for its block. `_fallback_time() -> tuple[int, str]` returns the context
  value when one is set and positive, else `(int(time.time() * 1000), "received")`. It is read once
  per payload.
* `prepare_records(records) -> list[dict]`: when `records_path_from_config(self.config)` returns a
  key, `unwrap_records(records, key)`; else the input unchanged.
* `unwrap_records(records, key)` (`formats.py`): for each record, when it is a dict whose `key` holds
  a list, yield each element (a dict as is, anything else as `{"message": str(element)}`); otherwise
  yield the record unchanged. One level only. An empty list yields nothing. Envelope fields beside
  the list are not copied into the records.
* `normalise_ocsf(prepared, prefs) -> list[tuple[OCSFEvent, TimeSource]]` with `TimeSource =
  Literal["record", "message", "transport", "received"]`, over records that went through
  `prepare_records`: `effective = self._effective_prefs(prefs)`, `(clock_ms, clock_source) =
  _fallback_time()`, then for each record in order (ordinal = its index in `prepared`):
  * `own = record_time_ms(record, effective)`; if set, `fallback = None`, source `"record"`;
  * else `hint = message_time_ms(record)`; if set, `fallback = hint`, source `"message"`;
  * else `fallback = clock_ms`, source `clock_source`;
  * `generic_to_ocsf(record, effective, source_type, connector_id, record_index=ordinal,
    severity_map=self._severity_map(), fallback_time_ms=fallback)`.
  A non-dict entry becomes `{"message": str(entry)}` as today.
* `_normalise_records(records, prefs)` calls `self.normalise_ocsf(self.prepare_records(records),
  prefs)` and projects each event with `RawEvent.from_ocsf`, as today.
* `_emit_payload(payload, prefs, emit, *, transport_ms: int | None = None)` and the object store's
  `_emit_payload_with_hint(..., transport_ms=None)` run their parse inside
  `fallback_clock(transport_ms, "transport")` when `transport_ms` is a positive integer. The context
  is set inside the coroutine, so a receiver that schedules the coroutine from another thread (Pub/Sub)
  still carries it.
* `_severity_map()` returns `clean_severity_value_map(self.config.get("severity_value_map"))` or
  `None` (never raises).

`webhook.py`'s `handle_request` reaches `_normalise_records`, so the webhook and HEC gain all of this
without an edit; their fallback is the time received.

**The Demo.** `engine/demo_sources.py` `_render_and_parse` wraps its parse in
`with fallback_clock(signal.timestamp_millis, "received"):`. Its RFC 3164 lines (a quarter of benign
syslog messages) and its QRadar epoch-string variants therefore take the signal's own clock, exactly
as the existing `if not event.timestamp_millis` patch did, and the seeded history stays
deterministic. The patch stays as a guard.

### 4.3 Time read from the message (`formats.message_time_ms`, SRC-D26)

`message_time_ms(record) -> int | None`, pure, never raises, never changes the record:

1. CEF `rt`, then LEEF `devTime` (when present as a string): epoch milliseconds (`^\d{12,13}$`), or
   `^(Jan|Feb|...|Dec) (\d{1,2}) (\d{4}) (\d{2}):(\d{2}):(\d{2})(\.\d{1,3})? (UTC|GMT|Z|[+-]\d{2}:?\d{2})$`.
   A form without a zone gives nothing.
2. The RFC 5424 header of `_raw` (`^<\d{1,3}>1 (\S+) `), when its timestamp is not `-` and carries
   `Z` or an offset, through `parse_es_timestamp`.

The RFC 3164 header is never read (no year, no zone). FortiGate's `FTNTFGTeventtime` is a build
check (5.5).

### 4.4 Queue times (SRC-D27)

| Receiver | Transport time |
|---|---|
| Kafka | `msg.timestamp()` when its type is not "not available" (milliseconds) |
| Amazon Kinesis | the record's `ApproximateArrivalTimestamp` |
| Azure Event Hubs | `event.enqueued_time` |
| Google Cloud Pub/Sub | `message.publish_time` |
| S3 notification | the notification record's `eventTime` (ISO), for every record of that object |

Each is converted to epoch milliseconds once and passed as `transport_ms`; a missing or unreadable
value passes `None`. For S3 notifications, `_emit_object(key, data, prefs, emit, transport_ms=...)`
passes it on to `_emit_payload_with_hint`; list mode passes `None`. SQS raw messages, RabbitMQ, NATS, MQTT and Redis Streams use the time received.

### 4.5 Syslog format (`syslog.py`)

`AuthField(key="format_hint", label="Message format", type="select", options=["auto",
"syslog5424", "syslog3164", "cef", "leef", "kv"], default="auto", help=...)` (help in section 10).
`_hint()` already passes any value to `records_from_payload`; `cef`, `leef` and `kv` are existing
parser keys.

### 4.6 S3 notification keys (`objectstore.py`)

`key = urllib.parse.unquote_plus(s3info.get("object", {}).get("key", ""))`. Amazon S3 documents the
key as URL-encoded ("`red flower.jpg` becomes `red+flower.jpg`").

### 4.7 Parse preview (`POST /api/sources/parse-preview`, `sources:manage`, unchanged route)

* `ReceiverParseRequest` gains `severity_scale_max: float | None = Field(None, gt=0,
  allow_inf_nan=False)`. When set, the preview projects severity with it instead of the source
  lookup (a draft has no stored source). `receiver_test.parse_preview` builds the receiver and decodes
  the records as today, then `prepared = receiver.prepare_records(records)` and
  `receiver.normalise_ocsf(prepared[:MAX_PREVIEW_EVENTS], preview_prefs)`. When `severity_scale_max`
  is set, `preview_prefs` is a copy of the prefs whose `sources` hold a transient `SourceInstance(id=<the
  receiver's connector_id>, source_type=..., ingest_mode=<the manifest's first mode>,
  config=<the merged config>, severity_scale_max=body.severity_scale_max)` in place of any stored source
  of that id, so `declared_severity_scale_max` resolves it; otherwise the prefs as today. The record
  count (`records`) and `truncated` use `len(prepared)` (an envelope of 300 entries reads as 300
  records), and `suggestions` read `prepared[0]`.
* Each event dict gains `"time_source": "record" | "message" | "transport" | "received"`. A preview
  is never a queue read, so `transport` does not occur there.
* Never ingested, no ring, no counter, no audit row (unchanged); $0.

Errors unchanged (`400 source_type_unknown`, `422 source_not_receiver`, `413 source_test_too_large`,
`404 source_not_found`).

### 4.8 Source writes (`routes.py` `upsert_source`, the settings write)

`_check_source_config_extras(st, stored, config) -> dict` runs in `upsert_source` after
`split_config_secrets` and before `check_key_before_save`:

1. `preset_id`: with no stored source, if present it must be a string naming a preset with
   `base_type == st`, else `422 {"code": "source_preset_unknown", "message": "This preset does not
   exist for this connector."}`. With a stored source, the helper sets `config["preset_id"]` to the
   stored value, removes it when the stored source has none, and removes it when the stored preset's
   base type differs from `st` (a type change).
2. `records_path`: on a pull source or a syslog source a non-empty value answers `422
   {"code": "source_records_path_invalid", "message": "Records list field applies only to receivers
   that take JSON payloads."}`; otherwise the rules in 3.4 with the message "Records list field must
   be one field name: letters, digits and underscores, up to 64 characters."
3. `severity_value_map`: on a pull source a non-empty value answers `422 {"code":
   "source_severity_map_invalid", "message": "Severity values apply only to sources that receive
   events."}`; otherwise the rules in 3.4 with the message "Severity values must map up to 32 values
   to numbers from 0 to 1000."

`check_source_config_extras_in_settings(current, validated)` (in `routes_source_test.py`) applies
the same three rules to every source of a `PUT /api/settings` body, called beside
`keep_config_secrets_in_settings`: a source new to the list is treated as a create, any other as an
update against its stored copy. Errors carry `source_id`.

Inside `_apply(p)`, when `existing is None` and `find_preset(config.get("preset_id"))` has
`evidence_fields_extra` and `"evidence_fields"` is not in `config`: unless
`is_wildcard(p.evidence_fields)`, set `config["evidence_fields"] =
list(normalise_evidence_fields([*preset.evidence_fields_extra, *p.evidence_fields]))` (SRC-D16). This
runs against the freshest Preferences under the write lock, so the audited `changes` show it.

Everything else in the routes is unchanged: Demo overlay ids still answer `409
source_demo_readonly`, key checks, `409 source_changed`, the audit row before the write.

### 4.9 Audit, storage, realtime

No new audit action. `source.created` and `source.updated` already record the changed config keys
(the four keys of 3.4 appear in `changes`; none is secret). No KV namespace, index, table, mapping
or realtime frame changes. The Preferences document grows by the new keys of the sources that use
them (tens of bytes per source; `severity_value_map` at most about 1 KB).

### 4.10 FIX's held-back counts (part 2 consumer)

SRC part 2 reads FIX's contract as FIX SPEC 4.2.5, 4.2.6 and 14.1 define it, and FIX's final words
win over the ones repeated here:

* `GET /api/sources/{source_id}/insights` `feeds[]` rows gain `held_back: {count, at_least,
  latest_at, checked_at} | null` and `cursor_ahead_seconds: int | null`. `null` means not counted
  since the backend started (or Demo Mode, or an ignored feed): no sentence is shown.
* Test connection check C24 "Future-dated events" with evidence `{future_total, slack_seconds,
  feeds: [{feed_id, future, latest}]}`.

Display in 6.6. The reserved C24 row in `useSourceTestRun.ts` is FIX's edit, or SRC's if FIX's
revision moves it (2.2).

### 4.11 Severity read once (SRC-D23)

```python
def declared_severity_scale_max(inst: Any) -> float:   # today's severity_scale_max_for_source body
def is_push_source(inst: Any) -> bool:
    # ingest_mode is not PULL, or the registry (imported inside the function, fail-open to False)
    # says the source type is a receiver
def severity_scale_max_for_source(inst: Any) -> float:
    return DEFAULT_SEVERITY_SCALE_MAX if is_push_source(inst) else declared_severity_scale_max(inst)
severity_scale_for_source = severity_scale_max_for_source   # alias unchanged
```

Callers that compare raw native values with a declaration (`ocsf/ecs.py` `_severity_scale`) use
`declared_severity_scale_max`. `engine/source_test.py` and `connectors/elastic.py` call the resolver
for pull sources only, where the two agree, so they are not edited. Advisory, routing and accounting
only: nothing here feeds `decide()` (#3), `engine/risk.py` does not read severity.

Effect, measured on this tree's code with the split applied in a probe: on a push source with a
ceiling of 10, CEF 1 bands Low and CEF 8 Critical (a pull source's raw 1 and 8 on the same ladder band
Low and Critical), and a plain text line Low; raw 0, 2, 4 and 7 band one step above the pull reading
(1.3 item 13). The routing severity signal (default `high`) therefore fires on a cluster with a member
at CEF 4 or above (5 or above on a pull source), where today it fires on every event. Existing tests
that pinned the double projection are updated and named in the hand-off.

**Sign-offs (orchestrator).** SRC-D23 (`engine/priority.py`) and SRC-D9 with the Demo line
(`engine/demo_sources.py`) touch files outside SRC's area and change behaviour for existing push
sources. SRC part 1 does not merge them without the orchestrator's recorded sign-off.

#### If the orchestrator does not sign off SRC-D23

Presets seed no `severity_scale_max`. CEF presets seed `severity_value_map` onto 0 to 100 (`"0": 0`
to `"10": 100`, eleven entries; FortiGate `"1": 12.5` to `"8": 100`); Suricata, Google Cloud and
Azure keep their maps; GuardDuty (decimal severities) moves to held; P5 and P15 step 3 change to
"After saving, set Severity values for your sender's scale."; the Console's Severity section warns
on a push source that a ladder maximum is applied twice in this version, and the bug is recorded in
known limitations.

#### If the orchestrator does not sign off SRC-D9

The time chain applies only to a source whose config carries a `preset_id`; every other push source
keeps today's time 0 and the Demo needs no edit. Known limitations say so.

### 4.12 Seams with other packages

| Package | Contract |
|---|---|
| KGD part 1 (merges first) | Edits the manifests in `syslog.py`, `queues.py`, `objectstore.py`, `webhook.py`, `opensearch.py`, `wazuh.py`, `elastic.py`; `registry._default_setup_help`; `base.py` (`AuthField.generate`, `ConnectorManifest.read_support`); `types.ts`; `docs/sources/http-syslog.md`. SRC part 1 rebases on all of them (KGD C7): its `format_hint` field, consume-loop edits, `ConnectorManifest.presets`, `_with_browse` change and Syslog subsections go on top. SRC never edits `webhook.py`. |
| KGD part 2 (merges after SRC part 2) | C1: SRC creates `browse/GuideSlot.tsx` exporting `GuideSlot({ manifest }: { manifest: ConnectorManifest })`, returning `null`, and renders it in `ConnectorDetail` inside `<div data-slot="connector-guides">`; KGD owns the body from then on (`return <ConnectorGuideList manifest={manifest} />`, which also renders the `setup_help` text, KGD-D7). C2: the catalogue reads `read_support === 'not_yet'` for "Not read by this backend yet"; SRC adds no predicate to `draft.ts`. `sections/hints.ts` is SRC's again and is not edited. |
| UIL (merges at the end of wave 1) | Request (SRC-D24): `Wizard.tsx` and `NotificationBell.tsx` import `LoadingState` from `@/design-system/loading`, not the barrel; UIL owns both files and already edits them. SRC part 2 rebases on UIL's edits to `AddSourceSteps.tsx`, `WizardSourceFlow.tsx`, `design-system/index.ts`, `catalog.ts` and the design-system tests. New components follow L1 to L12 (no text-only "Loading", `LoadingGlyph` for button waits, no `animate-pulse`, static frames). SRC's `bundle-first-paint` case lands after UIL's. |
| UIG1 | State facts as glyph and words (`StatusDot`); chips only for labels. The source page follows it (6.6). |
| UIG2 (merges after SRC part 2) | Header rules H1 to H6 and the `menu` slot (SRC-D28); UIG2 moves the source page's overflow into `menu` at its merge or INT does. Zone spelling is `lib/time.ts`'s. One Demo indicator per page: the Sources page keeps its one `DemoNotice`; the Browse sheet keeps its own reason line (a sheet covering the page). |
| TOUR | Reserved anchor names: `data-tour="sources-browse"` on Browse connectors and `data-tour="catalogue-search"` on the search field; TOUR part 2 adds the attributes. |
| FIX | 4.10. |
| RBS | Edits `routes.py` first; SRC adds named functions only. |
| Orchestrator | Sign-offs in 4.11; PLAN question 3's default text lists the CrowdStrike SIEM Connector as a preset, which SRC holds (SRC-D3), so the question needs correcting before it goes to the user; the P1 ship-or-hold choice (SRC-D30). |

---

## 5. The presets

### 5.1 Shared seeds

* Syslog presets: `protocol: "tcp"` except P4 (`"udp"`, SRC-D25), `framing: "auto"` for TCP, a
  distinct `port` (5514 to 5519), `bind_host` left at the connector default. Step 1 of each says the
  backend must publish that port and protocol.
* CEF and LEEF presets: `format_hint` pinned (SRC-D5) and the ladder declared (`severity_scale_max`:
  10 for CEF and LEEF, 8 for FortiGate).
* Words or inverted ladders: `severity_value_map` onto 0 to 100 with no ceiling (P9, P10, P13).
* Every preset has a `role`; for a push preset the Console writes it to `config.role`. Traffic,
  audit and threat feeds are `events` (an Alerts push source makes a case for every record); only
  GuardDuty findings are `alerts`.
* HTTP presets (P13, P14, P16) say "TLS on when this source's address starts with https".
* Samples use documentation addresses (RFC 5737, `example.com`) and invented names.

### 5.2 Shipped presets

Mapping columns name the source field for: IP (`source_ip_field`), User, Host, Rule, Rule name
(`rule_name_field`), Severity, Time, Message. "Defaults" means the generic alias list finds the
field without a seed. "Time" names where the time comes from (4.2). Every preset was checked on
22 December 2026 against the pages in its "Verified against" line; items no public page settles are
in 5.5.

**P1 `paloalto-firewall-cef`: "Palo Alto Networks firewall (CEF)"**, vendor Palo Alto Networks,
category `firewall`, base `syslog`, capability `partly_mapped`, role `events`.
Config: `{protocol: tcp, port: 5514, framing: auto, format_hint: cef}`; ceiling 10 (the PAN-OS CEF
guide: severity 0 to 10, always 1 for traffic, config, User-ID, authentication and HIP logs);
mapping: defaults (CEF aliases give `source_ip` from `src`, `username` from `suser`, `host` from
`dvchost`, rule `signature_id`, rule name `name`, severity `severity`); time from `rt` or the IETF
header. Unmapped note: "Traffic logs have no detection rule, so their rule is the log subtype, such
as end, and their rule name is the log type." Keywords: `palo alto`, `pan-os`, `panos`, `ngfw`,
`firewall`, `cef`.
Steps:
1. Make sure the Agentic SOC backend publishes TCP port 5514. The Help Center page HTTP and syslog sources shows how.
2. In the firewall web interface, go to Device, Server Profiles, Syslog and add a profile.
3. Add a server with this Agentic SOC host, Transport TCP (or SSL with this listener's TLS files set), Port 5514 and Format IETF.
4. On the Custom Log Format tab, set each log type you send to the CEF format from Palo Alto Networks' CEF configuration guide for PAN-OS 10.0. Without it the firewall sends its own comma-separated format, which this preset does not map.
5. Go to Objects, Log Forwarding, add a profile that sends Traffic and Threat logs to the syslog profile, and select it on the Actions tab of your security policy rules.
6. For System and Config logs, go to Device, Log Settings and select the syslog profile.
Warnings: "Palo Alto Networks publishes CEF formats up to PAN-OS 10.0 and does not support them on
later releases, although they may still work. Send a test log after setup." / "A full CEF format can
exceed the 2,048 characters the Custom Log Format tab accepts. Keep the keys this preset reads: rt,
src, dst, suser, dvchost, act and cs1." / "Send only CEF to this source. A message in another format
is kept as text without fields."
Sample: `<14>1 2026-12-22T10:00:00Z pa-fw1 - - - - CEF:0|Palo Alto Networks|PAN-OS|11.1.0|Example Spyware Detection(19999)|THREAT|8|rt=Dec 22 2026 10:00:00 GMT deviceExternalId=000000000000 src=198.51.100.7 dst=10.0.0.5 spt=50123 dpt=443 proto=TCP suser=alice@example.com dvchost=pa-fw1 act=reset-both cs1Label=Rule cs1=allow-web cat=Example Spyware Detection(19999)`
Links: "Common Event Format (CEF) configuration guides", docs.paloaltonetworks.com (`/resources/cef`);
"Configure Syslog Monitoring" (PAN-OS 11.1), docs.paloaltonetworks.com. Verified against: "PAN-OS
10.0 CEF Configuration Guide (steps, formats, severity 0 to 10, rt format, 2,048-character note) and
the CEF guides page (no CEF guidance after PAN-OS 10.0)".

**P2 `fortinet-fortigate-cef`: "Fortinet FortiGate (CEF)"**, `firewall`, `syslog`, `partly_mapped`,
`events`. Config `{protocol: tcp, port: 5515, framing: auto, format_hint: cef}`; ceiling 8 (Fortinet's
CEF priority levels, 1 Debug to 8 Emergency); mapping defaults; time when it arrived (the CEF line's
header has no year and no zone). Unmapped note: "The time is when the event arrived, because
FortiGate's CEF header carries no year or time zone. The user and host are set only when the log
carries them." Keywords `fortinet`, `fortigate`, `fortios`,
`firewall`, `cef`.
Steps:
1. Make sure the Agentic SOC backend publishes TCP port 5515. The Help Center page HTTP and syslog sources shows how.
2. Open the FortiGate CLI and run `config log syslogd setting`.
3. Run `set status enable`, `set server` with this Agentic SOC host, `set port 5515`, `set mode reliable` (TCP), `set format cef`, then `end`.
4. Choose the logs to send with `config log syslogd filter`, setting the severity and the log types.
Warnings: "FortiOS 8.0 adds a custom log format. Keep CEF for this preset."
Sample: `<189>Dec 22 10:00:00 fgt1 CEF:0|Fortinet|FortiGate-60F|7.4.4,build2662|16384|utm:ips signature dropped|7|deviceExternalId=FGT60F0000000000 src=198.51.100.7 dst=10.0.0.5 spt=50123 dpt=443 proto=6 act=dropped cs1=Example.Exploit.Test cs1Label=attack FTNTFGTlevel=alert`
Links: FortiOS 7.4 CLI reference, `config log syslogd setting`; "CEF priority levels" (log message
reference), docs.fortinet.com. Verified against: "FortiOS 7.4 CLI reference (format options default,
csv, cef, rfc5424, json); FortiOS to CEF log field mapping guidelines (signature ID is the last five
digits of the log ID, severity reversed); CEF priority levels (8 highest)".

**P3 `checkpoint-log-exporter-cef`: "Check Point Log Exporter (CEF)"**, `firewall`, `syslog`,
`fields_mapped` (5.5 may change it), `events`. Config `{protocol: tcp, port: 5516, framing: auto,
format_hint: cef}`; ceiling 10 (5.5). Keywords `check point`, `checkpoint`, `log exporter`,
`firewall`, `cef`.
Steps:
1. Make sure the Agentic SOC backend publishes TCP port 5516. The Help Center page HTTP and syslog sources shows how.
2. On the Management Server or Log Server, open Expert mode.
3. Run `cp_log_export add name agentic-soc target-server` with this Agentic SOC host, then `target-port 5516 protocol tcp format cef`.
4. Apply it with `cp_log_export restart name agentic-soc`, or add `--apply-now` to the add command.
5. For TLS, add `encrypted true` with `ca-cert` and `client-cert`, and set this listener's protocol to TLS with a client CA.
Sample: `<134>1 2026-12-22T10:00:00Z cp-mgmt CheckPoint 1234 - - CEF:0|Check Point|VPN-1 & FireWall-1|Check Point|Log|Drop|5|act=Drop src=198.51.100.7 dst=10.0.0.5 spt=50123 dpt=3389 proto=6 suser=alice dvchost=cp-gw1`
Links: "Log Exporter Advanced Configuration in CLI" (R81 Logging and Monitoring Administration
Guide), sc1.checkpoint.com. Verified against that page (format options, TLS options); severity range
and time in 5.5.

**P4 `cisco-asa-syslog`: "Cisco ASA (syslog)"**, `firewall`, `syslog`, `message_only`, `events`.
Config `{protocol: udp, port: 5517, format_hint: auto}`; no ceiling (severity comes from the syslog
priority on the 0 to 100 scale). Unmapped note: "Stored and searchable as text. The ASA puts
addresses inside the message, so they are not extracted yet." Keywords `cisco`, `asa`,
`firepower`, `firewall`.
Steps:
1. Make sure the Agentic SOC backend publishes UDP port 5517. The Help Center page HTTP and syslog sources shows how.
2. Turn logging on with `logging enable`.
3. Add this Agentic SOC host with `logging host`, naming the interface that reaches it and `udp/5517`.
4. Set the level to send, for example `logging trap informational`.
Warnings: "If you choose TCP instead, also run `logging permit-hostdown`. Without it the ASA blocks
new connections through the firewall whenever it cannot reach Agentic SOC, for example while Agentic
SOC restarts." / "UDP can lose messages while Agentic SOC restarts."
Sample: `<166>Dec 22 2026 10:00:00: %ASA-6-302013: Built inbound TCP connection 1001 for outside:198.51.100.7/50123 (198.51.100.7/50123) to inside:10.0.0.5/443 (10.0.0.5/443)`
Links: "Cisco Secure Firewall ASA Series General Operations CLI Configuration Guide, 9.22", logging
chapter, www.cisco.com; "Cisco Secure Firewall ASA Series Syslog Messages", www.cisco.com.
Verified against: "ASA 9.22 general operations CLI guide (`logging enable`, `logging host` syntax,
`logging trap` levels 1 to 7 or names, TCP failure blocks new connections, `logging permit-hostdown`)
and message 302013 at level 6".

**P5 `generic-cef-syslog`: "Any CEF sender over syslog"**, `structured_log`, `syslog`,
`partly_mapped`, `events`. Config `{protocol: tcp, port: 5518, framing: auto, format_hint: cef}`;
ceiling 10. Unmapped note: "The time comes from rt or the syslog header when either carries a time
zone; otherwise it is when the event arrived." Keywords `cef`, `arcsight`, `common event format`,
`crowdstrike siem connector`, `syslog`.
Steps:
1. Make sure the Agentic SOC backend publishes TCP port 5518. The Help Center page HTTP and syslog sources shows how.
2. Set your product's syslog output to CEF.
3. Point it at this Agentic SOC host, TCP port 5518.
4. If your product sends CEF severity on a ladder other than 0 to 10, set the severity ladder maximum after saving.
Sample: `<14>Dec 22 10:00:00 sensor1 CEF:0|Example Corp|Example Sensor|2.1|1001|Suspicious login|7|rt=1797933600000 src=198.51.100.7 dst=10.0.0.5 suser=alice dvchost=sensor1 msg=Login from a new country`
Links: one `{label: "Vendor presets", href: "help:sources/presets", publisher: "Agentic SOC Help
Center"}` (no vendor owns CEF documentation we can allowlist; P6 and P15 do the same). Verified
against: the CEF parser of this release.

**P6 `generic-leef-syslog`: "Any LEEF sender over syslog"**, `structured_log`, `syslog`,
`partly_mapped`, `events`. Config `{protocol: tcp, port: 5519, framing: auto, format_hint: leef}`;
ceiling 10; mapping `rule_field: event_id`, `severity_field: sev`. Unmapped note: "LEEF has no
standard rule name, so the rule is the header event ID. Host is mapped only when the sender adds it."
Keywords `leef`, `qradar`, `log event extended format`, `syslog`.
Steps: 1. Make sure the Agentic SOC backend publishes TCP port 5519. The Help Center page HTTP and
syslog sources shows how. 2. Set your product's syslog output to LEEF 1.0 or 2.0. 3. Point it at this
Agentic SOC host, TCP port 5519.
Sample: `<13>Dec 22 10:00:00 app1 LEEF:2.0|Example Corp|Example App|1.0|LoginFailed|^|src=198.51.100.7^dst=10.0.0.5^usrName=alice^sev=6^devTime=Dec 22 2026 10:00:00 UTC`
Verified against: the LEEF parser of this release.

**P7 `aws-guardduty-s3`: "Amazon GuardDuty findings (S3 export)"**, `threat_finding`, `s3`,
`partly_mapped`, `alerts`. Config `{mode: sqs-notification, format_hint: auto}`; ceiling 10
(severity 1.0 to 10.0); mapping `rule_field: type`, `rule_name_field: title`, `severity_field:
severity`, `source_ip_field: service.action.networkConnectionAction.remoteIpDetails.ipAddressV4`,
`host_field: resource.instanceDetails.instanceId`, `user_field: resource.accessKeyDetails.userName`,
`time_field: updatedAt`, `message_field: description`. Unmapped note: "The address is mapped for
network connection findings only. Port probe and API call findings keep it elsewhere. The host and
user are set only on findings about instances or access keys." Keywords `aws`, `amazon`,
`guardduty`, `findings`, `s3`.
Steps:
1. Create or choose an S3 bucket and a KMS key in the same Region, and attach the key policy and bucket policy from the GuardDuty guide.
2. In the GuardDuty console, go to Settings, Findings export options, S3 bucket, Configure now, and enter the bucket ARN and the KMS key ARN.
3. Set Frequency for updated findings. The default is every 6 hours; 15 minutes or 1 hour is quicker.
4. On the bucket, add an event notification for object created events on the path GuardDuty writes to, sent straight to an SQS queue (not through SNS).
5. Give Agentic SOC an IAM identity with `sqs:ReceiveMessage` and `sqs:DeleteMessage` on the queue, `s3:GetObject` on the findings path and `kms:Decrypt` on the key.
Warnings: "Keep the discovery mode on the notification queue. GuardDuty names its files at random, so
list mode would miss files." / "GuardDuty sends an updated finding again with the same ID. Agentic SOC
keeps the first copy, so a case does not show a finding's later activity. Open the finding in
GuardDuty for its latest count."
Sample (one line): `{"schemaVersion":"2.0","accountId":"111122223333","region":"eu-west-1","id":"a1b2c3d4e5f60718293a4b5c6d7e8f90","type":"UnauthorizedAccess:EC2/SSHBruteForce","title":"198.51.100.7 is performing SSH brute force attacks against i-0abc123.","description":"198.51.100.7 is performing SSH brute force attacks against i-0abc123. Brute force attacks are used to gain unauthorized access to your instance by guessing the SSH password.","severity":5.0,"createdAt":"2026-12-22T09:55:00.000Z","updatedAt":"2026-12-22T10:00:00.000Z","resource":{"resourceType":"Instance","instanceDetails":{"instanceId":"i-0abc123"}},"service":{"action":{"actionType":"NETWORK_CONNECTION","networkConnectionAction":{"connectionDirection":"INBOUND","protocol":"TCP","localPortDetails":{"port":22},"remoteIpDetails":{"ipAddressV4":"198.51.100.7"}}},"count":1}}`
`sample_content_type`: none (object store). Links: "Exporting generated GuardDuty findings to Amazon
S3 buckets"; "Severity levels of GuardDuty findings"; "Event message structure" (Amazon S3).
Verified against: "those three AWS pages (UUID object names, SSE-KMS, 15 minutes, 1 hour and 6
hours, severity 1.0 to 10.0, URL-encoded keys), GuardDuty finding details (Count, Updated at) and the
API reference for Action, NetworkConnectionAction and PortProbeAction".

**P8 `aws-cloudtrail-s3`: "AWS CloudTrail (S3)"**, `cloud_audit`, `s3`, `partly_mapped`, `events`.
Config `{mode: sqs-notification, format_hint: auto, records_path: Records}`; no ceiling; mapping
`rule_field: eventName`, `rule_name_field: eventName`, `user_field: userIdentity.arn`,
`source_ip_field: sourceIPAddress`, `message_field: eventSource`; time from the `eventTime` alias.
Unmapped note: "CloudTrail records have no host or severity. The address is sometimes a service
name, such as an AWS service acting for you." Keywords `aws`, `amazon`, `cloudtrail`, `audit`, `s3`.
Steps:
1. Use a trail that delivers its log files to an S3 bucket.
2. On the bucket, add an event notification for object created events, sent straight to an SQS queue, with the prefix your trail writes under: the trail's own prefix if it has one, then `AWSLogs/`, then the organisation ID for an organisation trail, then your account ID and `/CloudTrail/`. The prefix leaves out digest and Insights files.
3. Give Agentic SOC an IAM identity with `sqs:ReceiveMessage` and `sqs:DeleteMessage` on the queue, `s3:GetObject` on the trail's objects, and `kms:Decrypt` when the trail uses a KMS key.
4. Keep Records list field set to Records.
Warnings: "Keep the discovery mode on the notification queue. CloudTrail can deliver a file after a
later one, and list mode would skip it." / "An organisation trail needs one notification per member
account's prefix, or one on the organisation's prefix."
Sample: `{"Records":[{"eventVersion":"1.08","userIdentity":{"type":"IAMUser","arn":"arn:aws:iam::111122223333:user/alice","userName":"alice"},"eventTime":"2026-12-22T10:00:00Z","eventSource":"iam.amazonaws.com","eventName":"CreateAccessKey","awsRegion":"eu-west-1","sourceIPAddress":"198.51.100.7","eventID":"0f1e2d3c-4b5a-6978-8091-a2b3c4d5e6f7","eventType":"AwsApiCall"},{"eventVersion":"1.08","userIdentity":{"type":"IAMUser","arn":"arn:aws:iam::111122223333:user/bob","userName":"bob"},"eventTime":"2026-12-22T10:00:05Z","eventSource":"signin.amazonaws.com","eventName":"ConsoleLogin","awsRegion":"eu-west-1","sourceIPAddress":"203.0.113.9","eventID":"1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809","eventType":"AwsConsoleSignIn"}]}`
Links: "Getting and viewing your CloudTrail log files"; "Event message structure" (Amazon S3).
Verified against: "Getting and viewing your CloudTrail log files (object name layout with the
optional prefix and the organisation ID, gzip, duplicate events share an eventID) and Amazon S3's
event message structure (URL-encoded keys, eventTime)".

**P9 `gcp-audit-pubsub`: "Google Cloud audit logs (Pub/Sub)"**, `cloud_audit`, `gcp_pubsub`,
`partly_mapped`, `events`. Config `{format_hint: json, severity_value_map: {"default": 0, "debug": 0,
"info": 10, "notice": 10, "warning": 50, "error": 75, "critical": 90, "alert": 90, "emergency": 100}}`;
no ceiling; mapping `user_field: protoPayload.authenticationInfo.principalEmail`, `source_ip_field:
protoPayload.requestMetadata.callerIp`, `rule_field: protoPayload.methodName`, `rule_name_field:
protoPayload.methodName`, `severity_field: severity`, `message_field: logName`; time from the
`timestamp` alias. Unmapped note: "Audit entries have no host field." Keywords `google`, `gcp`,
`google cloud`, `audit`, `pub/sub`.
Steps:
1. Create a Pub/Sub topic and a pull subscription for Agentic SOC.
2. In Logs Router, choose Create sink, select Cloud Pub/Sub topic and your topic, and include the audit logs with the filter `logName:"cloudaudit.googleapis.com"`.
3. Grant the sink's writer identity the Pub/Sub Publisher role on the topic.
4. Give Agentic SOC a service account with the Pub/Sub Subscriber role on the subscription.
Warnings: "Data Access audit logs are off by default for most services. The sink carries only the
audit logs your projects write."
Sample: `{"protoPayload":{"@type":"type.googleapis.com/google.cloud.audit.AuditLog","authenticationInfo":{"principalEmail":"alice@example.com"},"requestMetadata":{"callerIp":"198.51.100.7"},"serviceName":"iam.googleapis.com","methodName":"google.iam.admin.v1.CreateServiceAccountKey"},"insertId":"abc123","resource":{"type":"service_account"},"timestamp":"2026-12-22T10:00:00Z","severity":"NOTICE","logName":"projects/example-project/logs/cloudaudit.googleapis.com%2Factivity"}`
Links: "Route logs to supported destinations: Pub/Sub", docs.cloud.google.com; "Configure Data
Access audit logs", docs.cloud.google.com. Verified against: "both pages (one LogEntry per message,
Create sink steps, `roles/pubsub.publisher`; Data Access audit logs disabled by default except some
BigQuery services, Admin Activity logs always on)"; the filter text in 5.5.

**P10 `azure-resource-logs-eventhubs`: "Azure resource and activity logs (Event Hubs)"**,
`cloud_audit`, `azure_event_hub`, `partly_mapped`, `events`. Config `{format_hint: json,
records_path: records, severity_value_map: {"verbose": 0, "informational": 10, "information": 10,
"warning": 50, "error": 75, "critical": 90}}`; no ceiling; mapping `rule_field: operationName`,
`rule_name_field: operationName`, `source_ip_field: callerIpAddress`, `severity_field: level`,
`message_field: resultType`; time from `time`. Unmapped note: "The caller is in an identity object
that differs by service, so the user is not mapped." Keywords `azure`, `microsoft`, `activity log`,
`diagnostic settings`, `event hubs`.
Steps:
1. Create an Event Hubs namespace and an event hub.
2. On the resource, or in Monitor, Activity log, Export Activity Logs, add a diagnostic setting with Stream to an event hub.
3. On the event hub, add a shared access policy with Listen only and copy its connection string.
4. Keep Records list field set to records.
Sample: `{"records":[{"time":"2026-12-22T10:00:00.0000000Z","resourceId":"/SUBSCRIPTIONS/00000000-0000-0000-0000-000000000000/RESOURCEGROUPS/RG-1/PROVIDERS/MICROSOFT.KEYVAULT/VAULTS/KV-1","operationName":"VaultGet","category":"AuditEvent","resultType":"Success","callerIpAddress":"198.51.100.7","level":"Informational"}]}`
Links: "Stream Azure monitoring data to an event hub" (updated 18 November 2026); "Azure resource
logs supported services and schemas" (updated 22 September 2026). Verified against both (the
`records` envelope, the common schema with `level` one of Informational, Warning, Error, Critical).

**P11 `entra-id-eventhubs`: "Microsoft Entra ID sign-in and audit logs (Event Hubs)"**, `identity`,
`azure_event_hub`, `partly_mapped`, `events`. Config `{format_hint: json, records_path: records}`;
mapping `rule_field: operationName`, `rule_name_field: operationName`, `source_ip_field:
callerIpAddress`, `user_field: properties.userPrincipalName`, `message_field: resultDescription`;
time from `time`. Unmapped note: "Audit records keep the acting user under initiatedBy, so only
sign-ins map the user." Keywords `microsoft`, `entra`, `azure ad`, `sign-in`, `identity`.
Steps:
1. Sign in to the Microsoft Entra admin center as at least a Security Administrator.
2. Go to Entra ID, Monitoring & health, Diagnostic settings, and choose Add diagnostic setting.
3. Select AuditLogs and SignInLogs. Non-interactive and service principal sign-ins can be 5 to 10 times larger.
4. Select Stream to an event hub and choose the subscription, namespace and event hub. Both must belong to the tenant whose logs you stream.
5. On the event hub, add a shared access policy with Listen only and copy its connection string.
Warnings: "If SignInLogs is not offered, check your tenant's Microsoft Entra licence. Audit logs
stream either way." / "Logs can take a while to start arriving after you save the setting."
Sample: `{"records":[{"time":"2026-12-22T10:00:00Z","operationName":"Sign-in activity","category":"SignInLogs","resultType":"50126","resultDescription":"Invalid username or password.","callerIpAddress":"198.51.100.7","properties":{"userPrincipalName":"alice@example.com","appDisplayName":"Example App"}}]}`
Links: "Stream Microsoft Entra logs to an event hub" (updated 26 February 2026); "How to configure
Microsoft Entra diagnostic settings" (updated 7 December 2026). Verified against both (role, menu
path, categories, the 5 to 10 times note, tenant association, up to three days to appear); record
field names in 5.5.

**P12 `defender-xdr-eventhubs`: "Microsoft Defender XDR events (Event Hubs)"**, `endpoint`,
`azure_event_hub`, `partly_mapped`, `events`. Config `{format_hint: json, records_path: records}`;
mapping `rule_field: category`, `rule_name_field: properties.ActionType`, `host_field:
properties.DeviceName`, `user_field: properties.InitiatingProcessAccountName`, `source_ip_field:
properties.RemoteIP`; time from `time`. Unmapped note: "Each event table names its fields
differently; this mapping fits the device network events table. Severity is only on alert tables."
Keywords `microsoft`, `defender`, `mde`, `xdr`, `endpoint`, `streaming api`.
Steps:
1. Sign in to the Microsoft Defender portal as a Security Administrator or higher.
2. Go to the Streaming API settings, choose Add, then Forward events to Azure Event Hub.
3. Enter the event hub name and the namespace resource ID (on the namespace's Properties tab).
4. Choose the event tables to stream and save.
5. On the event hub, add a shared access policy with Listen only and copy its connection string.
Warnings: "Microsoft marks parts of the streaming API as prerelease."
Sample: `{"records":[{"time":"2026-12-22T10:00:00Z","tenantId":"00000000-0000-0000-0000-000000000000","category":"AdvancedHunting-DeviceNetworkEvents","properties":{"DeviceName":"ws-042.example.com","ActionType":"ConnectionSuccess","RemoteIP":"198.51.100.7","RemotePort":443,"InitiatingProcessAccountName":"alice"}}]}`
Links: "Stream Microsoft Defender XDR events to Azure Event Hubs" (updated 5 December 2026);
"DeviceNetworkEvents table" (updated 5 December 2026). Verified against both (the `records`
envelope, `category` with the `AdvancedHunting-` prefix, the steps; `DeviceName`, `ActionType`,
`RemoteIP` and `InitiatingProcessAccountName`, no `AccountName` column).

**P13 `suricata-eve-http`: "Suricata alerts (EVE JSON over HTTP)"**, `ids`, `webhook`,
`fields_mapped`, `events`. Config `{auth_mode: bearer, format_hint: ndjson, severity_value_map:
{"1": 75, "2": 50, "3": 30, "*": 10}}`; no ceiling; mapping `rule_field: alert.signature_id`,
`rule_name_field: alert.signature`, `severity_field: alert.severity`, `host_field: host`; IP from
`src_ip`, time from `timestamp`. Keywords `suricata`, `eve`, `ids`, `ips`, `nids`.
`sample_content_type`: `application/x-ndjson`.
Steps:
1. Keep the eve-log output turned on in suricata.yaml, and list only `alert` under its `types`.
2. On the sensor, run Fluent Bit with a tail input on eve.json and the json parser. If eve.json also holds other types, add a `grep` filter with `Regex event_type ^alert$`.
3. Add a Fluent Bit http output with this Agentic SOC host and port, uri set to the address this source shows after you save, format `json_lines`, and a header `Authorization Bearer` followed by this source's token. Turn TLS on when this source's address starts with https.
Warnings: "Suricata priority 1 is the highest. This preset reads 1 as High, 2 as Medium, 3 as Low and
anything else as Informational." / "Without the types list or the grep filter, flow, DNS and other
records also arrive and are stored as events without a rule."
Sample: `{"timestamp":"2026-12-22T10:00:00.000000+0000","flow_id":1234567890,"event_type":"alert","src_ip":"198.51.100.7","src_port":50123,"dest_ip":"10.0.0.5","dest_port":80,"proto":"TCP","host":"sensor-1","alert":{"action":"allowed","gid":1,"signature_id":2018358,"rev":10,"signature":"ET HUNTING GENERIC SUSPICIOUS POST to Dotted Quad with Fake Browser 1","category":"Potentially Bad Traffic","severity":2}}`
Links: "EVE JSON format" and "Meta keywords" (priority) at docs.suricata.io; "HTTP output" and
"Grep" at docs.fluentbit.io. Verified against them (priority 1 to 255, 1 highest; the EVE timestamp
with an offset; the http output's `json_lines` format and `header`; the grep filter's `Regex KEY
REGEX`); what `alert.severity` carries in 5.5.

**P14 `zeek-json-http`: "Zeek logs (JSON over HTTP)"**, `network_monitor`, `webhook`,
`partly_mapped`, `events`. Config `{auth_mode: bearer, format_hint: ndjson}`; mapping `time_field: ts`,
`source_ip_field: id.orig_h`, `rule_field: note`, `message_field: msg`. Unmapped note: "Connection
logs have no rule or severity. Notice log entries map their note as the rule." Keywords `zeek`,
`bro`, `network`, `conn.log`, `nsm`.
Steps:
1. Load the `policy/tuning/json-logs` script in local.zeek so Zeek writes JSON logs.
2. On the sensor, run Fluent Bit with a tail input on the Zeek log files and the json parser.
3. Add a Fluent Bit http output as for Suricata: this host and port, uri set to this source's address, format `json_lines` and the bearer header. Turn TLS on when this source's address starts with https.
Sample: `{"ts":1797933600.123456,"uid":"CHhAvVGS1DHFjwGM9","id.orig_h":"198.51.100.7","id.orig_p":50123,"id.resp_h":"10.0.0.5","id.resp_p":443,"proto":"tcp","service":"ssl","duration":1.2}`
Links: "Zeek log formats", docs.zeek.org; "HTTP output", docs.fluentbit.io. Verified against both
(`policy/tuning/json-logs`, `ts` as an epoch number, `id.orig_h`).

**P15 `ecs-json-kafka`: "ECS JSON on Kafka (Logstash, Beats, Vector)"**, `log_pipeline`, `kafka`,
`fields_mapped`, `events`. Config `{format_hint: json}`; mapping defaults (the ECS aliases:
`source.ip`, `user.name`, `host.name`, `rule.id`, `rule.name`, `event.severity`, `@timestamp`,
`message`); a record without a time takes the Kafka message timestamp. `summary` adds "Declare the
severity ladder your pipeline uses." Keywords `ecs`, `kafka`, `logstash`, `beats`, `vector`,
`elastic common schema`.
Steps:
1. Point your pipeline's Kafka output at a topic, one ECS JSON document per message.
2. Enter the brokers, the topic and a consumer group in this source.
3. After saving, set the severity ladder maximum to the scale your events use.
Sample: `{"@timestamp":"2026-12-22T10:00:00Z","event":{"kind":"alert","severity":73,"action":"process-started"},"rule":{"id":"R-1001","name":"Encoded PowerShell"},"source":{"ip":"198.51.100.7"},"user":{"name":"alice"},"host":{"name":"ws-042"},"message":"powershell.exe -enc ..."}`
Links: the Help Center link described under P5. Verified against: the ECS alias list of this
release.

**P16 `log-shipper-http`: "Log shippers over HTTP (Fluent Bit, Vector)"**, `log_pipeline`,
`webhook`, `partly_mapped`, `events`. Config `{auth_mode: bearer, format_hint: ndjson}`; mapping
defaults. Unmapped note: "What maps depends on your records. ECS-shaped records map through the
default fields." Keywords `fluent bit`, `fluentbit`, `vector`, `http`, `shipper`, `ndjson`.
Steps:
1. Fluent Bit: add an http output with this host and port, uri set to this source's address, format `json_lines`, `json_date_key timestamp`, `json_date_format iso8601`, and a header `Authorization Bearer` followed by this source's token. Turn TLS on when this source's address starts with https.
2. Vector: add an http sink with uri set to this source's full address, `encoding.codec json`, `framing.method newline_delimited`, and `auth.strategy bearer` with this source's token.
Sample: `{"timestamp":"2026-12-22T10:00:00Z","host":"web-1","message":"Failed password for root from 198.51.100.7","source":{"ip":"198.51.100.7"},"user":{"name":"root"}}`
Links: "HTTP output", docs.fluentbit.io; "HTTP sink", vector.dev. Verified against both.

**P17 `windows-security-elastic`: "Windows Security events (Elastic Agent or Winlogbeat)"**,
`host_events`, `elasticsearch` (pull), `partly_mapped`, role `events` (the feed role).
`data_view_pattern: "logs-system.security-*,winlogbeat-*"`; mapping `rule_field: event.code`,
`rule_name_field: event.action`; the rest ECS defaults. `evidence_fields_extra`
(`WINDOWS_EVIDENCE_FIELDS`): `event.code`, `winlog.logon.type`, `winlog.event_data.LogonType`,
`winlog.event_data.SubjectUserName`, `winlog.event_data.TargetUserName`,
`winlog.event_data.TargetSid`, `winlog.event_data.MemberName`, `winlog.event_data.MemberSid`,
`winlog.event_data.ServiceName`, `winlog.event_data.PreAuthType`, `winlog.event_data.Status`,
`winlog.event_data.TicketEncryptionType`. Unmapped note: "Windows Security events have no severity.
The rule is the event ID, such as 4624 for a sign-in." Keywords `windows`, `security log`,
`winlogbeat`, `elastic agent`, `active directory`, `kerberos`, `4624`, `4768`.
Steps:
1. Collect the Windows Security channel with Elastic Agent's System integration or with Winlogbeat's security module.
2. Create a read-only API key limited to the indices `logs-system.security-*` and `winlogbeat-*`, as the API key field's help describes.
3. Keep the feed role Events: a cluster goes to an investigation on a signal.
Warnings: "Microsoft changed the layout of event 4768 in January 2025. Check the fields after your
first test."
Sample: an ECS document: `{"@timestamp":"2026-12-22T10:00:00Z","event":{"code":"4768","action":"kerberos-authentication-ticket-requested","outcome":"success"},"host":{"name":"dc-01"},"source":{"ip":"198.51.100.7"},"user":{"name":"alice"},"winlog":{"channel":"Security","event_data":{"TargetUserName":"alice","PreAuthType":"0","TicketEncryptionType":"0x17","Status":"0x0"}}}`
(Shown in the catalogue and Browse; a pull source has no parse preview.)
Links: "Winlogbeat exported fields, security module" (8.19), "System integration", www.elastic.co.
Verified against them (`winlog.logon.type`; the System integration collects the Security channel);
the data stream name and field names in 5.5.

### 5.3 Category per preset and group headings

| Category | Mark key | Group heading | Presets |
|---|---|---|---|
| `firewall` | `firewall` | Firewalls | P1, P2, P3, P4 |
| `endpoint` | `endpoint` | Endpoint | P12 |
| `identity` | `identity` | Identity and sign-in | P11 |
| `cloud_audit` | `cloud_audit` | Cloud | P8, P9, P10 |
| `threat_finding` | `threat_finding` | Cloud | P7 |
| `ids` | `ids` | Network monitoring | P13 |
| `network_monitor` | `network_monitor` | Network monitoring | P14 |
| `host_events` | `host_events` | Operating systems | P17 |
| `structured_log` | `structured_log` | Standard formats | P5, P6 |
| `log_pipeline` | `log_pipeline` | Log pipelines | P15, P16 |

Group order: Firewalls, Endpoint, Identity and sign-in, Cloud, Network monitoring, Operating
systems, Standard formats, Log pipelines. A group with no shipped preset is not shown. A category
mark whose presets are all held is still drawn (policy 7.1 point 2) and still in the catalogue.

### 5.4 Held (not shipped), with reasons

| Held | Reason | Follow-up (ROADMAP) |
|---|---|---|
| CrowdStrike Falcon SIEM Connector | Vendor steps need a customer sign-in to check; the generic CEF preset covers its CEF output | Revisit with a tenant |
| GitHub audit log streaming | Posts to `/services/collector`, which Agentic SOC does not serve (KEYGUIDE F9, D14) | HEC alias path |
| Stock HEC senders (Fluent Bit `splunk` output, Splunk forwarders) | Same | HEC alias path |
| OpenTelemetry Collector | Its HTTP exporter sends OTLP, one nested document per request; needs an OTLP unwrap | OTLP envelope |
| AWS VPC Flow Logs | Space-delimited text with a header line | Delimited parser |
| PAN-OS default CSV | Comma-separated per log type | Delimited parser or a key=value custom format |
| CrowdStrike Falcon Data Replicator | Its SQS message is not an S3 `ObjectCreated` notification | FDR message shape |
| Okta event hooks | One-time verification handshake | Webhook verification |
| Cisco ASA with fields | Addresses are inside the message text | ASA message id parser |

A preset moved here at build time (5.5, SRC-D30) gets a row with its reason; its docs table row,
test table row and every count follow the data.

### 5.5 Build checks (SRC-D18)

| Preset | What no public page settled on 22 December 2026 | If the check fails |
|---|---|---|
| P2 | Whether FortiGate CEF lines carry `FTNTFGTeventtime` (epoch nanoseconds) and `FTNTFGTtz` | If they do, `message_time_ms` also reads `FTNTFGTeventtime`, P2's time comes from the message and its note changes; otherwise nothing changes |
| P3 | Check Point Log Exporter's CEF severity range, and whether its line carries `rt` or an RFC 5424 header with a zone | Set the ceiling to the documented maximum; without a readable time, `partly_mapped` with P2's kind of note |
| P9 | The sink filter `logName:"cloudaudit.googleapis.com"` against the Cloud Audit Logs page | Replace the filter text |
| P11 | The sign-in record field names in Event Hubs (`properties.userPrincipalName`, `callerIpAddress`, `resultDescription`) against the Azure Monitor sign-in log schema | Change the mapping paths and the sample |
| P13 | That EVE `alert.severity` carries the rule's priority (the EVE page shows the field but does not define it) | Remove the map and the warning; severity left unmapped, `partly_mapped` |
| P17 | The data stream name `logs-system.security-*` and the `winlog.event_data` names against Microsoft's event 4768 and 4624 pages | Change the pattern, the evidence paths and step 2 |

The builder records each result (URL and date) in the preset's `verified_against` and in the part 1
hand-off. A preset that cannot be settled moves to 5.4.

---

## 6. Console

### 6.1 The catalogue (`ConnectorPicker.tsx`)

Props: `connectors: ConnectorManifest[]`, `onSelect(manifest)`, `onSelectPreset(preset, manifest)`,
`showPlanned?: boolean` (default true). Browse passes handlers that open the detail view; the Add
flow passes handlers that start the flow. The cards are the same in both.

Layout, top to bottom:
1. Search field, placeholder and label "Search products and connectors". A visually hidden
   `role="status"` line reads "{n} products and connectors match" ("1 product or connector matches")
   while the query is not empty.
2. Product groups (5.3 order, empty groups left out), each an `h3` (or the level below the step
   heading, as today) and a grid of preset cards. Only presets whose `base_type` manifest is present
   are listed.
3. A muted line "Or choose a connector" before the connector groups (existing six groups).
4. When `showPlanned`: a muted heading "Not built yet" and an inline list of `notBuiltYet(connectors)`
   (SRC-D19) with their marks, in the mark catalogue's order, followed by the sentence in section 10.
   Not focusable, not buttons. When the list is empty the heading is not shown.
5. The trademark notice (section 10), muted, 12px.

Card: one bordered button (existing classes) with no inner chip: the mark at `size-6` in
`text-foreground` (presets: `CategoryMark`; connectors: `SourceMark`), then the title
(`line-clamp-2`), a line with the ingest word of the base connector (existing `ingestWord`) and, for a
preset, the capability glyph and word (`CircleCheck` "Fields mapped", `CircleDashed` "Partly mapped",
`AlignLeft` "Message only", glyphs `aria-hidden`), then the summary or the description's first
sentence in full with `line-clamp-3` (no code cut; `oneLine` keeps its export for other callers but
the card no longer uses its 90-character cut). "Not read by this backend yet" shows for a connector
whose manifest has `read_support === 'not_yet'` (KGD C2), replacing the local `NOT_READ_YET` set.

Search: the query is split on spaces; a card matches when every token is a substring of its
haystack (lower case). Preset haystack: name, vendor, keywords, category heading, base connector
display name, ingest word. Connector haystack: display name, source type, description, ingest word,
group heading. "palo" finds P1 only; "syslog" finds the Syslog connector and the syslog presets;
"okta" finds nothing and shows "No product or connector matches. Try another word, or send any
format through Generic Webhook or Syslog."

Keyboard: the existing roving tab index spans product cards then connector cards (Arrow keys, Home,
End, Enter; ArrowDown from search to the first card; Enter in search chooses the first match).

### 6.2 Add a source with a preset (`AddSourceSteps.tsx`, `presets.ts`, `PresetSetup.tsx`)

`applyPreset(draft, preset, manifest): SourceDraft` (pure, `soc/sources/presets.ts`):
* `config`: `{...draft.config, ...preset.config, preset_id: preset.id}`, plus `role: preset.role`
  when the base connector is a push receiver. Manifest defaults are not written into `config` (as
  today, `draftFrom` leaves them out and the receiver applies them), so the saved body holds only what
  the person or the preset set.
* `mappings[k] = preset.field_mapping[k]` for each key present.
* `severityScaleMax = String(preset.severity_scale_max)` when set.
* pull: `pattern = preset.data_view_pattern`; the role is remembered for the Choose data step.
* `displayName = preset.name`; the caller sets `id = newSourceId(preset.name)`.

Flow changes:
* Choosing a preset card runs `choosePreset`: the draft above, the step Connect (pull) or Configure
  (push), and `preset` kept in state.
* Connect and Configure begin with `PresetSetup`: a `Callout` (info) titled "Started from the
  {name} preset" with "Its settings are filled in. Change anything that differs for your setup." and
  a link button "Use the plain connector instead". It resets the draft to the bare manifest, removes
  `preset_id`, keeps the ID, and resets the name to the connector's name unless the person changed it
  from the preset's name. Below it a disclosure "Set up {vendor} to send", open by default: the
  ordered steps (code spans rendered through `whats-new/InlineText.tsx`, the renderer KGD-D25 also
  uses, text nodes only), the warnings as `Callout` warning lines, the links (label, publisher,
  external-link glyph, `rel="noreferrer"`, `target="_blank"`), and "Verified on {day} against
  {verified_against}." (`t.day(verified_on, {year: 'always'})`).
* Push Configure adds `PushRoleSection` (6.3) after the connection fields.
* Syslog Configure and Delivery show one line computed from the draft: "Senders reach this source
  only once the Agentic SOC backend publishes {UDP|TCP} port {port}." with a link "How to publish the
  port" to the Help Center's HTTP and syslog sources article (`#publish-the-port`).
* Editing a saved source whose `preset_id` names a known preset of the same base type shows only the
  disclosure "Set up {vendor} to send", closed, without the callout.
* Syslog port conflict: `draftProblems` gains a problem when another enabled syslog source (from the
  new `sources` prop, leaving out the source being edited by id) has the same port, the same socket
  class (`udp`, or `tcp` and `tls` together) and an overlapping bind address (equal, or either is
  `0.0.0.0` or `::`), with unsaved values read as the manifest defaults (port 514, `udp`,
  `0.0.0.0`): "{other name} already listens on {TCP or UDP} port {port}. Choose another port." The
  server does not check this; the receiver's R4 check reports a listener that could not bind.
* Server errors map to fields: `source_preset_unknown` to the catalogue step's error line,
  `source_records_path_invalid` to Records list field, `source_severity_map_invalid` to the Severity
  values line.
* Choose data (pull preset): when the test has no role suggestion for the new feed, the preset's
  role is pre-selected with `suggestedWhy` "Suggested by the {name} preset."
* Field mapping (push) adds `ParsePreviewPanel` titled "Check the mapping": the preset's sample in a
  read-only `CodeBlock` with "Preview the sample", or an empty textarea "Paste a sample payload" when
  there is no preset; a "Use my own payload" button swaps to the textarea. Preview sends
  `{source_type, config: draftConfig(draft, manifest), payload, content_type?,
  severity_scale_max?}` (the last only when SRC-D21 applies). Result as in the Delivery step plus two
  lines per event: "Severity {word}" (from `severity_id`: 0 Unknown, 1 Informational, 2 Low, 3
  Medium, 4 High, 5 Critical, 6 Fatal) and the time line by `time_source`: "Time {t.eventTime}"
  (record), "Time {t.eventTime}, read from the message" (message), "Time: when the queue received
  it" (transport), "Time: when it arrived (the record has no time Agentic SOC can read)" (received).
* `SeveritySection` shows, for a push source with a `severity_value_map`, "Severity values: {k}
  reads as {v}, {k} as {v}, anything else as {v}." with a "Remove" button (sets the key to `null`).
  It is not shown for a pull source.
* Review adds rows: "Started from" ({preset name}); "Records are" (Alerts, Events, or "Not chosen")
  for push; "Severity ladder maximum" when set; for a preset with `evidence_fields_extra`, "Evidence
  fields" with one of the three values in section 10.
* Delivery step's payload textarea starts with the preset's sample.
* `saveDraft` is unchanged: `preset_id`, `role`, `records_path` and `severity_value_map` travel in
  `config`.

`AddSourceFlow` and `WizardSourceFlow` pass `sources: SourceInstance[]` (the Sources page and the
wizard already hold them).

### 6.3 Push role (`sections/PushRoleSection.tsx`)

A `RadioGroup` titled "What this source sends", options Alerts and Events, with the existing help
strings (`ROLE_HELP_FIXED.alerts`, `eventsRoleHelp(mode, floor)` exported from `FeedsSection.tsx`
for reuse; both already exist). With no `config.role`: no option selected and the line "Not chosen
yet. Until you choose, a cluster from this source goes to an investigation when its routing score
reaches the floor." Choosing writes `config.role`. With Alerts chosen, a warning line under the
group: "Each record becomes its own case. Choose Events for traffic, audit and other high-volume
logs." Shown in the push Configure step and on the Configuration tab of a push source (read only
for a Demo source, as other sections). A saved `ignore` role (API only) shows "Ignore: its events
are dropped at ingest." with a third radio.

### 6.4 Browse connectors (`browse/BrowseConnectors.tsx`, `browse/ConnectorDetail.tsx`)

Entry: on the Sources page, an outline button "Browse connectors" (glyph `Blocks`) wherever Add
source is not offered: in the header `actions` in Demo Mode (`demoManaged`) or for a viewer without
`sources:manage`, and beside "Ask a SOC administrator to connect a source." on the empty Sources
page. In Demo the `DemoNotice` reads "These sources are managed for you. Browse connectors to see
what Agentic SOC can connect." The button opens a lazy `SideSheet` (kind `task`, width `xl`), title
"Connectors", description "What Agentic SOC can read or receive." and the reason line: Demo: "Demo
Mode manages the sources, so nothing here can be connected now."; without permission: "Ask a SOC
administrator to connect one."

Body: `ConnectorPicker`. Choosing a card shows `ConnectorDetail` in the same sheet:
* A back button "All connectors" (focus returns to the chosen card).
* Title, the mark, the ingest word, the capability glyph and word with its explanation (section 10)
  or `unmapped_note`.
* "What it maps": a definition list of Address, User, Host, Rule, Rule name, Severity, Time, Message
  with the seeded field, "The default fields", or "Not mapped"; Time names its source as in 5.2
  ("From rt or the syslog header", "When it arrived").
* "Set up {vendor} to send": the same block as 6.2.
* "Sample": the sample in a `CodeBlock` labelled "Synthetic sample". For a push preset and a viewer
  with `sources:manage`, "Preview the sample" runs the parse preview (draft, $0, never ingested) and
  shows the result as in 6.2.
* For a connector card: its full description, its fields (label, and "Secret" for secret fields),
  and `<div data-slot="connector-guides"><GuideSlot manifest={m} /></div>` (KGD C1).
* The footer: a primary button "Connect" with `aria-disabled="true"` (focusable, does nothing) and
  the reason line visible next to it (same text as the sheet's reason line), linked by
  `aria-describedby`.

### 6.5 Sources list (`pages/Sources.tsx`)

* Type cell: the mark without the bordered chip (`size-4`, `text-muted-foreground`), then the label.
* Row mark and phone list mark: `SourceOrPresetMark`, the preset's category mark when
  `config.preset_id` names a known preset of the source's type in the loaded manifests (SRC-D13),
  else the source mark.

### 6.6 Source page (`SourcePage.tsx`, `page/OverviewTab.tsx`, `page/ConfigurationTab.tsx`, `page/tabs.tsx`)

* Header (SRC-D28): `PageHeader` with `back={{ label: 'All sources', href: '#/sources' }}`,
  `title={name}`, `controls` = the status `StatusDot` with its word, `actions` = **Test now**
  (filled, `sources:manage`) or **Open in Logs** (outline, when Test now is not offered and the source
  can be browsed), then the **More actions** overflow (outline) holding Open in Logs (when Test now is
  the primary), Make primary, Turn on or Turn off, and Remove source. The icon chip, the meta line and
  the title badges are removed. The back link keeps the route-leave guard for an unsaved
  Configuration draft (PageHeader follows the router). A viewer without manage and without browse
  sees no actions.
* Overview: the Status panel becomes "About this source", a definition list, always rendered (the
  one home of these facts):
  * Status (dot, word, reason);
  * Connector ({display name});
  * Started from ("{preset name} preset" and a link button "Set up the sender" opening the 6.2
    disclosure in an `inspector` SideSheet) only when `preset_id` names a known preset of this type,
    or "A preset this version does not include" when it does not (the id is shown as code);
  * How it ingests ("Receives events" or "Pulls every {n} seconds");
  * Primary ("This is the primary source.") only when primary;
  * Role (pull: from its feeds; push: from `config.role`): "Alerts", "Events", or a warning
    `StatusDot` "Not declared" with a link "Choose in Configuration";
  * Last test ("{word}, {relative}" or "Not tested yet", plus ", changed since");
  * Held until their time (FIX, 4.10), only when any feed's `held_back.count` is above 0: "{n}
    events dated in the future are held until their time." ("At least {n} events ..." when any feed
    has `at_least`), with a link "See feeds" to the Feeds tab;
  * Read position (FIX), only when any feed's `cursor_ahead_seconds` is set: "A feed's read position
    is {ahead} in the future." with the same link.
  Findings, the key warning and the error disclosure follow unchanged.
* Feeds tab (`tabs.tsx`), in each feed's definition list after "Read up to": "Held until their time"
  with FIX's sentence "{n} events dated more than a minute ahead are held until their time; the latest
  is dated {time}." and "Counted {relative time}." when `held_back` is not `null` and its count is
  above 0; "Read position" with "The read position is {ahead} in the future." when
  `cursor_ahead_seconds` is set. Nothing when the key is `null` or absent (an older server).
* Test panel (`test/evidence.tsx`): a view for C24's evidence, one row per feed: the feed's pattern
  quoted as text, its count ("at least" when the check says so) and its latest time
  (`t.dayTime`). Any other evidence shape falls back to the generic view, as today.
* Configuration tab: above the sections, for a preset source, one muted line "Started from the {name}
  preset on {t.day(created_at)}." For a push source, `PushRoleSection`.
* Times (UIX V5): chart bucket labels use `${t.day(at, { year: 'auto' })}, ${t.clock(at, { seconds:
  false })}` (no zone); each chart caption says "Times in {t.label()}." once; every other zone print
  on the page uses `t.dayTime` (which ends with the same `t.label` spelling). In `OverviewTab.tsx`
  this changes the two chart axis label builders and the volume chart caption.

---

## 7. Logos and marks

### 7.1 Policy (into `docs/development/design-system.md`, "Source identity assets")

1. Vendor and product names appear in text only, as the name of a preset or a source type, never in
   a mark. No vendor logo, product icon, brand colour or trade dress ships.
2. A mark describes a category or a transport, never a vendor. Two presets in one category share the
   category mark.
3. No letterforms and no shape that traces or imitates a vendor logo. Each new or redrawn mark's
   review names the vendor logos it was compared against (tables 7.2 and 7.3).
4. Reserved source types keep their mark ids; their geometry is a category drawing, unique per id.
5. Every mark has its own silhouette: no two marks share an outline that a person would read as the
   same object at 16 px (a shield, a laptop, a monitor, a cloud). The reviewed mark sheet (7.5)
   records it.
6. The catalogue and the Help Center carry the trademark notice (section 10).
7. A deployment owner who wants vendor logos in their own Console needs an operator-supplied icon,
   which is not built (ROADMAP).

### 7.2 Redrawn (ids kept, geometry replaced, each unique)

| Mark id (kept) | New drawing (24 by 24, stroke 1.65, `currentColor`) | Compared against |
|---|---|---|
| `source.elasticsearch.segmented-orbit` | three index cards stacked and offset down to the right | Elastic cluster logo, the letter e |
| `source.sentinel.window-shield` | a radar sweep: a quarter circle with two inner arcs and a dot on the outer arc | Microsoft Sentinel logo, the Windows logo |
| `source.splunk.forward-chevrons` | three horizontal log lines of different lengths with a rising pulse line across them (no page outline) | Splunk wordmark and chevrons |
| `source.crowdstrike.falcon-wing` | a portrait tablet outline with a magnifying lens overlapping its lower corner | CrowdStrike falcon |
| `source.sentinelone.single-sentinel` | a desktop tower (tall rectangle with two short bars) with a pulse line beside it | SentinelOne mark |
| `source.defender.guard-window` | a laptop and a phone side by side with a check mark above them | Microsoft Defender shield, the Windows logo |
| `source.wazuh.triad-shield` | two stacked server units with a small eye on the top unit | Wazuh logo |
| `source.kafka.partition-stream` | three parallel lanes with tick marks and an arrow head on the right | Apache Kafka logo |
| `source.rabbitmq.rabbit-route` | a square hub, one line in from the left, two out to the right | RabbitMQ logo |
| `source.redis_streams.layered-stream` | a ribbon of two wavy lines with three dots between them | Redis logo (stacked layers) |

Labels stay ("Splunk source" names the type in text, which the policy allows).

### 7.3 New category marks (`CATEGORY_MARK_CATALOG`)

| Key | id | Label | Drawing |
|---|---|---|---|
| `firewall` | `category.firewall.brick-wall` | Firewall | a wall of three courses of bricks |
| `endpoint` | `category.endpoint.device-dot` | Endpoint | a laptop outline with a status dot on the screen (the only single laptop) |
| `identity` | `category.identity.person-card` | Identity and sign-in | a person (head circle, shoulders arc) inside a card |
| `cloud_audit` | `category.cloud_audit.cloud-check` | Cloud audit | a cloud outline (not the GCS cloud path) with a check mark (the only cloud with a mark inside) |
| `threat_finding` | `category.threat_finding.flag` | Threat finding | a flag on a pole |
| `ids` | `category.ids.tripwire` | Network detection | a horizontal line with a warning triangle above its centre |
| `network_monitor` | `category.network_monitor.lens-arrows` | Network monitoring | a magnifying lens over a two-way arrow |
| `host_events` | `category.host_events.monitor-list` | Operating system events | a monitor showing two list lines, on a stand (the only monitor) |
| `structured_log` | `category.structured_log.key-value` | Standard log format | a rounded page with three pairs of short and long bars (the only page outline) |
| `log_pipeline` | `category.log_pipeline.merge-arrow` | Log pipeline | three short lines on the left converging into one arrow on the right |

No mark may contain `<text>` or a letter-shaped path. Review compares each against the vendors whose
presets use it (firewall: Palo Alto Networks, Fortinet, Check Point, Cisco; endpoint: Microsoft;
identity: Microsoft Entra; cloud audit: AWS, Google Cloud, Azure; threat finding: Amazon GuardDuty;
ids: Suricata; network monitoring: Zeek; operating system events: Microsoft Windows; log pipeline:
Fluent Bit, Vector, Apache Kafka).

### 7.4 API and modules

* `design-system/assets/source-marks.ts`: the ten redraws; `SOURCE_MARK_BY_TYPE` built inside a
  `/* @__PURE__ */` call. No category data here.
* `design-system/assets/category-marks.ts` (new): `export type PresetMarkKey = 'firewall' | ... |
  'log_pipeline'` (the ten keys), `CategoryMarkDefinition` (as `SourceMarkDefinition` with
  `key: PresetMarkKey` instead of `sourceType`), `CATEGORY_MARK_CATALOG`, `CATEGORY_MARK_BY_KEY`
  (built inside a `/* @__PURE__ */` call).
* `design-system/category-mark.tsx` (new): `CategoryMark({ category, decorative, className })`, the
  same drawing rules as `SourceMark`; `data-category-mark` is its id. Imported as
  `@/design-system/category-mark`; the barrel does not re-export it or the catalogue.
* `soc/sources/PresetMark.tsx`: `SourceOrPresetMark({ source, manifests })`.
* `design-system/catalog.ts`: `DESIGN_SYSTEM_CATALOG.categoryAssets` lists the category marks; the
  existing `assets` array is unchanged.

### 7.5 The mark sheet

`docs/research/2026-12-round21/src/mark-sheet.html`, generated by a small script from both
catalogues, shows every mark at 16 px and 24 px in both themes and in forced colours, in a grid with
its id and label. The reviewer signs off in the part 2 as-built note that no two read as the same
object (policy point 5). The structural test in 13.2 guards against copies.

---

## 8. The 12 non-negotiables

| # | How this package holds it | Test |
|---|---|---|
| 1 | The Windows preset uses the Elasticsearch connector's existing read-only key rules and D9 check; its steps ask for a read-only key on its two patterns. No preset carries a secret value or a secret field key. | `test_connector_presets.py::test_no_preset_seeds_a_secret_field`; existing `test_source_key_posture.py` unchanged |
| 2 | Source writes stay audited before visible (`source.created` and `source.updated` with `changes`) on both routes; parse preview stays unaudited because it changes nothing. | `test_source_upsert_presets.py::test_preset_keys_are_in_the_audited_changes` |
| 3 | `decide()`, `engine/risk.py`, `engine/signatures.py`, `engine/case_manager.py` untouched. The resolver split (SRC-D23) changes only advisory bands, routing signals and counters; `risk.py` does not read severity; no decision logic reads `preset_id`. | `test_connector_presets.py::test_no_engine_module_reads_preset_id`; `test_severity_read_once.py::test_decide_and_risk_untouched` (file hashes against the base); the verdict-stability lane |
| 4 | Unwrapped records take ordinals from the prepared list in payload order, so a retried payload gives the same ids; the time chain and severity map never touch the record, so ids do not move; nothing is dropped (an envelope's non-dict items become message records; a non-CEF line on a CEF source becomes a text record); S3 keys are decoded so a key with a space no longer fails forever; a GuardDuty update is the same event, not a lost one. | `test_receivers_envelope.py`, `test_receivers_time_chain.py::test_event_ids_unchanged`, `test_s3_notification_keys.py`, `test_connector_presets.py::test_guardduty_update_is_the_same_event` |
| 5 | No chat change. | none |
| 6 | No model call anywhere in this package; Browse and previews are $0. SRC-D23 stops the routing severity signal firing on every event of a push source with a ceiling, so it lowers spend. | `test_parse_preview_presets.py::test_no_gateway_call` (gateway spy); `test_severity_read_once.py::test_routing_signal_does_not_fire_on_informational` |
| 7 | No model sees anything new. | none |
| 8 | Enrichment untouched. | none |
| 9 | Preset text is trusted copy authored in code, validated (no markup, no URLs in text) and rendered as text nodes with code spans only; links only to allowlisted https hosts under KGD's rule. Records from presets stay untrusted: unwrapped entries, mapped values and `raw_data` go through the existing fencing. Parse preview output is plain text. Samples are synthetic. | `test_connector_presets.py::test_text_rules`, `::test_links_allowlisted`, `::test_link_rule_matches_key_guides`; Vitest `presets.test.ts` renders steps without `dangerouslySetInnerHTML` |
| 10 | Default changes for existing sources: SRC-D9 (time 0 becomes a readable time) and SRC-D23 (a push source with a declared ceiling stops reading every event as Critical), both behind orchestrator sign-off and disclosed in What's new and known limitations. A new source is configured only when a person chooses a preset. Routing stays routing-only. | `test_receivers_time_chain.py`, `test_severity_read_once.py` |
| 11 | Part 1 lands with tests; the catalogue degrades to connectors only on an older server. | Vitest `ConnectorPicker.presets.test.tsx::older server` |
| 12 | No new index, table, KV namespace or dependency; additive manifest field and source config keys; the frozen Compose base is not edited (ports are an override, documented). | `npm ls` unchanged; no store change; `check_version.py` (frozen base hash) |

---

## 9. Demo behaviour ($0)

* Sources page (Admin, seeded Demo): the header shows "Browse connectors"; the notice reads "These
  sources are managed for you. Browse connectors to see what Agentic SOC can connect."
* Browse connectors: the full catalogue with the shipped presets (seventeen in eight groups when
  every build check passes; the counts are read from the data), nineteen connectors, the "Not built
  yet" list (the reserved types without a manifest, eleven on this tree) and the notice. Choosing
  "Palo Alto Networks firewall (CEF)" shows its steps (the first says to publish TCP port 5514),
  warnings, links, verified stamp, what it maps and the sample; "Preview the sample" shows one
  record: Source IP 198.51.100.7, user alice@example.com, host pa-fw1, rule "Example Spyware
  Detection(19999)", rule name THREAT, Severity High, and the sample's time (22 December 2026, 10:00
  UTC, in the viewer's zone) "read from the message". Connect is disabled with "Demo Mode manages the
  sources, so nothing here can be connected now." Nothing is saved, ingested or audited; no model is
  called; no listener binds.
* The Demo's own push sources keep their seeded history exactly: their RFC 3164 lines take the
  simulator's clock (4.2), and SRC-D23 does not change their bands (they are not `SourceInstance`s).
* Demo source marks: Splunk, Microsoft Entra ID (sentinel type), Elasticsearch and Wazuh show their
  redrawn marks on the list and source pages.
* The Demo source page shows the new header and About panel; no Demo source has a preset; the held
  rows do not show (FIX returns `null` in Demo Mode).
* Marks visible in the Demo: all ten category marks (preset cards) and all ten redrawn marks in
  Browse (five on connector cards, five in the Not built yet list).

---

## 10. Copy (every new sentence; British spelling, sentence case, no dashes, no retired word)

Catalogue:
* Search placeholder and label: "Search products and connectors"
* Status: "{n} products and connectors match" / "1 product or connector matches"
* Between groups: "Or choose a connector"
* No match: "No product or connector matches. Try another word, or send any format through Generic Webhook or Syslog."
* Capability words: "Fields mapped", "Partly mapped", "Message only"
* Capability explanations: "Address, user, host, rule, severity and time come from each record." / (partly: the preset's `unmapped_note`) / "Stored and searchable as text. Addresses, users and rules are not extracted yet."
* Not built yet heading: "Not built yet"; sentence: "Agentic SOC does not read these directly yet. Several of them can send through a preset above."
* Trademark notice: "Product names are trademarks of their owners. Agentic SOC uses them only to say which products it works with, and this implies no endorsement."

Add a source:
* Callout title: "Started from the {name} preset"; body: "Its settings are filled in. Change anything that differs for your setup."; button: "Use the plain connector instead"
* Disclosure: "Set up {vendor} to send"; stamp: "Verified on {day} against {verified_against}."
* Publish line: "Senders reach this source only once the Agentic SOC backend publishes {UDP|TCP} port {port}." link "How to publish the port"
* Port conflict: "{other} already listens on {TCP|UDP} port {port}. Choose another port."
* Role suggestion: "Suggested by the {name} preset."
* Panel: "Check the mapping"; buttons "Preview the sample", "Use my own payload", "Preview parse"; label "Synthetic sample"; textarea label "Paste a sample payload"
* Preview lines: "Severity {word}" (Unknown, Informational, Low, Medium, High, Critical, Fatal); "Time {time}"; "Time {time}, read from the message"; "Time: when the queue received it"; "Time: when it arrived (the record has no time Agentic SOC can read)"
* Severity values: "Severity values: {k} reads as {v}, {k} as {v}, anything else as {v}." button "Remove"
* Review rows: "Started from", "Records are", "Severity ladder maximum", "Evidence fields"; role value "Not chosen"; evidence values: "A copy of your global list as it is now, with {n} fields from the preset first. Later changes to the global list do not reach this source." / "... {m} of your global fields are left out, because a source holds at most 64." (appended when cut) / "Your global list already includes every field, so nothing is added."

Push role:
* Title: "What this source sends"; not chosen: "Not chosen yet. Until you choose, a cluster from this source goes to an investigation when its routing score reaches the floor."; Alerts warning: "Each record becomes its own case. Choose Events for traffic, audit and other high-volume logs."; ignore: "Ignore: its events are dropped at ingest."

Receiver fields (backend manifests):
* Records list field help: "Leave blank when each message is one record. When a message wraps its records in a list, enter the list's field name: Records for AWS CloudTrail, records for Azure diagnostic settings, Microsoft Entra ID and Microsoft Defender XDR."
* Syslog Message format help: "Auto reads the format of each message. Choose CEF, LEEF or key=value (cef, leef or kv) when every message from the sender uses it; a message in another format is kept as text."

Browse:
* Button "Browse connectors"; sheet title "Connectors"; description "What Agentic SOC can read or receive."
* Reasons: "Demo Mode manages the sources, so nothing here can be connected now." / "Ask a SOC administrator to connect one."
* Demo notice: "These sources are managed for you. Browse connectors to see what Agentic SOC can connect."
* Detail: "All connectors", "What it maps", "The default fields", "Not mapped", "From rt or the syslog header", "When it arrived", "Sample", "Synthetic sample", "Secret", "Connect"

Source page:
* Header: "More actions"
* Panel "About this source"; rows "Status", "Connector", "Started from", "How it ingests", "Primary", "Role", "Last test", "Held until their time", "Read position"
* Values: "{name} preset", "A preset this version does not include", "Receives events", "Pulls every {n} seconds" ("Pulls every second"), "This is the primary source.", "Alerts", "Events", "Not declared", link "Choose in Configuration", "Not tested yet", "{n} events dated in the future are held until their time." / "At least {n} events dated in the future are held until their time.", "A feed's read position is {ahead} in the future.", link "See feeds"
* Feeds tab (FIX's words, FIX's final text wins): "{n} events dated more than a minute ahead are held until their time; the latest is dated {time}.", "Counted {relative time}.", "The read position is {ahead} in the future."
* Button: "Set up the sender"; Configuration line: "Started from the {name} preset on {day}."
* Chart caption: "Times in {zone}."

Preset step common to syslog presets: "Make sure the Agentic SOC backend publishes {TCP|UDP} port {port}. The Help Center page HTTP and syslog sources shows how." (written out per preset in 5.2).

Errors (server): `source_preset_unknown` "This preset does not exist for this connector."
`source_records_path_invalid` "Records list field must be one field name: letters, digits and
underscores, up to 64 characters." or "Records list field applies only to receivers that take JSON
payloads." `source_severity_map_invalid` "Severity values must map up to 32 values to numbers from 0
to 1000." or "Severity values apply only to sources that receive events."

Loading: the catalogue is already loaded with the Sources page; the preview button shows
`LoadingGlyph size="xs"` while it waits and the result region keeps its height (L7, L8).

---

## 11. Accessibility

* Cards stay buttons in one roving tab stop; marks and capability glyphs are `aria-hidden`; the
  capability word is text. Group headings are real headings.
* The search result count is a polite status message, not focus-moving.
* `PresetSetup` disclosure is a `button` with `aria-expanded` and `aria-controls`; links say they
  open in a new tab through visually hidden text "(opens in a new tab)".
* Browse: opening the sheet moves focus to its title; choosing a card moves focus to the detail
  heading; "All connectors" returns focus to that card; closing returns focus to "Browse connectors".
  The disabled Connect button is focusable through `aria-disabled` (not `disabled`) so its reason is
  announced, and pressing it does nothing.
* `PushRoleSection` is a `RadioGroup` with a visible legend; the not-chosen sentence and the Alerts
  warning are linked by `aria-describedby`.
* The source page header's DOM order is title, controls, actions, overflow, so focus follows the
  visual order; the overflow trigger is labelled "More actions for {name}".
* Reduced motion: no new motion. Forced colours: marks use `currentColor`; card borders use
  `border-border`, which maps to `CanvasText` in forced colours already.
* Zoom 200 percent and phone width (390 px): cards one column, detail single column, code blocks
  wrap, no horizontal scroll. Axe 0 on the Add flow, Browse sheet, source page and Sources page in
  light and dark.

---

## 12. Performance

* Entry chunk: smaller, not larger. BASE measured 318,063 B stamped on `dfbcd6bf` (UIL SPEC section
  2, against the 318,986 B budget). Removing the two barrel imports from the entry (SRC-D24) takes the
  mark catalogue and `source-mark.tsx` out of it; the redraws and the category marks then cost the
  entry nothing. The part 2 as-built note records the stamped and unstamped entry before (UIL's merged
  tree) and after. Nothing in this package needs an entry allowance (PLAN 5.5); the bytes freed stay
  unallocated until the orchestrator decides.
* `bundle-first-paint.test.ts` gains one dist case: the built `index-*.js` contains no mark id
  (`source.` ids of `SOURCE_MARK_CATALOG` and `category.` ids of `CATEGORY_MARK_CATALOG`), a
  `BrowseConnectors-*.js` chunk exists and is not modulepreloaded, and no first-paint module imports
  `@/design-system/category-mark` or `soc/sources/presets`.
* `GET /api/connectors`: presets are built once at import and copied per manifest; serialised size
  at most 48 KiB (test).
* Receivers: unwrap, the map and the time reads are linear in records; one clock read per payload.
* CLS: the catalogue renders from loaded data with no async layout; the preview region reserves its
  height. Re-run the Round 19 smoothness script on Sources and the Add flow on a production build;
  budgets unchanged.

---

## 13. Tests

### 13.1 Backend (part 1)

`backend/tests/test_connector_presets.py`:
`test_ids_unique_and_well_formed`, `test_every_base_type_is_registered`,
`test_config_keys_are_manifest_fields_or_allowed_extras`, `test_no_preset_seeds_a_secret_field`,
`test_ceiling_or_map_never_both`, `test_mapping_keys_allowed`, `test_text_rules` (no `<`, `>`, URLs,
em or en dashes, retired word, `tlsoc`, odd backticks), `test_links_allowlisted` (https hosts and
`help:` paths only), `test_link_rule_matches_key_guides` (a fixture table of URLs through
`check_link` and KGD's rule; the hosts both lists hold are spelled the same, KGD's generator loaded by
path), `test_samples_use_documentation_addresses`, `test_verified_on_is_a_date_no_later_than_today`,
`test_serialised_size_cap`, `test_manifests_carry_their_presets`,
`test_manifest_presets_are_copies` (changing one manifest's preset config leaves `PRESETS` and
another manifest unchanged), `test_plugin_manifest_has_no_presets`,
`test_records_path_field_added_to_payload_receivers_not_syslog`,
`test_every_push_preset_sample_parses_as_expected` (parametrised over every push preset in
`PRESETS`, not a fixed range: build the base receiver with the preset config and a transient source
with the preset ceiling, parse the sample, assert the expected IP, user, host, rule, rule name,
severity id and time source from a table keyed by preset id; a preset missing from the table fails),
`test_syslog_presets_step_one_names_their_port_and_protocol`, `test_asa_preset_is_udp_and_warns_about_permit_hostdown`,
`test_guardduty_update_is_the_same_event` (the sample twice, the second with a later `updatedAt` and
`count`: one event id, and `merge_members` counts it once), `test_windows_sample_maps_through_ecs`,
`test_no_engine_module_reads_preset_id`, `test_docs_presets_page_lists_every_preset` (rows read from
`PRESETS`).

`backend/tests/test_severity_read_once.py`: `test_resolver_identity_for_push_declared_for_pull`,
`test_generic_to_ocsf_uses_the_declared_ceiling`, `test_push_band_matches_pull_band_except_ocsf_rounding`
(raw 0 to 10 on a ladder of 10, the four rounding differences listed), `test_routing_signal_does_not_fire_on_informational`,
`test_routing_signal_fires_on_cef_eight`, `test_noise_counter_bands_once`, `test_case_band_source_asserted_not_out_of_range`,
`test_log_row_level_for_push_ring_row`, `test_pull_source_unchanged`, `test_demo_push_sources_unchanged`,
`test_decide_and_risk_untouched`.

`backend/tests/test_receivers_envelope.py`: `test_cloudtrail_records_become_one_event_each`,
`test_azure_records_lower_case`, `test_missing_key_passes_record_through`,
`test_non_dict_entries_become_messages`, `test_empty_list_yields_no_events`,
`test_ordinals_follow_the_flattened_order`, `test_retry_of_the_same_payload_gives_the_same_ids`,
`test_webhook_and_hec_unwrap_through_common`, `test_object_store_unwrap_cloudtrail_object`,
`test_no_records_path_is_byte_identical` (golden over the existing receiver corpus).

`backend/tests/test_receivers_severity_map.py`: `test_suricata_priorities_read_high_medium_low`,
`test_star_maps_unlisted_values`, `test_without_star_unlisted_values_pass_through`,
`test_invalid_stored_entries_are_ignored`, `test_word_keys_are_case_insensitive`,
`test_gcp_and_azure_words`, `test_map_then_ceiling`, `test_no_map_is_byte_identical`,
`test_record_is_not_changed`.

`backend/tests/test_receivers_time_chain.py`: `test_rfc3164_gets_receipt_time`,
`test_cef_rt_with_zone_is_read`, `test_cef_rt_epoch_ms_is_read`, `test_cef_rt_without_zone_is_not_read`,
`test_leef_devtime_non_iso_with_zone`, `test_rfc5424_header_time_for_cef`,
`test_rfc5424_record_keeps_its_time`, `test_original_time_keeps_raw_text`, `test_event_ids_unchanged`,
`test_rule_clusters_no_longer_share_bucket_zero`, `test_fallback_clock_context` (set, nested,
cleared), `test_transport_time_kafka_eventhubs_pubsub_kinesis_s3` (fakes for each transport's
object), `test_pubsub_thread_callback_keeps_transport_time`, `test_pull_connector_unaffected`.

`backend/tests/test_demo_native_sources.py` (updated): `test_rfc3164_events_keep_the_signal_time`,
`test_seeded_history_times_are_deterministic` (two seeds of the same run id give identical event
times for every push simulator: syslog, QRadar LEEF, Wazuh, Splunk HEC, Entra).

`backend/tests/test_syslog_message_format.py`: `test_format_options_include_cef_leef_kv`,
`test_non_cef_line_on_cef_source_is_a_text_record_at_informational`,
`test_cef_ceiling_ten_reads_8_as_high`, `test_fortigate_ceiling_eight`.

`backend/tests/test_s3_notification_keys.py`: `test_plus_and_percent_encoded_keys_are_decoded`,
`test_test_event_message_is_ignored_and_deleted`.

`backend/tests/test_source_upsert_presets.py`: `test_unknown_preset_422`,
`test_preset_of_another_type_422`, `test_preset_id_kept_on_update_and_request_value_ignored`,
`test_update_cannot_add_a_preset_id`, `test_type_change_drops_preset_id`,
`test_settings_write_cannot_set_preset_id_on_an_existing_source`,
`test_settings_write_new_source_preset_validated`, `test_settings_write_validates_records_path_and_map`,
`test_records_path_refused_on_pull_and_syslog`, `test_severity_map_refused_on_pull`,
`test_windows_preset_adds_evidence_fields_at_create`, `test_preset_fields_come_first_and_cut_falls_on_global_tail`,
`test_wildcard_global_list_is_left_alone`, `test_explicit_evidence_fields_win`,
`test_records_path_validation`, `test_severity_map_validation_and_lower_casing`,
`test_null_removes_map`, `test_preset_keys_are_in_the_audited_changes`,
`test_demo_overlay_write_still_refused`.

`backend/tests/test_parse_preview_presets.py`: `test_draft_preview_projects_with_requested_ceiling`,
`test_time_source_record_message_received`, `test_envelope_counts_records_after_unwrap`,
`test_older_body_without_ceiling_still_works`, `test_no_gateway_call`,
`test_preview_in_demo_mode_for_a_draft`.

Updated: `test_connectors_api.py` (manifest shape gains `presets`), `test_receivers.py` (only if a
case pinned an RFC 3164 `timestamp_millis` of 0; none does today), and every test that pinned a
push source's double-projected band (named in the hand-off).

### 13.2 Console (part 2)

* `soc/components/__tests__/ConnectorPicker.presets.test.tsx`: groups and order; an empty group is
  not shown; vendor search ("palo", "syslog", "okta" empty sentence); the singular status line;
  capability words; one roving tab stop across products and connectors; no bordered chip around the
  mark; full first sentence; `read_support` drives "Not read by this backend yet"; older server (no
  `presets`) shows connectors only; Not built yet computed (a manifest for `splunk` removes Splunk);
  the notice.
* Existing `ConnectorPicker.keyboard.test.tsx` and `ConnectorPicker.marks.test.tsx` updated.
* `soc/sources/__tests__/presets.test.ts`: `applyPreset` (config, preset_id, role for push only,
  mappings, ceiling, pattern, name, no manifest defaults written), the saved body, steps render
  through `InlineText` with no HTML, `notBuiltYet`.
* `soc/sources/__tests__/draft.test.ts`: port conflict (udp against tcp, tcp against tls, disabled
  other source ignored, the edited source ignored, unsaved defaults 514 and udp, `0.0.0.0` overlaps a
  specific address, two specific different addresses do not conflict); a stored `format_hint: cef`
  survives `draftConfig(draftFrom(...))` against a manifest without the `cef` option (rollback).
* `soc/sources/add/__tests__/AddSourceFlow.presets.test.tsx`: choose P1, Configure prefilled, Callout,
  disclosure open with steps and stamp, the publish line, "Use the plain connector instead" (name
  reset rule), sample preview body (with and without `severity_scale_max` by server capability), the
  four time lines and the seven severity words, the three 422 codes mapped to their fields, Review
  rows and the three evidence values, save body.
* `soc/sources/sections/__tests__/PushRoleSection.test.tsx`: not chosen sentence, choose Events,
  Alerts warning, ignore display, read only in Demo.
* `soc/sources/browse/__tests__/BrowseConnectors.test.tsx`: Demo button and notice, button for a
  viewer without manage, button on the empty Sources page, reason lines, detail, focus return,
  disabled Connect announced, preview only with `sources:manage`, `GuideSlot` rendered inside
  `data-slot="connector-guides"`.
* `soc/sources/__tests__/SourcePage.test.tsx` updated: header slots (state in controls, one primary,
  the overflow holding the rest, nothing for a viewer with neither grant), About panel rows, Started
  from, the unknown preset sentence, Primary and Role rows, held rows only when a count is above 0 and
  "At least" when any feed says so, Read position row, Feeds tab rows and nothing when `held_back` is
  `null` or absent, "Pulls every {n} seconds", chart labels without zone and caption with zone.
* `soc/sources/test/__tests__/evidence.test.tsx`: the C24 view lists each feed with its pattern as
  text (a pattern holding `<b>` renders as text).
* `soc/pages/__tests__/Sources.test.tsx` updated: Browse in Demo, for a viewer without manage and on
  the empty page; type cell without chip; category mark for a preset source; a `preset_id` of another
  base type is ignored.
* `design-system/__tests__/design-system.test.tsx` updated and
  `design-system/__tests__/source-marks.policy.test.ts` new: 31 source marks and 10 category marks;
  geometry unique across both catalogues; no two marks share more than half of their primitives
  (paths, circles, rects, lines compared exactly); ids of the ten redrawn marks unchanged; no `text`
  element and no path in the policy's banned list (the old geometry of the ten redraws); every
  `PresetMarkKey` has a mark; `CategoryMark` renders the category id; `categoryAssets` lists them and
  `assets` is unchanged; the barrel does not export `CategoryMark` or `CATEGORY_MARK_CATALOG`.
* `soc/__tests__/bundle-first-paint.test.ts`: the dist case in section 12.
* axe: Add flow (catalogue, Configure with preset), Browse (catalogue, detail), source page, in light
  and dark.

### 13.3 Compatibility and determinism

* Older Console, new server: `presets` ignored; `preset_id` and the other keys survive edits
  (`draftFrom` copies unknown config keys); the syslog select shows the new options.
* New Console, older server: no product groups; preview without `severity_scale_max`; no
  `read_support` reads as supported; no `held_back` shows nothing.
* Rollback (0.2.1 reading 0.2.2 data): extra source config keys are ignored; `records_path` and
  `severity_value_map` stop applying, time-less push records go back to time 0, and a push source with
  a ceiling reads Critical again (documented). Run the rollback lane once in part 1.
* Demo determinism: Browse output and the preview of each sample are identical across runs (sample
  times are fixed; the receipt time line is a phrase); the seeded history is unchanged (13.1).

---

## 14. Docs and records handed to REC

* Help Center: `docs/sources/presets.md` (new: what a preset is, the capability words, the table of
  presets with base connector, role, capability, verified date and link, generated from `PRESETS`
  through the docs test so it cannot drift, the held list with reasons, the trademark notice, the time
  chain, severity read once); `docs/sources/index.md` (link); `docs/sources/queues-object-stores.md`
  (Records list field; S3 list mode can miss out-of-order files; notification keys decoded; the
  queue's time for time-less records); `docs/sources/feeds-mapping.md` (severity values; a ceiling on
  a push source is applied once; time when a record has none; the push role control);
  `docs/sources/http-syslog.md` ("Message format" and "Publish the port" subsections, the preset
  ports, rebased on KGD's edits); `DEPLOY.md` 3.6 (the preset ports; publish them in the override and
  apply it again after a supervised update); `mkdocs.yml` nav "Vendor presets: sources/presets.md"
  after "Source overview"; `docs/development/design-system.md` (policy 7.1, category marks,
  `CategoryMark`, the mark sheet).
* CHANGELOG `[Unreleased]`: Added: vendor presets in Add a source; Browse connectors in Demo Mode and
  for viewers who cannot manage sources; records list field; severity values; push role control;
  category marks and a logo policy. Changed: pushed records without a readable time take the time in
  the message, the queue's time or the time they arrive; syslog Message format offers CEF, LEEF and
  key=value; the source page header and About panel; ten source marks redrawn. Fixed: a severity
  ladder maximum on a push source was applied twice, so its events read as Critical; S3 notification
  keys with spaces or special characters.
* What's new highlight: "Find your product in Add a source. {n} vendor presets fill in the connector,
  the format, the field mapping and the severity ladder, with the steps on the vendor's side and a
  sample you can preview. In Demo Mode, Browse connectors shows them all." REC fills {n} from
  `PRESETS`. Screenshots: the catalogue searched for "fortinet", a preset's Configure step, Browse in
  the Demo (both themes).
* Known limitations (0.2.2): presets held (5.4); a syslog preset needs its port published in a
  Compose override, applied again after each supervised update; pushed records without their own
  time use the queue's time or the arrival time, so a late delivery can be dated late; rule clusters
  of push sources whose events were at epoch 0 before the upgrade start new cases after it; a push
  event's band rounds to its OCSF level (1.3 item 13); S3 list mode can miss files a service names out
  of order; CloudTrail `eventID` is not used as the event identity, so a duplicate event in another
  file is kept twice; a GuardDuty update adds nothing to its case; the Entra, Defender and GuardDuty
  field mappings cover common records only (Defender: the device network events table); Palo Alto
  Networks no longer supports CEF after PAN-OS 10.0; Cisco ASA over UDP can lose messages while
  Agentic SOC restarts, and is message only; the Windows preset's evidence list is a copy of the
  global list at creation; hunts and the daily event review read a push source only through its newest
  500 events and cannot use it for history, so send event presets over push to a searchable store too
  if you hunt in them; a rollback to 0.2.1 stops applying records lists, severity values and the time
  chain, and a ceiling on a push source reads Critical again; the reserved connector types are not
  built.
* ROADMAP (Round 21 section): the held presets with their follow-ups; OpenSearch and Wazuh reads
  before native pull connectors; LEEF `devTime` and CEF `rt` forms without a zone; storing a push
  event's projected magnitude (1.3 item 13); readable option labels for manifest selects; operator
  source icons; `eventID` and other vendor ids as event identity; GuardDuty updates as new activity on
  a case; a server-side preset application for API clients if asked for.
* Journal entry per part (start, end; no local paths).
* AGENTS.md layout lines: `connectors/presets.py`, the new receiver config keys and the time chain,
  `priority.declared_severity_scale_max`, `soc/sources/browse/**`, `soc/sources/presets.ts`,
  `design-system/category-mark`, `CATEGORY_MARK_CATALOG`.

---

## 15. Build parts and gates

### Part 1 (backend, wave 1)

0. Confirm the orchestrator's sign-offs (4.11); without one, build the matching "If" subsection.
1. `presets.py` models, validators, link rule and allowlist, and the presets with samples; run the
   build checks in 5.5, update `verified_against` and `links`, or move a preset to held.
2. `base.py` field; `registry.py` attachment (copies) and records field; rebase on KGD part 1.
3. `formats.py` helpers (`message_time_ms` among them); `ecs.py` keyword arguments and
   `record_time_ms`; `common.py` `prepare_records`, `normalise_ocsf`, `fallback_clock`, `_emit_payload`;
   `syslog.py` options; `queues.py` and `objectstore.py` transport times; `objectstore.py` decode.
4. `priority.py` resolver split; `demo_sources.py` one line.
5. `receiver_test.py` and `models_sources.py` preview changes.
6. `routes.py` helper, type-change rule and SRC-D16 seed; `routes_source_test.py` settings check and
   its call (after RBS part 1 merged; rebase).
7. `types.ts`, `types-sources.ts` sync; `npm run gen:types`; `check:types`.
8. Docs (section 14 backend pages, `DEPLOY.md`), knowledge regenerated; tests 13.1.
9. Gates: `pytest -q` (count recorded, proxy and AWS variables unset), ruff fatal (CI-pinned) over
   `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts`; the verdict-stability
   lane; the rollback lane once; `npm run build`, `npm run test:strict`, `npm run lint`, `check:types`
   (no drift), `docs:check`, `scripts/check_docs.py`, `build_app_knowledge.py --check`,
   `check_version.py`, `build_release_notes.py --check`, the CI contract.
10. Hand-off note `HANDOFF-SRC-part2.md`: the preset ids, the API shapes, the build check results,
    anything moved to held, the tests that pinned the double projection, the Demo walk; a Journal
    entry.

### Part 2 (Console, wave 2, after UIL and FIX)

1. Entry first: confirm whether UIL switched the two barrel imports; if not, switch them (sign-off).
   Measure the stamped and unstamped entry.
2. Marks: `source-marks.ts` redraws and pure map, `category-marks.ts`, `category-mark.tsx`,
   `catalog.ts`, the mark sheet and its review, tests, design-system doc.
3. `presets.ts`, `PresetMark.tsx`, `ConnectorPicker.tsx` (with `read_support`).
4. Add flow: `PresetSetup`, `ParsePreviewPanel`, `PushRoleSection`, `draft.ts`, `SeveritySection`,
   Review, Delivery and publish-line changes, `sources` prop.
5. Browse connectors and `GuideSlot`; Sources page changes.
6. Source page: header, About panel, Configuration line, times, Feeds tab rows, C24 view (and the
   reserved row if FIX moved it).
7. Tests 13.2; axe; the smoothness script on Sources and the Add flow (production build); the
   stamped entry measured again (smaller than before part 2).
8. Screenshots from the seeded Demo for REC (Browse catalogue, a preset detail, the source page) in
   both themes and at 390 px; the mark sheet.
9. Gates: all of part 1's plus the design gates and axe; `bundle-first-paint` with
   `REQUIRE_DIST_BUILD=1`; console map and knowledge regenerated.
10. Hand-off note and Journal entry.

---

## 16. If the user answers question 2 or 3 differently

### 16.1 If the user answers question 2 "ship vendor logos"

Vendor logos still cannot ship without each vendor's written permission (Microsoft forbids its logos
in other products' interfaces; the ASF requires approval for derivative logos; Elastic grants
none). This SPEC then changes in one place: section 7.1 point 7 becomes an in-scope item, the
operator-supplied icon, which becomes a third build part with its own tests: PNG or WebP at most
32 KiB, re-encoded by a client canvas step, metadata stripped by the existing server structure
check, never SVG, never sent to a model, stored in a new KV namespace `source_icons` (one opaque,
strict-CAS document per source, removed with the source and by the sources and factory resets), not
in Preferences (PLAN 2.4 item 4: icons in source config would inflate every settings read and
export). The Sources list and source page render it in place of the mark. The category marks and
policy ship either way.

### 16.2 If the user answers question 2 "use real vendor screenshots"

No effect on this package (key guides are KGD's). Preset steps stay text.

### 16.3 If the user answers question 3 "Option B: also start a native pull connector"

The connector is a separate package (its own SPEC: read-only key rules, Test connection checks, the
Logs explorer read path, the source page). This package then needs no change: its type leaves the
"Not built yet" list on its own once its manifest registers (SRC-D19), it gets no preset, and its card
appears in the "SIEM and log stores" or "EDR and XDR" group from its manifest. The redrawn mark for
that type ships unchanged.

### 16.4 Questions 1 and 4

No effect on this package.

---

## 17. Risks

| Risk | Mitigation |
|---|---|
| Receipt time changes behaviour for existing push sources | Only records with no readable time; the message and queue times first; ids unchanged; Demo keeps its clock; sign-off; disclosed; tests |
| The resolver split changes bands for push sources with a ceiling | That is the fix; pull unchanged; Demo unchanged; tests compare push and pull bands; sign-off |
| A preset's vendor steps drift | Verified date shown; build checks (5.5); the Help Center page lists dates; ROADMAP re-check each release |
| A preset maps the wrong field | Capability words; `unmapped_note`; the sample preview before save; per-preset parse test with a table |
| Mixed formats on a CEF source misread severity | Pinned format (SRC-D5); test |
| Port collisions between syslog sources | Distinct seeds and the Console check with defaults and bind addresses |
| A syslog preset never receives anything because the port is not published | Step 1 of each syslog preset; the Configure and Delivery line; DEPLOY.md; known limitations |
| An ASA blocks traffic during a restart | UDP seed; the permit-hostdown warning |
| `GET /api/connectors` grows | 48 KiB cap test |
| Marks still evoke a vendor or each other | Review table with the compared logo; the mark sheet; banned-geometry and overlap tests |
| Entry bytes grow | Marks out of the entry; dist check |
| Cross-package name drift (FIX fields, KGD slot, UIG2 slots) | Contracts quoted from the sibling SPECs (4.10, 4.12); INT checks |

---

## 18. Critique resolutions

1. Accepted and widened: the double projection reaches more readers than the three named (Logs
   rows, chat breakdowns, the rule sheet, hunt leads), so SRC-D23 splits the resolver once in
   `engine/priority.py` (named exception, sign-off) and `generic_to_ocsf` uses the declared ceiling;
   the critique's expected bands (CEF 1 Info, CEF 8 High) do not hold on the product's own ladder,
   so the tests compare push bands with pull bands and list the OCSF rounding differences (1.3 item
   13, ROADMAP); the critique's option (b) is the "If not signed off" branch in 4.11.
2. Accepted: P4 seeds UDP (SRC-D25); the TCP warning names `logging permit-hostdown`, verified in the
   ASA 9.22 general operations CLI guide; a test checks the warning; no such behaviour is documented on
   the pages cited for P1 to P3, and the builder rechecks them.
3. Accepted: step 1 of every syslog preset names its port and protocol; the Configure and Delivery
   publish line; `DEPLOY.md` 3.6 and `http-syslog.md` "Publish the port"; a known limitation that
   includes reapplying the override after a supervised update; section 9 says no listener binds in the
   Demo. The Compose base stays untouched.
4. Accepted: the fallback time travels in a context variable, the Demo wraps its parse in
   `fallback_clock(signal.timestamp_millis, "received")` (one line, sign-off), and two Demo tests
   pin RFC 3164 times and seeded-history determinism; SRC-D9's sign-off is recorded in 4.11.
5. Accepted: verified that `Wizard.tsx` and `NotificationBell.tsx` are the only entry modules
   importing the barrel; the category marks move to a subpath, the maps get pure annotations, UIL is
   asked to switch the two imports (or SRC does it with sign-off), the guard is a dist check on the
   built entry, and the BASE figure (318,063 B stamped) is recorded; the entry gets smaller, so no
   allowance is needed.
6. Accepted: FIX's names (`held_back` per feed, `cursor_ahead_seconds`, C24 evidence), "at least",
   `null` meaning no sentence and FIX's words (FIX's final text wins); rows on the Feeds tab, a sum on
   the About panel and a C24 view; `useSourceTestRun.ts` listed as FIX's edit or SRC's if FIX moves the
   row.
7. Accepted: 4.12 rewritten against KGD's revised SPEC (shared files and merge direction,
   `read_support`, no `draft.ts` predicate, `GuideSlot` inside `data-slot="connector-guides"`,
   `hints.ts` SRC's and unedited); one link rule shared and tested, two host sets kept because the
   backend validates at import and cannot import KGD's stdlib generator (SRC-D29).
8. Accepted: `message_time_ms` reads CEF `rt`, LEEF `devTime` and the RFC 5424 header when they carry
   a zone, without changing the record; P1, P2, P5 and P6 are labelled `partly_mapped` where the time
   or rule still falls short, P3 depends on a build check; the capability explanation says "from each
   record"; tested per preset.
9. Accepted: the checks were done on 22 December 2026 (ASA, PAN-OS CEF, FortiOS CEF levels,
   GuardDuty, CloudTrail, Entra, Defender, Google Cloud Data Access, Fluent Bit grep), which corrected
   P1, P2, P4, P7, P8, P9, P11 and P12; the six items no public page settles are in 5.5 with their
   consequences; every count is derived and empty groups are hidden.
10. Accepted: the sample is a NETWORK_CONNECTION finding, the note says which findings map the
    address, and a test feeds the same finding twice with a later `updatedAt`; the warning now says an
    update adds nothing, because the code keeps the first copy.
11. Accepted: the settings write runs the same rules (`check_source_config_extras_in_settings`), a
    type change drops a mismatched `preset_id`, the Console ignores one, with tests.
12. Accepted: the preset paths come first, the Review row says the list is a copy and what is cut,
    the wildcard case has its own sentence, and a known limitation is recorded.
13. Accepted: the eve-log `types` list and a Fluent Bit `grep` filter (syntax verified) as steps, and
    a warning about other record types.
14. Accepted: defaults resolved (514, UDP, all addresses), the edited source left out, bind address
    overlap defined, the server's silence and the R4 check stated, with tests.
15. Accepted: `records_path` refused on pull and syslog, `severity_value_map` refused on pull, each
    with its own message; the Severity values line shows for push sources only.
16. Accepted: `openapi.json`, `api-types.gen.ts`, the knowledge corpus and the console map are listed
    as regenerated (SRC-D22, 2.1, 2.2).
17. Accepted: the path is `webui/src/soc/pages/__tests__/Sources.test.tsx`.
18. Accepted: tests added for the severity bands and routing signal, Demo times, the ASA warning, the
    settings and type-change paths, evidence order, port defaults, the Console mapping of the three
    422 codes, the singular status line, and a stored `format_hint: cef` surviving an older-style
    manifest.
19. Accepted: the singular status line, "seconds", Unknown and Fatal, CEF, LEEF and key=value named in
    the syslog help (readable option labels left to KGD's field rendering, ROADMAP), the name reset
    rule for "Use the plain connector instead", and the Demo notice reworded.
20. Accepted in part: CloudTrail prefixes for trail prefixes and organisation trails (verified), the
    Data Access warning (verified), and "TLS on when this source's address starts with https"; the
    Entra licence claim is not stated on Microsoft's current pages (checked 22 December 2026), so the
    preset says to check the tenant's licence if SignInLogs is missing rather than naming a licence.
21. Accepted: Kafka, Kinesis, Event Hubs, Pub/Sub and S3 notifications pass their own time
    (SRC-D27), reported as `transport` in `time_source`.
22. Accepted: the header follows UIG2's H1 to H6 (state in `controls`, one primary, the rest in an
    overflow UIG2 moves into `menu`), with the Primary label and role state in the About panel
    (SRC-D28).
23. Accepted: "Not built yet" is computed from the known types without a manifest (SRC-D19), with a
    test, so 16.3 needs no Console edit.
24. Accepted: a separate `categoryAssets` key; `assets` unchanged.
25. Accepted: the look-alike groups are redrawn with distinct silhouettes (7.2, 7.3), policy point 5,
    an overlap test on primitives and a reviewed mark sheet at 16 px and 24 px in both themes; a
    rasterised test is not added because it would need a new dependency.
26. Accepted: Browse connectors sits beside the empty state's sentence for a viewer without manage.
27. Accepted: `applyPreset` writes no manifest defaults, and the saved body is tested.
28. Accepted: `presets_for` and `find_preset` return deep copies and each manifest gets its own.
29. Accepted: the ROADMAP line is about non-ISO `devTime` forms, and the hunts limitation is added.
30. Accepted: the orchestrator is asked to correct PLAN question 3's default text (4.12), and 16.1
    stores icons in a `source_icons` KV namespace, not in source config.
31. Accepted: the Alerts warning under the push role control, with a test.
