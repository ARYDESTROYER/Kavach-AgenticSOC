# SRC part 1, as built

Package R21-SRC, part 1 (backend, wave 1), on branch `r21/src` from `05583ede`. This note records
what shipped, where the build departs from the SPEC and why, the measurements, the build check
results, and the hand-off to SRC part 2 and to REC. It is also the part 1 hand-off the SPEC names
`HANDOFF-SRC-part2.md` (section 15, part 1, step 10); that file points here.

Sign-offs applied (SIGNOFF.md): S7 (KGD owns `docs/guides/keys` and the `elastic.py` manifest edit;
this package does not touch `elastic.py`), S9 (SRC-D23, the ceiling resolver split, tested on pull
and push sources), S10 (SRC-D9 including the `engine/demo_sources.py` edit), S11 (the Palo Alto
Networks CEF preset is held; the generic CEF preset ships; the CrowdStrike SIEM Connector stays
held), S18 (`engine/priority.py` and `engine/demo_sources.py` are SRC part 1 rows).

## 1. What shipped

### 1.1 Presets as validated data (`backend/app/connectors/presets.py`, new)

* Pydantic models `PresetLink`, `ConnectorPreset` (frozen, `extra="forbid"`) and `HeldPreset`, the
  literals for category, capability (`fields_mapped`, `partly_mapped`, `message_only`) and role, and
  the validators: `check_text` refuses angle brackets, raw URLs, en and em dashes, the retired word,
  the compatibility prefix, control characters and unbalanced backticks in every string a person
  reads; `check_link` accepts an `https` link on one of the twelve allowlisted hosts
  (`PRESET_LINK_HOSTS`, no user info, port or query) or a `help:` Help Center reference.
* `PRESETS`: sixteen shipped presets, `HELD_PRESETS`: ten held rows with a reason and a follow up
  (section 3). `presets_for(source_type)` and `find_preset(id)` return deep copies, so no caller
  can change the shared data. `presets_json_size()` measures the serialised list.
* Every preset carries its base connector, category, capability, role, config seed, field mapping
  seed, severity ceiling or severity values, keywords, steps on the vendor's side, warnings, links,
  the verified date (22 December 2026) and what it was verified against, an unmapped note and a
  sample record that parses as the preset says (section 1.9).
* `WINDOWS_EVIDENCE_FIELDS`: the twelve `winlog` and ECS paths the Windows preset adds to a new
  source's evidence list (SRC-D16).

### 1.2 Manifests list their presets

* `ConnectorManifest.presets: list[ConnectorPreset]` (default empty) in `connectors/base.py`.
* `registry._with_browse` attaches `presets_for(type)` to built-in connectors only (a third-party
  entry point connector gets none) and adds the "Records list field" (`records_path`, group
  "Format", default blank, placeholder "Records", the section 10 help sentence) to every payload
  receiver except syslog. Both augmentations are guarded so a failure never breaks the listing.
* `GET /api/connectors` therefore carries `presets` on each manifest; the whole list serialises to
  36,497 bytes against the 49,152 byte cap the tests hold (36,519 before the review's one sentence
  Kafka summary).

### 1.3 Severity read once (SRC-D23, S9)

* `engine/priority.py`: `declared_severity_scale_max(inst)` is the old resolver body (the ceiling a
  source declares, or the seeded one); `is_push_source(inst)` reads the ingest mode, then the
  registry's receiver list, and fails open to pull; `severity_scale_max_for_source` now returns the
  identity scale (100) for a push source, because its receiver already projected the raw value
  onto 0 to 100 with the declared ceiling at ingest. Pull sources are unchanged.
* `ocsf/ecs.py` `_severity_scale` reads `declared_severity_scale_max`, so the receiver applies the
  ceiling exactly once. Before this, every consumer that banded a push event applied the ceiling a
  second time and a push source with a ceiling read every event as Critical.
* The spine is untouched: `engine/case_manager.py`, `engine/risk.py` and `engine/signatures.py` are
  byte-identical to `92ace0fe`, and `test_severity_read_once.py` pins their SHA-256.

### 1.4 Records lists, severity values and the time chain

* `receivers/formats.py`: `records_path_from_config` and `unwrap_records` (a message that wraps its
  records in a list under one field becomes one record each; a value that is not a list leaves the
  message whole); `severity_key`, `clean_severity_value_map` (read repair: invalid entries dropped,
  at most 32) and `validate_severity_value_map` (write check: keys lower-cased, `*` the wildcard,
  values finite numbers 0 to 1000, not booleans, lower-case duplicates refused); `message_time_ms`
  (CEF `rt` and `FTNTFGTeventtime` only on a CEF record, LEEF `devTime` only on a LEEF record, the
  RFC 5424 header with its zone; epoch milliseconds or `MMM dd yyyy HH:mm:ss[.SSS] ZONE`;
  `FTNTFGTeventtime` in seconds, milliseconds, microseconds or nanoseconds by digit count).
* `ocsf/ecs.py`: `generic_to_ocsf` gains keyword-only `severity_map` and `fallback_time_ms`;
  `record_time_ms(record, prefs)` is the total time read; the mapped severity (`_mapped_severity`)
  is used before the numeric reading when the source has severity values.
* `receivers/common.py`: `prepare_records` (unwrap per the source's records field),
  `normalise_ocsf(prepared, prefs)` returning each event with its time source, and the
  `fallback_clock(ms, source)` context (a `ContextVar`) that dates a time-less record. The chain
  is: the record's own time, then the time in the message, then the queue's transport time, then
  the time it was received. Each parsed event reports which one it used (`record`, `message`,
  `transport`, `received`).
* `receivers/queues.py`: Kafka, Kinesis, Event Hubs and Pub/Sub pass their message time
  (`kafka_transport_ms`, `kinesis_transport_ms`, `eventhub_transport_ms`, `pubsub_transport_ms`).
* `receivers/objectstore.py`: `s3_notification_object` decodes an S3 notification's object key
  (`unquote_plus`), so keys with spaces or special characters fetch; an SQS notification passes its
  `eventTime` as the transport time.
* `receivers/syslog.py`: the format field is labelled "Message format" and offers `auto`,
  `syslog5424`, `syslog3164`, `cef`, `leef` and `kv`, with a help sentence.
* `engine/demo_sources.py` (S10): the Demo's rendered RFC 3164 lines parse under
  `fallback_clock(signal.timestamp_millis, "received")`, so the seeded history keeps the
  simulator's times exactly (an import and one `with` line; the existing epoch 0 guard stays).

### 1.5 Parse preview reads a draft as the saved source will

* `models_sources.ReceiverParseRequest.severity_scale_max` (optional, greater than 0, finite).
* `engine/receiver_test.parse_preview` runs `prepare_records` and `normalise_ocsf`, so the preview
  unwraps records lists, applies severity values and the ceiling once, and reports `time_source`
  per event. A transient source with the draft's ceiling replaces a stored source of the same id
  for the preview only; nothing is saved, ingested or audited. `records` and `truncated` count the
  unwrapped records.

### 1.6 Saving a source with a preset

* `api/routes_source_test.source_config_extras` checks the three new config keys on both write
  routes (`POST /api/sources` through `upsert_source`, and `PUT /api/settings` through
  `check_source_config_extras_in_settings`):
  * `preset_id`: at create it must name a preset whose base type is the source's type, else
    `422 source_preset_unknown` "This preset does not exist for this connector."; on every later
    save the stored value is kept and a request value ignored; a type change drops it when the
    preset's base type no longer matches.
  * `records_path`: payload receivers other than syslog only, one field name of letters, digits and
    underscores up to 64 characters, else `422 source_records_path_invalid`; blank removes it. A
    syslog receiver ignores a stored value at read.
  * `severity_value_map`: sources that receive events only, up to 32 values mapped to numbers 0 to
    1000, else `422 source_severity_map_invalid`; `null` or `{}` removes it; keys stored lower-cased.
* `seed_preset_evidence_fields` (SRC-D16): a new source created from the Windows preset gets its own
  evidence list, the preset's twelve paths followed by the normalised global list, at most 64, unless
  the global list is the wildcard or the request names its own list.

### 1.7 Console types (no Console code)

`webui/src/lib/types.ts` (`ConnectorManifest.presets?`, `ConnectorPreset`, `PresetLink`,
`PresetCategory`, `PresetCapability`, `MappingKeyName`) and `types-sources.ts`
(`ReceiverParseRequest.severity_scale_max?`, `ParseTimeSource`, `ReceiverParsedEvent.time_source?`);
`webui/openapi.json` and `api-types.gen.ts` regenerated; `check:types` reads no drift.

### 1.8 Docs

* `docs/sources/presets.md` (new): what a preset is, how much each maps, the table of presets and
  the held list, generated from `PRESETS` between two markers and kept current by
  `test_docs_presets_page_lists_every_preset`; syslog presets need their port published; the time
  of a pushed record; severity is read once; the trademark notice; related pages.
* `docs/sources/http-syslog.md` (Message format; Publish the port), `queues-object-stores.md`
  (records lists, notification keys and time), `feeds-mapping.md` (severity values), `index.md`
  (link), `mkdocs.yml` ("Vendor presets" after "Source overview"), `DEPLOY.md` 3.6 (the preset
  ports, published in the Compose override and applied again after a supervised update).
* Help Center knowledge regenerated: 1,491 to 1,507 chunks.

### 1.9 Tests (13.1)

New: `test_connector_presets.py` (44: structure, text and link rules, manifests, select options,
every push preset's sample parsed with the expected address, user, host, rule, rule name, severity
and time source, GuardDuty's repeated finding, the Windows sample through `RawEvent.from_hit`, the
docs table), `test_severity_read_once.py` (11, with the spine hashes), `test_receivers_envelope.py`
(15), `test_receivers_severity_map.py` (15), `test_receivers_time_chain.py` (18),
`test_syslog_message_format.py` (5), `test_s3_notification_keys.py` (2),
`test_parse_preview_presets.py` (7), `test_source_upsert_presets.py` (28). Added to
`test_demo_native_sources.py`: RFC 3164 events keep the signal's time, and each Demo source's
seeded history times are deterministic.

## 2. Deviations from the SPEC

1. **Palo Alto Networks (P1) held (S11).** It is the first held row. Its port 5514 stays unused; the
   other syslog presets keep the SPEC's ports (FortiGate 5515/tcp, Check Point 5516/tcp, Cisco ASA
   5517/udp, any CEF sender 5518/tcp, any LEEF sender 5519/tcp). Every count is read from the data,
   so the shipped count is sixteen, not seventeen.
2. **FortiGate (P2) time from the message.** The build check found `FTNTFGTeventtime` and
   `FTNTFGTtz` on FortiGate CEF lines (section 4), so `message_time_ms` reads it and P2's sample
   reports time source `message`. Fortinet documents the field in seconds on 6.x and a 7.4 line
   carries nanoseconds, so the unit is read from the digit count. The sample uses the `CEF: 0`
   header FortiOS writes (a space after the colon), which the parser accepts.
3. **Check Point (P3) severity is words.** Log Exporter writes its CEF severity as Unknown, Low,
   Medium, High or Very-High (R80.30 can write 0), so a numeric ceiling would read nothing. P3
   ships severity values for the words and the numbers 0 to 10 instead of a ceiling, its time comes
   from `rt` (epoch milliseconds), and its capability is `partly_mapped` (the SPEC allowed 5.5 to
   change it from `fields_mapped`).
4. **Unchanged stored values are not checked again while the type stays the same.** On an update
   that keeps the source's type, `records_path` and `severity_value_map` are validated only when the
   request changes them from the stored value, and a stored `preset_id` unknown to this release is
   kept. A value stored by an older or newer release therefore never blocks an unrelated edit; the
   read path ignores or repairs an invalid stored value as the SPEC says. A type change checks both
   keys again, so a key the new type refuses answers `422` as SPEC 4.8 says (review R1 and T2).
5. **Commit order.** The severity split (SPEC step 4) was committed before the receiver changes
   (step 3), because the receivers' tests read the resolver. The content of each step is as written.
6. **The push role control** in `feeds-mapping.md` is part 2's (it documents a Console control); part
   1 documents severity values and the time of a pushed record there.
7. **The KGD link rule test** in `test_connector_presets.py` skips while `scripts/build_key_guides.py`
   is absent (KGD part 1 is a sibling package). After the merge it requires `LINK_HOSTS` and
   `check_href`, asserts the shared hosts are in both allowlists, and calls
   `check_href(href, file=..., path=...)` on every https row of the shared table (a `GuideError`
   is a refusal). `check_link`'s https branch uses `check_href`'s pattern and character rule, so the
   test passes after the merge; the fixer ran it against KGD's generator at `7b0a7e37` (review T1).
8. **Hand-off file.** The hand-off the SPEC names `HANDOFF-SRC-part2.md` is section 6 of this note;
   that file only points here.

## 3. Presets

Shipped (16), in the order of `PRESETS`: `fortinet-fortigate-cef` (syslog, ceiling 8),
`checkpoint-log-exporter-cef` (syslog, severity values), `cisco-asa-syslog` (syslog, message
only), `defender-xdr-eventhubs` and `entra-id-eventhubs` (Event Hubs, records list),
`aws-guardduty-s3` (S3, alerts, ceiling 10), `aws-cloudtrail-s3` (S3, records list `Records`),
`gcp-audit-pubsub` (Pub/Sub, severity values), `azure-resource-logs-eventhubs` (Event Hubs, records
list and severity values), `suricata-eve-http` (webhook, severity
values `1` 75, `2` 50, `3` 30, `*` 10), `zeek-json-http` (webhook), `windows-security-elastic`
(Elasticsearch pull, data view `logs-system.security-*,winlogbeat-*`, evidence seed),
`generic-cef-syslog` and `generic-leef-syslog` (syslog, ceiling 10), `ecs-json-kafka` (Kafka),
`log-shipper-http` (webhook). Two are `fields_mapped` (Suricata and ECS on Kafka), Cisco ASA is
`message_only` and the other thirteen are `partly_mapped`. GuardDuty is the one `alerts` preset.

Held (10): Palo Alto Networks firewall (CEF); CrowdStrike Falcon SIEM Connector; GitHub audit log
streaming; stock HTTP Event Collector senders; OpenTelemetry Collector; AWS VPC Flow Logs; PAN-OS
default CSV; CrowdStrike Falcon Data Replicator; Okta event hooks; Cisco ASA with fields. Each has
its reason and follow up in `HELD_PRESETS` and on the presets page.

## 4. Build checks (SPEC 5.5), settled 22 December 2026

| Check | Result | Change |
|---|---|---|
| P2 FortiGate time | Fortinet's CEF log reference (FortiOS 6.x) lists `FTNTFGTeventtime` in epoch seconds and `FTNTFGTtz`; a FortiOS 7.4.8 CEF line carries 19 digits (nanoseconds). FortiOS 7.4.1 CLI reference: `config log syslogd setting`, `set format` offers cef, `set mode reliable` is TCP; CEF priority 8 is the highest | `message_time_ms` reads `FTNTFGTeventtime`; P2's time is "message" |
| P3 Check Point severity and time | R81 Log Exporter Advanced Configuration in CLI: `format` and the TLS options; Log Exporter CEF lines carry word severities and `rt` in epoch milliseconds | Severity values (words and 0 to 10) instead of a ceiling; time from `rt`; `partly_mapped` |
| P9 sink filter | `logName:"cloudaudit.googleapis.com"` matches the audit log names on the Cloud Audit Logs page | None |
| P11 Entra sign-in fields | A streamed SignInLogs record carries `callerIpAddress`, `resultDescription`, `properties.userPrincipalName` and `operationName` "Sign-in activity" (Elastic's Azure integration test fixture of an Event Hubs sign-in record) | None |
| P13 Suricata severity | Suricata's alert output (`src/output-json-alert.c`) writes `alert.severity` from the rule's priority | None; the map and its warning ship |
| P17 Windows data stream | Elastic's System integration writes `system.security` (`logs-system.security-*`) with `winlog.event_data` fields; Microsoft documents the event 4768 layout change of January 2025 | None; the 4768 warning ships |

Also checked the same day: the Cisco ASA 9.22 logging page documents `logging permit-hostdown`
(P4's TCP warning), and every preset link answered with the page it names (links use the final
address after redirects). The results are in each preset's `verified_against` and `links`.

## 5. Measurements and gates

* Presets JSON: 36,519 bytes (cap 49,152). Knowledge: 1,491 to 1,507 chunks.
* Bands on a ladder of 10 with the ceiling applied once: a push event bands as a pull event of the
  same raw value except raw 0, 2, 4 and 7, which read one band higher (the OCSF level rounding of
  SPEC 1.3 item 13). CEF 1 reads Low, CEF 8 Critical, a text line Low.
* Tests that pinned the double projection and were corrected: `test_p1_severity_ladder_contract.py`
  (the third shape is now a generic pull source; the push source asserts the identity scale),
  `test_round3_wave5_triage.py` and `test_round7_noise_counters.py` (the other source is pull; the
  push source asserts the default scale).
* Backend: the nine new files hold 145 tests. Every test file that imports a changed module (168
  files, the new ones among them) reads 5,566 passed, 9 skipped and 0 failed with proxy and AWS
  variables unset; the verdict stability gate passes (7 of 7); ruff 0.12.5 fatal set clean over
  `backend/app` and `backend/tests`. The whole suite is the merge step's.
* The rollback lane ran once (SPEC 13.3): both scenarios passed on a local PostgreSQL 16 without
  pgvector, the pinned `v0.2.0` (`57eab676`) and the self-forward scenario. Source config keys are a
  free dictionary in every release, so 0.2.0 and 0.2.1 keep `preset_id`, `records_path` and
  `severity_value_map` and ignore them.
* Console: `check:types` no drift; `npm run lint` 0 errors and 0 warnings; `npm run build:app`
  clean (3,828 modules, entry chunk 318,013 bytes unstamped; only types changed, so the entry is
  untouched). `test:strict` and the full docs and app build are the merge step's (no Console code
  changed here).
* Docs and records: `scripts/check_docs.py` (100 public pages), `build_app_knowledge.py --check`,
  `npm run docs:bundle` and `docs:check`, `check_version.py`, `build_release_notes.py --check` and
  `check_ci_contract.py` pass.
* Spine: `git diff 92ace0fe` of `case_manager.py`, `risk.py` and `signatures.py` is empty.

## 6. Hand-off to SRC part 2

* **API shapes.** `GET /api/connectors`: each manifest has `presets` (empty for third-party and
  for types without presets). A preset: `id`, `name`, `vendor`, `category`, `base_type`,
  `capability`, `role`, `summary`, `keywords`, `config`, `field_mapping`, `severity_scale_max`
  (number or null), `data_view_pattern` (pull only), `evidence_fields_extra`, `steps`, `warnings`,
  `links` (`label`, `href` (`https:` or `help:`), `publisher`), `verified_on`, `verified_against`,
  `unmapped_note`, `sample`, `sample_content_type`. Held rows are server data in `HELD_PRESETS`
  (`name`, `reason`, `follow_up`), not on the wire; the presets page lists them.
