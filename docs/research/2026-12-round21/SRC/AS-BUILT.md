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
  the upgrade start new cases after it; a push event's band rounds to its OCSF level (raw 0, 2, 4
  and 7 on a ladder of 10 read one band higher); S3 list mode can miss files a service names out of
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
