# R21-SRC SPEC: independent critique

Critic: an adversarial reviewer, read only. Checked against the tree at `dfbcd6bf` (the r21-demo
worktree), PLAN.md, the research notes, AGENTS.md, the FIX, KGD, UIL and UIG1 SPECs written beside
this one, and the shared seeded Demo (read-only calls only: `GET /api/connectors` and one
`POST /api/sources/parse-preview` on a draft, which stores nothing). Probes were run with the
worktree's backend interpreter against its code, without changing a file.

Verdict: the SPEC is thorough and most of its code claims hold (line references, the epoch 0
finding, the FortiGate level words, the severity ceiling of an undeclared CEF source, the Wazuh
seed, `GET /api/connectors` not Demo-gated, `dotted_get` reading Zeek's literal dotted keys,
`parse_es_timestamp` reading Zeek `ts`, Suricata and Azure times). It cannot be built as written:
items 1 to 10 are major. Item 1 alone would send every event cluster of nine of the seventeen
presets to a paid investigation.

Severity: **major** blocks the build or ships a wrong behaviour, a broken contract or a false
claim; **minor** is a gap a builder would have to guess, a copy or test fix, or a seam to tidy.

---

## Major

### 1. A declared ceiling on a push source is applied twice: every event reads Critical downstream (major)

Evidence:
* Push normalisation projects the raw value with the source's ceiling once:
  `backend/app/ocsf/ecs.py` 86 to 99 (`_severity_scale`) and 243, then `RawEvent.from_ocsf`
  stores the already canonical 0 to 100 score: `backend/app/models.py` 204
  (`severity=ev.severity_score`, from `severity_id`, `constants.py` 1129).
* Every downstream reader treats `RawEvent.severity` as a NATIVE value and projects it with the
  same ceiling again: `engine/events_routing.py` 333 to 339 (`_member_band` calls
  `band_for_severity(ev.severity, severity_scale_for_source(src))`, which feeds the severity
  signal at 386 to 395, default `severity_signal = "high"`, `config.py` 2034);
  `engine/ingest.py` 1175 to 1183 (push noise counters and the role split);
  `engine/noise_counters.py` 102 to 122; `engine/priority.py` 353 to 365 (the case band, which
  reads `raw > scale_max` as `source_out_of_range` and logs a saturation line per case).
* Probe on this tree: a syslog source with `format_hint: cef` and `severity_scale_max: 10`. CEF
  severity 8 gives `RawEvent.severity` 75.0 and band `critical`; CEF severity 1 gives 10.0 and
  band `critical`; a non-CEF text line on the same source (Informational, 10.0) also bands
  `critical` (10 / 10 x 100 = 100).