* **Applying a preset** (the Console does it at create, SRC-D1, SPEC 6.2): copy `config` into the
  draft and set `config.preset_id`; for a push preset write `preset.role` to `config.role` (ingest
  reads it through `push_role_declared`, so leaving it out changes routing), and for the pull
  preset use it as the suggested feed role in Choose data; copy each `field_mapping` entry into
  `draft.mappings`, which `saveDraft` writes as top-level config keys such as `source_ip_field`
  (Round 19 S12: one place for mappings; both the receivers' `_effective_prefs` and the
  Elasticsearch connector read those keys, and `saveDraft` strips mapping keys from
  `field_mappings_extra`); copy `severity_scale_max` and, for the pull preset,
  `data_view_pattern`. The server checks `preset_id` only at create and seeds the Windows evidence
  list itself. `test_connector_presets._preset_receiver` applies a preset the same way.
* **Parse preview.** `POST /api/sources/parse-preview` takes `severity_scale_max` (send it only to a
  server whose manifests carry `presets`, SRC-D21); each event has `time_source`; the preview
  unwraps `records_path` and applies `severity_value_map` from the draft config.
* **Errors to fields.** `source_preset_unknown` to the catalogue step, `source_records_path_invalid`
  to Records list field, `source_severity_map_invalid` to Severity values, with the messages in 1.6.
* **The Demo walk (SPEC 9) changes**, because P1 is held: walk FortiGate instead. Its first step says
  to publish TCP port 5515; "Preview the sample" shows one record: Source IP 198.51.100.7, no user
  or host, rule 16384, rule name "utm:ips signature dropped", Severity High, the time 22 December
  2026 10:00 UTC "read from the message". Browse shows sixteen presets.
* **Records field order.** The Records list field sits in the "Format" group after the connector's
  own fields; the syslog select's new option values are listed in 1.4 (labels are the raw values
  until readable option labels land, a ROADMAP item).
* **Copy.** SPEC 10's Browse detail line "From rt or the syslog header" is now incomplete: a time
  read from the message also comes from FortiGate `FTNTFGTeventtime` and LEEF `devTime`. Write "From
  the time in the message" (or name `rt`, `FTNTFGTeventtime`, `devTime` and the RFC 5424 header).
* **Docs for part 2.** Part 1 documents only what the server does; part 2 adds, with the Console:
  a "Start from a preset" how-to on `docs/sources/presets.md` (Add a source, search the product,
  review the filled values, preview the sample, save) and Browse connectors; the Severity values
  control and the push role control in `docs/sources/feeds-mapping.md`; and a check, for REC, that
  `presets.md` describes the shipped Console. Until then `presets.md` describes the presets' data
  and links, not a Console flow.

## 7. Merge notes

Files this package shares with sibling wave 1 packages: `connectors/base.py` and
`connectors/registry.py` (KGD part 1's `read_support`), `api/routes.py` and
`api/routes_source_test.py` (RBS part 1), `receivers/syslog.py`, `queues.py`, `objectstore.py`,
`webui/src/lib/types.ts`, `types-sources.ts`, `docs/sources/http-syslog.md` (KGD's edits first, per
S7), `mkdocs.yml`, `DEPLOY.md`. After the merge, regenerate `webui/openapi.json`,
`api-types.gen.ts` (`npm run gen:types`) and the knowledge corpus, and run
`test_connector_presets.py` so the KGD link rule test runs instead of skipping; it is expected to
pass. When a preset or a connector's display name changes, rewrite the generated presets table
with `cd backend && python -m tests.test_connector_presets --write` (the test's failure message
names the same command).

## 8. For REC

* **CHANGELOG `[Unreleased]`, part 1 lines.** Added: vendor presets as connector data (sixteen, with
  steps, warnings, links and a sample); the Records list field for payload receivers; severity
  values for push sources; parse preview reads a draft's ceiling and reports where each time came
  from. Changed: pushed records without a readable time take the time in the message, the queue's
  time or the time they arrive, in that order; syslog Message format offers CEF, LEEF and key=value.
  Fixed: a severity ladder maximum on a push source was applied twice, so its events read as
  Critical; S3 notification keys with spaces or special characters; a settings write that changes
  a source now reaches its running receiver without a restart (review R3). (Part 2 adds Browse,
  the push role control, category marks and the source page.)
* **What's new.** The SPEC's highlight with `{n}` = 16: "Find your product in Add a source. 16 vendor
  presets fill in the connector, the format, the field mapping and the severity ladder, with the
  steps on the vendor's side and a sample you can preview. In Demo Mode, Browse connectors shows them
  all." Screenshots are part 2's.
* **Help Center pages.** `sources/presets.md` (new), `sources/http-syslog.md`,
  `sources/queues-object-stores.md`, `sources/feeds-mapping.md`, `sources/index.md`; `DEPLOY.md` 3.6.
* **Known limitations (0.2.2).** As SPEC 14, with these readings: ten presets held (Palo Alto
  Networks CEF among them, as the vendor no longer supports CEF after PAN-OS 10.0); a syslog preset
  needs its port published in a Compose override, applied again after each supervised update;
  pushed records without their own time use the queue's time or the arrival time, so a late
  delivery can be dated late; rule clusters of push sources whose events were at epoch 0 before
  the upgrade start new cases after it; a push event is stored at its OCSF level's score, so on a
  ladder of 10 raw 0, 2, 4 and 7 read one band higher than a pull source's same raw value, CEF 0 and
  1 read Low, 2 and 3 Medium, 4 to 6 High and 7 to 10 Critical (CEF 7 and 8, High on the CEF scale,
  read Critical, and CEF 4 to 6 fire the default routing severity signal), and a pushed event never
  reads Info; severity values are written as the stored scores so each vendor level reads as the
  band of its own name, and storing a push event's projected value (S20) stays in ROADMAP
  (integration ruling I1); a source an earlier build, or 0.2.0's source editor after a rollback,
  saved with a ladder maximum beside its severity values is left as it is and reads by its severity
  values, its ladder maximum ignored wherever a level is read while it holds them (ruling I12), but
  the events it stored before keep the level they were stored at (every event Critical on a small
  ladder) and nothing rewrites the stored pair or repairs it on load (NP-1);
  S3 list mode can miss files a service names out of
  order; CloudTrail `eventID` is not the event identity; a GuardDuty update adds nothing to its
  case; the Entra, Defender and GuardDuty mappings cover common records only; Cisco ASA over UDP can
  lose messages while Agentic SOC restarts and is message only; the Windows preset's evidence list
  is a copy of the global list at creation; hunts read a push source only through its newest 500
  events; a rollback to 0.2.1 stops applying records lists, severity values and the time chain, and
  a ceiling on a push source reads Critical again; a push source's ceiling is applied once, at
  ingest, so a raw value above it is clamped there with no "out of range" reading on the case and
  no log line (pull sources keep both; review T3); a re-delivered record with no readable time is
  dated by its arrival, so when a rule-only record (no address, user or host) is retried after the
  correlation look-back window or a restart, the retry can fall into another five-minute rule
  bucket and open a second case holding the same event id (webhook, HTTP Event Collector, SQS raw,
  RabbitMQ, NATS, MQTT, Redis Streams, file and syslog; queues with a transport time are not
  affected; review R2).
* **ROADMAP (Round 21).** The held presets with their follow ups (delimited parser, HTTP Event
  Collector alias path, OTLP envelope, webhook verification, ASA message ID parser, Data Replicator
  message shape, a tenant check of the CrowdStrike SIEM Connector); LEEF `devTime` and CEF `rt`
  forms without a zone; storing a push event's projected magnitude; readable option labels for
  manifest selects; `eventID` and other vendor ids as event identity; GuardDuty updates as new
  activity on a case; a server-side preset application for API clients if asked for; an ingest
  time notice when a push value is above its declared ceiling (one log line per source and
  ceiling, reusing the bounded dedupe set in `engine/priority.py`; review T3); a lookup of open
  cases of the same source and rule for an event id already held, before a rule-grouped cluster of
  arrival-dated events opens a new case (review R2); re-verify every preset's vendor pages each
  release, with an age warning at 180 days like the key guides' (review T10).
* **AGENTS.md layout lines.** `connectors/presets.py` (presets as data, `PRESETS`, `HELD_PRESETS`,
  the text and link rules); the receiver config keys `records_path` and `severity_value_map` and the
  time chain (`receivers/common.fallback_clock`, `formats.message_time_ms`);
  `priority.declared_severity_scale_max` and `is_push_source`; `ConnectorManifest.presets`.

## 9. Review and fixes

Two independent reviews read part 1 at `e69618a5`: one on the contract, correctness and the
non-negotiables (R1 to R4), one on tests, docs and operability (T1 to T12). The fixer checked each
finding against the code, fixed the confirmed ones on `r21/src` and recorded the rest here.

| Finding | Verdict | What changed |
|---|---|---|
| R1, T2 (type change gets round the kind rules) | Confirmed | `source_config_extras` exempts an unchanged `records_path` or `severity_value_map` only while the type stays the same, on both write routes; a syslog receiver ignores a stored `records_path` at read. Tests: the type change answers `422` on both routes, an invalid stored value survives an unrelated save, an unknown stored `preset_id` is kept on a same type save and dropped on a type change |
| R2 (#4 edge: an arrival-dated retry can open a second case) | Confirmed | A known limitation for REC (section 8) with a ROADMAP item for an event id lookup; SPEC 8 #4 holds for event ids, not for the rule bucket of an arrival-dated retry after the look-back window or a restart. `test_rule_clusters_no_longer_share_bucket_zero` already pins the bucket change |
| R3 (settings write never reconciles receivers) | Confirmed (predates this package) | `PUT /api/settings` reconciles the receivers when its sources differ from the stored ones, as `POST /api/sources` does. Test in `test_receiver_reconciliation.py`, which fails before the change |
| R4 (hand-off leaves out `role` and where the mapping goes) | Confirmed | Section 6 says a push preset's `role` goes to `config.role` and the mapping goes to `draft.mappings`, saved as top-level config keys. The review's suggested `field_mappings_extra` would contradict Round 19 S12 and `saveDraft`, so it is not used; the parse table test now applies a preset as the Console does |
| T1 (KGD seam test fails after the merge; rules disagree) | Confirmed | `check_link`'s https branch uses `check_href`'s pattern and character rule; the test calls `check_href(href, file=, path=)` and catches only `GuideError`; seven rows added. Run against KGD's generator at `7b0a7e37`: the old test fails, the new one passes |
| T3 (push sources never read out of range; docs still promise it) | Confirmed | `USAGE.md` and `presets.md` say the out of range reading and its log line are for pull sources; known limitation and a ROADMAP item for an ingest time notice (section 8); a test pins the push clamp and the pull notice |
| T4 (syslog ports written by hand) | Confirmed | The generated table gains a Syslog port column; `test_written_syslog_ports_match_the_presets` checks DEPLOY.md 3.6, the presets page range and the syslog page against `PRESETS` |
| T5 (API reference not updated) | Confirmed | `docs/reference/api.md`: the three `422` codes with their messages, the parse preview's `severity_scale_max` and `time_source`, manifest `presets`, how a client applies a preset and the `preset_id` rule; knowledge regenerated (1,507 chunks) |
| T6 (corpus test asserts too little) | Confirmed | The corpus test compares id, time, severity, address, user, host, rule and rule name with what the same receivers read at `05583ede`, run by the fixer on that tree; two times differ on purpose (SRC-D9) and the test names them |
| T7 (page promises steps it does not hold; part 2 docs not handed off) | Confirmed | The page description now says it links to each vendor's setup pages; section 6 lists the docs part 2 adds |
| T8 (no command to regenerate the table) | Confirmed | `cd backend && python -m tests.test_connector_presets --write` rewrites the block; the failure message and section 7 name it |
| T9 (ISO dates, banner, two sentence summary) | Confirmed | "Checked on" dates read "22 December 2026"; the banner names its audience; the Kafka preset's summary is one sentence (presets JSON 36,497 bytes) |
| T10 (no stale check on presets) | Confirmed | A ROADMAP item for REC: re-verify each release, with an age warning at 180 days like the key guides' (a failing test would break CI on a calendar date) |
| T11 (spine comment names the wrong round; dead assertion) | Confirmed | The comment names the Round 19 merge into Testing; the dead assertion and its import are gone |
| T12 (hand-off: mapping destination; message time copy) | Confirmed | Section 6 as in R4, and a copy note for the Browse detail line |

The fixer added eight tests (four in `test_source_upsert_presets.py`, one each in
`test_receiver_reconciliation.py`, `test_connector_presets.py`, `test_receivers_envelope.py` and
`test_severity_read_once.py`) and corrected three (the link seam, the corpus golden and the parse
table's preset application).

Fixer gates, 22 December 2026, with proxy and AWS variables unset: 126 backend test files (every
file that imports or pins a module the fixes changed: the settings and source routes, the
receivers, the presets, the knowledge corpus, plus the package's own files and the verdict
stability gate) read 4,526 passed, 11 skipped and 0 failed; ruff 0.12.5 fatal set clean over
`backend/app` and `backend/tests`; `check:types` no drift; `npm run lint` 0 errors and 0 warnings;
`npm run build:app` clean (3,828 modules, entry 318,013 bytes unstamped, unchanged);
`scripts/check_docs.py` (100 pages), `build_app_knowledge.py --check` (1,507 chunks),
`docs:bundle` and `docs:check`, `check_version.py`, `build_release_notes.py --check` and
`check_ci_contract.py` pass. The spine (`case_manager.py`, `risk.py`, `signatures.py`) still has
an empty diff against `92ace0fe`, and no added line or commit message carries an en or em dash.

---

# SRC part 2, as built

Branch `r21/src`, built on `e5109aaf` (Round 21 sign-off, wave 1 merged, UIL's loading language
and FIX's held-back counts in place). Console only: no backend file, model, route, KV namespace,
index, table, audit action or npm dependency is added. The entry chunk is unchanged in size.

## 10. What shipped

### 10.1 Marks and the logo policy (SPEC 7, SRC-D12, SRC-D24)

* Ten source marks redrawn under their existing ids (Elasticsearch, Splunk, Microsoft Sentinel,
  CrowdStrike, SentinelOne, Microsoft Defender, Wazuh, Kafka, RabbitMQ, Redis Streams), each a
  category or transport drawing: three offset index cards, lines with a rising pulse, a radar
  quarter with a sweep line, a tablet with a lens, a tower with a pulse, a laptop beside a phone with
  a check, two server units with an eye, three lanes with a chevron, a hub with one line in and two
  out, two wavy lines with dots.
* Ten category marks (`design-system/assets/category-marks.ts`, `CategoryMark` on its own subpath
  `@/design-system/category-mark`, never in the barrel): firewall (brick wall), endpoint (device
  with a dot), identity and sign-in (person card), cloud audit (small cloud with a round check
  badge), threat finding (flag), network detection (tripwire), network monitoring (small lens over a
  two way arrow), operating system events (monitor with list lines), standard log format (key chips
  with value lines), log pipeline (three short lines into a funnel, then an arrow).
* `mark-geometry.tsx` holds the one geometry renderer both mark components use. Both catalogue maps
  are built inside `/* @__PURE__ */` calls.
* `DESIGN_SYSTEM_CATALOG.categoryAssets` lists the category marks; `assets` is unchanged. The
  design system guide carries the seven point logo policy and the trademark notice.
* `source-marks.policy.test.tsx` (9 tests): 31 source and 10 category marks, ids and geometry unique
  across both, no two marks sharing more than half of their primitives, the ten redrawn ids kept and
  none of their old paths left, no text, tspan, textPath, image or foreignObject element, every preset
  category has a mark, the barrel exports neither `CategoryMark` nor the catalogue.
* Mark sheet: `mark-sheet.html` and `build-mark-sheet.mjs` beside this note. Reviewed at 16 and
  24 px in light, dark and forced colours: no two marks read as the same object. The groups compared
  side by side were the laptops (Defender, endpoint), the monitors (syslog, operating system events),
  the clouds (GCS, cloud audit), the lines with arrows (Kafka, Kinesis, log pipeline) and the lists
  (SQS, standard log format); each pair differs in outline at 16 px. No mark carries a letterform or
  traces a vendor logo: the redraws were compared against the Elastic cluster, the Splunk chevron,
  the Sentinel shield, the CrowdStrike falcon, the SentinelOne letter, the Defender shield, the Wazuh
  letter, the Kafka node graph, the RabbitMQ rabbit and the Redis stack.

### 10.2 The catalogue (SPEC 5.3, 6.1, SRC-D13, SRC-D19)

`ConnectorPicker` is one catalogue: the products (presets) in their eight groups in order, an empty
group left out, then "Or choose a connector" and the connector groups. One search reads vendor,
product name, keywords, group, connector name and ingest word ("fortinet", "cef" and "syslog" all find
FortiGate); a visually hidden status line counts the matches ("1 product or connector matches"),
and a visible sentence says when nothing does. Cards carry no bordered chip: the mark sits on the
card, the title takes up to two lines, then the ingest word with the capability glyph and word
(Fields mapped, Partly mapped, Message only), then the preset summary or the connector's full first
sentence on up to three lines. "Not read by this backend yet" comes from `manifest.read_support`
(KGD C2; absent reads as supported). One roving tab stop runs across products and connectors. A
"Not built yet" list (computed from the mark catalogue less `generic` and the manifests present)
and the trademark notice close the catalogue. `presets.ts` holds the pure helpers; the lookup used
by the Sources list lives in `preset-lookup.ts` (10.6).

### 10.3 The Add flow with a preset (SPEC 6.2, 6.3, SRC-D11, SRC R1)

* Choosing a preset fills the draft (`applyPreset`: config, `preset_id`, `role` for a push
  connector, the mapping fields, the ladder maximum, the pattern for a pull connector, the name; no
  manifest default written). Connect or Configure opens with an intro Callout "Started from the
  {name} preset" and "Use the plain connector instead" (`plainDraft` keeps the id, typed secrets and
  a changed name), then the sender steps open: ordered steps with code spans, warnings as warning
  Callouts, links that open in a new tab and say so, and "Verified on {day} against {source}.".
* A syslog source shows the publish line with a link to the Help Center's publish section, and two
  enabled syslog sources on one port, socket class and an overlapping address are stopped before
  the save with "{name} already listens on {UDP or TCP} port {n}. Choose another port."
* A push source gets "What this source sends" (`PushRoleSection`): nothing selected until a person
  chooses, Alerts with its warning, Events, and Ignore only when stored.
* The Severity section of a push source shows its severity values as a sentence with Remove.
* Field mapping's "Check the mapping" shows the preset's synthetic sample with "Preview the sample"
  and "Use my own payload"; results give address, user, host, rule, the severity in words and where
  the time came from. `severity_scale_max` is sent only to a server whose manifests list presets.
* The three new refusals land on their fields: `source_preset_unknown` returns to the catalogue with
  an error Callout, `source_records_path_invalid` to Connect or Configure with the field focused,
  `source_severity_map_invalid` to the mapping step under Severity.
* Review lists Started from, Records are, the Severity ladder maximum and the evidence fields
  sentence (three cases). Check delivery starts with the preset's sample.
* SRC R1: a type change drops `records_path` for pull and syslog and `severity_value_map` for pull
  before the save (`draftConfig`), so a carried key never draws a 422.

### 10.4 Browse connectors (SPEC 6.4, SRC-D14, KGD C1)

A lazy chunk (`soc/sources/browse/`). The Sources page offers Browse connectors in place of Add
source in Demo mode and for a viewer without Manage sources, also on the empty page. A task sheet
titled Connectors, focused on open, says why nothing can be connected ("Demo mode manages the
sources, so nothing here can be connected now." or "Ask a SOC administrator to connect one.").
Choosing a card shows its detail: how it ingests, the capability and what it means, "What it maps"
(address, user, host, rule, rule name, severity, time, message), the sender steps, and the sample
with the $0 preview for a viewer who manages sources; a connector shows its full description, "What
it asks for" and `GuideSlot` inside `data-slot="connector-guides"` (returns `null` until KGD part
2). Connect stays focusable, `aria-disabled`, described by the reason. "All connectors" returns to
the catalogue, which stays mounted, with focus on the card chosen.

### 10.5 The source page (SPEC 6.6, SRC-D15, SRC-D28, FIX hand-offs)

* Header on `PageHeader`: "All sources" as the back link, the name, the status as a `StatusDot`
  with its word in `controls`, one primary action (Test now for a manager, else Open in Logs) and a
  "More actions" menu with the rest (Open in Logs when Test now is primary, Make primary, Turn on or
  off, Remove source; nothing that changes a Demo source). A viewer with neither grant sees no
  actions. The chip, the meta line and the title badges are gone.
* Overview: "About this source" (status and reason, connector, Started from with "Set up the sender"
  in an inspector sheet or "A preset this version does not include" with the id, how it ingests,
  Primary, Role or a warning "Not declared" with "Choose in Configuration", Last test, Held until
  their time and Read position with "See feeds"), then the findings, the key callout and the error.
* Feeds tab: "Held until their time" with FIX's sentence and "Counted {relative}.", and "Read
  position", only when the keys say something.
* Configuration: "Started from the {name} preset on {day}." and the push role section.
* Times: chart buckets read "{day}, {clock}" without the zone; each chart caption says "Times in
  {zone}." once.
* Test panel: the reserved C24 row right after C8 (FIX-D19); the C24 evidence view (a caption, Feed,
  Events, Latest; nothing for a stored check, which keeps no evidence; FIX-X1); C16 says "read
  position" and how far ahead (FIX-X2); Re-run this check stays focusable while it runs
  (`aria-disabled`, FIX-X7); the summary bar pins under the Console's top bar on the page and every
  row and control keeps a measured scroll margin below it (FIX-X8); Run and Stop share one width,
  so the bar never rewraps when a run starts or ends (FIX-X9).

### 10.6 Zero entry bytes

The first build of part 2 added 61 bytes to the entry, all in its preload map: the Sources route's
shared chunk was renamed after `presets.ts` (the chunk is named after its last module), and What's
new's `InlineText` became a shared chunk because the sender steps imported it. The lookup the
Sources list needs moved to `preset-lookup.ts`, the Sources page imports its mark before the status
helpers so the shared chunk keeps the name `status`, and the steps render code spans through a
local `StepText`. The first paint test now checks that no mark id reaches the entry, that
`BrowseConnectors` is its own chunk not named in `index.html` or the entry's static imports, and
that no first paint module imports the category marks or the preset helpers.

### 10.7 Help Center

`sources/presets.md` gains "Start from a preset" and "Browse connectors" and says no vendor logo
ships; `sources/feeds-mapping.md` says what a push source sends and how severity values show;
`sources/index.md` describes the header, the About panel and the held and read position rows. The
console map is unchanged; the knowledge corpus is regenerated (1,536 chunks).

## 11. Deviations

1. Copy says "Demo mode" in lower case; the spelling guard refuses "Demo Mode" in Console copy.
2. The mark sheet lives in this package's `SRC/` folder, not `src/` as SPEC 7.5 wrote.
3. Three mark drawings differ from SPEC 7.3 to keep silhouettes apart: cloud audit is a small cloud
   with a round check badge (a large cloud read as the GCS mark), standard log format drops the page
   outline (it read as the File mark), log pipeline is lines into a funnel (the first draft read as
   a mirrored letter E and as the Kinesis curves).
4. `WizardSourceFlow` reads the source list itself when its host passes none, so `Wizard.tsx` is
   not edited (S4 was already done by UIL).
5. A preset whose vendor is "Any" titles its steps "Set up the sender".
6. The connector detail's field list is titled "What it asks for"; secret fields end ", Secret".
7. The About panel's "How it ingests" also says "Pulls every second", "Pulls, but Demo mode never
   polls it" and "Pulls on a schedule" (no interval known).
8. The info notes use Callout `intro`; the design system has no `info` intent.
9. The C24 view shows each feed's id, not its pattern: C24's evidence holds `feed_id`, `future` and
   `latest` only, and no "at least" flag.
10. In Demo mode the source page's menu holds Open in Logs (SPEC 6.6); the Round 19 test that
    expected no menu in Demo now checks that the menu holds nothing that changes the source.
11. The back link's leave guard: `PageHeader` follows the router, whose guard asks only on a page
    change, and `#/sources` is the same page, so the source page captures the click itself and asks
    with its own dialog (the Round 19 behaviour), without editing `PageHeader`.
12. Sender steps render through a local code span renderer, not What's new's `InlineText` (10.6);
    preset text carries code spans only, never bold.
13. The overflow menu sits after the primary in `actions` until UIG2's `menu` slot merges (SPEC
    SRC-D28 foresees this).

## 12. Measurements and gates

* **Entry chunk**, stamped (`TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`, a 40 character
  SHA, an ISO date): 310,091 bytes before (on `e5109aaf`) and 310,091 after; unstamped after
  310,045. Equal stamped sizes mean equal unstamped ones. No bytes added.
* **Bundle first paint** with `REQUIRE_DIST_BUILD=1` on the stamped build: 38 passed.
* **Vitest**: the files touched or pinning what changed (design system, the connector picker, every
  `soc/sources` suite, the Sources page, the four Wizard suites, first paint and the six guard
  suites): 50 files, 615 tests passed, no stderr. New files: `ConnectorPicker.presets.test.tsx`
  (9), `presets.test.ts` (10), `AddSourceFlow.presets.test.tsx` (12), `PushRoleSection.test.tsx`
  (4), `BrowseConnectors.test.tsx` (4), `source-marks.policy.test.tsx` (9); `draft.test.ts` (+7),
  `SourcePage.test.tsx` (header, About, held rows, Feeds rows, charts, the leave guard),
  `Sources.test.tsx` (+4), `TestPanel.test.tsx` (+3), `evidence.test.tsx` (+4).
* `tsc --noEmit` clean; eslint on every changed file 0 errors, 0 warnings; `npm run gates` passes
  (37 tokens, contrast on 290 axes, no new arbitrary text size or raw hex, CVD ramps, 365 login
  composites); the full `npm run build` clean (3,843 modules); `docs:check`, `check_docs.py` (102
  pages) and `build_app_knowledge.py --check` (1,536 chunks) pass; the backend knowledge, preset and
  documentation test files (11) pass with the proxy and AWS variables unset. `check:types` was not
  needed: no backend model changed.
* **axe** (WCAG 2.2 AA tags) in the seeded Demo, light and dark at 1440 px: the Sources list, the
  Browse catalogue, the FortiGate detail with its preview, the Elasticsearch source page and its
  Test tab: 0 violations.
* **Layout shift** of Run again over a stored report on the Demo's Elasticsearch source, after the
  input window: 1440 px 0.019, 390 px 0.032 (0.166 at 390 px before Run and Stop shared a width);
  the remaining shift comes from rows that are shorter while checking than when done.

### 12.1 Screenshots

Taken in the seeded Demo at device scale 2, in the round's SRC screenshot folder (scratchpad, not
committed): `mark-sheet-themes.png`, `mark-sheet-forced.png`; for each of 1440 and 390 px in light
and dark: `sources-list-*`, `browse-catalogue-*`, `browse-search-fortinet-*`,
`browse-detail-fortigate-*`, `browse-detail-fortigate-preview-*`, `source-page-elastic-*`,
`source-page-syslog-*`; at 1440 px in both themes: `source-test-c24-*`. The Add flow with a preset
cannot be shown in Demo mode, which offers no Add source; Vitest covers it.

## 13. Hand-offs

* **UIG2**: move the source page's "More actions" menu from `actions` into the `menu` slot (SPEC
  SRC-D28). The page wraps `PageHeader` in a `contents` element whose click capture asks before
  following "All sources" with an unsaved draft (11, item 11); a same-route option on the router's
  guard or a back guard prop on `PageHeader` would let it go.
* **TOUR part 2**: the reserved anchors are `data-tour="sources-browse"` on the Browse connectors
  button (`pages/Sources.tsx`, `browseButton`) and `data-tour="catalogue-search"` on the
  catalogue's search field (`components/ConnectorPicker.tsx`). Neither is added here.
* **KGD part 2**: `soc/sources/browse/GuideSlot.tsx` returns `null`; its host
  `ConnectorDetail.tsx` renders it for connectors only, inside `data-slot="connector-guides"`.
  `BrowseConnectors.test.tsx` asserts the slot is empty and needs its last assertion updated when
  the guides land.
* **FIX**: X1, X2, X7, X8 and the reserved C24 row are done; X9 is measured in 12.
* **REC**:
  * CHANGELOG `[Unreleased]`, part 2 lines. Added: a product catalogue in Add a source, with vendor
    search, capability words and the sender's steps; Browse connectors, also in Demo mode and for
    viewers who cannot add a source; a sample preview before saving; what a push source sends
    (Alerts or Events); ten category marks. Changed: ten source marks redrawn as category drawings
    with no vendor logos; the source page header and its About panel; chart times name their zone
    once. Fixed: the Test panel's bar no longer covers a focused row and no longer jumps when a run
    starts; Re-run this check keeps focus; C24 and C16 evidence in plain words; a type change no
    longer carries keys the new connector refuses.
  * What's new highlight: "Find your product in Add a source. 16 products fill in the connector,
    the format, the field mapping and the severity, show the steps on the vendor's side, and
    preview a synthetic sample before you save. In Demo mode, Browse connectors shows them all."
    Screenshot: `browse-detail-fortigate-preview-1440-light.png` (dark pair available), with
    `browse-catalogue-1440-light.png` as the second image.
  * Help Center pages: `sources/presets.md`, `sources/feeds-mapping.md`, `sources/index.md`,
    `development/design-system.md`.
  * Known limitations: the Add flow with a preset cannot be tried in Demo mode (Browse shows the
    catalogue and the preview); severity values can be removed but not edited in the Console; a
    test run over a stored report still moves rows slightly (12); a connector manifest without
    `read_support` reads as supported; marks are reviewed by eye on the mark sheet, not by a raster
    test.
  * ROADMAP items: a severity values editor; equal row heights while checking, to take the stored
    report run's layout shift to 0; a same-route leave guard in the router or `PageHeader`;
    documentation screenshots of the Add flow from a non-Demo stack.

## 14. Review and fixes (part 2)

Two independent reviews read part 2 at `bd124d04`: one on the contract, correctness and the
non-negotiables (C1 to C6, T1 to T3), one on the experience, copy, accessibility and loading (X1
to X17, from a seeded Demo and a non-Demo pass). A first fixer started on the contract findings
and stopped at a usage limit with its work uncommitted; the resumed fixer read that work, kept
it (it matched the findings and passed its tests), finished what was missing (C5 in the wizard,
a quiet refresh for X13, the Feeds tab half of C6, a stronger X6 test, a guard for an empty
verified line, the Parquet format word) and committed it in six focused commits. Every finding
was checked against `bd124d04` before its fix; each test below was checked to fail with the fix
reverted: 46 mutations, 45 killed; the one survivor is equivalent (with the list loaded, the no
match sentence cannot show without a query), and the X6 test was made to hold focus on the
button after its first mutation survived.

| Finding | Verdict | What changed |
|---|---|---|
| C1 (Turn on skips the port check) | Confirmed | `enableConflict` in `draft.ts`: the list's switch, its bulk Turn on (which counts the sources it has just turned on) and the source page's menu refuse with the reason and send no write. Tests in `draft.test.ts`, `Sources.test.tsx`, `SourcePage.test.tsx` |
| C2 (catalogue with no manifests) | Confirmed | `notBuiltYet([])` is empty; the picker says the list is not available instead of no match; Browse shows the shared loading state while the list loads |
| C3 (unknown preset category) | Confirmed | `hasCategoryMark`; a category this version cannot draw keeps the connector's mark (list row, card, detail) and its card is listed under Other products |
| C4 (Choose in Configuration for every viewer) | Confirmed | Shown only to a viewer who manages sources outside Demo; others read "A SOC administrator can choose it." |
| C5 (Events help ignores the routing mode in Add) | Confirmed | The Sources page passes `routingMode` to the flow; the wizard reads it on use (a dynamic import, so its chunk keeps its imports); tests for both |
| C6 (At least 1 events) | Confirmed | One count chooses noun and verb on the About panel and the Feeds tab; tests for both |
| T1 (older server test passes on broken code) | Confirmed | The test types a ladder maximum and runs for a server with and without `presets` |
| T2 (no test on preset link hrefs or step markup) | Confirmed | `presetLinkHref` cases (javascript, http, user info, port, data, protocol relative, help) and a rendering test that steps and warnings stay text |
| T3 (five behaviours untested) | Confirmed | Tests for the Configuration port error, Delivery starting from the sample with its content type only while unchanged, push role words, focus on the records path field after its 422, and no Severity values line on a pull source |
| X1 (sender sheet body not inset) | Confirmed | Body inset `px-6 pb-6 pt-4`; the sheet opens on its title |
| X2 (Demo Browse contradicts the list) | Confirmed | Not built yet marks a type the Demo's own sources use, "simulated in this Demo"; such a source's About reads "simulated in Demo mode" |
| X3 (What it maps claims the default fields) | Confirmed | `mapsReading`: the preset's field; for a syslog CEF or LEEF preset what the parser reads from the message (from `receivers/formats.py`); the default fields only for a fully mapped preset; otherwise "Not set by this preset" with a footnote. The review's "Not in these records" is covered by the capability note above the list, so the rows do not repeat it |
| X4 (port conflict not accessible) | Confirmed | `fieldErrors` on `ConnectionSection` and `FieldRow`: the sentence sits under Port with `role="alert"`, the input is `aria-invalid` and described by it; a blocked Continue focuses Port |
| X5 (preview labels the rule name as rule) | Confirmed | The preview reads "rule name" and "Address", names the format in words and leaves out an empty message; one `ParsedEventItem` for both previews. Returning the rule id from the server is a part 1 follow-up |
| X6 (focus lost after a control removes itself) | Confirmed | Focus moves to the step heading after Use the plain connector instead, and to the ladder field after Remove severity values, which is named and announced |
| X7 (developer asides on cards) | Confirmed | `cardSentence`: the first sentence without asides or the clause after a semicolon, one plain sentence for Splunk HEC; the detail keeps the full description below; a file connector reads File tail |
| X8 (links break when they wrap) | Confirmed | The link is inline with the icon after its last word |
| X9 (vendor in the heading; capital in the stamp) | Confirmed | The steps are always headed "Set up the sender"; eleven `verified_against` texts start in lower case and the preset model refuses a capitalised sentence start |
| X10 (one item menu) | Confirmed | When Open in Logs is the only other action it is a ghost button (UIG2 H3), as in Demo mode |
| X11 (reason shown twice) | Confirmed | The header leaves the reason out while a detail is open; the footer keeps it, linked to Connect |
| X12 (feed ids and a table of zeros in C24) | Confirmed | Feeds read by their names on the page; a pass shows its caption without the table |
| X13 (list not reloaded after Add closes) | Confirmed (predates part 2) | Closing the flow refreshes the list in place, with no loading state or error banner, so an empty page never flickers |
| X14 (Enter in an empty search; Not built yet unfiltered) | Confirmed | Enter chooses only for a search; Not built yet follows the search; the sentence points to "a product preset" |
| X15 (copy consistency) | Confirmed | "Alerts and events"; the Cases caption says its days are in the SLA zone; the push Alerts help agrees with the warning; "Severity ladder maximum 8."; no "No message" line |
| X16 (sample shown as one line; no way back) | Confirmed | A JSON sample is shown indented (the raw sample is still sent); "Use the sample" after "Use my own payload"; the empty result area says what will fill it |
| X17 (two mark families look alike at 16 px) | Confirmed | Log pipeline is three nodes joined into a rounded pipe (id now `category.log_pipeline.merge-pipe`, SPEC 7.3 said `merge-arrow`); Splunk is three result bars on a baseline under its id. Checked by eye on the rebuilt mark sheet beside Kafka, Kinesis and Beats |

Fixer gates, 23 December 2026: `tsc --noEmit` clean; eslint on every changed file 0 problems;
`npm run gates` passes; `check:types` no drift; the package and guard Vitest files (50 files, 631
tests) pass with no stderr; the stamped build (`TLSOC_VERSION=0.2.2`, testing, a 40 character SHA,
an ISO date; 3,843 modules) gives an entry chunk of 310,091 bytes, unchanged from `e5109aaf`;
bundle first paint with `REQUIRE_DIST_BUILD=1` 38 passed; `docs:check`, `check_docs.py` (102
pages) and `build_app_knowledge.py --check` (1,536 chunks) pass; nine backend files (presets,
parse preview, preset upsert, knowledge, key guides, shipped content, hidden characters, release
records, Help Center) read 406 passed and 8 skipped with the proxy and AWS variables unset. In
the seeded Demo, Browse marks Splunk, Microsoft Sentinel and QRadar as simulated, Enter in an
empty search opens nothing, the CloudTrail detail reads "Not set by this preset" with its
footnote, the FortiGate preview reads "rule name", the Splunk source's About reads "simulated in
Demo mode" with Test now and Open in Logs as two buttons, and axe reports 0 violations on the
detail and the page. The spine has an empty diff against `92ace0fe`, and no added line or commit
message carries an en or em dash.

Left for others: UIG2 keeps the one secondary action rule when it moves the menu into the
`menu` slot; SRC part 1 may return the rule id beside the rule name in the parse preview (X5);
REC adds the review fixes to the CHANGELOG part 2 lines (the port check on Turn on, Browse in
Demo mode marking simulated types).

## Integration fixes (2026-12-24, ruling I1)

The integration review of `30560754` confirmed CON-1, SAFE-1 and REC-1 as one cluster: the four
preset severity value maps were written on the OCSF cuts (90, 70, 40, 15), but a push event is
stored at its OCSF level's score and every product reader bands that score on the 74/48/22/8
ladder, so each mapped value read one band higher than the warning, the parse preview and the Help
Center said, and a vendor Medium (Suricata priority 2, Google Cloud and Azure Warning, Check Point
Medium) fired the default routing severity signal. A ladder maximum entered beside severity values
was also accepted and applied after the map, so every event read Critical. Fixed on
`r21/int-sev`:

* **Maps re-based** (`connectors/presets.py`). Values are the stored scores (10 Low, 30 Medium, 50
  High, 75 and 90 Critical), so the Severity section's "reads as" number is what is stored and a
  later change to store the projected value (S20) keeps every band. Suricata `{"1": 50, "2": 30,
  "3": 10, "*": 10}`; Google Cloud Default, Debug, Info and Notice 10, Warning 30, Error 50,
  Critical 75, Alert and Emergency 90; Azure Verbose, Informational and Information 10, Warning 30,
  Error 50, Critical 90; Check Point Unknown, Informational and Low 10, Medium 30, High 50,
  Very-High 75, Critical 90, and its numbers by the CEF scale's names (0 to 3 at 10, 4 to 6 at 30, 7
  and 8 at 50, 9 and 10 at 75). The CEF numbers were re-based too, unlike the verifier's note,
  because the ruling asks every documented level to read as the band of its name and the map read
  CEF 4 to 6 (Medium) as High. The Suricata and Check Point warnings say what is read.
* **Preview band.** `parse_preview` gives each event `level`, read from the stored score through
  the one resolver; `ReceiverParsedEvent.level` is optional, and `ParsedEventItem` shows it, or for
  an older server the band of the OCSF id's stored score. The OCSF word table is gone.