Consequence: P1, P2, P3, P5, P6, P7, P9, P10 and P13 all seed `severity_scale_max: 10` on a push
receiver. Every event of those sources fires the events routing severity signal (SPEC 1.2 SRC-D5's
"never Critical" promise is false downstream), so every cluster goes to an investigation until the
events share stops it (#10 routing gate defeated, #6 spend), every event lands in the Critical band
of the Noise-Reduction funnel, and every case reads "out of range" with no source provenance.
The same trap is in P5 step 3 and P15 step 3 ("set the severity ladder maximum after saving") and
in the existing Severity section of the push Field mapping step. It is a pre-existing bug for any
push source with a declared ceiling (see `tests/test_receivers.py` 364 to 403, which declares one
on a webhook), but this package is what makes it the default for nine presets.

Fix (pick one, record it as an SRC decision, get orchestrator sign-off because the files are read
only for SRC):
* (a) Preferred: fix the double projection where it happens. A push-normalised event's severity is
  canonical, so the three readers project it with the identity ceiling: a helper such as
  `priority.event_scale_for_source(src)` returning `DEFAULT_SEVERITY_SCALE_MAX` for a receiver
  type, used by `events_routing._member_band`, `Ingest._record_ingest_noise` and
  `priority._scale_max_for_case` for push sources. Add an owner for these lines (SRC part 1 with a
  named exception to its read-only list, or FIX) and tests: a ceiling-10 CEF source's CEF 1 event
  bands `info`, CEF 8 bands `high`, the routing severity signal does not fire on an Informational
  event, the case band keeps `source_asserted`. `decide()`, `risk.py` and `signatures.py` stay
  untouched (risk does not read severity; checked).
* (b) Or, inside SRC's files only: do not seed `severity_scale_max` on push presets; express each
  ladder as a `severity_value_map` onto the 0 to 100 canonical score (CEF `0..10` to `0..100`,
  eleven entries; Suricata `1: 75, 2: 50, 3: 30, *: 10`; GCP and Azure words), leave the ceiling
  undeclared, and stop telling people to set a ceiling on a push source. GuardDuty's decimal
  severities cannot be mapped this way, so (b) needs (a) for P7 anyway.

### 2. Cisco ASA over TCP can stop the customer's firewall passing traffic (major)

Evidence: P4 seeds `protocol: tcp` and its step 2 says "using TCP port 5517". Cisco documents
that when TCP syslog is used and the ASA cannot reach the syslog server, it denies new connections
through the firewall unless `logging permit-hostdown` is set. Agentic SOC's syslog listener is
down whenever the backend restarts, including every supervised update (AGENTS.md section 8,
"Release identity and update UI").

Fix: either seed `protocol: udp` for P4 (and say so), or keep TCP and make
`logging permit-hostdown` a required step with a warning: "Without `logging permit-hostdown`, the
ASA blocks new connections whenever Agentic SOC restarts." Verify the command at build (SRC-D18)
and add a test that the P4 warnings name it. Check the other TCP presets' vendors for similar
fail-closed behaviour and record the result in the SPEC.

### 3. The six syslog presets cannot work on the reference deployment as written (major)

Evidence: `deploy/docker-compose.agnostic.yml` 162 to 168 publishes only the API port; the syslog
ports are commented out and name a different port. `DEPLOY.md` 372 to 382 tells operators to publish
socket ports in an override file. The presets seed 5514 to 5519 and their steps say "Point it at
this Agentic SOC host, TCP port 5518" with no mention of publishing. The base Compose file is
frozen for the updater (AGENTS.md section 8), so the fix is documentation and Console words, not a
base edit.

Fix: add to every syslog preset a step or warning ("Publish TCP port {port} on the backend
container; see Deploy, Connecting a push source"), show the same line in the syslog Configure and
Delivery steps when the R4 check cannot see a datagram, update `DEPLOY.md` 3.6 and
`docs/sources/http-syslog.md` with the preset ports, and add the item to the known limitations.
State in 9 what the Demo shows (nothing binds in the Demo).

### 4. Receipt time (SRC-D9) breaks the Demo's deterministic syslog history (major)

Evidence: the Demo syslog simulator parses through the production receiver
(`engine/demo_sources.py` 802 to 817, `self._syslog.parse(body, prefs)`) and a quarter of its
benign messages are RFC 3164 (858 to 859, `render_rfc3164` at 570). Today those parse to time 0
and the simulator then stamps the signal's own clock: "if not event.timestamp_millis:
event.timestamp_millis = signal.timestamp_millis" (864 to 870). With SRC-D9 the parse returns the
wall clock, so that patch never runs: the seeded 14-day history gets RFC 3164 events dated at seed
time, the Logs histogram and source volume charts show a spike, and runs stop being identical.
`tests/test_demo_native_sources.py` 144 to 161 checks severity but not time, so nothing catches
it. Section 9 and 13.3 cover Browse determinism only.

Fix: give `PayloadReceiver.parse` (and `_normalise_records`) an optional keyword
`received_ms: int | None` that overrides `_received_ms()`; the Demo simulators pass
`signal.timestamp_millis`. Add `test_demo_native_sources.py::test_rfc3164_events_keep_the_signal_time`
and a seeded-history determinism check (two seeds of the same run id give identical event times
for every push simulator: syslog, QRadar LEEF, Wazuh, Splunk HEC, Entra). Also record the
orchestrator sign-off that SRC-D9 needs (the writer's own open question 1) in 1.2.

### 5. "Entry bytes: 0" is false: the mark catalogue is in the entry chunk today (major)

Evidence:
* `webui/src/soc/App.tsx` 31 to 35 imports `Wizard` eagerly; `soc/pages/Wizard.tsx` 54 and
  `soc/components/NotificationBell.tsx` 49 import `LoadingState` from the `@/design-system` barrel.
* `design-system/index.ts` 49 to 57 re-exports `source-mark` and `assets/source-marks`, and
  `design-system/assets/source-marks.ts` 475 to 479 runs `new Map(SOURCE_MARK_CATALOG.map(...))`
  at module top level, which a bundler must keep (a call with possible side effects).
* The last production build in the main checkout (Round 19, 316,622 B entry) has
  `src/design-system/assets/source-marks.ts` and `src/design-system/source-mark.tsx` in the entry
  chunk's source map, and the entry text contains all 31 mark ids and their path data.

Consequence: redrawing ten marks changes entry bytes, ten category marks with a second `Map` add
an estimated 2 to 4 KB against about 923 B of headroom and SRC's 0 B allowance (PLAN 5.5), and
the new guard in 12 ("no first-paint module imports design-system/assets/source-marks") fails on
the first run.

Fix: measure the stamped entry on the BASE tree first. Then (i) put the category marks in a new
module (`design-system/assets/category-marks.ts`) that the barrel does not re-export, imported only
by `source-mark.tsx`'s lazy callers (or a lazy `CategoryMark`); (ii) make the catalogue maps lazy
(a function with a module cache) or annotate them `/* @__PURE__ */`; (iii) ask UIL (owner of
`Wizard.tsx` and `NotificationBell.tsx` in wave 1) to import `@/design-system/loading` directly so
the marks leave the entry. Write the guard as a dist check on the built entry (no `source.` mark
id in `index-*.js`) rather than an import grep, and record the measured before and after in the
as-built note. If the marks cannot leave the entry, ask the orchestrator for an allowance with the
measured bytes before building.

### 6. FIX's future-dated contract is already written and differs from SRC's working names (major)

Evidence: FIX SPEC 4.2.5 adds per-feed keys on insights, `feeds[].held_back = {count, at_least,
latest_at, checked_at} | null` and `feeds[].cursor_ahead_seconds`; 4.2.6 adds check C24 with
evidence `{future_total, slack_seconds, feeds: [{feed_id, future, latest}]}`; FIX-D6 counts events
dated more than a minute ahead of the poll bound, at most every 5 minutes per feed; 14.1 hands SRC
suggested words. FIX also edits `webui/src/soc/sources/test/useSourceTestRun.ts` (a reserved C24
row), inside SRC part 2's area. SRC 4.8 instead reads `insights.polls.future_dated {count_1h,
newest_ms}` and says "{n} in the last hour, read when their time comes", which is a different
shape (per source, not per feed) and a different fact (FIX does not count per hour).

Fix: replace 4.8, the 6.6 About row and the 10 copy with FIX's contract: show the held-back count
per feed on the Overview feed rows (or a sum with "at least" when any feed has `at_least`), FIX's
words ("{n} events dated more than a minute ahead are held until their time; the latest is dated
{time}." and "Counted {relative time}."), the read-position-ahead sentence, nothing when the key is
`null`, and a C24 evidence view that quotes patterns as text. List `useSourceTestRun.ts` as FIX's
edit in 2.2.

### 7. The KGD seams are stale and in places contradict KGD's SPEC (major)

Evidence (KGD SPEC 3 and 4.1 to 4.2):
* KGD part 1 also edits `connectors/receivers/syslog.py`, `queues.py` and `objectstore.py`
  (manifests), `registry.py` (`_default_setup_help`) and `base.py` (`AuthField.generate`,
  `ConnectorManifest.read_support`). SRC 4.9 says KGD edits none of SRC's files; SRC part 1 edits
  the same syslog manifest (the `format_hint` field) in parallel in wave 1.
* KGD part 1 merges before SRC part 1 (PLAN 5.4), so `docs/sources/http-syslog.md` rebases the other
  way round from SRC 2.1 ("KGD's HEC and example host edits rebase on it").
* KGD-D6 replaces the F2 predicate with a manifest field (`read_support`), so SRC's
  `manifestIsElasticsearch` in `draft.ts` has no caller; KGD C2 asks the catalogue to read
  `read_support === 'not_yet'` instead of the local `NOT_READ_YET` set, which SRC 6.1 keeps.
* KGD C1 fills a `data-slot="connector-guides"` position with `<ConnectorGuideList manifest={c} />`;
  SRC creates `browse/GuideSlot.tsx` returning `null` for KGD to replace. Two contracts for one
  slot.
* KGD-D20 returns `sections/hints.ts` to SRC; SRC 2.3 lists it as read only for KGD.
* KGD has its own allowlist of official link hosts; SRC defines `PRESET_LINK_HOSTS` separately.

Fix: rewrite 4.9 and 2.3 against KGD's SPEC: name every shared file and the merge direction,
adopt `read_support` for the catalogue word, drop `manifestIsElasticsearch`, agree one slot
contract (keep `GuideSlot.tsx` and have KGD render `ConnectorGuideList` inside it, or use KGD's
`data-slot`), take ownership of `hints.ts` or say nobody edits it, and share one link-host
allowlist module.

### 8. "Fields mapped ... and time" is untrue for the CEF presets (major)

Evidence: `parse_cef` strips the syslog header (`formats.py` 236 to 241, 253 to 256), so the RFC 5424
timestamp the sender put in the header is lost, and the CEF `rt` extension is not an alias
(`formats.py` 207 to 221). Every P1, P2, P3 and P5 record therefore takes arrival time; the SPEC's
own Demo walk (9) shows "Time: when it arrived" under a card labelled "Fields mapped", whose
explanation (10) says "Address, user, host, rule, severity and time come out of the box."

Fix: in `formats.py` (SRC's), read the time without changing the record: for a CEF or LEEF record,
derive a per-record fallback from its `_raw` (the RFC 5424 header timestamp when present, then
`rt` in epoch milliseconds or the `MMM dd yyyy HH:mm:ss` form) and pass it to `generic_to_ocsf` as
`fallback_time_ms` before the receipt time, so fingerprints and event ids do not move. Test it
per preset. If that is out of scope, label P1, P2, P3 and P5 "Partly mapped" with an
`unmapped_note` saying the time is when the record arrived, and correct the ROADMAP line.

### 9. Vendor verification is incomplete and counts are hard-coded (major)

Evidence: PLAN 5.6 requires "each preset's vendor steps checked against the vendor's current
documentation with a date" in the SPEC. Ten presets carry "verify at build" items (P1, P2, P3, P4,
P7, P9, P11, P12, P13, P17), and P4's steps are entirely unverified. SRC-D18 lets the builder move
a preset to held, but the copy hard-codes the count: "Seventeen vendor presets" (14 What's new),
"seventeen presets in eight groups" (9), test parametrisation "P1 to P16" (13.1), and group
headings assume every category has a preset.

Fix: finish the verification in the revision (record URL and date per item; WebFetch or a
maintainer's check), or make every count derived (catalogue, Demo text, What's new from the
data), make an empty group disappear, and list for each verify-at-build preset what changes when
it is held (docs table row, test row, mark still used or not, held list row).

### 10. P7 GuardDuty: the synthetic sample has a shape GuardDuty does not emit, and the update warning is unverified (major)

Evidence: the sample combines `"actionType":"PORT_PROBE"` with
`service.action.networkConnectionAction.remoteIpDetails`. GuardDuty puts a port probe's caller
under `service.action.portProbeAction.portProbeDetails[]`, a list, and an API call's under
`awsApiCallAction.remoteIpDetails`; only NETWORK_CONNECTION findings use the mapped path. The
per-preset parse test (13.1) would therefore pass on data the service never sends. The warning
"An updated finding keeps its ID, so it joins the case of the first one" is not checked: native
ids de-duplicate ("duplicate delivery of one vendor event de-duplicates", `ocsf/identity.py` 58 to
66), so an update with the same `id` can be dropped as a duplicate rather than joining.

Fix: use a NETWORK_CONNECTION finding as the sample (for example an SSH brute force type), say in
`unmapped_note` that port probe and API call findings do not map the address, and add a test that
feeds the same finding twice with a later `updatedAt` and asserts what really happens; word the
warning from that result.

---

## Minor

### 11. SRC-D2 "nobody can relabel a source" does not hold (minor)

`PUT /api/settings` writes whole `sources` lists with their configs
(`api/routes_source_test.py` 641 to 672 shows the settings-side source rules), so `preset_id`,
`records_path` and `severity_value_map` can be written there without `_check_source_config_extras`.
An update that changes a source's type keeps a `preset_id` whose `base_type` no longer matches.
Fix: run the same helper on the settings write (a named function in `routes.py`, RBS first), drop
`preset_id` on a type change, and have the Console ignore a `preset_id` whose `base_type` differs.
Tests: `test_settings_write_cannot_set_preset_id`, `test_type_change_drops_preset_id`.

### 12. SRC-D16 freezes the global evidence list on the source and can drop the preset fields (minor)

A per-source `evidence_fields` replaces the global list (`config.py` 5719 to 5734), so a Windows
source keeps the global list as it was at creation and later global edits never reach it. With a
long global list, `normalise_evidence_fields` keeps the first 64 and the preset's twelve paths,
appended last, are the ones dropped. Fix: put the preset paths first before normalising (or refuse
over 64 with a sentence), change the Review value to "A copy of your global list as it is now and
{n} fields from the preset. Later changes to the global list do not reach this source.", say
nothing is added when the global list is the wildcard, and add the behaviour to known limitations.

### 13. Suricata over HTTP sends every EVE type, not only alerts (minor)

Fluent Bit tailing `eve.json` forwards flow, dns, http, tls and stats records too; the preset is
named "Suricata alerts". Add a step with a Fluent Bit `grep` filter keeping `event_type alert` (or
the eve-log `types` list), and say in a warning what happens to other types.

### 14. The port conflict check needs defaults, the edited source and bind addresses (minor)

`draft.ts` never writes manifest defaults into `config` (`draftFrom` 337 to 343), so a saved syslog
source without `port` or `protocol` listens on 514 over UDP. The check must resolve those defaults,
leave out the source being edited (by id), and treat `0.0.0.0` as overlapping any bind address.
API clients are not checked; say so and rely on the R4 check. Add these cases to
`draft.test.ts`.

### 15. Keys that do nothing on some types (minor)

`records_path` on a pull source or on syslog, and `severity_value_map` on a pull source, are
accepted and silently ignored (`ecs_to_ocsf` never reads the map). Either refuse them for those
types with the same 422 codes or drop them on save, and show the Severity values line only for push
sources.

### 16. Generated files missing from the file lists (minor)

`ReceiverParseRequest` is a typed request body, so `webui/openapi.json` and
`webui/src/lib/api-types.gen.ts` change (3.5 says `check:types` has no drift because the connectors
route is untyped, which is true only for that route). The new Help Center page and copy change the
knowledge corpus (`backend/app/knowledge/*.json`) and the console map. List them as regenerated
after each merge (PLAN 5.3).

### 17. Wrong test path (minor)

13.2 names `soc/components/__tests__/Sources.test.tsx`; the file is
`webui/src/soc/pages/__tests__/Sources.test.tsx`.

### 18. Tests missing for the risks above (minor)

Add: the severity band and routing signal of a ceiling push event (item 1); Demo push times
(item 4); the ASA warning (item 2); the settings write and type change (item 11); the evidence
order (item 12); port defaults (item 14); the Console mapping each new 422 code to its field
(`source_preset_unknown` to the picker, the other two to their fields), which 6.2 does not say;
the singular forms of the counts in item 19; a rollback check that a 0.2.1 Console showing a stored
`format_hint: cef` keeps it on save.

### 19. Copy (minor)

* "{n} products and connectors match" needs a singular ("1 product or connector matches").
* "Pulls every {n} s": write "seconds".
* Severity words cover ids 1 to 5 only; add 0 "Unknown" and 6 "Fatal".
* The syslog help "Choose cef, leef or kv" quotes wire values, which UIX 4.1 calls out; name the
  formats ("CEF, LEEF or key=value") and give the select readable labels if KGD's field work allows.
* "Use the plain connector instead" keeps the preset's name and ID; reset the name too, or say it
  is kept.
* "These sources are managed for you. Browse connectors to see what you can connect." In the Demo
  nothing can be connected; "to see what Agentic SOC can connect" is truer.

### 20. Vendor step gaps (minor)

* P8: the S3 prefix step fits only a single-account trail without its own key prefix; an
  organisation trail writes under `AWSLogs/<organisation id>/<account>/CloudTrail/` and a trail
  prefix goes first. Say both.
* P11: routing SignInLogs to a diagnostic setting needs a Microsoft Entra ID P1 or P2 licence; add a
  warning.
* P9: Data Access audit logs are off by default for most services; say the filter only carries what
  is turned on.
* P13, P14, P16: "TLS on" fails on a deployment served over plain HTTP; write "TLS on when this
  address starts with https".

### 21. A better fallback than receipt time exists for queued records (minor)

Kafka messages carry a timestamp, Event Hubs an enqueued time, Pub/Sub a publish time and an S3
notification an `eventTime`. A backlog read after an outage would date every time-less record "now"
under SRC-D9. Let each receiver pass its transport time as `fallback_time_ms` where it has one,
receipt time otherwise, and say which in `time_source`.

### 22. The source page header puts status badges in the `controls` slot (minor)

`PageHeader`'s `controls` slot is documented for controls that scope the page's numbers
(`soc/components/PageHeader.tsx` 45 to 50). UIG2 owns `PageHeader.tsx` after UIL and is writing
header slot rules and "one Demo indicator per page" (PLAN 5.2). Agree with UIG2 where the status
word and badges go before part 2, and note the Sources Demo notice change for UIG2.

### 23. "Not built yet" should be computed (minor)

6.1 hard-codes eleven names. Compute the list as the reserved source types without a registered
manifest, so 16.3 ("kept out once the connector registers") holds without a Console edit, and test
it.

### 24. Catalogue shape change is ambiguous (minor)

`DESIGN_SYSTEM_CATALOG.assets` is the source mark array today (`design-system/catalog.ts` 588).
"assets.categoryMarks" reads as turning it into an object, which breaks its consumers and tests.
Add a separate key (`categoryAssets`) instead.

### 25. Several new marks will be hard to tell apart (minor)

Three laptop drawings (CrowdStrike, Defender, `endpoint`), two monitors (SentinelOne, `host_events`),
two clouds (Sentinel, `cloud_audit`) and two dotted channels (Redis Streams, `log_pipeline`). Unique
path strings pass the existing test but not a person at 16 px. Give each pair a second distinguishing
element and add a check at 16 px (for example a rasterised difference threshold) or a reviewer sign-off
with the mark sheet in both themes.

### 26. Browse is missing from the empty Sources page (minor)

With no sources, a viewer without `sources:manage` sees only "Ask a SOC administrator to connect a
source." (`soc/pages/Sources.tsx` 780 to 795) and the header actions are hidden on first run (700).
Offer Browse connectors there too, or say why not.

### 27. `applyPreset` and the manifest defaults (minor)

6.2 says "manifest defaults first", but `draftFrom` does not materialise defaults into `config`
(`draft.ts` 337 to 343) and saving them would store every default on a preset source only. Say
whether `applyPreset` writes defaults, and test the saved body.

### 28. Shared mutable preset data (minor)

`ConnectorPreset` is frozen but its `config` and `field_mapping` dicts are shared by every manifest
built from `list(presets_for(...))`. Dump copies, or hold them as immutable mappings, so no caller
can change a preset for the process.

### 29. Records for REC need two corrections (minor)

* ROADMAP "LEEF `devTime` as event time": `devTime` is already aliased to `timestamp`
  (`formats.py` 313) and used when it is ISO; the gap is the non-ISO forms.
* Known limitations should say that the daily event review and hunts read pull sources only, so
  event presets over push (Zeek, Suricata, CloudTrail) feed cases but not hunts.

### 30. User question texts and 16.1 (minor)

PLAN question 3's default lists the CrowdStrike SIEM Connector as a preset; SRC holds it. Ask the
orchestrator to correct the question before it goes to the user. 16.1 stores an operator icon as a
data URL in source config, which PLAN 2.4 item 4 rejected because it inflates every settings read
and export; say where the icon would live instead (for example the existing KV pattern).

### 31. Alerts on a push source needs a volume warning (minor)

The new push role control lets a person set Alerts on a high-volume source (Zeek, a firewall), which
makes a case for every event (`engine/ingest.py` 78 to 100 and the EVERY correlation). Show a warning
under Alerts for push sources ("Each record becomes a case. Use Events for traffic and audit logs.").

---

## Journal entry for the orchestrator

### 2026-12-22, R21-SRC critic: SRC SPEC critique written
- Context: Round 21 package R21-SRC, independent critique of the SPEC before revision.
- Did: checked the SPEC against the r21-demo tree, PLAN, research notes and the FIX, KGD, UIL and
  UIG1 SPECs; ran read-only parser and severity probes and one Demo parse preview; wrote
  CRITIQUE.md beside the SPEC with 10 major and 21 minor items.
- Tests: probes only (a ceiling-10 CEF push source bands every event Critical; CEF over syslog has
  time 0; the Round 19 entry chunk holds the mark catalogue). No repository change.
- Status: done.
- Next: the SPEC writer revises items 1 to 10 (severity double projection, ASA TCP, published
  ports, Demo receipt time, entry bytes, FIX and KGD contracts, CEF time, verification, GuardDuty)
  and the orchestrator signs off the engine owner for item 1 and SRC-D9.