* **Never both.** `routes_source_test.refuse_severity_map_with_ladder` answers `422
  source_severity_map_invalid` ("Severity values already read on the 0 to 100 scale, so this
  source cannot also have a severity ladder maximum. Remove the severity values or clear the ladder
  maximum.") when a source that receives events would hold usable severity values beside a ladder
  maximum: on create and update (before the key check and again on the freshest stored copy; an
  omitted ladder keeps the stored one, an explicit `null` clears it), on `PUT /api/settings` with
  the source's id, and on the parse preview (the draft's ladder, else the saved source's).
  `test_map_then_ceiling` stays as normaliser arithmetic with its docstring saying so. The
  Severity section disables the ladder field beside severity values with one sentence and leaves
  out the last test's suggestion there; Remove enables it.
* **A source already holding both (NP-1, second round).** The verifier found that the strict rule
  blocked every `PUT /api/settings`, a budget-only save included, every toggle and save of a source
  stored with both, and its parse preview, while the Configuration tab disabled the field the
  refusal asked to clear. 0.2.0's source editor keeps a source's config, severity values included,
  and has a ladder field, so a rollback can write the pair. The rule now refuses only a write that
  gives a source both, or changes either one or the type of a source that holds both, against the
  stored copy, as `source_config_extras` leaves an unchanged value alone; the settings refusal
  names the source ("Source 'cp' has severity values, which already read on the 0 to 100 scale, so
  it cannot also have a severity ladder maximum. Remove its severity values or clear its ladder
  maximum."); the parse preview reads a saved source as it stands (Critical, as its events are
  stored); and the Severity section keeps a ladder an earlier version saved beside the values
  enabled, with one sentence ("An earlier version saved this ladder maximum beside the severity
  values. It is applied after them, so this source's events read at the wrong severity. Clear it,
  or remove the severity values."), and keeps it enabled while it is cleared so focus stays. A
  repair on load (drop the ladder in `config.py`, or ignore it in `ocsf/ecs.py` while a usable map
  is present) would stop such a source reading Critical without a save; both files are outside
  this track, so it is a known limitation (section 8). The Check Point warning and
  `sources/presets.md` now say the CEF numbers read by the scale's names, with 9 and 10 Very-High
  on the CEF scale and read Critical (NP-3).
* **Pages.** `sources/feeds-mapping.md`, `sources/presets.md`, `sources/http-syslog.md` and the
  `422 source_severity_map_invalid` row of `reference/api.md` say what is read, including that a
  pushed event never reads Info and that a ladder of 10 reads CEF 7 and 8 as Critical; "so High
  reads as High" is gone. The Demo seeds no source from these presets (Browse connectors lists them
  in Demo mode and previews their samples, which read the new bands, deterministically), and the
  screenshot pipeline captures none of them.
* **Tests.** `test_preset_severity_bands.py` (new) pins every key of the four maps from the
  receiver parse of the preset's own sample to the stored score, the Logs level, the case band, the
  parse preview level and the default routing signal; `test_source_upsert_presets.py` refuses both
  on each path; `test_connector_presets.py`, `test_parse_preview_presets.py` and
  `test_receivers_severity_map.py` read the new values; Vitest `ParsePreviewPanel.severity` and
  `SeveritySection` cover the Console.
* **Left for others.** The regenerated knowledge corpus and Console map (ruling I9); the
  parse-preview row of `reference/api.md` (it does not list the per-event `level`) and the severity
  ladder paragraph of `USAGE.md` (which still says to declare a ladder for any source not on 0 to
  100, which a source with severity values now refuses) are outside this track's files (NP-2). The
  presets paragraph of `reference/api.md` ("a value equal to the stored one is not checked again
  unless the source's type changes") is true of the never-both rule too after NP-1.

## I11 and I12 (2026-12-24)

The sign-off's rulings on what the integration left open (`SIGNOFF.md`, I11 and I12) were built on
`r21/p2-sev`. They supersede two readings above: the NP-1 bullet's "the parse preview reads a saved
source as it stands (Critical, as its events are stored)" and the latched held-both sentence of the
Severity section.

* **I12, one reading for a source holding both** (`engine/priority.py`). `reads_by_severity_values`
  is true for a source whose type receives events (the connector registry names it a receiver, the
  only kind that applies severity values) while `clean_severity_value_map` finds a usable map in
  its config. `declared_severity_scale_max` returns the default ceiling for such a source, so the
  one resolver, `severity_scale_max_for_source`, and its native-ladder half agree on it. That half
  is the one place a pushed value is read on its ladder (`ocsf.ecs._severity_scale`, called by
  `generic_to_ocsf` for every pushed record and by the parse preview), so the culprit was there:
  `severity_scale_max_for_source` already returned the default for every push source since
  SRC-D23. With the ladder ignored, each event of a held-both source is stored at the band its own
  value names, and every reader of the stored score reads that band. The stored configuration is
  not rewritten and nothing is repaired on load; saves keep the I1 rule and NP-1's leave-it rule.
  Before the change, with a ladder of 10 written straight into Preferences, 30 of the 38 preset
  keys read another band than their own (every key was stored at 90, Critical); after it, every key
  reads its own band.
* **The callers, one by one.** `ocsf/ecs.py` (`_severity_scale`, both mappers): pushed records of a
  held-both source now project the mapped value on 0 to 100; `ecs_to_ocsf` serves pull hits and
  the Demo generator, which never qualify. `connectors/elastic.py` (the feed severity floor),
  `engine/poller.py` (three sites) and `engine/source_test.py` (the C-check target's ceiling) read
  pull sources only, unchanged. `engine/ingest.py` (the push noise counters),
  `engine/event_detection.py`, `engine/noise_counters.py` (a re-export), `engine/events_routing.py`
  (the severity signal), `engine/hunt_leads.py` (a push ring opened at the resolver's ceiling),
  `engine/receiver_test.py` (the preview's stored scale), `api/routes_log_event.py`,
  `api/routes_case_events.py`, `agents/chat_tools/logs.py` (the chat severity breakdown) and
  `priority._scale_max_for_case` (the case band) already read a push source on the default ceiling;
  they now read the corrected stored score. `engine/log_rows.py`, `engine/log_explore.py` and
  `api/routes_rule_summary.py` read a push source on the default ceiling by kind and a pull source
  through the resolver, unchanged. `engine/severity_levels.py` wraps the resolver (docstring only).
* **I11, the Severity section** (`webui/src/soc/sources/sections/OtherSections.tsx`). The section
  takes the stored source (`saved`, passed by the Configuration tab) and reads its ladder maximum
  and severity values on every render, so a save that changes them is read without a remount. Beside
  severity values it says, with the field's `aria-describedby`: the held sentence ("An earlier
  version saved this ladder maximum beside the severity values. It is ignored while severity values
  are set.") with one **Clear** control (accessible name "Clear ladder maximum"; it empties the field,
  moves focus to it and the save sends an explicit `null`) only while the field holds the stored
  value; for any other value, "A source with severity values takes no ladder maximum, so saving
  this value is refused. Clear it, or remove the severity values."; for an empty field while the
  stored source still holds a ladder, "Severity values already read on the 0 to 100 scale, so this
  field stays empty. Save to clear the ladder maximum saved before."; and otherwise the I1 sentence
  with the field disabled. The field stays enabled while the stored source holds a ladder, so
  clearing it never drops focus.
* **Tests.** `test_preset_severity_bands.py`: every preset key on a source held with a ladder of 10,
  from the receiver parse to the stored score, the Logs level, the case band and the routing signal,
  and through the parse preview of the saved source (42 cases fail before the change); a pull source
  with a map in its config and receivers with no, empty, unusable or malformed maps keep their
  ladder (pinned, unchanged). `test_source_upsert_presets.py`: the held-both preview reads High.
  Vitest `SeveritySection.test.tsx`: a held-both source opened fresh, Clear, clear then type a new
  value and the stored one again, the Add flow with both in a draft, and through the Configuration
  tab a new value refused with the server's sentence shown and a cleared ladder saved as `null`
  with no held sentence on the same tab and when reopened (6 cases fail on the earlier section).
* **Pages.** `sources/feeds-mapping.md` says a source holding both reads by its severity values,
  its ladder maximum ignored while it holds them, that events already stored keep their level, and
  names the Console's sentence and **Clear**. `sources/presets.md` says nothing about a source
  holding both, so it is unchanged. The knowledge corpus is the merge step's (ruling I9).
* **For REC.** The known limitation "a source saved with both ... reads Critical until a save clears
  one" (`INT.md` section 8) becomes: such a source reads by its severity values and ignores its
  ladder maximum, and the events it stored before this build keep the level they were stored at.
  The ROADMAP item for a repair on load (NP-1) is withdrawn: I12 rules it out.
* **The verifier's two follow-ups.** NEW-SEV-1 (`engine/receiver_test.py`): a parse preview by
  source id of a draft that removes the severity values from a source holding both read the stored
  source's values, so the ladder was ignored for a draft that held none (Low where the saved draft
  reads Critical). With no ladder maximum in the request, the preview now reads a copy of the saved
  source carrying the draft's config, as it already did with a transient source when the request
  names one, so `reads_by_severity_values` follows the draft. The API only; the Console previews by
  source id in the Add flow alone. NEW-SEV-2 (`webui/src/soc/sources/page/ConfigurationTab.tsx`):
  the source page resets the draft from the saved source at once but reads its source list again
  only after the save, so until that read landed the Severity section read the source from before
  the save (the cleared sentence and the live status after a successful clear, for good when the
  reload failed). The tab now hands the section the source the save returned while the page's list
  still shows the one from before it (the same object, or the same `updated_at`). Tests:
  `test_source_upsert_presets.py` previews the values-removed draft and the saved draft and expects
  both Critical (it read Low before the fix); `SeveritySection.test.tsx` holds the list reload as the
  source page does, checks the I1 sentence straight after the save, after the reload and when
  reopened, and when the reload fails (both cases fail before the fix). The source page's own
  "Unsaved changes" line and leave guard read the same stale list in that window; they predate I11
  and are left as they are.

## I17 to I20 (2026-12-24)

The sign-off's rulings on what the I11 to I13 tracks left open (`SIGNOFF.md`, I17 to I20) were
built on `r21/p3-src`, one commit each (`849d6e89`, `db03e329`, `ac4d21a0`, `d951d4ad`). They
supersede two readings above: the NEW-SEV-2 bullet's `storedNow` hand-over in the Configuration
tab, and its closing sentence that the source page's "Unsaved changes" line and leave guard read
the stale list.

* **I17, the Severity tests' scope** (VSEV2-1, `SeveritySection.test.tsx`). The Configuration tab
  cases' `section()` helper reads `screen.getByRole('region', { name: 'Severity' })`, the
  section's own element (`source-section-severity`), with no fallback: a missing section fails the
  query. A new case proves the scope bites: a decoy paragraph with the refused sentence appended to
  the page outside the section satisfies a page query and not a section query. With the old helper
  (`#severity`, falling back to `document.body`) put back in place, that case fails ("expected
  `<p></p>` to be null").
* **I18, one usable-map rule** (VSEV2-2, `sections/OtherSections.tsx`). `severityValueMap` is now
  the server's `clean_severity_value_map`: each key stripped as Python's `str.strip()` strips it
  (the information separators and next line are whitespace to the server, a byte order mark is
  not, so the Console strips by Python's set, not `trim()`) and lower-cased must match
  `^(\*|[a-z0-9_.-]{1,32})$`; each value is a number from 0 to 1000, never a boolean or a numeral in
  text; a later key that reads alike replaces the value in its place; at most 32 entries are kept;
  nothing usable is no severity values. The I1 disabling, the held sentence and `savedBoth` all
  read it, and so does the "Severity values:" sentence (the cleaned keys). The golden table
  `sections/severity-values.contract.json` holds 40 cases (key and value or a whole map, usable or
  not, the cleaned map), read by `backend/tests/test_severity_value_map_contract.py` against
  `clean_severity_value_map` and `reads_by_severity_values` (81 pass) and by
  `sections/__tests__/severityValueMap.contract.test.ts` against the Console rule (41 pass; 22 of
  them fail on the earlier rule). `SeveritySection.test.tsx` adds `{"bad key!": 50}` with a ladder
  of 10: the field enabled with its value, no held, refused or cleared sentence, no values row, the
  last test's suggestion offered, a map with one usable entry beside it still held, and through the
  Configuration tab a new ladder of 8 saved with no refusal (3 cases fail on the earlier rule). The
  mock server's usable check is the shared rule. One limit: a JavaScript object lists keys that read
  as integers first, so for a stored map of more than 32 entries, or with two keys that read alike
  once stripped, the Console may keep other entries than the server; a save refuses both, so only an
  earlier build or a direct config write stores such a map, and the table holds no case where a
  key's place changes the answer.
* **I19, the reload window after a save** (Round 19 code; `SourcePage.tsx`, `ConfigurationTab.tsx`).
  `SourcePage` holds the source a save returned (`useSavedSource`) and reads it while the list
  still shows a source the save replaced: the same list object, or a replaced revision
  (`updated_at`), so a failed reload, or a slower read that started before the save and lands after
  it, keeps the saved reading, a second save in the window builds on the first, and once the list
  shows the saved source or any newer change it is read again. The header, every tab, the draft
  seed, "Unsaved changes", the leave guard and the next save's `expected_updated_at` read it. The
  Configuration tab's `storedNow` and `listedAsBefore` are removed: it hands the Severity section
  the source the page gives it. The Severity tests' page harness holds its source through the same
  hook, and the NEW-SEV-2 cases pass with their assertions unchanged. Tests (`SourcePage.test.tsx`, against a mock server
  that keeps the revision check): a second save before the list reload lands carries the first
  save's revision and is not refused, with "No unsaved changes" and the saved name in the header
  straight after the first save; All sources leaves without asking straight after a save; a failed
  reload and a stale earlier read keep the saved reading and a newer list is read. All three fail
  on the base page; the second save there sent the stale revision and got the conflict. In the
  browser on the seeded Demo's backend (Demo mode off, one webhook source, the list reload held 15
  seconds): on the base page the line read "Unsaved changes" after a successful save and the second
  save, 4 seconds later, sent the stale `updated_at` and showed "Someone changed this source after
  you opened it."; on this build both saves landed inside the held window (7.8 and 8.2 seconds), the
  second carried the first save's revision, no conflict, and the line read "No unsaved changes"
  before and after the reload.
* **The re-seed effect, fixed in the second round** (Round 19 code; VSRC1-2, see below). As built
  first, `SourcePage`'s re-seed effect compared the draft with the new seed, so a fresh read never
  re-seeded an unedited draft. Its reach was wider than "a newer list from someone else": the
  page's own header Turn off, once its reload landed, left the Configuration tab reading "Unsaved
  changes" with no edit and the Turned on switch on, and a rename saved from there sent `enabled:
  true` with the fresh revision, so the server answered 200 and the source was silently turned back
  on; and the 409 alert's Reload, whose copy says "Reloading shows their changes and drops yours",
  left the stale fields in place once the list landed, so a save from there wrote them over the
  other change.
* **I20, the preview of a type change** (`engine/receiver_test.py`, `parse_preview` only). A preview
  by source id whose draft changes the type now reads a copy of the saved source with the draft's
  config, its type and the first ingest mode that type takes, as a transient source is read; a
  draft that keeps the type reads as before. A saved pull source (OpenSearch, ladder 10) previewed
  as a webhook read a raw 5, stored at 50 on that ladder, on the ladder again: Critical, where a
  transient webhook and the same draft once saved read High. `test_source_upsert_presets.py`
  previews that draft, a transient with the same ladder and the saved draft, and expects all three
  `("high", 3)` (it read `("critical", 3)` before). The fix stays inside `parse_preview`, so this is
  not an API-only note; `reference/api.md` says nothing about type changes in a preview and is
  unchanged.

### I19 and I17 to I20, second round (2026-12-24)

The SRC verifier's first round (`VSRC1-1` to `VSRC1-3`) found I19 only partly met. Three commits on
`r21/p3-src` (`9dd504ff`, `d45ab8c6`, `d3f2cfe1`) close VSRC1-1, VSRC1-2 and one more gap found on
the way; VSRC1-3 is outside this track's files and left open (below). I17, I18 and I20 were confirmed
fixed and are unchanged.

* **VSRC1-2, an unedited draft follows a fresh read** (`9dd504ff`, `SourcePage.tsx`). The re-seed
  effect now compares the draft with the previous seed (`lastSeed`): a draft that still reads it is
  unedited and takes the fresh source, an edited draft keeps its edits. It is a layout effect, so
  "Unsaved changes" never flashes between the two renders. The I19 block's mock server now answers
  the header's saves too and gives someone else's change a revision of its own. Tests, all three
  failing on the page before: Turn off whose reload lands reads "No unsaved changes" with Turned on
  off, and the next rename saves `enabled: false`; someone else's newer list re-seeds an unedited
  draft and keeps an edited one; after a 409, Reload shows their name once the list lands and the
  next save carries their revision.
* **VSRC1-1, the header's saves feed the saved reading** (`d45ab8c6`, `SourcePage.tsx`, ruling I19).
  Turn on, Turn off and Make primary save through `api.upsertSource`, which answers with the saved
  source, but the page only awaited its reload, so the window I19 closes for the Configuration save
  stayed open after a header save: the next rename sent the revision from before Turn off with
  `enabled: true` and got 409 `source_changed`. The header save now hands what it returned to
  `useSavedSource` before its reload. An unedited draft takes the saved source; an edited draft keeps
  its edits and takes what the action saved (Turned on, Primary source), so a later save never undoes
  it. Tests, both failing before: Turn off with a reload that never lands reads Disabled at once and
  the next rename carries the Turn off revision with `enabled: false`; Make primary with an edited
  draft keeps the rename, checks Primary source, and the save carries its revision.
* **Found on the way: `can_browse` in the saved reading** (`d3f2cfe1`, `SourcePage.tsx`, I19).
  `POST /api/sources` answers without `can_browse`, which `GET /api/sources` computes from the
  source's type, so straight after a save the page read it as absent and More actions lost Open in
  Logs until the reload landed, or for good when it failed (the page before I19 read the list and
  kept it). `useSavedSource` keeps the list's value when the answer has none: it depends only on the
  type, which a save never changes. The mock server now answers saves without `can_browse`, as the
  route does; the test (More actions still lists Open in Logs after a save whose reload never lands)
  fails before.
* **In the browser** (the seeded Demo's backend with Demo mode off, one webhook source, Playwright).
  On the page before these commits: Turn off with the list read aborted kept the header on Listening
  and the rename sent the revision from before Turn off and got 409; Turn off with the read landing
  read "Unsaved changes" with no edit and the rename stored `enabled: true`; after a 409, Reload left
  the old name in the field with "Unsaved changes"; a save with the list read held dropped Open in
  Logs from More actions. On this build: the header read Disabled at once with "No unsaved changes"
  and the switch off, and the rename carried the Turn off revision with `enabled: false` and was
  stored off, with the read aborted and with it landing; after a 409, Reload showed "Renamed by
  someone else" with "No unsaved changes" and the next save carried their revision (200); and More
  actions kept Open in Logs while the read was held.
* **Left open, outside this track's files: VSRC1-3** (`connectors/receivers/formats.py`). A JSON
  integer too large for a float as a severity value (a 1 followed by 400 zeros) makes
  `_map_value` raise `OverflowError`, so a save answers 500 where `1e400` answers 422
  `source_severity_map_invalid`; the Console's I18 rule reads the value as unusable (JSON gives
  `Infinity`). The fix (catch the overflow, or refuse an integer outside 0 to 1000 before `float()`)
  and its golden table case belong to `formats.py`, which this track may not change; the case is not
  in `severity-values.contract.json` because the backend test would fail on it until then. For a
  ruling.
* **Left open, Round 19 behaviour: an edited draft and someone else's change.** The Configuration
  save sends the `updated_at` of the source the page reads at the moment of the save, not of the
  source the draft was seeded from. So when someone else's change lands in the list while the draft
  is edited (the draft rightly keeps its edits), the save carries their revision and is not refused:
  the draft's other fields, read before their change, are written over it. Confirmed with a scratch
  test on the base page (fcefb16b) and on this build: an edited rename saved after someone else
  turned the source off sent their revision with `enabled: true`, stored it on, and showed no
  conflict. The fix would keep the revision the draft was seeded from and send that; it is not one
  of the I17 to I20 rulings or the verifier's findings, so it is for a ruling.

## I30 to I34 (2026-12-25)

The sign-off's rulings on what the I17 to I28 tracks left open (`SIGNOFF.md`, I30 to I34) were
built on `r21/p4-src` from `f61d4439`, one commit each: `28d8bb27` (I33), `cff3216f` (I32),
`15c15acf` (I30), `d7f48e6c` (I31) and `25485198` (I34). They close the two "Left open" bullets of
the second round above (VSRC1-3 and the edited draft and someone else's change) and VSRC2-1 and
VSRC2-2 (`INT.md` section 13.10), and the two source page observations of `INT.md` section 14.3.

* **I30, a Configuration save sends the revision its draft started from** (Round 19 behaviour;
  `SourcePage.tsx`, `page/ConfigurationTab.tsx`). The page keeps where the draft started: the seed
  it was last reset from and the `updated_at` of that source. The Configuration tab reads that
  revision when Save is pressed (`expectedRevision`) and sends it as `expected_updated_at`; without
  the prop (the Severity tests' harness) it sends the revision of the source it is given, as
  before. The re-seed effect (VSRC1-2) moves both together: an unedited draft follows a fresh
  read, revision too, and so does an edited one once it reads as the fresh source does (nothing of
  theirs is left to write over); an edited draft otherwise keeps its edits and the revision it
  started from, so a change someone else saved meanwhile is refused (`409 source_changed`) and the
  existing alert shows. The alert's Reload, Discard changes and the leave confirmation start the
  draft again from the source the page reads (and Reload again from the fresh one once the list
  read lands). The header's Turn on, Turn off and Make primary carry their change into an edited
  draft as VSRC1-1 made them, and move the draft's revision to the one they returned only when
  they were built on the draft's own revision; after someone else's change has landed in the
  page's list the draft keeps its older revision, so its save is still refused. Tests
  (`SourcePage.test.tsx`, against the mock server that keeps the revision check): someone else's
  change landing while the draft is edited is refused with the alert and Reload re-seeds the draft
  (their name, Turned on off, "No unsaved changes"), the next save carrying their revision; an
  edited draft through the page's own Turn off, and through Make primary, with their reloads
  landing, saves with `enabled: false` or `is_primary: true` and is accepted; Turn off after
  someone else's change is still refused; and a draft that comes to read as the fresh source takes
  its revision. On the base page the two refusal cases fail (the save sent their revision and was
  accepted); the Turn off and Make primary cases pass there, since the base save sent the page's
  current revision, and fail on a scratch copy that sends the draft's revision without moving it
  on a header save (with the existing VSRC1-1 Make primary case, 3 fail); moving it on every header
  save fails the Turn off after someone else's change; the fresh revision case fails on the first
  form of this change, which compared the draft with the previous seed only.
* **I31, the saved reading survives a remount inside the save window** (VSRC2-1;
  `pages/Sources.tsx`, `SourcePage.tsx`). The Sources route's list data (`useSourcesData`) gains
  `patchSource`: a Configuration save and the header's three saves put the source they returned in
  the list at once, before the list reload, keeping the list's `can_browse` (a save answer has
  none, a save never changes it) and clearing another source's primary when the saved one is
  primary, as the server does. A list read that lands still showing a revision a save replaced (a
  read that started before the save) keeps the saved source in its place; the saved revision, or
  any other (someone else's newer change), is read as it lands. So leaving the source page and
  coming back before the reload lands, or after it failed, reads the saved source, the Sources list
  shows the saved name in the window, and the next save carries the first save's revision. The
  page's own saved reading (`useSavedSource`, I19) stays: the page also works without the route's
  list, and the I19 and NEW-SEV-2 cases read it, so it is not redundant. Tests
  (`pages/__tests__/Sources.save-window.round21.test.tsx`, the whole route under the real router
  against the mock server): a remount between two saves with the reload pending (the list shows
  the saved name, the reopened page reads it with "No unsaved changes" and Open in Logs, and the
  second save carries the first save's revision and is accepted), and an earlier Refresh landing
  after the save followed by a failed reload (the reopened page still reads the saved source and
  the second save is accepted; a later read with someone else's change is read). Both fail on the
  base route; the second also fails with the stale-read check removed.
* **I32, numeral key order** (VSRC2-2; `sections/severity-values.contract.json`,
  `severityValueMap.contract.test.ts`). No product change. The table's comment says the cleaned maps
  are listed in the server's order, which the backend test pins, and that numeral key order is not
  pinned on the Console side: a parsed JSON object lists keys that read as integers first, so the
  Console cannot know the stored order of such keys; whether a map is usable, held or saved with
  both never depends on it. The Console test compares the entries without the place of a numeral
  key and every other key in the table's order (JavaScript keeps it), and a new case, a numeral key
  after a word key, shows both readings: the backend reads `high` then `1`, the Console `1` then
  `high`.
* **I33, a severity value too large for a float** (VSRC1-3; `connectors/receivers/formats.py`).
  `_map_value` refuses an integer outside 0 to 1000 before converting it, so a JSON integer of 400
  digits reads as unusable instead of raising `OverflowError`: `POST /api/sources` and `PUT
  /api/settings` answer `422 source_severity_map_invalid` with the shape sentence, and the parse
  preview beside a ladder maximum answers (such a map holds nothing usable, so it is not both). The
  golden table gains "an integer too large for a float", which the backend test reads against
  `clean_severity_value_map` (it fails before with the `OverflowError`) and the Console test reads
  as `Infinity` (unusable). `test_source_upsert_presets.py` adds the route case (it fails before
  with the `OverflowError`, the 500).
* **I34, the saved toast and the save bar** (Round 19 code; `page/ConfigurationTab.tsx`). The
  saved toast names the source by the name the save returned (after a rename, the new one;
  without it, the name the save sent). The save bar registers `useToastClearance` while it shows,
  as every `StickySaveBar` does, so the bottom toaster, and the tour offer in it, is lifted above
  Discard changes, Test changes and Save; a reader with no save bar adds no lift, and a bar in a
  hidden tab measures nothing. Tests (`SourcePage.test.tsx`): the toast after one and two renames
  in the save window, the clearance with the bar at the viewport's bottom edge (56 px in the
  test) and its removal when the page goes, and no lift above the toasts or without the
  bar. The toast case fails on the base tab, and the clearance case fails with the hook call
  removed.
* **In the browser** (the seeded Demo's backend with Demo mode off, one webhook source, the page
  served by the Demo's development server from this branch, 1440 by 900, Playwright, each case on
  a page of its own). Someone else renamed the source and turned it off through the API while the
  name field was edited; after Test now the page's list read it (the header read their name, the
  field kept the edit); Save sent the draft's revision and answered `409 source_changed` with the
  alert, and their name and state stayed stored; Reload showed their name with Turned on off and
  "No unsaved changes", and the next save was accepted. With their change landed and then the
  page's own Turn on, the save was still refused. An edited draft through the page's own Turn on
  saved and stayed on. The saved toast read "'Renamed for the toast' saved" and sat at 757 to 810
  px with the save bar from 842 px (`--soc-toast-clearance` 58px). With every `GET /api/sources`
  held, a rename saved, All sources showed the saved name, the reopened Configuration tab read it
  with "No unsaved changes", and the second save carried the first save's answer revision and was
  accepted.
* **Seen on the way, for a ruling (Round 19 behaviour): the header's saves send no revision.**
  Turn on, Turn off and Make primary save the whole source as the page reads it through
  `api.upsertSource`, with no `expected_updated_at` (the Sources list's own toggles do the same), so
  a change someone else saved that the page has not read yet is written over by them, draft or
  not. In the browser: their rename through the API, then the page's Turn off with an edited name,
  stored the page's old name back with the source off, and the Configuration save after it was
  accepted (the header save was built on the draft's revision). I30 holds for every change the
  page has read; guarding the header saves (send the revision, and on `409` say so and read the
  list again) changes Round 19 header behaviour beyond I30, so it is left for a ruling. The
  verifier confirmed it as VSRC3-1, and the second round below guards the page's header saves.
* **Seen on the way: a failed list reload after a save shows the Sources list's load error**
  (Round 19 behaviour). The page's reload is the list's non-quiet load, so when it fails, the
  Sources list shows its error with Retry; the source page itself keeps the saved reading, and
  with I31 so does a remount. Unchanged.
* **Pages.** `sources/feeds-mapping.md` states no behaviour these change: the severity values it
  describes are refused outside 0 to 1000 as before. `sources/index.md` already says a save after a
  change elsewhere is refused (`409 source_changed`) and nothing is overwritten, which I30 now holds
  for an edited draft too; it is outside this track's files and unchanged. The knowledge corpus and
  the Console map are the merge step's (ruling I9).

### I30 to I34, second round (VSRC3-1)

The verifier of the first round (head `4a743df6`) found I30, I31, I32, I33 and I34 fixed and
confirmed one new problem, VSRC3-1: the header's Turn on, Turn off and Make primary sent no
revision, so a change someone else saved that the page had not read yet was written over, even
while a draft was edited, and the Configuration save after it was accepted. That breaks I30's "a
change anyone else makes while a draft is edited is refused" when a header action comes in
between. Fixed in `063073af` (`SourcePage.tsx`).

* **The header's saves send the revision the page reads.** They are built on the source the page
  reads (straight after a save, the source that save returned, I19), so they send its
  `updated_at` as `expected_updated_at`, as the Configuration save does; a source with no revision
  sends none. A change someone else saved that the page has not read is refused (`409
  source_changed`) and nothing is saved: the page says so in a toast ("Prod ES was not turned
  off. Someone changed this source after you opened it, so nothing was saved. Their change is
  loading now; check it and try again.", with "was not turned on" and "was not made the primary
  source" for the other two) and reads the list again. An unedited draft then follows their change
  (VSRC1-2); an edited one keeps its edits and the revision it started from, so its save shows the
  existing alert and Reload re-seeds it. A header save built on their change once the page has read
  it is accepted, and the I30 rule for the draft's revision is unchanged (it moves only when the
  header save was built on it). Any other failure keeps "Could not change the source".
* **Tests** (`SourcePage.test.tsx`; the mock server's header saves now keep the revision check
  too, 50 cases). An edited draft, someone else's unread rename, then the page's own Turn off: the
  header save carries the page's revision and is refused with the toast, their rename stands, the
  list is read again, the field keeps the edit; once their change lands the Configuration save is
  refused with the alert and Reload re-seeds the draft. An unedited draft and Make primary: refused
  with its toast and no success toast, and once their change lands the draft follows it and the
  next Make primary carries their revision and is accepted. Both fail on the first round's page:
  the header body carries no revision, and with that assertion taken out the first case's server
  holds the page's old name with the source off (their rename lost), the verifier's evidence.
* **In the browser** (the seeded Demo's backend with Demo mode off, one webhook source, the page
  served by the Demo's development server from this branch, 1440 by 900, Playwright, each case on
  a page of its own). The verifier's case: an edited name, someone else's rename through the API,
  the page's own Turn off answered `409 source_changed` with the revision the page read, the toast
  showed above the save bar, their name stayed stored with the source on, and the header read
  their name once the list landed while the field kept the edit; the Configuration save answered
  `409` with the alert, and Reload showed their name with "No unsaved changes". With an unedited
  draft, Turn off was refused, the field followed their name, and a second Turn off was accepted.
  With no one else's change, Turn on was accepted with the revision it sent.
* **Not changed: the Sources list's row toggles and bulk actions** (Round 19 behaviour) still save
  without a revision. No draft is open while the list shows, so I30 holds; guarding them (and a
  bulk action's partial refusals) is a list behaviour change outside I30, left for a ruling.
* **Pages.** `sources/index.md` says a Configuration save after a change elsewhere is refused and
  nothing is overwritten; that stays true, and a sentence that Make primary, Turn on and Turn off
  are refused the same way would be new. The page is outside this track's files, so it is left
  for the records step.

## I41 and I42 (2026-12-25)

The sign-off's rulings on what the I30 to I37 tracks left open for this package (`SIGNOFF.md`,
I41 and I42) were built on `r21/p5-list` from `8789c1c7`: `3a4eb530` (I42), `11501b25` (I41, the
Sources list), `2561d7c0` (I41, the setup wizard), `b2cf2dfd` (I41, the pages) and this note.

* **I42, the save window test reads Open in Logs** (VSRC4-1;
  `pages/__tests__/Sources.save-window.round21.test.tsx`). After the remount the first case opens
  the reopened page's More actions, asserts its Open in Logs item and closes the menu with Escape
  before the second save. With `patchSource` changed to drop the list's `can_browse` (`const next
  = saved;`) the base file still passes 2 of 2, and the new file fails 1 of 2 ("Unable to find an
  accessible element with the role menuitem and name Open in Logs"); at the head it passes 2 of 2.
* **I41, the Sources list's own saves send the revision** (Round 19 behaviour;
  `pages/Sources.tsx`). A row's Enabled switch, Make primary from the row menu (and the phone
  rows, which share it) and the bulk Turn on and Turn off build their save on the source as the
  list read it and send its `updated_at` as `expected_updated_at`, as the page's header saves do
  since VSRC3-1; a source with no revision sends none. A refusal is read with the shared
  `sourceRefusal` (`409 source_changed`): nothing is saved for that source, the switch goes back,
  and a toast in the source page's words names it ("Quiet ES was not turned off. Someone changed
  this source after the list loaded, so nothing was saved. The list is reloading; check it and try
  again.", with "was not turned on" and "was not made the primary source"), then the list is read
  again. Any other failure keeps "Could not update the source" and "Could not change the primary
  source". A bulk action counts its refusals apart from its port conflicts and failures and names
  one ("1 turned off, 1 not. Quiet ES changed after the list loaded, so nothing was saved for
  it."; with more, "Broken ES and 1 more changed after the list loaded, so nothing was saved for
  them. 1 failed."), then reloads as before; a bulk action with failures only keeps "N updated, M
  failed", and the port conflict wording is unchanged. Demo rows still save nothing.
* **I41, the setup wizard's Make primary** (`pages/Wizard.tsx`). It was the one other Console
  caller of `api.upsertSource` that rewrites an existing source, and it sent no revision. It now
  sends the revision of the source as its list read it; a refusal shows the step's existing error
  ("Couldn't update data sources" with the server's sentence) and reads the list again, so the row
  shows their change and the next Make primary is built on it.
* **The other writers, checked.** The source page's header saves send the page's revision
  (VSRC3-1) and the Configuration tab the revision its draft started from (I30), both through the
  same route. The Add flow's save (`saveDraft`) sends the revision of the source it was opened
  with, and none for a new source, which the server creates; its refusal says "Someone changed
  this source after you opened it. Close this and open it again." The Settings save leaves
  `sources` out of its patch (`changedPatch`), and no Console code calls `setSourceSecrets`.
* **Tests** (against mock servers that keep the revision check and list what they store).
  `pages/__tests__/Sources.list-revision.round21.test.tsx`, 4 cases: a row switch after someone
  else's rename (refused, the toast, the list read again, their name and state kept, and the next
  switch built on their revision accepted), Make primary from the row menu the same way (the
  primary source unchanged), a bulk Turn off with one source changed elsewhere and one not (the
  counts and the named source), and one with two refusals and a failure counted apart.
  `pages/__tests__/Wizard.sources-revision.round21.test.tsx`, 1 case: the wizard's Make primary
  after someone else's rename. On the base files all five fail at the body's missing revision;
  with that assertion taken out, the base list and wizard write the list's older name back over
  their rename (`display_name` "Quiet ES" with `enabled` false, and "Lake search"), which is the
  overwrite the ruling closes. At the head the 22 `Sources.test.tsx` cases (the port conflict and
  Demo cases among them), the 50 `SourcePage` cases, both route files and the 84 wizard cases
  pass.
* **Entry bytes.** The wizard is eager, so its change is entry code: 109 B. The Sources route
  chunk now imports `api-sources` statically, so the entry's preload map lists that chunk for the
  route: 37 B. Built with `vite build` and fixed stamps of CI's lengths, the entry reads 310,341 B
  on the base (the closing figure of `INT.md` section 16) and 310,487 B at the head, +146 B, with
  the same chunk set; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`. The ledger row is
  the merge step's.
* **Seen on the way, for a ruling (Round 19 server behaviour): a save with a revision for a source
  someone else removed re-creates it.** The route checks `expected_updated_at` only against a
  stored source, so when the source is gone the save goes on and adds it (`200`, the source back
  in the list, shown with a throwaway route test that was not kept). A row switch, Make primary or
  bulk action on a list read before someone removed the source, or a page header save on a page
  read before it, brings it back with the config the list read. Refusing it (a revision for a
  source that is not stored) is a server change outside these files.
* **Seen on the way, for a ruling (Round 19 behaviour): the Add flow's Save mappings reads the
  list just before it saves** (`add/AddSourceSteps.tsx`, outside these files) and sends that
  revision, so a change someone else saved to the new source after the flow's own save is written
  over by the flow's draft. Sending the revision the flow's own save returned would close it.
* **Pages.** `sources/index.md` and `docs/USAGE.md` say the list's Enabled switch, Make primary
  and the bulk Turn on and Turn off are refused the same way, and USAGE no longer says they send
  no revision. The known limitation, the ROADMAP line, the HANDOFF line and `INT.md` sections 15.8
  and 16 that still say the list's switches save without a revision are the records step's (I45);
  the knowledge corpus and the Console map are the merge step's (ruling I9).

### I41 and I42, second round (2026-12-25)

The verifier of the first round (head `63af1841`) found I41 and I42 fixed and confirmed three new
problems. Two are fixed here, `2d34481e` (NP-LIST-V1-2), and `2c8b6293` with a follow-up that keeps
its entry bytes down (NP-LIST-V1-3); the third, NP-LIST-V1-1, is a server change outside these files
and is left for a ruling.

* **NP-LIST-V1-2, the list test waits for the list's sources**
  (`pages/__tests__/Sources.list-revision.round21.test.tsx`). The list draws its table, with
  loading rows, while the first list read is in flight, and `listed()` waited only for the table,
  so a case could change a source elsewhere, or look its rows up, before the list had read the
  sources (1 failure in 5 strict runs beside busy loops in the verifier's check). `listed()` now
  waits for a source's row as well, and the mock list read takes 25 ms, as a real one takes a
  moment, so the loading path runs in every case. With the old wait the four cases fail every time
  ("Unable to find an accessible element with the role link and name Quiet ES", and for the other
  three the row menu button or the first row's checkbox); with the new one they pass, with a 150 ms
  read too.
* **NP-LIST-V1-3, the wizard's refused Make primary** (`pages/Wizard.tsx`,
  `pages/sources-primary.ts`, `pages/Sources.tsx`). A refusal left the step's "Couldn't update data
  sources" error with the server's "Reload it to see their changes." after the list had already
  read their change, and did not name the source. It now says the Sources list's sentence ("Lake
  search was not made the primary source. Someone changed this source after the list loaded, so
  nothing was saved. The list is reloading; check it and try again.") in a toast and reads the list
  again, so nothing on the step asks for a reload that has happened; when that read fails, the step
  says only "The list didn't refresh" with Reload list, as after a Make primary that went through.
  Any other failure keeps the step's error. The refusal check (`changedElsewhere`, the
  `source_changed` code of the 409 read from the error's body) and the sentence (`changedSentence`) move to the
  source row rules the list and the wizard share, so the two lists say the same words; the Sources
  list's own copies and its static import of `sourceRefusal` go (that module stays off the entry
  chunk), and with them the 37 B preload map change of the first round. The first round's wizard
  bullet above is replaced by this one.
* **Tests.** `pages/__tests__/Wizard.sources-revision.round21.test.tsx`, 2 cases: the refused Make
  primary (the toast, the list read again, their name kept, neither the step's error nor the
  server's sentence left, the next Make primary accepted on their revision), and a refusal whose
  list read then fails (the toast, "The list didn't refresh", no update error, Reload list reading
  their change). On the first round's `Wizard.tsx` and `sources-primary.ts` both fail: the first at
  the toast, and, with the toast assertion taken out, at the step's error still shown; the second
  at the missing "The list didn't refresh". With `changedElsewhere` made never to match, the four
  list cases and both wizard cases fail.
* **Entry bytes.** The sentence and the check are now entry code, since the wizard is eager. Built
  with `vite build` and the same stamps of CI's lengths, `2c8b6293` read 310,912 B. The follow-up
  keeps the check to one optional chain on the error's body (the server sends `source_changed`
  with no other status) and lets the refusal share the step's one list read after a save and the
  one source name, with the same behaviour and tests. The entry then reads 310,763 B: +276 B over
  the first round's head (310,487 B) and +422 B over the base's 310,341 B, all of it code (the
  wizard's revision, the check, the sentence and the refusal path), with the same 285 chunks and
  the base's preload map; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`. W1 gives a
  package no entry allowance and I41 names none, while the wizard's fix can only be entry code;
  the ledger row, and whether the 422 B stand, are the merge step's.
* **NP-LIST-V1-1, for a ruling (Round 19 server behaviour, outside these files): a source someone
  else demoted from primary keeps its revision.** The upsert route clears the old primary with
  `model_copy(update={"is_primary": False})`, which keeps that source's `updated_at`, so a list or
  page save built on the reading from before someone else's Make primary carries a revision that
  still matches: it is accepted with `is_primary` true from the stale reading, the old source is
  made primary again and their choice is undone. The Console cannot see it, so the list's and the
  page's saves (VSRC3-1) are not refused in this one case, and the sentences in
  `sources/index.md` and `docs/USAGE.md` do not hold for it until the route changes. A fix was
  tried on a copy of the backend and not kept here: give each source the route demotes a new
  `updated_at` in the same write. A route test (Prod primary, Lake made primary through the route,
  then a Turn off of Prod with the revision read before) answers 200 before the change and 409
  `source_changed` after, with Lake still primary and Prod unchanged; with the change, the 14
  backend files that save sources through the route and read the primary flag, with
  `test_source_upsert_atomic.py` and the new test (270 tests), and the 4 that read source audit
  rows or the revision refusal, with the Demo read-only file (261 tests), pass. Whether to make that change or record a
  known limitation is a ruling's; the records step owns the known limitation.

## I47 to I51 (2026-12-26)

The sign-off's rulings on what the I41 to I44 tracks left open for this package (`SIGNOFF.md`,
I47 to I51) were built on `r21/p6-src` from `da99f84c`: `c2467673` (I47 and I48, the server),
`302ae8b3` (I48 and I51, the Console's refusals), `7f2c4006` (I47 and I50), `bfb84dac` (I49),
`8646e8d2` (I47, the Add flow), `8ef4fceb` (the pages), `e9733e9a` (an I48 test) and this note.

* **I47, the server** (NP-LIST-V1-1; `api/routes.py`). Every source the upsert route demotes from
  primary gets a fresh `updated_at` in the same write, so a save built on the reading from before
  someone else's Make primary (the old source still primary) is refused as `409 source_changed`
  and never makes it primary again. The route is the only path that clears `is_primary`: `PUT
  /api/settings` stores the sources its body sends as sent (it clears nothing itself, and the
  Console's Settings save leaves `sources` out), and the Demo overlays build their own rows. The
  save's answer gains an additive `demoted`, each demoted source's id and new revision. Route test
  (`test_source_upsert_atomic.py`): Prod primary, Lake made primary through the route, then a Turn
  off of Prod with the revision read before; on the base it answers `200` and stores Prod primary
  again (Lake demoted), after it answers `409` with Lake still primary and Prod unchanged, and a
  save with the revision `demoted` gave is accepted.
* **I47, the Console.** The list's `patchSource` takes the save's `demoted` and puts each demoted
  source in the list at once, no longer primary and with its new revision, kept across a read that
  started before the save as the saved source is (I31). The source page's header saves and its
  Configuration save pass `demoted` on (`ConfigurationTab` hands it to `onSaved`), and so does the
  Sources list's Add a source flow, whose save of a new primary source demotes the old one
  (`AddSourceFlow` now hands the save's answer to the list). The setup wizard has no such list
  state: its Make primary holds every row's **Edit** while it reads the list again (`disabled` on
  `busyId`), so no editor opens on the reading from before it, and its Make primary on the demoted
  row is not offered until that read lands (the row still reads Primary). `SourceRevision` is
  typed in `lib/types.ts`, beside `SourceUpsert`, and `demoted` on `api.upsertSource`'s answer and
  on `SourceSaveResponse`. Tests (`pages/__tests__/Sources.source-revisions.round21.test.tsx`,
  the whole route against a mock server that demotes as the route does, list reads held): the
  list's switch on the demoted source in the window, the demoted source's own page opened in the
  window and its header Turn off, and the list's switch after Add source saved a new primary source;
  each sends the demoted revision and is accepted, and on the base each sends the old revision and
  is refused. The wizard case (`Wizard.sources-revision.round21.test.tsx`): Edit is disabled while
  its own Make primary's list read is held and enabled once it lands; on the base it is enabled.
* **I48, the server.** A save that carries `expected_updated_at` for a source id that is not
  stored answers `409 source_changed` with an additive `removed: true` (and `updated_at: null`, the
  message "Someone removed this source after you opened it, so nothing was saved."), and never
  creates the source again; a save without a revision still creates one. A changed-source refusal
  carries `removed: false`. The check (`_refuse_stale_source_revision`) runs before the key check
  and again inside the locked write against the freshest stored copy, so a change or a removal
  saved while the key check runs is refused too (before, a rename landing there was written over,
  and a removal there answered `404`). Route tests: a revision for a removed source answers `200`
  and creates it on the base, `409` with `removed` after, with one `source.created` row; a rename,
  then a removal, landing during the key check are refused after.
* **I48, the Console.** `sourceRefusal` reads `removed`, and every refusal sentence says someone
  removed the source when it is set, in the grammar of the changed one: the Sources list's switch
  and Make primary ("Quiet ES was not turned off. Someone removed this source after the list loaded,
  so nothing was saved. The list is reloading."), a bulk action ("Quiet ES was removed after the
  list loaded, so nothing was saved for it.", counted apart from the changed ones), the source page's
  header ("Quiet ES was not turned off. Someone removed this source after you opened it, so nothing
  was saved."), its Configuration alert ("Someone removed this source after you opened it." with
  "Nothing was saved. Your changes are kept below until you reload, which shows that the source is
  gone."), the setup wizard's Make primary (the list's sentence) and the Add flow ("Someone removed
  this source after you opened it, so nothing was saved."). Tests: the list switch, the bulk action,
  the page header and the Configuration save in the route file, the wizard case and the Add flow case;
  each fails on the base, which said the source changed.
* **I49, Save mappings** (`add/AddSourceSteps.tsx`). The Add flow keeps the source its own last
  save stored (the first save, then each Save mappings) and builds Save mappings on it, never on a
  list read just before. A `source_changed` refusal shows the flow's existing alert ("The source
  could not be saved." with "Someone changed this source after you opened it. Close this and open it
  again.", or the removed sentence). Tests (`AddSourceFlow.test.tsx`): someone else saves the new
  source between the flow's save and Save mappings; the save is refused with the alert. On the base
  it sent their revision, read just before, and was accepted. A second Save mappings is built on the
  first one's revision.
* **I50** (NP-LIST-V2-2; `pages/Sources.tsx`). Each successful save the list makes (a row's switch,
  Make primary, each save of a bulk Turn on or Turn off) puts the returned source in the list with
  the page's patch, keeping `can_browse`, and the Make primary confirmation reads the row by id when
  it is confirmed. Test: the row's switch saving (held), Make primary opened on that row, the switch
  landing with its reload held, then the confirmation; it sends the switch's revision and is
  accepted. On the base it sends the dialog's older revision and is refused, and it fails with
  either half taken out (without the read by id, or without the patch).
* **I51, the entry chunk** (NP-LIST-V2-1). The refusal check and the list sentences leave
  `pages/sources-primary.ts` (which the eager wizard puts in the entry) for a new small module,
  `pages/sources-refusal.ts` (its own 847 B chunk), which the wizard loads by a dynamic import on
  its refusal path only; a chunk that cannot load reads as the step's failure. The Sources list
  loads it the same way, so its route's preload list is unchanged. The wizard keeps its revision
  line (now the field itself, `expected_updated_at: source.updated_at`: JSON leaves out an undefined
  value, so the wire is the same) and the import stub. Built with the full `npm run
  build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`, a
  40-character `TLSOC_BUILD_SHA`, an ISO `TLSOC_BUILD_DATE`), the entry reads **310,493 B** at the
  head against 310,763 B on `da99f84c` (measured the same way): 152 B over the 310,341 B before
  I41, inside the 160 B the ruling allows, with 286 chunks (the new one) and no new preload map
  entry (the module needs nothing the entry has not loaded). Of the 152 B, 18 B are the wizard's
  Edit hold (I47; 310,475 B without it), and the rest are the revision line, the import stub and
  the three outcomes of the save (saved, refused, failed); the check, the sentences and the toast
  moved out. On the way: 310,542 B with an `async` catch and a guarded import, 310,505 B with a
  `then` pair, 310,475 B with the step's error handed to the module and the revision as the field.
  `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
  The ledger row is the merge step's.
* **Pages.** `sources/index.md` and `docs/USAGE.md` now cover both server cases truthfully: Make
  primary changes the source it replaces, so a save built on the reading from before is refused;
  a save for a removed source is refused and never creates it again, and the notices say which;
  straight after a save the page and the list read the sources it demoted with their new
  revisions; and the wizard's Make primary and the Add flow's Save mappings are refused the same
  way. USAGE names `demoted` and `removed`. The knowledge corpus is stale for two chunks of
  `sources/index` until the merge step regenerates it (ruling I9).
* **Left for others.** `docs/reference/api.md` (the `POST /api/sources` contract) does not name
  `demoted` or `removed` and is outside these files. The known limitation "A revision does not cover
  a source demoted or deleted elsewhere" no longer holds on this head and is the records step's (I55).
  The setup wizard's own Add a source flow, when it saves a source marked primary that demotes
  another (only the first source defaults to primary there), reads the list again without the
  demoted revision; an Edit opened on the demoted row during that read is built on the reading from
  before and its save is refused, never written over. `PUT /api/settings` stamps no revision on the
  sources it writes (Round 19 behaviour, unchanged).
* **Seen on the way, for a ruling (Round 4 behaviour, outside these files): an applied threshold
  tuning change keeps the source's revision.** `engine/threshold_tuner.py` writes a feed's new
  `severity_floor` into the source's config with `model_copy`, which keeps `updated_at`, so a list
  or page save built on the reading from before the change carries a revision that still matches
  and writes the old floor back. Giving the tuned source a fresh `updated_at` in the same write, as
  I47 does for a demoted source, would close it.

### I47 to I51, second round (NP-SRC-V1-1, 2026-12-26)

The verifier found I47 to I51 fixed and one new minor problem, which `3ea088a5` fixes.

* **NP-SRC-V1-1, the refused Save mappings alert was out of view** (`add/AddSourceSteps.tsx`). Save
  mappings sits at the bottom of Check delivery and the flow's alert at the top of the step, so a
  refusal set the alert where the person could not see it, focus stayed on the page and no toast
  was shown; the next visible action, Done, closed the flow without the mappings. Each failure the
  flow now shows (a refused or failed Save source, a refused Save mappings) scrolls the alert into
  view (`block: 'nearest'`, with a 1rem scroll margin) and moves focus to it (`tabIndex={-1}`, as the
  step heading takes focus). The effect runs on a count, not on the sentence, so a second refusal
  with the same sentence brings it back again. Tests (`AddSourceFlow.test.tsx`): a refused Save
  mappings focuses the alert and scrolls it into view, twice in a row; the refused Save source of a
  removed source focuses the alert. Both fail on `2b459602`, and keying the effect on the sentence
  fails the second refusal. Browser, on an own seeded Demo with Demo Mode off and a new Generic
  Webhook source that someone else renamed: on `2b459602` the alert measured 105 px above the step's
  scroll view with focus on the page; with the fix it measured 16 px inside the view's top edge with
  focus on the alert, after the first and the second refusal. No entry bytes (the flow is lazy).

## I56 and I63 to I65 (2026-12-26)

The sign-off's rulings on what the I46 to I54 tracks left open for this package (`SIGNOFF.md`,
I56, I63, I64 and I65) were built on `r21/p7-src` from `59904823`: `efb15439` (I63), `617ce820`
(I64), `06dfd82b` (I56), `772a0fd5` (I65), `3c3be845` (the pages) and this note.

* **I56, Make primary waits for the row's own save** (NP-SRC-V2-1; `pages/Sources.tsx`). The row
  menu's **Make primary** is disabled while `busyId` is that row, as the row's switch is, so it is
  not offered while the switch saves and its list reloads. The list keeps each row's save in
  flight (`inFlight`, set by `upsert` and cleared when that save settles), settling on what the
  next save should be built on: the source the save returned, or the source as the list read it
  when nothing was saved. Make primary confirmed while a save of the row is in flight (a bulk
  action's, the one way left to confirm it then) waits for that save and is built on what it
  settled on. Neither of the viewer's two saves is refused and no notice blames someone else.
  Tests (`pages/__tests__/Sources.source-revisions.round21.test.tsx`): the verifier's steps
  (the switch's save held, the row menu opened, Make primary chosen) find the item disabled and
  no dialog; once the switch and its reload land, Make primary is built on the switch's revision
  and accepted. A Make primary confirmed while the row's bulk Turn off is held sends nothing until
  that save lands, then is built on its revision and turned off; both saves are accepted. On the
  base both cases fail (2 failed, 8 passed): the item is enabled, and the second save is sent at
  once on the old revision. A scratch copy of the verifier's steps on the base reproduced the
  report: the dialog opened, both saves were sent, and the toast read "Quiet ES was not turned off.
  Someone changed this source after the list loaded, so nothing was saved. The list is reloading;
  check it and try again."; at the head no dialog opened, one save was sent and no error was
  shown. The I50 case opened its dialog while the row's switch saved, which I56 no longer allows,
  so it now opens it during the row's bulk save and is confirmed after that save lands with the
  reload held; its assertions are the same (built on the revision the viewer's own save stored).
  The Sources route is lazy: no entry bytes.
* **I63, the tuner's severity floor change** (`engine/threshold_tuner.py`). `apply_severity_floor`
  and the rollback writer `_apply_rollback` give the source a fresh `updated_at` in the same write
  as the feed's new `severity_floor`, so a Sources list or source page save built on the reading
  from before is refused as `409 source_changed`. Every path that writes a floor goes through one
  of the two: the automatic pass (`_commit_pending_auto_changes`), the apply route, an approved
  proposal (`materialize_approved_tuning`) and the compensations. Route tests
  (`tests/test_source_revision_writers.py`): the source read, a tuning pass as the scheduler runs
  it raises the floor from 2 to 3, then a save with the earlier revision answers 409 and the floor
  stays 3; after a rollback through `POST /api/tuning/{rule}/rollback`, a save built on the tuned
  reading answers 409 and the floor stays 2. On the base the two stale saves answered 200 and
  wrote the floor back (2 after the apply, 3 after the rollback).
* **I64, `PUT /api/settings`** (`api/routes.py`, `_source_revisions_in_settings`). Clients that
  send `sources` on this route, found first: no Console page does. The Settings page's save sends
  only changed top-level keys and never `sources` (`NON_EDITABLE_KEYS` in
  `pages/settings-dirty.ts`); the other callers of `api.putSettings` send their own blocks
  (`session_policy` from the session policy editor, `rule_catalog`, `threshold_automation` and
  `baseline` from the rules editor, `sso` from Security), and `pages/automation.ts` writes the
  autopilot profile with its caps and budget, and `background_scan_enabled`, through `api.put`
  (added in round two, below); the setup wizard does not call it; the
  rollback lane script sends `runbooks`, `events_routing` and `notifications` only; no page in
  `docs/` shows a body with `sources`. So no Console page can write an older source over a newer
  one through it. The route now gives a fresh `updated_at` to each stored source whose content the
  write changes, and keeps the stored `updated_at` of each stored source it leaves unchanged
  (equal content apart from `updated_at`, compared after the stored secret fields are put back)
  whatever the body sends; a source the body adds keeps the revision it was validated with. A
  body that leaves out a source's `created_at` resets it (Round 19 behaviour), which counts as a
  change. Route tests: a source renamed through the settings write gets a new revision and a page
  save built on the reading from before answers 409 with the settings name kept; an unchanged
  source keeps its revision when the body sends a made-up one and when it leaves it out, and a page
  save built on it is accepted. On the base the stale page save answered 200 and wrote "Hook one"
  back, and the unchanged source took the body's revision (a page save built on it then answered
  409).
* **I65, the wizard's own Add a source flow** (`pages/Wizard.tsx`,
  `sources/add/WizardSourceFlow.tsx`). The step passes the wizard's setter (`setSources`) to the
  flow; when the flow's save answers `demoted`, the flow puts each demoted source in the wizard's
  list no longer primary and at its new revision (`withDemoted`, a functional update), as the
  Sources list does under I47. The patch is defensive: the real Add flow offers no primary choice
  and makes a new source primary only when the wizard lists no sources (`defaultPrimary`), so a
  source the server demotes is not in the wizard's list. A list that holds none of the demoted
  sources is left as it is (the same array), so a row the step hides as removed stays hidden. The
  flow reads the source list itself when it opens, for its port and draft checks (the first build
  passed the wizard's list instead; corrected in round two, NP-SRC-P7-V1-3 below). Test
  (`pages/__tests__/Wizard.add-demoted.round21.test.tsx`, the real step and flow, the steps reduced
  to their save with the real `draftFrom` and `saveDraft`): the mocked Add flow saves a new source
  marked primary while Prod search is listed (a state a person cannot reach, which the test's
  comment says), the server demotes Prod search, and with the list read after the save held an
  Edit of Prod search is built on its new revision and accepted. On the base the row still read
  Primary, and with that check taken out the Edit was built on the old revision with `is_primary`
  true and refused.
* **Entry bytes.** Built with `vite build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`,
  `TLSOC_RELEASE_CHANNEL=testing`, a 40-character `TLSOC_BUILD_SHA`, an ISO `TLSOC_BUILD_DATE`):
  310,493 B on `59904823` and **310,557 B** at `97c11186`, +64 B, inside the 64 B allowed, with
  286 chunks and the same four preloads. All of it is the wizard's wiring (the setter passed to
  the step and its destructuring, and the two props passed to the flow, about 49 B, with the
  minifier's renames); `withDemoted` and the patch are in the flow's chunk and the I56 code in the
  Sources chunk. Round two's figure is in its note below. `bundle-first-paint` 43 of 43 with
  `REQUIRE_DIST_BUILD=1`. The ledger row is the merge step's.
* **Pages.** `sources/index.md`, `docs/USAGE.md` and `docs/reference/api.md` say that a tuning
  change to a feed's severity floor and its rollback change the source, that the list's Make
  primary waits for the row's own save; USAGE and the API reference say what `PUT /api/settings`
  does with a changed and an unchanged source, and the API reference's tuning paragraph and its `409
  source_changed` row name the new writers. The knowledge corpus is stale for two chunks of
  `sources/index` until the merge step regenerates it (ruling I9).
* **Seen on the way, left as they are.** A list read in the wizard that started before the Add
  flow's save and lands after it puts the demoted row back at its old revision; an Edit opened
  then is refused, never written over (the I47 list keeps a saved row across such a read; the
  wizard has no such store and none of its reads is normally in flight then). The Sources list's
  **Enabled** switch is not held while a bulk action's save of that row is in flight (I56 covers
  Make primary; the switch's save there is built on the list's reading and is refused, never
  written over). In one run of the track's Console suites at a load average of about 25 (other
  work on the shared machine), `Sources.save-window.round21.test.tsx` "reads the saved source
  after the page is opened again before the reload lands" timed out at its 5 s default; it passes
  alone three times out of three in about 1.3 s, the next run of the same suites (load average 18
  to 26) passed 439 of 439, and its path (the source page's Configuration save) is not touched by
  this track; the load envelope of `FIX/AS-BUILT.md` section 9 covers such cases.
* **Tests.** Backend, proxy and AWS variables unset: `test_source_revision_writers.py` 4 passed (on
  the base: the two I63 cases fail with the old tuner writers, the two I64 cases with the old
  settings route); the 45 files that touch the tuner or save sources through the settings route, 1,739
  passed and 7 skipped; 16 more files that call `/api/settings`, 392 passed and 3 skipped; the 39
  files that post to `/api/sources`, 857 passed; the 32 files that read the Help Center pages, 1,746
  passed. Ruff `E9,F63,F7,F82` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`
  and `scripts`: clean. `check_docs` 103 pages. `build_app_knowledge --check` reports the two
  `sources/index` chunks this note names (expected; the merge step regenerates). Console: `npx tsc
  --noEmit` clean; eslint on the five changed files clean; `Sources.source-revisions.round21` 10
  passed (8 passed and 2 failed on the base); `Wizard.add-demoted.round21` 1 passed (failed on the
  base); the track's suites (`Sources*`, `Wizard*` and `src/soc/sources/**`, 38 files) 439 passed.
  Spine diff against `dfbcd6bf` empty. No browser check was run on a seeded Demo: the cases run
  the real list, page, wizard step and flow against mock servers that keep the route's revision
  check, and the route tests cover the server.

## I56 and I65, round two: NP-SRC-P7-V1-1 to V1-3 (2026-12-26)

The verifier of the note above found I56, I63, I64 and I65 fixed and confirmed three new problems
with evidence; this round fixes them on `r21/p7-src` from `97c11186`: `303fc8ae` (V1-3 and the
test half of V1-2), `6e1ad800` (V1-1), `0c643549` (the pages) and this note.

* **NP-SRC-P7-V1-1, a bulk action and Make primary on a row it has not reached yet**
  (`pages/Sources.tsx`). The bulk action took its rows when it started, so a Make primary the
  viewer saved on a row it had not reached was followed by the bulk's save of that row on the old
  revision: refused, with a notice that blamed someone else, and the row not turned off. The same
  held for a primary source that Make primary demoted, which the bulk then saved on its old
  revision with `is_primary` true. Each save the list makes is now built on the row as the
  viewer's own earlier saves left it (`latest`): the list keeps, by the revision each save
  replaced, the source the save returned and, for each source it demoted, that source no longer
  primary at its new revision (`ownSaves`, in memory while the list is open). A bulk action also
  waits for the list's saves in flight before it saves each row, so a Make primary still saving
  lands first. A change someone else saved is not in that record and is still refused. Tests
  (`pages/__tests__/Sources.source-revisions.round21.test.tsx`, four cases): the verifier's steps
  (two rows, the bulk's first save held, Make primary on the second saved, the bulk released);
  the bulk reaching the primary source that a Make primary confirmed during the bulk demoted; the
  same with Make primary confirmed while the bulk's save of that row was held; and a Make primary
  still saving when the bulk reaches its row. Each ends with both of the viewer's saves accepted,
  "2 sources turned off" and no warning. With `97c11186`'s `Sources.tsx` all four fail (the bulk
  sent the old revision, twice with `is_primary` true for a demoted source, or saved the row
  before the Make primary landed); at the head the file reads 14 passed.
* **NP-SRC-P7-V1-3, the wizard's Add flow reads the list itself again** (`pages/Wizard.tsx`,
  `sources/add/WizardSourceFlow.tsx`). The first build passed the wizard's list to the flow, so
  its syslog port check (SRC-D6, the only port check: the server does not check ports) used the
  wizard's last read and missed a source someone added since. The wizard now passes only its
  setter; the flow reads the list when it opens, as on the base, and puts each demoted source in
  the wizard's list through a functional update. `withDemoted` returns the same list when it holds
  none of the demoted sources, so the step's rows hidden as removed (kept only while its list is
  the one they were removed from) stay hidden. Tests: `Wizard.flow-list.round21.test.tsx` (the
  real step, flow and steps: the wizard reads no sources, the list read when the flow opens holds
  Edge firewalls on TCP 5515, and the FortiGate preset is refused under its Port field) fails with
  `97c11186`'s files and passes on the base and at the head; a `withDemoted` case in
  `WizardSourceFlow.test.tsx` (the same list when none is demoted) fails with `97c11186`'s
  version; `Wizard.add-demoted.round21.test.tsx` still fails on the base and passes at the head.
* **NP-SRC-P7-V1-2, records of a wizard path a person cannot take.** The Add flow offers no
  primary choice (`AddSourceSteps` sets it only from `defaultPrimary`, which the wizard sets for an
  empty list, or from the source being edited). The residual about the notice for "the box the
  person ticked" is removed, the I65 bullet above says the patch is defensive, and the wizard
  sentence in `docs/USAGE.md` and `docs/sources/index.md` is dropped. The I65 test's comment says
  its mocked steps reach a state the real flow cannot, and it no longer pins the notice for that
  state.
* **The I64 survey, completed.** The verifier noted that the survey of `PUT /api/settings`
  clients left out `pages/automation.ts`, which writes the autopilot profile (with its caps and
  budget) and `background_scan_enabled` through `api.put`. Neither body holds `sources`, so the
  survey's finding stands; the I64 bullet above now names it.
* **Pages.** USAGE and the Sources page say that a bulk action builds each source on what the
  viewer's own saves left, so a Make primary confirmed on a row it has not reached yet is not
  refused, nor are the bulk's later saves of that row or of the primary source it replaced. The
  knowledge corpus is stale for `sources/index#the-sources-page:3` (changed) and `:4` (added)
  until the merge step regenerates it (ruling I9).
* **Browser check** (own seeded Demo, Demo Mode off, three Elasticsearch sources and a syslog
  source created through the API, Playwright with the first `POST /api/sources` held). Two rows
  selected, bulk Turn off, Make primary on the second confirmed and saved, then the held save
  released: at the head the saves were the first row off (200), the second made primary (200) and
  the second off built on the Make primary's revision with `is_primary` true (200), with "2
  sources turned off" and "Quiet ES is now the primary source"; with `97c11186`'s `Sources.tsx`
  the third save was refused (409) and the notice read "1 turned off, 1 not. Quiet ES changed
  after the list loaded, so nothing was saved for it." With the primary source selected in place
  of the second row, the head built its save on the demoted revision with `is_primary` false
  (200); `97c11186` sent `is_primary` true on the old revision (409, "Prod ES changed after the
  list loaded"). In the wizard (Re-run setup wizard, Data sources), a syslog source on TCP 5515
  added through the API after the step loaded, then Add source and the FortiGate preset: the head
  showed "Edge firewalls already listens on TCP port 5515. Choose another port." with the Port
  field invalid; `97c11186`'s files showed no alert.
* **Entry bytes.** Stamped as CI builds it, the same stamp for both builds: 310,493 B with the
  base's `Sources.tsx`, `Wizard.tsx` and `WizardSourceFlow.tsx` in place and **310,547 B** at the
  head, +54 B (10 B less than `97c11186`, since the wizard no longer passes its list), 286 chunks
  and four preloads both times. `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
* **Left as they are.** The list's **Enabled** switch confirmed while a bulk action's save of that
  row is in flight is still built on the list's reading and refused, never written over; one made
  after that save landed is now built on it. `ownSaves` lives while the list is open: a bulk
  action left running when the person opens a source's page keeps its own record. In the wizard, a
  save that demoted a source the step lists while it also hides a removed row would show that row
  again until the next read; the Add flow cannot reach that state (see V1-2).
* **Tests.** Console: `npx tsc --noEmit` clean; eslint on the seven changed files clean; the
  track's suites (`Sources*`, `Wizard*` and `src/soc/sources/**`, 39 files) 445 passed. Backend,
  proxy and AWS variables unset (no backend change this round; the pages changed): the 131
  distinct files that touch the tuner, call `/api/settings`, post to `/api/sources` or read the
  Help Center pages, `test_source_revision_writers.py` among them, 3,991 passed and 10 skipped.
  The new Console cases fail as described with `97c11186`'s files and pass at the head; the
  browser check above was run at the head and with `97c11186`'s three Console files in place, the
  same Demo for both. Ruff `E9,F63,F7,F82` clean;
  `check_docs` 103 pages; `build_app_knowledge --check` stale only for the two chunks above. Spine
  diff against `dfbcd6bf` empty.

## I72 (2026-12-27)

The sign-off's ruling on NP-SRC-P7-V2-1 (`SIGNOFF.md`, I72) was built on `r21/p8-src` from
`e0dcc478`: `a70f902b` (the list and its tests), `61b9a8c8` (the pages) and this note.

* **Make primary waits for a save of the primary source** (`pages/Sources.tsx`). The list keeps a
  second record beside `inFlight`: `primaryInFlight`, the saves in flight whose body leaves their
  source primary (a save of the primary source, or another Make primary). `upsert` adds a save to
  it when its body has `is_primary` true and removes it when the save settles. `setPrimary` now
  waits, before it builds its body, for the row's own save in flight (I56) and for every save in
  that record, until none is left, and is built on what they returned: the source the row's own
  save returned, then `latest()` over the viewer's own saves, so a demoted source's record chains
  from the revision the primary's save stored. A save of the primary source still in flight when
  the viewer confirms Make primary on another row therefore lands first, and neither save is
  refused. Each save is awaited itself, so Make primary is sent as the last one lands, before a
  bulk action saves its next row; the bulk then waits for the Make primary (NP-SRC-P7-V1-1) and
  builds that row on its revision. A save it waited for that fails settles on the source as the
  list read it: Make primary is still sent on the row's last known source, and the failed save
  keeps its own notice ("Could not update the source" for the switch, "0 updated, 1 failed" for a
  bulk action).
* **Which saves it waits for.** The ruling says every save of the list in flight. A wait for every
  save was tried first and three existing cases fail with it (`Sources.source-revisions.round21`,
  the NP-SRC-P7-V1-1 cases "builds the bulk save of a row on the Make primary the viewer saved
  before the bulk reached it", "builds the bulk save of a row the viewer's Make primary demoted on
  the demoted revision" and "waits for a Make primary still saving before the bulk saves that
  row"): a Make primary confirmed on a row a bulk action has not reached yet would be held behind
  the bulk's save of an unrelated row, which changes the list's behaviour the ruling keeps
  ("Nothing else on the list changes"). A save of a row that is neither the row nor primary
  cannot refuse Make primary or be refused by it, since the server's demotion changes primary
  sources only, so the wait covers every save that can: the row's own, the current primary's
  switch or bulk save, which the ruling names, and another Make primary still saving, whose
  source this one demotes. With `Promise.all` in place of a direct wait, two cases fail (the
  NP-SRC-P7-V1-1 case "builds the bulk save of the next row on the revision a Make primary
  confirmed during the bulk gave it" and the new "sends Make primary once the primary source's
  save lands, before the bulk saves the row next"): `Promise.all` settles a step after the bulk
  continues, so the bulk's next save and Make primary go out together and one is refused.
* **Tests** (`pages/__tests__/Sources.source-revisions.round21.test.tsx`, five cases; the mock
  server's `holdNextSave` can now fail the save it holds). The verifier's steps (a bulk Turn off of
  Prod ES, the primary source, held, then Make primary confirmed on Quiet ES); the same with Prod
  ES's switch held; a bulk Turn off of Prod ES and Quiet ES with Make primary confirmed on Quiet ES
  while Prod ES's save is held; the primary's held switch save failing; and the row's own held bulk
  save failing. Each ends with both of the viewer's saves accepted and no warning, or with the
  failed save's own notice and the row made primary. With `e0dcc478`'s `Sources.tsx` the first
  four fail (Make primary is sent at once: two saves while the first is held); a scratch copy
  without that assertion showed the outcome the verifier saw, "0 turned off, 1 not. Prod ES changed
  after the list loaded, so nothing was saved for it." with Prod ES still on, and for the switch
  "Prod ES was not turned off. Someone changed this source after the list loaded, so nothing was
  saved. The list is reloading; check it and try again." The fifth passes on the base too (I56
  settles a failed save on the list's reading); it guards that path. At the head the file reads 19
  passed.
* **Browser check** (own seeded Demo, Demo Mode off, three Elasticsearch pull sources created
  through the API with Prod ES primary, Playwright holding the first `POST /api/sources`). At the
  head: a bulk Turn off of Prod ES held, Make primary confirmed on Quiet ES, and no second save
  sent in the next two seconds; after the release both saves answered 200, the toasts were "1
  source turned off" and "Quiet ES is now the primary source", and the list read Quiet ES primary
  and Prod ES off and not primary. The switch variant went the same way ("Prod ES turned off").
  With Prod ES and Quiet ES selected, the bulk's second save was built on the Make primary's
  revision (three saves, all 200, "2 sources turned off"); with Lake ES and Quiet ES selected, Make
  primary was not held behind Lake ES's save (two saves while it was held, all 200), as before.
  With `e0dcc478`'s `Sources.tsx` the bulk and switch variants sent both saves while the first was
  held, the held one answered 409, and the notices were the two sentences above, with Prod ES left
  on.
* **Entry bytes.** The Sources route is lazy. Stamped as CI builds it (`TLSOC_VERSION=0.2.2`,
  `TLSOC_RELEASE_CHANNEL=testing`, a 40-character `TLSOC_BUILD_SHA`, an ISO `TLSOC_BUILD_DATE`, the
  same stamp both times): **310,547 B** on `e0dcc478` and at the head, 286 chunks and four
  preloads both times; the Sources chunk grows from 32,054 B to 32,215 B. `bundle-first-paint` 43
  of 43 with `REQUIRE_DIST_BUILD=1`.
* **Pages.** `sources/index.md` and `docs/USAGE.md` say that a Make primary confirmed while a save
  of the primary source it replaces is in flight waits for that save too, so neither is refused,
  and that a save it waited for that fails keeps its notice while the row is still made primary.
  The knowledge corpus is stale for `sources/index#the-sources-page:4` until the merge step
  regenerates it (ruling I9).
* **Left as they are.** The Enabled switch of the primary source turned while a Make primary on
  another row is in flight is built on the list's reading and is refused if it reaches the server
  after that Make primary, never written over (a bulk action waits for the Make primary; the
  switch does not, as with the switch during a bulk save above). The bulk Turn on's syslog port
  check window this bullet first named is closed in the second round below (NP-SRC-P8-V1-1).
* **Tests run.** Console: `npx tsc --noEmit` clean; eslint on the two changed files clean;
  `Sources.source-revisions.round21` 19 passed (4 failed and 15 passed with `e0dcc478`'s
  `Sources.tsx`); the track's suites (`Sources*`, `Wizard*` and `src/soc/sources/**`, 39 files) 450
  passed with no act warnings. Backend, proxy and AWS variables unset (no backend change; the pages
  changed): the 40 files that read the docs, 1,415 passed and 7 skipped. `check_docs` 103 pages;
  `build_app_knowledge --check` stale only for the chunk above. Spine diff against `dfbcd6bf`
  empty.

### I72, second round (2026-12-27)

The verifier's round on `r21/p8-src` marked I72 fixed and raised NP-SRC-P8-V1-1 (the syslog port
check window above is no residual); the second worker found NP-SRC-P8-W2-1 while checking it.
Both are in `bulkSetEnabled` (`pages/Sources.tsx`), whose wait before each row now sits right
before the save and looks again until no save of the list is in flight.

* **NP-SRC-P8-W2-1: a bulk action resumed after a Make primary that waited for the same save.**
  I72 made Make primary wait for a save of the primary source. A bulk action at its wait for the
  same save (the primary's Enabled switch save in flight when it reached a row) resumed one step
  after the Make primary was sent, because `Promise.all` settles a step after a direct wait, and
  it built the row on the revision from before: with Prod ES's switch save held, a bulk Turn off
  of Quiet ES and Make primary on Quiet ES both waited; on release Make primary went out and the
  bulk's save of Quiet ES followed on Quiet ES's old revision and was refused ("0 turned off, 1
  not. Quiet ES changed after the list loaded, so nothing was saved for it."). With the bulk on
  Prod ES instead, its save went out with `is_primary` true on the switch's revision and was
  refused the same way. The wait now looks at the list's saves in flight again after each wait
  and waits for any that started meanwhile, so the Make primary lands first and the row is built
  on what it stored.
* **NP-SRC-P8-V1-1: the syslog port check window.** The verifier is right that a Make primary on
  another row in that window refuses neither save: a syslog source is never primary (the route
  stores `is_primary` only for a pull source that is not a receiver), so Make primary changes
  neither that row's revision nor the bulk's body for it, and the bulk's next row waits for it. One
  form was real: the same row. `canBePrimary` reads the row's own ingest mode, and the route
  accepts any ingest mode on a save, so a receiver a client outside the Console stored with ingest
  mode pull is offered Make primary (the route answers 200 with `is_primary` false, and the list
  warns that only a pull source can be the primary source). A Make primary on that row confirmed
  during the port check and still saving when the check ended was refused, because the bulk's save
  of the row went out on the revision from before ("Edge syslog was not made the primary source.
  Someone changed this source after the list loaded, so nothing was saved."). The bulk's wait now
  comes after the port check, so nothing can start between the wait and the save, and the residual
  is gone rather than reworded.
* **Tests** (`pages/__tests__/Sources.source-revisions.round21.test.tsx`, four cases; the file's
  test server now keeps the route's receiver rule, and a syslog port check can be held through
  the draft module's `enableConflict`). The two W2-1 cases (the bulk on the row made primary, and
  on the source it demotes, with the primary's switch save held) and the same-row case fail with
  the round-one head's `Sources.tsx` (3 failed, 20 passed) and with `e0dcc478`'s (7 failed, 16
  passed, with the four I72 cases); with one `Promise.all` after the port check and no second look
  the two W2-1 cases fail (2 failed, 21 passed). The fourth case, Make primary on another row
  during the port check, passes on all three and guards the verifier's reading. At the head the
  file reads 23 passed.
* **Browser check** (own seeded Demo, Demo Mode off, Prod ES, Lake ES and Quiet ES pulling and an
  Edge syslog receiver, created through the API; Playwright holding the first save, or the draft
  chunk's first load and the Make primary save). With the round-one head file: the switch case
  answered 200, 200 and 409 with the notice above, and the demoted variant sent Prod ES with
  `is_primary` true and got 409; the same-row case answered 409 for Make primary with its notice.
  At the head all of them answered 200 with no warning beyond "Only a pull source can be the
  primary source." for the receiver, and the round-one cases (the bulk, the switch, two rows, and
  Lake ES with Quiet ES, where Make primary is still not held behind Lake ES's save) read as
  before. With Make primary confirmed on Lake ES during the port check, every save answered 200
  with both files, as the verifier read it.
* **Entry bytes.** The Sources route is lazy. Stamped as CI builds it (`TLSOC_VERSION=0.2.2`,
  `TLSOC_RELEASE_CHANNEL=testing`, a 40-character `TLSOC_BUILD_SHA`, an ISO `TLSOC_BUILD_DATE`, the
  same stamp both times): **310,547 B** with the round-one head's `Sources.tsx` and at the head,
  286 chunks and four preloads both times; the Sources chunk grows from 32,215 B to 32,286 B.
  `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
* **Pages.** `sources/index.md` and `docs/USAGE.md` say a bulk action waits for the saves in
  flight right before each save, and for any that start while it waits, so a Make primary on a
  row it is about to save is not refused either. The knowledge corpus stays stale for
  `sources/index#the-sources-page:4` until the merge step regenerates it (ruling I9).
* **Tests run.** Console: `npx tsc --noEmit` clean; eslint on the two changed files clean;
  `Sources.source-revisions.round21` 23 passed; the track's suites (`Sources*`, `Wizard*` and
  `src/soc/sources/**`, 39 files) 454 passed with no act warnings. Backend, proxy and AWS
  variables unset (no backend change; the pages changed): the 14 files that read `USAGE.md` or
  the sources pages, 643 passed. `check_docs` 103 pages; `build_app_knowledge --check` stale only
  for the chunk above. Ruff `E9,F63,F7,F82` clean. Spine diff against `dfbcd6bf` empty.

## I79 and I80 (2026-12-27)

The sign-off's rulings on NP-SRC-P8-V2-1 and on `canBePrimary` (`SIGNOFF.md`, I79 and I80) were
built on `r21/p9-src` from `c4dd6f57`: `64b35f2c` (the backend manifest test), `c442dbe8` (I79),
`7fdccdb9` (I80), `9721fb03` (the pages) and this note.

* **I79, the rows each action is saving** (`pages/Sources.tsx`). `busyId` is gone. The list keeps
  `busy`, the row ids its row actions hold, one entry for each action and row; `hold(ids)` adds
  them and returns a release that removes one entry for each, once, so an action that settles
  turns back on only what it held and a row stays off while any action still holds it. The
  Enabled switch, Make primary and Remove hold their row until they settle (after their list
  reload, as `busyId` was cleared); the switch's `disabled` and the row menu's Make primary read
  the list. Make primary also holds the primary source it demotes: the row the list reads as
  primary when it is confirmed (when that is another row and not a Demo row) and, beyond the
  ruling's words, any source a save it waited for left primary (a Make primary on another row
  still saving when this one was confirmed, whose source this one then demotes). The bulk action
  does not read the list of held rows and is unchanged.
* **When the demoted source is let go.** The ruling holds it until the Make primary settles. It is
  let go when the Make primary's save settles instead, before that action's list reload: held to
  the end, the I47 case "accepts the list's next save of the demoted source before the reload
  lands" fails (it turns the demoted source off in that window, which I47 built to be accepted).
  Once the save has landed the list holds the demoted source at the revision the demotion gave it
  (`patchSource` with `demoted`, I47), so its switch is no longer sent on the list's earlier
  reading; a save that failed changed nothing on the server. The row being made primary stays
  held to the end, as before.
* **Tests** (`pages/__tests__/Sources.source-revisions.round21.test.tsx`, four cases). The
  verifier's case (Prod ES's switch save held, Make primary confirmed on Quiet ES with its own save
  held, the switch save and its reload landed: Quiet ES's switch and Make primary stay off until
  its Make primary settles, a click on the switch sends nothing); the demoted Prod ES off while
  the Make primary that demotes it is saving and back once its save lands; two switch saves on
  Lake ES and Quiet ES, where the first to settle turns back on only its own row; and two Make
  primaries, Lake ES then Quiet ES, where Lake ES stays off while Quiet ES's demotes it. With
  `c4dd6f57`'s `Sources.tsx` all four fail (the third first at Lake ES's switch, which starting
  Quiet ES's switch turned back on; a scratch copy without that assertion fails at Quiet ES's
  switch once Lake ES's settles). Without the waited-for primary hold only the fourth fails; with
  the demoted source held to the end, the I47 case fails with the two demoted cases.
* **I80** (`pages/sources-primary.ts`). `canBePrimary(source, manifest)` reads the manifest's
  `ingest_modes` (an empty list by default) and offers Make primary when the row is not a Demo row,
  its mode (its own, else the manifest's first) is pull, and the manifest lists no ingest modes or
  lists pull. A manifest that lists none says nothing either way, so the row's own mode decides, as
  before: the route's default mode for such a connector is pull and whether it keeps `is_primary`
  then depends on whether it is a receiver, which the Console cannot see, and refusing it would
  hide Make primary from a plugin pull connector that declares no modes. The source page header
  and its Configuration tab read the same function. Wizard comment only; no wizard code changed.
* **The manifest rule** (`backend/tests/test_round21_primary_manifest_rule.py`). Every connector
  the default registry holds (19: 3 pull, 16 receivers) lists its ingest modes, and lists pull
  exactly when it is not a receiver; and the route, given ingest mode pull and a request to be
  primary, keeps `is_primary` exactly when the manifest lists pull. No connector breaks it. A
  webhook manifest that also lists pull, and a Wazuh manifest that lists only `push_http`, each
  fail both tests (tried in place and restored).
* **Console tests for I80.** On the list, a webhook source stored with ingest mode pull offers no
  Make primary and Lake ES does; in the wizard (`Wizard.sources.round16.test.tsx`), the same.
  Both fail with `c4dd6f57`'s `canBePrimary`. Two fixtures that relied on a receiver stored as pull
  being offered Make primary now read a connector that can: the same-row syslog case
  (NP-SRC-P8-V1-1) reads a syslog manifest that lists no ingest modes, the one way left for the
  list to offer it on a receiver row, and the wizard's "does not offer a row's Remove while that
  row's Make primary is running" uses an Elasticsearch pull source; both pass on the base and the
  head.
* **Browser check** (own seeded Demo, Demo Mode off, Prod ES primary, Lake ES and Quiet ES pulling
  and an Edge hook webhook stored with ingest mode pull, created through the API; Playwright
  holding saves). At the head: Edge hook's menu offers no Make primary and Lake ES's does; in the
  verifier's case, after the switch save and its reload landed, Quiet ES's switch and Make primary
  were off, a click on the switch sent nothing, both saves answered 200, the toasts were "Prod ES
  turned off" and "Quiet ES is now the primary source", and the list read Quiet ES primary and Prod
  ES off. With `c4dd6f57`'s two files: Edge hook offered Make primary; in that window Quiet ES's
  switch and Make primary were on, and the click sent a third save on the list's revision, refused
  409 with "Quiet ES was not turned off. Someone changed this source after the list loaded...".
* **Entry bytes.** Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`,
  a 40-character `TLSOC_BUILD_SHA`, an ISO `TLSOC_BUILD_DATE`, the same stamp each time):
  **310,547 B** on `c4dd6f57` and at the head, 286 chunks and four preloads; I80 adds no entry
  bytes, so it needs no ENTRY-LEDGER row (a first form with optional chaining measured 310,589 B,
  +42 B, and was replaced by the destructured parameter). The Sources chunk grows from 32,286 B to
  32,668 B. `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
* **Pages.** `sources/index.md` and `docs/USAGE.md` say a row's switch and Make primary are off
  while an action of that row saves and, until a Make primary on another row has saved, on the
  primary source it replaces, and that Make primary is offered only for a source stored with
  ingest mode pull whose connector's manifest lists pull or lists no ingest modes (the second
  round's wording, below). The knowledge corpus is stale for `sources/index#the-sources-page:4`
  and `sources/index#source-lifecycle:0` and `:1` until the merge step regenerates it (ruling I9).
* **Left as they are.** A plugin receiver whose manifest lists no ingest modes, stored with ingest
  mode pull, is still offered Make primary (the route answers 200 with `is_primary` false and the
  list warns "Only a pull source can be the primary source."); the pages say so since the second
  round. A row's switch turned while a bulk
  action is saving that row is still built on the list's reading and refused if it lands second
  (the I56 note; the bulk action does not hold rows, as ruled).
* **Tests run.** Console: `npx tsc --noEmit` clean; eslint `--max-warnings 0` on the six changed
  files clean; `Sources.source-revisions.round21` 28 passed (5 failed and 23 passed with
  `c4dd6f57`'s two files); `Wizard.sources.round16` 8 passed (1 failed with the base
  `canBePrimary`); the track's suites (`Sources*`, `Wizard*` and `src/soc/sources/**`, 39 files)
  460 passed with no act warnings or stderr. Backend, proxy and AWS variables unset: the new file
  2 passed; it and the 12 files that read `sources/index.md` or `USAGE.md`, 490 passed;
  `test_app_knowledge*` 228 passed. Ruff `E9,F63,F7,F82` clean. `check_docs` 103 pages;
  `build_app_knowledge --check` stale only for the three chunks above. Spine diff against
  `dfbcd6bf` empty.
* **Second round, NP-SRC-P9-V1-1** (the verifier's one new problem, minor). The pages said outright
  that a push receiver stored with ingest mode pull is never (`USAGE.md`) or not
  (`sources/index.md`) offered Make primary, but `canBePrimary` still offers it when the
  receiver's manifest lists no ingest modes (`ConnectorManifest.ingest_modes` defaults to an empty
  list), which only a plugin can do. Both pages now say Make primary is offered for a source stored
  with ingest mode pull whose connector's manifest lists pull or lists no ingest modes, that every
  built-in connector lists its modes and no built-in receiver lists pull, so a built-in receiver
  stored that way is never offered it, and that a plugin receiver whose manifest lists none is,
  where choosing it leaves it not primary with the pull-only notice. `canBePrimary` is unchanged:
  the verifier read the fallback as the reasoned choice the brief asked for, and treating a known
  manifest that lists no modes as not pull would need a ruling. A manifest the Console does not
  have reads as one that lists none. A third case in
  `backend/tests/test_round21_primary_manifest_rule.py` holds the pages to the code: a manifest
  built without ingest modes lists none, each page's paragraph about a receiver stored as pull
  names the manifest that lists no ingest modes, and each clause there that says such a receiver
  is never or not offered it names a built-in receiver. With the two pages as `51865554` left them
  it fails at `USAGE.md`'s paragraph; with "lists no ingest modes" added to those pages it still
  fails at the clause "never for a push receiver another client stored with ingest mode pull";
  with either new clause's "built-in" taken out it fails at that clause; at the head 3 of 3 pass.
* **Second round, tests run.** Backend, proxy and AWS variables unset: the manifest file 3 passed;
  it and the 12 files that read the two pages, 491 passed; `test_app_knowledge*` 228 passed. Ruff
  `E9,F63,F7,F82` clean; `check_docs` 103 pages; `build_app_knowledge --check` stale only for the
  same three chunks. Console (no Console file changed): `npx tsc --noEmit` clean; eslint
  `--max-warnings 0` on the six Console files of the track clean; the track's suites 39 files, 460
  passed; the entry stamped as CI builds it 310,547 B, as at `51865554`; `bundle-first-paint` 43 of
  43 with `REQUIRE_DIST_BUILD=1`. Spine diff against `dfbcd6bf` empty.

## I87 to I89 (2026-12-27)

Rulings I87 and I88 confirm two readings of the I79 and I80 work as built: Make primary lets go
of the primary it demotes when its save settles, which the I47 case needs, and a manifest that
lists no ingest modes falls back to the row's own mode. Neither changes code.

* **I89, NP-SRC-P9-V2-1 (`webui/src/soc/pages/Wizard.tsx`).** The setup wizard's Data sources
  step kept one `busyId`, set by Make primary on the row that saved, and each row's Make primary
  was disabled only while `busyId` was that row. Make primary on a second row moved the flag: the
  first row's Make primary came back while its save was in flight, a click there sent a second
  save on the revision the first save was replacing, and that save was refused with the notice
  that blames someone else; the first row's Remove guard was lifted too. Each row's Make primary
  is now disabled while any Make primary runs (`busyId !== null`), as every row's Edit already was,
  so the flag never moves while a row saves and that row's Remove keeps waiting until it settles.
  Another row's Remove stays available, as the Round 14 case "does not offer a row's Remove while
  that row's Make primary is running" pins. The loading glyph stays on the row that saves.
* **Tests.** `Wizard.one-make-primary.round21.test.tsx`, three cases on a server that holds each
  save, keeps the revision check and demotes the primary: every row's Make primary is disabled
  while one runs and a click on the other row sends nothing, then the other row's Make primary is
  built on the list read after it and accepted; the first row's Make primary stays disabled after
  the second row's was tried, so its save is sent once; and the first row's Remove keeps waiting
  after the second row's Make primary was tried. All three fail with the wizard as `ea4618aa`
  left it and pass now. The wizard, Sources and source page suites (40 files) pass 463 of 463;
  `npx tsc --noEmit` and eslint `--max-warnings 0` are clean.
* **Entry.** Stamped as CI builds it, the entry chunk reads 310,547 B, as before: the change
  replaces one comparison. `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
* **Docs.** `docs/USAGE.md`, `docs/sources/index.md` and `docs/getting-started/first-run.md` say
  the wizard runs one Make primary at a time.

### I94, NP-SRC-P10-V1-1 (2026-12-27)

The I89 verifier found that leaving the Data sources step and coming back while a Make primary
saves lost the flag: `busyId` was the step's own state and the step mounts only while it is shown,
so on return every row's Make primary was on again, the saving row's Remove no longer waited, and a
second click sent a save on the revision the first was replacing, refused with the notice that
blames someone else. `Wizard` now holds the flag (`primaryBusyId`) and passes it and its setter to
`SourcesStep`; a save that settles after the step was left clears it through the wizard, so the
step opened again reads it in both directions. A fourth case in
`Wizard.one-make-primary.round21.test.tsx` holds the save, clicks Back, then Data sources, and checks
that every row's Make primary is disabled, a click sends nothing, the saving row's Remove waits and
everything comes back once the save lands; it fails with the I89 wizard and passes now. The wizard,
Sources and source page suites (40 files) pass 464 of 464, and `npx tsc --noEmit` and eslint
`--max-warnings 0` are clean. Stamped as CI builds it, the entry chunk reads 310,607 B, 60 B more
than 310,547 B (the new state in the eager wizard and the two props), accepted by ruling I94 under
W1; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
