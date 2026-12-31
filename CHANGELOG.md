# Changelog

All notable changes to **Agentic SOC** are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
This is a **vendor-agnostic** suite — no single log source is "the" target. Elastic /
Elasticsearch **8.19.12** is the compatibility target only when *optionally* attaching
to a legacy ELK stack as a read-only consumer (the archived Kibana plugin additionally
targeted **8.12.2**; it is now frozen and no longer version-stamped going forward).
History is reconstructed from `git log`.

## [Unreleased]

Round 21, the 0.2.2 Testing candidate on documentation line 0.2 (not tagged). It brings, from
the runbook packages, an explanation of why a case got its runbook with Compare methods showing
what three other ways of choosing would pick (Rules stays the default; Weighted score and AI
picks from a shortlist can be chosen in its place, under a quality rule set after the second set
of test cases was read, and Similar description is held back), and runbooks in trial listed in
Start runbook with the reason they cannot be started by hand; from the source packages, sixteen
vendor presets (fifteen over the existing receivers, one for the Elasticsearch pull connector),
original category marks in place of vendor-evocative ones, Browse connectors in Demo Mode,
severity values for push sources and key guides with drawn steps under every credential field of
the source flow; from the interface packages, one loading language, one grammar for case facts
and system states, Hunts and Logs on the Console's panels, one zone spelling and seven guided
tours; and fixes from a review of a fork's `Testing` branch (a PostgreSQL overflow in the
held-back event queue, polls bounded at their start time, carve-outs muted on every read and a
feed's own rule fields in rule filters).
Compatibility changes: `PUT /api/settings` refuses the `runbooks.selection.mode` `similar`
(`422`); a source cannot hold severity values and a severity ladder maximum together
(`422 source_severity_map_invalid`); `POST /api/cases/{case_id}/runbooks` answers `409
runbook_state` with the in-trial sentence for a runbook in trial with no published version;
`POST /api/sources` answers `409 source_changed` (with an additive `removed: true`) for a save
that carries a revision of a source no longer stored, where it created the source again before;
a save that makes a source primary gives the source it replaces a new `updated_at` (answered in
an additive `demoted`), so a later save of that source carrying its earlier revision answers
`409 source_changed`, where it was accepted before; an applied threshold tuning change to a feed's
severity floor, and its rollback, give the source a new `updated_at`, and `PUT /api/settings`
gives a new `updated_at` to each stored source whose content it changes and keeps the stored one
of each source it leaves unchanged, whatever the request sends, so a later save of a source one of
these writes changed, carrying its earlier revision, answers `409 source_changed` too, where it was
accepted before; and abuse.ch lookups send nothing until the abuse.ch key is saved. No SQL
migration, no new key-value namespace, index or table; one additive property, `selection_facts`,
joins the cases mapping extension on Elasticsearch.

### Added

- **Why this runbook, and Compare methods** (Round 21, RBS). A case's Response tab says how its
  runbook was chosen: the method, the summary sentence, the exact match where there is one, how
  the runbook was attached (guiding the AI investigator, or for people only) and **Details**,
  with the Explain kit on a score. **Compare methods**, from Settings, Integrations, Runbooks,
  **How a runbook is chosen**, shows what each of four methods would choose over the cases of
  the last 30 days, at most 500 (Rules, Weighted score, Similar description and AI picks from a
  shortlist), at no cost: it never asks the AI. Rules stays the default, and **Weighted score**
  and **AI picks from a shortlist** can be chosen in its place; AI picks may ask a model on a
  close call (on any shortlist of two or more when **Ask the AI only on close calls** is turned
  off), through the one gateway on the `runbook_selection` usage surface and inside the daily AI
  budget. **Similar description** is built and shown, marked **Not available in this release**
  with its reason: on a second, independent set of test cases it chose better than Rules, but
  not by the margin set before testing (gate G10). Weighted score and AI picks pass every
  quality gate on that set because gate G1, which allows no guided pick of a misleading runbook,
  leaves out one that Rules makes too on the same case; that rule was set after the second set
  of test cases was read, against the rule that thresholds are fixed before results are seen
  (see the known limitations). Saving a different method ends the running runbook trials
  recorded under another method, which Settings lists before you confirm, and writes
  `runbook.selection_changed`; in Demo Mode a chosen method lasts for the Demo session and
  changes nothing stored. Rules chooses as 0.2.1 did, held by a golden table and a pinned digest
  of every selection output. The selection record (`runbook.selected` rows gain
  `selection_method` and `selection`, the run its `attached_reason`, the run ledger its
  selection fields) and the case's `selection_facts` (what the selection read, stored and never
  indexed) are written for every new case. New feature router `api/routes_runbook_selection.py`
  (57 in all): `GET /api/cases/{case_id}/runbooks/selection`, `POST
  /api/runbook-selection/compare` (`429 runbook_compare_busy`; `409 runbook_scope_unsupported`
  under row-level data scope) and `GET /api/runbook-selection/trials-affected` (`422
  runbook_selection_method_unavailable` for a method this release does not offer). The match
  preview takes `method` (`429 runbook_preview_busy`). Demo Mode compares on the built-in
  runbooks as they ship and says so.

- **Rule name patterns in Applies when** (Round 21, RBS). A rule that starts with `pattern:`
  matches rule names (`*` any text, `?` one character, case ignored; at most 20 a runbook) and
  counts the same as an exact rule. Runbook validation returns `warnings` that never block a
  save or a publish (a rule shared with a published runbook, an unmarked copy of a built-in),
  shown under **Worth checking**, and the backend logs at startup each Published version whose
  rule ids start with `pattern:`.

- **Runbooks in trial in Start runbook** (Round 21, RBT). A runbook whose next version is in
  trial starts its published version and says which version is in trial. People who manage or
  publish runbooks also see a runbook in trial with no published version under **In trial (not
  published yet)**, with the reason it cannot be started yet and **Open the trial**. Search also
  matches each runbook's rules and techniques. In Demo Mode the two published Demo operator
  runbooks start by hand on Demo cases. Contracts: `RunbookCandidate` gains `group: in_trial`,
  `startable`, `unavailable_reason` and `trial {version}`; `run.attached` records
  `next_version_in_trial`.

- **Vendor presets and Browse connectors** (Round 21, SRC). Add a source opens on a product
  catalogue with vendor search: sixteen presets (FortiGate, Check Point, Cisco ASA, Defender
  XDR, Entra ID, GuardDuty, CloudTrail, Google Cloud audit, Azure resource and activity logs,
  Suricata, Zeek, Windows Security on Elasticsearch, generic CEF, generic LEEF, ECS JSON on
  Kafka and a log shipper over HTTP) fill in the connector, the format, the field mapping and
  the severity, with the sender's steps, warnings, links and a synthetic sample to preview
  before saving; each card says how much it maps (**Fields mapped**, **Partly mapped** or
  **Message only**). Ten presets are held, each with its reason (Palo Alto Networks CEF among
  them). **Browse connectors** shows the catalogue and each preset's detail in Demo Mode and to
  a viewer who cannot add a source. A source started from a preset says so on its page.
  Payload receivers gain a **Records list** field (`records_path`, for CloudTrail and the Event
  Hubs streams) and push sources **severity values** (`severity_value_map`, written as the
  stored scores so each vendor level reads as the band of its own name). Contracts:
  `ConnectorManifest.presets`; a source created from a preset stores `preset_id` (`422
  source_preset_unknown`, `422 source_records_path_invalid`, `422
  source_severity_map_invalid`).

- **Category marks** (Round 21, SRC). Ten category marks (firewall, endpoint, identity and
  sign-in, cloud audit, threat finding, network detection, network monitoring, operating system
  events, standard log format, log pipeline), drawn for this product, with a trademark notice
  and a seven point logo policy in the design system guide. No vendor logo ships.

- **Where do I find this?** (Round 21, KGD). Key guides under the key and address fields of a
  new source, on the enrichment panels, in Settings, Secret keys, in the setup wizard's AI step
  and on the Teams channel: numbered steps, drawings of where things are on the vendor's screen
  (never vendor screenshots), this Console's own pictures, official links and the date each
  guide was checked. Twelve guides ship (two more, OpenSearch and Wazuh, wait for a read path),
  with **Generate a token** for webhook and HEC sources and **How to connect** where no guide
  exists. Two generated Help Center pages, **Where to find source keys** and **Where to find
  other keys**, and the support matrix links each connector's guide. Contracts:
  `AuthField.generate`, `ConnectorManifest.read_support`.

- **Guided tours** (Round 21, TOUR). Seven short tours of the Console (Get to know the Console,
  Triage a case, Ask the assistant, Search logs, Connect and test a source, Work with runbooks,
  Hunts and the daily review), started from the Help Center's tours panel, search, page help,
  Case Manager, the chat prompt library or What's new. Each new account is offered the Console
  tour once; **Offer guided tours** in Settings, Account, Appearance turns the offer off. Tours
  never block the page and work with the keyboard and on a phone. Contracts: three
  `UserPrefs.misc` keys (`tours_seen`, audited; `tours_offer`, stamped on every new account and
  on the first setup completion; `tours_auto`), the optional `tour` field of a release notes
  highlight (a tour id; not with `open`), and the gate renamed `OnboardingGate`.

- **Steadier collection** (Round 21, FIX). Test connection's **Future-dated events** check
  (C24) counts the events polling holds back until their time; **Freshness** (C8) reads the
  newest event dated at or before now; a source page's feeds show what polling holds back.
  Health notes background steps that failed and were skipped (`steps_skipped`, the 46th check, a
  note that never changes the verdict). Contracts: C24, the source insights keys `held_back` and
  `cursor_ahead_seconds`, `engine/fail_open.py`.

### Changed

- **Version 0.2.2, documentation line 0.2** (Round 21). A Testing candidate for the second 0.2
  patch, with its release page ([Agentic SOC 0.2.2](docs/releases/0.2.2.md)) and its What's
  new notes: one update, `0.2.2.2026-12-r21`, undated until the release is cut, with light and
  dark screenshots of the 0.2.2 Console taken from the seeded Demo.

- **One loading language** (Round 21, UIL). A page that is loading draws its own outline at
  once, with one turning ring in the place you are waiting for. The ring waits a fifth of a
  second before it shows, so a quick page never flashes a spinner; each wait says what it is
  loading once, and the page lands without moving. Refresh buttons turn only when you press
  them, a reload you did not press shows a slim bar, and every spinner is the same ring at the
  same speed. The setup wizard's Add a source step no longer calls itself the source editor.
  Contracts: `LoadingState` gains `presence`, `reveal` and `startedAt`, and its status (the ring
  and its words) is an element inside the loader's box; `LoadingGlyph` gains `xs`;
  `LoadingShape` loses `page`; `KpiTile` and `KpiStrip` gain `loading` and `KpiTile`'s `value`
  is optional; `DataTable` gains `loadingPage` and `loadingPrimary` and draws its first load
  from its own columns; `PageSkeleton` takes `page`; new `RegionLoadingState`, `useLoadingTurn`
  and `PageBodyFrame`; `DelayedLoadingState` is a CSS reveal; `Stagger` is removed; four new
  grammar guard rules.

- **Case facts as words** (Round 21, UIG1). The outcome, the risk with its band and the AI
  verdict read as a glyph and words on Cases, Standup, Case Manager, the Overview's latest
  cases, the dashboards, the case hover card and Entity investigation; chips are kept for labels
  and tags. In the Case Manager queue the coloured bar at a row's edge marks only a Critical or
  High case that nobody has responded to yet, and the queue footer counts those cases. Jobs,
  Auto-tuning, Approvals and Inbox show states as a dot and words, and scheduler workers use the
  Health page's words.

- **Panels, headers and one zone spelling** (Round 21, UIG2). Hunts and the Logs explorer sit on
  the Console's panels; a lead's actions are a grade rail, **Promote** and one menu; Logs shows
  source names whole where they fit. Page headers follow one rule for actions (one primary
  action, one button or menu for the rest, labelled **Shortcuts** on Logs and Audit); the
  auto-refresh control reads **Live off**. Every time names its zone one way: a zero offset is
  always "UTC", and Health says when it last checked as "Checked 18:50:13 UTC". On a phone the
  figure strips show four figures until you ask for all, and the version badge's name includes
  its channel. In Settings, **Ask about this** and the save bar share one right edge. The
  Baseline policy uses the page's width, Entity investigation drops its idle steps panel, and
  Personas, Models and Knowledge's empty lists are calmer. Contracts: `PageHeader` `menu`,
  `KpiStrip` `phoneCollapse`, `TimeText` `stamp`, `formatStamp` and `stampIsClock` in
  `@/lib/time`, `offsetLabel(0)` is `UTC`.

- **Ten source marks redrawn** (Round 21, SRC). The Elasticsearch, Splunk, Microsoft Sentinel,
  CrowdStrike, SentinelOne, Microsoft Defender, Wazuh, Kafka, RabbitMQ and Redis Streams marks
  are category and transport drawings under their existing ids, with no vendor artwork.

- **Suggest a runbook reads a shortlist** (Round 21, RBS). The AI suggestion chooses among the
  eight published runbooks that fit the case best, ranked by code, instead of the first 40 by
  title, so a large library suggests the right one.

- **Start runbook selects less for you** (Round 21, RBT). It no longer selects a runbook once
  one is on the case, and never leaves the fallback selected beside an AI suggestion. The rule
  editor says when a rule's runbook is in trial with no published version, so the rule is
  skipped until a version is published or another runbook is chosen.

- **abuse.ch needs a key** (Round 21, KGD). URLhaus, ThreatFox and MalwareBazaar show **Needs
  key** and send nothing until the free abuse.ch Auth-Key is saved; one key serves all three,
  and **Try a lookup** says when abuse.ch did not answer (`no_answer`).

- **Teams Workflows** (Round 21, KGD). A new Teams channel sends an Adaptive Card to a Workflows
  webhook, and the card shows a **Message format** choice; a channel saved before keeps the
  older message card until its format is changed (`payload_format`).

- **Connector setup text** (Round 21, KGD, SRC, integration ruling I77). Field help is a line
  under the field with **Learn more** and **Show an example**, never a popover; setup steps are
  plain numbered steps; the Elasticsearch key request is one request named `agentic-soc-read`
  that names the source's own index patterns; OpenSearch and Wazuh say on the form and in the
  catalogue that this backend cannot read them yet, and their connector descriptions (in Browse
  connectors and `GET /api/connectors`) and the OpenSearch index pattern help say so too, where
  they described a read; the source page header and its About panel follow the panel grammar,
  and chart times name their zone once.

- **Pushed records without a readable time** (Round 21, SRC) take the time in the message, the
  queue's time or the time they arrive, in that order; syslog **Message format** offers CEF,
  LEEF and key=value.

### Fixed

- **Fork review fixes** (Round 21, FIX; the PostgreSQL integer overflow in the event-born
  deferred drain was first reported in the Journal of the Nexus6926/Kavach-AgenticSOC fork).
  - On PostgreSQL, event investigations held back for budget room start again: the queue read
    no longer overflows a 32-bit integer.
  - A sender whose clock runs ahead no longer moves a feed's read position into the future and
    makes later events skip: each poll reads up to this server's present time, and such events
    wait for their time.
  - Logs, chat and investigation reads leave out ignored feeds natively, so a page is never
    emptied by muted events.
  - A rule filter matches a feed's own rule field on that feed's indices, and every reader that
    checks a rule read again reads the same fields.
  - The update supervisor no longer prints a traceback when the backend hangs up.

- **Severity on push sources** (Round 21, SRC and the integration rulings I1, I11, I12, I33).
  A severity ladder maximum on a push source was applied twice, so its events read Critical; it
  is applied once. The four preset severity value maps read each vendor level as the band of its
  own name (a vendor Medium reads Medium and does not fire the default routing severity signal),
  and the parse preview shows that band. A source cannot hold severity values and a ladder
  maximum together: create, update, `PUT /api/settings` and the parse preview answer `422
  source_severity_map_invalid`, and the Configuration tab disables the ladder field beside
  severity values. A source an earlier build saved with both reads by its severity values and
  ignores its ladder maximum wherever a level is read, and the Severity section says so and
  offers **Clear**; nothing rewrites the stored pair. A severity value too large for a number
  answers `422`, never `500`.

- **The source page's saves** (Round 21, integration rulings I19, I20, I30, I31, I34, I41, I47 to
  I50, I56, I63 to I65, I72, I79, I80, I89, I94, I97, I100, I102; Round 19 behaviour). Straight
  after a save the page reads the source the save returned, so **Unsaved changes**, the leave guard
  and the next save read it too, and the Sources list shows the saved source before its reload
  lands. A Configuration save sends the revision its draft started from, so a change someone else
  saved meanwhile is refused with the existing alert instead of being overwritten; **Turn on**,
  **Turn off** and **Make primary** send the revision the page reads, carry their change into an
  edited draft, and a refusal saves nothing, says so and reloads. The Sources list's **Enabled**
  switches, **Make primary** from a row and the bulk **Turn on** and **Turn off**, and the setup
  wizard's **Make primary**, send the revision of each source as the list read it and are refused
  the same way: nothing is saved for that source, a toast names it ("Someone changed this source
  after the list loaded, so nothing was saved") and the list reloads, and a bulk action counts those
  refusals apart from its failures and names one. **Make primary** gives the source it replaces a
  new revision, so a list or page save built on the reading from before someone else's Make primary
  is refused too, and no longer makes the old source primary again; the save's answer lists the
  sources it replaced with their new revisions (an additive `demoted`), so the Sources list takes
  them at once from its own saves, the source page's and its Add a source flow's, the setup wizard
  holds **Edit** until its own list read lands, and the viewer's own next save of the replaced
  source is accepted. A save that sends a revision for a source someone else removed is refused
  (`409 source_changed` with an additive `removed: true`) and never creates it again, and every
  refusal notice says the source was removed; a save without a revision still creates a source. The
  list puts each of its own saves into the list, so **Make primary** confirmed after the row's own
  switch has saved is accepted, even from a dialog opened before. The Add a source flow's **Save
  mappings** sends the revision its own save returned, so a change someone else saved meanwhile is
  refused with the flow's alert, which comes into view and takes focus. On the Sources list, the row
  menu's **Make primary** is held while that row saves, a **Make primary** confirmed while the row's
  save is in flight waits for it and is built on what it saved, and every save from the list, a bulk
  action's among them, is built on the row as the viewer's own earlier saves left it, so neither the
  row's own save nor its Make primary is refused as someone else's change. A **Make primary** also
  waits for a save in flight of the primary source it replaces (that source's switch or a bulk
  action) and for another **Make primary** still saving, and is built on what they saved, so neither
  save is refused; if such a save fails, its own notice says so and the row is still made primary. A
  bulk action waits for the list's saves in flight right before it saves each source, and for any
  that start while it waits, so a **Make primary** confirmed on a row it is about to save is not
  refused either. A row's **Enabled** switch and **Make primary** stay off while any action of that
  row is saving (its switch, its **Make primary** or its removal), so one row's action finishing no
  longer turns back on the controls of another row still saving, and a **Make primary** keeps them
  off on the primary source it replaces (or on the one a **Make primary** it waited for made
  primary) from the moment it is confirmed until its save lands, so neither is sent on the list's
  reading from before. The setup wizard's Data sources step runs one **Make primary** at a time
  while the wizard stays open, also when the viewer leaves the step and comes back: while one saves,
  every row's **Make primary** is off, as every row's **Edit** already was, the saving row's
  **Remove** keeps waiting until it settles, and so do the wizard's **Close**, **Apply changes**,
  **Launch Agentic SOC** and the **Try again** of a setup that could not complete, so a second click
  no longer sends a save on the revision the first is replacing and no longer gets the notice that
  blames someone else. The wizard's **Make primary** in turn waits while the wizard changes step,
  completes setup or closes. **Make primary** is no longer offered on the Sources list, on a
  source's page or in the setup wizard for a push receiver stored with ingest mode pull whose
  connector lists its ingest modes (every built-in one does), which the server never makes primary;
  a plugin receiver whose manifest lists none still is, and choosing it shows the notice that only a
  pull source can be the primary source. An applied threshold tuning change to a feed's severity
  floor, and its rollback, give the source a new revision, so a list or page save built on the
  reading from before is refused and no longer writes the old floor back. `PUT /api/settings` gives
  a new revision to each source whose content it changes and keeps the stored one of each source it
  leaves unchanged, so a later save built on the reading from before a settings change is refused
  too. The setup wizard's Add a source flow also takes the replaced sources from its save's answer,
  a safeguard, since it makes a new source primary only when no source is listed. The saved toast
  names the source by its saved name, and toasts and the tour offer no longer cover the save bar. A
  parse preview by source id whose draft changes the type reads the draft's type.

- **Receiver self check and live updates** (Round 21, integration rulings I66 and I67). Test
  connection's self check of a UDP syslog receiver (R4) looks for its own test message once more
  after its one second wait, so a pause of the backend after the send no longer reports a message
  that arrived as lost; with nothing listening it still fails after one second. On Python 3.11,
  which the images run, a live update stream (`GET /api/events`) cancelled on the same pass as a
  frame or a heartbeat now ends, where its subscriber could go on sending heartbeats; frames,
  their ids and heartbeats are unchanged.

- **Memory after Demo Mode** (Round 21, integration ruling I73). Turning Demo Mode off or
  resetting it lets the Demo's key-value store go: the registries behind the chat feedback, chat
  suggestion, hunt and source test stores no longer keep every key-value store they have served,
  the Demo's among them, in memory for as long as the backend runs, where each Demo start left one
  more. A Demo task still running when Demo Mode is turned off can hold the store for a moment.

- **Push normalisation in one pass** (Round 21, integration ruling I2). Each pushed record
  becomes its event in one pass, so a large webhook, HEC or object store payload no longer holds
  every event of the payload at once (a 10,000 record payload took about 0.42 s where it took
  0.8 s).

- **Smaller fixes** (Round 21, the package reviews and integration rulings I3 to I6, I24, I26).
  C24 counts what polling holds back, under the poll's own rule; the open row of the Case
  Manager queue keeps its edge in forced colours; a source page opened by its address is one
  wait with one ring; the top bar's job progress bars are named and its popover has a heading; a
  cached index list fetched in the millisecond a later read's window ends is read again; a
  background runbook lookup stranded on a closed event loop is no longer waited for; S3
  notification keys with spaces or special characters are read; a settings write that changes a
  source reaches its running receiver without a restart; the Test panel's bar no longer covers a
  focused row, and **Re-run this check** keeps focus.

- **Documentation and messages** (Round 21, integration rulings I54, I83, I90, I95, I98). Freshness
  (C8) names **Future-dated events** as a check. Two key guides open on one page name their picture
  regions after their own guides. The Help Center says, for each feed, that the Future-dated events
  check counts the same events as the source page's held-back count, and that on a data stream two
  feeds read the page's total can be higher than the check's; the compatibility page says three pull
  connectors are registered and only Elasticsearch is read, and counts 38 enrichment providers; the
  README's first stage says the same of the pull connectors; the upgrade page's promotion steps, the
  install guide and the README name 0.2.2 where they mean this source, with Path D's Console excerpt
  matching the Compose file. The Help Center's enrichment page lists the 38 providers the registry
  holds by name, with the six keyless ones on by default and the four keyless ones off until they
  are turned on, and the deployment guide's enrichment bullet gives the same count, names the same
  keyless providers, points to the Help Center's key guides only for the two keys they cover
  (abuse.ch and GreyNoise) and to each provider's sheet in Settings → Integrations → Enrichment for
  the steps to get its key; the environment guide's Round 3 enrichment row says that round added 17
  of the 38 and names the three keyless ones it added.

### Removed

- **The unused webhook URL path field** (Round 21, KGD), and the HEC connector's claim that
  stock HEC senders work unchanged: it names its real address and the `Splunk` header.

- **Retired Console pieces** (Round 21, UIL): `useDelayedFlag`, `SkeletonCard` and `Stagger`.

### Upgrade notes

- **Runbook selection** (Round 21, RBS). The new `runbooks.selection` block (`mode` `rules` by
  default, `scored` or `ai_shortlist`; `min_score` 0.40, `similar_min_score` 2.5,
  `similar_margin` 0.40, `ai_close_calls_only` true, `ai_shortlist_size` 3,
  `use_source_techniques` true) is repaired on load, so a stored `similar` reads `rules`, and
  `PUT /api/settings` answers `422` for it. Rules chooses as 0.2.1 did; Weighted score and AI
  picks from a shortlist apply only once an administrator chooses one, and the quality rule that
  lets those two be chosen, which leaves out a misleading pick Rules makes too, was set after
  the second set of test cases was read. A stored runbook rule id that starts with `pattern:`
  now matches rule names by it. A case created before the upgrade has no selection facts, so
  Compare reads "not recorded" for it. A saved change of method writes the audit action
  `runbook.selection_changed` and ends the running runbook trials recorded under another method,
  and an AI picks model call is ledgered on the `runbook_selection` usage surface, inside the
  daily AI budget.

- **Sources** (Round 21, SRC, KGD, FIX). abuse.ch lookups send nothing until the abuse.ch key is
  saved (in any of the three panels or as `TLSOC_ABUSECH_AUTH_KEY`). Each Elasticsearch poll
  reads up to this server's present time, so keep its clock synchronised; a read position an
  earlier version moved ahead is not rewound. A push source's ladder maximum is applied once. A
  Teams channel saved before keeps its older message card until its format is changed. Pushed
  records without a readable time are dated, so rule clusters of such records that shared one
  bucket at epoch 0 start new cases after the upgrade.

- **Storage** (Round 21). No new key-value namespace, index or table and no SQL migration. On
  Elasticsearch the existing additive cases mapping extension adds `selection_facts` (an object
  stored and never indexed; left out of a case when the mapping cannot be proven to hold it);
  `deploy/mappings/tlsoc-agent-cases.template.json` matches. A property that exists is never
  changed. The rollback lane boots the pinned `v0.2.0` on data this build wrote and passes both
  scenarios: its full save of a case drops the selection facts, which then read not recorded,
  and it keeps the `runbooks.selection` block, a `pattern:` rule (compared there as a literal)
  and a Teams channel's `payload_format`. See [Upgrade operations](docs/operations/upgrades.md).

## [0.2.2] - 2026-12-25

Testing candidate for the second 0.2 patch, not yet tagged. The frozen release preparation
moves the `[Unreleased]` notes here and sets the tag date.

## [0.2.1] - 2027-01-01

The first patch of the 0.2 line, carrying Rounds 17 to 20 as built on `Testing` after the
`v0.2.0` tag. It brings, from Round 20, investigations that can read every log source (opt-in,
`investigator_logs.mode` `v2`; `v1`, the original access, stays the default) with an audit row
written before every agent log read and one read limit per source, alerts, event logs and
undeclared records told apart everywhere chat and the investigator look, threat hunting in chat
and a daily event review at 06:00 (off by default) with the Hunts page, a rebuilt chat page and
a Health page in Settings; from Round 19, event logs beside alerts sent to an investigation on a
signal, with Event activity in Case Manager and an events share of the AI budget, a Logs
explorer with one query language, a page and a fuller Test connection for each source with
every saved key bound to its own address, runbook trial telemetry, Move back to trial and a
Performance view; from Round 18, chat log querying on Elasticsearch with View event and a
visual case Summary; and from Round 17, runbook trials, the case Summary, larger runbook fields
and the restored sign-in page with an Enter your code step. Compatibility changes: a source key
is sent only to the address it was saved for (`422 source_key_required`, `422
source_secret_in_settings`, `422 deployment_key_required`); `PUT /api/settings` answers `409
hunting_moved` for the daily event review's plan, which `PUT /api/hunts/schedule` edits;
`POST /api/jobs` refuses the `hunt_run` kind (`422 hunt_run_not_submittable`); `POST
/api/auth/reauth` needs the code of an account with two-factor sign-in; `POST
/api/connectors/test` is deprecated; event clusters from a feed declared as Events go to an
investigation on a signal unless `events_routing.mode` is `volume`; and three key-value
namespaces are added (`runbook_trials`, `source_tests`, `hunts`) beside additive cases and
config mapping fields on Elasticsearch, with no SQL migration and no new index or table.
Upgrade from 0.2.0: a deployment bootstrapped on 0.2.0 updates from the Console's **Update
v0.2.1**, and one still on v0.1.1 bootstraps once from the exact `v0.2.1` tag with
`AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in `.env`; after it, run **Test
now** on each source. Rollback boundary: the N to N-1 rollback lane pins `v0.2.0` with its
forward contract and passes both scenarios on PostgreSQL 16, which proves that 0.2.0 boots on
0.2.1's data, keeps preference keys it does not model and reads back the stored Test connection
and daily event review documents unchanged, while its full save of a case drops the Event
activity fields (`member_count` then reads the retained list); from 0.2.0's code, not the
lane, such a save also loses the findings' evidence references. The image-level rehearsal on a
Docker host is maintainer action M5. Updater protocol 1, signed-plan schema 1, state schema 1
and the frozen Compose base are unchanged; the updater's own version moves to 0.2.1, so the
Console update replaces the installed supervisor.

### Added

- **Investigations can read your log sources** (Round 20, LOGS; off by default). **Settings →
  Advanced → Investigator log access** chooses how the automatic investigator reads logs:
  `investigator_logs.mode` `v1`, the default, is the original access (`es_query` on the case's
  own source over the last 24 hours), and `v2` reads every log source you can browse, the
  case's own first, with the chat lookups `investigate_entity`, `log_stats`, `search_logs`,
  `log_fields`, `surrounding_events` and `es_query` narrowed to event ids. Before its first step
  code makes an **opening read** of the case's entity, host and user (at most half of the read
  cap); every read starts from the case window (one hour before the case's first event to 15
  minutes after its last) and widens to 24 hours, 7 days or 30 days only with a written reason,
  never past `investigator_logs.max_window` (30 days). One investigation makes at most
  `caps.max_log_reads_per_investigation` source reads (12, 1 to 100) and has its own caps
  (`max_tool_calls` 8, `max_tokens` 120,000, `timeout_seconds` 300); at most five sample rows
  of a read reach the model, fenced, with the record kind of each. A finding cites events by
  reference (a case member, a sample row such as `R2.3`, or a whole read), and code keeps only
  references to events the investigation saw: the rest are removed and counted, and when
  removed citations are at least as many as the kept ones the verdict goes to a person with
  confidence 0 (the investigator's own fail-safe; `decide()` still makes the close or escalate
  decision). `enrich_counterparts` (off) sends up to 3 addresses an investigation to your
  enrichment providers. In Demo Mode investigations always read all sources. The setting is
  repaired on load and refused with 422 when a write is out of range. See
  [What the investigator reads](docs/analyst/investigation.md#what-the-investigator-reads).

- **Compare before you switch** (Round 20, LOGS). **Compare with your analysts'
  classifications** runs a separate investigation that reads all sources beside the original
  access on sampled new cases (100 classified pairs and 14 days by default, at most 20 cases a
  day), on the runbook trial machinery, inside the daily AI budget on the `runbook_trial`
  usage surface, and compares both with how your analysts classify the cases: **Reading all
  sources ahead**, **No clear difference**, **Reading all sources behind** or **Not enough
  evidence yet**, with a People column that is a comparison, not a cause. It needs runbook
  trials on, never runs in Demo Mode or under row-level data scope, never writes the live case
  and ends by itself when investigations start reading all sources. New routes `GET
  /api/investigator-logs/comparison` (`settings:read` and `cases:read`; costs need `cost:view`)
  and `POST /api/investigator-logs/comparison/start` and `/stop` (`settings:manage`), in the new
  feature router `api/routes_investigator_logs.py`; new audit actions
  `investigator_logs.comparison_started` and `investigator_logs.comparison_stopped` with their
  `_failed` rows.

- **What the investigator read** (Round 20, LOGS). The case's **AI investigation** tab lists
  every log read of a run under **What the investigator read**: its id (`R1`, `R2`), what it did,
  the entity, the source, the kinds asked for, the window, the result and the counts by kind,
  with **Cited**, **Open in Logs**, **Query** and **View events**, an **Investigation run**
  picker and one keyboard grid. A finding names the events it cites by source ("Events: 3 on
  Corporate Elastic, 1 on Firewall") as chips that open the event sheet, and each cited read's
  query. New `GET /api/cases/{case_id}/investigation-reads?run_id=` (`cases:read`; queries, Logs
  links and event references need `sources:read`), read from the case's audit rows and never
  audited itself. Evidence items add `event_refs`, `read_refs` and `queries`. A case
  investigated before this release lists its event lookups with their recorded counts, as
  lower bounds.

- **Every agent log read is audited before it is sent, and one limit per source** (Round 20,
  LOGS). Chat, investigations (the original access included), the daily event review and trial
  investigations write each read's `ES_QUERY` audit row before the read leaves Agentic SOC and
  an outcome after it. They share one read limit per source,
  `caps.max_log_reads_per_minute_per_source` (120 a minute, 10 to 6,000), that keeps chat ahead
  of investigations, the review and trial investigations, in that order; a read over it is not
  sent and reports "Not read: the source is busy." The limit is counted in each backend process
  (`engine/source_read_limiter.py`), and the Health page shows each source's reads granted,
  waited and refused.

- **Alerts, event logs and undeclared records** (Round 20, LOGS, CHATUI and the integration).
  Every log row and count that chat, investigations, hunts and the Logs page read carries its
  record kind from its feed's declared role: `alert`, `event` or `undeclared` (a feed that
  declares no role), and an undeclared record is never called an alert or an event
  (`engine/record_kind.py`; records on data streams are matched to their feed by stream name).
  `search_logs`, `log_stats` and `investigate_entity` take a `record_kind` filter, and
  `log_stats` groups by it ("Records by kind"). The Logs page offers a **Kind** column under
  **Columns**, the event sheet a kind line ("Event, ECS event logs feed"), and one glyph per kind across the Console
  (Alert, Event, Undeclared; `webui/src/lib/record-kind.ts`). Chat tables of log records show
  the kind with its glyph, **Rows shown** to narrow a table to one kind, a **Records by kind**
  panel with the exact split, and a list that leads with the kind on a phone. A count over more
  than one kind reads "records"; "alerts" or "events" only when every record counted is of that
  kind. An answer or an investigation read filtered to alerts offers **Open in Logs** with the
  alerts role (the new `logRole` link key, `@role:alerts` in the query language, which never
  includes undeclared records), unless it read a push source's in-memory events or, on the AI
  investigation tab, was recorded without a stored query; an event or undeclared filter keeps
  **Copy query**, and so does a read with a `where` condition. The Logs volume chart splits by
  **Kind** (Alerts, Events, Undeclared); under that split the chart reads **Records over time**
  and the status line counts records, and its legend leaves out a kind with no records in range.
  Log rows of `/api/logs`, a case's events and `GET /api/logs/event` add `rule_name`.

- **The daily event review** (Round 20, HUNT; off by default). Every morning at 06:00 in the
  review's time zone (the SLA policy's by default), one background run (`hunt_run`, a new job
  kind submitted only by the schedule and `POST /api/hunts/runs`) reads the previous day's event
  logs, not the alerts, on the Elasticsearch and push sources you choose, finds leads by code
  (an indicator sweep, first-seen pairs, rare values, a seeded random sample and two library
  hunts) and writes a report with the exact query of each method, an Inbox notice and a Standup
  line. A SOC manager turns it on from the Hunts page after a passing source test and becomes its
  owner; the plan (`Preferences.hunting`: schedule, sources, read and time limits, lead caps,
  methods, lead triage, watchlist, spend, suppression days) is repaired on load and edited only
  through `PUT /api/hunts/schedule` (`PUT /api/settings` answers `409 hunting_moved`). A run
  reads at most `max_reads_per_run` (60) in `max_minutes_per_run` (30), each read audited before
  it is sent. Reports, leads, the schedule, metrics months and suppressions live in the new
  key-value namespace `hunts`. See [Daily event review](docs/analyst/daily-event-review.md).

- **The Hunts page** (Round 20, HUNT). **Triage → Workspace → Hunts** (`hunts:read`): the
  reports by reviewed date with each method's outcome and query, leads with a score you can
  explain and their events read when you ask, grades (Useful, Benign, Not enough information;
  keys 1, 2 and 3 in the Leads table), **Promote** to a case held for a person, **Investigate**,
  **Mark benign** for a number of days, the schedule with the expected reads and the hunt
  library, and metrics over 90 days with lead precision and its Wilson interval from 30 graded
  sample leads. The enable dialog shows the plan, each source's readiness and **Run once now**.
  New permission `hunts` (`read`, `run`, `manage`), 21 routes under `/api/hunts`
  (`api/routes_hunts.py`), the realtime topic `hunts`, and the audit actions `hunt.*` (the
  schedule, runs, reports, leads and suppressions) with the service actor
  `daily_event_review`.

- **Lead triage by the investigator** (Round 20, HUNT; off by default). The top leads of a run
  (3 by default) each get a short investigation in lead mode that writes a note on the lead,
  inside the run's read limit, its own spend limits and the AI budget; it never opens or decides
  a case (`engine/hunt_triage.py`).

- **The daily event review in the rest of the Console** (Round 20, HUNT). A Daily event review
  group in **Settings → Automation**; an Inbox category and a Notifications trigger **Daily
  event review finished** (`NotificationTriggers.on_daily_review`) with a sixth built-in
  template, `daily_review`: the trigger is off by default, and so is the Inbox category for other
  readers, while the review's owner (for a scheduled run) and whoever starts a run get its Inbox
  notice unless they turn the category off; a Daily event review row on the Jobs page that opens
  its report; a Standup line with **Open the report**; the Health page's daily event review row,
  which opens Hunts; an audit record about a hunt opens the Hunts page; and chat suggests "Walk
  me through this morning's daily event review" when a review finished in the last 36 hours with
  a lead.

- **Threat hunting in chat** (Round 20, HUNT). Four read-only lookups whose queries code builds:
  `hunt_analyze` (`distinct`, `sequence`, `first_seen`, `rare` and `sample` over your event logs,
  with conditions in the Logs query language), `run_hunt` and `hunt_library` (six built-in hunts,
  with the ES|QL of each for copy), and `hunt_reports` (the daily event review's reports and
  leads, from Agentic SOC's own store; `hunts:read`). A hunt answer opens with its outcome,
  marked as the assistant's reading and checked against the hunt's own; every hunt says whether
  it read alerts, events or undeclared records, and "no candidates" is never "no threat". The
  prompt library gains six hunt promptbooks, and `search_logs` and `log_stats` take a `where`
  condition for one Elasticsearch source. See [Threat hunting](docs/analyst/threat-hunting.md).

- **Hunt use cases and an evaluation gate** (Round 20, HUNT). 18 hunt use cases
  (`backend/app/hunts/usecases/`, 9 tested in the gate and 9 drafts) with a generated Help
  Center page (`scripts/build_hunt_usecases.py --check`), an evaluation corpus with canary
  storylines, and a new CI lane, **Hunt evaluation gate** (the tool gate, the scripted planner,
  50 canary seeds, the scenario contract and the investigator's corpus lane), in the fail-closed
  `CI passed` aggregate. `scripts/probe_hunt_sampling.py` checks the review's sampling reads
  against a real cluster, read only.

- **A Health page in Settings** (Round 20, HEALTH). **Settings → Organization → Health**, first
  in Organization (`settings:read`): a Healthy, Degraded or Unhealthy verdict with its reasons and
  since when, a state for each part, then the server (with the API it serves), state store, log
  sources, AI and models, background work (with notification delivery), live updates, caches and
  audit trail, with one hour and 24 hour trends, from a 45-check catalogue
  (`engine/runtime_health.py`, `engine/health_assess.py`). Every figure explains itself: hover or
  select the verdict, a part's state word or a figure for its window, its threshold and its
  rounding. New `GET /api/health/runtime?history=none|hour|day` and `GET
  /api/health/runtime/support` (`settings:read`; each group, field and check also needs its own
  grant) in the new feature router `api/routes_health.py`. **Copy diagnostics** gives support a
  secret-free JSON summary with no keys, addresses or names and is recorded as **Health
  diagnostics copied** (`health.support_copied`, one row per person every ten minutes). Reading
  the page writes nothing and calls no network. See
  [The Health page](docs/operations/health-backup.md#the-health-page).

- **Documentation screenshots from one pipeline** (Round 20, REL; development only, never
  shipped). `scripts/screenshots/` retakes the README, INSTALL, Help Center and What's new
  screenshots from a fresh install (a read-only Elasticsearch stand-in over TLS) and from the
  seeded Demo, with a privacy scan of everything a capture shows, a canvas rule, a callout fit
  check, focused What's new crops and WebP files under 250,000 bytes;
  `backend/tests/test_round20_rel_screenshots.py` checks the manifest and every reference. See
  [Documentation screenshots](docs/development/screenshots.md).

- **The Logs explorer and its query language** (Round 19, EVT). **Triage → Logs** searches
  every enabled source that can be browsed with one query language close to KQL
  (`field:value`, quoted phrases, value lists, `AND`, `OR`, `NOT`, comparisons, ranges,
  patterns, `field:*` and free text, plus the keywords `@source`, `@feed`, `@role`, `@level`,
  `@rule` and the entity keywords `@ip`, `@user`, `@host`, `@domain`, `@hash` and `@url`). The
  grammar is one pure module, `connectors/filter_grammar.py` (ROADMAP HUNT-04, built here for
  Logs and kept for hunting): it parses with positions, checks each field against the
  source's field capabilities, binds every value (never concatenated) and compiles to the
  Query DSL on Elasticsearch (the OpenSearch and Wazuh connectors share it, but this backend
  cannot read them yet), and to a Python match for the push
  rings and the Demo simulators. One value-to-text rule (`webui/src/lib/query-text.ts`, held
  to the golden table `query-text.contract.json` by pytest and Vitest) writes every filter a
  person adds from a row, a field or the sheet. The page has a query bar that underlines a
  problem as you type (a 300 ms parse) with suggestions and a cheat sheet, field and value
  autocomplete, a source strip with **Queries sent** (each source's KQL and Query DSL), a
  status line with Explain, a volume chart split by Level, Role or Source with click, drag
  and keyboard zoom, a field sidebar with shares, top values and distinct counts, an entity
  band with **Matched as**, **Live** every 5 seconds (it pauses while a row has focus and
  counts the events waiting), keyboard shortcuts (`/`, `g`, `j`, `k`, Enter or `o`, `[` and
  `]`, Shift+L and a `?` list) and a list layout on a phone. It reads at most 90 days and 2,000 rows a query,
  200 rows at a time (**Load 200 more**), and keeps its query, window, view and open event
  in the address; Round 14 and Round 18 links are rewritten once into the query language.
  Seven new routes under `/api/logs/explore` (`sources:read`): `POST parse`, `search`,
  `histogram`, `fields` and `values`, and `GET catalog` and `context`
  (`api/routes_logs_explore.py`, engine `engine/log_explore.py`), with a signed cursor, a
  newer search on the same page superseding the one in flight (`409 logs_superseded`) and
  at most 12 calls in flight per viewer and 32 per process (`429 logs_busy`). Every search,
  chart, field and value read writes one coalesced `logs.searched` audit row per viewer,
  query and set of sources every ten minutes (new audit target type `logs`), and
  Surrounding events writes `logs.event_viewed` instead; nothing reaches a model. See
  [Logs and search](docs/analyst/logs-search.md).

- **One event table and one event sheet** (Round 19, EVT). `EventTable`
  (`webui/src/soc/components/logs/`) draws the events of Logs, of case Evidence and of a
  source's **Events** tab, and `EventSheet` opens an event from those and from the chat
  answers. The table has a column registry and a **Columns** menu
  that follows you to other devices, day rows, fixed-height rows windowed above 400 rows,
  one tab stop with roving keys, and a level badge (`LogLevelBadge`, drawn with
  `SeverityWord`). The sheet reads an event as a table of fields or as JSON, filters from any
  field through the one value-to-text rule, steps through rows with **Previous** and
  **Next** while the current event stays on screen, dimmed, and shows **Surrounding
  events** by source, host or user (opened in place where there is no list behind it). Log
  rows carry `role` and `feed_id` and, on a case's events and `GET /api/logs/event`, the level
  on the source's own severity scale; Logs rows (and so a source's Events tab) also carry
  `rule_kind`, so there an events row's `event.module` reads as **Module**, not as a rule,
  and `rule_id`, the rule identity cases are counted by when it differs from the rule name
  shown (case Evidence rows carry no `rule_kind` and still show a module as the rule). A
  case's **Evidence** adds **Search in Logs**
  beside its primary entity (the last 7 days with every event that holds the value in any role, for a
  holder of `sources:read`).

- **A Demo events corpus** (Round 19, EVT). The Demo's **Elasticsearch (ECS logs)** source
  now holds about 5,000 synthetic ECS documents over 14 days (`engine/demo_event_logs.py`,
  deterministic for a seed and a start time and static once built; 5,059 for the default seed
  at the tests' fixed start time, since the count follows the start time) with five
  storylines, every 5-minute slot of the last 24 hours holding at least one event, in two
  declared feeds: the 42 detections in `logs-demo-ecs-alerts-*` (the 37 of Round 18, ids and
  content unchanged, and 5 new) and the event logs. `@timestamp` is typed as a date and the
  client knows its date fields, so Test connection runs its data checks in Demo Mode. It is
  still never polled; the three seeded **Event activity** cases are built from its declared
  event records. `scripts/probe_log_explore.py` is a read-only operator check of a real data
  view that prints no document value.

- **Event clusters go to an investigation on a signal** (Round 19, EVR). A cluster from a
  feed declared as **Events** now reaches a paid investigation only when one of six signals
  fires (`engine/events_routing.py`): a rule on the auto-forward allowlist, a detection rule
  mapped to ATT&CK or a bundled ModSecurity detection, a high or critical event on the
  source's own scale, a known bad address in the reputation cache (read only, never a new
  provider call), a warm baseline anomaly for the hour of the week, or a busy critical asset
  with a sign beyond volume. Volume alone never starts one. A cluster no signal sent stays a
  candidate case (never dropped, #4) and waits as **Event activity**: open, outside Active,
  the SLA tiles, aging and the attention queue, and outside the response clock until it gets
  a verdict, an assignee or a person's decision, when its SLA clock starts (MTTA, dwell and
  MTTR start there too). A close made while a case was Event activity gives no
  false-positive label to the analyst-confirmed outcomes the tuner and Agent effectiveness
  learn from (C13); a true positive classified or graded on it still counts. Alert feeds, and
  feeds that declare no role, keep the Round 10 behaviour (D41). Each routing decision is
  recorded on the case (`Case.routing`, with `held` when the events share or the per-poll
  cap kept a sent cluster waiting), and a case keeps its newest 1,000 member references with
  a `member_count` of every event attached (`engine/case_members.py`, an attach buffer that
  counts a re-read event once and saves a quiet case on time). New case fields:
  `origin_role` (`alert`, `event` or `mixed`), `member_count`, `member_event_millis`,
  `member_floor_millis` and `routing`. Routing only: `compute_risk()`, `decide()` and the
  signatures are untouched (#3). New audit actions `routing.forwarded` (written before a
  run, only for feeds declared as Events) and `routing.events_share_reached` (once per UTC
  day). See [Automation](docs/automation/index.md#event-routing).

- **Event activity in Case Manager** (Round 19, EVR). A fifth queue scope, **Event
  activity**, with its count, an intro, an explained footer and a **Most events** sort;
  rows show a dashed circle and the event count, and a held row reads "Budget wait" or
  "Slot wait". A case shows "No SLA: event activity", says why it waits, and **Why is this
  waiting?** shows the decision as recorded (**At the time**) beside a reading with today's
  settings. On a case built from event records whose rule clusters every occurrence, the
  Summary's Activity reads "Every occurrence is clustered", not "investigated", since a
  signal, not the rule's mode, sends it to an investigation. From an Event activity case with one rule a person can **Suppress similar**
  (a pending suppression proposal from a sample of the case's own events, read from its own
  source), **Send this rule's event clusters to an investigation** (the auto-forward
  allowlist; not offered when the case's value is a module, see the integration review
  fixes below) or **Set asset criticality**; bulk Reinvestigate of Event activity is limited to
  25 and says where the events share stands. New routes in `api/routes_event_activity.py`:
  `GET /api/events-routing` (`cases:read`: the mode, the upgrade note, the sources whose
  feeds declare no role and the open Event activity count), `POST
  /api/cases/{case_id}/event-activity/suppression` (`cases:write`) and `POST
  /api/cases/{case_id}/event-activity/allowlist` (`settings:manage`), each audited before it
  is saved. Both actions need an open Event activity case whose events come from one rule
  (`409 event_activity_required`, `409 single_rule_required`), the allowlist refuses a
  module value (`409 rule_is_module`), and the suppression answers
  `422 suppression_not_derivable` when no safe field and value covers most of the case's
  events. A `case.changed` frame for an Event activity case carries `activity: true`.

- **The events share of the AI budget** (Round 19, EVR). `budget.events_share` (default
  0.6, 0 to 1, repaired on load, 422 on a write out of range): investigations of event
  clusters stop once the day's AI spend, chat excluded, reaches that share of the daily
  budget (or of the 30-day budget), so alerts keep the rest. A cluster held this way stays
  in Active as "Waiting for budget room" and drains when the share frees, never as
  `NEEDS_HUMAN`; deferred candidates drain in two passes, event-born ones second by their
  signal's rank. The Budget card on Models gains **Stop event investigations at** and a
  line with its Explain, and `GET /api/budget/status` an `events_share` block with
  `reached_at`.

- **Event routing in Settings and on Metrics** (Round 19, EVR). **Settings → Advanced →
  Event routing** chooses **On a signal** (the default) or **On the routing score** (the
  Round 10 gate), the severity that fires, the ATT&CK signal, the asset criticality bar and
  cooldown and how often busy Event activity is saved (`events_routing`), names the sources
  whose feeds declare no role and links to Event activity. **Metrics → Operational** gains
  an **Event routing** panel (forwards by signal, and new Event activity on its own scale
  below them); the noise flow gains a split line and an Event activity lane. The forwarding
  explainer (`GET /api/cases/{id}/forwarding`) walks nine gates and returns the routing keys,
  `recorded`, `held` and, for a push source, `unknown_reason`; the triage SLA reading adds
  `start_source`.

- **Case list additions** (Round 19, EVR and the integration). `GET /api/cases` takes
  `activity=only|exclude`, `compact=true` (every row without its member id lists) and
  `sort_field=member_count`, all pushed down to the Elasticsearch and SQL stores. The answer
  echoes `activity_applied` and `events_routing` when `activity` was sent and
  `compact_applied` with `compact=true`; `member_count` is in `sortable_fields`, and rows
  that never stored it sort last in both directions on every store and on the queue scan.
  The full case model stays the default this release; `compact=true` is the path forward,
  and the Console reads with it.

- **A page for each source** (Round 19, SRC). **Platform → Sources** opens a source at
  `#/sources?sourceId=&tab=` with seven tabs for a pull source and five for a push source:
  **Overview** (status and reason, findings, six figures, volume against its usual band,
  polls, cases, the receiver and the last test), **Feeds** (per feed, its cursor and lag,
  **Preview next poll** and **Split into feeds**), **Fields**, **Events** (the newest events
  of the last 24 hours in the one event table, read through the Logs explorer's search, each
  opening the event sheet, and **Open in Logs**), **Test**,
  **Configuration** (sections with a sticky **Save**, **Test changes** in a side sheet, a
  guard on unsaved changes, and a read-only summary in Demo Mode) and **History**
  (configuration changes, tests, key checks and polls). The Sources list is rewritten: a
  status word and its reason (Error, Silent, Listening, Active, Ready, Idle or Disabled),
  **Last test**, a 24-hour sparkline on each row, four figures with Explain above the rows
  (sources enabled, events in 24 hours, cases opened in the last 24 hours and those needing
  attention), key banners, "Role not declared" for sources whose feeds declare no role, phone
  rows and keyboard row menus. New `GET /api/sources/{id}/insights` (`sources:read`; its
  cases block also needs `cases:read`, `engine/source_insights.py`); health rows add
  findings, `poll_error_kind`, `status_reason`, `secret_lost`, the key posture, the last
  test, `config_hash`, the receiver state, `events_24h` and `volume_24h`, and coverage adds
  `events_24h` and `cases_opened_24h`.

- **A fuller Test connection** (Round 19, SRC). The test runs in five groups, one request
  each, under one `run_id`, and draws each group as it lands: connection (C1, C2), identity
  and privileges (C3 to C5), indices and fields (C6, C7, C11 to C13), data and samples (C8 to
  C10, C14, C15, C18, C22, C23) and preview (C16, C17, C21), 21 checks in all
  (`engine/source_test.py`). Every row shows its evidence, what to do, any fix, the requests
  it sent and **Re-run this check**; **Options** (window, sample size, scope filters, feed)
  re-run only the checks they affect; a lazy sample viewer shows Fields, Raw, Normalised and
  Excluded; **Copy report** writes Markdown. Push sources get the receiver group (R1 to R6:
  endpoint, authentication, signed request, listener, consumer, recent deliveries) and a
  parse preview that never ingests (`POST /api/sources/parse-preview`, at most 20 events).
  New routes in `api/routes_source_test.py`: `POST /api/sources/test` (`sources:manage`),
  `GET /api/sources/{id}/test` (`sources:read`, the last stored report) and the parse
  preview. The last report and key check per source, secret-free and at most 48 KiB, are kept
  in the new key-value namespace `source_tests` (`stores/source_tests.py`), which the sources
  reset and the factory reset clear. One `source.tested` audit row per request (pattern
  checks coalesced per person, source, endpoint and configuration hash).
  `scripts/probe_source_test.py` runs the five groups against a real cluster without saving
  or auditing anything.

- **Add a source, step by step** (Round 19, SRC). **Add source** opens a stepped flow in a side
  sheet: for a pull source Choose a connector (the new grouped connector picker), Connect (with
  **This deployment's Elasticsearch connection** and how to create a read-only key), Test (a
  too-powerful key stops the flow; **Save without a passing test** saves the source turned off),
  Choose data, Map fields and Review and save; for a push source Choose a connector, Configure,
  Field mapping and Review and save, then **Check delivery** (the address, a `curl` example, the
  receiver checks, **Send a test event**, **Listen for the next event**, the parse preview and
  **Use these mappings**). An enabled feed's role is a required choice with the suggested
  role pre-selected and its reason, and the Events help follows the routing mode. The
  first-run wizard embeds the same flow.

- **Move back to trial** (Round 19, TRIAL). A publisher can withdraw the live version of an
  operator runbook and trial it again: its text is copied to the next version number, in
  review and in trial (published text never changes in place), and meanwhile either the
  previous published version is live again or no version of the runbook is live. It needs
  `runbooks:publish` and a reason, no distinct approver and no fresh sign-in; the library is
  written first, then the trial starts, and a trial that cannot start is reverted in the
  same request and audited. New route `POST /api/runbooks/{id}/return-to-trial` and four
  audit actions: `runbook.returned_to_trial`, `runbook.return_to_trial_failed`,
  `runbook.return_to_trial_reverted` and `runbook.return_to_trial_revert_failed`. A run on
  the withdrawn version is not offered the identical copy, and History and the governance
  strip show what was withdrawn, reinstated and copied. Start trial now refuses a version
  whose text is the live version's (`same_as_live`).

- **Trial telemetry** (Round 19, TRIAL). A trial's view has six sections in a sticky band
  (a select on a phone): **Overview** with a progress card (three meters, the projection and
  how many more paired cases a reading needs), **Outcomes** (accuracy with intervals, the
  outcome and agreement grids whose cells open their cases, distributions of time, cost,
  confidence, risk, calls, tokens and tool steps, and calibration), **Breakdowns** (severity,
  source, entity kind, tier, guidance, step use and lookups by step, 25 rows at a time),
  **Over time** (cases per day, the paired test by day and the days the reading changed),
  **Sample and spend** (the funnel with its reasons, limits, spend by model and role, blind
  reviews and people's resolve time) and **Cases** (the Recorded cases panel: filters from
  the telemetry, a
  sort, a keyset cursor, a CSV of at most 2,000 rows and a side-by-side case inspector).
  Every figure has an Explain, and answers stay hidden while a case can still be
  classified. New `GET /api/runbooks/{id}/trial/telemetry`; the records add filters,
  `filtered_total` and `hidden_by_blinding`; the preview adds `mode=start|return`,
  `meanwhile` and estimates; new records carry severity, source and entity kind, and the
  live investigation's calls and tokens from the ledger. The starter gets an Inbox notice
  when the reading moves into Trial ahead, Trial behind or No clear difference.

- **All trials, and a Performance view** (Round 19, TRIAL). The Runbooks library has a
  **Trials** panel (running trials and up to 25 ended in the last 90 days, `GET
  /api/runbook-trials`, which needs `cases:read` beside the runbooks read grant), a trial
  line and a row menu on each row, and sortable **Completed** and **Median to complete**
  columns with Explains; Agent effectiveness gains a **Runbook trials** link row. A
  published runbook has a **Performance** view (`GET /api/runbooks/{id}/performance`,
  `engine/runbook_performance.py`): its runs with p50 and p90, by version, how they were
  attached, phase and step medians, the cases it guided and the with and without cohorts,
  labelled "comparison, not cause". See [Runbooks](docs/intelligence/runbooks.md#trials).

- **Appearance: table density and time zone** (Round 19, UIF). **Settings → Account →
  Appearance** adds **Table density** (Default or Compact) and **Time zone** (Local, the
  default, or UTC), stored per person in `UserPrefs.misc` (an unknown value reads as the
  default). One time module, `@/lib/time`, prints Console times with the zone named (the
  other zone in the tooltip), and `TimeText` carries the exact instant for screen readers
  and, where a page asks for it, in the shared tooltip. Audit times now follow this zone instead of Audit's own UTC choice, which is
  offered back once. See [Customization](docs/administration/customization.md).

- **One range picker with calendar and custom ranges** (Round 19, UIF and UIX). The shared
  `TimeRangePicker` has quick ranges, **Calendar ranges** (Today, Yesterday, This week, Last
  week, This month, in your time zone) and a **Custom range** that names the zone, with
  auto-refresh led by its icon. Logs, the Audit log (where it replaces its own custom range),
  Team activity (whole days, ranges over 92 days cut to their last 92), Entity
  investigation's lookback and the rule sheet use it; a calendar range is resolved in your
  zone. Range menus read in plain words; a page can opt in to show the range codes.

- **An Approvals count on the navigation rail** (Round 19, UIX). New `GET /api/nav/counts`
  (`proposals:read`, never audited, 0 when the store cannot be read) feeds the count,
  polled every 60 seconds while the tab is visible and refreshed after an approval or
  rejection, a proposal drafted from a case or Auto-tuning, and each Approvals list load.

- **Smaller additions from the sweep** (Round 19, UIX). Knowledge labels resolved cases by
  their number ("Resolved case CASE-000048"; `case_label` and `case_closed_at` on `GET
  /api/rag/documents`) with a Resolved cases tile; Roles says what each built-in role is for
  and marks a changed built-in **Modified** (`modified_builtin_roles` on `GET /api/roles`);
  persona labels are in sentence case; the stock Demo's Inbox starts with three items per
  person with sign-in on and two with it off (see the integration review fixes below);
  Models and Auto-tuning gain filter bars, What's new a filter bar and a **Welcome screen**
  panel, and the Help Center page a **Browse all guides** link.

- **Measurement scripts** (Round 19). `docs/research/2026-12-round19/ui/measure-smoothness.mjs`
  (route change time, interaction to next paint, layout shift, long tasks, reduced motion and
  axe on every page, over the seeded Demo and a 2,000-case scale mode), and the per-package
  `measure-explorer.mjs`, `measure-sources.mjs` and `measure-phone-fit.mjs`, each with its
  budgets and results in its folder.

- **Investigate an IP, user, host, domain, hash or URL from chat** (Round 18, LOGQ). Ask
  "Investigate all logs from 198.51.100.77", "everything about appsrv02" or "show the raw
  events for this IP", and chat answers from your log sources with every event that holds
  the value. A new read-only lookup, `investigate_entity` (**Investigated an entity**),
  profiles the value in one call: how many events hold it and in which sources, first and
  last seen in the window, how it matched (Source, Destination, Client, Server, Host, User,
  or only in the related fields; one event can match in two roles, so these counts
  overlap), what it touched (the top destination and source addresses, destination ports,
  hosts, users, domains, URL paths, processes and outcomes, without the value itself),
  events over time by role, the newest matching events and the related cases. The value is
  searched in every field where that kind of value appears (`connectors/entity_fields.py`),
  not only the source IP field: for an IP `source.ip`, `destination.ip`, `client.ip`,
  `server.ip`, `host.ip` and `related.ip`, plus each source's own mapped fields and an
  optional per-source `config.entity_fields` overlay. On Elasticsearch, OpenSearch and
  Wazuh the clause is typed per field from `_field_caps` on the read-only key (cached ten
  minutes per source and data view): a `term` on ip and keyword fields, the `.keyword` twin
  of a text field, a network (CIDR) only on ip fields, and never a non-IP value on an ip
  field. A source that cannot search the value at all is "not searched" with the reason,
  never an exact zero; other sources match the value in their newest events and say "at
  least". An entity question reads the last 7 days unless a window is named, widens once to
  30 days when nothing matched, and says so. `search_logs` and `log_stats` take the same
  `entity`, `entity_kind` and `entity_role` (the single-field `ip`, `user` and `host`
  filters keep their meaning), and `log_stats` groups by new fixed fields: `dest_ip`,
  `src_ip_any`, `dest_port`, `domain`, `dns`, `url_path`, `process`, `parent_process`,
  `hash`, `outcome`, `category`, `country`, `user_agent` and, for an entity, `matched_as`;
  a field a source does not record reads "not available in this source", never an empty
  list. The model receives the counts, the top values and at most five sample rows of nine
  identity fields, all fenced as untrusted data (chat-revamp SPEC amendment A74), and never
  the table, the messages, the Query DSL or a raw event. The Demo planner routes these
  questions, and back references such as "this IP", to the lookup. Case Manager chat offers
  the same lookups. See
  [Workspace Chat](docs/analyst/chat.md#investigate-an-ip-user-or-host-in-your-logs).

- **`log_fields`: what a log source records** (Round 18, LOGQ). A chat lookup that lists a
  source's field names, their type family and whether each is searchable and aggregatable,
  from the cached field capabilities (at most 200 names), and with `exists` the event count
  of up to 20 fields in the window, so "no hits" can be told apart from "no such field".
  Other sources answer from their newest 200 events. Field names are fenced as untrusted
  data.

- **The exact query per source, and one audit row per read** (Round 18, LOGQ). An entity
  answer carries one **Query** block per source whose own query searched the value: the
  readable KQL and, new, the **Query DSL** body the source ran, with Copy query and **Open
  in Logs** (BLOCKS amendment 40: query blocks gain `dsl` and `source_id`, table blocks
  `event_refs`). Every log source a chat lookup reads writes its own `ES_QUERY` audit row
  with `source_id`, the query text sent, the window read (`read_window`, `read_from`,
  `read_to`) and how that read ended. The row is recorded before the read is sent, so a
  source that times out or fails is audited with its query too, and a widened question
  writes a row per window; up to 400 rows per lookup, and past that the last row names the
  further sources in `more_source_ids`. Before, a fan-out wrote one row with neither the
  source nor the query.

- **View event** (Round 18, LOGQ). A row of matching events opens the whole event in a side
  sheet, read again from its source: every field as a searchable tree, with **Copy JSON**
  and **Download**, and a sentence when the source no longer holds it. The sheet reads the
  new `GET /api/logs/event?source_id=&id=&index=` (`sources:read`), which re-reads one event
  on the read-only client by index and id together (#1), answers `available`, `reason`
  (`not_found`, `source_unavailable`, `aged_out`), the Logs row and the document as
  untrusted text, reads the Demo sources only while Demo Mode is on, writes one coalesced
  `logs.event_viewed` audit row per viewer and source every ten minutes, and never reaches a
  model. Event tables gain the Matched as, Dest IP, Port, Outcome and Message columns.

- **Open in Logs keeps the entity** (Round 18, LOGQ). `GET /api/logs` takes `entity`,
  `entity_kind` and `entity_role`, and **Open in Logs** from an entity answer opens the Logs
  page on exactly the population chat counted, in the window it counted (7 days, or 30 when
  widened), with a removable chip such as "IP is 198.51.100.77, any role". The Logs Message
  column reads on two lines and Source takes 10rem.

- **A per-question limit on log reads** (Round 18, LOGQ).
  `chat_agent.max_log_reads_per_turn` (**Settings → General → Chat assistant → Log reads**,
  "Source reads per question"): 40 by default, 1 to 400, repaired and clamped on load. One
  lookup reading one source for one window counts once, `explain_decision`'s forwarding
  re-read included, so a question in unlimited mode cannot overload your SIEM. A lookup past
  the limit is not run, and the answer says "Not read: this question reached its limit of N
  log source reads". Each ad hoc read also carries a server `timeout`, and an answer cut
  short reads "at least".

- **A Demo Elasticsearch source** (Round 18, LOGQ). Demo Mode lists six sources, among them
  **Elasticsearch (ECS logs)** (`engine/demo_elastic.py`): about 200 synthetic ECS events
  read through the real Elasticsearch connector over the in-memory client, the storylines in
  their ECS roles (the address 198.51.100.77 is the destination of appsrv02's beacons, the
  source of blocked inbound connections and of web requests, and only in `related.ip` of a
  DNS answer) beside a week of routine traffic. It is never polled into cases; chat entity
  questions, Logs and View event read it, so the Demo shows the Query DSL. The seeded case
  data is unchanged.

- **A read-only probe for entity fields** (Round 18, LOGQ). `ES_URL=... ES_API_KEY=<read-only
  key> python3 scripts/probe_entity_fields.py --index 'all-logs-*'` makes one `_field_caps`
  request and prints, per kind, which fields the data view maps, their type and the clause
  chat would send (a network sample included). See DEPLOY.md and the Help Center
  troubleshooting entry "Chat finds nothing for an IP, user or host that is in your logs".

- **The triage read lists related cases** (Round 18, SUM). `GET
  /api/cases/{case_id}/triage` adds `related`: at most five cases from the case store, those
  correlation linked to the case first, then cases with the same entity, each with
  `case_id`, `case_number`, `title`, `verdict`, `status`, `created_at` and `relationship`
  (the tokens `correlated`, `same_entity`, `same_rule`). No enrichment, log read or model
  call; `[]` on the not-found shell and on any store failure.

- **Runbook trials: "In trial", then Published** (Round 17, R17-TRIAL). A publisher can
  run a runbook version that is in review beside the normal investigation on the same new
  cases, read over weeks whether it does better than the AI as it runs today and than
  people, and then publish it. Trials are opt-in per version: nothing runs or is spent until
  a publisher starts one.
  - **How it runs.** After a case's first investigation is saved and decided, a sampled
    case of a running trial gets a separate investigation with the trial version's
    guidance, on an isolated stack: its own case store, audit trail and event bus, a
    retrieval view that leaves out the trialled runbook, and the live connector anchored to
    the live run's start. It never writes the live case, its trace, usage or history, and
    never changes a decision (`decide()` and `engine/risk.py` unchanged). A live run that
    did not reach its verdict through the investigation (the kill switch, the time cap,
    including the investigator's own stop on its time budget, a model failure or a budget
    block) is never sampled. Cases the router closes on its benign shortcut never read a
    runbook: they are counted as the same by construction, at no cost, and never stored as
    records, so they cannot fill a trial's record bound. Sampling decisions are serialised,
    so the per-trial and global daily caps hold when live runs finish together, and a later
    trial loses a case only to a trial that sampled it.
  - **Cost and audit.** Every model call goes through the one gateway on its own
    `runbook_trial` usage surface, counts inside the daily AI budget, stops at 80% of it
    (the next call's estimate included) and at the trials' own daily cap and global daily
    cap, and is refused before the call once a cap is reached. The separate investigation,
    each of its tool steps and each lookup of the read-only Lookup dry run are audited
    append-only (a query by its hash, never its text or results). A cases reset cancels
    queued work; a restart leaves an in-flight case out as lost. Real trials pause while
    Demo Mode is on, and a real separate investigation that was running when Demo Mode
    turned on is left out as `demo_paused` with its spend still audited.
  - **Starting, ending and publishing.** `POST /api/runbooks/{id}/trial` (Start trial) and
    `POST /api/runbooks/{id}/trial/stop` (Stop trial), under `runbooks:publish`. A version
    the investigator would never be given (over the guidance limit, a fallback, or one that
    can only match after the verdict) answers `422 runbook_trial_ineligible` with the
    reason, and the Console says why before the click. While a version is in trial it
    cannot be edited (`409 runbook_trial_active`); publishing it from a reading that does
    not support it needs a reason (`422 runbook_trial_reason_required`) and records the
    evidence; sending it back or retiring the runbook ends the trial, and retiring one in
    trial needs `runbooks:publish`. An optional policy requires a trial before publishing
    (`409 runbook_trial_required`).
  - **The reading.** `GET /api/runbooks/{id}/trial` leads with one reading (Trial ahead, No
    clear difference, Trial behind, Not enough evidence yet), then the paired comparison of
    the normal investigation and the trial, where they differ (an exact McNemar test with a
    stricter threshold until the target; one trial-only missed threat reads Trial behind at
    once), a People column labelled "Comparison, not cause", the breakdowns by the guidance
    the normal investigation had (none, an earlier version, another runbook) and by rule,
    and what is not in the comparison. Costs need `cost:view`.
    `GET /api/runbooks/{id}/trial/records` pages the sampled cases, 50 at a time; both
    answers, their costs and whether a review was asked stay hidden while the case is open
    or a review of it is pending (or the review ledger or the case itself cannot be read,
    when the view answers `503` rather than a reading built without it, and nothing is
    stored on the trial). Under row-level data scope both answer
    `409 runbook_scope_unsupported` and the Start trial preview says `scoped` instead of
    counting cases. The trial's Inbox notices name no figure to a starter the trial view
    would refuse now (row-level scope, a lost permission, or an unknown or disabled
    account): the missed-threat notice is not sent, and the complete notice does not
    invite a read; when that cannot be checked, the notice waits for the next read of the
    trial. When the trial would not close a case Agentic SOC closed
    automatically, a blind review is requested in the auto-close review queue.
  - **The Console.** The runbook editor gains **Start trial**, **Stop trial** (with **Stop
    trial and edit**) and **Publish vN** from a trial, each in its own dialog, and a lazily
    loaded **Trial** view. Every figure in the reading, the comparison, the disagreements,
    the People column, the breakdowns and the cases set apart explains itself: a share
    names its measure, its column and both numbers, and shows only its counts below 30
    cases. The library has
    an **In trial** state and filter, a "vN in trial" line under a published runbook and the
    running trials in **Needs attention**; the governance strip an **In trial** stage with
    the stored paired count and reading; History a Trials section and the In trial badge on
    the version in trial; **Settings → Integrations → Runbooks** a **Trials** group that
    says which settings a trial copies when it starts and which apply at once.
  - **Records.** One new KV namespace, `runbook_trials`, cleared by the cases reset (no new
    index, table, migration or dependency); the data export lists the trials and their
    records. The two McNemar functions moved to `engine/stats.py` (a replay result is
    byte-identical) and the exact test no longer overflows past 1,023 disagreements; the
    Explain contract gains a `mcnemar` section. The audit catalog names the trial actions
    and the `runbook_trial` actor, an agent that Team activity never counts. A seeded Demo
    starts with one runbook in trial (a Demo-only copy of Scanning and reconnaissance),
    held beside the real library, which is never written.

- **An "Enter your code" step for two-factor sign-in** (Round 17, R17-SIGN). The
  authenticator code is one field drawn as two joined groups of boxes (three and three for
  the default six digits) with a small square between them (`OtpCodeInput`): `autocomplete="one-time-code"` and a numeric
  keyboard, a pasted code with a space or a dash fills every box, the code is checked
  once as soon as the last digit is in (six, or the `mfa.digits` setting's 7 or 8, which the
  sign-in challenge carries as `mfa_digits`), and a wrong code is announced under the boxes,
  which empty for the next try, with the focus box back on the first one. The box for
  the next digit shows the focus as soon as the step opens; the caret blinks five times,
  then holds; under forced colours the boxes give way to a plain bordered field.
  **Verify and continue** sends only a whole code or a recovery code in the form
  `XXXX-XXXX`, so a code that cannot be right spends no attempt. The step's chunk loads
  with the sign-in request, and a code step that ends in a forced password change shows
  **Set a new password**. Under it: **Use a recovery code instead** (and back), a thin
  rule, "Signing in as" the account, and **Change account**, which discards the pending
  sign-in. No "resend", since an authenticator code cannot be sent again. The MFA setup
  card (in Settings and in the required setup at sign-in) confirms with the same boxes,
  as many as the enrollment asks for; at sign-in a complete code waits for "I have saved
  my recovery codes". Typing again clears a refused code's sentence there, and the field
  that turns two-factor off takes a recovery code with a text keyboard ("123456 or
  XXXX-XXXX").

### Changed

- **Version 0.2.1, documentation line 0.2** (Rounds 17 to 20). A Testing candidate for the
  first 0.2 patch, with its release page ([Agentic SOC 0.2.1](docs/releases/0.2.1.md)) and its
  What's new notes: four updates, one a round. The Round 20 update (`0.2.1.2026-12-r20`,
  undated until the release is cut) features the rebuilt chat page, the investigator's reads,
  the daily event review and the Health page, beside alerts and event logs told apart, hunting
  from chat and investigator log access; the Round 19 update (dated 14 December 2026) has Event
  activity, the Logs explorer, runbook trial telemetry, Test connection, source keys bound to
  their address and a steadier Console; the Round 18 update (9 December) has investigations of
  a value from chat, the visual case Summary and interface fixes; the Round 17 update (3
  December) has runbook trials, the sign-in code step and longer runbooks. The earlier updates
  are dated by the day their round merged into `Testing`, in UTC; the Round 20 update takes the
  release date. The featured highlights carry light and dark screenshots of the 0.2.1 Console
  from the seeded Demo, and every README, INSTALL and Help Center screenshot of the Console and
  every 0.2.1 What's new figure (61 images, 18 of them new: the Round 20 notes figures, the chat
  start screen, the investigator's evidence, four of the Hunts page, the review's Turn on dialog
  and Health on a fresh install) is retaken from the same Console in one run of
  `scripts/screenshots/`; the 0.2.0 notes figures stay as published.
  Rounds 18, 19 and 20 fold into the same untagged
  candidate: no version change. The upgrade from 0.2.0 is additive: three new key-value
  namespaces, `runbook_trials` (Round 17), `source_tests` (Round 19) and `hunts` (Round 20),
  additive Elasticsearch mapping properties on the cases index (`member_count`,
  `evidence.event_refs`, `evidence.read_refs` and `evidence.queries`) and the config index (the
  eight `hunt_*_json` fields), and no SQL migration, index, table, updater protocol, signed
  plan schema or frozen Compose base change. Its settings are repaired on load
  (`events_routing` is adopted, and marked changed on upgrade where a feed is declared as
  Events; `budget.events_share`, `investigator_logs` and `hunting` are repaired), the daily
  event review and reading all log sources stay off, and two behaviours change, source keys
  bound to their address and event routing on a signal (see the upgrade notes below).

- **The chat page, rebuilt** (Round 20, CHATUI). Workspace Chat is one centred column that
  every part of an answer lines up with; a new chat puts the message box in the middle of the
  page where there is room (docked on phones and short screens) with the suggestions under it;
  every answer opens with one process line that says what the assistant did ("Counted cases,
  searched logs and more", the lookups and the time) and keeps the live state while it runs,
  and a short first paragraph is set larger as the answer's lead. Charts and tables sit on
  panels like the dashboards', legends carry each series' total, follow-ups and the widening
  rows are one short list, the message box is lighter, and the action row keeps Sources, the
  cost, Copy and the rating in sight on a phone. On a phone the conversation's title shows
  what a question searches. The lookup inspector is one panel for the whole conversation,
  beside it on wide screens. Chat says when the browser reports you are offline; a question
  sent then may fail and offers Retry. The conversation width setting now controls how wide
  charts and tables may grow (Comfortable 48rem, Wide 72rem); Full width stays the default.
  Case Manager chat draws the same answer at its own 42rem column. The report panel has a
  48 px header row with the template and count under it. See
  [Workspace Chat](docs/analyst/chat.md).

- **Chart dates read day first** (Round 20, the integration review). Chart labels in chat, the
  dashboards and the Cyber Defence Center's Human vs AI card write days day first ("9 Dec")
  and ranges with "to", as the rest of the Console does.

- **The top bar's platform health popover** (Round 20, HEALTH) says it covers the state store
  and knowledge corpus only, and links to the Health page for a reader of Settings. Health names
  model providers by their display names (OpenAI), on the page and in the support summary, and
  its Demo notice says the AI budget and spend figures are the real server's (the Demo's
  simulated spend is on Cost).

- **The Demo computes its review reports in the background** (Round 20, HUNT and the
  integration review). Turning Demo Mode on computes the seven daily event review reports in the
  background (a few seconds, starting two seconds after the switch), so a fresh Demo's Standup
  shows the review line and chat suggests asking about it without anyone opening Hunts first.

- **The setup wizard shows one filled primary action** (Round 20, REL). On Data sources it is
  **Add your first source** before a source exists, the Add a source flow's own button while it
  is open, and **Continue** once a source is saved; the footer's forward button and the list's
  **Add source** are outlined beside them. The Data sources copy reads "normalises".

- **The install guide and First-run setup walk the Add a source flow** (Round 20, REL). Six
  new figures retaken from a fresh 0.2.1 install (Choose a connector, Connect, Test, Choose
  data, Review and save, and the saved source) replace the four retired source editor figures;
  the README and INSTALL say OpenSearch and the Wazuh indexer can be saved but are not read in
  0.2.1, the pasted CA certificate and index pattern default are no longer listed as known
  issues (both were fixed with the new source flow), and the health answers quoted are
  0.2.1's.

- **The N to N-1 rollback lane boots v0.2.0** (Round 20, REL). `scripts/rollback_previous_release.json`
  pins `v0.2.0` (`57eab676`) with `"forward_contract": true`, and the lane plants the Round 19
  data (an Event activity case counting more members than it keeps, changed `events_routing`
  choices and a stored Test connection report) and the Round 20 daily event review plan, a
  report and its `hunt_run` job row.

- **"Records ingested"** (Round 19, EVR). The first stage of the noise flow, the KPI strip
  and the chat noise answers count every record ingested, alerts and event logs alike, as
  "Records ingested"; the Alert reduction basis comes from the server (`alert_feeds` once the
  hours hold event-feed records), and `GET /api/metrics/noise-reduction` adds `role_split`,
  `alert_reduction`, `event_lane` and `routing_by_day` from sparse per-source counters.

- **Event activity is left out of open-case figures** (Round 19, EVR, the integration and
  its review). The Case Manager's Active scope, the Cases page's Active tile and filter, the
  Overview **Open cases** figure, its windowed snapshot and its drill-down, **Metrics →
  Operational** ("12 active and 3 in Event activity"), the SOC operations board's **Open
  now** and **Unassigned**, every dashboard case breakdown chart over the open cases (the
  board's **Open cases by status** among them), a source page's **Open cases**, the Active
  Risk Index (the dashboard and chat's posture answers; its explanation says how many it
  left out), the SLA and aging figures, the attention queue, chat's home-card SLA counts,
  chat's open filter (`case_stats` and `search_cases`: the open case list's rows and every
  figure, so one answer's open count and its open list agree; the chat prompt names it the
  Case Manager Active scope) and `open_now` leave open Event activity out; a case that
  leaves Event activity counts again. A source page's Cases panel reports open Event
  activity on its own line. Chat's open-and-closed split, the **Top detection rules**
  table's **Open now**, the rule sheet's **Still open** and chat's open filter asked for
  `event_activity_open` still count it (see the known limitations).

- **The Sources editor dialog is retired** (Round 19, SRC). Adding a source is the stepped
  Add flow and editing one is its page's **Configuration** tab; the first-run wizard's source
  step embeds the same flow. The connector picker is rewritten: grouped, searchable, one tab
  stop with arrow keys, one-line descriptions, and "Not read by this backend yet" on
  OpenSearch and Wazuh. A source's row menu offers **Open**, **Test now**, **Open in Logs**,
  **Make primary**, **Edit configuration** and **Remove**.

- **The trial control is always there** (Round 19, TRIAL). To a publisher, a runbook always
  shows **Start trial** or **Trial a change** while no trial runs; when it cannot be used, a
  line under the governance strip says why (a built-in, with **Duplicate to customise**;
  retired; unsaved edits; an ineligible version). A person who can manage but not publish
  sees no control and the line "A publisher can start a trial of this version.", and in Demo
  Mode the dialogs open with their submit held back. **Trial a change** offers **Trial
  an edit**, **Move back to trial** and **Trial an earlier version**, each listed with its
  reason when it is not available; the More menu gains **Move back to trial**, and Retire
  waits while no version is live. The Round 17 `per_rule` and `incumbents` rows of `GET
  /api/runbooks/{id}/trial` count only cases that can be shown and carry `blinded`, the
  incumbents' waiting count reads 0 for one release, and the Console column is **Hidden**.
  The Settings **Trials** group is split into **Each trial** and **All trials**, with
  **Daily trial spend cap (UTC day)**; the sampled cases are **Recorded cases**, and the
  funnel, the Overview and the Breakdowns all say **Differed**.

- **A calmer top bar and route change** (Round 19, UIX and the integration). The release
  chip is neutral, and the **Source available** notice and **Updates unavailable**, with its
  reason, sit in the release badge's popover (a lazy chunk), marked by a dot on the badge;
  the breadcrumb ends on the page; a route change only enters (no exit wait), and under
  reduced motion starts still from its first frame. The header no longer shifts when the
  Demo status arrives: each browser remembers the last answer for layout only.

- **One grammar for status, severity and the Demo notice** (Round 19, UIF, UIX and the
  integration). `CaseStatus` (a glyph and sentence-case words) draws a case's status on
  Cases, Standup, the Overview drill-down, Entity investigation, chat tables and the AI
  assessment's evidence; `SeverityWord` draws severity in rows on Cases, Logs, case Evidence and
  chat; one `DemoNotice` line ("Demo mode: ...") replaces the page notices. Shared pieces
  gain a small badge size, a neutral disabled primary button, a solid bar fill, one KPI
  numeral size per strip and two side sheet kinds: an **inspector** beside the page from
  1280px and a modal **task** sheet. The Audit inspector, the Team person sheet and the
  trial case inspector use the inspector kind, and record tables (Audit, the Case Manager
  queue, Logs) follow the table density.

- **Loading holds its place** (Round 19, UIX). The Cases strip always shows its tiles, with
  a quiet numeral while loading and a dash on a failed load, and its header reads "Loading
  cases" until the first page; the Overview and Metrics show no page-wide loading ring (a
  loader appears only after 200 ms); Agent effectiveness, Roles and the auto-close review
  hold their height while they load; the Cases "newest N of M" note sits in the queue's
  title row; a 500-row Audit page is added in steps. The Overview on a phone shows four
  figures with **Show all figures (6)**.

- **Pages tidied in the sweep** (Round 19, UIX and the integration). The Inbox's **By
  category** is one Notifications panel with a section per category and keeps focus after
  Mark read or Dismiss; Inbox and Approvals have a labelled **Group** select; Standup's
  **Show all** buttons have a chevron; Entity investigation's empty press names the type
  ("Enter an IP address to investigate."); a rule name standing alone in a row is a 24px
  link; Models opens the tab a link names (Settings' Event routing opens **Cost & budget**);
  Team activity keeps its range in the address (`#/team?range=`), and a range change adds
  no Back step; the Budget card's **Live spend** heading is in sentence case; **Search in
  Logs** matches the chips beside it on a case's entity row.

- **British spelling in interface copy** (Round 19). Console copy uses British spelling
  ("normalised", "authorised", "customise"); proper names such as "Cyber Defence Center"
  are unchanged. The audit label "Demo Mode action" reads "Demo mode action" in both
  catalogs, and a spelling guard checks the sweep's files.

- **The console grammar guard reads every shared component** (Round 19, UIF). It checks
  tracked capitals and arbitrary text sizes across `webui/src/soc/` and `webui/src/ui/` and
  counts direct date formatting in `soc/`; today's exceptions sit in one allow file per
  package, which may only shrink.

- **The seeded Demo's Event activity** (Round 19, the integration). Three Event activity
  cases are built from the Demo corpus's declared event records at seeding (the busy web
  server, the file server and the workstation with the most process starts), created and
  numbered after the other seeded cases, each with the trigger reason correlation records,
  so their severity reads as source-asserted, and the seed writes the role split and routing
  counters that match them, so the noise flow shows its Event activity lane and Metrics
  Event routing counts the three clusters held with no signal. Demo Mode lists no source as
  undeclared.

- **The case Summary is a visual incident overview** (Round 18, SUM). It replaces the Round 17
  layout (the AI summary, Next step, Decision, Detection, Context and Timeline modules, which
  read as text): each module but the AI summary now draws one small graphic from what the
  case recorded, in the manner of Microsoft Sentinel, Cortex XSIAM and CrowdStrike Falcon.
  In order:
  - **Situation**, a band of three instruments before everything else: the AI verdict and
    its confidence on a meter against the auto-close bar of today's policy, with a one-line
    caption ("Meets bar 85% and ceiling 30 · today's policy", "Auto-close off for true
    positives", "Never auto-closes"; the whole sentence on hover), the decision row ("Sent
    to an analyst by the case policy", "Closed automatically by the case policy", or a
    person's close, with "agrees with AI" when the classification agrees) and **View
    record**; the risk score as a stacked bar of the factors recorded at scoring, ending
    exactly at the score, with the auto-close ceiling as a tick (a case scored before the
    weights were recorded says so and lists its stored factor values); and the response and
    resolution SLA clocks, the time used against each target, an overrun hatched.
  - **AI summary**: the model's reading in at most three sentences, the recommended action
    while the case is open, the logs the investigation queried, and up to four **Key
    findings** (Found, Finding or Clear) whose event chips open those events on Evidence.
  - **Response**: the runbook run as a phase strip, one cell per step, with the next step
    and **Open step**.
  - **Attack chain**: the MITRE ATT&CK techniques on the fifteen tactics in kill-chain
    order, counting techniques, never tactics (a technique ATT&CK lists under four tactics is
    drawn once, at its first, with "+3 tactics"): compact chips over a position strip up to
    three techniques, the full row from four.
  - **Activity**: two lanes with their own scales, so a ten-minute burst beside a four-day
    hold reads right: the detection window (the events as ticks by severity, or a histogram
    past 40, with "first 50 shown" when the case holds more) and the case clock (opened,
    decided, acknowledged, closed, at their real times in UTC, with the time to detect, to
    first response and to resolve in words).
  - **Scope**: who touched what, a small flow from the events' sources to their targets and
    the other values they name, each with **Copy** and **Ask AI**, bars only when the counts
    differ.
  - **Related cases**: up to five cases linked by correlation or with the same entity (the
    new triage `related`), one verdict dot per case up to three and a verdict bar from four,
    and the campaign; **All related** opens them on Evidence, whose Related cases now lists
    every case the Summary counts.

  The modules sit in one column on a narrow pane, two from about 36rem and three from about
  64rem, packed so no column is left with a gap. After first paint a viewer who holds
  `sources:read` reads the case's first 50 events (`GET /api/cases/{case_id}/events?limit=50`,
  its coalesced audit row as before) for the Activity and the Scope; without it the Scope
  shows the primary entity and the rule's values and says why. The Summary never reads threat
  context (which can call enrichment providers) and never calls a model. The detection
  window ends at the last event read, or at the first event plus the span recorded at
  scoring, labelled "at scoring" (the case records no last-seen time, so the Round 17 span
  always read "first seen"). Every graphic is hand-built (no new dependency, the Summary stays
  a lazy chunk), is an image with a name that states the whole reading and a hidden list,
  never relies on colour alone, keeps its marks under forced colours, and has its fills and
  outlines in the contrast gate. The Summary tab keeps its id (`overview`, `tab=summary` in a
  link), the Decision record and build story sheets, and the triage `mitre` and
  `mitre_total` fields of Round 17. The UI standard's one-home rule now lets the Summary
  draw the instruments behind the header's value chips. Its measurement script is
  `docs/research/2026-12-round18/case-summary/measure-case-summary.mjs`.

- **The case facts inspector no longer lists the risk factors** (Round 18, SUM). Its Signal
  section keeps the risk meter and the event count; the factors are drawn on the Summary.

- **The case header on a phone and a long owner name** (Round 18, SUM). Below a 40rem pane
  the primary action keeps a short visible word ("Close", "Resolve", "Reopen") and the case
  link actions move into **Take action**, so the header has one overflow menu; the title may
  take two lines and the outcome shows a short word ("TP", "Auto-closed") while assistive
  technology reads the whole badge. An owner name that would be cut gives way whole, and the
  monogram stays, with the name in its tooltip and accessible name.

- **Seeded Demo findings cite their events** (Round 18). Each finding of a seeded Demo case
  cites its first three member events, so the Summary's Key findings show their event chips.
  No other seeded value changed.

- **The highlighted row in menus, selects and the command palette is visible** (Round 18,
  UIX). The highlight was only a background wash (1.27:1 in light, 1.09:1 in dark), which
  likely fails WCAG 1.4.11 focus indicator contrast; the row now also carries a 2px leading
  rule in the focus colour (`.menu-highlight`), at least 3:1 in both themes, the same for the
  keyboard and the pointer and kept under forced colours. The contrast gate checks the pair.

- **Disposition colours tell the six classifications apart** (Round 18, UIX). The Metrics
  disposition donut drew four of its six slices in two near-identical greys. True positive,
  Suspicious and False positive keep their semantic colours (False positive matches the
  Verdict mix donut beside it), and Benign, Duplicate and Undetermined take colours from the
  colour-blind-safe chart ramp; the colour-vision gate checks the set.

- **Trend charts have a scale** (Round 18, UIX). The Cost page's spend chart draws a Y axis,
  names its series ("Spend", not "Value") and joins its buckets with straight lines, with a
  point on each bucket up to 14 buckets, instead of a smooth curve between days.

- **The Settings section "Detection" is now "Correlation, risk, auto-close"** (Round 18,
  UIX). It sat beside "Detection & rules" and hid the auto-close policy behind a name that
  did not say so. The id stays `detection`, so every `#/settings?s=detection` link keeps
  working, and the Case Manager Review lane and the Agent effectiveness module name the new
  path.

- **Sign-in demo hint** (Round 18, UIX): the button says **Use these** (its accessible name
  "Use these demo credentials").

- **Selection targets of at least 24px** (Round 18, UIX). In Cases and Sources tables the
  whole leading cell selects its row (the header cell selects every row), and the Case
  Manager's checkboxes have 26px targets; the boxes keep their 16px look (WCAG 2.5.8).

- **One grammar for panel links** (Round 18, UIX). A link in a panel's title row is a
  `PanelLink` (`@/design-system/panel-link`): primary words, an arrow icon that is not part
  of its name, underlined on hover, a 24px target. The Overview's panel links and the
  Summary's module links use it.

- **The auto-close review keeps a reason, and its request row is blind** (Round 17).
  Each ledger entry records why the case is in the queue (`random`, or `runbook_trial`
  for a later blind request when a trial disagrees with an automatic close); the reason
  stays in the ledger. A trial's requests are counted apart, so they never use up the
  random sample's daily and per-rule caps, and every sample figure (agreement, missed
  threats, by rule, by day, times) counts only random entries; the metrics response gains
  an additive `trial_requested` (`count` and `reviewed`), and the Agent effectiveness module
  says "N reviews requested by runbook trials are not counted here". The reviewer's summary
  does not carry it. The `case.review_requested` row now names the review, the day, the
  rule and the configured caps for every pick, and no longer the case's sample score or the
  day's counts, and the band on a picked case reads "Picked for auto-close review" (no
  longer "at random"), true for both, so a reviewer cannot tell why a case was picked. An
  earlier build that re-saves the ledger drops the reason.

- **The sign-in page is back to its Round 15 design** (Round 17, R17-SIGN), at the
  operator's ask: one white slab on a warm neutral canvas (near-black on charcoal in the
  dark theme), four soft tiles drifting around it with an occasional warm trail, the
  48px fields and the shine primary button. The tiles load as their own chunk with the
  page's startup checks and drift for 30 seconds, then fade and leave the still guide grid
  (WCAG 2.2.2). Under reduced motion the tiles are removed and the guide grid stays still;
  phones show no backdrop, only the full-screen slab. The canvas clips the tiles, so they
  never add a scroll range, and the backdrop frame is exactly as tall as the slab. A theme
  change snaps the tiles, the fields and the appearance buttons together. The boot spinner
  sits on the same canvas, so a boot that ends on the sign-in page never changes colour.
  "Welcome back" no longer greets a remembered device after **Change account**, and the
  required setup's heading keeps "two-factor" on one line. The Round 16 appearance
  group stays in the corner, and every Round 16 behaviour stays: Remember me without a
  duration, the fixed failure and single sign-on sentences, errors under their field,
  the forced password change, the second-factor lock messages and the 44px phone targets.
  The slab's top is anchored where a centred slab would sit, so an error or a step change
  grows it downward. The field edges were strengthened to clear 3:1 (WCAG 1.4.11), and the
  `login accents` design gate returns as step 6 of `npm run gates` for the shine button
  and the field edge; the contrast gate measures the sign-in text, edges and ring on the
  identity canvas. The Branding editor's login preview shows the slab again. The
  first-run screenshots in the install guide, the README and First run show the restored
  page, and First run shows the code step.

- **The case Summary tab replaces the Brief** (Round 17; Round 18 redrew its modules, see
  "The case Summary is a visual incident overview" above). The first case tab is the
  **Summary** again, drawn as calm modules in the manner of an incident overview: the **AI
  summary** leads (the model's reading in at most three sentences and the recommended action
  while the case is open), then the runbook's **Next step**, the **Decision** (the decision
  line and the auto-close reading in one explainer, the authority sentence, and **View
  record**, which opens the policy inputs and the automation applied beside the case), the
  **Detection** (the trigger, the primary entity with Copy and Ask AI, and the events), the
  **Context** (MITRE ATT&CK techniques and related cases, when there are any) and a five-row
  **Timeline** whose **How this case was built** opens the six-stage story beside the case.
  The modules sit in one, two or three columns by the width of the case pane (from about
  64rem the Next step sits beside the AI summary and no module spans a wide, sparse band),
  and the Summary never shows the header's current verdict, confidence, risk, status,
  outcome or owner: what happened appears as Timeline events, and the Decision says who
  settled the case. The decision line never says the AI closed a case ("Closed
  automatically by the case policy."); on a person's close it names the person ("Closed by
  meera.pillai."), with what the policy did before them under it, and a decision row on the
  Timeline uses the same words. The Detection leads with how the detection fired ("Every
  occurrence is investigated · severity 90"), never the rule or the entity again. The
  Decision record is a flat list on the sheet, its record-time state labelled "At decision
  time". Focus goes back to a sheet's opener only when that sheet is dismissed; a module's
  tab link gives the selected tab focus; the case's keyboard (Alt+1 to Alt+6, J and K)
  works while a sheet is open; and a click in a sheet never dismisses a case opened from the
  Overview or Investigate. `tab=summary` opens it in a link (the id stays `overview`), and
  `section=entities` (in a pasted link too) opens Evidence on Entities. `GET
  /api/cases/{case_id}/triage` adds `mitre` and `mitre_total` from the bundled corpus (read
  only). The AI investigation tab shows the recommended action ("Recommended at triage" once
  the case ended), and its advisory line points at the Decision on the Summary. The seeded
  Demo's AI readings are plain sentences that no longer end with the verdict.

- **Runbook fields hold ten times as much text** (Round 17, R17-LIM), and a runbook ten
  times as many of each item: a summary takes 2,800 characters, use when and
  prerequisites 5,000 each, a step's instructions 20,000, its focus, escalate and benign
  lines 3,000 each, a runbook up to 400 steps, a decision up to 60 options, Applies when
  up to 500 rules, 500 techniques, 200 sources and 200 tags, up to 50 search phrases and
  100 references, and the Markdown file 640 KiB. On a case, a step's note takes 40,000
  characters and a reason 5,000. Storage bounds grew with the content (20 MiB per
  runbook's history, 10 MiB per case's runs, 5 MiB per library request, which the
  bundled Web UI proxy allows on the runbook paths). See
  [Runbooks](docs/intelligence/runbooks.md#limits).

- What did not grow tenfold, and why: the runbook's title and a step's title (a title
  names the runbook in lists, chips and the investigator's first line); identifiers and
  match values with a fixed grammar or vocabulary (runbook and case ids, the case statuses
  Applies when can name); the six phases (the incident response model, each once); what one
  lookup asks of a log source and the library's capacity (bounds on work and storage, not
  on text); and the investigator's guidance limit, which is now a setting instead.

- **The investigator guidance limit is a setting**,
  `runbooks.investigator_guidance_max_chars` (Settings → Integrations → Runbooks →
  Investigator guidance limit): 6,000 characters by default, 3,000 to 30,000, repaired
  on load and refused with `422` on an out-of-range write. A Published version over it
  guides people only (publishing it is no longer refused with `422
  runbook_prompt_budget`): the investigator is not given it (never part of it), and the
  editor's meter, the library row (on a phone too) and the runbook's page say so ("Too
  long for the AI investigator: people only"); a fallback runbook, which the
  investigator is never given at any length, is never flagged for it. Settings counts
  the Published runbooks over the value entered (`GET /api/runbooks?guidance_budget=`);
  the library and each runbook carry `prompt_budget`, and each library row
  `prompt_chars` and `over_guidance_budget`. Every 1,000 characters adds about 250
  tokens to each investigation step: raise `caps.max_tokens` with a higher limit. The
  one-shot migration and the built-in runbooks keep the 3,000-character floor.

- The case queue's runbook progress reads a small per-case summary (`progress:<case_id>`
  beside the case's runs, same namespace) instead of each case's whole run document, and a
  runbook's knowledge projection holds at most 24 passages with each distinct text
  embedded once. Long instructions in a run show about twelve lines with **Show all
  instructions**, the Next step card's focus line three lines with **Show more**, long chips
  are cut on screen, and each runbook counter names its limit to a screen reader and
  announces the count from nine tenths of it once typing stops.

- **The entry chunk stays inside its budget** (Round 17). On the candidate it measures
  318,805 B unstamped with `npm run build`, 843 B over the recorded 317,962 B baseline and
  181 B inside the 1,024 B allowance; the baseline is not raised.

### Fixed

- **Package review fixes** (Round 20, LOGS, HUNT, CHATUI and HEALTH; problems in this round's
  new code, found in each package's two reviews and fixed before release).
  - **Investigator reads.** A read on several sources is marked **Cited** only on the sources
    whose events the evidence holds; a search's kind counts end in "returned" when they cover
    fewer events than its total; the View event and case events rows carry the feed's name, so
    a Demo simulator's record reads its kind there too; the comparison panel's figures and the
    read list's figures each explain themselves.
  - **Hunts.** A report's source chip lists the Events feeds the review read, not every feed of
    the source; a tier 1 analyst no longer sees the review's manage actions while role-based
    access is off; the zone change warning shows; a first-seen pair's **Open in Logs** shows the
    pair's events; a lead's AI note is shown only once its audit row is written; Health reads the
    review paused while Demo Mode is on.
  - **Chat.** The inspector beside the conversation no longer covers the column; the fan-out
    table fits before it scrolls; the entity card, the case list and the Brief's tiles are
    compact; Pin and Delete in a history row keep keyboard focus; the narrow action row's
    keyboard order follows what is seen; a failed send no longer moves the message box; a
    seven-bucket chart stays in the column.
  - **Health.** The hour trend leaves out the running investigations for a viewer without
    `cases:read`; keyboard focus survives Refresh, Copy diagnostics and Try again; peak memory
    is never below the current figure; every windowed counter counts from the start-up minute.

- **Chat tells alerts from event logs in every answer** (Round 20, the integration review;
  problems in this round's new code, fixed before release). Chat's alert counts and breakdowns
  keep the record kind, including alert counts about a user or host, "alerts for" a host, a
  split by kind and cases "opened from" alerts or event logs; a question that names alerts with
  events splits by kind; "from" before a day is read as the window. Seeded Demo cases carry
  their origin, and the Demo's noise funnel counts every case opened from event logs in the
  event split. An alert answer, and chat's log rows, name the detection rule, not the
  `event.module` value, on Elasticsearch sources with the default rule field, and the rule
  sheet counts a rule by its rule name on the Demo Elasticsearch source. A severity level of an
  alerts breakdown opens that level's alerts in Logs (`@role:"alerts"`); an event-logs breakdown
  opens no level view. A cited ring read (a Demo simulator or a push source) stores a ring
  evidence query on its finding, and a Demo simulator's read is recorded as an in-memory ring
  read, so the read list never shows an unfiltered JSON window. Scrolling code blocks are no
  longer landmarks, so two hunt answers in one conversation pass the accessibility check. The
  runbook settings help answer finds **Settings → Integrations → Runbooks**, and the Help
  Center's Severity breakdowns table matches the answer.

- **The Demo's New cases answer leaves open Event activity out of the work to do** (Round 20,
  REL; found while retaking the README chat figure). Asked which of the cases opened since a
  time need attention first, the Demo listed an Event activity cluster nobody had picked up and
  counted it as still open. The answer now reads the open ones in the Case Manager's Active
  scope (chat's open filter), as the open cases to triage do: its still open count and its
  list leave open Event activity out, and the lead says how many of the new cases wait in
  Event activity.

- **The daily event review in chat and in the Demo** (Round 20, the integration review;
  problems in this round's new code, fixed before release). Chat's review answer uses the Hunts
  page's words for methods and kinds, names the reviewed day and its window, and links the
  report on the Hunts page; a morning with one lead reads "1 lead"; the Demo's simulated push
  sources answer a hunt with their own sentence, and the Demo keeps the indicator hunt for
  "alerts for" an address, domain or hash and "logs from" an address. The Demo's review reports
  are never stamped after the Demo started: a Demo started before 06:00 UTC shows its newest
  report as run just before it started, and grades never come after the start; the schedule's
  day records carry the same claim and finish times as the reports, and the review shows as
  turned on an hour before its first seeded morning, so Metrics' 0 missed days is true.

- **Daily event review fixes** (Round 20, the integration review; problems in this round's new
  code, fixed before release). The review's channel sends (email, Slack, Teams, webhook,
  Telegram) count in the Health page's notification figures. A cases or sources reset during a
  scheduled run ends that day as Failed (cancelled), with its row. Promote onto an open case
  someone already owns keeps that owner, and the lead joins their case ("The lead joined case
  {n}, which stays with {owner}."); a second Promote, or one made while another is in progress,
  answers "This lead is already case {n}." (the response adds `assignee` and `assignee_kept`).
  The Schedule tab's zone warning also follows an SLA policy zone change made in Settings when
  the review has no zone of its own, and `PUT /api/settings` then writes `hunt.schedule_changed`.
  Deleting the review's last source or a sources reset pauses the review at its next tick
  (`no_sources`), and Run now answers `422 hunt_no_sources`. Report, lead day and metrics
  documents older than the report list's 90 days are removed with the index, and metrics months
  older than four. Run now's refusal reads "Run now is off: Manual runs a day is set to 0." or
  "You have used today's manual run." Every lead triage audit row names its outcome. The Leads
  tab's Reviewed column and the Standup line name the review's zone, and the Settings Daily
  event review row shows "Reading the schedule" while it loads.

- **A daily event review that resumes after a restart keeps its finished report** (Round 20,
  a review of the pull request into Testing; a problem in this round's new code, fixed before
  release). A backend that stopped after the review saved its finished report, and before the
  day was ended, resumed into the final step again: the report lost its leads, the day's lead
  rows were removed, and the lead index and the Metrics tab could count the run twice. A stop
  just after the day ended failed the job as `hunt_superseded`. A run that stopped (Demo Mode,
  its owner check, the store) and saved its failed report had the same gap: resumed once the
  cause had gone, it ran the remaining methods, kept only their leads and read Succeeded. The
  finished or stopped report is now saved once and never computed again, and a resumed job runs
  no more methods; the lead rows, the lead index and the metrics month each record the runs they
  hold, so a run counts once; a lead graded, promoted or suppressed before the resume keeps its
  row; the notice is sent once (a stop in the moment between sending it and noting it sends it
  again); the job ends with the report's own state and code; and the Intelligence export leaves
  out the metrics months' record of the runs they hold.

- **Settings repair and the Help Center** (Round 20, the integration review). A malformed
  stored `caps.max_log_reads_per_investigation` or `caps.max_log_reads_per_minute_per_source`
  reads its default instead of resetting every setting, and a write answers 422 ("must be a
  whole number from {min} to {max}"). The Help Center says Run now needs `sources:read`, every
  reader sees the Suppressions list, lead triage sits outside `budget.events_share`, and the
  Health check catalogue's failing worker links name Hunts. CI checks that the hunt use cases
  page is current. After the first question from the new chat start screen, the conversation
  waits for the message box's glide before it fades in (an ambiguous build class had dropped
  the delay).

- **The setup wizard draws one rule above the Add a source flow** (Round 20, REL); a second
  rule framed an empty band above "New source" (and "Edit source").

- **A demo started with `scripts/run-demo.sh` keeps its cache in memory** (Round 20, REL)
  unless you set `TLSOC_REDIS_URL` or `REDIS_URL` (in the environment or `backend/.env`), so
  **Settings → Organization → Health** reads "No cache server is configured" instead of
  reporting the Compose-only cache address as a cache server that is not answering. The startup
  banner says where the cache lives. A Compose deployment is unchanged.

- **The Help Center draws the Console's own fonts** (Round 20, REL). It ships the Console's
  self-hosted JetBrains Mono and Inter beside its stylesheet with their SIL Open Font License
  texts, instead of naming Space Mono and Unbounded, which it fetched from Google Fonts; it asks
  no font host, so an offline install looks the same as an online one.

- **Sources read what they say** (Round 19, SRC, the sources SPEC's S1 to S22). A failure on
  a feed's first poll page now fails the feed and leaves its cursor unchanged (a broken
  source read Active). A test with a blank URL tested the deployment's cluster, and a source
  client that could not be built (a pasted PEM CA certificate, an http address with a CA)
  quietly became the deployment's client for polling, browsing and testing: a PEM CA now
  works, a CA on an http address is ignored, and a client that cannot be built reads Error.
  Zero matching events is no longer a pass, the event count is real, and no source reads
  "ingesting successfully" with no events. "Full access" and the cluster privilege no
  longer come from the management key. Push receivers no longer read "Connection failed".
  A missing key no longer reads as a network or TLS failure. Test connection works in Demo
  Mode on the Demo copy. The syslog listener stays bound (it was closed right after binding
  and rebound with backoff), and the UDP self-check datagram never reaches ingest.
  Connection tests are audited. A source's raw poll error is redacted before any viewer
  sees it. Deleting a source clears only that source's volume counters, not every
  source's. A key lost at a restart reads as lost instead of silently becoming the
  deployment's key. OpenSearch and the Wazuh indexer read "this backend reads Elasticsearch
  only" instead of a key or network failure.

- **Source review fixes** (Round 19, SRC; problems in this round's new code, found in review
  before release). A rotated secret is recorded in the audit row by
  name; the Test panel lays a re-run check over the stored report and recounts; the Add
  flow tests the draft as it is now; the bundled driver's refused connection is classified
  as refused; the Demo push sources' insights, health figures and delivery check count the
  same held events, and their parse preview works; the Cases panel counts one aligned window
  of seven whole days; singular counts read "1 check".

- **Event activity review fixes** (Round 19, EVR; problems in this round's new code, found in
  review before release). On PostgreSQL and SQLite, Active no
  longer drops legacy or undeclared open candidates (the Event activity predicate read
  NULL for a case without an origin). An event's re-read in a later poll is counted once,
  and a quiet case saves the events it gathered on time. The Budget card names the right
  stop time. In Demo Mode the share follows the Demo budget and the bulk job reads the Demo
  stack. **Suppress similar** samples the case's own source (a push source's live-tail ring
  included) and answers `422 events_not_readable` when nothing can be read back.
  `routing.forwarded` is written only for feeds declared as Events. A save of an Event
  activity case's waiting event references that fails or is cancelled puts them back for
  the next save, instead of losing events the poll cursor had already passed, and a save
  that may have landed before it failed is counted once; an attach whose read of the case
  fails stops the poll tick before its cursor moves, so the tick comes again, and a server
  that stops saves the references once more after cancelling running investigations.

- **Logs review fixes** (Round 19, EVT; problems in this round's new code, found in review
  before release). Each explorer lane carries its page's own id, so a
  second tab never supersedes the first, and a `409` the page did not cause is retried. A
  source that is turned off is searched when the query names it with `@source`, and its
  context and single events read. The event sheet opens a surrounding event in place on
  hosts without a list. Case Evidence rows name their source and level. The Level column
  fits every level, and the open row is marked by its leading rule.

- **Trial review fixes** (Round 19, TRIAL; problems in this round's new code, found in review
  before release). A trial's days (the Cases day column and
  filter, the inspector, the projection and Over time) print as the calendar dates they
  name in any time zone; Over time names its zone (`day_zone` on the telemetry) and draws
  whole-number ticks; moving back from a library row, or History from the chooser, returns
  focus to the chooser; the governance strip names the version moved back most recently;
  the Trials panel says where a moved-back trial came from (`returned_from_version`). A
  trial view near its 2,000-record bound no longer holds the server for seconds (about 40
  seconds in a test with 2,000 classified disagreements on one side): the progress card's
  needed counts are found by binary search over the same window, and the exact McNemar
  test builds each term from the one before, both giving the same figures as before, and
  the view's and the telemetry's figures are computed off the event loop.

- **Event activity in the figures, and module values** (Round 19, the integration review;
  problems in this round's new code, fixed before release).
  - **Open figures.** The Overview's **Open cases** figure (the posture's `open_now`) and its
    windowed snapshot leave open Event activity out, as the Active scope does, and the
    explanation says so. `GET /api/metrics` carries `event_activity_open`, and **Metrics →
    Operational** reads "12 active and 3 in Event activity". The noise flow's **Open Event
    activity** is the store's count now, not the part created in the window (a dash when it
    cannot be counted). `GET /api/metrics/breakdown` takes `activity=exclude|only` for
    `kind=cases`, so the SOC operations board's **Unassigned** is a part of its **Open now**.
    An open stock that could not be counted says "could not tell open Event activity apart"
    when that is the cause.
  - **Clocks.** MTTA, dwell and MTTR start when a case left Event activity, as its SLA does,
    and a close made while a case was Event activity gives them no sample; the Mean time to
    respond trend and Team activity's time to acknowledge follow the same rule. The
    Operational MTTR tile reads the same samples, its explanation names the start "Left Event
    activity", and it reads "8 of 10 resolved or closed timed" when such closes were not
    timed.
  - **Outcomes.** A true positive classified on a case in Event activity, or graded so later,
    stays analyst ground truth; only false-positive labels of closes made while a case was
    Event activity are left out (C13 amended). Chat's `case_stats`, the dashboards' breakdown
    and the rule sheet count those outcomes as the metrics engine does.
  - **Module values.** The triage read carries `rule_kind`: `module` when the case's rule
    values come from the default rule field `event.module` of an Elasticsearch-family
    source, else `rule`. The case facts label such a value **Module** ("Logged by module
    nginx"); the Event activity tools do not offer **Send this rule's event clusters to an
    investigation** for it and say why, and the route refuses it (`409 rule_is_module`: "These
    events carry no detection rule: their rule value is the module that logged them, so
    allowlisting it here would send every event cluster of that module, from every source, to
    an investigation. Add it in Settings if that is what you want."). The allowlist confirm
    names the value and says it reaches every source; **Suppress similar**'s confirm and the
    drafted proposal's rationale name the module.

- **Demo seams, the trial preview and record wording** (Round 19, the integration review;
  problems in this round's new code, fixed before release). The seeded Demo writes the role
  split and the routing counters with its Event activity cases. In Demo Mode, **Why is this
  waiting?** and the case list's routing mode read the Demo settings. The Start trial and
  Move back to trial preview leaves Event activity out of its read, its population, its pace
  and its median cost. A sources or factory reset forgets the cleared sources' receiver
  states. Chat's trends chart, its note and the noise funnel say records and record counters
  where the counter counts records. An Event activity case's Evidence says "Events received",
  "53 events" and "Input events" (records, for a case built from both kinds). The Demo inbox
  follows what the product sends: an item in the Assignments category ("A case was assigned
  to you"; a live case assignment writes no Inbox item) only for the account that owns the
  case it names (none in the stock Demo), a mention that is a real thread message by a
  teammate with its activity entry and delivery rows (never mentioning its author, and
  absent with sign-in off), and the escalation dated when it happened. The stock Demo's
  inbox therefore holds three items with sign-in on and two with it off, one of them the
  system line, which names no case.

- **Logs on push sources, source figures and Demo data** (Round 19, the integration review;
  problems in this round's new code, fixed before release). Search in Logs and the entity
  keywords (`@ip`, `@user`, `@host`, `@domain`, `@hash`, `@url`) read push and Demo sources,
  so a push-source case's own events are found, and `@role` matches each row's role there, as
  the Role split counts it. A Logs rule name opens the rule its cases are counted by (the
  compact row's additive `rule_id`), and its accessible name holds both the shown name and
  that rule. A source's **Open cases** counts every case open now, whenever it was opened,
  less the Event activity waiting. The Demo Elasticsearch source's **Feeds** tab lists its
  two declared feeds. A held Demo source's **Events in 24 hours** is the rolling 24 hours
  that Logs reads, also for a Demo push source whose counters hold it. On a source with
  several feeds, a test's volume warning names the feed it is about. The Settings Demo panel
  says its counts are what each simulated source sent since Demo mode started. A Demo trial
  record is never sampled before its case existed; its skips and its cap day fall on days
  with records, and the Demo trial's cases a day equal its capped day's separate
  investigations.

- **Console seams, one event table and time zones** (Round 19, the integration review;
  problems in this round's new code, fixed before release). A source page's **Events** tab
  is drawn by the one event table over the Logs explorer's search, so a module is never shown
  as a rule, and it does not read a source that cannot list its events ("This source cannot
  list its events.", with nothing to try again); the unused Browse logs sheet is removed.
  Case Evidence names each day of its events, the first one too, and when the events span
  days each row's name says its day; the event sheet's **Surrounding events** do the same.
  The event table's time header wraps a zone with minutes (UTC+5:30) instead of cutting it.
  The case Summary's **Activity** follows the viewer's time zone and names it. The
  navigation's Approvals count refreshes after a proposal drafted from a case or Auto-tuning
  and on each Approvals list load. The case header draws `open` with the neutral circle.
  Logs shows why a source was not searched behind a focusable **(?)** and links a source that
  failed or was not searched to its page on **Test**. Saving a source no longer declares a
  disabled feed with no role as Events. The Active Risk Index explanation says how many open
  Event activity cases it left out, and the KPI glossary and its help say they are left out.

- **The integration review's leftovers** (Round 19; problems in this round's new code, fixed
  before release).
  - **Open figures.** The SOC operations board's **Open cases by status** chart leaves open
    Event activity out, as the **Open now** figure beside it does, so the board shows one
    Open now. Chat's open figures follow Open now: `case_stats` with the open filter counts
    the Case Manager Active scope, and `open_now` (in `case_stats` and in the posture answer)
    leaves open Event activity out. Asked for `event_activity_open`, the open filter counts
    every open case, open Event activity included, and chat is told that this count minus
    `event_activity_open` is the Active scope. Without the open filter, the window's own
    case count still counts every case.
  - **Timing help.** The MTTA, MTTR and dwell help on the Overview, **Metrics →
    Performance** and the dashboards' **Response timing** says that a case that left Event
    activity is timed from when it left, and a close made while a case was Event activity is
    not timed.
  - **The allowlist action waits.** On an Event activity case, **Send this rule's event
    clusters to an investigation** stays disabled until the case's triage read says whether
    its rule value names a module.
  - **Demo and source figures.** The Settings Demo panel reads the Demo Elasticsearch
    source's figure as the events it holds ("N events held"), not as sent. A Demo push
    source's 24-hour bars and its **Events in 24 hours** come from the same held events. A
    source page's **Events** tab no longer offers **Open in Logs** when the source cannot
    list its events. A real source that could list its events but is read while Demo mode
    is on says that the Demo view reads only the Demo sources; a source without the browse
    capability keeps "This source cannot list its events."
  - **Words.** A rule link in a chat answer whose text is not the rule value is named "Open
    rule <shown> (<value>)", so its accessible name holds what it shows (WCAG 2.5.3). The
    events per minute, noise and Agent improvement reasons say record counters, as chat and
    the Console do. The rule sheet words a rule's matched records by what they are: alerts
    when every counted record comes from an alert feed, events when every one comes from a
    feed that declares the events role, and records when they are mixed or not known (a
    source without feeds, a feed without a declared role, or a push source without a
    declared role). `GET /api/rules/summary` carries the additive `alerts.record_kind`.
  - **Clustering.** **How this case was clustered** counts every member of an Event activity
    case beyond the 1,000 references it keeps (`input_count` uses `member_count`; additive
    `input_listed`). It says "The case lists its newest N of M events; every one is
    counted.", and every figure on the card uses the same thousands separators. The Noise
    lineage row says the same and calls the inputs persisted only when the case lists every
    one.

- **An open dropdown list no longer leaves focusable controls behind it** (Round 19, the
  integration). While a select's list is open the rest of the page is inert, so the
  accessibility checker reads no focusable control behind the list; the page is restored
  before focus returns. The source page's sticky save bars are opaque, and the Test options
  popover is named.

- **Enter in the command palette opens the first row on screen** (Round 18, UIX). Typing
  "case" left the selection on a Settings row below the case hits, "audit" on Storage &
  retention above the Audit log, and "000046" on a chat row below the case. Pages whose name
  is the query, starts with it or has a word that starts with it now lead (at most five),
  the selection follows the first row on screen when the search results arrive unless you
  moved it, and each opening of the palette starts afresh.

- **Case Manager on a phone opens the queue** (Round 18, UIX). Below the 1280px desktop
  split the page opened the first case on arrival, so the queue never showed; it now opens
  the queue, a link that names a case still opens it, and the split still opens the first
  case.

- **Queue rows show the status whole** (Round 18, UIX). The case number sat before the status
  and never gave way, so most rows read "Investigat..."; the second line now reads severity,
  risk, status, then the number, which shows only its trailing digits below a 26rem queue
  when every loaded number shares the same prefix. The whole number stays in the row's
  accessible name and title.

- **The Metrics Operational range controls what it says** (Round 18, UIX). The header's "Last
  7d" picker changed only LLM spend while every other figure read all time; on the
  Operational tab the picker now sits on the LLM spend module (still the one Analytics range,
  shared with Cost and the other tabs, where it stays in the header).

- **The readable query of a read by event id is escaped** (Round 18). The Elasticsearch
  connector rendered each id (and a qualified read's index) into `_id in ("...")` unescaped,
  so an id holding a quote read as an extra clause in the Query view and in the audited
  `query_text`, while the request matched one literal id. Every id and index is now escaped
  as the other renderings are.

- **A fresh sign-in checks the second factor** (Round 17, R17-SIGN review). For an
  account with two-factor sign-in, `POST /api/auth/reauth` now needs a current
  authenticator code (whose time step is spent) or a single-use recovery code (which is
  spent) beside the password, as sign-in does: no code answers `401 reauth_required` with
  `reason: code_required`, a wrong one `reason: bad_code`, counted toward the same lock as
  sign-in, which then answers `429 mfa_locked`. Before, the route checked only the
  password, so a session with the password alone passed every fresh-sign-in gate of such
  an account. The **Confirm your identity** dialog shows the code boxes, as many as the
  `mfa.digits` setting asks for (and **Use a recovery code instead**), only for such an
  account, and a fixed sentence for each refusal. An account without two-factor signs in
  again with the password alone, as before. The request takes an optional `code` field,
  and the signed-in `GET /api/auth/me` user carries `mfa_digits`, the code length.

### Deprecated

- **`POST /api/connectors/test`** (Round 19, SRC). The route keeps its answer shape
  (`{ok, message, detail?}`) and now builds its client from the one connection it resolves,
  like a saved source's, audited as
  `source.tested` with the group `legacy`, refused with `409 source_demo_active` while Demo
  Mode is on, and marked deprecated in OpenAPI. Use `POST /api/sources/test`.

### Removed

- **Retired Console pieces** (Round 19). The `SourceEditor` dialog, the `UnifiedLogsSheet`,
  the Round 18 `LogEventSheet` (the View event sheet; the one `EventSheet` replaces it), the
  Sources list's **Browse logs** row action and the unused `SourceLogsSheet` it opened
  (**Open in Logs** and the source page's **Events** tab replace them), `lib/connectors.ts` (its
  unused save path could write the deployment's own Elasticsearch secrets for a primary
  source), `lib/log-row-keys.ts`, the Audit page's own custom range and the Team range
  control (both replaced by the shared picker), the unused `Eyebrow` primitive and the
  unused top side of the sheet.

### Security

- **Agent log reads are audited before they leave** (Round 20, LOGS, #2). Every log read by
  chat, an investigation, the daily event review or a trial investigation writes its `ES_QUERY`
  row before it is sent; a read whose row cannot be written is not sent ("Not read: the audit log
  could not be written"), and no more than five sample rows of a read reach a model, fenced
  (#9).

- **Lead triage and report reads keep the read rules** (Round 20, the integration review, SEC-1
  and SEC-3). `GET /api/hunts/reports/{run_id}` empties the event references of a lead's AI
  note, as it does every other event reference, for a caller without `sources:read`. Lead
  triage tells the investigator about the whole re-read of a lead (up to 50 events: how many,
  over what time, which kinds) and shows it at most five of them as sample rows, the earliest
  five, as every case cluster is sampled.

- **A key goes only to its own address** (Round 19, SRC, D38, #1). One connection resolver
  (`es/source_connection.py`) decides, for every source client, which address it talks to
  and which key it may send: a saved key, or the deployment's read key, is sent only to the
  address it was saved for (an environment-provided per-source key, `CONNECTOR_SECRETS`, is
  bound to a source id instead; see the known limitations), and a client that cannot be
  built never falls back to the shared one. Before, a draft could send a saved key, or the
  deployment's read key, to any address it named, so anyone with `sources:manage` could read
  a write-only secret.
  Changing a keyed source's address needs the key for the new address (`422
  source_key_required`, nothing written), and a settings write cannot move a keyed source;
  choosing the deployment's connection clears the source's own key. A source save never
  re-points the deployment's own Elasticsearch connection. A link-local address (the range
  cloud metadata services use) is never contacted, however it is written (see the
  integration review fixes below).

- **Too-powerful keys are refused** (Round 19, SRC, D9). A source key that is `elastic`,
  `kibana_system`, a superuser (or OpenSearch `all_access`), or that can write, delete or
  manage on a feed's pattern, is refused when a new or changed connection is saved (`422
  source_key_too_powerful` after one `source.key_refused` audit row; nothing is written),
  but only on positive evidence from the identity and privilege checks: "not permitted to
  check" is a warning, and so is the cluster `monitor` privilege alone. A saved source with
  such a key keeps polling, with an Error finding and a banner. A refresher re-checks a
  saved key once its last check is older than six hours (started by the health read, a minute
  after startup and after a source is rebuilt; at most once per source per six hours)
  (`source.key_checked` rows, never in Demo Mode). The save itself is
  atomic: `POST /api/sources` takes `secrets` and `expected_updated_at` (`409
  source_changed` when someone saved since) and answers `key_check`.

- **The key-address rule holds on every path** (Round 19, the integration review, SEC-1 to
  SEC-6; found in the merged tree and fixed before release).
  - **One address for the check and the connection.** A source URL that parsers read
    differently (a backslash, a space or a control character, or a percent-encoded or
    non-ASCII host the driver would rewrite) is refused: "The URL cannot be used: its address
    can be read more than one way. Remove any backslash, space or unusual character from
    it." A source client is built from the address the checks compared, never from the URL
    as typed, and no userinfo reaches the driver.
  - **Link-local however it is written.** A link-local address written as IPv4-mapped IPv6
    (`https://[::ffff:169.254.169.254]`) is refused like the plain form. An IPv4 address
    written as one number, in hex or octal, in a short form or with a trailing dot
    (`http://2852039166`, `http://0xa9fea9fe`, `http://169.254.43518`) is refused: "The URL
    cannot be used: its address is a number in an unusual form. Write an IPv4 address as four
    numbers separated by dots, for example 10.0.0.5."
  - **The legacy test.** The deprecated `POST /api/connectors/test` builds its client from
    the connection it resolved, so a draft that names a new address is read with the draft's
    key only, and a rotated key is tested with the new key.
  - **Type changes, settings writes and resets.** A source's saved key cannot follow its
    address through a type change, on `POST /api/sources` or `PUT /api/settings`. A settings
    write that removes a source clears its in-memory credentials, as Delete does. A sources
    reset restores the in-memory source credentials to a copy of the environment's values, so
    a key set later under an environment-provided id never survives the next reset.
  - **No key in a source's config.** A new or changed source key (`es_api_key`) sent in any
    source's config goes to the in-memory secret tier, never the stored document, and `PUT
    /api/settings` refuses one (`422 source_secret_in_settings`: "Source 'corp' carries a key in its
    settings. Enter a source's key on its source page."). Every response that lists sources
    (`GET /api/sources`, the save and delete answers, `GET` and `PUT /api/settings`, `GET
    /api/settings/sources`) leaves out the source key and every config field the connector
    marks secret, as the audit rows do. A type change never carries a secret field of the old
    type into a config the new type would show, and a secret field stored in a config is
    cleared only with `secrets: {"<field>": null}` on `POST /api/sources`.
  - **The deployment's keys stay at its address.** `POST /api/setup/secrets` refuses to move
    the deployment's Elasticsearch URL to another endpoint (`422 deployment_key_required`,
    "Enter the Elasticsearch keys for this address, or clear them, in the same request. A key
    is never sent to a new address.") unless the same request names the read and management
    keys (a value or `null`) for each key held, and no source uses the deployment's address
    with a key of its own.

- **Log pattern matching runs in linear time** (Round 19, EVT). The Python match the Logs
  explorer uses for push rings and the Demo simulators turned a `*` pattern into a
  backtracking regular expression, so a crafted query over sender-controlled log text could
  stall the backend for a minute. It now finds each segment in order, in linear time.

### Upgrade notes

- **Investigator log access** (Round 20, LOGS). Investigations keep the original access
  (`investigator_logs.mode` `v1`) after the upgrade; reading all sources is opt-in. Two things
  change on the default path too: every investigation read now writes an `ES_QUERY` audit row
  before it is sent and an outcome after it, so the audit log grows by about one row a read,
  and chat, investigations, the daily event review and trial investigations share
  `caps.max_log_reads_per_minute_per_source` (120 a minute per source in each backend process),
  so a read over it reports "Not read: the source is busy." instead of being sent.

- **The daily event review** (Round 20, HUNT) stays off until someone with `hunts:manage`
  turns it on from the Hunts page after a passing source test. The built-in roles hold the new
  `hunts` grants (SOC manager all three; tier 1 and tier 2 analysts and responders `read` and
  `run`; auditors `read`); while role-based access is off the review applies role floors of its
  own (`403 hunts_role_required`). `PUT /api/settings` refuses a change to `hunting` (`409
  hunting_moved`); use `PUT /api/hunts/schedule`. `POST /api/jobs` refuses the `hunt_run` kind
  (`422 hunt_run_not_submittable`).

- **Storage** (Round 20). One new key-value namespace, `hunts` (the review's schedule, reports,
  lead index, lead day documents, metrics months and suppressions): the cases and sources resets
  remove its reports, leads and metrics and keep the schedule and suppressions, and the factory
  reset clears it. No SQL migration and no new index or table. On Elasticsearch the existing
  additive cases mapping extension adds `evidence.event_refs` (an object of keyword fields),
  `evidence.read_refs` (`keyword`) and `evidence.queries` (stored, never indexed; left out of a
  case when the mapping cannot be proven), and the config mapping extension now adds every
  missing property of the config mapping, among them the eight opaque `hunt_*_json` fields as
  text that is never indexed. A property that exists is never changed, and
  `deploy/mappings/tlsoc-agent-cases.template.json` matches.

- **Source keys and addresses** (Round 19, D38). A key is sent only to its own address, so:
  a source with its own URL that relied on the deployment's read key reads **Error** until
  it gets its own key; a source whose connection settings could not be used, which was
  silently reading the deployment's cluster, now reads **Error** with the reason; a CA
  certificate on an http address is ignored; a key lost at a restart shows as lost on the
  source until it is entered again; changing a saved source's address needs the key for the
  new address. A saved source whose key is too powerful keeps polling with an Error finding.
  Saving the primary source no longer rewrites the deployment's own Elasticsearch connection
  (the retired `SourceEditor` did), and choosing the deployment's connection on a source
  clears that source's own key. For scripts and API clients:
  - a client that changes `es_url` to another endpoint through `POST /api/setup/secrets`
    must now send, for each read or management key the deployment holds, the key for the
    new address or a null to clear it, and no source may use the deployment's address with
    a key of its own; otherwise it answers `422 deployment_key_required` and nothing
    changes;
  - a new or changed source key (`es_api_key`) sent in a source's config goes to the
    in-memory secret tier at that save, so it is entered again after a restart like every
    other source key, and `PUT /api/settings` refuses one (`422 source_secret_in_settings`);
    a key stored in a config before the upgrade keeps working, unseen, until it is replaced
    or cleared;
  - a secret field stored in a source's config (a RabbitMQ URL, a webhook token) is no
    longer cleared by sending it empty or leaving it out; clear it with `secrets:
    {"<field>": null}` on `POST /api/sources`;
  - a webhook that holds a source key in its config and is turned into a pull type needs
    the key for its address, or `secrets: {"es_api_key": null}`, in the same save;
  - an IPv4 source address is written as four decimal numbers.

- **Event routing** (Round 19, EVR). Only deployments with a feed explicitly declared as
  **Events** change: their event clusters now go to an investigation on a signal instead of
  on the routing score, and the rest wait as Event activity. The upgrade sets
  `events_routing.mode` to `signal`, and Settings → Advanced → Event routing says "Changed on
  upgrade" until an admin changes the mode or chooses **Keep On a signal**. To restore the
  Round 10 behaviour choose **On the routing score**. Feeds that declare no role keep the
  routing score in both modes; the same group lists their sources (with
  **Role not declared** on the Sources list), so you can set each feed's role. Event
  investigations stop at 60% of the AI budget by default (`budget.events_share`; 1.0 turns
  the share off). Noise counters from before the upgrade have no alert and event split, and
  an open candidate from before the upgrade gains its origin on its next event-born attach.

- **Times follow your time zone** (Round 19, UIF and UIX). Audit times, once UTC by
  default, follow the Appearance time zone (Local by default); the Audit log offers an
  earlier UTC choice back once.

- **Storage** (Round 19). One new key-value namespace, `source_tests` (each source's last
  test report and key check), which the sources reset and the factory reset clear; no SQL
  migration and no new index or table. On Elasticsearch the cases index gains
  `member_count` (`long`) through the existing additive cases mapping extension (a property
  that exists is never changed), and `deploy/mappings/tlsoc-agent-cases.template.json`
  matches it.

## [0.2.0] - 2026-12-02

The first release of the 0.2 line, and the first since v0.1.1 to carry the work built on
`Testing` after 0.1.12, the never-tagged 0.1.13 candidate included. It brings Workspace Chat
without per-question limits, with dynamic suggestions and reports; a Dashboards library; an
Audit log you can search and export; rule sheets; one Runbooks feature in place of playbooks;
a switch for role-based access; Team activity; screenshots on cases and a random review of
automatic closes; and, new in this release, the AI agent's work shown live on a case, a
segregated Case Manager with six tabs and a case facts inspector, a quiet sign-in page,
numbers that explain themselves on hover or click, every stored case record reachable, What's
new and a Communication page, 75 bug fixes and the Apache-2.0 license. Compatibility changes:
writes to `/api/playbooks*` answer `410 runbooks_moved` while its reads stay for one release;
`PUT /api/settings` answers `409 rbac_switch_moved` when it would change `rbac.enabled`;
`playbooks:*` grants map onto `runbooks:*`; `AUTH_TOKEN_HOURS` is capped at 144; with
role-based access on, every read needs its read grant; an account flagged to change its
password must do so before any other request; `POST /api/auth/refresh` is deprecated; and chat
sits outside the AI budget. Upgrade steps: set
`AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in `.env` before the bootstrap,
which refuses to run without it; on PostgreSQL the first start widens `audit.id` to `bigint`
in place, and a very large audit table can be widened beforehand in a maintenance window; on
Elasticsearch the backend now adds the audit and cases mappings itself, and the manual audit
template step is needed only when it logs that it could not. Rollback boundary: an image-only
rollback keeps the data, but the earlier build drops the fields it does not know when it
rewrites a document (recorded risk inputs and second-factor lock counters), the read grants
and the server-side forced password change revert while it runs, and the widened column
stays. A rollback to v0.1.1 also resets every setting it does not model at its graceful stop,
so note the settings you changed first. Updater protocol 1, signed-plan schema 1, state schema
1 and the frozen Compose base are unchanged.

### Round 16

Ten operator asks: show when the AI agent is working on a case, give the Case Manager its
space back and segregate it into one question per region, a quiet sign-in page, every number
explainable on hover or click, every stored case record reachable, a What's new screen and a
Communication page that tracks every release, every confirmed bug from an application-wide bug
hunt (81 ids, 75 fixes, 6 merged duplicates), version 0.2.0 under the
`ARYDESTROYER/Kavach-AgenticSOC` identity, and the Apache-2.0 license. `decide()` and
`engine/risk.py` are byte-identical, there is no new model call, no new index, table, KV
namespace or SQL migration (the new fields are additive and defaulted; on Elasticsearch the
cases mapping gains two properties additively, and the shipped client now applies the earlier
additive audit mapping upgrade too), and no new runtime dependency. Bug ids refer to
`docs/research/2026-11-round16/review/bug-hunt.md`.

#### Added

- **See the AI working on a case.** While the AI investigates a case:
  - the case header shows "AI working · m:ss", or "AI queued" while the run waits for an
    investigation slot, then "AI finished". A run that failed or was stopped ends as "AI
    stopped", in a neutral colour with an alert mark, and its popover is titled "AI
    investigation stopped". The chip keeps its words on any strip 30rem wide or wider,
    where the AI verdict's label, the owner's name and the SLA make room first and the
    status words always stay on the line. On a phone it shows the ring with the word "AI"
    and no clock, so a still ring under reduced motion is never alone. Select it for the
    five steps, who or what started the run ("You started it", "Started by a person", or
    the automatic origin), the time against the investigation cap, and a link to its steps
    in the Audit log;
  - queue rows show "AI working" or "AI queued" in place of the status mark, at every queue
    width. In a narrow queue the status words, the outcome badge and the severity word step
    aside for it; the row's accessible name, the leading glyph and the case header keep all
    of them. The row's accessible name ends "AI investigation running" or "AI investigation
    waiting", with no elapsed time; the header chip has the clock;
  - the Case Manager navigation item counts the cases the AI is investigating, and the queue
    band says how many new alerts it is investigating;
  - close, resolve, the bulk close and the bulk Acknowledge and Set status dialogs say that
    the run's result will replace what you set now. Nothing is blocked. When the run ends,
    the note names the verdict ("The AI investigation finished with the verdict Needs human
    review. Check it before you close."), or says the run stopped or could not finish and
    the case was not changed. No finish message covers the dialog while its note shows;
  - Take action shows Reinvestigate as unavailable while a run is queued or running and says
    why, and the header dims the verdict the run will replace;
  - W opens the AI investigation tab at the live trace while a run is under way, and the
    case's live narration ends with "Investigation finished". The open trace updates every
    few seconds while the run is under way and does not blank when it ends, and the tab's
    count is the AI's own steps, the same number as the trace's "N AI steps".
- **Notices when a run ends.** The person who started a manual run (Reinvestigate, or Run
  investigation on Entity investigation) gets a toast and an Inbox item when it finishes. A
  person whose close an AI run replaced gets an Inbox item, and the change is recorded as a
  `case.close_replaced` audit row. When that close was made on the case you are looking at,
  while the run was queued or running, the page says so in a warning: "The AI investigation
  replaced your close of CASE-0042. Status: Open · awaiting analyst. Your disposition and
  note are kept." The Brief's People lane says it too: "The AI investigation then replaced
  the close.", also after a move to Resolved from the status menu. A close made before you
  reinvestigated the case is not replaced, so the finish message gives the new status. The
  end of a run is said once: when the finish message or the case's own close or status
  dialog says it, the header chip does not say it again. The notices name the needs-human
  verdict "Needs human review", as the case does.
- **Every number explains itself.** Hover a risk score, verdict, severity, priority, SLA,
  cost or dashboard figure for a one-line formula with the real numbers. Click it, press
  Enter or Space, or tap it for the full calculation: inputs, each step, rounding, where the
  numbers came from, caveats and Copy calculation. Queue rows show the formula on mouse hover
  only; the keyboard path is the header chip.
  - Every new risk score records what it was computed from: event count, time span, rule
    types, the reputation and where it came from, the asset match and the weights in force,
    so the calculation reproduces the stored score after the case gains events or the
    weights change. A case scored earlier says "not recorded" and shows today's weights,
    labelled as such.
  - The Decision card and the decision step show the decision as it was recorded: when it
    was made, what code decided, why, both auto-close conditions with their numbers and the
    thresholds the gate compared. They say when today's policy would decide differently. A
    case decided before this release shows a decision re-derived with today's policy,
    labelled as such.
  - New case clocks: First event and Time to detect.
  - The Cost page explains per call, per 1K tokens and tokens per call; Auto-tuning and the
    auto-close review explain their Wilson intervals; Alert reduction shows its arithmetic.
  - On Analytics, Average risk, Incident yield, Escalation rate, Containment and the
    Posture SLA strip open their inputs, and so do the cells of a dashboard KPI strip and
    the Team activity median. Every calculation an explanation prints gives the result it
    prints.
  - A dashboard change chip names both values and both windows. A chip beside a rate or a
    time is a relative change, (now - before) / before x 100, and says it is not percentage
    points; a rate chip also prints the counts behind both windows, such as "69.64% (39 of
    56 verdicted cases)". A chip beside a count is the difference of the two counts.
  - Human vs AI counts and shares explain their base, the closed cases of the window, and
    the whole-percent rule: each share is rounded down and the points left go to the
    largest fractions, so 45 of 62 is 72.58%, shown 73%. The donut snapshots add the
    severity counts to the centre number and give each legend share.
  - The Noisiest rules FP rate is the lower end of the Wilson range for the analyst-graded
    cases, with the z the tuner uses, so 30 of 30 reads 89%, not 100%. Auto-close health,
    spend per investigated case, SLA attainment and the strip cells that read "at least"
    open their calculation. Cost explains Total cost, Tokens and LLM calls as the sums of
    the per-model rows, and Today as the spend since midnight UTC.
  - The Standup explains every figure: the strip counts and their change, each queue row's
    risk and age, the SLA totals per priority, each breached line's overage, the workload
    counts, the action items and the handoff sign-off. The report sends these inputs to the
    page only; the summary sent to the AI model leaves them out.
  - On Agent effectiveness, each outcome tile works both windows from their counts and the
    change from the figures the server compared; the agreement, correction and turnaround
    figures explain themselves when the server sends their counts, and a figure with no
    prior window says "no comparable prior figure". The definitions use plain words.
  - On Team activity, the median time to acknowledge lists the times it is taken from (up
    to 200 around the middle) and works the median from them, a person's own median says how
    many cases it covers, and People active names each person it counted (a sign-in
    counts).
  - "Why was this investigated?" prints the routing score with two decimals and its
    weighted sum, for example (0.25 x 58.56 + 0.20 x 9.69 + 0.15 x 20) / 0.60 = 32.63, and
    says the reading uses today's settings.
  - The SLA panel adds Time left (rounded down, as the due line shows it) and Over by, and
    the AI confidence says it was reported by the AI with its verdict, naming the run when
    the decision recorded its gate.
- **Dashboard figures show the cases behind them.** `GET /api/metrics/explain` returns the
  cases behind MTTA, MTTR, dwell, MTTD, the Active risk index, the AI-verdict false positive
  rate and SLA attainment, computed from the same population with the same code as the
  figure, up to 200 cases centred on the median (the case rows need `cases:read` and respect
  row-level data scope). Response times open a panel with the median, p90, mean and count;
  **Show all** lists the cases with the median marked; MTTR is split by who closed each case.
  `GET /api/metrics` adds `mttr_lifecycle` and `mttr_by_decider`, and every all-time metrics
  payload says when its cases were read (`generated_at`, `case_population`).
- **Every case record is one click away.**
  - The Evidence tab lists the raw events behind a case, read again from their own source a
    page at a time (`GET /api/cases/{id}/events`, needs `cases:read` and `sources:read`). On
    Elasticsearch, OpenSearch and Wazuh it reads each event by its index and id together, so
    copies of the same id in other indices of the data view never hide it. It says plainly
    when events aged out, when a push source kept no copy, or when the source could not be
    read. One event opens in a side sheet with Table and JSON views, Copy, an
    NDJSON download and Open in Logs. Reading events writes one "Case events viewed" audit
    row per person and case every ten minutes.
  - The investigation cost in the case facts opens every AI call behind it
    (`GET /api/cases/{id}/usage`, needs `cases:read` and `cost:view`): role, model, tier
    (Standard, Flex or Batch), tokens, latency, attempts and an Estimated mark, with each
    call's cost formula in its own numbers, where its price came from and the build that
    wrote it. A price estimated from the model family, or the default price for a model not
    in the price table, says so. A call whose recorded cost differs from its rates says so.
    Case chat and runbook AI help each have their own line, so runbook AI help is no longer
    counted as case chat; the route adds a `runbook` total beside `pipeline`, `chat` and
    `other`.
  - **View all fields** shows every stored field of a case in a searchable tree, with Copy
    JSON and Download; costs are left out without `cost:view`.
  - A finding shows its whole text with More, and Cites N events opens the events table
    narrowed to those events. A case waiting for an investigation says why and opens the
    gates behind it; a case on hold shows its recorded reason; History shows status reasons,
    resolution notes, events attached later and the reason each automatic decision
    recorded, and a long note shows three lines with Show more; trace steps open Details
    (model, latency, tokens, cost, tool input, query and tool output, marked untrusted), and
    the decision step says "No model call. Code made this decision."; gradings open their
    full record; indicator reputation lists each provider and how the scores were combined,
    beside the reading at investigation.
  - A confirmed runbook step that started from an AI draft says so, with the model and the
    time, and **Show the AI draft** shows the draft as the AI wrote it.
  - Every new usage ledger row records the rates behind its cost (input, output, cache read
    and cache write per million tokens, the cache-write TTL and the price basis: catalog, an
    operator override, a self-hosted model, the mock provider or Demo Mode). Older rows have
    no rates.
- **What's new and Communication.** A release tracker under the new Communication navigation
  group (Inbox and What's new), with highlights grouped by update, an area filter, search,
  links to one highlight, "New to you" marks and the earlier release records. A short welcome
  appears once after each update, after sign-in and never over another dialog or an open
  record. A new account starts with it marked seen, so it is not welcomed to changes made
  before it existed. **Show What's new after updates**, on the page or in
  **Settings → Account → Appearance**, turns it off. Acknowledging it is audited as a
  preferences change. The release badge links to What's new for the running version, and the
  Help Center has a What's new page generated from the same notes, which chat's product help
  reads. It lists every change since 0.1.1: twelve dated updates for 0.2.0 and an entry for
  the 0.1 line. 44 of the 66 highlights of 0.2.0 have a screenshot, up from 18, each new one
  in a light and a dark capture.
- **AI runs on the server.** `GET /api/investigations/active` (needs `cases:read`) lists the
  queued and running runs, the runs that finished in the last two minutes, how many runs on
  new events have no case yet and the investigation slots in use; the requester's name is
  shown only to a holder of `users:manage`. `case.investigation` frames carry ids and enums
  only, on the `cases`, `cases:{id}` and new `investigations` topics. The registry is held in
  memory by one backend process (`process_local: true`); Demo Mode keeps its own.
- **License.** Agentic SOC is licensed under Apache-2.0. Each image carries the license text
  and the `org.opencontainers.image.licenses` label, and the README lists the third-party
  notices (the OFL fonts, the Unicode data and the MITRE ATT&CK corpus).
- `GET /api/diagnostics/health` adds `case_population` (when the case figures were read) and
  `event_loop` (the worst and 99th-percentile event-loop lag over the last minute).
- `GET /api/cases/{id}/triage` adds the auto-close policy for the case's verdict, the case's
  SLA reading (the same clock rules as SLA attainment) and, for a holder of `settings:read`,
  the internal network range that holds the entity. `GET /api/cases/{id}/rationale` adds
  `returned`, `rows_total`, `rows_total_relation` and `truncated`, and the
  `GET /api/cases/{id}/forwarding` explanation adds the routing score and the floor, with
  its weighted terms and weight sum (`routing_terms`, `routing_weight_total`).
- `GET /api/metrics` adds `avg_risk_case_count`, how many scored cases Average risk
  divides by, and the posture comparison of a rate adds `numerator`, `denominator`,
  `prev_numerator` and `prev_denominator`. `GET /api/tuning/recommendations` adds
  `wilson_z`, the Team activity read adds `ack_sample_seconds` and `ack_sample_offset` (at
  most 200 sorted times around the median), and the Standup report's rows carry the inputs
  their explanations need. All of these are additive.
- Release checks: `scripts/check_version.py` requires the What's new notes file for the
  current version (`docs/releases/notes/<VERSION>.json`) and the license label on all three
  images. On `main`, a `v*` tag or a pull request into `main` it also requires an empty
  `[Unreleased]` section, notes marked released and dated like the dated CHANGELOG heading
  with every update dated, and a GitHub Release body of at most 100,000 characters.

#### Changed

- **Version 0.2.0, documentation line 0.2.** The never-tagged 0.1.13 candidate folds into
  0.2.0. The installed Help Center moves to `/docs/0.2/`; every page under `/docs/0.1/`
  redirects to the same page of 0.2 and keeps the part after `#`, so saved chat citations,
  report links and bookmarks still work. Release plans admit source versions
  `>=0.1.1,<0.3.0`.
- **New repository identity.** The repository is `ARYDESTROYER/Kavach-AgenticSOC`: the update
  trust root, the GHCR namespace, the OCI source label, the release-discovery default and the
  public docs address. A saved Updates & releases preference that names the former repository
  reads as the new one (compared ignoring case after the usual clean-up); forks are kept.
  Artifacts of v0.1.12 and earlier stay valid under the former identity, and old Pages links
  answer 404 because GitHub does not redirect project Pages after a rename.
- **A segregated Case Manager.** The queue and the case start right under the top bar: there
  is no page header, and Live, Refresh case queue and About Case Manager sit beside the queue
  scope (in the view menu on a queue narrower than 400 px). Each row starts with its severity
  symbol, which becomes the row's checkbox when you point at the row, select a case or use a
  touch screen. The risk number is plain text. `[` folds the queue to a narrow strip with
  Show queue, Previous and Next, and the choice is kept in this browser. With no case open,
  the pane offers up to three counted shortcuts into the queue. The default queue width is
  28% of the board, between 340 and 520 px. The shortcuts sheet lists `[`, `]` and W.
- **Six case tabs, one lane each, with Chat last**: Brief, Evidence, AI investigation,
  Response, Activity and Chat, on Alt+1 to Alt+6. Alt+2, Alt+4 and Alt+5 now open Evidence,
  Response and Activity, and Chat moves to Alt+6. Old links to the Timeline and Threat context
  tabs, and to the what happened, threat context and related cases sections, open Evidence.
  The Brief opens with the runbook's next step and four lanes (Evidence, Assessment, Decision
  and People) that never repeat the header's facts; Response holds the runbook and the case's
  tasks for everyone. The AI lane is called Assessment, so it no longer reads "AI AI", and
  the People lane names the newest status change or runbook step a person made ("Runbook
  step done by asha.iyer, 12m ago"), or says "No status change by a person yet."
- **A compact case header.** It is 118 px for every case: a title row with the primary
  action, Take action, Ask AI, More options, the case facts toggle (`]`) and Back, and a
  one-line meta strip with the case number, severity, status or outcome, risk, AI verdict,
  owner, SLA and the review chip. The review sentence moved from a header band to the review
  chip and the Brief. On a phone the case shows one Back control.
- **Case facts are an inspector** beside the tabs from a 52rem pane, or a side sheet below
  that, shown or hidden with `]`, with six sections that open and close (each viewer's
  choices are kept; Record starts closed). It replaces the facts rail.
- **The Brief's Decision lane and the case History** say in plain words who settled the case
  and how, from one set of sentences ("Escalated by the system.", or "Sent to an analyst by
  the case policy. Auto-close is off for this verdict."), and never show the engine's raw
  rationale. The raw decision record is in Policy inputs, word for word. On a case a person
  closed, the lane keeps the name Decision under its Analyst tag, shows what the policy
  recorded before them and no longer repeats the person or the outcome. In the case facts,
  the Outcome of a case nobody has classified reads "Not classified yet".
- **A quiet sign-in page.** One column on the Console's own colours with a soft wash in the
  organization accent and one short entrance; nothing moves after the page settles. The
  heading names the organization ("Sign in to Acme SOC"); "Welcome back" appears only on a
  device that remembers you. Continue is always shown and errors sit under their field.
  Single sign-on buttons say "Sign in with Google", "Sign in with Microsoft" or the provider's
  name, full width. The appearance control has three buttons. The six code boxes for
  two-factor sign-in submit when the last digit arrives and clear after a wrong code; after
  five wrong codes sign-in returns to the password step with a clear message. "Forgot
  password?" says to ask an administrator. The spinner between the sign-in page and the
  Console appears only when loading takes longer than 300 ms. The Branding preview matches
  the new page.
  - The column is top aligned, so a step change or an error grows the page downward and
    never moves the heading or the field you are retyping. The forced password change shows
    its errors under its fields.
  - On a phone the text links, Back, the Demo Use button, the appearance buttons and the
    password reveal button are at least 44 px tall, Back and Use line up with the column's
    right edge, and every step keeps one 16 px rhythm.
  - "Verify and continue" and "Set password & continue" stay enabled, and an empty submit
    says what is missing under the field: "Enter the 6-digit code.", "Enter a recovery
    code." or "Enter a new password.".
  - The required two-factor setup uses the page's field and button grammar: the QR code sits
    above the steps, the secret wraps instead of being cut off, the code field and "Verify
    and sign in" are 44 px, and a code that does not work shows under the code field.
  - A wide organization logo keeps its 40 px height, up to 192 px wide, on the page and in
    the Branding preview. An alert's icon is centred on a one-line message.
- **Remember me** shows only "Remember me". The warning the first time you tick it asks "Stay
  signed in on this device?", keeps its advice about shared devices and states no duration.
  The limits stay in Settings and the Help Center. When an administrator turned it off or the
  connection is insecure, the row stays visible, disabled, with its reason. The box draws the
  page's full-strength focus ring.
- **Sign out.** The account menu says "Sign out", in the neutral menu colour, on desktop and
  in the phone controls sheet; it said "Log out", in red.
- **Reinvestigate no longer waits for the run.** The dialog closes at once and the header
  shows the run; `POST /api/cases/{id}/reinvestigate` with `{"wait": false}` answers `202`
  with the run id. Reinvestigating a closed case updates that case instead of opening a second
  one. When an open case already holds its events, Reinvestigate and Investigate answer
  `409 open_case_exists` with that case's id, and the bulk reinvestigate job fails that item
  with the same reason. A second request while a run on the case, or on its events, is queued
  or running answers `409 investigation_running`.
- A run started from Entity investigation counts as a manual run of the person who asked.
- **The Notifications navigation group is now Communication** (its id stays `notifications`).
  The top-bar bell is still Notifications.
- **Risk and scores.** Every shown score is rounded half up and coloured by the band of the
  shown number, so a 73.6 reads 74 and is critical everywhere; the risk chip uses the
  four-band ladder and states the weights in force. A score at an exact .5 boundary can move
  one band.
- **Analytics MTTR** is the lifecycle median from creation to the first resolved or closed
  transition, over resolved and closed cases; a later comment, tag or grade no longer moves
  it. Agreement rate names the grades it is computed from and reads Not measured when nothing
  is graded.
- **The case SLA reading** counts a person moving the case into Investigating, Escalated or On
  hold as a response, the same rule as the dashboards. A clock is at risk from 80% of its
  target. A response clock stopped by the close reads "closed with no human response".
- **The trace** marks a person's steps as people, case chat as chat and automatic code steps
  as system, so people's steps are no longer counted as AI steps. It says when it shows only
  the newest records and counts spend over the case's whole life.
- **Single sign-on roles must be built-in roles.** A `default_role` or group map value that
  names a custom role is refused with a 422 that names the field. Mapping a group to a custom
  role is in the backlog.
- **The organization default theme has one home**: Settings, Branding. Appearance shows it
  read-only and links there, and a choice made earlier in Appearance moves to Branding once.
- Older stored procedures and their audit rows read "Older runbook".
- "SLA breached" is defined as "Open cases past their response target."
- The Add a local model dialog gives example URLs the backend container can reach in the
  Compose stack (`http://host.docker.internal:4000/v1` and
  `http://host.docker.internal:11434/v1`), with the Linux host-gateway step in a Compose
  override file; the base URL error hint names the same address.
- The Help Center's Release notes card opens the release line the Console belongs to
  (`releases/0.2/` on 0.2.x), and the Settings, Knowledge copy names the Threat context
  section of each case's Evidence tab.
- Dependabot: the four action bumps from `main` are applied on `Testing`, version updates
  target `Testing`, and the Python base image stays on 3.11.
- **Screenshots.** Seventeen README, INSTALL and Help Center screenshots were captured again
  for 0.2.0, among them the create-admin and second-factor pages and the Case Manager Brief
  with its Assessment lane, and their alt text and captions match. The setup wizard's step
  images still match 0.2.0 and were kept. The pages no longer say their images come from
  0.1.13. The 60 review-only release captures moved under `docs/research/`, out of the Help
  Center bundle.

#### Fixed

- **Pipeline and ingest.**
  - A decided case, or one a person moved, is no longer rebuilt as a candidate or run again
    when new events arrive through event detection or the Demo funnel; its verdict, decision
    and escalation stay [B04].
  - One more event no longer sends a candidate a person escalated, acknowledged or put on
    hold to an automatic investigation that could close it as the agent. A person can still
    ask for the AI from the case or from Entity investigation [B05].
  - The deferred drain and the bulk reinvestigate job rebuild a case the way the Reinvestigate
    button does, so one case gets one risk score, and a case whose events aged out no longer
    fails in the job [B06].
  - A detection rule's own correlation window widens the look-back, so a slow threshold rule
    (for example 10 failures in an hour) can fire [B07].
  - Automation rules no longer undo an acknowledgement, owner or comment a person adds while
    a notification is sending [B08].
  - Re-investigating a case keeps its automation record and its links to related cases on
    other sources, and a link pass no longer overwrites newer work on a case [B09].
  - A store timeout at the start of an investigation no longer creates a second open case
    [B10].
  - The deferred drain asks the store for deferred candidates directly: it no longer reads
    every open case each tick or stops after the first 10,000, and candidates a person owns
    never hold it up [B11]. Candidates that cannot be rebuilt, for example while their source
    is down, no longer hold up the ones behind them either: the drain reads past them, up to
    four pages a tick, and the next tick carries on where it stopped. It still takes the oldest
    healthy candidates first and never runs more than the tick allows.
  - A failed investigation keeps the case's AI cost and adds the failed run's recorded spend
    [B12]; a bulk reinvestigation reports an item as failed when its investigation failed
    [B14].
  - LEEF events of the same event type, such as many LoginFailed events, are no longer merged
    into one [B33].
  - A deferred candidate that a person closed or took over while its run waited is no longer
    investigated or duplicated.
  - A person's case action and an AI run no longer erase each other's changes: the pipeline,
    the case actions, feedback, comments, tags, assignment, new events attaching to a case,
    the auto-close review, the precedent ratification, the analyst-policy close and the
    candidate rebuild all hold the case's write lock.
  - A person's close is no longer undone when the system saves a cross-source link, an
    automation rule's result or a sent-notification record on the same case at the same
    moment: these writers hold the same lock from their re-read to their save.
  - Linking a case to a related case from another source no longer waits for an AI
    investigation on that case to finish, so pushed batches and polls are not held up by
    it.
  - If you close a case that event detection just opened while its AI run waits for a free
    slot, no second case is made with the same events. The run leaves your closed case as
    it is, and the waiting run shows on that case.
  - A case closed by a declared-benign rule keeps its links to related cases and its record
    of sent notifications, so the related case no longer points one way only.
  - A precedent ratification no longer brings back a case that was deleted.
  - A failed AI investigation ends its live progress with a final failed step, and a
    background job run that waits for investigation headroom shows as queued.
- **Metrics and SLA.**
  - SLA attainment no longer falls over time on cases the AI agent closed. A case the agent
    closes before anyone responds stops its response clock at the close: inside the target it
    counts as met, after it as late by a fixed amount that never grows. An acknowledgement
    stops the response clock, and a reopened case runs its resolution clock again [B26, with
    B58].
  - Operational MTTR measures each case from creation to when it was first resolved or closed,
    so a later edit no longer inflates it [B59].
  - Standup and the SOC operations SLA counts use the same priority as Metrics posture and
    stop the response clock at the first response, so a P4 case is no longer breached after
    two hours and an acknowledged case is no longer breached; chat suggestions agree [B60].
    They also count breaches with the case page and Posture rule: a case is breached only
    after its target, at risk from 80 percent of it, and a case whose priority has no
    target is not counted. There is no assumed 120-minute target. The Standup page uses the
    same 80 percent share when a report has no SLA block, instead of 75.
  - Urgency and the derived severity read the risk score as shown, rounded half up, so a
    risk from 47.5 up to 48, or from 21.5 up to 22, can move up one band, and with it the
    advisory priority and SLA target. The automatic close decision and the risk score are
    unchanged.
  - Dwell reads as the first response by a person; automatic closes are not counted.
  - Top detection rules "N more rules" counts only rules with cases in the window [B68].
  - The shift brief "Needs attention" list and its Word, Excel and Markdown exports carry each
    case's created time [B39].
  - A very large relative window on `/api/cases` or `/api/scans/notifications`, such as
    `now-999999d`, answers 200 instead of 500 [B02].
  - The chat feedback summary compares `since` as an instant, so zone offsets and `Z` work,
    and a value it cannot read answers 422 [B03].
- **The case page.**
  - The case page stated the deprecated false-positive auto-close setting instead of the
    policy the decision uses; it now reads the auto-close policy entry for the case's verdict
    [B27].
  - Change owner and Edit tags in Take action stay open instead of closing at once [B28];
    Edit tags and T open the tag editor even when its section of the case facts is folded.
  - Opening a case or Entity investigation no longer reads the settings without
    `settings:read`, so those visits no longer write an Access denied row.
  - Risk factor explanations no longer pair the case's current event count with the count used
    at scoring, and the risk arithmetic reproduces the stored score [B13, with B62].
  - The SLA countdown no longer rounds up the time left [B32].
  - The Timeline's Decision stage shows the recorded decision and its own time, not the
    case's last update re-derived with today's policy [B63].
  - Adding or deleting a screenshot reads "Screenshot added (PNG, 107 B)." or "Screenshot
    deleted." in the case activity, and deleted screenshots stay listed [B30]; choosing more
    screenshots than a case has room for lists each file that was not added [B31].
  - On the Evidence tab, How this case was clustered lists each related case by its case
    number, and selecting one opens that case.
  - The case header keeps the status words whole: on a short line the owner's name, then the
    AI verdict's words, then the start of a long case number give way first. The AI verdict
    keeps at least its glyph and confidence and hides where it no longer fits (below a 40rem
    pane, or 48rem beside the AI run chip), so it never leaves an empty box that takes
    keyboard focus. A case number longer than twelve characters ends in a middle ellipsis
    that keeps its first five and last six characters ("CASE-…000041"); pointing at it shows
    the whole number, screen readers read it in full, and default numbers ("CASE-000046")
    stay whole. The outcome's Analyst tag drops whole before the outcome words end in an
    ellipsis, the badge keeps its whole border, and hovering shows the whole outcome.
  - On a phone the case tab row brings the selected tab into view, Alt+5 and Alt+6 included,
    and fades at an edge that has more tabs past it; a live count no longer pulls a row you
    swiped back to the selected tab. Every underline tab row that scrolls does the same.
  - The Events table no longer squeezes the Message column at the default 1440 layout:
    Severity, Source IP, User and Host appear as the pane gets wider.
  - Reopen in the close notice reads the case first. It no longer reopens a case an AI run
    already reopened, which wrote a false reason; it says so, or "This case was already
    reopened." when a person did it, and the notice goes once the case is no longer closed.
  - A screen reader reads the Activity tab count as "1 message", not "1 messages".
  - A trigger sentence whose severity range has the same number at both ends reads as one
    value ("severity 75") in the Brief, Evidence, the clustering card and the Noise reduction
    lineage rows. The stored sentence is not changed.
  - The AI investigation tab says when its rationale was built from the newest records
    only.
  - The AI investigation trace no longer counts or lists opening the Evidence tab; those rows
    stay in Activity and the audit log. It shows its step counts once, beside its heading,
    and while a filter is on says how many steps it shows ("3 of 12 steps"); a trace that
    could not load shows only its error. Steps name the product Agentic SOC and people by
    their names, as Activity does.
  - Runbook AI help is its own trace actor with its own Runbook filter. Each call is named
    after the person who asked and shows the cost of its own call, and case chat steps no
    longer carry that spend. On a phone the seven trace filters wrap inside their row, so
    the tab never scrolls sideways.
  - The Response tab's phase tabs show their whole focus ring, and a tab reached with the
    arrow keys scrolls fully into view, clear of the fade.
  - In Cases, a case whose close a later AI investigation replaced no longer says "no
    analyst has classified this case yet". Its Outcome note reads "Classified by an analyst
    before a later AI investigation set the status".
  - A status word cut short in a Case Manager queue row shows its whole value on hover.
  - Focus returns to the control that opened a confirmation, or to the menu button when it
    came from a menu.
- **Dashboards.** The KPI drill-down Source column, filter and CSV show the log source a case
  came from [B29]. A noise-flow share that mixes partial counters with case counts reads "not
  measured: partial coverage" [B64]. The Respond and MTTD descriptions name the real clock and
  the median [B66]. Latest cases labels closed cases Closed and resolved cases Resolved [B67].
  A cases reset clears the cached dashboard figures straight away.
  - Changing the Cyber Defence Center range no longer shows the old range's figures under
    the new caption. The strip and the figures below it turn grey under "Loading 7 days",
    their explanations are withheld, a drill-down opened meanwhile shows Loading, and the
    new range's figures replace them without counting up from the old ones.
  - The trends chart's first bucket counts only the part inside the window, so the 7-day
    total matches the other panels (56, not 57, in the seeded Demo).
    `GET /api/metrics/trends` clips that bucket; its shape is unchanged.
  - SLA breaches and at risk says it counts the cases opened in the window. With none, it
    says how many open cases from earlier are past their response target, and View the open
    breaches opens the Standup, which lists them.
- **Cases and Entity investigation.**
  - The Cases bulk bar keeps every action on screen. It is centred on the page beside the
    navigation rail and never covers it, its actions wrap onto a second row instead of
    scrolling Close and Clear out of view, and in Demo Mode "Bulk changes are off in Demo
    Mode." sits on its own line above them.
  - Entity investigation finds addresses, users and hosts that only a push source holds.
    When no source is named and the main log source holds nothing, the run looks further,
    one source at a time: in Demo Mode the other Demo sources, otherwise the recent events
    each push source delivered (its live tail, up to the last 500 events, held in memory).
    Other pull sources are not searched. Each source is read through its own field mapping,
    so the address in a QRadar LEEF record's `src` is found. A push source set to ignore is
    never read, suppressed events stay out, and a record delivered twice counts once. The
    case is built from the first source with matching events. When nothing matches, the
    answer says "the last 365 days" instead of `now-365d`, and the page no longer offers a
    wider lookback, because every run already searches back 365 days.
- **Explanations.**
  - The risk Velocity step is written from the recorded event count and window, so its
    expression gives its result.
  - The risk Total step and the hover line no longer print a division that does not give
    the score. When the stored factors do not reproduce it, they say the score was
    recorded from the unrounded factors.
  - Priority and severity explanations print the shown risk score and half-open band
    ranges.
  - Percent steps are written from the counts, so 129 / 167 reads 77.2%, and a tile that
    shows a whole percent ends its explanation on that figure. Copied calculations end a
    worded step with its result.
  - The noise flow's Detailed "Reduced by" figure names its inputs (alerts ingested and
    cases that needed a human) and is withheld while the counters cover only part of the
    window.
  - The Open cases explanation says the count is not limited by the time range, strip
    counts of sources and alerts no longer say they were counted over cases, and Average
    risk names the scored cases it divides by.
  - An indicator that no provider checked reads "Not checked" instead of a 0% reputation.
  - A percentile step, on the case clocks and on the dashboard timing panels, prints
    operands that give its printed result; time to detect reads "1 minute" for one minute;
    and a whole-percent share panel such as Auto-close rate or Incident yield ends on the
    figure the tile shows.
  - The routing score is no longer cut to a whole number: "Why was this investigated?" and
    a waiting case's reason keep two decimals (69.5 no longer reads 69). The gate is
    unchanged.
  - A manual case's trigger sentence and the "no events remain" refusal name the window in
    words ("in the last 24 hours"), never a raw token such as `now-24h`.
- **Setup, settings and administration.**
  - In Demo Mode the setup wizard shows the Demo sources as "Managed by Demo Mode" with no
    actions, and the server refuses a change to a Demo source with `409
    source_demo_readonly`; a real source added during Demo Mode says it appears after Demo
    Mode is turned off [B43].
  - Make primary, and the source editor's Primary switch, appear only for a pull source and
    report success only when the server made the source primary [B46].
  - Approvals no longer shows a made-up confidence on automation checkpoints or tuning items
    [B36], and a decided proposal says who decided it, when and why, with no Retry button and
    no expiry [B37].
  - Browser Back, Forward or a typed address asks before leaving a page with unsaved changes,
    as in-app navigation does [B44].
  - Two "organization default theme" controls no longer store different values [B45].
  - In Demo Mode, data export, storage Apply, the reset tiers and the Knowledge import jobs
    are disabled with a reason instead of failing with a raw 409 [B49].
  - The notification preferences sheet is wide enough for every channel column [B53].
  - Open in Audit log on a Team activity person sheet keeps the time window [B56].
  - Permission resources have readable names on Roles and Users, such as Knowledge corpus and
    In-app notifications [B57].
- **Demo Mode.**
  - Rule Test and preview reads the Demo sources and never a real source [B34].
  - A fresh seeded Demo no longer shows "Agent health needs attention": the Demo knowledge
    corpus is built after the seeded cases and reviews exist [B35, with B47 and B65].
  - Seeded investigations have simulated cost ledger rows, so a case's investigation cost
    matches its rows, the Cost page and Agent effectiveness; Demo spend is never billed [B48,
    with B69].
  - An analyst's seeded close records the chosen classification, so analyst true-positive
    closes count as confirmed threats [B61].
  - Every seeded risk score is computed from the case's own events, rules and entity, and
    every seeded case keeps its own events, so the Evidence tab shows them [B62].
  - Demo chat answers "Which cases need attention first?" with open cases, riskiest first
    [B41]. A seeded review never contradicts an analyst who confirmed the same close.
  - Reinvestigate no longer turns a benign or unrelated case into the "SQL injection to
    webshell" storyline and escalates it: the Demo model reads a case's storyline only from
    the case's own events, never from a precedent, a memory or a runbook.
  - An investigation you start (Reinvestigate on a case, or Run investigation on Entity
    investigation) takes a few seconds, so the AI working chip, the queue mark, the Case
    Manager count and the close warning show while it runs. Its pauses stay within a quarter of the run's time cap. Chat, report summaries,
    runbook help and automatic runs are not slowed.
  - Seeded cases with an investigation cost show that investigation in the trace: the
    investigator's prompt, one read-only log query and the verdict, on one run, matching
    the ledger. Seeded notification records show their channel, for example Email, instead
    of the word "Channel".
  - Demo chat reads "closed by the AI agent" as the AI's closes: "How many cases were closed
    by the AI agent in the last 24 hours?" answers with the automatic closes beside the
    analysts' closes, not every closed case.
- **Chat and local models.** Exported conversations name a log source under "Sources queried"
  only when a lookup read it [B38]. Deleting a conversation says "Its report stays in
  Reports" only when it has a report [B40]. A case cited under an answer's Sources shows its
  case number, and an Add to case comment uses it too [B42]. A local model URL typed with a
  trailing `/v1` works for chat, streamed chat and embeddings instead of calling
  `/v1/v1/...`. Chat's product help sends "Kill the export job" and "Cancel the export" to
  Analytics → Jobs and says how to cancel, and "Cancel a runbook run" to the case's runbook.
  The Help Center's Analytics page has a Jobs section and names all seven pages the
  Analytics group opens, and which three share the time range.
- **Release and Help Center.** The top bar no longer offers "Enable updates" on SQLite or
  Elasticsearch deployments, which show "Updates unavailable" [B52]. The Help Center always
  links the published Stable documentation [B54]. Closing the System update panel returns
  focus to the update control.
- **Sign-in and Branding.** The sign-in page no longer shows text from a link's `sso_error`
  parameter; each single sign-on error shows a fixed sentence [B25]. With no accent saved,
  Branding shows the Console's real default accents, blue and indigo [B50]. After a wrong
  recovery code, a refused password change or a refused first administrator setup, focus
  returns to the field to fix.
- **Sign-in.** A failed sign-in shows a fixed sentence under the field, such as "The
  username or password is not correct.", "Could not reach the server. Try again." or "Too
  many attempts. Wait a few minutes, then try again.", and a wrong code reads "That code is
  not correct. Try again.". The page never shows the server's raw text, a browser network
  message or a proxy error page. Setting a first admin still shows the password rule the
  server names. The forced password change counts the new password without its outer
  spaces, as the server does, and a refused change reads "New password must be at least 8
  characters." or "Could not change the password.". Single sign-on buttons for an unnamed
  Google or Microsoft provider read "Sign in with Google" or "Sign in with Microsoft", never
  the internal id: `GET /api/auth/sso/providers` returns the stored display name, empty when
  none is set, and a long provider name wraps. While Branding sets a light or dark default
  theme, the first appearance button is named "Use the organization default theme", and the
  pressed button always matches the theme on screen. Setting up two-factor, at sign-in or in
  Settings, and turning it off show a fixed sentence too, such as "That code did not work.
  Enter the current code from your app.", never the server's own text.
- **What's new.** After See all changes the tracker marks the changes that were new to you,
  and closing the reopened welcome or an enlarged screenshot returns focus to what opened it.
  The Help Center's What's new page says the welcome is turned off in Settings → Account →
  Appearance, where the switch is. On the page the switch has the same name as in
  Settings, **Show What's new after updates**. A long code value, such as the `.env` line
  the 0.2.0 notes ask for, wraps on a phone. The built-in Admin account the backend creates
  when sign-in is turned on after setup is complete starts with What's new marked seen; the
  local demo creates it before setup completes, so it still shows the welcome once.
- **Accessibility.**
  - "Skip to main content", and the setup wizard's skip link, move focus to the page content
    without changing the address, so an open case is no longer lost to Overview [B71].
  - The Audit log picks its columns from the width it has, so Actor and Summary are no longer
    cut off between 640 and 1000 px and the page no longer scrolls sideways near 768 px [B72];
    phone times wrap and keep their seconds [B79].
  - The phone navigation menu returns focus to its button when it closes, and to the page
    after you pick a destination [B73].
  - In tables with a fixed first column, a focused header is no longer hidden under that
    column [B74].
  - Every popover is announced by name [B75], and the command palette's dividers are no
    longer read as list items [B76].
  - Opening a runbook moves focus to its heading, and going back to the library moves focus
    to the runbook you left, on phones too [B77].
  - Long code and raw-record blocks, and scrolling tables, can be scrolled with the keyboard
    [B78]. The "Untrusted source data" label on case evidence wraps instead of being cut
    mid-word [B80].
  - On touch screens text fields use 16 px text, so iOS Safari no longer zooms in on focus
    [B81; a device check is maintainer action M6].
  - The selected phase tab on a case's Response tab shows its progress caption in full ink.
    The muted caption was 4.22:1 on the selected fill in light, below the 4.5:1 bar. The
    contrast gate now measures text on a selected fill in both themes.
  - A disabled number field uses the muted fill and text colours instead of fading, so its
    unit ("min", "%") keeps 4.5:1 in both themes.
  - When a case's investigation cost opens its AI calls, a list too long to fit is a named
    region a keyboard can focus and scroll. The percentile table on Metrics, Performance is one
    too.
  - Coloured chips on the top bar and on sticky bars, such as the Demo chip, the release badge
    and status badges, keep 4.5:1 with any content scrolled beneath them.
  - On Metrics, Posture, each MITRE heatmap cell prints its technique id and count on a 90%
    opaque chip, so the count keeps 4.5:1 over every shade in both themes.
  - Settings, Sessions & activity shows one plain sentence for each sign-in, password,
    two-factor and session event, never the raw audit text, and its Activity table fits a
    phone screen without cutting off the When column.
- **A case's runbooks keep a step you just finished.** When a background read of the case's
  runbooks was still in flight as you completed a step or started a runbook, its older answer
  could replace what you had just done, until the next refresh. Such a read is now made
  again once your change has landed, so the finished step and the new run stay, and a change
  someone else made to another runbook or task in the meantime still appears. The server
  already refused an edit made against an older step (`409 runbook_conflict`), so no work was
  lost.
- **Focus stays where you are after a runbook step opens.** When a runbook asked to open a
  step (after a stale save, or from a "steps left" link) and its panel went away within one
  frame, for example because you switched case or tab, focus still moved on the next frame
  to the runbook view that took its place. The frame is now cancelled when its panel goes.
  This also caused an intermittent Console test failure on `main`.
- **Demo chat reads March dates again.** The Demo's chat suggestions write March as "Mar"
  ("since 31 Mar 2027 10:00"), but the Demo planner did not read "Mar" back as a month, so
  from the first March date on such a question lost its time window and its follow-up chips
  covered all time. Every short month it writes is now read back.

#### Removed

- The sign-in page's animated tiles, gradient button and gradient light and dark pill, and the
  design gate that measured them; the contrast gate now checks the sign-in page's colours
  (subject removal, SPEC D9).
- The bundled Help Center's version selector, which asked for a version list the bundle does
  not have, and the raw release-notes files from the Help Center bundle (the bundle check
  rejects a build that includes them).
- The facts rail and the header's review band (replaced by the case facts inspector and the
  review chip).

#### Performance

- One realtime connection per page now carries every live update; it was up to about six.
- On LIVE refresh the Console reads the all-time metrics at most once every 30 seconds, and
  the server reads the cases behind them at most once a minute, showing the last reading,
  marked with its read time, while one background read replaces it. Windowed figures still
  refresh every 5 seconds.
- Opening a case the AI agent closed reads the auto-close review ledger once instead of up to
  three times, and the ledger is decoded again only after it changes.
- Knowledge search on SQLite and PostgreSQL ranks chunks in process with an in-memory index:
  about 10 to 20 ms instead of 1.4 seconds at 2,000 chunks, with the same results and scores,
  near ties included. On PostgreSQL with pgvector, only a very large corpus is ranked in the
  database.
- The first page load no longer carries the case page's investigation narration.
- The sign-in page loads the two-factor setup card only when an enrollment starts, so the
  first page load is 13,173 B smaller (331,181 B to 318,008 B, built as CI builds it). If
  the card cannot load, the page says "Two-factor setup could not load. Reload the page to
  try again."

#### Security

- **Reads check their read grant** [B01, with B70]: case export, trace, rationale, activity,
  thread and tasks, and the automated scans list and count need `cases:read`;
  `GET /api/settings` needs `settings:read`; the standup reads need `metrics:view`;
  `GET /api/llm/models`, `/api/models` and `/api/llm/providers` need `models:read`; a
  source's feeds need `sources:read`; `GET /api/roles` needs `roles:read`. Every built-in role
  holds these grants, so defaults do not change; a custom role or deny that removes one now
  gets 403 and an Access denied row. A CI rule covers every `/api` GET.
- **The server enforces the forced password change** [B20]: an account an administrator
  creates or resets answers `403 password_change_required` on every route except signing out,
  the change itself, `/api/auth/me`, `/api/account/me`, `/api/account/permissions`,
  `/api/prefs/effective` and `/api/prefs/user`. The seeded demo Admin stays unflagged, and
  the docs say so.
- **Two-factor sign-in.** Ten wrong second-factor codes in a row lock second-factor checks
  for 5 minutes, doubling up to an hour (429 and an `auth.mfa_locked` row), across the sign-in
  check, both enrolment confirms and turning MFA off; a pending sign-in token is refused after
  5 failures or once used [B19]. An enrolled account cannot replace its authenticator from a
  session (409), and enrolling and turning MFA off need a recent sign-in [B17]. Each code is
  consumed inside the user store's compare-and-swap, so one code sent twice at once signs in
  once [B23]. An administrator turning MFA off for an account also clears its lock.
- Password and recovery-code hashing run off the event loop, and a six-digit code never runs
  the recovery-code hash loop [B18].
- Changing your password signs out your other sessions, and an administrator's reset signs the
  account out everywhere; both answers include `sessions_revoked` [B21].
- Session lists and new-device notices record the trusted-proxy client address [B22].
- `POST /api/auth/refresh` is deprecated: no sign-in issues a refresh token, and the docs say
  so [B24].
- **Single sign-on** [B15, B16]: a verified email links only to an account of the same
  provider that has no subject yet, and an existing subject is never re-bound; only Google's
  `hd` claim names a domain, and a Google account without one takes its domain only from a
  verified email; every single sign-on settings change and provider client secret needs a
  stored Super admin with a fresh sign-in, and the settings are read-only for anyone else; a
  group map never changes a Super admin's role.
- Settings refuses, with 422, an SLA time zone the clock cannot use, a tier that responds
  later than it resolves, and an investigate lookback that is not before now, and the SLA and
  Data scope pages show the same checks inline [B51]. `PUT /api/prefs/org` checks the whole
  settings too.
- Sessions and activity name each event the way the Audit log does [B55].
- Cost figures written into audit text (the timeout row, the decision row, the runbook AI
  row, a budget refusal and a replay experiment's spend row) are hidden from a viewer
  without `cost:view` in the timeline, the trace, the rationale, the case activity feed,
  chat's case rationale and the Audit log list and record, and a budget refusal's reason
  shown on a case reads "(amount hidden)". Tool output and the text of other rows are shown
  as recorded.
- An audit log export (CSV or JSON Lines) hides the same cost figures from an exporter
  without `cost:view` when it runs, as the Audit log page does: those rows read
  `cost=hidden`, `spend_usd=hidden`, `bound_usd=hidden` or `(amount hidden)`. Tool output
  and the text of other rows are written as recorded, and the full application export
  keeps every row as stored. For such a person the Export menu and dialog say the file
  hides AI spend, and no longer say a JSON Lines record is written unchanged.
- The standup summary no longer shows its AI cost to people who may not see AI spend.
- Recorded risk inputs are stored without being indexed, so a source-controlled rule value
  that looks like a date can never block later case saves on Elasticsearch.

#### Upgrade notes

- **Set the repository first.** Put
  `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in `.env` before you
  bootstrap the updater. The bootstrap refuses a missing line, the former name in any letter
  case and the new name in the wrong case (the signing identity is case-sensitive), and it
  never edits `.env`.
- **Behaviour people will notice.** A role denied a read grant gets 403 from these reads;
  flagged accounts must change their password first; MFA locks after 10 failures; a password
  change signs out other sessions; only a Super admin with a fresh sign-in can change single
  sign-on; Alt+2, Alt+4 and Alt+5 change meaning and Chat moves to Alt+6; Reinvestigate
  updates a closed case in place; the Analytics MTTR changes definition; agent-closed cases
  stop counting as late responses; a risk score at an exact .5 boundary can move one band,
  and urgency, the derived severity and with them the advisory priority follow the shown
  score.
- **Elasticsearch.** Bootstrap can now read index templates through the shipped client, so an
  upgraded deployment gains the cases mappings (`risk_breakdown.inputs`, stored and never
  indexed, and `awaiting_reason`) and the Round 14 audit mapping upgrade; both only add
  mappings. When a template cannot be read, the case store leaves the recorded inputs out and
  the case reads "not recorded".
- **Rolling back.** The previous release loads the new documents and drops the new fields
  when it rewrites one: recorded risk inputs on cases it rewrites (they then read "not
  recorded") and MFA lockout counters are lost, and the route gating and the server-side
  forced password change revert. Ledger rate fields and What's new markers are kept. See the
  [known limitations](docs/releases/known-limitations.md).
- The investigation registry, the investigation gate and the realtime bus stay in one backend
  process, as before.

### Round 15

Six operator asks: a switch for role-based access, truthful setup wording, a Team activity
page, a stronger close with screenshots, a random review of automatic closes, and a calmer
Case Manager. `decide()` is unchanged, there is no new model call, no new index, table or
migration (the new state is in the key-value store), no new dependency, and the version
stays 0.1.13.

- Role-based access has a switch: **Settings → Security & access → Roles & permissions**
  opens with a **Role-based access** group that shows the state, the active accounts per
  role and **Turn on role-based access** (or **Turn off**), each behind a confirmation. Only
  an account whose stored role is Super admin can change it, after a recent sign-in. The
  Posture row on **Single sign-on & policy** gains **Manage**, which opens it. The same change
  is `PUT /api/rbac`; `PUT /api/settings` no longer changes `rbac.enabled`.
- The setup wizard tells the truth about the AI runtime. Without a key it says "No usable AI
  provider yet" and that new cases wait for a person as Needs human review; a key the default
  models cannot use says "Your key does not match the default models"; the review row reads
  "No usable provider · cases wait for a person", or "Configured:" with every provider family
  that has a key. **Ready for live triage** needs a source and a provider the default
  investigation models can call. The "mock runtime" wording stays only in Demo Mode, where it
  is true.
- New **Analytics → Team activity** page: what each person did per day (acknowledged, closed
  by disposition, reopened, escalated, commented, assigned, screenshots added, auto-close
  reviews, runbook steps completed, sign-ins), counted from the audit log in the operator time
  zone, with a per-day chart, a person sheet with their events and a CSV download. Counts with
  context only: no ranking, score, IP address or session. It needs the new `team:view`
  permission (SOC manager and Auditor; Super admin holds every grant), and while role-based
  access is off only Super admins, SOC managers and Auditors can open it. An administrator can
  turn the page off under **Single sign-on & policy → Team activity**.
- The close dialog asks "what was it" once (the disposition), adds an optional **Actions
  taken** list (11 fixed values, at most 8), asks for a note only when your classification
  overrides the AI, and moves the stars and "What did the AI miss?" into a collapsed **Rate
  the AI (optional)**. The agreement with the AI is shown as text, never asked. Tags moved to
  the facts rail. The dialog no longer asks "What actually happened?" and never sends an
  `actual_outcome` with the grade, so a later reclassification is not pinned by it. Sub
  scores nobody rated show as **Not rated** on Analytics → Metrics and in chat instead of 0%.
- Screenshots on cases: PNG, JPEG or WebP images on a case's Collaboration tab and in the
  close dialog (paste, drag and drop or pick a file), with a caption, a lightbox and a
  download. The server checks each image's structure and strips its metadata. Up to 20
  screenshots and 20 MiB per case, 2 MiB per image. Uploads stay allowed on closed cases, a
  close never waits for one, and no screenshot or caption ever reaches a model.
- Auto-close review, on by default: about 5% of the cases the AI agent closes automatically,
  at most 10 a day and 3 per rule, are picked at random for a person to classify. Case
  Manager gains a **Review** scope with a pending count; the reviewer gives their own
  classification before comparing it with the AI, and the answer is kept as independent ground
  truth. A review never changes the case unless the reviewer reopens it. Agent effectiveness
  gains an **Auto-close review** module (agreement with a Wilson interval from 30 reviews,
  missed threats, rules, time spent). Settings are under **Settings → General → Detection →
  Auto-close review**.
- Case Manager redesign: a queue with one control band, two-line rows that show status or
  outcome (never both) and the scope line in the footer; a header with one primary action
  for the case's state, **Take action** for every other verb and one meta row; five tabs
  (Overview, Runbook, Investigation, Collaboration, Chat, with Alt+1 to Alt+5) where Overview
  absorbs the Timeline and Investigation absorbs Threat context; a facts rail of eight
  sections. Links to the retired `tab=timeline` and `tab=threat` still work and open the
  matching section. Bulk Set status and Set disposition leave out cases the AI agent closed
  ("review them instead").
- Demo Mode seeds Team activity rows for the Demo analysts and six auto-close reviews (three
  pending, two agreeing, one disagreeing).

Behaviour changes and fixes:

- **Audit rows for human case work.** New rows from acknowledge, close, confirm false
  positive, resolve, reopen, escalate, de-escalate, hold, resume, set disposition, set status,
  assign, tag, comment and grade carry a structured action (`case.acknowledged` to
  `case.graded`), the case as target, the request context and the changes. Their
  `action_type`, `surface` and `result_summary` are unchanged, and the Audit log's older
  `status`, `collab` and `feedback` filters still find them. Rows written by a bulk action
  carry `run_id` `bulk-<id>`. Older rows are not rewritten.
- **Attribution.** With sign-in on, the audit actor of a comment, tag change or assignment,
  the analyst on the "assigned" history entry and the stored comment author are now the
  signed-in person, never a name the request body sent.
- **Re-investigation keeps people's work.** Rebuilding a case keeps its owner, comments,
  grades, status history, acknowledgement, status reason, sent notifications and a
  disposition an analyst set, instead of erasing them. The stored case is read again just
  before the rebuild, so work done while the investigation ran survives, and a failed run
  keeps the case number.
- **Review grades are not agent statistics.** A grade recorded by an auto-close review feeds
  ground truth (analyst-confirmed outcomes, threshold tuning, precedent) but is left out of
  the feedback statistics and the agent-improvement comparisons, and a reopen made from the
  recorded review of a picked case does not count as a human reopen of an agent close.
- **Unrated stars are not zero.** `GET /api/feedback/stats` averages each sub-score over the
  grades that rated it and adds `accuracy_rated`, `reasoning_quality_rated` and
  `action_appropriateness_rated`. An average of 0.0 with a count of 0 means nobody rated it.
- **Only a Super admin manages Super admin accounts.** Giving an account the Super admin
  role, or changing, disabling or deleting an account that has it, through `POST`, `PUT`
  or `DELETE /api/users` or `PUT /api/users/{username}/roles`, needs a caller whose stored
  role is Super admin and a sign-in within the re-authentication window. Before, any
  holder of `users:manage` (a SOC manager by default) could make itself Super admin in
  one call and then use the role-based access switch, or reset a Super admin's password.
  Anyone else now gets `403 super_admin_only` and an Access denied row.
- **Repeated reviews of one case count once.** An agent-closed case that was not picked
  for review can be reviewed again. Team activity now counts a person's latest review of a
  case only (an earlier one is listed as replaced), so the agreement rate's 30-review bar
  is 30 different cases, and a repeat disagreement by the same person sends the people who
  can close cases no new Inbox item.
- **The Team activity floor is a page limit.** While role-based access is off, the limit
  to Super admins, SOC managers and Auditors applies to the Team activity page only: every
  account still holds `audit:view` and `users:manage`. The documentation now says so.
- **Team activity counts what was applied, and measures only what it read in full.** A
  runbook step whose save lost to another change (its record followed by a
  `step.*_failed` record) is no longer counted, as screenshots and reviews already were
  not. An owner set in the Escalate dialog counts as Assigned. A case escalated or put on
  hold without an Acknowledge is in the median time to acknowledge, as on Metrics. A read
  that stopped before the end of the range now omits the median time to acknowledge
  (`ack_status` `partial`), the agreement rate and the review times instead of giving
  those of the oldest part, and its CSV ends with a line that says so.
- **Agent effectiveness counts a review whose ledger write failed.** The Auto-close review
  module now restores such a review from the case history itself, on a pending or an
  expired pick, so a disagreement or a missed threat is not shown as pending or expired
  until the Case Manager is opened.

Details:

- **New and changed API.** `GET` and `PUT /api/rbac`; `PUT /api/settings` answers `409
  rbac_switch_moved` to a changed `rbac.enabled` and needs `roles:manage` and a fresh sign-in
  for any other changed `rbac` field; `ai_runtime_ready` on `GET /api/setup/status`, and
  `ai_runtime_ready` and `ai_runtime_provider` on `POST /api/setup/secrets`; `GET
  /api/team/activity`, `GET /api/team/people` and `GET /api/team/people/{username}/events`;
  `GET` and `POST /api/cases/{id}/files`, `DELETE /api/cases/{id}/files/{file_id}` and `GET
  /api/cases/{id}/files/{file_id}/content`; `GET` and `POST /api/cases/{id}/review`, `GET
  /api/auto-close-review/summary` and `GET /api/metrics/auto-close-review`; `review` on `GET
  /api/cases` (echoed as `review_applied`); `actions_taken` and `review_via` on `POST
  /api/cases/{id}/action` (bulk bodies refuse `review_via`); `origin` and `review_id` on
  feedback entries; the `case.review` live frame on `cases:{id}` and `cases`, and a
  `case.activity` frame naming the file for each screenshot added or deleted. Permission:
  `team:view`. Settings: `team_activity` and `auto_close_review`. See the
  [API](docs/reference/api.md), [Permissions](docs/reference/permissions.md) and
  [Configuration](docs/reference/configuration.md) references.
- **Screenshot limits.** PNG, JPEG and WebP only, recognised by their bytes; 2 MiB stored per
  image after stripping, at most 8,192 px a side and 40 megapixels; a thumbnail of at most
  48 KiB and 640 px a side; 20 images and 20 MiB per case; 2 GiB in all (`409
  case_files_storage_full`); 5 per case and 64 MiB in all in Demo Mode and on the in-memory
  store; 30 uploads a minute and 2 at once per person (`429 case_files_busy` with
  `Retry-After`); a caption of at most 200 characters and a file name of at most 120. The same
  image again returns the existing entry. The uploader, or anyone who can close cases, can
  delete a screenshot. Every add and delete is recorded in the audit log first. The bundled
  web proxy accepts 3 MiB on the upload path; a TLS proxy in front of the Console needs
  `client_max_body_size 3m` or more. On Elasticsearch the config index maps the new
  `case_file_data` field as binary (fresh installs, and at startup on an upgrade).
- **Resets and export.** The cases and sources reset tiers clear screenshots and the review
  ledger (receipts `kv:case_files:<n>` and `kv:auto_close_review:<n>`), and factory reset
  removes them. Data export lists screenshot metadata per case without the images and
  includes the review ledger. Deleting an account keeps the screenshots it added.
- **Rolling back.** A rollback to the previous release resets the `team_activity` and
  `auto_close_review` settings to their defaults; see the
  [known limitations](docs/releases/known-limitations.md).

### Documentation refresh

Documentation only. No code, configuration default, wire identifier, dependency or release
identity changes, and the version stays 0.1.13.

- `README.md` is rewritten as the repository landing page: what the product is and is not,
  key capabilities, a screenshot gallery, a system architecture diagram with a numbered
  walk-through, the deployment topology, the safety model mapped to the 12 non-negotiables,
  supported sources, a demo quick start, an installation summary, configuration layers,
  release channels, the documentation map and the license status. The history of failed
  release tags moves out of the README into the linked release pages.
- New root `INSTALL.md`: a step-by-step installation guide for five paths (workstation demo,
  the reference Compose stack, production hardening, attaching to an existing Elastic stack
  and running from source). It shows every first-run screen (first administrator, sign-in and
  the four setup stages) with numbered highlights, real health-check output, updates,
  uninstall and troubleshooting.
- New documentation assets: 25 real Console screenshots in `docs/assets/screenshots/`, taken
  on a fresh first-run install and on the seeded demo, and hand-drawn light and dark SVG
  diagrams of the system data flow and the Compose deployment in `docs/assets/architecture/`.
- Help Center: the Install, First-run setup, Quickstart and Architecture pages use the same
  screenshots and diagrams (offline, one select opens each full size), and the generated chat
  knowledge corpus is regenerated from them. Seven screenshots that only the repository
  README and INSTALL use are excluded from the bundled Help Center, so they do not enlarge
  the Console image.
- The guides record a known 0.1.13 Console issue: in the source editor, a required index
  pattern that shows its default must be typed again before **Add source** accepts it.
- A second pass checked every command, setting and screen label in README, INSTALL.md,
  DEPLOY.md, the `.env.example` comments and the Help Center pages against the code, and
  corrected what was wrong:
  - Every `docker exec tlsoc-postgres` backup, restore and check command now reads
    `POSTGRES_USER` and `POSTGRES_DB` inside the container, so it follows the documented
    `TLSOC_PG_USER` and `TLSOC_PG_DB` overrides. Restores go into an empty database with
    the backend stopped.
  - Without a model provider key, no investigation falls back to a mock model: each
    investigated cluster becomes a **Needs human** case naming the missing key. The
    setup wizard's "limited mock runtime" wording is recorded as a known 0.1.13 issue
    (Round 15 corrects the wording, above).
  - Role-based access is off by default (every signed-in account acts as Super admin), and
    the 0.1.13 Console has no switch for it. INSTALL.md and the new **Turn on role-based
    access** section of the Users and RBAC page give the tested `PUT /api/settings` call
    (Round 15 adds the switch and replaces that call with `PUT /api/rbac`, above).
  - Smaller corrections: the CA certificate path inside the container, override files and
    the enrichment overlay (the update supervisor does not read them, so apply them again
    after an update), the SSO callback behind a TLS ingress, queue receivers that consume
    and acknowledge messages, the path D management key privileges, the Python version for
    running from source, and several troubleshooting rows.

### Round 14 follow-up fixes

Three bugs a staging rehearsal of Round 14 found. `decide()` is unchanged, no wire identifier
is renamed, there is no new dependency and the version stays 0.1.13.

- Rolling back: this build tolerates and keeps what a newer build writes, so the next release
  can roll back to it cleanly.
  - A job record of a kind this build does not know is kept unchanged, never run or listed,
    counts toward capacity, is pruned once it has finished and never puts startup into
    safe-stop. A corrupt job record or idempotency map still fails closed.
  - Settings saves keep preference keys this build does not model (top level and nested) and
    stored values it only clamped, without bringing back retired keys. A migration stamp keeps
    only a newer build's valid stamp, and a save whose read of the stored settings fails
    writes nothing.
  - A corpus migration marker (KV namespace `rag_corpus_migration`, one document per source)
    lets the knowledge projection replace another build's deliberate id scheme instead of
    refusing it at the retention floor. A projection that would reach zero is still refused.
  - New CI lane, N to N-1 rollback acceptance: the previous release pinned in
    `scripts/rollback_previous_release.json` boots on PostgreSQL data this release wrote, and
    this release boots as the previous one on synthetic future data it must keep.
  - Rolling back to a build before Round 14 keeps three documented hazards (an audit export
    job record puts it in safe-stop, its projection is refused, and its graceful stop drops
    `runbooks.*` settings); see the upgrade notes.
- Runbooks: the Generic incident fallback (any runbook that applies to every case) is no
  longer given to the investigator as guidance. A staging A/B measured the FALSE_POSITIVE
  verdict rate falling from about 69% to about 32% while a Round 14 Testing build fed it to
  every investigation.
  - It is still chosen, recorded on the case (Selected only) and attached for people, but adds
    no runbook block and no extra knowledge searches. Like every Published runbook, its text
    stays in the knowledge search while `runbooks.rag_corpus` is on.
  - A specific runbook still guides the investigator. Guidance can change the verdict the
    agent returns, never `decide()`. `runbooks.investigator_guidance: false` removes all
    runbook guidance, and `runbooks.rag_corpus: false` also keeps runbook text out of the
    knowledge search.
  - The built-in Generic incident runbook is version 2: its two broad escalation lines now
    name evidence of harm. The runbook editor shows a fallback as a checklist for people
    instead of a guidance meter.
  - New CI lane, Verdict stability gate: a deterministic offline two-arm run on frozen
    fixtures fails when guidance or prompt text moves the FALSE_POSITIVE-verdict or
    close-eligible rate more than 15 points, between the guided and unguided arms or from the
    rates recorded on the fixtures.
- Audit log on PostgreSQL: one `\u0000` (or lone surrogate) in an audit row no longer breaks
  the Audit log, its count, its exports, account activity or chat's audit search.
  - Audit text is cleaned on write in one place (`AuditDoc`): control characters are removed
    from names, ids and labels (a name made only of them is recorded as U+FFFD), NUL from all
    other text, and the actor is capped at 160 characters (a longer name an older build
    allowed keeps its first characters and ends in a digest of the account, so two
    accounts never share an actor; the audit actor filter and a retried audit row still
    match the whole name an older build recorded).
  - Rows an older build stored are read as if cleaned and are never rewritten. The cases,
    usage and kv JSON reads, the kv compare-and-set among them, use the same NUL-safe reader.
    SQLite reads are unchanged.
  - A sign-in with a control character in the username is an ordinary 401, recorded cleaned
    with the reason. New accounts are limited to 160 characters with no control characters:
    user creation answers 422 (without repeating the name) and first-run setup 400. An account
    an older build created with a longer name still signs in.
  - Account activity answers `503 audit_unavailable`, and chat's `audit_search` says the audit
    trail did not answer, instead of reporting no rows.
  - Settings, Sessions and activity: the Activity tab shows the signed-in person's events again.
    It read a response key the server never sent, so it always said "No recent activity."
  - Every `backend/tests/test_postgres_*.py` module now runs in the PostgreSQL acceptance lane,
    which fails if any of them is skipped.

### Round 14

- CI: the Bootstrap portability (macOS Bash 3.2) lane runs on `macos-15`, because GitHub
  retired the `macos-14` runner image on 2 November 2026 and jobs on it no longer start. macOS 15
  still ships Bash 3.2 as `/bin/bash`, so the lane proves the same thing.
- Dashboards: the Overview item in the navigation opens a Dashboards library with four
  built-in boards (Cyber Defence Center, marked Default, SOC operations, Detection and data
  health, Executive summary) and your own boards. The Cyber Defence Center stays the landing
  page. Built-ins are read-only; duplicate one to customise it. New GET /api/metrics/breakdown.
- Audit log: server-paged, three scopes, search and filters in the URL, a record inspector with
  what changed, and CSV or JSON Lines export (new audit:export permission, fresh sign-in,
  audited). New audit fields on new rows: outcome, actor type, action, client, session, target,
  changes, request id, run id. Every job artifact download is now audited.
- Rules: clicking a detection rule anywhere opens a rule sheet with its alerts over time, top
  sources and targets, latest alerts and cases, with "Open all in Logs". Logs and Cases accept an
  exact rule filter.
- Severity breakdowns use named levels per source scale, show the top rules per level, say what
  was sampled, and offer Split by.
- Runbooks: playbooks and runbooks are merged into one Runbooks feature: phased procedures with
  five step kinds, deterministic matching with a reason, a per-case checklist with a Next step
  card, Draft, In review, Published and Retired versions, and a library of 12 built-in runbooks.
  Stored operator playbooks and runbooks are converted once at startup. For one release, the
  /api/playbooks reads stay as deprecated aliases, and its writes answer 410. Automation rules
  that ran a playbook now attach a runbook.
- Console: a docked navigation rail that never moves its icons, the Overview's panels and header
  on every page, grouped Settings, and many smaller fixes.
- Chat: Timeouts and capacity defaults tripled (stored values that equal the old defaults move
  once). The report summary wait stays below the web proxy limit.
- Sign-in: the automatic sign-out notice no longer states how long the session lasted.
- Closing fixes: chart time axes date their first tick and each new day, weeks read their start
  day, severity charts keep all five levels, and the ATT&CK heatmap fits at 1,280 px; on a phone,
  board Edit mode is a list with Move up and Move down; the rail toggle restyles the panel and
  moves the page in consecutive frames (the page still moves once) and KPI numerals share one
  line; the Cases Outcome cell names an unclassified case's source; "Open case trace" opens the
  Investigation tab with the trace open; the runbook card keeps Confirm in place while an AI
  draft waits; signed-out pages make no 401 requests and every spreadsheet writer defuses the
  same formula leads; the Logs live-tail note says only the search box is ignored while a rule or
  severity filter is applied.
- Audit outcomes: engine, agent and notification rows record whether they succeeded, failed, were
  denied or partly applied (a notify row says which channels did not send, or that none was
  due), error text is stored with credentials removed, and an investigation group's outcome
  follows how it ended (a group shown in part reads Not known until its steps are loaded).
- Product help in chat links the page the answer is about, and Demo help follows the same rule.
- Settings: in full-width sections a labelled switch or field stays next to its label, as in the
  other sections.
- Time range: the time range control is named from the words it shows ("Last 24h, time range"),
  so a speech-input user can say what they see; the whole range stays its description and
  tooltip.
- Second acceptance fixes, permissions: the Console shows exactly what a person's roles allow,
  because it reads the server's own access check (`GET /api/account/permissions`), so assigned
  custom roles and denies count. Pages, panels and actions a role cannot use are not offered and
  send no request; a typed link shows a plain refusal, and a permissions read that failed says so
  with Retry. Metrics reads need `metrics:view`, and AI spend needs `cost:view` wherever it shows
  (the budget status, a case's agent timeline, a case's own investigation cost and the recorded
  cost in Agent effectiveness leave it out, and the Console says it is withheld or shows no cost
  line). A job's file downloads only while its owner still
  holds the permissions the job needed. Refused requests are recorded as Access denied, a refused
  read at most once every five minutes per person, permission and route.
- Second acceptance fixes, runbooks: a retired runbook opens read only and can be restored,
  Reload after a save conflict loads the other person's version, the Applies when picker stays
  open and Done adds a typed value, a send-back reason reaches the author, and each write is
  announced once with focus kept in place. Runbook audit rows say what changed: a draft save
  records every field it changed with its before and after (lookup filters as field = value
  lines; long values cut to show where they changed; removed steps with their text). Every case
  run row names the step by its title, evidence rows included, and seeded Demo rows read the
  same. Approvals name the role by its label ("a SOC manager"). The Audit inspector names a
  field inside a list by its item ("Step lookup: instructions", "Source wazuh: poll interval")
  and shows an empty value as "Empty"; Preview as analyst announces once what it filled.
- Second acceptance fixes, settings: in Demo Mode the Enrichment switches and cache lifetime save
  to the Demo copy only, and provider key changes are audited; the save bar counts changed
  values; a Discounted inference save is recorded under that name; the fresh sign-in dialog says
  what it is for ("Sign in again to export audit events.") and a wrong password says so.

Details:

- **The /api/playbooks routes, precisely.** Reads (`GET /api/playbooks`, `/api/playbooks/{id}`,
  `/coverage`, `/selection`, and `GET /api/runbooks?shape=v1`) stay as aliases with Deprecation
  headers for one release; every old write, dry run and reload, `POST
  /api/cases/{id}/run-playbook` and an old-shape body on `POST /api/runbooks` answer `410
  runbooks_moved`.
- **New and changed API.** `GET /api/audit` (scopes, `q`, `event`, `actor_contains`,
  `actor_kind`, `outcome`, `target`, `ip`, signed `cursor`, `order`; `action` and `actor` keep
  their meaning, and `limit` is now clamped to 1 to 200 with more rows through `next_cursor`, see
  the upgrade notes), `GET /api/audit/count` and `GET /api/audit/records/{record_id}`;
  the `audit_export` job; `GET /api/metrics/breakdown`; `GET /api/rules/summary`; `rule`,
  `severity` and `severity_gte` on `GET /api/logs` (with `matched`) and `rule` and `closed_by`
  on `GET /api/cases`; the governed runbook library under `/api/runbooks*`; runbook runs on a
  case, `POST /api/runbooks/progress` and `POST /api/runbooks/lookup-test`; the
  `open_steps_reason` and `require_open_steps_reason` close fields (`409 runbook_steps_open`)
  and `open_steps_reason` on `case_lifecycle` jobs; `object_scoped` on `/api/auth/me`;
  `X-Request-ID` on every response; `NotificationProvidersResponse.channel_types` is now a list
  of type ids (the providers route answered 500 before); `RunbookLibrary.migrated_procedures`;
  the `case.runbook` SSE frames on the new `runbooks` topic. Permissions: `audit:export`,
  `runbooks:run` and `runbooks:publish` are new, and `playbooks:*` grants and denies map onto
  `runbooks:*`.
- **Audit before visible.** Settings, users, roles, account, sources, dashboards, runbook and
  run writes append their audit row first: when the audit log cannot be written they answer
  `503 audit_unavailable` and change nothing. Sign-in, sign-out and session events never block
  (a dropped row is logged and counted). Settings saves can answer `409 settings_conflict` after
  three racing saves.
- **Runbooks in the agent path.** The investigator receives the matched Published runbook in a
  budgeted, fenced block (never a draft), and the matching runbook attaches to cases that need a
  person after the decision is saved; `decide()` is unchanged and automatic closes never read a
  run. Retrieval indexes Published runbook text only.
- **Second acceptance API changes.** New `PUT /api/enrichment/config` (a strict partial of the
  enrichment settings, `cache_ttl_seconds` from 0 to 2,592,000; answers
  `EnrichmentConfigSaveResult`, `403` under the settings lock, `409 demo_mode_changed`), and
  `cache_ttl_seconds`, `demo_active` and `demo_run_id` on `GET /api/enrichment/providers`; the
  `enrichment.secrets_updated` audit action on provider key saves. `RunbookDetail.retired`,
  `RunbookVersionListItem.review_notes`, and `role_labels` on `CaseRunbooks` and
  `RunbookRunUpdate`. `GET /api/account/permissions` lists the caller's effective actions as
  concrete actions. `GET /api/metrics` needs `metrics:view` (its `cost` part is `{}` without
  `cost:view`) and `GET /api/usage/summary` needs `cost:view`, both ungated before; `GET
  /api/feedback/stats` needs `metrics:view`; without `cost:view`, `GET /api/budget/status`
  answers `null` spend fields, `GET /api/cases/{id}/timeline` `null` cost and tokens, every case
  the API returns (`GET /api/cases`, `GET /api/cases/{id}`, `GET /api/scans`, the case JSON
  export and each single-case response) a `null` `token_cost` (the `Case` schema now documents
  it as nullable), and `GET /api/metrics/agent-improvement` an unavailable `recorded_case_cost`. A job file
  answers `403 job_artifact_permission_lost` for a real loss and `503
  job_permission_unverifiable` when the check cannot be confirmed.
- **Removed.** The playbook engine (`backend/app/playbooks/`), the bundled playbook Markdown
  (`backend/playbooks/`), the old runbook service and stores, the hidden Automated scans page
  (`#/scans` redirects to Case Manager filtered to cases the AI agent closed) and the
  open-versus-closed burndown chart, which no page drew.

### Earlier rounds in this cycle

**Round 13 (chat): dynamic suggestions and a neater chat.** A new chat opens on a short
start screen directly above the message box: a greeting, a "Since 09:12: …" line saying
what changed since your last visit, three or four suggested questions about your own data
right now (a case that needs a person, new cases, response targets, a quiet source, a
noisy rule, a campaign, your shift, and more), each with a one-line reason, and category
pills into the prompt library. The suggestions are computed by code under your own
permissions, at no AI cost and without reading logs, and every number on them is exact.
Hide one for a day, with Undo. An open conversation can show the same catch-up line above
the message box, and Case Manager chat offers up to three questions chosen from the case's state.
Follow-up chips now name something the answer shows, new conversations are named from
their first answer, and answers read in one calm column with small results beside the
text, quiet block headers, one shared scope line, the cost on the meta row and tokens in
its usage card. The composer, run log, history rail and report panel are tidier, and Demo
Mode answers every suggestion from its data. A suggestion never writes an id longer than
27 characters into its question (a noisy-rule card then asks which rule created that
many cases), except a case's internal id when case numbering is off, Demo Mode investigates the host, user, email address, IP address, domain,
file hash, detection rule, log source or attack type a question names rather than the
newest case, and its answers say when cases, rules or periods tie for the highest, the
most or the oldest. Every figure in an answer reads the way its blocks show it ("78%",
"7/100"), in the run log too; the shift brief's Needs human figure counts the cases its
list badges as Needs human, and the Standup page shows the same figure under Needs human,
with its old status count renamed Awaiting analyst; an investigation of a user, host or IP
lists only the campaigns that involve it; campaign tables and text name every ATT&CK
technique or say how many more ("and 3 more techniques", "and 6 more shared entities"),
and so does a case's brief; "my cases" asked right after an assignment lists every case
it counts; and a suggestion to widen a search always widens it. A suggestion's "times the
usual" figure reads "15 times", never "15.0 times". The start screen appears once its
suggestions arrive (a skeleton only after 600 ms), so on a phone nothing on it moves and the last card sits
12 px above the category pills; a chat table shows one chip per ATT&CK technique and
leaves a blank cell blank instead of a dash, and so does a report download, which keeps
a dash only for a figure that was not measured; and the console header never breaks a page
name inside a word (a word too long for a phone's header ends in an ellipsis). Entering,
leaving or resetting Demo Mode refreshes the suggestions at once, never another run's, a case
chat never shows an answer from before a reset, and a failed Demo status check no longer clears
the case chat or the suggestions. The
Help Center chat, settings,
configuration, permissions and API pages are updated to match.

**Round 12: chat without limits, a working indicator, Remember me, reliable report
downloads, an exact Overview, and a Case Manager that records what a case was.** Workspace
Chat no longer stops a question at a step, token or time limit, never cuts an answer
short, and has no "Continue where this stopped": a question runs until the assistant
has answered or the analyst presses Stop, with loop guards instead of caps, automatic
continuation when the model reaches its output length, and a running conversation
summary that keeps long conversations inside the model's context window. Chat counts
every case exactly over any window (all time, calendar periods in the operator time
zone, months, quarters, years and ISO ranges), compares periods, asks a clarifying
question instead of guessing, offers one-click ways to widen an empty search, saves
reports it is asked to create, and adds a step inspector, answer ratings, **Add to
case**, a prompt library with promptbooks, `/compact`, **Ask AI** chips on entity values,
and a conversation width preference. A turning ring on the Chat item (and, optionally,
the logo) shows that an answer is being written while you work elsewhere, and returning
or reloading rejoins it live. Chat is no longer covered by the AI budget (daily or
monthly); an optional daily chat spending limit is its only spending bound. Sign-in
gains **Remember me**, with a warning, browser-managed passwords and server-bounded
remembered sessions. Report exports are reliable and add Word and Excel. Dashboards read
exact store-wide totals and analyse up to 20,000 cases per window instead of a fixed
newest page, and the Case Manager's queue, header and close dialog are rebuilt
around one rule: once an analyst classifies a case, that classification is its headline.
The Help Center chat, reports, sign-in, Overview, Case Manager, Cases, settings, KPI
glossary, configuration and API pages are updated to match.

**Workspace Chat, rebuilt as a read-only analyst assistant with reports.** One question can
now run several read-only lookups (log search and statistics, cases and case decisions,
metrics, the shift report, campaigns, indicator reputation, ATT&CK, the knowledge corpus,
cost, source health, automation status, the audit log and the bundled Help Center), and
the page shows each lookup as it runs with its parameters, row counts, sampling basis and
exact query, plus a live token and cost counter. Answers lead with the direct answer and
carry charts, tables, case lists, timelines and entity cards whose numbers come only from
lookup results, never from model text; each block switches between the views its data
honestly supports, copies or downloads its data, and opens **Open in Logs** or **Open in
Cases** on exactly the same filter. Citations link the version-matched Help Center, and
product questions are answered at no cost from the Help Center when no model can run.
**Ask about this**, at the end of a dashboard KPI's help and beside the section name in
Settings, opens a new chat that asks a fixed question about that metric or section.
The page has three calm zones: searchable, pinnable history (50 conversations, 10 pins,
Markdown/HTML/PDF export), the conversation with a one-row composer (scope chip, `@`
scopes, `/` commands, saved prompts, a calibrated next-request estimate and today's budget
ring, an opt-in **Type out answers** mode, server-side **Stop**), and an on-demand report
panel. **Reports** collect blocks or whole answers with notes, an AI summary (one metered
call, estimate first, 10 an hour) and Markdown, HTML, print, CSV and JSON exports with
indicators defanged by default; the new **Triage → Workspace → Reports** library lists
them. Case Manager's **Chat** tab uses the same engine, compact and case-scoped. Demo Mode
demos all of it deterministically at $0. Administrators bound it under the new
**Settings → General → Chat assistant** (live mode, per-question limits, indicator-lookup
policy). The Help Center chat page, API, permissions and configuration references are
rewritten to match.

Security and RBAC: chat stays read-only by construction, and every lookup needs the same
grant as its console page, checked without audit noise (a refused request writes one
ACCESS_DENIED row). Logs reach the model only as aggregates; every log-, case- and
document-derived string is fenced as untrusted, and forged fence markers are neutralised
everywhere. An indicator is sent to an enrichment provider only when it came from the
analyst's own words or this question's results; private, reserved and internal values are
never sent, and policy refusals are reported as such rather than as missing permissions.
Memory changes are only proposed and need a `memory:manage` confirmation; money figures
need `models:read`; case-thread saves need `cases:comment`; reports and conversations are
owner-scoped, server-resolved from saved answers (case content is unaddable), audited, and
stored so they can never grow the shared Elasticsearch mapping. Every model call, including
streamed, cancelled and summary calls, records exactly one usage row.

Upgrade and rollback: on the **Elasticsearch** state backend, this release stores case
discussion threads and Workspace Chat history in a new mapping-safe form that older builds
cannot read. The first write converts the whole document, entries from before the upgrade
included, and the change is one-way: after a manual rollback to an older image, case threads
and the affected users' chat history appear empty, and the older build's next write to them
removes the converted entries. **PostgreSQL and SQLite** keep the previous form, so the
supervised image-only rollback keeps threads and transcripts, with two losses. The older
build's first chat write for a user drops that user's conversation pins, linked reports,
time ranges and usage totals (the reports themselves remain). And because this release lets
up to 10 pinned conversations sit beyond the 50-conversation limit, the older build's first
saved answer for a user with more than 50 conversations deletes that user's oldest
conversations (by last activity, pinned ones included) until 50 remain. Before rolling back,
users with more than 50 conversations should export the extras they want to keep and delete
them. See DEPLOY.md, the upgrades page and the known limitations.

Also in this change: the ATT&CK heatmap's tactic and cell labels move from 10 px to the
11 px `text-2xs` token when the heatmap became its own module, and the flaky
`test_batch_submission_lease_converges_across_independent_sql_stores` now races its two
stores on a file-backed SQLite engine, because the shared in-memory engine served both
through one connection (a test isolation fix; product behaviour is unchanged).

**A dashboard that reads as one instrument panel.** The Human vs AI chart is rebuilt as
stacked columns (AI agent, Human, System) on a labelled y axis with solid gridlines and UTC
time labels. Hovering or arrowing to a column shows that bucket's full breakdown: the UTC
range, closes by each closer with shares, arrivals, cases sent to a human, the false
positive rate and alerts ingested. Unmeasured buckets are hatched, the still-filling bucket
is dimmed, and the tooltip sits beside the column inside the card instead of over the KPI
strip. The smoothed spline it replaced invented "humps" between zero-filled hours.

The KPI strip keeps its six tiles and gains one muted **context line** under each numeral
("17% of 47 cases", "36 of 47 verdicted", "arrivals, last 24h"), so each number answers
"compared to what?" on its face. Labels are quiet sentence case, icons are gone, numerals
are neutral ink with red reserved for a non-zero critical count, and the help and
drill-down marks appear on hover or focus. The 16px gap and doubled hairline between the
strip and the noise-reduction flow are gone: the strip's bottom rule is the flow's top
edge. Section titles are sentence case. The flow's right-hand labels no longer wrap into
each other. The open and resolved snapshot chips state small changes as counts ("+8")
instead of percentages of a tiny base ("+400%"). Latest cases lead with the case title,
with the id and age beneath, in a flat divided list. The KPI hover cards draw one column
per bucket in its real time slot, with a dated readout for the bucket under the pointer
and first, peak and latest values, instead of a curve through measured points only. No
data was removed from either page.

**A KPI strip whose captions outweighed its numbers.** Each landing tile carried a two-line
mono caption under a 24px numeral, so the sentence about the metric was visually heavier than
the metric, and the row's six-to-eight words of standing prose were read once and then became
furniture. The captions are gone from the face and the numerals step to 30px. What a numeral
counts, and the "out of what" behind it, now live in the tile's help — which opens on click
and is reachable by keyboard and touch — and in its drill-down.

Two things deliberately did NOT move, because they are not prose. A **conditional bound** is
visible exactly when it is true, so relocating it to a help surface a reader may never open
would turn a floor into a fact: the tile now marks the NUMBER itself with `≥` and announces
the full sentence to assistive technology. A **withheld** value takes the same grammar from
the other side — the em dash carries the explanation, so False Positive Rate no longer shows a
bare dash with nothing to account for it once its caption is gone. And a **degradation notice**
("Posture unavailable", or the server's own account of a window it could not measure) still
takes the face unconditionally: it is the one caption worth the strip's height.

A sixth tile, **Auto Closed**, states the agent's own share of the work from the server's
`auto_closed_cases` and `automation_rate` — never a client tally over a bounded page, and never
divided by the neighbouring numeral, which counts a policy-INCLUSIVE population the rate itself
strips. It is a SUBSET of Resolved / Closed rather than a sixth independent total, and the row
must not read as a set that sums; it says so by sitting immediately beside that tile, sharing
its accent against five otherwise-distinct ones, naming its own denominator, and carrying the
containment sentence in its accessible name, its help and its drill-down population. Its
drill-down deliberately declares `rows-read` rather than a store-resolved population, because
there is no server-side attribution filter and the caveat that follows from that is TRUE.

The tiles' numerals are now **bottom-aligned**. Measured in a browser at 1280px, six labels
wrapped to one, two and three lines and put the six numbers at y = 26/40/26/54/40/26 — a 28px
stagger across a row the eye reads as one instrument. Growing labels upward from a shared
baseline is length- and locale-independent where a reserved label height is not. The scale
context ("43 of 59 verdicted") stays OFF that row for a measured reason too: both it and the
numeral are shrinkable, and flex shrinks the numeral first — restored beside a 30px numeral at
six columns, "72%" rendered as "7…" and "44" as "4.". It is in the help instead.

A real clipping defect went with them: the numeral had neither `min-w-0` nor `truncate`, and a
grouped integer offers no min-content break, so an oversize value was hard-clipped by the
tile's `overflow-hidden` with no ellipsis — "543,210" rendered as "543,21", a readable WRONG
number. It now shrinks, then abbreviates through a caller-supplied formatter with the exact
value kept in the accessible name.

**The flow diagram grew, and stopped mislabelling itself.** The inline band goes 184 → 216px
(+28% of drawable pipeline), which separates the conversion labels that overlapped on the
right-hand side at 1280 and 1440. The constant and its wrapper class move together, because
the height flows into a `preserveAspectRatio` viewBox: changing one alone letterboxes the
drawing and drifts the percentage-positioned label overlay off its nodes. The in-SVG
"FULL ALERT-TO-CASE FLOW" caption is deleted — it was inside an `aria-hidden` element so it
was never announced, it restated the heading directly above it, and it rendered
unconditionally while the nodes it captioned are gated, so a deployment with warming counters
read "FULL" over a flow that starts at cases opened, directly under a banner saying the
opposite. The √-scale sentence beside it moved to the popover that already restates it, but a
persistent `√ scale` chip stays on the face carrying the sentence as its accessible name: an
unlabelled non-linear axis is a misleading chart, not a tidy one.

**Human vs AI** dropped a subtitle and a share-line prefix that its help now carries, giving
its chart ~38px it did not have; the bucket-granularity label stays, because it is the only
axis caption the series has. The dashboard's own containers reclaim 8px a side (+16px at every
width) — the page cap does not bind below roughly 2218px, so the real reclaim was the caption
row, not the container.

**A caption that fired on every refresh tick.** The dashboard defaults to LIVE, and posture
reloads while the previous rollup stays on screen; captioning those numerals `Loading …` said
something false about them and, once it was the only caption a tile carried, made the strip
grow and shrink by ~18px on every tick. A first load with nothing to show still says so.

**A drill-down that had to be read past, and a warning that only one page could show.**
The KPI deep-inspection panel docked below the landing strip and pushed the instrument band
down the page; its row table was capped at a 320px window whatever the screen; and the
Agent-health warning it shared the page with was visible from the dashboard and nowhere else.

The drill-down is now a MODAL — a fixed page-in-page, the same width as the dashboard it
explains, with four pinned bands around exactly one scroll region. Removing the 320px cap and
the page behind it turns 320px of rows into 568px at a 900px-tall viewport, and the
completeness footer stays on screen at 700px. This deliberately REVERSES the non-modal
decision this file recorded, and the reasoning is preserved in the component rather than
discarded: one half of that case — comparing a tile with its four neighbours — is answered by
the in-panel metric switcher, which is why the switcher gets its own always-visible row and is
never breakpoint-gated; the other half, tabbing on into the page, is a real cost, mitigated
only by Escape returning focus to the exact tile that opened the panel.

Agent health moved into the notification bell, pinned above the inbox and outside its
scroller, so a degradation is visible from every route and a healthy deployment spends no
dashboard space at all. The shell reads it once, at a stated 24-hour window, and speaks it
through the console's one live region; the trigger's accessible label carries the state,
because every badge on it is `aria-hidden`.

Two smaller corrections travel with them. The page gutter was a ladder that made content
NARROWER as the viewport grew — crossing 1536px cost 31px of usable width — and is now flat
from 640px up, paired with the Case Manager bleed that is tuned to it. And the always-visible
copy under the KPI tiles was carrying explanations rather than qualifiers: the tautologies are
gone, the long sentences moved to per-tile help that opens on click (a tooltip never opens on
touch), and the strip's shared "select a metric" line became a mark on every tile, derived
from the same property that announces the popup to assistive technology.

**Dark mode is re-skinned** from near-black-and-ultraviolet to a deep-navy command centre:
`#0c1018` ground, `#121826` panels, a mid-blue primary, cool blue-grey text, amber warning and
a fresher green success, with a blue-led chart ramp. Light mode is untouched. Every measured
contrast ratio in the file was re-measured rather than re-stated, and the palette clears the
same 96-axis WCAG gate and the three-dichromacy chart-separation gate as before.


**A landing dashboard that read as five stacked bands.** The Cyber Defence Center put its
widest instrument — the noise-reduction flow — below the fold in a second grid, kept its
time controls at the far right of the masthead away from the title they qualify, and stacked
the open and resolved snapshots so half the page's horizontal space went unused. The two
bands are now ONE twelve-column band, led by the flow: flow and close attribution, then the
case snapshots, the timing pair and the live queue.
The masthead's controls moved into the header's `meta` slot, which renders inside the title
row, so title and controls read as one cluster; the strip runs at the shipped compact
density.

The grid is `xl`, never `lg`, and the reason is measurable rather than aesthetic: the flow
diagram hides its graph below 608px of container width and falls back to a text rail, and at
the tightest supported desktop an eight-of-twelve cell clears that by a margin thin enough
that the document scrollbar decides it. The horizontal padding is `px-3` for exactly that
reason, which also puts every cell of the band on one 12px rail.

Opening a case from the queue or a drill-down row no longer navigates away from the numerals
that prompted the click — it mounts the shared case surface over the page. Closing it now
returns keyboard focus to the row that opened it; it previously dropped focus on the document
body, because this sheet is opened by state rather than by a trigger and the dialog primitive
suppresses its own restore before focusing a trigger that does not exist. Every consumer of
that surface benefits.

The KPI drill-down became a workspace rather than a single-metric readout: a metric switcher
that re-points the panel without closing it (carrying an operator-set range and their free
text, but never an untouched default onto a population that has no window), four scalars
computed over exactly the rows the table lists, a records table of fields the case really
carries, a detection-source facet, and a CSV export of the listed rows that neutralises
spreadsheet formula prefixes on log-derived text. The Cases-burndown chart left the dashboard
for Metrics → Posture, where it already renders as "Closure vs arrival"; the chart, its wire
field and its backend are untouched.

**A one-stop dashboard that still asked to be scrolled.** Measured in a real browser rather
than derived from class tokens, the Cyber Defence Center fitted on no screen: 1,149px of
content in a 1,080px viewport, 1,181px at 1280×800 — and most of the excess was empty. One of
the five KPI tiles carried a three-row close-attribution partition — four where the backend
separates declared-benign policy closes — that the other four did not, so a single tile set the
height of the whole strip (144px, of which 82 was that partition). The
attribution card's trend was pinned at `height={122}` inside a stretched flex cell, so every
spare pixel of the row became dead space beneath it. And the timing pair was a full-width row
of its own, holding two small stats across the entire console, directly below a snapshot cell
that was already 65px shorter than the row it sat in.

The partition moved into that tile's own drill-down, first inside the scroller so it and the
numeral it partitions are both on screen — the same reconciled memo, so the panel, the tile
and the instrument card still cannot disagree, and a withheld partition (an outage, a partial
one, a stale window) is withheld there too. The trend chart gained a fill mode that sizes to
the box it is given instead of to a constant, with a floor at the height it used to be pinned
to, so it can only grow into space that was already dead. The two case snapshots stack inside
four columns instead of sitting side by side across eight, which is what their own
`last:border-b-0` rule was written for and lets the severity legend use the full cell width;
the timing pair became the middle cell of that row, its two stats stacked at `xl` only — below
it they keep the two columns they had, because there the cell is the full page wide. The strip
runs one step tighter (`py-2`, and the value row `mt-1` with a gutter that clears the corner
overlay), a change every compact strip on the console takes deliberately.

The result is 998px of content at 1920×1080: the page no longer scrolls there, with 81px of
slack — enough to absorb the partial-coverage warning, which the measurement already included.
At 900px-tall viewports it is still 113–145px over. Closing that would mean cutting the
noise-reduction flow band or retiring a whole band from the landing surface, which is a product
decision rather than a layout one, and it is stated here rather than engineered around
silently.

**Repairing a corpus that could only be repaired forward.** The precedent projection is a
bounded window, so a change to the chunk TEXT repaired only what the window happened to
re-select; everything older kept the old rendering permanently, and the migration path
carried it across every future embedding change by re-embedding the stored text verbatim.
No metadata key records a chunk's text generation, so re-render-and-compare is the only
selector available — the shipped builder is its own oracle, which also means this class of
drift cannot recur silently. A prose selector was never an option: the lower-trust tier
legitimately renders the very phrase a substring match would have keyed on, so a text sweep
would have deleted that entire tier on any deployment that enabled it.

`RagService.repair_precedent_projection` is a separate, explicitly-invoked pass that reads
the corpus once, classifies each chunk per trust tier, re-embeds and upserts in place where
the rendering has moved, and reports the rest. Eviction is deliberately narrow — only a case
positively absent from the case store, with the evicted payload written to the append-only
trail before removal and the removal confirmed by re-read. An excluded or label-withdrawn
case is reported, never deleted: those are operator decisions whose home is the exclusion
API. Repair is idempotent and re-derivable, but it is **not** reversible to the prior
rendering, and the prior rendering is by definition the stale one.

**A drill-down that answered whole-population questions from one page.** The Overview KPI
panel read the newest rows and then computed populations, facet menus and "highest risk"
over them, so anything past the first page was unreachable and a cohort present only outside
it could not be discovered. It now sorts server-side behind a route-level allowlist, pages by
offset under a pinned head, resolves multi-status populations from the product's own status
constants server-side, and seeds its severity menu from the whole-window histogram. The
footer says which narrowings were evaluated over the rows read rather than the population,
and the drill-through carries the operator's filters into Cases and discloses anything it
had to drop.

The allowlist is a security fix, not a nicety: the Elasticsearch case store interpolated the
sort field directly into the query DSL, the SQL store allowlisted only by accident of a
fallback, and the in-memory test double accepts any key — so the offline suite would have
passed on a field that fails in production. Both bundled stores also gained a unique sort
tiebreaker, without which offset paging over tied scores repeats and skips rows on real
Elasticsearch and PostgreSQL while both offline backends hide it.


**The self-running deployment that stopped closing cases.** A field report from a
long-running autonomous instance traced a fall from roughly 96% auto-close to zero,
with no operator-visible signal anywhere in the product. The cause was not one bug but
a chain: the resolved-case precedent corpus eroded and was then wiped outright, the
threshold tuner recorded changes the pipeline structurally discarded, proposal approval
could report failure while its effect was already live, and on PostgreSQL every
privileged audit write was impossible. Each failure was silent, and the only trace of
the corpus loss was an ordinary-looking `RAG seeded with 20 chunk(s)` at INFO — a line
that reads identically whether the number is 2000 or 0. This release fixes the chain
and, just as importantly, makes each of these conditions a state an operator can see.

### Fixed

- **Round 13 polish: Demo investigations, third pass.** In Demo Mode, a question about a
  technique id, cost, sources and ingestion, tuning or approvals keeps its own answer
  instead of a log search for the word ("Investigate T1059.001" describes the technique,
  "What is ingestion doing?" shows source health, "What did spend do this week?" the AI
  cost), and product words such as autopilot, enrichment or risk get the Help Center
  again. A name keeps the dots inside it ("admin@corp.example", "T1059.001"), and an
  email address is investigated as a user rather than as its domain. "Investigate" with
  a detection rule counts that rule's cases by verdict, with a log source shows its
  newest events (and says if it is silent or disabled, or lists the configured sources
  when none has that name), with an attack type runs the hunt, and with a request for
  records lists them ("the false positives from yesterday"); only a question that names
  nothing Demo can look up still starts from the newest escalated case, and says so.
  "Show activity by severity" counts log events by severity. Rules tied for the most are
  never called "the rule with the most", periods of spend tie when their figures read the
  same, and an in-depth look's rankings after a dated window no longer start inside the
  window's brackets.
- **Round 13 polish: chat layout, third pass.** A case number, technique id or rule id (up
  to 27 characters, not counting the punctuation after it: the same limit the suggestions
  use for the names they write) no longer breaks at its hyphen or inside its digits in
  suggestion cards, case chips, case lists and table cells ("CASE-" / "000089?", "T107" /
  "8", "sigma-" / "win-proc-creation-01?"); the sentence still wraps between words, and
  on a card too narrow for the whole id it wraps inside the id rather than running past
  the card. A longer case number from a custom format now wraps where its line ends
  instead of running past the row on a phone. A start card's
  question balances its lines so a case number is never left alone on the last one. A
  table in an answer that is wider than its frame scrolls inside it and fades out on the
  side that holds more columns, instead of looking clipped. Text inside a Brief (its
  Next steps, section summaries and notes) keeps the answer's reading measure however wide
  the Brief is. Indicator facts, provider names such as "demo-synthetic", case titles,
  table text and KPI tile labels ("False-positive rate") set normal hyphens; figures keep
  their aligned digits. On a phone the suggestion cards sit 16 px under the catch-up line
  whatever their heights, and the greeting no longer moves down when the suggestions load
  (spare height now sits under the cards, above the category pills). The History sheet's tooltip stays on screen and its date
  reads like the answers' (2026-10-23 15:45 UTC). The thread menu offers the conversation
  widths only where one changes the lane. The Campaign detail sheet's body is inset like
  its header, its icon keeps its size beside a long name, its title sets normal hyphens,
  and its shared entities read "IP:" rather than "Ip:". Case Manager chat's
  suggestions end on the composer's right edge. In a running Demo, the event funnel's
  baseline is saved in one write per batch instead of one per signature (each rewrote the
  whole baseline document), which had stalled every request, the Case Manager
  suggestions included, for 4 to 8 seconds every 15 to 20 seconds; a live deployment's
  event funnel uses the same single write.
- **Round 13 polish: chat workspace details.** A running lookup reads in the present
  tense ("Searching logs", "Looking up an indicator") and switches to the past tense once
  it ends; saved answers keep their labels. A history row you clicked keeps its time
  instead of leaving an empty slot (the time gives way to the row's ⋯ button only while
  that button shows). Picking a conversation from the History sheet on a phone no longer
  opens the "History" tooltip over it: focus that the console hands back never opens a
  tooltip, while focus you move with the keyboard still shows it; the collapsed rail's
  Search chats now gets focus back too. "Ask about this case" stays on one line in Case
  Manager chat on a phone. "Widen the search:" sits on its own line above its suggestions
  on a narrow screen. Start-screen placeholders now take the height of the suggestion
  cards, so the cards no longer push the greeting up when they arrive. On a phone the
  first placeholder holds a longer question and the line under the greeting keeps room
  for the catch-up line, so on a usual first load the greeting holds still as suggestions
  arrive. Closing "What the assistant can access" with Escape no longer opens the
  Read-only chip's tooltip over the composer, and after Collapse history, Show history or
  the report panel's Close, focus moves to the button now on screen instead of dropping
  to the page. A lookup's chips keep their order
  when it finishes. Case Manager chat names the case by its number, and on a phone its
  token estimate shows as the context ring once you type, so the question keeps more of
  the field.
- **Round 13 polish: my cases, close-to-target cases, the shift card, Demo case
  numbers.** `search_cases` and `case_stats` take assignee `me`, which the server
  resolves to the signed-in analyst (trimmed and case-insensitive, like every assignee
  match), so "Which of my open cases should I work on first?" lists your own open cases
  instead of the whole queue; with sign-in off, `me` matches no case and the answer says
  so. The shift report lists the 5 open cases closest to their response target, nearest
  first, with who has each (and each overdue case's owner), so the "close to their
  response target" suggestions get a full answer from the same count the card shows. The
  shift-start suggestion now counts as newer than your catch-up point (SPEC-chat §3.5),
  so it ranks with the other new signals. Every seeded Demo case has a case number from
  the Case-ID format template (CASE-000001 onwards, oldest first, the same after a
  reset), cases the Demo creates continue the sequence, and chat case lists and related
  cases carry the number, so cards, answers and the console no longer show internal ids
  such as `case-3fa004…`. New case titles separate the entity and the rules with " · "
  instead of an em dash; stored titles keep theirs and every title parser reads both.
- **Round 13 polish: "my case" answers and distinct Demo titles.** In Demo Mode, "What
  should I do next on case X?" also reads your own open cases (assignee `me`) and says
  whether it is your only one, lists your others by risk, or says it is no longer
  assigned to you. Demo conversation names now carry one detail that tells similar ones
  apart: the case number ("CASE-000045 needs a person"), the ATT&CK technique ("ATT&CK
  hunt for T1078"), the period ("Security posture, last 24 hours", "This month versus
  last month"), the breakdown or the filters ("Open critical cases, this week"), or a
  rule id that passes the rule grammar, so the history rail no longer shows a column of
  "Indicator hunt" or "Case list" rows. A name is still 2 to 6 words and never repeats an
  indicator, entity, log value or case title; a case is named by its rule ids, never its
  title. A rule id can appear in a name, exactly as written, when the suggestion rules
  accept it.
- **Round 13 polish review: "my cases" questions, case numbers, Demo numbering.** A
  "my cases" question that names more ("my closed cases", "my critical cases", "my cases
  by severity", "my cases this week", "compare my cases this week with last week") keeps
  every filter and reads only your cases (assignee `me`); an answer from figures that
  cannot be narrowed to you (the shift report, the posture) says so. A username that is
  also an assignee word ("nobody", "none") is matched as that name, never as the
  unassigned queue, and with sign-in off a "my cases" lookup shows no zero figure or
  empty list and offers only the lookup without the assignee filter. Demo case and brief
  conversation names lead with the case number ("CASE-000005 identity_signin case"),
  carry a rule id only when the suggestion rules accept it and it does not look like an
  indicator, and product-help, response-action and out-of-scope names say which console
  page or request they are about ("Sources help", "Isolation request"). A case asked for
  by its internal id is answered by its number with that id beside it. Report summaries
  receive case numbers beside the ids, campaign listings give member case numbers, and
  Demo case reads and the brief suggestion name cases by number. Demo seeding numbers
  every case from one sequence whatever the reset period, so no two Demo cases share a
  number. On the visit that starts a shift the shift card comes before the Demo Mode
  card, and the weekly card counts as newer than your catch-up point. New candidate
  summaries read "Candidate awaiting analysis: …" without an em dash.
- **Round 13 polish re-shoot: case numbers in exports and campaigns, prose hyphens,
  long ids, history titles.** Word, Excel, Markdown, HTML and PDF report and conversation
  exports name a case by its case number, as the screen does (a case without one keeps
  its internal id); CSV adds a Case ID column and JSON keeps the internal id. The Campaigns detail sheet lists
  member cases by number, with the internal id in the tooltip and in each Open button's
  description (`GET /api/campaigns/{id}` adds `case_numbers`). Chat prose, your questions,
  suggestion cards, the catch-up line, follow-up chips and history titles use
  proportional numerals, so hyphens no longer read wide ("Read - only"); figures, tables
  and meta rows keep tabular numerals. A long id or hash in a suggested question breaks
  where its line ends, never leaving one or two characters alone on a line, and the
  start-screen placeholders hand their height to the cards, so the greeting holds still
  as suggestions arrive. A history search result shows its whole title in a tooltip, as
  a history row does. Case Manager asks for a case's suggested questions as soon as its
  Chat tab opens, beside loading the chat, instead of after the chat has loaded.
- **Round 13 polish re-shoot: follow-ups, the campaign card, assignment time, shift
  counts, rule names, cold case chips.** A follow-up names a case only when the answer
  shows or names it, so an empty "close to their response target" answer no longer offers
  "Investigate CASE-000005". The campaign card reads "What links the 5 cases in the most
  recently active campaign?" and never shows the campaign's internal id; its answer looks
  up that campaign. Assigning a case records when it was assigned on the case history, and
  the "my cases" card says "Oldest assigned 2 min ago" only from that record, else "Oldest
  opened 8 min ago". The shift brief states the total past SLA once, then exactly the
  cases it names ("Work the 10 cases past SLA first, starting with the 3 most overdue:
  …"), and the response-target answer says "The 5 most overdue:". Demo answers write a
  detection rule one way, its id as the case list shows it (`demo_impossible_travel`).
  The first chat request after a restart no longer imports every chat tool module on the
  server's event loop, so a cold Case Manager chip read takes about 14 ms instead of 350.
- **Round 13 polish review: the campaign card, assignment time, follow-ups, the shift
  brief.** The campaign card names its campaign by one of its cases ("What links the 5
  cases in the campaign that includes CASE-000046?"), so the answer is about the campaign
  that holds that case even when a newer campaign has appeared, and it says plainly when
  no campaign holds the case any more; `list_campaigns` gains a `case_id` filter. A new
  campaign gets the card even when an older one was active more recently, and the
  "since" line keeps "1 new campaign". Older campaign questions in saved chats still
  replay with their reference kept apart from the question. Assigning a case to the person
  who already owns it (Assign again, or a bulk assign over their own cases) no longer
  resets "Oldest assigned". A follow-up about a case the answer names by a custom case
  number ("INC/2026/0042", "SOC#0042", "IR 0042") is kept, and a follow-up about a case
  the answer does not show is dropped, on help and conversation answers too. The shift
  brief and handoff have one starting point: with cases past SLA they start with the
  most overdue one, the first case the next steps name.
- **Round 13 polish second re-shoot: case tables, long titles on a phone, block titles,
  the start stack, case chips, campaign members.** A list of cases shown as a table (Show
  table, Expand), copied with Copy data or downloaded as CSV names each case by its case
  number, as the list does, and its link still opens that case; a CSV adds a Case ID
  column with the internal id. On a phone, in the history sheet and on any touch screen,
  a long conversation title wraps to up to three lines in the history and the toolbar
  instead of being cut, since no tooltip can show there. Answer block titles, captions
  and the answer's scope line use proportional numerals ("Highest-risk", not
  "Highest - risk"). When suggestion cards arrive shorter than their placeholders, the
  spare height sits above the cards instead of stretching them. Choosing a case's Chat
  tab again within a minute no longer sends a suggestions request nobody uses. Campaign
  members are listed in case-number order.
- **Round 13 chat fixes.** Risk figures in chat step summaries round half up, the same
  integer the Overview gauge shows (47.5 reads 48, not 47). The token meter no longer says
  "last 12 exchanges" on a new chat ("History: none yet"; "History: 3 exchanges,
  summarised near the limit" without limits; "History: summary of earlier messages" after
  `/compact`). The report panel no longer says "No report yet" after an answer saved a
  report: it lists **Saved from this chat** and updates when an answer saves one. On a
  phone, block frames no longer hang past the scroll lane's edge, and **Jump to latest**
  never covers a line. Follow-up chips no longer suggest a different technique than the
  answer hunted. Zero-result chips say "Without the source IP filter", not "Without the
  ip filter", and send "Show the same without the source IP filter". A missing figure in
  chat text reads "not available" and an answer without usage reads "Usage not recorded",
  never a dash; in charts and comparison rows a blank log value reads "(empty)" and a
  category with no label "(none)". History search snippets and command-palette chat hits
  are plain text without Markdown markers. The Account page loads and keeps the profile fields
  (`api.account.*` unwrap the route's `user` object), so a display name shows in the
  shell chip and in the start screen's greeting. Inline code no longer splits its border
  across lines. Demo source names and seed case titles no longer contain em dashes.
- **A case closed as false positive still read "Undetermined" / "Needs human review —
  closed".** Resolving could not capture a disposition, and the case headline led with
  the AI verdict even after an analyst classified the case; both are fixed, and the
  outcome is computed by one rule shared by every case surface that mirrors the backend
  ground-truth check. **Confirm FP** always records the false-positive class (benign is
  kept), and a disposition sent on close or resolve without `disposition_declared` never
  replaces a classification the case already carries.
- **Noise funnel honesty in chat**: a window or trend bucket that ends before the alert
  counters began (or is older than their 90-day retention) shows the alert stages as not
  measured, never 0, and gives no overall reduction. A past range that is not whole hours
  is named in the operator time zone's words, never as a raw UTC range.
- **`/compact` replies** are a quiet note (`ChatResponse.command: "compact"`) with real
  usage, or "No model call · $0"; they are never replayed or saved to reports.
- **A chat outcome looked at on one console clears exactly that turn on the others**: a
  case chat's newer answer is no longer cleared by a look at an older one, a look more
  than 5 minutes after the answer still reaches the other consoles
  (`POST /api/chat/turns/{turn_id}/seen` answers 204 for any well-formed id of the
  caller's), and a Case Manager chat reports every answer it lists.
- **Back/Forward on one page never repeats a one-shot request**: Forward to a new chat
  no longer puts the question back in the composer or sends "Ask again" twice, and a
  pasted link to the conversation chat last opened from a link is applied.
- **Log statistics over several sources** never state "Top N of M" when a source did not
  answer: the missing source may hold other values.
- **Chat did not use the full width** when the side menus were collapsed; the lane now
  grows with the space, the frame can no longer be scrolled by hidden headings, geometry
  survives React StrictMode, Jump to latest never covers content, and KPI groups never
  truncate or leave empty tracks.
- **Data questions answered as "Product help" or refused**: questions such as "create a
  report of lifetime performance" or monthly breakdowns now run their lookups; a false
  "last 24 hours" default in the assistant's instructions and "lifetime" read as a short
  window are gone. The scope chip adds **6mo**, **12mo** and **All time** (which never
  limits a question). Its default, which sets no outer limit, now reads **Auto** instead
  of "24h" (**24h** is a separate range that limits questions), and its popover says
  what each lookup covers: with Auto, case counts, case searches and ATT&CK coverage
  over all time, and log, metric, cost and audit lookups and the shift brief over the
  last 24 hours; with a chosen range, which lookups do not follow it (the shift brief
  covers at most 7 days, and agent improvement compares fixed periods). The presets
  sit in a grid that every arrow key moves through, and the chip keeps the range
  visible when a long source name is cut short.
- **Long conversations showed only their newest 100 messages**, under a notice that said
  conversations keep only their newest 100. Nothing is removed: the transcript now has
  **Show earlier messages**, which pages older messages in (50 at a time, in full) above
  the reader without moving their place, ending at **Start of the conversation**; a
  search result or link to an older message loads back to it; exports and report
  methodology read the whole conversation; and only a conversation an older version
  shortened says how many of its first messages are gone.
- **Counts that were samples**: chat totals and "still open" counts are now exact at any
  store size, and dashboard figures no longer come from the newest 5,000 (or 2,000) cases
  of the whole store: store-wide totals are exact, and window figures analyse up to
  20,000 cases per window, shown as lower bounds beyond that.
- **On-screen context longer than 600 characters was cut** before it reached the model:
  a selection or query default on screen is now fenced whole as untrusted data instead
  of being truncated (#9).
- **Report downloads**: exports no longer fail or print blank pages, revoke their download
  links too early, or start twice; a failed export says why and offers Retry.
- **`/api/auth/me` now honours the session registry**: a revoked or expired session is
  reported with its reason and its cookie is cleared, so the sign-in page can say why
  the user was signed out.
- **The Case Manager queue missed older open cases** (it filtered the newest 200 in the
  browser), the case pane blanked while switching cases, and the close dialog's buttons
  could scroll out of view.
- **The case-chat transcript was lost** when switching case tabs, and leaving the chat
  page aborted a running answer.

- **The investigator now receives the alert fields that decide the case.** A field
  report from a live deployment traced a detection rule that had never auto-closed
  across ~600 cases to three independent hardcoded field allowlists, none of which
  contained the field its verdict turns on. The prompt seam rendered a fixed 7-key
  projection of every sample event under a heading claiming to be "raw log data";
  `es_query` returned a fixed 9-key row, so an investigator that *noticed* the gap
  could not query its way out of it; and the connector matched free-text `contains`
  against four fields, so the missing evidence was not even searchable. `url.path`,
  `http.request.method` and `user_agent.original` were present on the alert
  document, survived OCSF normalisation intact, and sat in memory on
  `RawEvent.source` at prompt-construction time — and were discarded three separate
  times. The agent's "no HTTP or execution context" was a truthful report about
  inputs that had been emptied upstream of it, and its zero-hit `contains:"http"`
  query was then recorded as positive evidence that no HTTP context existed.
  A single shared definition (`backend/app/evidence_fields.py`) now drives all
  three surfaces, defaulting to the ECS set that most often carries the verdict
  (`event.action`, `event.outcome`, `url.path`, `url.original`,
  `http.request.method`, `http.response.status_code`, `user_agent.original`,
  `process.name`, `process.command_line`, `file.path`, `destination.ip`) on top of
  each surface's existing identity keys, so the previous projection is a strict
  subset and no deployment loses a field it had. A field the model is shown is now
  a field it can search for, by construction — bar three documented exceptions (the
  two typed paths that cannot meaningfully be text-matched and would have failed the
  whole query, the 24-field search fan-out cap against a 64-field projection, and a
  multi-source cluster whose display list is a union while a search runs against one
  source). An import-identity test fails if the three surfaces drift apart again.
  Existing deployments pick this up on load with no migration.
- **A free-text log query can no longer be read back as proof the data is absent.**
  `es_query` now reports which fields its `contains` filter was actually matched
  against, in `data` and in the result summary the model reads (`meta` is not shown
  to the model), so a zero-hit result reads as "no match in *these* fields" rather
  than "the record does not carry this". It also states the match SEMANTICS — the
  free text is an analysed term match, never a substring scan, so an exact-value
  field matches only its whole value — and an `ids` lookup, which returns the
  requested documents verbatim and never applies `contains`, now says so outright
  instead of presenting an unfiltered result as a filtered one. The connector's KQL
  rendering — the operator's Discover deep-link and the audited `query_text` — now
  names every field the query covered instead of claiming `message` alone, and drops
  the `*…*` wildcards it never performed, so for the first time it is a faithful
  description of the query that ran and an operator verifying an agent's finding
  reproduces it exactly.
- **Evidence is now bounded by an accounted budget instead of a blind cut.** Sample
  events were fenced with the per-value `fence()`, which hard-truncates at 600
  characters with no notice. Each projected event is now bounded by a configurable
  per-event character budget (default 1200) that drops rule *definition* metadata
  (`kibana.alert.rule.parameters`/`.note`/`.description` and siblings) before
  anything evidential, names what it withheld back to the model under
  `_omitted_fields`, and always keeps the identity keys — and the notice itself,
  which is what a starved projection would otherwise swallow along with the evidence.
  In whole-record mode it offers rule *definition* metadata last, so those blobs are
  what a binding budget drops rather than the URL that decides the case, and it
  reports a record too large to walk as `_record_truncated` so "not present here" is
  never read as "not on the record". Record-derived keys are length-bounded like
  values, since in that mode the key is attacker-sized too. The block is fenced with
  `fence_block`, which scrubs forged markers per leaf *and* over the serialised
  form — so those attacker-controlled keys are neutralised as well (#9). The
  `es_query` row budget applies only where a model consumes the rows: Chat renders
  them as an operator table and computes its facets over them, so it keeps the whole
  result.

  The shipped default is the curated allowlist rather than whole-record, deliberately:
  a realistic alert serialises to ~10 KB and twelve of those would be several times
  the per-case token budget, routing every case to `needs_human` on cost alone.
  `["*"]` is available for deployments that raise the budget to match.
- **One bulk analyst action can no longer flood the precedent window, and the window is
  now genuinely newest-first.** Stratifying the bounded precedent projection by rule
  identity fixed only the outer half of the starvation: inside every rule's bucket the
  newest-first tiebreak still filled the slots with whatever outcome the deployment
  currently produces most of, so a corpus could end up unanimous about a rule it has
  never actually seen resolved two ways. The window is now round-robined over an
  ORDERED LIST of projection metadata keys (`precedent.window.stratify_by`, defaulting
  to rule identity then confirmed outcome) rather than a single hard-coded axis; a list
  of keys was chosen over a second boolean so the selector — and the config type —
  learn nothing about what a rule or an outcome is. An axis whose values are all
  identical is skipped, so a single-rule or single-outcome deployment still degrades to
  a plain newest-first window, and the shipped single-axis behaviour is unchanged
  byte-for-byte. The second key is the analyst's CONFIRMED OUTCOME rather than the
  agent's own verdict: the two differ exactly when an analyst overturned the agent, and
  on a rule the agent calls the same way every time a verdict axis is all-identical,
  gets skipped, and lets the newest-first tiebreak evict precisely those corrections —
  the most valuable precedent in the corpus, and the only outcome key the precedent
  authority actually counts. `stratify_by_rule` is kept as a deprecated alias and is now
  the master switch for window fairness (the keys and the admission cap, plus the scan's
  early exit), so a stored preference keeps switching fairness off; the two ordering
  fixes below are unconditional and apply on that path too.
  Alongside it, a SOFT per-transaction admission cap (a fraction of the window, never an
  absolute count) stops one bulk confirmation buying more than half the slots; over-cap
  cases are DEFERRED to the back of the ranking rather than dropped, so the window still
  fills to its full size. Bulk case actions now stamp a transaction id on the history
  entries they write; cases labelled before that marker existed fall back to a coarse
  hour bucket of the confirming timestamp, which is approximate and documented as such.
  Two ordering defects are fixed in the same pass: the two terminal statuses were paged
  and sorted SEPARATELY and then concatenated, so the window was never actually
  globally newest-first (they are now merge-sorted, with an unusable `created_at`
  ranking last rather than silently first); and one shared scan budget let the larger
  CLOSED population exhaust the bounded scan before any RESOLVED case — the strongest
  analyst ground truth — was read at all (the budget is now shared per status, in whole
  pages, with the leftover spent afterwards so a single-status deployment still scans
  the full cap). The lower-trust `model_unconfirmed` tier reuses the same axes and cap,
  but scans CLOSED cases only: a RESOLVED case is analyst-decided by construction and
  can never be an unconfirmed candidate, so sharing the confirmed tier's status list
  spent half that tier's budget — and half its recurrence evidence — on a status that
  yields nothing.
  **No migration, no backfill, and no forced re-embed:** the corpus source signature
  excludes the new fields and appends them only when they are non-default, so a default
  deployment's cached signature is byte-identical and upgrading does not re-embed a
  corpus at the operator's expense.

- **The agent no longer reads its own verdict back as analyst ground truth.** Every
  analyst-confirmed precedent chunk opened `Resolved case X: analyst-confirmed outcome
  {outcome}; model verdict {verdict}; …` and was rendered under the heading
  "Prior analyst decisions (baseline)" — so the second clause of a sentence claiming
  human provenance was the model's OWN prior output. Retrieved during a later
  investigation of the same pattern, that made the agent's earlier escalations look
  like confirmations of themselves, and a bad streak could ratify itself. A second,
  compounding defect made it worse: prompt rendering truncates each chunk at 600
  characters, and the analyst's note sat LAST while the model verdict sat at offset
  ~67 — a realistic 365-character note started at offset 523, so the analyst's actual
  reasoning was reliably amputated and the model's verdict reliably survived. The
  verdict clause is removed from the chunk TEXT (it remains in chunk metadata, which
  is what precedent promotion and threat-context already read, and which the keyword
  tokeniser still indexes, so retrieval on the term is unchanged), and the outcome
  plus the analyst note now lead the chunk so truncation can only ever cut
  machine-derived context. The case id moved out of that leading clause with it: as a
  prefix it made "a maximum-length analyst note always fits the budget" depend on how
  long the id happened to be, and at the 37-character ids the product actually mints
  the block ran to 611 characters and cut the tail off a long note anyway. It now
  renders as a reference AFTER the analyst's words, on the machine-derived side of the
  boundary, so the guarantee holds for every case. Both tiers are now built from an explicit per-tier
  ALLOWLIST of field names — a value whose name is not on the list renders as nothing
  — because the read side handles chunk text opaquely and could never have caught the
  regression. The lower-trust `model_unconfirmed` tier keeps its model verdict (that
  is its purpose) but now leads with its "NOT reviewed or confirmed by an analyst"
  disclaimer, and keeps its trust class and shared document identity so a later
  analyst confirmation still upgrades it in place. **No migration and no backfill:**
  stored chunks re-render with the new shape on their next natural projection.

- **The MFA enrollment QR code is now actually scannable.** The hand-rolled QR encoder
  carried three ISO/IEC 18004 conformance defects: it never placed the two
  version-information blocks required from symbol version 7 upward (every real
  `otpauth://` provisioning URI is version 7+, so data bits landed in the modules a
  scanner reads the version from), the first format-information copy was transposed
  against the spec placement order, and the Reed-Solomon remainder loop applied the
  generator polynomial one position late — so the error-correction bytes were not a
  valid codeword at *any* version and every scan relied on reader error tolerance.
  All three are fixed; the rewritten test suite includes an independent structural
  decoder (format/version BCH checks, function-map rebuild, un-masking, zigzag walk,
  block de-interleave, zero-syndrome verification, byte-mode round-trip at v3/v7/v10)
  that fails on each defect individually when reverted.
- **Changing the dashboard time range no longer stalls the headline numbers or blanks
  the page.** Five endpoints behind the Overview (posture, noise-reduction,
  auto-close-health, diagnostics health, sources coverage) each independently fetched
  and re-validated a 5,000-document case page on every refresh — multiplied by the 5s
  LIVE poll. A shared single-flight case-page cache (5s TTL, keyed by fetch limit,
  guarded by store identity so Demo Mode's store swap self-invalidates) collapses the
  fan-out to one scan per window; the sources-coverage count is pushed down to the
  store (`count_created_since`: an ES `_count`, a SQL `COUNT`, a format-robust base
  fallback) and fetches zero documents; the posture computation builds its per-case
  timing index once (byte-identical outputs, ~31% faster at 5k cases). On the Console,
  a window change now keeps the last snapshot visible with an explicit stale indicator
  instead of flashing empty tiles, and a supersession guard stops a superseded
  window's late responses from repainting newer data.
- **A role-level MFA enforcement can no longer dead-end the env-seeded admin.**
  `requires_mfa()` now refuses to mandate an env-managed account (it has no persisted
  user record and could never complete enrollment) — previously
  `mfa.enforce_for_roles` covering the seeded admin's role produced an unanswerable
  challenge.
- **The role editor grid no longer hides three resources.** The client's
  permission-vocabulary mirror was missing `runbooks`, `system_updates`, and `rules`
  relative to the backend policy, so those rows were silently absent from the custom
  role matrix editor.

- **A provider outage can no longer silently empty the knowledge corpus, and the
  product can no longer report itself healthy while it happens.** A field report
  described a deployment that lost its LLM/embedding API key: every call returned HTTP
  401. The suite degraded exactly as designed — embeddings fell back to local hashing,
  each case failed to a human, no wrong verdict was produced — and then destroyed its
  own knowledge corpus without a single alarm. Chunks written during the outage carried
  hash-space vectors that are meaningless in the real embedding space and carried no
  marker distinguishing them; the next reprojection invalidated that space, re-seeded,
  and left the corpus at **zero rows**. Because `ensure_seeded()` is lazy and
  signature-cached, it considered itself finished and never rebuilt. For **three days**
  every case retrieved 0 knowledge and 0 precedents and returned `NEEDS_HUMAN` at
  0.96–0.98 confidence, auto-close sat at **0%** — and `GET /api/health` returned
  `status: ok` with the Console showing **Healthy** throughout. The source of truth was
  never lost: 892 analyst-confirmed cases were still in the database, and one forced
  re-seed restored the corpus and resumed `FALSE_POSITIVE` verdicts immediately. This
  was the second corpus loss of the same shape; the first also left
  `RAG seeded with N chunk(s)` at INFO as its only trace.

  - **A degraded embedding space can never become a durable write.** The gateway now
    classifies each provider failure into a closed vocabulary
    (`unauthenticated` / `quota` / `unsupported` / `unavailable` / `not_configured`) and
    carries it on `EmbeddingBatch.fallback_reason`. RAG refuses to build a chunk from
    any fallback batch except `not_configured` — the supported keyless/offline profile,
    where local hashing is the intended, self-consistent space. Degrading a *read* is
    still correct; degrading a *write* is corruption. Every chunk is additionally
    stamped with `embedding_fallback_reason`, so a mixed-space corpus is detectable
    rather than silently wrong, and an all-zero vector is now rejected before a partial
    write (a contract the documentation already promised).
  - **A projection can no longer reach zero.** A rebuild that yields no chunks while the
    previous corpus held some, or that falls below the new
    `rag.min_projection_retention` floor (default 0.5), is refused as a failed build:
    the previous corpus is kept, the seed does not latch, and the condition is logged at
    **ERROR** with a structured, durable record — not the INFO line that reads the same
    whether the count is 2,000 or 0. The refusal record survives restart in a
    `rag_health` KV document (no new index, table, or migration).
  - **An empty corpus is a first-class health failure.** `GET /api/health` gained
    additive `degraded` / `degraded_reasons` fields carrying opaque, count-free codes
    (the endpoint is anonymous, so corpus detail stays on the `settings:read`-gated
    `/api/diagnostics/health`), and the Console's health pill now shows **Degraded**
    with a specific explanation instead of green "Healthy". Diagnostics gained the
    reconciliation check the incident asked for — *"the corpus holds N documents but the
    case history qualifies M records"* — measured against the bounded precedent window
    so a normal `N < M` never alarms, and reported as an explicit unknown whenever a
    truncated or lower-bound read means the answer cannot be trusted.
  - **A provider outage is now a visible system state.** Consecutive authentication or
    quota failures are tracked per provider and surface as
    `llm_provider: unauthenticated` (distinct from quota and transport failures), and a
    case that reached the investigation time cap *because* the provider is rejecting our
    credentials now says so instead of reporting the time cap. The operator in the field
    report chased latency and evidence quality for days because of that message.
  - **Recovery is automatic or one action.** The seed signature now includes the
    embedding-space identity, a retrieval that finds an empty corpus behind a satisfied
    seed cache rebuilds once on its own, and a new `rag_rebuild` background Job provides
    an explicit, idempotent, documented rebuild. A tiered reset now also invalidates the
    seed cache, closing a path where a reset deployment could stay corpus-less forever.

  Non-negotiable #3 is untouched: `decide()` is byte-identical, the verdict on a failed
  run stays `NEEDS_HUMAN`, and nothing added here is read by the close/escalate decision.
  Ledger behaviour (#6) is unchanged — the same number of usage rows per call.

- **Analyst-confirmed precedent no longer arrives without rule identity, and a
  precedent-rich rule can no longer be silently ignored.** A field report described an
  operator reviewing 349 cases of one detection rule, confirming every one benign through
  the supported `confirm_fp` path, and watching the precedent corpus grow 15 → 314 — while
  the very next case of that rule still returned `NEEDS_HUMAN` at 0.98 confidence.
  Retrieval was working: six analyst-confirmed benign precedents for the identical rule
  were retrieved, one at a perfect score. The investigator was making an
  **evidence-sufficiency** judgement ("these alerts carry no HTTP or execution context"),
  which precedent volume can never move — so confirming 349 cases, or 3,490, would have
  produced the same result. The precedent projection now records rule identity as
  matchable metadata (`rule_identity` / `rule_ids`, on both trust tiers), existing corpora
  are re-tagged in place from the case store on the next projection with no re-embedding,
  and the new per-rule signal below can act on it.
- **A bulk analyst action on one rule can no longer starve every other rule's precedent.**
  The bounded precedent window was filled newest-first across all rules, so 229
  confirmations newer than every other labelled case would have taken all 200 slots and
  dropped every other rule — including one carrying most of the deployment's auto-close
  volume — to zero. That is the precedent-starvation outage in a new form, triggered by an
  operator doing exactly what the product asked of them. The window is now allocated
  round-robin across rule identities (`precedent.window.stratify_by_rule`, ON), so every
  active rule keeps a floor inside the same bounded window.
- **An analyst rule policy can no longer override a person.** The guard asked "did a
  model run?" (`verdict is not None`), but the analyst lifecycle path stamps
  `decision_by=ANALYST` *without* assigning a verdict, and `OPEN_CASE_STATUSES` includes
  escalated / on_hold / investigating / needs_human — so an analyst who **reopened** a
  policy-closed case had it re-closed by the next matching alert, and an escalated
  candidate was flipped back to closed. Their only per-case escape was a loop they could
  not win. A case an analyst has acted on, like one the agent has already investigated, is
  now left entirely alone.
- **`force` always defeats a declaration.** The policy check ran before the force/stability
  branch and took no `force` parameter, so `POST /api/cases/{id}/reinvestigate` returned a
  fresh policy-closed case every time. An analyst tier holds `cases:reinvestigate` but only
  `rules:read`, so they could neither investigate a declared-benign case they suspected was
  a real attack nor revoke the declaration. An explicit per-case human request now always
  wins.
- **The policy-close marker is no longer erasable.** `is_policy_closed()` keyed only on
  `decision_by`, which every analyst action overwrites — and `_guard_transition` permits a
  same-status move, so `confirm_fp` on an already-closed policy case (including in bulk)
  dropped it out of all seven statistical exclusions at once and let the threshold tuner
  count one declaration as N independent analyst labels. The predicate now also reads the
  durable `Case.analyst_policy` payload, which is written only by the policy close and
  cleared by any writer that supersedes it.
- **A partial `PUT /api/rules/analyst-policies/{id}` no longer widens authority.** Every
  optional field defaulted to the widest blast radius and was written over the stored
  record, so omitting `enabled` re-enabled a revoked declaration, omitting `expires_at`
  cleared the expiry, and omitting `source_id` widened one source to all of them. Fields
  the client did not send are now carried forward (`model_fields_set`).
- **Declaration edits record what actually changed.** The audit row carried only the new
  state, so a widened or re-enabled rule could not be traced back to what it was; it now
  records `field: before -> after` for every field that moved.
- **The precedent prompt block no longer claims diligence the code never performed.** It
  asserted that the operator "reviewed these cases individually" (a bulk confirm classifies
  many at once) and that the rule's alerts "are known to arrive without" request/execution
  context — a factual claim about a detection that nothing in the pipeline measures. It now
  states only what `analyst_confirmed_outcome` proves: each outcome carries an explicit
  human classification.
- **The Elasticsearch scan ceiling is no longer applied to every state backend.** The
  in-memory and SQL stores materialise every row, so a complete PostgreSQL read of a corpus
  past 10k chunks was reported as truncated — and since a truncated read withholds both
  precedent promotion and the futility report, that silently disabled the feature on a
  healthy large deployment.
- **A `VectorStore` corpus-wide read is one pass, not one per document.** Adding
  `list_all_chunks()` removes an O(documents x corpus) fan-out that the per-rule precedent
  distribution and the rule-identity re-tag would otherwise have paid on every read: a
  deployment with 846 precedent documents would have performed 846 full corpus scans to
  answer one diagnostics request. The re-tag also short-circuits once the corpus has
  converged, so the one-time migration is genuinely one-time.
- **`GET /api/triage/*` no longer labels every close "Auto-closed by policy".** The
  decision headline compared `decision_by` against the literal string `"human"`, which no
  `DecisionBy` value has ever equalled, so an analyst's own close was reported as
  automation. It now compares against the real vocabulary.
- **Overview posture values can no longer cross time ranges.** The shared posture
  loader keys state to `window_hours` plus comparison mode, aborts superseded reads,
  validates the response's echoed window, and hides an old snapshot synchronously while
  a new one loads. A slow 24-hour response therefore cannot repaint False Positive Rate
  or Auto-resolved after the operator has selected 7 or 30 days; retained LIVE callbacks
  also read the current range rather than closing over a previous one.
- **Missing historical retrieval instrumentation no longer becomes a measured zero.**
  `Case.knowledge_used` keeps its backward-compatible array shape. The new
  `retrieval_observation_status` (`measured`, `not_measured`, or `unavailable`) is
  authoritative for interpreting that array: `[]` is a measured zero only when the
  observation status is `measured`. The separate `retrieval_history_status` lifetime
  marker remains authoritative for completeness; legacy cases stay `unavailable` even
  after a modern update or re-investigation because their earlier lifetime cannot be
  reconstructed. Latest-run audit provenance separately records retrieval as `measured`,
  `not_attempted`, or `unavailable`, with a machine-readable reason. A fail-soft RAG
  outage, unverified last-known-good corpus, or partial query-group failure may still
  provide bounded context to the investigator, but the run remains unavailable and does
  not manufacture a measured zero or completed Case observation.
- **Privileged audit writes were impossible on PostgreSQL.** `SqlAuditRepository.write_strict`
  maps an event id to a deterministic negative 63-bit surrogate key, but `audit.id` was a
  32-bit column, so every keyed strict write failed out of int32 range. Proposal approve and
  reject both write a decision audit row before finalising, so both returned 503 on every
  attempt and no proposal-decision audit row could ever exist. The offline suite never
  caught it because SQLite's `INTEGER` is already 64-bit. The column and its sequence are
  now 64-bit, existing deployments are migrated in place at boot, and the dialect-level
  contract is pinned in tests that need no database server.
- **Proposal approval applied its effect before auditing the decision.** A failure in a
  later step released the lease and returned "no success was reported" while the tuning
  ledger row, the configuration change, and an approval audit line were all already
  written and the proposal was still pending and re-offered. Approval is now four explicit
  phases — prepare, audit, effect, finalise — so an effect can never precede its own audit
  row. This strengthens non-negotiable #2 rather than trading against it: every step was
  already idempotent, so a retry converges instead of double-applying. The swallowed
  exception is now logged, and the failure message is phase-specific instead of always
  claiming a clean no-op.
- **The resolved-case precedent corpus eroded, then was deleted.** Three defects
  compounded. The precedent window counted raw terminal cases, so the agent's own
  unlabelled auto-closes consumed every slot and the corpus shrank precisely as the agent
  succeeded. The bulk and incremental indexing paths wrote different text for the same
  document id, so whichever ran last silently won. And the incremental path never set a
  per-case document id, which grouped every feedback-indexed precedent under one synthetic
  document that the stale sweep could remove in a single call — that, not the erosion, is
  what destroyed the reported corpus. The window now pages until it holds the requested
  number of qualifying items, both paths share one text builder, precedent carries per-case
  document identity, and `resolved_case` is excluded from the stale sweep because its
  projection is a bounded window (absence means "outside the window", never "withdrawn").
  A projection may no longer silently shrink a still-enabled source.
- **The threshold tuner drafted correlation changes the pipeline discards.** Correlation
  deliberately forces `mode=EVERY, n=1` for any group carrying an alerts-role event, and a
  correlation defined inline on a rule definition takes precedence over the entry a
  `correlation_n` raise writes. In both cases the tuner recorded a change as auto-applied
  and reversible while every poll ignored it, then re-drafted the same rule forever.
  Inertness is now detected from positive evidence only — an explicitly configured
  `mode=EVERY`, an inline rule correlation of any mode, or unanimous case evidence that
  every observed firing used the effective override — and such a rule is surfaced as
  untunable-by-`n` with the structural reason instead of being drafted.
- **The primary close can now supply ground truth — but only when a human actually
  says so.** The Console's main "Close with a disposition" posted the chosen
  disposition and the backend parsed it and threw it away: only `set_disposition` /
  `confirm_fp` ever wrote `case.disposition`, and the history row recorded
  `action: "close"`, which is not a classification verb. So the highest-volume analyst
  action in the product could never produce an analyst-confirmed outcome, and the
  precedent corpus and threshold tuner starved. `close` now assigns the disposition —
  and records it as INDEPENDENT evidence only on an explicit
  `CaseAction.disposition_declared` (additive, default `false`). The gate is
  load-bearing rather than ceremonial: `case_manager.apply()` derives a disposition
  from the LLM verdict, so a client that reads a case and posts its stored disposition
  straight back is quoting the model to itself, and recording that as
  `explicit_analyst_disposition` would let the tuner "confirm" the very verdicts it
  audits. The close dialog's picker therefore opens EMPTY instead of pre-seeded from
  `case.disposition`, which also makes its long-claimed "a disposition is mandatory"
  guard real. Applying and classifying are now separate: an undeclared close still
  honours the disposition and simply records no label. Nothing is relabelled, no
  history row is rewritten, and `decide()` is untouched (#3).
- **A bundled playbook id no longer silently swallows an operator's own procedure.**
  Renaming a bundled playbook can land on an id a deployment already authored —
  `create_durable` refuses a colliding id, so this is reachable only from the bundled
  side. `_merge_snapshot` dropped the operator row from the live set (correct) while
  every ownership answer still keyed off the stored rows (not): the bundled procedure
  was reported `source_type: operator, protected: false, editable: true`,
  `read_document` served the shadowed Markdown next to the bundled parsed object, and
  `PUT` wrote the store, consumed the CAS revision, audited an update that never
  happened and returned HTTP 200 with the unchanged bundled playbook. Ownership is now
  keyed off the bundled set, a shadowed id fails closed with the read-only error, and
  the displacement is reported in the reload summary (`shadowed_by_bundled`) and on the
  entry itself (`shadowed_operator_document`) instead of only in a log line.
- **A degraded model provider no longer costs an investigation its reasoning, and can
  no longer spend the whole case budget on one request.** Each investigator model call
  is now bounded by `min(caps.request_timeout_seconds, the case time actually left)`,
  and the ReAct loop stops COOPERATIVELY — so the partial reasoning reaches the VERDICT
  audit row and the spend lands on the normal return path instead of being reconstructed
  from the timeout side-channel. The reserve held back for the closing formatter call is
  a small fraction of the case budget (15%, itself clamped by the configured per-request
  timeout), NOT one whole per-request slice: at the shipped defaults the latter came to
  exactly half of `caps.timeout_seconds`, which would have made half of every
  operator-configured timeout unreachable. The loop also declines to START a request
  under a slice shorter than the longest request the same case has already completed,
  because a request that is issued and then abandoned costs real provider spend and
  returns no reasoning. Whatever the loop stops on, the verdict is NEEDS_HUMAN, which
  never auto-closes (#3 untouched).
- **A request that was issued and then abandoned still reaches the usage ledger.**
  `asyncio.CancelledError` is a `BaseException`, so a cancelled provider call slipped
  past the gateway's error handling and wrote no `UsageDoc` at all — provider spend
  invisible to the cost page and to every budget rollup. It is now recorded once, with
  the deliberately non-provider failure class `abandoned`: stopping a call is our
  decision, not evidence about the provider, so it never feeds the health tracker or the
  circuit breaker (#6 restored without polluting the provider failure vocabulary).
- **An out-of-range `caps` value in a settings request is rejected, not silently
  rewritten.** `PUT /api/settings` carrying `caps.timeout_seconds = 0` answered 200 and
  stored 1 — a value the operator never typed and just as unusable as the one they meant
  to reject — because the repair validator that keeps an already-stored document loadable
  runs before any field constraint can fire. The request body is now checked against the
  declared floors and answers 422, while a STORED document is still repaired rather than
  reverting the whole `Preferences` document. `GET /api/settings/schema` also publishes
  each declared `minimum`/`maximum`, so the schema-driven Advanced settings renderer can
  bound a control instead of learning the floor from a rejection.
- **The provider circuit breaker scores the evidence it actually holds.** The trip
  evaluation read a stale, pre-trim alias of the outcome ring, so a single failure after
  an idle gap could open a key whose quorum is ten — logging a transition that reported
  `samples=1` against a policy declaring `minimum_calls: 10` — while the 21st sample was
  scored over 21 entries rather than the 20 the ring keeps. `outcome_max_age_seconds` is
  also now an IDLE-GAP bound rather than a per-sample expiry: expiring each sample drained
  the ring faster than a modest deployment filled it, making the failure-rate arm dead
  code below roughly 240 calls a day per key — the exact volume dependency a COUNT window
  exists to remove. Evidence is aged on READ as well as on write, so a decommissioned
  provider/model/role key drains and clears itself instead of naming an outage nobody can
  clear; a drained key never clears before its OPEN wait has elapsed.
- **`Preferences.resilience` is actually read.** The block was persisted, published in
  the settings schema and rendered as live controls, while nothing passed it to the
  health tracker: `enforce` did not enforce, every size was ignored, and
  `/api/diagnostics/health` reported a policy the operator never configured. A
  default-constructed block is byte-identical to the mirrored defaults and leaves
  `enforce` off, so a deployment that never edits it is unchanged.
- **One rate-limited provider call can no longer park a worker for the whole case
  budget.** `RETRY_AFTER_MAX_SECONDS` clamped each individual sleep but not their sum, so
  an ordinary `Retry-After: 60` cost `(attempts - 1) x 60s` — 120s at the default three
  attempts, the entire default `caps.timeout_seconds`, and an interactive chat turn has
  no case budget to be cut off by at all. The budget is now cumulative over the call.
- **An unset API key says which key to set again.** Sanitising the gateway's failure
  message (which exists to keep attacker-influenceable provider response bodies out of
  Case fields and therefore out of prompts, #9) also flattened the gateway's OWN
  pre-request messages, so the model-test dialog answered "provider call failed
  (not_configured)". Those three literals contain no provider bytes and now pass through;
  a provider body echoing one of them still cannot, because the allowlist matches our own
  exception type as well as our own text.
- **Excluding a precedent case now removes it, or says it did not.** The removal was
  reported `complete: true` whenever the fail-soft delete returned "not found" — which is
  also what it returns when the store RAISED, so a store outage read as a finished
  removal while the precedent stayed in the corpus and kept being retrieved into prompts.
  Completeness is verified by re-reading, and fails closed. Precedent still held under the
  pre-fix shared `seed:resolved_case` grouping is converged onto its per-case document
  instead of being skipped, which was the only handle the delete had — skipping it made
  the exclusion a permanent no-op that a re-issue and a full rebuild could not finish.
  And retrieval now filters excluded cases as a backstop, so a chunk that could not be
  deleted still cannot reach a prompt.
- **An unreadable exclusion store no longer means "nothing is excluded".** On a process
  that had never held the set — a cold start whose first read failed — the empty
  in-memory set was treated as an empty DENY LIST, so the next projection re-derived
  every excluded precedent; because `resolved_case` is exempt from the stale sweep, those
  chunks then survived a full `rebuild_corpus()` and the exclusion silently undid itself.
  "Unknown" is now distinguished from "stale but known": a projection that cannot know
  leaves the existing corpus untouched, and the single-case producers derive nothing
  rather than everything. A process that has read the set once still keeps its last
  known-good copy and projects normally.
- **The investigation-progress stream reaches a rendered surface.** The client listened
  on `agent`, a channel nothing has ever published (the pipeline publishes `agent.step`),
  and after the name was corrected every subscribed component still dropped the frame.
  `CaseActivityFeed` now draws in-flight agent steps as transient rows above the
  persisted timeline, on the SAME subscription the activity nudge already uses — one
  socket per case room. The steps are a narration: nothing is decided from them, and the
  authoritative case record still comes from the API.

### Added

- **Dynamic chat suggestions (Round 13).** `GET /api/chat/starters?surface=home|thread|case`
  serves the new-chat cards, the catch-up line and Case Manager case chips
  (`ChatStartersInfo`), computed by `engine/chat_starters.py` from cases, source health,
  campaigns, approvals and spend under the caller's grants and tool catalogue: no model
  call, no log read, no audit row, no usage record, exact counts only, cached per caller
  for 60 seconds. Seventeen signal families are ranked by urgency, recency, whether they
  concern the caller's own cases, and novelty, then filled with everyday questions. A card
  that names a case, rule, source, campaign or ATT&CK technique carries a server-worded
  question (`agents/chat_starter_text.py`) that the client sends byte for byte with
  `origin: "starter"`; the engine sends the value to the model in its own `entity_ref`
  untrusted fence with a fixed note, live and on replay, and refuses values that fail the
  per-kind grammar or start like a role marker. `POST /api/chat/starters/events` records
  `viewed`, `used` and `dismissed` (opaque keys only, at most 30 a minute) in the new
  per-user `chat_starters` KV document (visit clock, counters and hidden-for-a-day
  families; never question text), cleared with the user and by a factory reset. Visits
  drive a "Since …" catch-up line and shift cards (a first visit after 8 hours starts a
  shift; a handoff card 7 to 13 hours later). The organisation switch
  `chat_agent.dynamic_starters` and the personal switches **Suggestions when a chat
  starts** and **Suggested follow-ups** (`UserPrefs.misc.chat_suggest_start`,
  `chat_suggest_follow_ups`) default on.
- **The start screen (Round 13).** A bottom-anchored stack above the docked composer: a
  greeting with the analyst's first name, the catch-up line or "Ask about cases, logs,
  metrics or this console.", 3 or 4 suggestion cards by the measured lane width (never
  truncated; reason line; urgency dot), **Hide for a day** with Undo (the next card takes
  the hidden card's own slot; Delete or Backspace on a focused card), and category pills
  (Investigate, Hunt, Posture, Report, Learn the app, All prompts) that open the prompt
  library filtered. One tab stop with arrow keys, Home and End; refreshes every two
  minutes but never under the pointer or focus. A quiet catch-up line can sit above the
  composer in a conversation whose last answer is 30 minutes old, and Case Manager chat
  offers up to three value-free case questions.
- **Anchored follow-ups (Round 13).** `agents/chat_followups.py` picks at most 3 follow-ups
  per answer, live and in Demo, from deterministic value-free chips built from the
  answer's own results and the model's own suggestions that name something the answer
  shows; repeats and chips needing a lookup the caller cannot run are dropped, and no
  extra model call is made. They sit in one quiet row with the zero-result chips; after
  five unused answers only the first shows.
- **Conversation titles from the first answer (Round 13).** The final header gains
  `title`, asked for only on a conversation's first answer and accepted only as one
  sentence-case line of at most 48 characters; the store applies it only when it creates
  the conversation, so a rename always wins. While the first answer is written, the
  toolbar and a temporary history row show the question's first words.
- **Settings and options (Round 13).** **Settings → General → Chat assistant** gains
  **Suggest questions from live data** and one **Typed-out answers** control (Off,
  Allowed (off by default), Allowed (on by default)) over the existing two keys. The
  composer's Options menu gains the two suggestion switches. The shortcut sheet lists
  "Hide a suggestion for a day: Delete or Backspace".
- **Chat without per-question limits** (`ChatAgentConfig.limits_mode`, default
  `unlimited`). A question ends when the model writes its answer or the analyst presses
  Stop. Guards end pathological loops without cutting a working answer: an identical
  lookup is reused instead of re-run, three steps without progress force a final answer
  ("Stopped repeating the same lookup"), a model call silent for `model_step_timeout_s`
  (default 300 s) is retried once, and a hidden fuse of 200 model calls or 60 minutes
  makes the assistant answer from what it gathered ("Wrapped up after a very long
  investigation"). `bounded` keeps the previous per-question limits for operators who
  want them.
- **Automatic continuation.** Every model step asks for the model's maximum output on a
  streaming provider (4,000 tokens per step on a blocking provider); an answer that
  reaches it continues in another step through the same gateway, keeps streaming, and is
  never shown cut (`text.continued` stream event, `ChatResponse.continued`).
- **Context-window management instead of caps.** Replayed history past about 35% of the
  model's context window is folded into a running conversation summary (one metered
  call, stored on the conversation, replayed inside a new `CONVERSATION_SUMMARY`
  untrusted fence); inside a long investigation, older lookup results shrink to their
  result lines and the new read-only `recall_observation` lookup reads them back. Type
  `/compact` to summarise on demand.
- **Exact case aggregation for chat and dashboards** (`engine/case_aggregate.py`,
  `engine/time_windows.py`): Elasticsearch composite and calendar `date_histogram` and
  SQL `GROUP BY` push-downs, else a bounded streaming fold that keeps only counters. The
  new `case_stats` lookup counts and breaks down every case (by month, week, severity,
  status, verdict, rule, assignee, source, ATT&CK and more, with up to four compared
  periods); `search_cases` totals are exact; `cost_usage` reads the usage aggregate;
  `log_stats` buckets by week, month, quarter and year. A store failure mid-scan is
  reported as partial with the counted share, never as a smaller exact number.
- **Any time window in chat**: all time, `now-N[d|w|M|y]`, calendar periods (today …
  last year, year to date) in the operator time zone (`SlaPolicy.timezone`), named
  months, quarters and years, and ISO ranges; "previous period" and "same period last
  year" comparisons drawn as comparison tiles and grouped columns ("new" for a zero
  baseline, a small-sample badge under 20 cases).
- **Clarifying questions** (`ChatResponse.clarify`, origin `clarify`): up to four options
  plus "Something else…"; the history row shows Needs input. **Zero-result suggestions**:
  one-click chips that widen an empty search.
- **Reports from chat** (`ChatResponse.saved_report`): an answer that asks for a report is
  saved to the Reports library by the server from the persisted answer, with **Open** and
  **Export** under it (`POST /api/reports/from-answer` retries a failed save); **Save
  conversation as report** (`POST /api/reports/from-conversation`); new `executive`,
  `monthly`, `infographic` and `investigation_brief` templates and an infographic Brief
  layout; reports hold 60 items, and a long whole answer continues in "(continued)"
  sections; the Reports library shows each report's source conversation
  (`source_conversation_id`).
- **Step inspector** (`GET /api/chat/conversations/{id}/messages/{message_id}/steps/{index}`):
  what each lookup sent and exactly what the model saw, with Retry step and Explain this
  step; invisible and look-alike characters are shown as escapes.
- **Answer ratings** (`POST /api/chat/feedback`, `GET /api/chat/feedback`,
  `GET /api/chat/feedback/summary`): thumbs up or down with a reason and a comment,
  owner-scoped, audited, never used for training; chat's metrics lookup reports your
  own counts.
- **Add to case**: post a Workspace answer to a case thread as your own comment, after
  previewing it (`cases:comment`); the case's status, verdict and disposition never
  change. An answer to a clarify option quotes the question and the option ("Show me the
  trend → Cases").
- **Prompt library and promptbooks**: categories, favorites, search and read-only
  starter prompts; `{name}` placeholders filled before sending; promptbooks run 2–10
  prompts as consecutive questions with a step counter and Stop, stored in the existing
  saved prompts.
- **Ask AI** chips beside IPs, hosts, users, hashes, domains, URLs, e-mail addresses,
  rules and case IDs in Cases, Logs and Case Manager (`POST /api/chat/entity-question`):
  a new chat asks a server-worded question about the value, which stays fenced as
  untrusted and never counts as the analyst's own words for indicator lookups.
- **Agent-working indicator and rejoin.** A turning ring on the Chat item in every
  navigation form (accent dot for a new answer, amber for a question waiting for input
  until it is opened, red for a failure), an optional ring around the logo (**Animate the logo while chat
  works**), history-row statuses, a tab-title prefix and one "Answer ready" notice when
  chat is off screen. Leaving the chat detaches instead of aborting; returning or
  reloading rejoins the answer live (`GET /api/chat/turns/active`,
  `GET /api/chat/turns/{turn_id}/events?after=`, owner-only `chat.turn` events on the
  `chat` topic). The rejoin buffer keeps at most 1,000,000 characters of the newest
  answer text per turn; a rejoin from before text it dropped restarts the live text from
  what it kept (a `text.reset` line), and the finished answer is always whole.
  An answer, question or failure seen on one console is no news on the
  others: marking a conversation read and showing a turn's outcome
  (`POST /api/chat/turns/{turn_id}/seen`) publish an owner-only `chat.read` event on the
  same topic. Case chat keeps its transcript across tab switches.
- **Conversation width**: Comfortable, Wide or Full width (default: the chat fills the
  screen when the side menus are collapsed) in the thread menu, saved per user; prose
  keeps a readable measure while blocks use the whole lane. Charts gain Group by, zoom,
  legend toggles, line end labels sized to the chart, PNG and SVG download and per-block
  Full width; long answers get a contents list and Jump to end; Ctrl/⌘+Shift+C copies
  the last answer.
- **Optional daily chat spending limit** (`chat_agent.chat_daily_cap_usd`, off by
  default).
- **Remember me** on sign-in: a warning dialog, a remembered username, passwords saved
  only by the browser's password manager, and a persistent server-bounded session
  (6, 12 or 24 hours, default and maximum 24, never past the absolute lifetime; the
  standard idle limit still applies unless a separate one is set). MFA and step-up are
  never skipped. Administrators turn it off, shorten it, add an inactivity limit or
  exclude roles under the session policy (`session_policy.remember_me`); it needs HTTPS
  with secure cookies. Account and Admin sessions show a Remembered badge and an Expires
  column. Turning it off or excluding a role ends live remembered sessions where an
  ordinary sign-in would (at `AUTH_TOKEN_HOURS` from sign-in).
- **Word and Excel report exports**, generated in the browser with an in-repo ZIP
  writer (no new dependency), and a one-click **Download PDF**.
- **Reduce transparency** (Settings → Account → Appearance & customization) for the
  console's frosted top bar and toolbars, alongside the device's reduced-transparency,
  reduced-motion and increased-contrast settings.
- **Analyst-confirmed false positives** beside the AI-verdict FP rate
  (`analyst_confirmed_fp`), counted only from graded feedback or an explicit
  classification.
- **Case Manager**: a server-backed queue (Active, Mine, All; exact totals; search,
  filters and sort over the whole store; Load more; live updates over a new `cases`
  realtime topic), a keyboard model (J/K, X, Shift-select, A/C/E/H/R/M/T, Alt+1…6, `?`),
  a facts rail beside every tab, **Close & next**, and **Reopen** for eight seconds after
  a close. `GET /api/cases` gains `q`, `assignee`, `severity` and an exact `verdict`
  filter.

- **A replay harness, because the A/B question could not be answered by waiting.**
  A new durable job kind, `replay_experiment`, replays FROZEN investigation fixtures
  through one or two named arm *configurations*, now, against one pinned corpus
  snapshot, and scores close-eligibility per fixture by importing and calling the
  production `case_manager.decide()` offline against the deployer's configured policy.
  Scoring is paired: an exact-binomial McNemar over the discordant cells, never
  reported without `a`, `b`, `c`, `d` and `n_pairs` beside it. Before any arm-versus-arm
  claim the run MEASURES each arm's own self-consistency from its repeats — the shipped
  default completion family drops the configured temperature entirely at the provider
  boundary while other providers send it, so the floor is deployment-specific and only
  a measurement is honest. A difference that does not clearly exceed that floor is
  reported as `indistinguishable_from_noise` in a machine-readable field, and an
  insufficient-evidence result is never converted into a score — an insufficient
  comparison ships its raw counts and NO rate, difference or p-value beside them. The
  guard compares like with like: `rate_difference` is a NET signed difference, so it is
  tested against the largest NET close-rate swing any arm shows against itself, never
  against the GROSS per-fixture flip rate (both are reported, on their own scales).
  `exceeds_noise_floor` is a conjunction whose parts — `above_noise_floor` and
  `significant_at_alpha` — are reported separately and stay `null` where no comparison
  was performed, and a difference that clears the floor on too few discordant pairs for
  any split to reach `alpha` is reported as `underpowered` ("add fixtures") rather than
  as noise. Every rate ships with its denominator and is `null` when that denominator is
  zero; the per-arm headline rate is computed over the PAIRED population so it cannot
  contradict the paired table beside it. The report and manifest record the decision
  POLICY (`policy.fingerprint`) as well as the corpus, because `close_eligible` is a
  function of both.

  Two things this deliberately does **not** claim. It cannot answer the retrospective
  question about a change that already shipped: the only two paths from a stored case
  back to its alert content either re-query the live log surface (whose contents roll
  with retention) or synthesise placeholder events with the record content stripped,
  and no snapshot of the earlier knowledge corpus exists. That comparison is *refused
  by the API* — there is no parameter through which it can be expressed — rather than
  discouraged in prose. And it cannot execute two code builds in one process; the
  cross-build procedure is manual and is valid only when both artifacts report the same
  `corpus_fingerprint` AND the same `policy.fingerprint`, which the harness emits so the
  check is mechanical. The corpus pin is sorted on exactly what its fingerprint hashes,
  so equal-scoring chunks cannot be presented in a different order between two runs that
  report the same fingerprint.

  **Fixture capture runs forward and is ON by default** (`Preferences.replay_capture`),
  bounded by construction: a fixed slot ring over the existing shared KV — no new index,
  table, or migration — so worst-case storage is `ring_size x max_fixture_bytes`
  (12.5 MiB at the defaults). That bound holds across a CONFIG CHANGE too: every slot the
  catalog stops naming is scrubbed at the moment it is evicted, so lowering `ring_size`
  to hold LESS raw log data cannot instead strand the old records where neither the ring
  nor the purge can reach them. An oversize body or an overlong cluster is skipped
  WHOLE, never truncated and never sampled, because either would silently change the
  evidence a later replay is scored on. Capture happens after deterministic risk and
  before any model call, is fully error-isolated, and pins the RESOLVED evidence
  projection AND the capturing source's effective field mapping — without the latter a
  non-ECS source's frozen records would be queried with the global ECS defaults and the
  investigator's log tool would return nothing where production returned real evidence.
  A cluster whose sources disagree on a mapping key has no faithful frozen surface and
  is not captured at all. The log-bearing half of a body is stored as one opaque
  canonical-JSON string, so attacker-named log fields can never become document field
  NAMES in the shared, dynamically-mapped KV index; the frozen log surface is derived
  from the cluster at load rather than stored a second time. Fixtures hold raw records
  and are never returned by any API; the cases/sources tiered resets, the factory purge,
  and `DELETE /api/replay/fixtures` all scrub the body slots, and the on-demand purge
  sweeps the whole slot space the ring has ever addressed.

  The gateway is **real** — a mock proves nothing about model behaviour — so spend is
  real, and is therefore made visible rather than hidden: every usage row lands in the
  real ledger tagged `surface = "replay"` — one stable, low-cardinality bucket, so a
  replay cannot evict real production surfaces from the ledger's bounded surface
  breakdown — and one keyed audit row names who spent how much. That tag makes replay
  spend identifiable; no automatic exclusion ships, so it does appear in the headline
  cost total, and per-run spend is read from the job record rather than from the
  ledger's surface dimension. The required `spend_bound_usd` is enforced before every
  completion and every embedding, and on realised actuals at every CELL boundary;
  exceeding it CANCELS the run rather than truncating it, and no cell produced after the
  trip enters any rate or the paired table — a blocked completion surfaces as
  `NEEDS_HUMAN`, which is precisely the metric under study. Cancellation, authority and
  the lease are observed at that same cell boundary, so an operator Cancel costs at most
  the cell in flight rather than every remaining cell of the fixture. The bound is per
  JOB and a job spends in exactly one attempt: a run recovered after a worker restart is
  refused, having spent nothing, rather than resumed with a fresh copy of the ceiling.
  Everything else is isolated per cell on the Demo Mode pattern: a replay writes zero
  rows to the production case store, zero rows to any shared KV store, and zero audit
  rows beyond the job's own lifecycle transitions and that one spend row.
  `engine/case_manager.py` is untouched (#3), and the run is refused, having spent
  nothing, when the knowledge corpus is empty or not in the space queries would use.
  See `docs/development/replay-harness.md`.

- **Case evidence fields are configurable, globally and per source.**
  `Preferences.evidence_fields` / `evidence_max_chars_per_event` (Settings ›
  General › Case evidence fields) and the matching per-source
  `SourceInstance.config` keys let a deployment whose alerts carry decision-relevant
  fields the ECS default does not name surface them without a code change. `["*"]`
  ships the whole record bounded only by the budget; `[]` restores the previous
  narrow projection. Sources co-correlated into one cluster *union* their lists, so
  one source's narrow setting cannot blind another. `POST /api/sources/{id}/analyze-sample`
  additionally answers "do my alerts carry the fields that decide the case?" via
  `suggested_evidence_fields` — matched against the backend's own constants, so no
  path from the untrusted sample is ever echoed back.

- **The landing dashboard answers "how much is the agent actually closing?"** The
  Active Risk Index — a number no percentage could honestly qualify — gives up its
  place to a **Human vs AI** card: agent, human, and system close counts with their
  shares, over a windowed two-series trendline. The backend now partitions closed
  cases exactly (`human_closed` and `system_closed` join `auto_closed` in both the
  trend buckets and `quality_metrics`), so the unattributed residual is a visible
  band rather than something quietly folded into "human", and the shares total
  exactly one hundred by largest-remainder. Every band falls back to an em dash with
  a named reason when the partition does not reconcile or the sample is bounded, and
  the card states plainly that attribution is last-recorded-decider — an agent-closed
  case a human later merely acknowledges migrates into the human band.
- **Every landing metric now shows its share beside the number**, through a new
  plain-text secondary slot, each against a denominator drawn from the same
  population as its numerator, and each with an explicit condition under which it
  refuses to state a rate rather than divide by a truncated sample.
- **The noise funnel's Simple view shows percentages again**, one per stage against
  its flow parent, so the dispositions of a stage visibly sum to it. The denominator
  is named in every accessible label, and the same rule now holds in the narrow-width
  rail — the view states one rule and shows one rule at every size.
- **Source log browsing became contract-complete**: `GET /api/sources` reports
  `can_browse` from the same predicate the browse routes gate on, `GET /api/logs`
  accepts an optional `source_id` scope, every per-source entry reports whether it is
  a real backing search or a volatile tail, and both routes share one truncation rule
  so they can no longer disagree about the same rows. Pagination, filters, sort,
  columns, deep links, and export remain deliberately deferred.

- **Admin-mandated MFA, enforced inside the login phase.** A per-user `mfa_required`
  flag (settable at creation or later; distinct from `mfa_enabled`, which means
  *enrolled* — it never mints a secret and is not caught by the
  admin-cannot-enable-MFA guard). A mandated-but-unenrolled user's login returns an
  additive `mfa_enrollment_required` phase-1 response with a short-lived pending
  token; two pending-token-gated endpoints (`POST /api/auth/mfa/enroll-setup`,
  `/enroll-confirm`) let the user complete authenticator enrollment during sign-in and
  land in a full session — there is no way past the screen without enrolling. Pending
  tokens stay rejected on every other surface, an already-enrolled account cannot
  replace its factor through this path, and every step is audited.
- **User accounts carry contact identity, and creation shows what a role grants.**
  Create/edit now accept full name, email, and mobile number (rendered as plain text
  everywhere), plus the Require-MFA switch; the users table shows MFA status
  (On / Required / —) and a name-and-email line. The create dialog displays a live
  per-resource permission summary for the selected role (wildcards exploded against
  the shared vocabulary; unknown server resources rendered honestly), lets existing
  custom roles be attached at creation (validated exactly like post-hoc assignment),
  and offers inline fine-graining: an "Adjust permissions…" flow opens the existing
  role matrix editor seeded to inherit the chosen base role, behind the standard
  fresh-auth step-up.
- **19 new enrichment providers (38 registered) with built-in setup guides.** Keyless
  and default-on: CIRCL hashlookup, SANS ISC DShield, Tor Onionoo. Keyless but
  default-off (resolver/latency caveats): Spamhaus ZEN/DBL, Team Cymru MHR, Robtex,
  crt.sh. Keyed, default-off: CrowdSec CTI, Google Safe Browsing, IPQualityScore,
  ipdata, APIVoid, Maltiverse, SecurityTrails, Criminal IP, Netlas, Hybrid Analysis,
  MetaDefender, EmailRep. Every provider manifest (existing ones included) now carries
  `setup_steps` — concrete operator steps naming the exact env var — and an `example`
  of how the source helps triage, rendered on the provider cards as a collapsible
  "How to set up" guide. Score discipline holds: verdict feeds 80-90, graded
  reputations map directly, context feeds cap at 40 and never set `malicious`, so no
  context source alone can cross the fusion cut.
- **Hover trendlines on every landing-dashboard metric with an honest series.** A new
  `GET /api/metrics/trends` (metrics:view) serves zero-filled, UTC-aligned cohort
  buckets that reconcile with the quality metrics — `fp_rate` distinguishes a real
  zero from not-measured, alert volume comes from the durable noise counters — and a
  reusable hover/focus affordance (WCAG 1.4.13 keyboard-reachable) reveals the
  trendline, window, and bucket disclosure for 11 landing metrics. Metrics with no
  honest series (Critical/High split, Active Risk Index, Dwell) deliberately show
  none rather than an invented one.

- **A Console home for both new controls.** `analyst_rule_policies` is an array-of-model
  and `precedent.promotion` a nested object, and the generic Advanced settings form can
  only DESCRIBE structured fields ("edit in its dedicated section") — a section that did
  not exist, so both were reachable only through the raw API. **Settings → Case policy →
  Declared benign** now lists, edits, scopes, bounds, expires and revokes declarations
  behind a confirm dialog, stating in the operator's own words that a declaration closes
  matching alerts with no model call and no human. **Settings → Knowledge & threat context
  → Analyst-confirmed precedent promotion** carries the promotion opt-in and its
  thresholds. For a feature that closes cases without a human, being able to see and
  revoke it is not cosmetic.
- **An optional per-declaration risk ceiling.** `decide()` bounds FALSE_POSITIVE
  auto-close with `max_risk_score`; a declaration had no equivalent and closed at any
  computed risk. An operator can now say "benign here, but investigate an unusually
  high-scoring instance".
- **Analyst rule policies — an operator can state a rule-level fact and have it honoured
  deterministically.** For a detection whose alerts carry no per-case evidence, no amount
  of confirmation can help: the investigation cannot verify that *this* instance is
  benign, so it correctly routes to a human every time. `Preferences.analyst_rule_policies`
  is the exit — an explicit, audited, revocable declaration that a detection is benign in
  this estate. A matching cluster is CLOSED with `disposition=false_positive` and the new
  `DecisionBy.ANALYST_POLICY`, **with no LLM call at all**. Managed through
  `GET/PUT/DELETE /api/rules/analyst-policies[/{id}]` and
  `POST /api/rules/analyst-policies/{id}/enabled` under the unified `rules:read` /
  `rules:manage` grant. Unlike `suppression_rules` (a field==value event DROP) the case
  stays visible, audited and reopenable, so the volume remains countable. Every rule on a
  cluster must be declared before it closes, so a cluster that also fired an undeclared
  detection is still investigated. `decide()` is untouched (#3): the declaration is
  evaluated before any verdict exists, and it is excluded from every agent-performance
  statistic — false-positive rate, automation rate, auto-close health, the Noise-Reduction
  funnel, case lineage, tuner observed volume and agent-improvement evidence — so it can
  never flatter the agent. It is deliberately invisible to `analyst_confirmed_outcome`, so
  the automation can never train on its own output.
- **Analyst-confirmed precedent promotion (`precedent.promotion`, opt-in, OFF by
  default).** When the rule identity under investigation carries a unanimous, sufficiently
  large body of analyst-confirmed benign outcomes, the investigator is now told so
  explicitly and in **structured** form — a code-computed count in its own TRUSTED prompt
  block — rather than being left to infer it from a handful of retrieved prose snippets.
  This is *evidence promotion*, not a close authority: the verdict still comes from the
  model and `decide()` still applies the operator's auto-close policy. Gates: promotion
  enabled, rule identity matches exactly (a perfect-similarity hit from a **different**
  rule never qualifies), the rule's analyst history is unanimous (`max_conflicting`,
  default 0), at least `min_confirmed` confirmed benign outcomes exist, and at least one
  matching precedent was actually retrieved for this case above `min_similarity`. The
  agent's own lower-trust `model_unconfirmed` tier can never be promoted. The result is
  recorded on the case as `precedent_signal` — with an explicit status when it did *not*
  qualify — and surfaced on the Deterministic decision card, so a close that leaned on
  institutional history is auditable and reversible.
- **The product now says when more confirmations cannot help.** `GET
  /api/diagnostics/health` gains `precedent_effectiveness`: the per-rule precedent
  distribution (so starvation is visible before it bites) and a `futile_rules` list naming
  every rule that holds abundant analyst-confirmed precedent yet still routes its cases to
  a human, with the two remedies that *can* work — enrich the source, or apply an analyst
  rule policy. Each becomes a `precedent_not_effective:{rule}` warning on the existing
  alerts list, so it also reaches the Overview degradation strip. Precedent projected
  before rule identity existed is reported separately as `unattributed_documents` rather
  than counted as absent. The Console's **Analytics → Effectiveness** health panel adds a
  "Precedent by rule" tile.
- **Durable application background jobs.** `POST /api/jobs` now admits self-scoped,
  idempotent long work into one bounded strict-CAS StateStore registry. Renewable
  five-minute leases, audit-before-effect and audit-before-visible transitions, restart recovery, live-grant
  checkpoints, cooperative cancellation, terminal compaction, bounded failure details,
  actor-scoped Inbox/SSE progress, polling fallback, and verified persistent ZIP
  artifacts cover Case Manager bulk lifecycle/reinvestigation/assignment/tagging, Data
  export archive/segment, precedent bootstrap, Runbook reindex, Knowledge import, tiered
  reset, and Storage lifecycle apply. The Console's **Analytics → Jobs** page is open to
  ordinary authenticated Inbox users for their own work, conditionally adds related LLM
  Batch rows for `models:read`, and adds list-only worker health for threshold tuning,
  campaign correlation, Batch cadence loops, and the event-driven `baseline_producer`
  (`cadence=on_ingest`) for `automation:read`. Newly accepted local LLM Batch rows freeze a strict, maximum-200,
  generation-bound active effective-`models:read` audience and reconcile one stable safe
  progress/terminal Inbox note per recipient. Authorization-store outage stays pending;
  permission/generation loss revokes the note; later users/grants and legacy rows remain
  list-only. Batch notes expose bounded provider/model/count copy only and have no Cancel,
  Download, or completion toast. The audience/outbox path is regression-backed across
  strict-store outage, stable retry, revocation, account replacement, and reset fencing.
  Case-result links are strict, privacy-bounded status/assignee/
  tag context filters—not immutable exact cohorts. The updater's separate private-
  supervisor job protocol is unchanged. Factory reset replaces prior Jobs/Inbox/artifact
  state with one privileged actorless sanitized receipt. In the supported single-backend-
  process profile it drains HTTP/SSE mutation admission, quiesces producers and detached
  writers, strictly clears tenant stores/RAG/usage/audit/runtime overlays, and releases
  its fences only after the new receipt lineage is audited. A factory privacy failure
  keeps the application fenced/degraded, blocks ordinary work, and permits only a new
  freshly authorized factory retry. Successful submit/retry/cancel `202` responses and
  terminal Inbox/SSE projection wait for their transition audit; reconciliation repairs
  audit gaps before projection. Retired direct reset and
  storage-apply mutations return 410; `POST /api/jobs` is the canonical mutation path.
  Direct archive/segment export, precedent bootstrap, RAG import, and full-catalog
  Runbook reindex remain executable OpenAPI-deprecated compatibility primitives;
  Console/user workflows use Jobs, while targeted Runbook reindex remains direct.
- **Durable one-file, server-assembled portable export.** The direct
  `POST /api/admin/export/archive` walks the same safe scopes and bounded pages as the
  resumable segment contract, writes
  one NDJSON member per scope plus a terminal provenance-bearing `manifest.json` into a
  stdlib ZIP on temporary server disk, and serves it only after every selected scope has
  emitted its starting count under its declared consistency. Elasticsearch retains its fixed PIT; PostgreSQL reports the honest
  non-exact `bounded_at_start` view and KV collections remain `live_values_at_read`.
  Permission and fresh-auth are rechecked before response creation, a strict append-only
  audit row records the prepared artifact (not client receipt), and temporary files/PITs are released on success,
  failure, cancellation, or disconnect. The Console now submits either
  `data_export_archive` or `data_export_segment` to the application-job registry; both
  complete server-side and retain one verified ZIP behind `artifact_id`, while segment
  mode follows and packages all numbered envelopes without a browser loop. The direct
  archive/segment routes remain executable OpenAPI-deprecated compatibility primitives,
  and the legacy bounded v1 route remains a compatibility contract.
- **Producing-build provenance on operational records.** Every newly created case carries
  immutable creation-build `app_version` and `build_sha`; re-investigation preserves those
  original values. Every new append-only audit and usage row carries the build that first
  appended it, and idempotent retries preserve the first writer's stamp. The fields reuse
  the non-secret `/api/health/build-info` identity: the application version comes from the
  running code, and a missing `TLSOC_BUILD_SHA` remains the honest literal `unknown`.
  Historical records remain `null` and are never attributed to the build that merely reads
  or updates them.
- **Evidence-qualified knowledge-reference coverage in `GET /api/metrics`.** The additive
  `retrieval_history` block reports case-level reference coverage only: investigated cases
  that ever recorded at least one reference divided by cases with at least one completed,
  instrumented retrieval attempt, proven by `retrieval_observation_status=measured`. Array
  presence alone is never evidence. It is not retrieval quality and not a per-run hit rate.
  A truncated read or any investigated case with lifetime history unavailable keeps the
  count/rate `null` and `unavailable`; a history-complete cohort with no measured attempt
  is `insufficient_evidence`. History-complete `not_measured` cases are excluded rather
  than counted as zero.
- **`GET /api/diagnostics/health`** (auth + `settings:read`) — the operator roll-up for the
  conditions that used to fail silently: precedent-corpus size and per-source counts, an
  explicit "0 analyst-confirmed precedents available" flag, the analyst-confirmed ground
  truth actually present in case history (so a labelling gap is distinguishable from a
  broken projection), the SQL schema-migration state with its remediation SQL, and
  auto-close health. It returns **separate `alerts` and `unknowns` lists** and no composite
  score, so "nothing is wrong" and "nothing could be measured" stay different answers. It
  is read-only and seed-free — asking about corpus health never triggers an embedding
  spend — and it is deliberately not on the unauthenticated `GET /api/health`, which is
  byte-identical.
- **`GET /api/metrics/auto-close-health`** (auth + `metrics:view`) — the rolling auto-close
  rate as a first-class signal with one explicit status: `disabled`, `no_volume`,
  `collapsed`, `never_fired`, `degraded`, `insufficient_evidence`, or `ok`. A near-zero
  rate only means an outage while decided volume holds steady, which is what separates
  "auto-close died" from "quiet night"; thin evidence reports an unavailable rate and a
  reason rather than a healthy-looking number.
- **Console: one shared Agent-health authority with a focused home.** The complete
  diagnostics roll-up now lives above **Analytics → Effectiveness** and follows that
  tab's 24h/7d/30d range at the stable `#/metrics?tab=effectiveness` URL. Overview uses
  the same reducer but renders only one compact strip for a positively detected
  degradation; healthy, unsupported, or unauthorized signals take no dashboard space,
  and unknown/unmeasured evidence remains distinct from healthy. Each endpoint keeps
  its independent `settings:read` or `metrics:view` grant, and superseded health reads
  cannot cross ranges.
- **An opt-in, default-off lower-trust precedent tier.** A fully autonomous deployment
  produces no analyst-confirmed outcomes, so its precedent corpus is permanently empty:
  auto-close depends on precedent, precedent depends on analyst labels, and analyst labels
  only exist if somebody works a queue the product exists to keep empty. The escape hatch is
  a separate, explicitly weaker tier — `rag.use_unconfirmed_resolved_cases` — that indexes
  the agent's own auto-closed verdicts as a distinct `model_unconfirmed` class, never a
  loosening of the analyst-confirmed gate, which is untouched. Four composing guards
  (confidence floor, minimum recurrence, age-out, context-share cap) plus a rank penalty and
  an unconditional ordering invariant stop the agent's own drift being fed back to it as
  evidence. Both tiers remain UNTRUSTED-fenced (#9) and render under headings that cannot be
  confused. `POST /api/rag/precedent/bootstrap` bulk-ratifies a backlog — permission-gated,
  audited, bounded, idempotent, dry-runnable, and requiring an exact acknowledgement string —
  and writes a history event that is deliberately invisible to the analyst-outcome
  classifier, so the threshold tuner sees exactly what it saw before.
- **Console: the tier and its guards in Knowledge settings**, labelled lower-trust and
  off by default, and described as feeding the agent prior model judgements rather than
  analyst decisions.
- **Console: the tuning inertness reason** wherever per-rule noise is shown, so a noisy
  rule that receives no correlation-threshold recommendation says why instead of going
  silent. `GET /api/tuning/recommendations` rule rows gained the additive
  `correlation_n_inert`, `correlation_n_inert_reason` and `correlation_n_inert_detail`
  fields.
- **Console: the analyst-comment disclosure.** A note written on a close or a
  confirm-false-positive, and a comment written on the AI grading, are embedded into the
  resolved-case precedent chunk and read back by the investigator on similar future cases.
  In production an ordinary operational aside became durable evidence and depressed
  investigator confidence to just under the auto-close bar, so nothing closed — the text was
  well-formed, and its meaning was the problem, which no amount of sanitising could have
  caught. Both fields now carry a short label saying what the note becomes.

- **`POST /api/proposals/bulk-reject`** (`proposals:approve`) — clearing a stale queue no
  longer means one request per proposal. Bounded to 200 ids with a mandatory reason, it
  reuses the single-reject body per proposal so every rejection still goes through the
  strict append-only audit path, and reports per-item outcomes so one bad item never
  aborts the batch. The field report asked for this to *avoid* the strict-audit path
  because that path was broken; it is fixed now, and bypassing it would have traded a
  fixed bug for a permanent hole in the audit log.

### Changed

- **Overview modules on grouped panels (Round 13).** Each Overview module, the KPI strip and
  the Deeper analytics header sit on a soft tinted panel (a step deeper than the page in
  light, a step lighter in dark) with rounded corners and no border or shadow, so where one
  card ends and the next begins is plain at a glance; band titles stay on the page. The
  panel is the new `--panel` theme token (`.surface-panel`, `bg-panel`), measured by the
  contrast gate, and the temporary `?separation=` preview switch is gone. Inside a panel the
  progress tracks, hover and selected states, control edges and badge text step with it, so
  nothing that showed on the page fades into the panel (measured in both themes, under
  increased contrast too), and the Case outcomes legend stacks under its ring when its panel
  is narrow.
- **A neater chat (Round 13).** Answers keep one 42rem reading column on the lane's left
  edge (prose at a 38rem measure and 15/24, about 85 characters a line), and small results
  (up to four key figures, an indicator, a case list, ATT&CK techniques, a short table, a
  small categorical chart) stay in it; larger blocks use the whole width. A block header
  shows only its `⋯` menu at rest (provenance moves to the menu's first line, Add to
  report shows on hover or focus), and caption parts shared by consecutive blocks are
  stated once in a scope line. The meta row reads "4 lookups · 6.2 s · $0.004 · Sources
  3": the cost opens the usage card that holds the tokens, an **In report** chip shows
  while the answer is in the report, and Add to report, Add to case and Ask again move to
  `⋯`. The toolbar drops its inline total; the thread menu opens with "This chat: 12.4k
  tokens · $0.03" and a **View** group for the width. The run log reads "Reading your
  question…" and "Choosing lookups…", shows status as icons, and reserves each block's
  height. The composer has a plain placeholder, a "/ commands · @ scope" hint only while
  focused and empty, a meter hidden until you type, a quieter focus frame, two-line `/`
  menu rows with sticky headings, a one-line scope hint with "How ranges work", and
  permission sentences in the access list. History search shows every hit's snippet, the
  report panel lists reports saved from the chat, the prompt library row is its Use with
  "Favourites", the Active Risk Index tile matches its neighbours' height, and Case
  Manager's quick actions read "Summarise the case", "Check indicators" and "Suggest
  remediation". The prompt asks for a takeaway that names at most two figures a block
  shows and never ends an answer with a question or an offer.
- **`GET /api/chat/context` `starters`** keeps its shape but returns only the static
  everyday set (the Demo Mode card first in Demo) and no longer reads the case store; live
  suggestions moved to `GET /api/chat/starters`.
- **Chat is no longer covered by the AI budget, daily or monthly.** Chat calls
  (`role=chat` on the `chat` surface) are never blocked by the budget gate, and their
  spend is excluded from both of its ceilings (`budget.daily_usd` and
  `budget.monthly_usd`), so chat can neither be paused by investigations' spend nor
  push investigations to Needs human. Chat's only spending bound is the optional daily
  `chat_agent.chat_daily_cap_usd`; there is no monthly chat bound. Every chat call is
  still metered through the one gateway and written to the ledger;
  `GET /api/budget/status` reports chat's share as `excluded_today`. Report summaries
  still count toward the budget. The composer's budget alert now describes what happens
  to automatic investigations.
- **Chat limits migrate once** (`chat_limits_version`): stored configurations become
  `unlimited` unless an operator had changed a per-question limit, which keeps `bounded`
  with those values. Concurrency defaults rise to 4 questions per user and 16 per
  backend (a capacity bound; over it the client waits with "Waiting for another answer
  to finish"), and `model_step_timeout_s` to 300 s. In Bounded mode `max_parallel` is
  limited to `max_tool_calls` at run time only, so switching modes is lossless.
- **Sign-in without Remember me now uses a browser-session cookie** instead of a
  persistent 12-hour cookie; `AUTH_TOKEN_HOURS` now sets the token lifetime of those
  sign-ins only. Bearer-token clients are unaffected by the cookie change; their token
  lifetime is `AUTH_TOKEN_HOURS`, now at most 144 hours.
- **`AUTH_TOKEN_HOURS` above 144 is reduced to 144** with a startup warning, so a revoked
  token cannot outlive its session-registry row. This also applies to bearer tokens:
  automation that relied on longer-lived tokens (for example 720 hours) must
  re-authenticate at least every 6 days.
- **New chat error responses.** `409 chat_request_in_progress` now also carries the
  running turn's `turn_id` and `conversation_id` when that turn runs on this backend
  (beside `retry_after`), so a client can rejoin it;
  a same-key retry of a billed turn that ended without a saved answer returns
  `409 chat_request_failed` (send the question again with a new idempotency key); a
  turn whose account record cannot be read is refused with
  `503 chat_account_unavailable` and `retry_after`; and `429 chat_busy` gains `scope`
  (`user` or `global`) and `limit`. A running answer stops when its sign-in or access
  ends (sign-out, a revoked session, sign out everywhere, a disabled, deleted or
  replaced account, an expired access token, or a role change that removes a grant it
  uses): the stream ends with a non-retryable `turn.error` (`internal`), and
  `POST /api/chat` answers `401 session_invalid` (reason `session_ended`) or
  `403 chat_access_changed`.
- **Deleting a user account also deletes that user's Workspace chat conversations,
  answer ratings and reports**, and stops their running chat answers. Audit records are
  kept.
- **Stop** abandons an in-flight model call at once in Unlimited mode (ledgered as
  abandoned) and keeps what was written; Bounded mode still lets the call finish.
- **Chat answers and conversations are stored in full**: each answer also gets its own
  exchange document, so answers of any length replay byte for byte and messages are no
  longer removed from a conversation; the conversation detail returns the newest 100
  messages with `earlier_message_count`, and older ones are paged
  (`GET /api/chat/conversations/{id}/messages`). Conversations carry `status`
  and `unread`. A running turn's lease (10 minutes) is renewed every minute.
- **Honest routing.** `unsupported` is honoured only when no data lookup ran; otherwise
  the answer carries the new `limited` notice ("Answered with what chat can read").
  "Product help" is shown only when no data lookup ran. Unknown lookup inputs are
  refused visibly. A tool window wholly outside the selected time chip is refused
  (`OUTSIDE_SELECTED_RANGE`) instead of silently replaced, and chat time windows have no
  90-day ceiling.
- **Dashboard counts.** The `/api/metrics` headline counts (total, open, needs human,
  closed, and the counts by status, verdict and disposition) and the Open Cases stock are
  exact store-wide counts at any size and agree with chat. Every Overview window figure
  (Total Cases, Total Critical, Resolved / Closed, Auto Closed, the AI-verdict FP rate)
  and the heavier rollups analyse up to 20,000 cases per window, instead of reading a
  fixed newest page; a larger window is marked truncated, its counts shown as lower
  bounds (`≥`) and its rates withheld. SLA attainment is `null` with a
  reason, not 0%, when nothing was scored, and SLA scores use the priority shown on the
  case.
- **Overview**: two titled bands (Alert flow; Cases and response) instead of stacked
  cards, KPI numerals that never truncate, **AI-verdict FP rate** (was False Positive
  Rate), a **Response time** card, and one **Deeper analytics** section whose open state
  follows the user across devices and which summarises its contents while closed. The
  Metrics page's store-wide total is labelled **Total cases (all time)** (was "Total
  cases (7d)").
- **Case outcome headline.** Once an analyst classifies a case, the classification is
  the headline everywhere ("Closed as false positive") with the AI verdict as a labelled
  second line; the Cases list gains an **Outcome** column and its **Needs human** tile
  counts open cases only. Every close and resolve path, single and bulk, captures a
  disposition, which starts empty; bulk close requests accept `disposition` and
  `disposition_declared`. Agreement statistics count only real comparisons.
- **Report exports**: one flat export menu (PDF, Word, Excel, Markdown, HTML, CSV,
  JSON); defanging covers PDF, Word, Markdown, HTML and the Excel Report sheet, never the
  Excel table sheets, CSV or JSON; log text is escaped in Markdown.
- **Apple design foundations**: size-specific tracking, concentric radii, one material
  for floating chrome, one spring vocabulary, overlays that scale from their trigger, and
  KPI tiles whose context wraps under the number.

- **`web_application_abuse` is now a RESERVED bundled playbook id.** The bundled
  web-application procedure was renamed off one deployer's LMS product name as part of
  the vendor-agnostic pass. A deployment that had already authored an operator playbook
  under that id keeps the stored document, but the bundled procedure becomes
  authoritative and the operator row is inert — surfaced as `shadowed_by_bundled` in
  the playbook reload summary. Re-author the displaced procedure under a
  deployment-specific id.
- **The bundled-playbook portability lint covers every rule-name criterion, under one
  grammar.** `registry.select_playbook` matches `match.rule_ids`, `match.any_tags` and
  `match.mitre` against the same cluster rule set — and a playbook declaring only the
  soft criteria is selectable *solely* on such a hit — so linting `rule_ids` alone let a
  copied SIEM title in `any_tags` deployment-lock a playbook while the contract reported
  clean. All three are now linted (`mitre` against the ATT&CK technique grammar), and
  `rule_ids` shares the one `PORTABLE_ID` grammar used for seeded `RuleDefinition.name`
  values, since `RawEvent.from_hit` makes them the same namespace. The two previously
  disagreed on the shipped `waf-nginx-access`, certifying it at one end and rejecting it
  at the other.
- **The sign-in surface gained two identity accents, rebuilt from first principles.**
  The primary CTA is now a gradient-faced `ShineButton`: a blurred cyan-to-orchid halo
  sits rotated and invisible at rest and un-rotates into place on hover or keyboard
  focus, a soft gradient blob sweeps the face once per interaction, and the label is
  gradient-clipped until hover flattens it to solid white. The corner appearance
  control is now a `ThemeModePill` that names the mode you are in — a crescent on the
  left and a disc on the right scale-swap, the label slides toward whichever glyph is
  showing, and two blurred orbs behind the pill trade sides on every toggle. Both are
  pure CSS scoped to `.login-auth-canvas`; no animation library is involved and neither
  lands on a lazy chunk, so first paint is unchanged. The CTA also moved to the
  full-width 48px geometry the page's other primary actions already used.
  All three theme modes remain reachable: the pill reflects and sets the *resolved*
  appearance, and a round *Use system theme* reset beside it keeps `system` a first-class
  choice.
- **Login accent colour is now measured and gated, not chosen by eye.** These are the
  only surfaces in the console that paint text on a raw gradient rather than a semantic
  token pair, so the existing token-contrast gate is structurally blind to them. A new
  `login accents` design gate re-derives the worst case straight from `theme.css` on
  every `npm run gates` and every Vitest run: it composites each face stop with the
  sweep at its peak keyframe opacity and the overlay tint at its declared per-theme
  opacity, measures against both label stops, and samples the pill's label zone across
  the span the sliding label can actually occupy. All 362 composites clear 4.5:1. The
  ramps these are modelled on do not — which is exactly why the shipped ones are deeper.
- **The login focus ring is visible again.** The identity canvas overrode `--ring` to a
  grey measuring 1.84:1 on the white slab, well under the 3:1 WCAG 2.4.11 bar for a
  focus indicator. Light is now 4.74:1 and dark 5.65:1, which every control on the
  canvas inherits. The indicator is also drawn on each accent's opaque child rather
  than on the button, because an element's outer box-shadow paints before its
  descendants — a ring on the button sat underneath the halo, on exactly the state that
  shows the ring.
- **The login accents survive forced-colors mode.** `forced-color-adjust: none` opts an
  element out of the UA's own correction, so any state selector that outranked the
  fallback on specificity kept a hard-coded colour the system theme never sees: the
  appearance pill's dark-state navy ink, and the disabled CTA's muted face and label.
  The disabled CTA is the resting state of the password step, so that was the default
  rendering, not an edge case. Both now hand back to `ButtonFace`/`ButtonText`, with
  `GrayText` for the genuinely inert state.
- **A submitting sign-in button no longer looks like a dead one.** The CTA is disabled
  both while nothing is typed and while the request is in flight; the inert treatment
  now excludes the busy state, so clicking Sign in keeps the gradient and shows the
  spinner instead of flattening to grey.
- **A log source now DECLARES its severity ladder instead of the suite guessing it.**
  Every severity surface (the case severity chip, the Noise-Reduction band split, the
  OCSF `severity_id` a normaliser stamps, a feed's `severity_floor` gate) used to
  reconstruct a source's native range from a mix of connector type and the magnitude of
  the value itself — `raw <= 10 ? raw * 10 : raw`. That guess cannot tell a genuinely low
  0-100 score from a high 0-10 rating, and it inverted both: an OCSF Informational score
  of 8 read as High, while a rule level of 12 from a source the type branch could not
  classify read as Low. A source now
  carries ONE number, `severity_scale_max` (**Log Sources → the source → Advanced →
  Severity ladder maximum**), and every surface projects through the same formula,
  `min(100, max(0, raw / severity_scale_max × 100))`.

  **What an operator must do:** *declare `severity_scale_max` for any source that does
  not rate severity on 0-100* — for example `10` for a 0-10 ladder, or `16` for a 0-16
  rule level. A source that leaves it blank is read AS-IS on 0-100 (the identity
  projection, which is what every OCSF normaliser already emits). One connector ships a
  seeded default (a 0-16 rule level), applied only where the operator has declared
  nothing; declaring your own value always wins, and the seed then stands aside.

  No migration, no backfill, and no new required config: the field is optional
  everywhere, already-stored source configs validate unchanged, and nothing is persisted
  onto a case. Note that the durable Noise-Reduction counters are bucketed by band at
  WRITE time, so a band split recorded under a different ceiling cannot be re-projected —
  the posture comparison reports itself unavailable across such a boundary rather than
  crediting the change as a measurement.
- **The top KPI is Critical alone**, not Critical/High, and deep-links to that
  severity.
- **Demo mode moved into the top bar.** The banner took a full-width strip above
  every route; a compact pill now sits beside the release badge on every viewport,
  its popover keeping the isolation explanation and the Reset and Exit-and-clear
  actions.

- **The landing dashboard is now the "Cyber Defence Center"** (renamed from
  "Security Command Center"; the exported constant and boot-guard anchor are
  unchanged, and append-only history keeps the old name). The design pass unifies the
  band framing across the KPI strip, instrument band, and operations band, gives the
  burndown chart a real legend, and discloses the new hover-trend affordance in a
  quiet footnote — all inside the existing token system.
- **The false-positive-rate tile no longer shows a comparison percentage.** The delta
  chip compared against the previous window without saying so; it and its footnote are
  removed (the Analytics posture page's compare machinery is untouched).

- **Proposals carry an evidence fingerprint and derived provenance.** A proposal records a
  deterministic fingerprint over the keys defining its recommendation and over the
  analyst-sample counts with their provenance, and approval refuses a mismatch with a
  machine-readable code rather than applying stale reasoning. `analyst_samples` is now
  broken down into independent analyst outcomes, feedback labels, explicit dispositions,
  bulk-ratified model verdicts, and unlabelled cases — and that provenance is **derived,
  never self-declared**, so a payload claiming independent evidence while carrying only
  bulk ratifications is still reported as `bulk_ratified` and is unapprovable. Bulk
  ratifications are counted out of the sample total, so they cannot move a threshold. This
  is the defect that let a backfill present model verdicts as analyst-confirmed evidence.
  **Every pre-existing pending tuning proposal that would apply a change is therefore
  unapprovable until re-drafted** — deliberately, because those are precisely the rows
  whose analyst labels may be backfilled model verdicts.
- **Lapsed proposals expire.** `expires_at` existed but nothing swept it and expired
  proposals still rendered as actionable. A lapsed row is now projected as `expired` at
  read time (a view, never a write, so a failed sweep costs durability but never honesty)
  and swept durably. Approving an expired proposal is refused at the claim, before any
  audit row or effect; rejecting one stays available, which is what makes a queue
  clearable. Suppression proposals are exempt, because their `expires_at` is the lifetime
  of the rule approval materialises rather than a review deadline.
- Analyst notes carried into a precedent chunk are bounded and flattened, so an
  operational note cannot reshape the corpus. Where the bulk projection has no
  caller-supplied note it recovers the note already persisted on the case, so a
  reprojection no longer blanks every note.
- Approval audit summaries now record `decision=authorized effect=pending
  finalization=pending`, so a row never claims a confirmed effect before it has run.

### Upgrade notes

- **Round 14: Elasticsearch audit index.** Before Round 14 writers run on an Elasticsearch
  state backend, apply `deploy/mappings/tlsoc-agent-audit.template.json` as the index template
  `tlsoc-agent-audit-template`, then roll the audit write index (`POST
  tlsoc-agent-audit/_rollover`). Until then a date-like value in a new audit row can map a field
  as a date, and later audit-first writes answer `503 audit_unavailable`. Bootstrap cannot
  tell whether the step was done, so it logs a warning naming the step on every start after
  the first, even once the step is done (a deployment whose audit index was first created by
  Round 14 needs nothing). The shipped template has no lifecycle settings, so where Storage &
  retention is active the step also takes the audit index out of its lifecycle policy until
  you put it back ([Applying the Round 14 audit
  template](docs/operations/upgrades.md#applying-the-round-14-audit-template)).
- **Round 14: audit before visible.** Settings and account changes now fail with `503
  audit_unavailable` (nothing changed) when the audit log cannot be written. During an audit
  outage on Elasticsearch state, `POST /api/setup/secrets` still applies `es_mgmt_api_key`,
  `es_url` and `es_ca_cert` first, so a broken audit store key can be repaired.
- **Round 14: `TRUSTED_PROXIES`.** The audit client address is read from `X-Forwarded-For`
  only when the request came from a listed proxy (default the bundled Web UI service,
  `tlsoc-webui`); a load balancer in front of the Web UI must be added to the list.
- **Round 14: chat limits version 2.** A stored chat limit that equals the earlier default moves
  once to the tripled value (lookups at once 12, tool timeout 45 s, model step timeout 900 s,
  12 questions per person and 48 per backend); any other value an administrator chose is kept,
  though a deliberate choice of exactly the old default moves too. The report AI summary wait
  is capped at 280 s, below the Web UI proxy's limit.
- **Round 14: runbook migration.** On the first start, stored playbooks and runbooks are
  converted once into the runbook library, audited (one row per document plus a summary row):
  valid content stays Published with an "Imported" badge and an immediate review date, content
  that cannot be kept as it was becomes a Draft with a note, and retrieval is reprojected from
  Published text only. The legacy namespaces are left as they were and read only through a
  read-only decoder, so a rollback finds them unchanged. Automation rules that ran a playbook
  now attach the matching runbook at fire time and write `run.attach_skipped` when they cannot.
  RBAC: every stored `playbooks` grant and deny is mapped onto `runbooks` on load, and a layer
  that granted `manage` also grants `runbooks:publish` once.
- **Round 14: audit exports in Demo Mode** are refused (`409 audit_export_demo_mode`); the data
  export manifest is schema 2.
- **Round 14: audit API paging.** `GET /api/audit` keeps every earlier parameter's meaning, but
  `limit` is now clamped to 1 to 200 (it was capped at 500; without `scope` the default stays
  100), more rows come through `next_cursor`, and `total` now counts every matching row (exact
  when `total_relation` is `eq`, a lower bound when it is `gte`) where before Round 14 it was the
  number of rows returned.
- **Round 14: Discounted inference permission.** The Flex and Batch policy moved from the Jobs
  page to Settings → General → Discounted inference and saves with Settings, so changing it needs
  `settings:manage` instead of `models:manage`; every built-in role holds both grants or neither.
- **Round 14: retired settings keys.** `playbooks.enabled: false` becomes
  `runbooks.investigator_guidance: false`; the earlier `runbooks.enabled: false` (stop reference
  runbook retrieval) and `rag.use_runbooks: false` become `runbooks.rag_corpus: false`; the new
  `runbooks.enabled` is always on after the upgrade, and `playbooks.llm_select` is dropped.

- **Chat limits migration.** Review **Settings → General → Chat assistant** after
  upgrading: a stored configuration becomes Unlimited unless an operator had changed a
  per-question limit. Set the daily chat spending limit if chat spend needs a bound,
  since chat is no longer covered by the AI budget's daily or monthly ceiling
  (`budget.daily_usd`, `budget.monthly_usd`); there is no monthly chat bound.
- **Sign-in cookie change.** Users who relied on staying signed in across browser
  restarts should use Remember me. Remember me needs `AUTH_COOKIE_SECURE=true` behind
  TLS (unless `session_policy.remember_me.allow_insecure_http` is on, which is not
  recommended); a reverse proxy on the backend's own host must send `X-Forwarded-For`.
- **Token lifetime cap.** `AUTH_TOKEN_HOURS` above 144 is reduced to 144 with a startup
  warning, for browser sign-ins and bearer-token API clients alike; automation that used
  longer-lived tokens must re-authenticate at least every 6 days.
- **Chat storage and rollback.** New answers are stored in full in exchange documents in
  the existing chat namespace (plus summary, step-result, archive and live-state
  documents) and ratings in a new `chat_feedback` namespace; no migration, index or table
  is added. An image-only rollback shows each message's compact copy (answers over 24,000
  characters end there; archived messages of very long conversations are not shown) and
  ignores the chat limits mode and spending limit. See DEPLOY.md and the upgrades page.
- **Single replica.** Running chat turns and the rejoin buffer are process-local; a
  backend restart ends running answers.

- **No version bump, SQL migration, or historical backfill is required for record
  provenance or retrieval history.** The change is additive under the existing `0.1.13`
  source version. PostgreSQL and SQLite keep these fields inside existing JSON documents.
  Legacy `app_version` and `build_sha` values remain `null`.
  The Case wire contract continues to return `knowledge_used` as an array. Legacy
  `retrieval_history_status` remains `unavailable`; the new observation
  marker starts `unavailable` rather than being inferred from the historical array. A
  later fully measured modern run may advance `retrieval_observation_status` to
  `measured`, but it cannot reconstruct or change the lifetime-history marker.
- **Existing Elasticsearch templates and indices are not automatically remapped.** New
  installations receive the additive provenance/retrieval fields from the current bundled
  templates. Existing installations must update the Agentic SOC-owned templates and
  mappings through their normal Elasticsearch change process if explicit mappings are
  required; ordinary boot only creates missing templates/indices and does not reindex or
  mutate existing ones. Dynamic mapping may accept the fields, but that is not equivalent
  to applying the shipped templates retrospectively.
- **PostgreSQL deployments are migrated in place at boot** (`audit.id` → `bigint`, with the
  sequence widened); the migration is idempotent, preserves rows, and never blocks boot. If
  it fails it logs at ERROR with the exact remediation SQL and reports a `failed` state on
  the new diagnostics endpoint. If you apply that SQL by hand, do **not** apply it against a
  running backend: each pooled connection will raise one transient
  `InvalidCachedStatementError` on its next use because its cached plan no longer matches
  the column type. Restart the backend after a manual `ALTER`.
- **The approval audit `result_summary` text changed.** A proposal left mid-decision across
  the upgrade — one whose `…:approve` audit row was written by pre-fix code and never
  finalised — will collide with the new summary on retry and needs an administrator to
  clear it. This cannot occur on PostgreSQL, where no such row could ever have been written
  in the first place.
- **Disabling `rag.use_resolved_cases` no longer deletes precedent chunks.** They remain in
  the store and simply stop being retrievable, so re-enabling the source restores the
  accumulated corpus instead of starting from nothing.
- **The precedent projection window is now shared fairly across detection rules.** This
  changes WHICH analyst-confirmed cases are projected on the next re-seed — the window size
  is unchanged (`precedent.window.size`, 200), but a rule that previously took every slot
  now keeps a proportional share. Set `precedent.window.stratify_by_rule` to `false` to
  restore the previous newest-first behaviour.
- **Existing precedent is re-tagged with rule identity on the next projection.** The
  re-tag reads rule ids from the case store (never parsed out of chunk prose), reuses the
  existing document identity, and does not re-embed, so it costs no gateway spend. Chunks
  whose case can no longer be read are left alone and reported as
  `unattributed_documents` — they stay retrievable but cannot be rule-matched, so
  precedent promotion will not count them until their case is re-confirmed or re-indexed.
- **`DecisionBy` has a fourth value, `analyst_policy`.** It appears only on cases closed by
  an operator's analyst rule policy, so nothing changes until a declaration exists. Any
  integration that switches exhaustively on `decision_by` should treat it as neither agent
  nor human: it is excluded from agent-performance statistics by design, and treating it as
  an analyst outcome would let the automation train on its own output.
- **An analyst rule policy never applies to a case the agent has already investigated.**
  A cluster signature is entity-centric and excludes rule ids, so a later alert carrying
  only a declared rule can re-enter an open case. A case that already carries a verdict is
  left entirely alone, and coverage is checked against the rule set the closed record will
  actually carry (cluster + case), so an undeclared detection can never be absorbed into a
  no-model close. Analyst-owned state on an un-investigated case — grades, tags, comments,
  assignment — survives the close.
- **A grade recorded on a policy-closed case is ground truth but not agent quality.** It
  counts for the threshold tuner and the precedent corpus (an analyst labelled the alert),
  and is excluded from agreement/correction rates (no model judged it, so agreeing or
  disagreeing with it measures nothing about the agent).
- **Precedent promotion is OFF by default and must be enabled deliberately.** It changes
  what the investigator is told, so it is not adopted silently on upgrade. The window
  fairness fix and the futility report are read-side only and are on.
- **Pending tuning proposals drafted before this release cannot be approved.** They carry
  no evidence fingerprint, so they are reported as `unverified` and refused with
  `evidence_fingerprint_missing`. Reject them (bulk reject is the fast path) and let the
  tuner re-draft against verifiable evidence. On the first run after deploying, a rule with
  a stale pending proposal may briefly show both the old row and its honest re-draft; the
  old one lapses at its own expiry and is then swept.

### Legacy bootstrap correction

This correction was built as the 0.1.13 candidate, which was never tagged. It ships in 0.2.0
and is described only here.

**Canonical legacy-bootstrap identity correction.** The immutable `v0.1.12`
release passed protected source and tag CI, published the complete signed release,
and exposed all three public digest-pinned images. Canonical v0.1.1 runtime
acceptance then failed closed before any application mutation because those final
pre-supervisor backend and Web images both legitimately omit the state-schema OCI
label. The supervisor normalized the missing backend value to `unknown` but compared
the raw missing Web value, incorrectly treating two matching legacy identities as a
mismatch.

#### Fixed

- The updater now normalizes an absent state-schema label on both installed
  application components to the same explicit `unknown` value before coherence
  comparison. This admits only the existing one-time v0.1.1 host-bootstrap path.
- A mixed deployment, where only one component carries the state-schema label, still
  fails identity coherence. Any post-v0.1.1 deployment without the exact Stable
  channel, immutable revision, and schema-1 labels still fails the managed-identity
  and state-schema gates.
- Regression coverage exercises matching absent legacy labels and the mixed-label
  rejection in addition to the existing preflight tests for the v0.1.1 exception and
  unmanaged later releases.

#### Release boundary

- The correction itself introduces no application-state migration, updater-protocol change,
  signed-plan schema change, privilege expansion or frozen-base change.
- Version 0.2.0 as a whole adds two changes to that boundary: the publisher identity, the
  GHCR namespace and the OCI source label move to `ARYDESTROYER/Kavach-AgenticSOC`
  (artifacts of v0.1.12 and earlier stay valid under the former identity), and on
  PostgreSQL the first start widens `audit.id` to `bigint` in place. Updater protocol 1,
  signed-plan schema 1 and state schema 1 stay. `deploy/docker-compose.agnostic.yml`
  remains byte-identical with updater-protocol-1 SHA-256
  `e3f7ecbb0f749cc9d88f4392c58c9a63ddbd064e80ecde9f21fe9de199086fd4`.
- Version 0.2.0 must pass the complete protected Testing, `main` and tag, signed-publication,
  anonymous-pull, signature, canonical v0.1.1 bootstrap, supervisor-receipt and
  browser-acceptance gates under its own immutable tag.

## Development snapshot - 2026-08-05 - 0.1.13 Testing candidate (never tagged; folded into 0.2.0)

Folded into [0.2.0]; see Legacy bootstrap correction.

## [0.1.12] - 2026-08-05

**Governed constrained-verifier cleanup correction.** The immutable `v0.1.11`
candidate passed protected `Testing`, promoted-`main`, and exact-tag CI. Its
signed-release workflow built and pushed all three dual-platform images, signed and
verified every immutable digest, proved credential-free registry access and release
labels, generated and signed the canonical release plan, and successfully verified
that plan both on the host and inside the production-constrained updater. The
workflow then failed while its exit trap tried to unlink the mode-`0444`
verification files from their runner-owned parent directory, which still had mode
`0555`:

```text
Verified OK
rm: cannot remove '.../upgrade-plan.sigstore.json': Permission denied
rm: cannot remove '.../upgrade-plan.json': Permission denied
```

Publication therefore stopped before attestations, the GitHub Release, canonical
plan assets, Stable convenience tags, or Stable Help Center. No deployment switch
began. The tag is immutable evidence, but it is non-installable and must never be
moved, reused, or repaired.

### Fixed

- Release-fixture cleanup now preserves the verifier's original result, disables
  recursive EXIT handling, requests removal of the exact verifier container, and
  proves that exact anchored container name is absent before removing volumes or
  relaxing the bind source. Docker ambiguity fails closed and retains the fixture.
  After absence is proven, cleanup guards the runner-owned directory, restores only
  its original private mode `0700`, and removes it. The plan and Sigstore bundle
  remain mode `0444` beneath a mode-`0555` directory for the full duration of
  production-constrained verification; a cleanup failure promotes only an otherwise
  successful step and never masks an earlier release failure.
- The cleanup is deliberately post-verification workflow hygiene. It does not
  weaken the shipping updater, broaden file permissions during verification, or
  change the verifier's content, signature, identity, issuer, or compatibility
  checks.

### Release boundary

- There is no application behavior change, state-schema migration,
  updater-protocol change, signed-plan schema change, Sigstore certificate identity
  or issuer change, process-privilege change, or frozen-base change.
  `deploy/docker-compose.agnostic.yml` retains updater-protocol-1 SHA-256
  `e3f7ecbb0f749cc9d88f4392c58c9a63ddbd064e80ecde9f21fe9de199086fd4`.
- Version 0.1.12 repeats every `Testing`, promotion, `main`, exact-tag,
  signed-publication, canonical bootstrap, and browser-acceptance gate under a new
  immutable identity. It is not installable until all those gates complete.

### Publication outcome

- Protected Testing, main, and exact-tag CI passed; the complete public GitHub
  Release, signed plan and bundle, three dual-platform digest-pinned images,
  anonymous reads, keyless signatures, and Stable documentation all published and
  independently verified.
- Canonical v0.1.1 bootstrap then failed closed during preflight because both legacy
  application images omit the state-schema OCI label and the updater compared one
  normalized absence with one raw absence. No application switch, database backup,
  or state mutation began. The immutable release is cryptographically valid but is
  bootstrap-blocked and superseded by 0.1.13; never move, reuse, or repair its tag.

## [0.1.11] - 2026-08-05

**Governed native-builder portability correction.** The immutable `v0.1.10`
candidate passed protected `Testing`, promoted-`main`, and exact-tag CI, then its
signed-release job reached the fail-closed 120-minute timeout while building the
dual-platform Web Console image. The Python documentation and Node application
builder stages were architecture-independent but had not declared BuildKit's native
build platform, so the arm64 target ran `npm ci` through target emulation on the
amd64-hosted runner until timeout. No application update began, and the workflow did
not publish a complete three-image set, signatures, canonical signed plan,
attestations, GitHub Release, Stable convenience tags, or Stable Help Center.

### Fixed

- The Web Console's documentation and application builder stages now use
  `--platform=$BUILDPLATFORM`, while the final nginx runtime keeps no platform
  override and therefore inherits Docker's requested target platform.
  Architecture-neutral package installation and asset compilation therefore run
  natively without changing the real linux/amd64 and linux/arm64 runtime manifest.
- The fail-closed CI policy parses the shipping Dockerfile and requires both named
  builders to remain native and the unnamed final runtime to remain target-specific,
  in addition to the existing digest-pin checks.

### Release boundary

- There is no application behavior change, state-schema migration,
  updater-protocol change, signed-plan schema change, Sigstore certificate identity
  or issuer change, process-privilege change, or frozen-base change.
  `deploy/docker-compose.agnostic.yml` retains updater-protocol-1 SHA-256
  `e3f7ecbb0f749cc9d88f4392c58c9a63ddbd064e80ecde9f21fe9de199086fd4`.
- The immutable `v0.1.10` tag and partial backend candidate remain historical
  evidence. Because its release job timed out before the complete signed image set,
  canonical signed-plan assets, GitHub Release, Stable convenience tags, and Stable
  Help Center existed, it is non-installable and must never be moved, reused, or
  repaired. Version 0.1.11 repeats every Testing, promotion, `main`, exact-tag,
  signed-publication, canonical bootstrap, and browser-acceptance gate under a new
  immutable identity.

### Publication outcome

- The immutable `v0.1.11` tag passed protected source and exact-tag CI. Its release
  workflow built, pushed, anonymously read, signed, and verified all three image
  digests, then generated, signed, and verified the canonical plan on the host and
  inside the constrained updater.
- The post-verification cleanup trap could not unlink the read-only plan files while
  their runner-owned parent directory remained non-writable. The
  workflow failed closed before attestations, GitHub Release publication, canonical
  asset publication, Stable tags, or Stable documentation. No application update
  began. Preserve `v0.1.11` as immutable evidence, but never install, bootstrap,
  move, reuse, or repair it; version 0.1.12 is the separately governed cleanup
  correction.

## [0.1.10] - 2026-08-05

**Governed Stable-publication fixture portability correction.** The immutable
`v0.1.9` workflow passed exact-tag CI, built and pushed all three public
multi-platform component images, signed their immutable digests, verified
credential-free registry access, generated and signed the canonical upgrade plan,
and verified that plan on the host. The next fail-closed gate started the real
digest-pinned updater with the production `read_only`, `cap_drop: ALL`, and
`no-new-privileges` restrictions, but the container could not traverse the
runner-owned `mktemp` directory used for the read-only `/verification` bind mount:

```text
Error: open /verification/upgrade-plan.json: permission denied
```

The application switch never began. The workflow did not publish attestations, the
GitHub Release, the two signed-plan assets, Stable convenience tags, or Stable
documentation. Version 0.1.10 preserves every immutable 0.1.9 object as historical
evidence and corrects only this release-test fixture boundary.

### Fixed

- Stable publication now installs `upgrade-plan.json` and
  `upgrade-plan.sigstore.json` into the temporary verification directory with mode
  `0444`, removes directory write access with mode `0555`, and only then mounts that
  directory read-only into the constrained updater. The files are therefore
  readable and the directory traversable by the shipping `0:10001` process even
  after every Linux capability is dropped.
- The release contract statically enforces the exact least-privilege preparation
  order and rejects broad permission/ownership workarounds, recursive permission
  changes, source `cp`, runtime entrypoint overrides, or privilege expansion. The
  constrained container also asserts that both verification inputs are readable
  before running `cosign verify-blob`.

### Release boundary

- There is no application-state migration, updater-protocol change, signed-plan
  schema change, Sigstore certificate-identity or issuer change, process-privilege
  change, or frozen-base change. The updater still runs as `0:10001` with all Linux
  capabilities dropped, and `deploy/docker-compose.agnostic.yml` retains protocol
  1 SHA-256
  `e3f7ecbb0f749cc9d88f4392c58c9a63ddbd064e80ecde9f21fe9de199086fd4`.
- The immutable `v0.1.9` tag and its signed public digest images remain factual
  partial-publication evidence. Because its workflow stopped before attestations,
  GitHub Release publication, signed-plan asset publication, Stable convenience
  tags, and Stable Help Center publication, it is not installable and must never be
  moved, reused, or repaired. Version 0.1.10 repeats every Testing, promotion,
  `main`, exact-tag, signed-publication, canonical bootstrap, and browser-acceptance
  gate under a new immutable identity.

### Publication outcome

- The immutable `v0.1.10` tag passed protected `Testing`, promoted-`main`, and
  exact-tag CI. Signed-release run `30997996274` built the backend candidate and
  began the dual-platform Web Console build, where arm64 `npm ci` ran under target
  emulation until the workflow's 120-minute fail-closed timeout.
- No application switch began. The workflow did not publish a complete Web
  Console/updater candidate set, the complete image signature set, canonical plan
  and bundle, attestations, a GitHub Release, Stable convenience tags, or Stable
  Help Center. Preserve the tag and partial registry object as immutable historical
  evidence, but never install or bootstrap 0.1.10. Version 0.1.11 is the separately
  governed native-builder portability correction.

## [0.1.9] - 2026-08-05

**Governed Sigstore trust-root portability correction.** The immutable `v0.1.8`
release completed exact-tag CI, public signed multi-platform images, the canonical
signed plan and bundle, the GitHub Release, and the versioned Help Center. Canonical
PostgreSQL Compose bootstrap then reached signed-plan verification inside the
read-only updater container and exposed a separate cosign 3 runtime defect: its
default TUF cache path was `/root/.sigstore`, which is not writable under the frozen
`read_only: true` supervisor runtime. The application switch did not begin. Version
0.1.9 preserves the complete 0.1.8 publication record and corrects that trust-state
location without changing application state, updater protocol 1, publisher identity,
process privilege, or the frozen base Compose file.

### Fixed

- The shipping updater image now bakes
  `TUF_ROOT=/var/lib/agentic-soc-updater/sigstore-root`, placing cosign's TUF trust
  state on the existing writable updater-state volume instead of the read-only root
  filesystem. The release plan and image signatures keep the same keyless workflow
  identity and issuer checks.
- Bootstrap now reuses an idle supervisor only when its reported updater version
  matches the target release in addition to protocol, capability, and readiness
  checks. A healthy but mismatched 0.1.8 supervisor is therefore replaced by the
  exact 0.1.9 updater before plan verification; active, unreadable, or invalid state
  still fails closed.
- Shipping-image acceptance proves the baked TUF root exists on the writable state
  volume, and Stable publication verifies the signed canonical plan inside the real
  digest-pinned updater under the production `read-only`, `cap_drop: ALL`, and
  `no-new-privileges` constraints before the GitHub Release becomes public.

### Release boundary

- There is no state-schema migration, updater-protocol change, publisher-identity
  change, privilege expansion, or frozen-base change. The updater still runs as
  `0:10001`, all Linux capabilities remain dropped, and
  `deploy/docker-compose.agnostic.yml` retains its protocol-1 SHA-256
  `e3f7ecbb0f749cc9d88f4392c58c9a63ddbd064e80ecde9f21fe9de199086fd4`.
- The immutable `v0.1.8` tag, images, signatures, plan, bundle, GitHub Release, and
  Help Center remain historical evidence. Its canonical bootstrap is unsupported
  because cosign cannot initialize its default trust cache on the read-only root
  filesystem. Never move or reuse that tag.

### Publication outcome

- The immutable `v0.1.9` tag passed exact-tag CI. Its workflow built, pushed, and
  keylessly signed all three multi-platform image digests; verified the exact
  manifests anonymously; generated, signed, and host-verified the canonical plan;
  and then failed inside the real constrained updater because the runner-owned
  `/verification` bind source was not traversable after capabilities were dropped.
- No application update started. Attestations, the GitHub Release, canonical plan
  and bundle assets, Stable convenience tags, and Stable Help Center publication
  were skipped. Preserve the tag and digest objects as immutable historical
  evidence, but never use 0.1.9 for deployment or bootstrap. Version 0.1.10 later
  timed out during the emulated Web Console build; the separately gated 0.1.11
  release repeats the complete sequence with both corrections.

## [0.1.8] - 2026-08-05

**Published Docker Desktop control-socket portability correction with a later
Sigstore trust-root defect.** The immutable
`v0.1.7` release completed exact-tag CI, published public signed component images,
the canonical signed upgrade plan and bundle, the GitHub Release, and versioned
documentation. Canonical PostgreSQL Compose acceptance then exposed a separate
supervisor-start failure: the 0.1.7 updater image had no `USER` instruction, so the
process ran as UID/GID 0:0 and attempted to change the new Unix control socket to
0:10001 while every Linux capability was dropped. Docker Desktop correctly denied
that `chown`. Version 0.1.8 preserves the complete publication record and corrects
the least-privilege runtime boundary without an application-state migration or base
Compose change.

The immutable 0.1.8 publication then completed its exact-tag CI, public signed
images, canonical signed plan and bundle, GitHub Release, and Help Center. Canonical
bootstrap reached signed-plan verification inside the read-only updater container,
where cosign 3 attempted to initialize its default TUF cache at `/root/.sigstore`.
That path is not writable under the frozen runtime, so bootstrap stopped before the
application switch. Preserve every 0.1.8 artifact as immutable evidence. Version
0.1.9 corrected the trust-root path but failed later in its constrained verification
fixture. Version 0.1.10 later timed out during the emulated Web Console build;
0.1.11 is the separately gated publication correction.

### Fixed

- The updater image starts its control-plane process with UID 0 and application
  group 10001 while retaining `cap_drop: ALL`. The process therefore creates the
  private control socket with the required application-readable group directly,
  rather than depending on a forbidden post-bind ownership change.
- Control-socket publication now validates the bound object fail closed before
  serving: `lstat` must report a Unix socket with UID 0 and configured GID 10001;
  the supervisor then sets its mode to `0660`. An unexpected object, owner, or group
  stops startup instead of silently widening access.
- Shipping-image acceptance exercises the real updater image with its capabilities
  removed and verifies the socket's type and metadata from the backend-facing mount,
  so source-only tests cannot substitute for the Docker Desktop runtime boundary.

### Release boundary

- The frozen `deploy/docker-compose.agnostic.yml` remains byte-identical to updater
  protocol 1. Release-specific backend, Console, and updater pins remain exclusively
  in the signed, supervisor-generated override.
- The published `v0.1.7` tag, public images, signatures, plan, bundle, GitHub Release,
  and Help Center remain immutable historical evidence. Its canonical bootstrap is
  unsupported because the supervisor cannot publish a usable control socket. Never
  move or reuse that tag. The later `v0.1.8` publication corrected this socket
  boundary but remained bootstrap-blocked at cosign's read-only default TUF cache.
  Version 0.1.9 corrected that path but failed later in its constrained verification
  fixture. Version 0.1.10 later timed out during the emulated Web Console build.
  Version 0.1.11 reached constrained verification but failed closed during
  post-verification cleanup and is immutable and non-installable; only a later,
  fully accepted Stable release may authorize installation.

## [0.1.7] - 2026-08-05

**Published, signed Stable artifact set with a Docker Desktop supervisor-start
defect.** This patch preserved the immutable, signed `v0.1.6` publication record and
republished its accepted product scope after repairing the macOS Bash 3.2 bootstrap.
Exact-tag CI, public signed images, the signed plan and bundle, GitHub Release, and
Help Center completed. Canonical acceptance then found that `cap_drop: ALL` blocks
the updater's unconditional control-socket ownership change. The application
workload remained on its prior release. The tag and artifacts remain immutable;
`v0.1.8` corrected this socket boundary but remained bootstrap-blocked during
Sigstore trust initialization. Version 0.1.9 corrected that path but failed later
in its constrained verification fixture. Version 0.1.10 later timed out during the
emulated Web Console build; `v0.1.11` is the governed publication correction.

### Added

- A required `macos-14` CI lane executes the shipping updater-start helper with
  Apple's Bash 3.2 for both first installation and `--force-recreate`, in addition
  to syntax and static contract checks. The fail-closed `CI passed` aggregate now
  requires this nineteenth visible status check.

### Fixed

- `scripts/bootstrap-updater.sh` no longer expands an empty optional Bash array
  under `set -u`. The helper now forwards zero or one explicit Compose arguments
  through `"$@"`, so a clean canonical v0.1.1 PostgreSQL deployment can install the
  private supervisor before delegating the complete transition to the signed plan.

### Release boundary

- The frozen `deploy/docker-compose.agnostic.yml` remains byte-identical to updater
  protocol 1. Release-specific backend, Console, and updater pins remain exclusively
  in the signed, supervisor-generated override.
- The published `v0.1.6` and `v0.1.7` tags and artifacts remain immutable evidence.
  Version 0.1.6 is blocked before supervisor installation by the Bash 3.2 host path;
  0.1.7 reaches the updater container but cannot publish the private control socket
  under its dropped-capability runtime. Do not move or reuse either tag. Version
  0.1.8 corrected that boundary but remained bootstrap-blocked at cosign's default
  read-only TUF cache. Version 0.1.9 corrected that path but failed later in its
  constrained verification fixture. Version 0.1.10 later timed out during the
  emulated Web Console build; 0.1.11 repeats the complete release and canonical
  bootstrap acceptance sequence.

## [0.1.6] - 2026-08-05

**Published, signed Stable artifact set with a canonical bootstrap portability
defect.** This patch republished the accepted 0.1.5 application scope without moving
or reusing that tag and repaired the anonymous multi-platform registry acceptance
boundary. Its exact-tag CI, public signed images, signed plan and bundle, GitHub
Release, and Help Center completed. Canonical acceptance subsequently found that the
clean-tag bootstrap exits on macOS Bash 3.2 before installing the supervisor. The
workload remains unchanged on that failure. The immutable tag and artifacts are
preserved. Version 0.1.7 repaired this Bash defect but exposed a later updater
control-socket startup failure. Version 0.1.8 corrected that boundary but remained
bootstrap-blocked during Sigstore trust initialization. Version 0.1.9 corrected the
trust-root path but failed later in its constrained verification fixture;
version 0.1.10 later timed out during the emulated Web Console build;
`v0.1.11` is the governed publication correction.

### Changed

- The anonymous GHCR release gate performs a real credential-free Docker pull for
  each required platform and removes the exact digest reference after every pull,
  preventing Docker's classic image store from retaining one architecture under the
  shared index name. Its independent registry verifier remains the authoritative
  acceptance proof: it fetches and hashes the exact index, both `linux/amd64` and
  `linux/arm64` child manifests, each referenced config, and every required release
  label.
- The complete Testing, promotion, `main`, exact annotated-tag, signed-image,
  anonymous-registry, signed-plan, and GitHub Release sequence was repeated for
  0.1.6. Canonical bootstrap acceptance was then attempted independently and failed
  before supervisor installation on macOS Bash 3.2; browser update acceptance could
  not begin. No 0.1.5 result substitutes for any 0.1.6 gate.

### Fixed

- Stable publication now evicts the immutable multi-architecture digest reference
  after each real platform pull. Retaining that reference caused the second platform
  pull in the `v0.1.5` workflow to conflict with the first even though the registry
  objects had already been built and signed.

## [0.1.5] - 2026-08-05

**Failed, non-installable publication attempt after the non-installable `v0.1.4`
attempt.** The immutable `v0.1.5` tag records the accepted application source and
the release workflow built and signed candidate component digests, but publication
stopped during its anonymous multi-platform pull gate before the canonical signed
upgrade plan, Sigstore plan bundle, public GitHub Release, or Stable convenience
tags were published. Those partial objects are not installation authority. The tag
must never be moved or reused. Version 0.1.6 was the next correction attempt; it
published successfully but exposed the Bash bootstrap defect fixed in 0.1.7.
Version 0.1.7 then exposed the updater control-socket defect corrected in 0.1.8;
0.1.8 was subsequently bootstrap-blocked by cosign's read-only default TUF cache.
Version 0.1.9 corrected that path but failed later in its constrained verification
fixture. Version 0.1.10 later timed out during the emulated Web Console build;
0.1.11 is the governed publication correction.

The attempted scope comprised supervised updates, public signed release artifacts,
broader Intelligence coverage, truthful operator states, honest rule authoring,
responsive Console hardening, and stricter release acceptance.

This release includes the accepted work from the unpublished 0.1.2 and 0.1.3
Testing snapshots and the exact accepted application scope from 0.1.4. Neither
Testing snapshot had an immutable tag, GitHub Release, signed upgrade plan, or
supported Stable artifacts. The immutable `v0.1.4` attempt published only its tag
and documentation; it produced no application release artifact.

### Added

- A complete immutable Stable publication contract: three multi-architecture,
  digest-pinned GHCR images (`backend`, `webui`, and `updater`), keyless Sigstore
  signatures bound to the exact tagged release workflow identity, a signed canonical
  `upgrade-plan.json` plus verification bundle, and an atomically published GitHub
  Release. Anonymous image access is verified before release publication so a private
  or missing package fails closed instead of producing a non-installable update.
- A supervised **one-click Stable update** foundation for the reference
  single-replica PostgreSQL Compose deployment. After one host bootstrap, a
  built-in super-admin can approve a server-bound preflight; an isolated updater
  verifies a signed declarative release plan and digest-pinned application images,
  blocks unsupported state/topology or non-durable secrets, pulls before mutation,
  creates and validates a PostgreSQL backup, replaces the backend and Web/installed
  Help Center as a coherent pair, verifies exact release identity and readiness,
  records durable progress and receipts, and automatically rolls back a failed
  switch or observation window. Unsupported deployments fail closed with manual
  remediation, and the browser and ordinary backend never receive the Docker socket,
  host commands, arbitrary artifacts, registry credentials, or migration authority.
- Protected Intelligence coverage now includes cloud-IAM compromise and
  data-exfiltration runbooks, exact-match cloud-identity, exfiltration, and
  ransomware response playbooks, and dedicated cloud-identity and data-protection
  personas. These remain advisory inputs to the shared agent engine; unrelated
  detections do not receive a procedure and deterministic case policy remains the
  final route authority.

### Changed

- Detection-rule authoring exposes only the single predicate and threshold controls
  the current runtime executes. Existing advisory MITRE, schedule, and suppression
  metadata continues to round-trip without being presented as active authoring.
- Console release acceptance now uses a strict streamed Vitest gate that fails on
  test errors, any stderr byte, or Vitest-captured console output.
- Release acceptance now exposes seventeen independent quality lanes plus a fail-closed
  aggregate, including real PostgreSQL+pgvector/Redis readiness and all three shipping
  container-image builds. Workflow/ShellCheck validation is isolated from
  deploy/updater contracts so an early error cannot mask later blockers.
- CI now rejects fatal Python correctness defects and fail-open workflow edits,
  including missing or unreviewed workflow files across both YAML extensions, mutable
  external actions, duplicate YAML keys, missing timeouts, `continue-on-error`, unsafe
  triggers, and aggregate dependency drift. ShellCheck is
  version-pinned and checksum-verified instead of inherited from the mutable runner.
- First-party checkout and runtime-setup actions use reviewed immutable Node
  24-compatible commit SHAs, with weekly Dependabot update proposals.
- Shipping Dockerfile bases are pinned to reviewed multi-platform manifest digests,
  with weekly Docker Dependabot update proposals.
- The shipping-image gate now starts the built Web Console container and requires its
  native health check plus an IPv4 HTTP probe to pass, rather than validating image
  metadata without exercising nginx.
- Stable artifacts and versioned Help Center publication both wait for the exact
  immutable tag's successful fail-closed CI aggregate.
- Shared empty states now distinguish first use, no data, no results, success,
  unavailable evidence, and request failure with accessible semantics.
- Detection & Rules uses a narrow-screen column contract, readable wrapping, and
  standard editor insets instead of forcing document-level horizontal scrolling.
- Release governance now requires every published change— including documentation,
  configuration, dependency, API, operational, behavioral, or visible UI changes—
  to ship under a new SemVer and matching patch notes. Multiple related commits may
  form one candidate; internal commits do not each mint a release or tag.

### Fixed

- The shipping backend now pins the build helper version compatible with its
  constrained runtime dependency graph and runs `pip check` both while building the
  image and against the final container in CI, eliminating a latent
  `wheel`/`packaging` inconsistency that source-environment tests could not observe.
- Stable publication now reads valid absent-release and absent-asset booleans without
  using `jq -e` to reinterpret JSON `false` as a shell failure. The release inventory
  classifier remains fail closed for malformed, ambiguous, unexpected, duplicate,
  incomplete, or non-canonical release state. The complete Testing, promotion, main,
  tag, signing, anonymous-pull, canonical-bootstrap, and browser gates are repeated
  for 0.1.5; no 0.1.4 acceptance result substitutes for the new candidate's gates.
- The updater now publishes a terminal job only after its lifecycle generation has
  settled, so an immediately requested rollback cannot overlap the completed update
  worker or observe an incomplete durable state transition.
- The shipping Web Console health check now probes nginx over explicit IPv4 loopback,
  matching the container listener instead of remaining unhealthy when Alpine resolves
  `localhost` to IPv6.
- The backend distribution test now accepts only the reviewed Python tag plus a
  64-character immutable image digest and the expected runtime stage, so Docker
  reproducibility hardening no longer makes the complete offline suite fail.
- The Overview accessibility smoke test now waits for its lazy KPI numerals to
  settle through Testing Library's act-aware lifecycle before taking the snapshot,
  eliminating a scheduling-sensitive React warning on slower Linux runners without
  suppressing Console output.
- The Web UI production-build step now declares and exports its generated build date
  separately, satisfying ShellCheck SC2155 on GitHub's runner instead of failing the
  workflow-validation lane before deployment and updater checks execute.
- Case Collaboration keeps last-good task, activity, and discussion evidence visible
  across refresh failures and offers endpoint-specific retries instead of displaying
  false empty states.
- A degraded Standup snapshot no longer celebrates an incomplete empty attention
  queue as a clear shift.
- The Rules workspace and Case Manager remain within the viewport on compact screens
  while retaining keyboard access and the canonical detail handoff.

## [0.1.4] - 2026-08-05 — failed, non-installable publication attempt

The accepted source tree, immutable annotated `v0.1.4` tag, exact-tag CI, Help Center,
and GitHub Pages deployment succeeded. The release publisher then stopped at its
initial empty-inventory boundary because `jq -e` returned exit 1 for the expected JSON
boolean `false`. No backend, Web Console, or updater release image was built or
published; no image or plan was signed; and no `upgrade-plan.json`, Sigstore bundle,
or GitHub Release exists. The tag is immutable historical evidence and must never be
moved or reused. See `docs/releases/0.1.4.md`; the first correction attempt, 0.1.5,
also remained non-installable. Versions 0.1.6, 0.1.7, and 0.1.8 published signed
artifact sets but remained bootstrap-blocked at successive boundaries. Version
0.1.9 corrected the last runtime defect but failed during its constrained release
fixture. Version 0.1.10 later timed out during the emulated Web Console build;
0.1.11 is the governed publication correction.

## Development snapshot — 2026-08-04 — 0.1.3 Testing candidate

Version 0.1.3 was prepared and accepted as Testing/main source but was never
published as an annotated Stable tag or GitHub Release. Its accepted delta is
included in the 0.1.5 attempt and 0.1.6 candidate above and was also present in the non-installable 0.1.4 publication
attempt. The historical operator record remains at
`docs/releases/0.1.3.md`; do not create `v0.1.3` retroactively.

## Development snapshot — 2026-08-03 — 0.1.2 Testing candidate

**Unpublished Testing snapshot — no immutable tag or Stable artifact: Security
Command Center, canonical Case Manager detail, governed continuous-improvement
inputs, durable Intelligence catalogs and Workspace Chat, portable export, safer
in-app release activation, and a version-matched Help Center.**

### Added

- An additive **Triage → Case Manager** split-pane workspace: Active/All queue,
  search/filter/sort, responsive embedded six-tab case detail, top-right Share /
  Take Action / close controls, multi-selection, and permission-gated bulk work.
  The established Cases page remains available while capability parity is phased in.
- Case Manager bulk actions are Acknowledge, Assign, Add tag, Set status,
  Set disposition, Reinvestigate, and Resolve. Successful cases leave the
  selection; per-case failures remain selected with their reason for retry. Raw
  Close is intentionally omitted from the bulk menu.
- Case Manager now conditionally exposes **Investigation inputs** from the latest
  investigation run: operator memory consulted, RAG knowledge retrieved, runbook
  references retrieved, playbooks actually injected and consulted, and immutable
  platform threshold-tuning snapshots. Earlier runs cannot leak into a later
  reinvestigation, selected-only playbooks stay hidden, missing provenance remains
  explicit, and threshold tuning is labelled separately from model fine-tuning.
  These inputs never replace deterministic case policy as the final route authority.
- Durable per-user **Workspace Chat history** over the selected state backend,
  with newest-first list/detail, search, selection, rename, and delete. A new
  conversation is persisted only after its first successful, verified state-store
  commit; the saved server transcript and each assistant turn's effective source/model
  are authoritative when it is resumed. Stable request identifiers make an ambiguous
  retry replay the one committed turn without appending or billing twice. Per-user live
  request leases are capped at 256; saturation fails before model invocation with a
  typed retryable response and recovers as leases complete or expire.
- An always-visible `vX.Y.Z · Testing|Stable` Console badge with a provenance
  popover for separate Console/backend channel, SHA, and build time. An identity
  mismatch can only downgrade the session to Testing.
- A fail-safe **Update available** control beside the release badge for activating
  a different Console release that has already been deployed. A no-store static
  manifest must exactly match healthy backend build-info before the offer appears;
  known unsaved drafts block confirmation, and a final manifest/backend/health/
  entry-document preflight preserves the current hash route only after every check
  passes. Discovery or activation failure leaves the current Console running. The
  browser never pulls artifacts, restarts services, runs migrations, promotes a
  channel, holds deployment credentials, or performs rollback.
- Read-only upstream release discovery with safe defaults for the public Agentic SOC
  repository, Stable `main`, and Testing `Testing`. **Settings → Organization →
  Updates & releases** lets fork operators change the canonical GitHub URL, either
  branch, and the cache interval. The backend performs bounded cached metadata reads;
  the shell can link a newer source version/revision for review, suppresses downgrades,
  and never confuses source availability with the separately verified deployment
  activation control.
- A dedicated operator contract at `docs/analyst/case-manager.md` covering queue
  scope, action authority, confirmations, permissions, audit, and partial failures.
- A compact persisted System / Light / Dark appearance selector, an in-app Docs
  destination with bundled-version guidance, and a current Console UI standard for
  page structure, flat surfaces, navigation, motion/loading, themes, and accessibility.
- A canonical `webui/src/design-system/` boundary with one centered,
  reduced-motion-safe loading grammar, original theme-adaptive source marks for the
  connector catalog, and a JSON-serializable component/token/asset catalog. The
  catalog is future agent/MCP input only; 0.1.2 does not ship an MCP server.
- Additive aggregate-only `GET /api/metrics/agent-improvement` reporting behind
  `metrics:view`: the last seven complete UTC days are compared with the preceding
  28 through weighted analyst-reported agreement, material correction rate, and human
  review turnaround. Identically weighted source/severity cohorts must cover both
  windows; sample sufficiency, bounded-load truncation, evaluable false-negative and
  fixed-horizon reopen guardrails, exclusions, and definitions remain explicit. The
  response returns no synthetic composite, source/case identifiers, raw evidence, or
  model calls and makes no causal learning claim. Agreement and correction are treated
  as one correlated quality domain for headline promotion, actor-label limitations are
  disclosed, and exclusion counters are bounded to the reporting horizon.
- The same report now carries a separate, non-headline outcome layer: confirmed-
  positive rate among outcome-graded cases; recorded usage-ledger cost for case-linked
  model calls; observed agent-terminal versus human-terminal closure elapsed-time
  difference; durable ingested versus after-clustering volume; and applied tuning
  chronology with `causal_claim=false`. It adds true 7-day versus prior-7-day and
  rolling-28-day versus prior-28-day comparisons. A true-positive/raw-alert yield is
  explicitly unavailable because cases and alerts are unlike units, and semantic
  missing-source guidance remains a documented long-term objective. Missing human
  cohorts, undersized samples, or unavailable ledgers remain explicit rather than
  becoming synthetic time, overtime, savings, or improvement claims.
- Shared `ComparisonMetric` and `MetricDefinition` Console primitives now keep
  **Analytics → Agent effectiveness** and Auto-tuning's dedicated **Outcomes**
  workspace aligned. They reuse the established KPI delta grammar and add explicit
  prior/sample/availability context plus keyboard/touch-accessible formula, numerator,
  denominator, eligibility, and caveat disclosure.
- A permission-gated **Intelligence → Playbooks** manager for browsing/opening plain
  Markdown and creating/editing operator-owned procedures. Bundled procedures remain
  protected; mutations are slug/path-contained, size-bounded, atomically reloaded,
  append-only audited, and recommendation-only with deterministic decisions untouched.
- A dedicated **Intelligence → Runbooks** manager for browsing full bundled guidance
  and creating, editing, deleting, or reindexing durable operator Markdown. It uses
  `runbooks:read/manage`, optimistic revisions, protected bundled content, targeted
  full-body RAG projection, explicit stale/failed index state, and append-only audit;
  runbooks remain retrieval knowledge and cannot replace deterministic case policy.
- A redacted **alert → correlation cluster → opened case** explanation on the case
  Threat Context tab. It projects persisted input counts, opaque stable references,
  source breakdown, matched rule/window/grouping/threshold, opened-case status, and
  related cases without returning raw source identifiers or payloads.
- A **Settings → Organization → Data export** workflow that keeps the legacy bounded
  `POST /api/admin/export` contract and adds fresh-auth, resumable
  `/api/admin/export/segment` plus `/cancel`. The Console follows every selected safe
  scope past 5,000 records using numbered response-bounded files, progress, and
  cancellation; Elasticsearch cases/audit/usage use one PIT per scope while weaker
  backends disclose their consistency instead of claiming an exact backup. The
  dedicated `data_export:export` permission defaults to `super_admin` and
  `soc_manager`; strict registry reads and fail-closed audit persistence prevent a
  partial scope from looking complete, every delivered compact segment is audited, while credentials,
  users/sessions, password/MFA material, upstream raw logs, and raw knowledge chunks
  remain excluded.
- A capability-aware **Settings → Organization → Storage & retention** policy:
  desired Hot 180 days, Warm 90 days, then AWS S3 Glacier Flexible Retrieval from
  day 270, with deletion always off. Explicit preview/apply can enforce Elasticsearch
  ILM only for append-only audit and usage ledgers when privileges and data tiers are
  present; cases/live metadata remain Hot, PostgreSQL is advisory, SQLite is
  export-only, and connected source retention remains external. Glacier correctly
  stays not configured until an independent checksummed export/restore pipeline exists.
- Microsoft Entra ID / Active Directory is the fifth isolated Demo Mode source,
  exercising synthetic Graph `auditLogs/signIns` and Identity Protection vocabulary
  alongside Splunk, QRadar, Wazuh, and syslog.

### Changed

- The beta patch snapshot was versioned **0.1.2** and continued to bundle the
  existing **0.1** Help Center line. It reached `main` without a published
  `v0.1.2` tag. The later 0.1.3 candidate also remained an unpublished Testing
  snapshot; the 0.1.4 and 0.1.5 publication attempts remained non-installable, while
  0.1.6, 0.1.7, and 0.1.8 published signed artifacts but remained bootstrap-blocked.
  Version 0.1.9 failed later in its constrained release fixture, and 0.1.10 timed
  out during the emulated Web Console build; 0.1.11 is the governed publication
  correction. A version string alone never implies Stable
  provenance or a completed deployment.
- Fresh workspaces now use the bundled OpenAI model ID `gpt-5.6-luna` for every
  completion role, with `reasoning_effort: none` preserving the existing Chat Completions
  latency/tool contract. Embeddings remain on `text-embedding-3-small`; persisted
  role assignments and all alternate providers/models remain available and are
  never rewritten by the default change. The bundled release catalog records
  $0.20/M input, $0.02/M cached input, $0.25/M cache write, and $1.20/M output;
  operators must compare configured catalog values with their provider contract,
  and a discounted ledger rate is applied only to a provider-confirmed tier.
- The shared Console shell and explicitly migrated reference surfaces now use one
  visual grammar: consistent page anatomy, flat telemetry and control bands, compact
  squared controls, restrained section boundaries, responsive tables/tabs, shared
  empty states, and one centered blocking-load treatment. Supported compatibility and
  older routes continue to migrate under the documented UI standard rather than being
  called complete because their surrounding shell changed. Presentation work preserves
  route contracts, deep links, RBAC, APIs, data, and deterministic case decisions.
- Sign-in now uses one minimal, centered identity-first surface instead of a marketing
  split pane: username advances to password, optional demo credentials and SSO remain
  explicit, and System/Light/Dark follows the same persisted theme path as the Console.
  The sparse tile canvas stays behind the opaque form, disappears on narrow screens,
  honors reduced motion, and switches theme atomically. Setup, MFA, enrollment, and
  forced-password modes retain the same practical identity shell, with no synthetic
  audit-status claim or repeated security copy.
- Workspace Chat is now a compact split conversation workspace: a searchable 264px
  desktop history rail becomes a mobile History Sheet, the transcript starts at the
  top of a readable measure, and one status plus one composer remain anchored to the
  active thread. Answer provenance is consolidated under **Evidence & execution**;
  saved-thread restore/error states preserve the workspace, each visited thread keeps
  its own unsent browser draft, focus revalidates history, and follow-scroll yields to
  **Jump to latest** while older evidence is being read. Bounded-history metadata makes
  the 50-conversation/100-message retention boundary explicit. Case Manager chat
  continues to use the same engine while remaining case-scoped and outside personal
  Workspace history. Chats from before durable history were browser-only and cannot be
  recovered.
- The entire first-run wizard is now a wide, responsive Console-style setup
  workspace with four honest stages: **Workspace, Data sources, AI runtime, and
  Review & launch**. Synthetic demo and Live are explicit starting modes; live
  setup may launch with warnings instead of falsely claiming readiness. Provider
  keys remain write-only and auto-save through one guarded navigation path, open
  source drafts require discard confirmation, and the final labels are **Launch
  Agentic SOC** on first run or **Apply changes** on a Settings re-run. Setup-status
  failure now blocks the operational console behind a retryable fail-closed state;
  lost completion responses reconcile against authoritative setup status.

- The Security Command Center now uses one selected-window lifecycle story across
  five primary KPIs, puts Open before Resolved, uses the current open queue for
  Active Risk, limits Latest Cases to four with hover/focus detail, and keeps the
  Noise Reduction and response-timing views in a denser command-center layout.
  It defaults to visibility-aware **LIVE** refresh at a five-second cadence and can
  expand Noise Reduction into a near-fullscreen aggregate inspection view with
  counter-coverage and truncation caveats.
- Noise Reduction retains the established horizontal ribbon and aligned stage rail.
  Its data semantics are now explicit: Auto-cleared and Escalated partition opened
  cases, human closure is an analyst-owned subset of Escalated, optional candidates
  are not presented as a required stage before case creation, and outcome controls
  open the matching selected-window Cases cohort. Counts, percentages, coverage, and
  truncation notices remain authoritative over decorative chart geometry.
- Opening a record from the full-width Cases table now shows a short announced
  handoff and opens that exact case in Case Manager, the canonical detail workspace.
  The desktop queue/detail divider is pointer- and keyboard-resizable, bounded,
  resettable, and persisted locally; compact layouts retain the queue-to-detail back path.
- Case Overview separates the decision brief, signal profile, persisted risk
  factors, source/agent/code provenance, entity context, and attack story. Timeline
  labels the stored score event **Risk Assigned**, reconstructs it from persisted
  factors and current weights while flagging a historical-weight mismatch,
  calls the terminal stage **Decision**, suppresses duplicate Investigation
  verdict/confidence, and pulses only the Case Manager terminal marker.
- The case Take Action menu no longer repeats the visible Timeline and Investigation
  tabs.
- Release documentation now codifies the permanent `Testing` → protected `main`
  promotion path, immutable annotated Stable tags, detailed per-patch release pages,
  and version-matched Help Center aliases. Stable Pages publication is now gated on
  the exact annotated version tag resolving to current `main`, so a branch push cannot
  publish release documentation prematurely.
- GitHub community hygiene now includes a Code of Conduct, structured bug/feature/
  documentation/support issue forms, support routing, a pull-request checklist, and
  generated release-note categories. Repository description and licensing remain
  owner/legal metadata decisions.
- The redundant Automated Scans page has left primary navigation (its route/API remain
  compatible for bookmarked links); Workspace now calls the targeted workflow
  **Entity investigation** and explains its scope → analysis → case lifecycle.
- Settings is now a responsive configuration workspace: a grouped, searchable desktop
  rail becomes a compact searchable Sheet chooser on narrow layouts; each renderer owns
  exactly one active-section heading beneath a quiet location/dirty-status line; and
  flat `SettingsCard`, field, switch, and posture lanes replace nested card chrome.
  One sticky Save/Discard bar retains deep links, RBAC filtering, write-only secrets,
  and partial-update dirty tracking. Blocking loads use the shared centered
  Fluent/Material-style indeterminate progress ring.
- Auto-tuning Operations is rebuilt as a flat task workspace with a continuous
  evidence strip, a rule-grouped Review queue, truthful **Collecting / Within target /
  Needs attention** states, a searchable responsive All monitored rules list, and a
  contextual rule inspector. Attention rows now lead with the exact evidence gate,
  policy gap in percentage points, recommended action, expected operational effect,
  and safety-replay result; supporting statistics no longer compete with the diagnosis.
  The redesign removes wide-table overflow and misleading per-kind Apply affordances:
  one action now reflects the backend's actual rule-scoped processing contract while
  unrelated rules remain usable. **Eligible after replay** replaces misleading
  **Safe** copy because processing always recomputes the evidence and safeguards.
- Workspace's targeted flow is consistently labelled **Entity investigation** and
  explains the telemetry → correlation → saved-case outcome.
- Auto-tuning is divided into three focused workspaces: **Operations** for rule health
  and proposals, permission-gated **Outcomes** for controlled aggregate comparison,
  and **Policy & history**, with editable policy before audit chronology. The
  Outcomes workspace shows one operator-selected graph at a time, preserves the exact
  complete-UTC windows, comparable samples, exclusions, truncation, and distinct
  safety-guardrail states from the Agent Effectiveness contract, and keeps change
  chronology explicitly non-causal. Loading or evidence failure remains isolated from
  tuning controls, while the full-evidence action opens the canonical Analytics view.
- Under-sampled tuning rules are no longer presented as healthy, and multiple
  recommendations for one rule are no longer rendered as independently actionable
  when the backend processes them together.
- The false-positive auto-close policy note is shown only for a false-positive/benign
  case where it can still explain an active or manual outcome. True-positive and
  needs-human cases no longer inherit the irrelevant sentence, and an already
  AI-auto-closed false positive no longer displays the contradictory disabled-policy
  note. The embedded Case Manager outcome also drops its redundant top divider.
- Compatible official OpenAI case/alert calls now prefer live Flex processing by
  default, independently of the opt-in asynchronous Batch event funnel. Unsupported
  endpoints/models stay standard; eligible Flex capacity failures can retry at
  standard service, and the single usage row records and prices only the tier actually
  returned.
- **Agentic SOC** is now the operator-facing product name. The `TLSOC` compatibility
  namespace remains unchanged for existing environment variables, containers/images,
  indices, cookies/storage, headers, entry points, packages, and wire/API identifiers.
- The canonical Console build now generates the version-matched same-origin Help
  Center before typecheck/Vite. Installed documentation is authoritative for that
  build; public Stable and Development remain explicitly separate secondary views.

### Fixed

- Auto-tuning now normalizes rule identifiers before evidence aggregation,
  recommendation, proposal, ledger, and rollback work, preventing trailing source
  whitespace from repeating the same canonical `1 -> 2` change. Automatic application
  requires explicit opt-in plus shadow evaluation; scheduler, manual, approval, and
  rollback paths use strict idempotent ledger persistence with exact preference
  compensation if that persistence fails.
- Final UI-standard hardening removed nested table-row activation, restored named
  row actions and visible chat-composer focus, protected dirty Settings drafts during
  Console navigation and page exit, corrected Scans focus/heading semantics, and
  normalized shared overlays to dynamic viewport units without changing route, API,
  RBAC, or case-decision contracts.
- Branding now clears stale inline tokens before reapplication, keeps semantic
  severity/status/verdict axes system-owned, measures semantic text on the actual
  translucent wash, and derives a contrast-safe primary foreground consistently in
  the backend, editor preview, and browser. Legacy hex color documents normalize at
  the DOM boundary, including exact crossover colors, while saved display-font keys
  round-trip across current and legacy full-stack values without switching the
  operator's chosen appearance.
- Workspace Chat no longer presents a failed history read as an empty account or a
  failed history write as a saved conversation. Explicit unavailable/non-queryable
  source scope now returns `chat_source_unavailable` instead of silently querying
  Primary, and saved turns expose the source/model that actually executed them.
- Workspace history now uses one hashed StateStore partition per normalized user rather
  than rewriting a shared all-user document. Existing shared-history deployments are
  read and lazily migrated through the compatibility path, with no reset required.
- Opening **Settings → Branding** no longer replaces an operator's explicit Light or
  Dark appearance with the organization's default theme. The org-default selector now
  edits branding configuration only; explicit personal appearance remains authoritative,
  while System users adopt a newly saved organization default as intended.

### Verification

- Latest fully recorded baseline: **2,073 backend tests** and **1,732 web tests across 268 files**;
  release/version, generated-contract, Compose, lint/design, build, and strict-docs
  checks remain part of promotion acceptance.
- Focused Case Manager bulk-action and release-badge coverage is **21/21** green.

## Development snapshot — 2026-07-17 — Auth-lockout hardening

Fixes a total, silent authentication lockout: a transient empty read from the
`UserStore` (its loader swallows read errors and degrades to `[]`) used to flow through
`AppState.refresh_users` → `AuthService.set_users([])`, collapsing the in-memory auth
view to the env base layer alone. On an OOBE-only deployment (no env-seeded admin) that
evicted every persisted account, so every login returned 401 despite an intact,
verifiable password hash — until the process restarted. Backend-only; `decide()` (#3)
untouched.

### Fixed

- `AppState.refresh_users` now treats an empty `users.list()` as a **failed read** and
  keeps the current auth view, unless the raising `UserStore.has_any()` probe
  authoritatively confirms zero users. A transient empty read can no longer evict
  accounts.
- `AuthService.set_users` gained an `allow_empty` guard: an empty update that would drop
  previously-known **stored** accounts is refused (warn + keep the view) unless the
  caller passes an authoritative empty-store signal — a second, independent layer of
  protection.
- `AppState.apply_secrets` now re-folds the persisted user store into the auth view
  after a credential-change `_wire()` rebuild, so an ES-credential change no longer locks
  stored/OOBE accounts out until the next user mutation or restart.
- Preference writes are serialized under a new `AppState._prefs_lock`; a new
  `mutate_prefs(mutate)` performs the read-modify-write **inside** the lock. The source
  routes (`POST/DELETE /api/sources`, `POST /api/sources/{id}/secrets`) use it, so a
  source rename reads the freshest prefs and is no longer clobbered by a same-path
  concurrent write (the observed "rename did not persist"). (Fully closing the
  cross-writer prefs lost-update still needs config-store CAS — tracked separately.)

## Development snapshot — 2026-07-15 — Backend deep-audit hardening

A multi-agent deep audit of the backend (24 subsystem auditors over ~200 files /
63k LOC, every finding adversarially re-verified against the source) produced **47
verified findings** (0 critical, 10 high, 24 medium, 13 low). All 47 were fixed, each
as its own focused commit with a regression test, on `Testing` (local, not tagged or
pushed). Non-negotiable **#3** was verified clean — `engine/case_manager.py::decide()`
is untouched and no LLM/playbook path can drive close/escalate.

### Security

- The `#9` untrusted-fence seam no longer lets an attacker-set `source=`/`tool=`
  provenance label (e.g. a RAG document's `source`) escape the fence — prompt-injection
  (OWASP LLM01) closed; RAG import sanitises the source at write time.
- Authorization added to state-changing / LLM-billing routes that were authN-only:
  `POST /setup/secrets` + `/setup/complete` (settings:manage), `/cases/{id}/investigate`
  + `/reinvestigate` and `/api/investigate` (cases:reinvestigate), `/api/overview` +
  `/api/chat` (cases:read); case-thread edit/delete is now author-or-moderator scoped.
- OIDC/SSO: the `state` token is bound to the initiating browser (HttpOnly cookie),
  account linking requires a **verified** email and never links onto a local-credential
  account by email alone (SSO takeover / login-CSRF fixed).
- Enrichment providers no longer leak an API key (Shodan/Pulsedive `?key=`) into error
  messages / logs / the UI. JWT decode raises `TokenError` (not a 500) on non-ASCII
  segments. `POST /api/ingest/{source}` caps the request body (413) before buffering.

### Fixed

- **Concurrency:** SessionStore / UserStore / ProposalStore route every mutation through
  the CAS `kv_mutate` (per-store lock + `_rev`), and `KVStore.put_if` gains a real atomic
  compare-and-set in the SQL backend (`SELECT … FOR UPDATE`) — lost updates (incl. a
  silently-dropped session revocation) closed. `notify()` merges `notifications_sent`
  onto the fresh case; the notification dedup key is recorded only after a successful send.
- **Ingestion durability:** object-store & Kinesis receiver cursors persist via
  `CursorStore`; the non-PIT offset drain caps at `max_result_window` (no more permanent
  stall); the poller only handles clusters with a new event this tick (no duplicate
  cases); one concurrency-safe per-tick budget now caps the complete cross-source
  fan-out while durable deferred candidates drain without starvation, and the drain
  scans only OPEN cases; MQTT acks only after a confirmed ingest; syslog-UDP ingest
  errors are surfaced. Syslog TLS now creates a real TLS 1.2+ listener from mounted
  key/certificate material, optionally verifies client certificates, and fails closed.
- **Correctness / cost:** MTTA/SLA count only human acknowledgments (not autopilot
  system escalations); stringified-epoch and uppercase-`Z` timestamps parse to the right
  instant; ModSec sub-rules match the real `rule.id`; the OpenAI batch parser subtracts
  cached tokens (no double-billing); `score_to_severity_id` is scale-aware; campaigns
  treat MITRE as an advisory overlay (no over-clustering); the tuner guards
  `severity_floor` per window and records the ledger/audit only after a confirmed write;
  the investigator and per-event overview receive full evidence (`fence_block`, no
  600-char truncation).
- **Resource bounds / observability:** the SSE history topics, in-memory cache fallback,
  rate-limit bucket map, per-signature lock registry, and demo mock-provider call ring
  are all bounded; SSE no longer duplicates frames on reconnect or leaves zombie
  connections after eviction; `SqlUsageRepository.summary` window-bounds in SQL (off the
  budget-gate hot path); the SQL audit scan pages so JSON-only filters don't under-return;
  `ES count()` surfaces live faults instead of masking them as `0`.

### Fixed — Noise-Reduction funnel (2026-07-16, backend-only)

- The durable `NoiseCounterStore` (and the anomaly `BaselineStore`) are now cleared on a
  **source delete** (`DELETE /api/sources/{id}`) and on a **cases / factory reset**
  (`engine/reset.py`), so `GET /api/metrics/noise-reduction` no longer over-reports
  inbound volume from a removed source or a purged period. Both are advisory counters —
  never read by `decide()` (#3) and no `cluster_signature` recompute (#4); the clears are
  fail-open and can never fail the delete/reset.
- The funnel's terminal **Escalated** node now carries every case the agent did not
  auto-clear: `build_noise_reduction` folds the previously-invisible `needs_human` bucket
  and the `true_positive` residual into the `escalated` stage (total + per-severity bands,
  `== cases − auto_cleared`), so the visible outcomes account for every windowed case. The
  standalone `needs_human` stage and the reduction headline are unchanged, and the funnel
  diagram, node set, and API shape are byte-identical (no new node, no query params).

### Release status

- Local gates green (2026-07-14/15): **1942 backend `pytest`** passed (0 failures; +55
  regression tests over the 1887 baseline), **1349 web `vitest` / 240 files**, `npm run
  build` clean, `npm run lint` 0 errors. Working tree clean; **no co-author trailer** on
  any of the 48 commits; **not pushed**.

## Development snapshot — 2026-07-19 — 0.1.0 Testing release foundation

This Version 0.1 foundation is implemented on `Testing` but **not yet tagged or
promoted to the Stable `main` branch**.
It establishes one canonical SemVer identity, truthful runtime/readiness checks,
source-safe ingest/investigation boundaries, a full connector image, CI release
gates, and a GitHub Pages documentation site. Remaining publication blockers are
kept explicit in `docs/releases/known-limitations.md`.

### Added

- Root `VERSION` synchronized across Python, FastAPI/OpenAPI, npm, Compose image
  tags, OCI labels, and public documentation, enforced by `scripts/check_version.py`.
- Liveness, persistence-write readiness, and build-info endpoints.
- MkDocs Material public docs, strict GitHub Pages builds, release-channel policy,
  connector support matrix, architecture, and known-limitations register.
- Default `full` backend image with all advertised connector clients, plus an
  explicit smaller `core` target; non-root runtime and wheel-content smoke tests.
- A bounded four-source live demo (Splunk HEC, QRadar LEEF/offenses, Wazuh JSON,
  RFC 5424/3164), guaranteed and on-demand correlated incidents via
  `POST /api/demo/incident`, per-source health/live-tail telemetry, and a forced
  `$0` mock provider inside the isolated demo stack.

### Fixed

- Push event IDs are deterministic and source-scoped; per-source field mappings now
  apply consistently to webhook, common, and object-store paths.
- Failed persistence is no longer acknowledged as successful: HTTP returns 503,
  Kafka commits only after processing, and S3 notification work is retained.
- Push threshold correlation spans successive callbacks; receiver tasks restart with
  bounded backoff after a retryable processing failure.
- Pull pagination uses PIT + `search_after`, stable tie-breaking, an overlap ledger,
  and source-index-qualified identities; rollover `_id` collisions remain distinct.
- Source-scoped case signatures no longer merge independent systems and migrate an
  open legacy signature in place. Re-investigation is pinned to the stored case and
  originating query source; push-only sources cannot fall back to global Elastic.
- Cap-deferred candidates use the durable case store as a quiet-tick drain queue.
- State readiness now proves write permission instead of reporting connectivity only.
- The daily budget defaults to a hard preflight block at the configured ceiling;
  warning-only behavior is an explicit operator opt-in.

### Release status

- Local candidate gates passed on 2026-07-11: **1887 backend tests**, **1349 web
  tests / 240 files**, lint with 0 errors, all five design gates, generated API
  contract drift, production build, wheel/package smoke tests, canonical version,
  agnostic Compose configuration, and strict MkDocs build. No public release should
  be cut until the license and remaining blockers in the public limitation register
  are resolved or deliberately reclassified.

## Development snapshot — 2026-07-09 — Round 10: Autopilot & Comprehensive Ingestion + motion.dev

A **behavior-changing** round — **the suite now reads and reasons over everything, and
self-tunes, BY DEFAULT.** Built research (vendor + industry-standards) → code (5
batches) → adversarial verify → fix → re-verify; the verify pass found **5 major + 6
minor** findings, all fixed and re-verified before sign-off. Non-negotiables hold
throughout: `case_manager.decide()` stays the sole close/escalate authority and is
**byte-identical**; `engine/risk.py` and `engine/signatures.py` are **untouched** — the
new comprehensive-ingestion risk gate only *reads* `compute_risk()` to route a
candidate to investigation, it never changes scoring or the decision itself (#3). No
`docs/research/` folder this round (efficiency-first) — see `Journal.md`'s Round-10
entry. Developed directly on `Testing` and subsequently committed.

### Changed — comprehensive ingestion is now the default
- `background_scan_enabled` defaults to **TRUE**: every event from every source is now
  correlated, risk-scored (0–100), and made visible — nothing is silently dropped
  from view.
- EVENTS-role clusters auto-forward to the strong-LLM investigation through a new
  **deterministic risk gate**: `risk_score >= auto_investigate_risk_floor` (default
  **70**). Below-floor clusters stay **$0 candidates** — visible, never dropped (#4).
- ALERTS-role feeds **bypass the gate entirely** and correlate in `mode=EVERY`, so
  every alert becomes exactly one case (same-signature bursts coalesce onto the one
  open case).
- A per-source, per-tick cap — `caps.max_auto_investigations_per_tick` (default
  **25**) — bounds concurrent LLM spend; cap-deferred candidates **drain** to
  investigation on a later tick once headroom frees, never lost.
- Investigations run **sequentially**; the push ingestion path is symmetric with pull;
  the daily budget (below) is the **global** spend bound across all sources.

### Added — autopilot smart defaults
- **Default-ON, $0 / #3-safe:** threshold tuning (`shadow_eval` forced on),
  campaigns, cross-source correlation, SLA policy, priority matrix, realtime SSE, the
  threshold-automation engine (seeded with an empty rule set), and baseline (the
  producer + a new silent-source detector).
- **Still opt-in:** batch LLM processing, warning-only budget mode,
  `run_playbook`/`notify` default automation rules, and baseline-drives-investigation.
- New **`Preferences.autopilot_profile`** dial — `conservative` / `balanced` (default)
  / `aggressive` — scales `(risk_floor, daily_usd, cap)` together: conservative
  **90 / $5 / 10**, balanced **70 / $10 / 25**, aggressive **40 / $50 / 100**.

### Added — default budget backstop
- `BudgetConfig` now defaults **enabled**, `daily_usd=$10`, `soft_warn_pct=0.80`,
  `on_exceed="block"`. An over-budget day routes candidates to **NEEDS_HUMAN** — it
  **never** auto-closes (#3) — so "read everything by default" cannot become "spend
  everything."

### Changed — migration: auto-adopt + one-time banner
- A stored pre-overhaul config **auto-adopts** the new ON defaults behind a new
  `autopilot_config_version` marker and sets `show_autopilot_banner=True`; any
  explicit opt-out an operator made **before** upgrading is preserved verbatim. The
  `AutomationNudge` card is **inverted** — from "turn automation on" to an "autopilot
  is ON — here's what it's doing / turn it off" reassurance card. Migrated tenants
  get the tuner's `shadow_eval` force-enabled the same as fresh ones.

### Added — coverage observability
- Per-source **last-poll snapshot** — `last_poll_at` / `last_poll_ok` /
  `last_poll_error` / `events_per_min` / `silent` — additive fields on
  `GET /api/sources/health`; a source whose feeds **all** raise now correctly reports
  `ok=False` (multi-feed failure detection).
- `AuditDoc.source_id` (+ the ES `AUDIT_MAPPING` keyword field) enables
  `GET /api/audit?source_id=`; a new per-source noise dimension.
- New **`GET /api/sources/coverage`** rollup — `{sources_total, sources_enabled,
  sources_silent, events_per_min, alerts_triaged_24h, worst_last_event_seconds}`.
- webui: a Sources coverage banner + server-truth per-row status, an Overview
  coverage tile, and an honest "awaiting / candidate" stage in the Noise-Reduction
  funnel (below-floor candidates are no longer invisible).

### Added — motion.dev (lazy)
- **ONE new runtime dependency: `motion` 12.42.2** (`framer-motion` was removed in
  Round 5). Loaded behind `LazyMotion` + `m` + `domAnimation` + `MotionConfig
  reducedMotion="user"`, landing in a **LAZY ~83.85 kB chunk** — the entry chunk
  stays **281.44 kB** and never modulepreloads it.
- Animates route/page transitions, the CaseDetail tab-enter, the Cases bulk-bar exit
  + row reflow, the NavSidebar rail, and dashboard KPI count-ups (`AnimatedNumber`
  dynamic-imported into `KpiTile` so it too stays lazy). Reduced-motion is honored
  throughout (count-ups snap instead of animating).

### Standards cited (industry-grounded defaults)
- Risk floor **70** ≈ Elastic entity-risk "High" band start (cross-vendor High
  midpoint ~70). Tuner: `min_samples=30`, Wilson **0.95** lower-bound, modified-z
  **3.5**, bounded **±1** nudge, `target_fp_rate=0.10`. Baseline warm-up **14d**
  (Sentinel UEBA precedent) / modified-z **3.5**. Anomaly-alert threshold **75**
  (Elastic ML precedent). `daily_usd=$10` ≈ a coffee budget, roughly **10×** below
  typical AI-SOC entry pricing.

### Fixed — adversarial verification pass
- The verify pass over the 5 code batches found **5 major + 6 minor** findings; all
  11 were fixed and the fix was re-verified before sign-off.

### Dependencies
- **Added** `motion` **12.42.2** (runtime, LAZY-loaded — see above). **Zero** other
  new deps, backend or webui.

### Verification (2026-07-09)
- Backend **1796 pytest** green (was 1708); webui `tsc + vite build` clean, **entry
  chunk 281.44 kB** (motion lazy-chunk 83.85 kB, never modulepreloaded); **1332
  Vitest** specs / 239 files green (was 1268 / 229); eslint **0 errors** (3 benign
  warnings); `engine/case_manager.py` `decide()` **byte-identical**; `engine/risk.py` /
  `engine/signatures.py` **untouched**; **zero new deps except the deliberate lazy
  `motion`**. Developed and committed on `Testing`.

---

## Development snapshot — 2026-07-06 — Round 9c: dashboard rebuilt from scratch, real MTTD + first-response MTTR, cleaner Cases

A third follow-up round on user feedback, referencing Prisma Cloud "Cloud Security
Operations Dashboard" and Cortex XSIAM screenshots for visual language. A BE-metrics-
contract agent, a dashboard agent, and a Cases agent worked disjoint files, followed by
a review → adversarial-verify validation workflow and a fix pass (commits `20118a7` →
`ceba59d` → `c4d1bb6` → `2cc94c5`). Shipped: real **Mean Time To Detect**
(`Case.first_seen_millis`, stamped at case-creation from the originating cluster, feeds
`lifecycle_intervals.mttd_minutes`, skipping backdated negatives) and **Mean Time To
Respond as the first HUMAN response** — the acknowledge/ACK clock (assigning,
investigating, escalating, or putting a case on hold all count), deliberately **not**
the dwell-to-resolution clock, which the validation pass caught crediting an AI
auto-close as a "human response"; a burndown chart (opened-vs-resolved per day) and a
per-day timing trend (MTTD/respond/resolve, null-gapped rather than fabricating zeros);
the **Overview rebuilt Prisma-style** (a 5-tile KPI micro-strip → a hero row of Active
Risk Index + a resolved-cases donut + an open-cases donut, each with a real
previous-window trend delta → the full-width Noise-Suppression ribbon, now flowing
`ingested → clustered → cases → auto_cleared → escalated → closed` with a new terminal
**"closed by human"** stage → a burndown/timing/top-open-cases row, with secondary
detail folded into a shallow "Deeper analytics"); and a cleaner **Cases** list (a
6-tile incident-summary strip, a calm 2-tier toolbar, a monogram Assignee column). All
of it is advisory/read-time — `decide()` never reads the new timing fields (#3). The
validation pass fixed 5 findings: the Respond-clock honesty bug above; a reopened-case
guard so a stale terminal `status_history` entry on a since-reopened case can't corrupt
burndown/MTTR/resolve-trend; the Noise ribbon's overlapping terminal outcomes
(auto-cleared/escalated/closed can co-occur, so shares summed past 100%) now normalized
so the ribbon tiles the cases node exactly; and two WCAG-AA contrast fixes (the
Overview SLA chip + autonomy tiles, and the Cases "Needs human" tile's tone). Additive;
`decide()` **byte-identical**; **zero new runtime deps**. Green: **1708 pytest / 1268
Vitest (229 files) / build clean (entry 279.32 kB, gzip 82.55 kB) / lint 0 errors (3
warnings)** / all 5 design gates pass. Developed on `claude/ui-ux-improvements-7nq5be`
(off `Testing` `1ab98f2`), merged into `Testing` via **PR #27** (`559ce88`, current
HEAD). See `Journal.md:1474-1482` — Rounds 9/9b/9c have no `docs/research/` folder
(done efficiency-first, without the research-brief fan-out).

## Development snapshot — 2026-07-05 — Round 9b: dashboard reimagine, hover-to-expand sidebar, CaseDetail Timeline/Investigation split

A second follow-up round on user feedback to Round 9, run efficiency-first (3 focused
disjoint-file agents, no research fan-out). Shipped (commits `71153f2` → `283aa59` →
`b0d8747`): a **hover-to-expand sidebar** — the collapsed rail hover/focus-expands into
a floating drawer overlay without reflowing the page (the rail keeps its 64px
footprint); the Noise-Reduction widget **reverted from Round 9's flat stage-bars back
to a flow ribbon** (per user preference — prettier, with per-stage hover detail:
count/%/meaning/severity mini-breakdown) and the "LLM Spend" tagline removed; the
Overview reorganized into a dense multi-zone grid (KPIs → response timing [MTTA/MTTR/
Dwell from posture p50, MTTD honestly shown "n/a" — not yet fabricated] → noise →
attention-queue + severity + outcome-donut → top lists) with only a shallow "Deeper
analytics" fold; and **CaseDetail** redesigned — Timeline is now "what happened" only
(a new `TimelinePanel`), a separate Investigation tab holds the AI assessment + pinned
`DecisionCard` + full ReAct trace, the case Sheet widened to
`max-w-[min(98vw,1400px)]`, an "Open in new tab" button (wired `router.optsFromHash()`
to parse `caseId` so a fresh tab boots straight into the case), and the Overview redone
as a Decision-Brief hero → SOURCE SAYS/AGENT FOUND/CODE DECIDED provenance row →
primary-entity/attack-story/relationship row → evidence-checklist + reproduce →
Related/Provenance collapsibles. No backend change this round. Additive; `decide()`
**byte-identical**; **zero new deps**. Green: **webui 1264 Vitest (228 files) / build
clean (entry 279.3 kB) / lint 0 errors**; backend pytest unaffected (unchanged from
Round 9's 1696). Developed on `claude/ui-ux-improvements-7nq5be`, merged into `Testing`
via **PR #26** (`749bce6`). See `Journal.md:1467-1472`.

## Development snapshot — 2026-07-05 — Round 9: 11-ask UI/UX overhaul + local LiteLLM model provider

An 11-ask UI/UX overhaul on a new branch `claude/ui-ux-improvements-7nq5be` (created
off `Testing` HEAD `1ab98f2`), built via a 12-agent research + codebase-mapping fan-out
(QRadar/Splunk ES/Sentinel/Elastic/Chronicle/XSIAM dashboard patterns + Prophet/
Dropzone + LiteLLM/vLLM/Ollama/OpenWebUI/Jan + login/wizard/dataviz UX) → design briefs
→ parallel implementation agents on disjoint files → 3 full test passes → a 4-agent
adversarial validation → a fix pass (commits `709e758` → `d13b6f0` → `1adc5ce` →
`26c4266`). Shipped: removed the redundant in-page tab strips that duplicated the left
nav (Overview `Dashboard|Standup`, Workspace `Chat|Investigate`, Intelligence
`Knowledge|Memory|Playbooks` — each host now renders its active sub-view via the
existing `tab` route option, no registry change); **Overview** — LLM Spend off the
hero (replaced by 5 alert/case KPIs; spend demoted to a "Deeper analytics" tripwire), a
bigger notched Active Risk Index card, and tightened rhythm to fill the wide screen;
**Noise-Reduction redesigned** — the Round-8 Sankey ribbon (wrong shape for a linear
reduction) replaced with clean horizontal aligned stage bars plus a part-to-whole
disposition row (kept `deriveFunnel()`/testids/`onStageClick`); **Sources** rebuilt
from a card list into a QRadar-style "Log Source Management" `DataTable` (search/
filter/"+ New Log Source"/columns-gear/bulk-select/inline Enabled switch/Status dot/
Last Event via a new `api.sourcesHealth()` over the existing `GET /api/sources/
health`); **CaseDetail** — the Investigation tab renamed **Timeline** (a what-happened
narrative plus a collapsible full ReAct trace) and Overview split into "Reported by
source" vs. "Our assessment" provenance sections with a disagreement delta and the
pinned deterministic `DecisionCard` as trust anchor; **Login**/**Wizard** polish
(top-aligned login card, SSO folded into the paint gate, a faithful non-clipping
branding preview, a pre-paint theme stamp; the Wizard dropped marketing cards and a
double hero for a light numbered stepper); and a new **local/self-hosted LiteLLM
(OpenAI-compatible) model provider** — reuses the existing `openai_compatible` gateway
path with a zero-migration custom-models KV store, `POST/DELETE /api/llm/models/
custom`, a non-metered `POST /api/llm/providers/test` reachability probe, $0 pricing,
and an optional `litellm_api_key` secret (env `LITELLM_API_KEY`, or omitted for a
no-auth local endpoint) — all surfaced through a new "Add local model" UI dialog
(base_url + model id + optional key + "Fetch models"). The validation pass also fixed
a **pre-existing
bug**: the shared `POST /api/sources` was rebuilt from a payload that lacked
`configured_secrets`/`created_at`, so every enable/disable toggle, bulk action, or
make-primary call silently wiped a source's secret-name list and reset its creation
date — now both fields carry forward, with a regression test. Additive; `decide()`
**byte-identical**; ledger one-write-per-call (#6) preserved; attacker-influenceable
values fenced/plain (#9); **zero new runtime deps**. Green: **1696 pytest / 1252
Vitest (227 files) / build clean (entry 278.7 kB) / lint 0 errors (3 warnings)**;
design gates + `tsc` clean. Merged into `Testing` via **PR #25** (`a69233b`). See
`Journal.md:1457-1466`.

## Development snapshot — 2026-07-05 — Round 8: UI cleanup + glitch fixes (from user feedback)

A follow-up polish round on `feature/round7-ui-overhaul` (commits `58745fa`, `f56f812`)
driven by user screenshots. Process: opus plan fleet → **sonnet-only** research fleet →
Wave A (10 opus agents, disjoint files) → Wave B (Overview integration) → 10-agent
adversarial QA (**0 findings**). Shipped: the **Active Risk Index** back in its own card
top-right with the glitchy notch dropped; the **Cases** sticky-header glitch fixed
(double-nested-overflow root cause → non-sticky header + uniform rows); the **Noise
Reduction** funnel redesigned as a **horizontal QRadar-style Sankey ribbon** (reuses
`deriveFunnel()` + the `/api/metrics/noise-reduction` contract unchanged); the **Security
Command Center** header de-carded to a plain big title (Sources-style) with an inverted-
pyramid "Deeper analytics" collapse; **CaseDetail** Overview/Threat tabs deduped and the
**Chat** tab rebuilt on the shared `ChatPanel` (−~150 lines); **Collaboration** tidied;
app-wide **PageHeader** title bump + a 12-page spacing sweep; and **reinvestigate** fixed to
rebuild from a case's stored evidence when the log window has aged out. Additive; `decide()`
**byte-identical**; ZERO new deps. Green: **pytest ✓ / Vitest 1238 / lint 0 errors / build ✓**.
See `docs/research/2026-07-round8/IMPLEMENTATION.md`.

## Development snapshot — 2026-07-05 — Round 7: Security Command Center overhaul + Noise-Reduction funnel

A UI/UX + product round (12 user changes + 1 feature) on `feature/round7-ui-overhaul`
(commits `850600f` → `1b9ac90` → `e40f0bc` → `7355a9a`). Built by a ~130-agent pipeline
(document → plan → verify → UX research → validate → implement in 3 waves → adversarial QA →
fixes). Headlines: Overview reborn as the **Security Command Center** (Active Risk Index with
a `(?)` explainer, honest **MTTA/MTTR/Dwell** tiles, live-delta KPIs, Top-Contributors); a
durable-counter **"Noise Reduction"** alerts→cases funnel (`GET /api/metrics/noise-reduction`);
**Cases** severity-column bug fixed (one source-asserted Severity + a `source|ai|code`
**provenance** tag); **CaseDetail** retold as a clean story (8 tabs → 5: facts → AI assessment
→ pinned deterministic `DecisionCard`); feedback folded into the close dialog; an **Auto-closed
by AI** badge; and a real motion system (count-up/reveal). Additive; `decide()` **byte-identical**;
zero new runtime deps. The final adversarial QA caught + fixed 8 real bugs (incl. two
funnel-correctness bugs the green tests had masked). See `docs/research/2026-07-round7/`.

## Development snapshot — 2026-07-02 — Round 6: fleet glitch-hunt + integration polish (464 adversarially-verified findings fixed)

A sixth round driven by a ~500-agent Opus fleet: every webui source file audited
(155 units incl. 12 thematic deep-dives + 4 API-contract audits), every finding
adversarially verified (466 claimed -> 464 confirmed -> 423 fixed, 47 refuted at
verify/fix time), fixes applied in 30 conflict-free exclusively-owned batches +
a handoff/closer wave. Flagship: the custom-dashboard view-mode stacking bug
(pure `packWidgets` + curated per-role default layouts), PageContainer as the ONE
width authority across all pages, CaseDetail PATCH 405s, the rules version ledger
made real (rollback live), anomaly-rule saves persisted, SecretField unification
(+ per-source connector secrets no longer dropped), honest KPI deltas, WCAG-AA
contrast in both themes, and the new beginner `AutomationNudge` (one-click
recommended automation; #3-safe). Additive wire changes only; `decide()`
byte-identical. Green: **1613 pytest / 1051 Vitest (199 files) / lint 0 errors /
entry 281.6 kB / zero new deps**. See `docs/research/2026-07-round6/IMPLEMENTATION.md`.

## Development snapshot — 2026-07-02 — Round 5: UI/UX overhaul (cohesive color system + ONE shadcn/Radix design standard), Settings declutter, denser wide dashboard + compact hero, rules customization, custom dashboards, loose coupling, a11y + adversarial audit

A fifth multi-wave round — **"UI/UX overhaul + rules customization + custom dashboards +
loose coupling"** — delivering **9 goals (G1–G9)** plus a **16-dimension adversarial audit**
across **12 commits** (`5ab7c05`…`05552c7`). The round is overwhelmingly a **webui**
overhaul with a **surgical, path-byte-identical** backend surface for rules, dashboards, and a
zero-bill decision-preview. Non-negotiables hold throughout — **`case_manager.decide()` is
BYTE-IDENTICAL** vs the pre-Round-5 baseline `27f0983` (CI diff guard; G6's Test/Preview uses a
NEW read-only wrapper over the pure `decide()` and NEVER re-implements it, NEVER bills the LLM);
**#6** stays one ledger write per real LLM call (no preview/what-if/dashboard/widget path calls
the model — `POST /api/triage/preview-decision` asserts zero `UsageDoc` writes); **#2** (append-
only audit on every rule create/edit/enable/disable/rollback + auto-close change), **#9**
(untrusted → plain text / SVG `<text>` / code block on every new rule/widget/dashboard/view
name + value), and **#10** (secrets = booleans via the new `SecretField`) held on every new
surface; **`PUT /api/settings` stays a deep-MERGE** (round-trip test proves no sibling block is
wiped by any new section) and **all API paths are byte-identical** across the router
decomposition. The webui shed a runtime dep on net (**removed `framer-motion`**, added
**`react-grid-layout`** loaded LAZILY only in dashboard edit-mode); the backend adds **zero new
runtime deps**. The backend offline suite grew **1461 → 1601 tests green**; the webui `tsc +
vite build` is GREEN (entry chunk **537 kB → 264 kB** with `React.lazy` code-splitting restored)
with the Vitest harness expanded **273 → 625 specs** (eslint clean — 0 errors, 4 warnings; the
`jsx-a11y` findings driven **48 → 0**). New here? See [`docs/HANDOFF.md`](docs/HANDOFF.md) and
`docs/research/2026-07-round5/` (`PROPOSAL.md` + `DESIGN_STANDARD.md` [the canonical spec] +
the `understand/` maps + `RESEARCH_*.md` + `IMPLEMENTATION.md` + `AUDIT_FINDINGS.md`). Developed
on the `Testing` branch.

### Added — G1: cohesive color & type system (`0e99c76`)
- A single **Radix slate + blue** foundation with **3 orthogonal semantic axes** — severity /
  status / verdict — each split into `token` / `-foreground` / `-text` triples with **MEASURED
  WCAG-AA contrast in both light and dark themes**; **Okabe-Ito** colour-blind-safe chart ramps
  + a viridis sequential scale; self-hosted **Inter** (variable) + **JetBrains Mono** typefaces.
- The token authority is `label → token`: a domain label (a severity/status/verdict) resolves
  to its token, and components consume the token — never a raw hex.

### Added — G2: ONE consistent design standard (`9854c36`, `3e447da`)
- **shadcn/Radix/Tailwind** enforced end-to-end: shared low-level primitives + **ONE card
  grammar** + the `label → token` authority, adopted across the pages by a **codemod** so every
  surface speaks the same visual language. ~15 new shared components/primitives landed:
  `Field` · `SegmentedControl` · `ConfirmDialog` · `NumberField` · `LabeledSlider` ·
  `SecretField` · `TagInput` · `IconButton` · `PageContainer` · `TimeRangePicker` ·
  `DashboardGroup` · `collapsible` · `typography`, plus the split-out CaseDetail parts.
- **CaseDetail god-file split** — `4210 → 1529` LOC (extracted into focused subcomponents; no
  behaviour or contract change; the unified Close-with-disposition still posts the existing
  close → `decide()`, #3).

### Changed — G3: Settings decluttered (`7c86706`)
- The **2673-line Settings god-file** became a **data-driven registry + `pages/settings/*`
  section files** — `575` LOC of shell over per-section modules; **6 → 5** nav groups with
  **Security promoted to a top-level group**; **≤2 nesting levels**; **33 redirect tests**
  preserving every deep link (`#/settings?s=<id>`, the standalone `#/users`/`#/security`, the
  `detection-correlation` / `advanced-suppression` / `tuning-policy` anchors). `PUT /api/settings`
  deep-MERGE intact (each section sends only its changed keys).

### Changed — G4/G5: denser wide dashboard + compact hero (`f50e0b2`)
- **G4** — the dashboard uses more real-estate: a `PageContainer` wide/fluid mode killed the
  `max-w-[1400px]` cap and moved to a **three-zone layout**.
- **G5** — the **compact hero**: the ~176px `HeroPanel` merged into a **~52px `PageHeader`**.
- **KpiTile** delta rendering corrected to key off the delta's sign (bug).

### Added — G6: rules customization (`b661bc8`)
- A **Detection & Rules** home spanning **3 rule tiers** — detection-match / threshold ·
  anomaly / baseline · case-automation — over a **polymorphic editor** with a **flat condition
  builder**. A **Test / Preview vs. recent data** panel that **NEVER calls `decide()`** and
  **NEVER bills the LLM** (backed by the new read-only `POST /api/triage/preview-decision`
  wrapper over the pure `decide()`); a **version ledger + rollback** (`stores/rule_versions.py`);
  threshold `NumberField` / `LabeledSlider`; asset / SLA / priority / suppression editors.
- Backend `api/routes_rules.py` + `stores/rule_versions.py`; new webui `soc/rules/*`.

### Added — G7: custom dashboards (`830e836`)
- A **widget registry reusing the existing tiles/charts**, a **per-user drag/resize grid**
  (`react-grid-layout`, loaded **LAZILY** only in edit-mode), a **zero-migration `DashboardStore`**
  (`stores/dashboards.py`, KV-doc, no new index/table), **per-role defaults + clone-to-customize**.
- `UserPrefs.dashboards` + `CustomizationConfig.default_dashboards`; backend
  `api/routes_dashboards.py`; new webui `soc/dashboard/*` + `pages/Dashboards.tsx`.

### Changed — G8: loose coupling (`d3801f9`)
- A single **`FEATURES[]` registry** (`soc/registry.ts`) now derives **nav + routes + command
  palette** from one source; `useNavigate()` replaces the `onNavigate` prop-drill; **`React.lazy`
  code-splitting restored** (entry bundle **537 → 264 kB**). `routes.py` **decomposed into
  domain routers** — **all API paths byte-identical**. A generic `EntryPointRegistry`, `Protocol`
  narrowing, and **`openapi-typescript` type generation** for the client types. Typed config
  endpoints added (baseline / campaign / batch). New `soc/hooks/*`.

### Added / Fixed — G9: accessibility + adversarial audit (`a9e2b49`, `8b91fc0`, `05552c7`)
- **Accessibility** — `SEMANTIC_ICON` non-color signalling (never colour alone), **WCAG-2.2**
  criteria, **`jest-axe`** wired into the harness, **20 `jsx-a11y` rules at error** (findings
  **48 → 0**), `Field` labels associated throughout, flaky tests stabilized.
- **16-dimension adversarial audit** (`AUDIT_FINDINGS.md`) → **23 findings, 9 must-fix — all
  resolved with regression tests:** **C1** (custom dashboards couldn't persist), **H2** (rules
  verdict case-sensitivity bug), **H3** (a dashboards path billed the LLM), **H4** (19 unnamed
  comboboxes → accessible-name), plus **M1–M4**.
- **Polish (P1–P18)** — a page-consistency sweep across the surfaces.

### Fixed — long-standing bugs surfaced by the understanding maps + the audit
- **Auto-close dead-field** — the flagship auto-close toggle in Settings wrote a field
  `decide()` never read (it did nothing); it now writes `prefs.auto_close`, the exact field
  `decide()` already reads — so the toggle finally works, with `decide()` itself byte-identical.
- **KpiTile** delta-by-sign; **wizard** cosmetic demo toggle; **clipboard-over-http**;
  **misc-prefs clobber**; **automation** impossible-verdict; **roles** permission mismatch;
  **no-confirm destructive close** (now `ConfirmDialog`-gated); **campaigns** read-permission
  gate; the dead **`initAdmin`** stub; the **`request_approval`** dead-end; the **tuning** row
  always showing "Active"; a **SQL sort** no-op; and a **`derive_priority`** disagreement.

### Dependencies
- **Removed** `framer-motion` (zero importers). **Added** `react-grid-layout ^2.2.3` (runtime,
  loaded LAZILY in dashboard edit-mode only). Dev-only additions: `@fontsource-variable/inter`,
  `@fontsource/jetbrains-mono`, `@tailwindcss/container-queries`, `openapi-typescript`,
  `jest-axe`/`@axe-core`, `eslint-plugin-jsx-a11y`. **Backend: zero new runtime deps.**

### Verification (2026-07-02)
- Backend **1601 pytest** green (was 1461); webui `tsc + vite build` clean, **entry chunk
  264 kB** (was 537); **625 Vitest** specs green (was 273); eslint **0 errors** (4 warnings);
  `route_auth_coverage` green; the design-gate green; **`engine/case_manager.py` `decide()`
  BYTE-IDENTICAL** vs `27f0983` (#3 held throughout); **#6 / #9 / #2 / #10 upheld**; `PUT
  /api/settings` deep-MERGE intact; **all API paths byte-identical**. Developed on `Testing`
  (LOCAL only, NOT pushed).

---

## Development snapshot — 2026-07-01 — Round 4: multi-source poller fix, adaptive threshold auto-tuning, two-tier alert/event ingestion + campaign correlation + entity baseline, batch/flex + corrected model catalog, unified logs, tiered reset + fresh OOBE, login white-label

A fourth multi-wave round — **"fix the logic, fine-tune the product"** — delivering **3
confirmed bug fixes + 12 user requests** across 7 waves (W0–W6). Every wave was **additive**
and **default-OFF** with **zero new runtime dependencies** (the poller manager, threshold
tuner, campaign/baseline engines, event-detection funnel, batch providers, reset engine, and
all new KV stores are Python standard library; the webui composes the already-vendored
radix/shadcn stack). New stores are KV-doc (no new index/table/migration); new model fields
default so old persisted docs load unchanged. The non-negotiables hold throughout — in
particular **`case_manager.decide()` / `apply()` is byte-identical** (guard test): every new
capability that produces a case (the batched EVENT-detection funnel, the multi-source poller,
campaign correlation) re-enters the **same** correlate → decide pipeline and NEVER calls
`decide()` itself or reassigns a `cluster_signature` (#3/#4); the threshold tuner is a
config-writer that never imports `decide()` / risk weights / signatures (#3); **#6** stays one
LLM-gateway ledger write per real call (batch results are billed exactly-once via an atomic
claim-before-bill); **#7** (aggregate-then-summarise) and **#9** (untrusted fencing) held on
every new source/AI-influenceable value. The backend offline suite grew **1234 → 1461 tests
green** (W0 1235 · W1 1253 · W2 1263 · W3 1371 · W4 1437 · W6 1461); the webui `tsc + vite
build` is GREEN with the Vitest harness expanded **205 → 273 specs** (eslint clean, 0
`react-hooks/rules-of-hooks` errors). New here? See [`docs/HANDOFF.md`](docs/HANDOFF.md) and
`docs/research/2026-07-round4/`. Developed on the `Testing` branch (commits `3aeab6c`…`1df27ac`).

### Fixed — the 3 confirmed bugs
- **Single-source poller** — the poller only ever polled the primary source. NEW
  `engine/poller_manager.py` (`PollerManager` *is* `state.poller`) fans out over **every**
  enabled PULL source, each with its own connector (`es_client_for_source`, mgmt key forced
  `None`, #1), its own `{source.id}:{feed.id}` durable cursor (plus a legacy-`"primary"`-cursor-
  collision guard so two un-fed sources never stomp the shared cursor), its own entity strategy,
  and owned-client cleanup on rebuild/stop. The 0/1-source path is byte-identical. (#4)
- **`claude-opus-4-8` mispriced** — corrected **$15/$75 → $5/$25** across `llm/pricing.py` +
  `llm/model_registry.json` (incl. cache tiers + a 200K → 1M context bump), and broadened the
  Anthropic family; prompt-cache pricing is now applied (cache read 0.1× / write 1.25× 5m /
  2× 1h) and batch 0.5×; wired the previously-dead `providers.with_retry()` around the raw
  Anthropic/OpenAI HTTP calls.
- **`acknowledge`** — now transitions a case to `CaseStatus.INVESTIGATING` (a non-terminal
  status, not a close) and stamps `acknowledged_at`; previously it set the status to `None`.

### Added — Wave 1: hot-file contracts (`41ee54b`)
- Additive `UsageDoc` cache/batch fields; new `Campaign` / `CampaignEntity` / `BaselineState`
  (Welford + EWMA + t-digest) / `BatchJob` / `DetectionRule` models; `ActionType.{TUNING,RESET}`
  + 4 enums (`CampaignStatus` / `BatchJobState` / `DetectionSource` / `ResetScope`) + 4 KV
  namespaces (campaigns / baseline / batch_jobs / tuning). `Preferences.{threshold_tuning,batch,
  baseline,campaign}` + `caps.max_concurrent` + `BrandingConfig.login_*` (bounded plain-text,
  a validator rejecting any `<`, #9), all defaulted. `AutomationRule` → **`CaseAutomationRule`**
  with a module alias (wire key `threshold_automation` round-trips verbatim). `Case` gains
  advisory `campaign_id` / `detection_source` kept OUT of `case_manager.py`.

### Added — Wave 2: PollerManager (`f7509a3`)
- The multi-source poller bug fix above, with a per-manager fan-out under a
  `caps.max_concurrent` semaphore and a per-tick in-flight guard keyed on `cluster.signature`;
  `state.poller` becomes a `PollerManager` owning N per-source `Poller` children while still
  exposing `start` / `stop` / `poll_once` / `_source`.

### Added — Wave 3: engine capabilities (`b07f172`)
- **Adaptive threshold auto-tuning** — `engine/threshold_tuner.py` + `stores/tuning.py`: a
  nightly deterministic observer (per-rule FP via Wilson lower-bound + min-samples + EWMA) that
  bounded-bumps a correlation rule's `n` / a feed's `severity_floor` with an `ActionType.TUNING`
  audit + one-step rollback + a shadow-eval that blocks any change which would have hidden a
  confirmed TP; suppression DROPs route to a HITL Proposal. It is a config-writer only and
  **never** imports `case_manager` / `decide` / risk weights / signatures. **Default OFF.**
- **Daily campaign correlation** — `engine/campaigns.py` + `stores/campaigns.py`: a
  deterministic shared-entity graph of cases (≥2 cases + ≥1 shared entity → an idempotent
  `Campaign`) that only *references* `case_ids` — never re-clusters or closes (#3/#4).
- **Entity baseline** — `engine/baseline.py` + `stores/baseline.py`: online EWMA mean + EWMV
  variance per `cluster_signature` over 168 hour-of-week buckets (α from a 14-day half-life),
  a bounded t-digest (p50/p95/p99), robust modified-z |M|>3.5, warm-up 3× period; a pure
  deterministic producer that never reads `decide()` / risk weights.
- **Two-tier alert/event ingestion** — `engine/event_detection.py`: a cheap-first EVENT-feed
  funnel (pre-aggregate → deterministic rules → anomaly [baseline] → batched Haiku detection,
  #7 aggregate-only, #9 fenced) whose survivors **re-enter the same correlate pipeline** and
  reach the same `cluster_signature` (#4) + the unchanged `decide()` (#3) + `engine/forwarding.py`
  (`explain_forwarding`, a read-only forwarding explainer).
- **Batch/flex + cache economics** — `pricing.cost_for` applies cache/batch rates (non-cache
  path byte-identical); `providers.py` extracts Anthropic/OpenAI cache tokens + an OpenAI
  `service_tier='flex'` opt-in; NEW `llm/batch.py` `BatchProvider` SPI (Anthropic
  `/v1/messages/batches` + OpenAI `/v1/batches`, results UNORDERED → keyed by `custom_id`) +
  `stores/batch_jobs.py` (resume-safe, exactly-one UsageDoc/result at 0.5× batch, #6).

### Added — Wave 4: API surface + runtime wiring (`11ea46e`)
- **6 new routers** mounted under `require_auth`: `routes_tuning` (recommendations dry-run +
  config + apply/rollback, `ActionType.TUNING` audited, shadow-blocked → HITL Proposal),
  `routes_campaigns`, `routes_baseline`, `routes_batch` (read-only, secret-free), `routes_reset`,
  and the public-allowlisted `routes_setup`.
- **Tiered reset** — `engine/reset.py` + `POST /api/admin/reset {scope,confirm}` (admin +
  `require_fresh_auth`, type-to-confirm): a cases tier clears cases/campaigns/baseline/inbox/
  collab/batch-jobs/live-tail but **keeps the cost ledger + audit**; sources tier adds
  sources/cursors; factory tier adds users/sessions/prefs/roles/proposals/memory/branding and
  flips `setup_complete=false` → OOBE. **Env secrets are byte-identical across every tier**
  (airtight test); audited before acting (#2).
- **Fresh OOBE** — `routes_setup.py`: `GET /api/setup/status` + `POST /api/setup/account`
  (public, self-locking first-super_admin, forced strong password ≥12 / ≠ username / not-common,
  MFA prompted-optional).
- **Unified logs** — `GET /api/logs` scatter-gathers browse-capable sources
  (`asyncio.gather` + per-source `wait_for`, mandatory source provenance, secrets never
  returned, read-only #1) + `GET /api/cases/{id}/forwarding` + `GET /api/sources/health`.
- **Gated schedulers** — nightly tuner / daily campaign / batch-jobs poller spawn-but-sleep
  when disabled (byte-identical default-off boot); EVENT-feed routing to the funnel engages
  only when batch + baseline are both enabled (default-off = the existing realtime path,
  byte-identical); demo / kill-switch gate it off.

### Added — Wave 5: webui surfaces + consolidation (`3c68cf5`)
- A `UnifiedLogsSheet` (10s live-tail + partial-failure strip, #9 plain-text); a **Tuning**
  page (recommendations + apply/rollback + config, honest "only changes what's investigated,
  never closes" framing, DROP → Approvals) + **Campaigns** page + `CampaignChip`; **Baseline**
  warm-up gauges (n/target + p50/p95/p99) + a **Batch jobs** viewer; a cleaner **CaseDetail**
  (single primary CTA + a unified Close-with-disposition dialog that posts the existing
  close → `decide()`, #3); an **analytics declutter** (Cost as the single home); a **login
  white-label** (`BrandHero` renders `BrandingConfig.login_*` bounded plain-text + curated
  layouts, no raw HTML/SVG, #9) + an OOBE account-setup step; **Models** catalog cache/batch
  pricing columns; a **DangerZone** reset panel (3 tiered type-to-confirm cards, super_admin,
  env-secrets-preserved copy). (`vitest 214 → 273`; lint 0 rules-of-hooks; backend untouched.)

### Fixed / Security — Wave 6: adversarial audit + harden (`1df27ac`)
- A **16-dimension adversarial audit** found **16 confirmed / 4 refuted** findings (2 HIGH, 6
  MEDIUM, 8 LOW), all fixed + regression-tested (+24 tests):
  - **HIGH (poller concurrency, #4)** — a per-`cluster_signature` `asyncio.Lock` on the ONE
    pipeline now serialises `find_open_by_signature` → save across the fan-out, so concurrent
    sources/ticks create **exactly one** case; the fragile in-flight monkeypatch was deleted for
    a per-manager `_poll_lock` serialising whole ticks (loop vs manual `/api/poll`).
  - **MEDIUM** — batched EVENT-detection now **really** creates cases (survivors persist as
    `BatchJob.candidates` and re-enter via `register_candidate` + `investigate_cluster` → same
    `cluster_signature` #4, unchanged `decide()` #3); the tuner shadow-eval now pages
    CLOSED + RESOLVED so it isn't blind to RESOLVED TPs, and is cadence-gated (bumps once/window);
    the OpenAI prompt-cache is no longer double-billed; the legacy public `/api/setup/init-admin`
    (which bypassed the strong-pw policy) was **removed** — the sole first-admin writer is now the
    policy-enforced `/api/setup/account`.
  - **LOW** — batch `process_results` dedup is now an atomic CAS claim-before-bill (#6
    exactly-once under concurrency); setup self-lock fails safe + is race-safe; the t-digest
    centroid count is bounded (~O(compression)).

### Notes
- **Terminology cleanup (UI/docs only; wire keys + aliases kept)** — event / detection / alert /
  case / campaign; "correlate" → Auto-investigate / clustering / campaign-correlation; "rule" →
  detection-rule / case-automation (`AutomationRule` → `CaseAutomationRule` alias; the stored
  `threshold_automation` wire key is unchanged and round-trips verbatim).
- **Two-tier ingestion, in one line:** ALERT feeds = realtime per-alert (+ daily campaign
  correlation); EVENT feeds = batched agent-driven detection creating candidate cases that
  re-enter the same deterministic pipeline. Both new subsystems are **default OFF**.
- **Deferred / known:** admin-page consolidation-redirects (#4 — the pages work + deep-link
  standalone) and a dead `api.setup.initAdmin` webui stub (never called; live OOBE uses
  `/api/setup/account`).

---

## Development snapshot — 2026-06-30 — Round 3: shared KV substrate, EnrichmentProvider SPI, custom-role/deny RBAC, SSE EventBus, posture/MITRE-coverage metrics, shift report, in-app notifications, Models page + BudgetGate, case collaboration, triage chips + trace

A third multi-wave round delivering **12 user requests** ("useful, distinctive, fine-grained")
across Waves 0–4 plus one ship-regardless security fix. Every wave was **additive** with
**zero new runtime dependencies** (the SSE bus, the SigV4 Bedrock ladder, the enrichment
SPI, the budget gate, and all the new KV stores are Python standard library; the webui
composes the already-vendored radix/shadcn/framer/recharts/cmdk). New stores are KV-doc
(no new index/table/migration); new model fields default so old persisted docs load
unchanged. The non-negotiables hold throughout — in particular **`case_manager.decide()` /
`apply()` is byte-identical** (guard test): the new `BudgetGate` is a pure **pre-flight**
that fails safe to NEEDS_HUMAN and is **never** an auto-close path; **#6** (one LLM-gateway
ledger write per real call — the budget gate raises *before* the call and *before* any
write); **#7** (Standup stays aggregate-then-summarise); and **#9** (every new
log/source/operator/AI-influenceable value is fenced before a prompt and escaped in the
UI). The backend offline suite grew **794 → 1142 tests green**; the webui `tsc + vite
build` is GREEN with the dev-only Vitest harness expanded to **181 specs** (eslint clean,
0 `react-hooks/rules-of-hooks` errors). New here? See [`docs/HANDOFF.md`](docs/HANDOFF.md)
and `docs/research/2026-06-round3/IMPLEMENTATION.md`. Developed on the `Testing` branch
(commits `bffe4b8`…`3610147` + the live-wiring / security / docs wave).

### Added — Wave 0: hot-file foundations (`bffe4b8`)
- Additive `Case` advisory axes (severity / impact / priority chips) + SLA datetimes; 11
  new model classes + 4 enums + 8 KV namespaces + 4 `Preferences` blocks + 13 optional
  `Secrets` provider slots, all defaulted (old docs load unchanged). Webui route
  **code-split** (`React.lazy` + manual chunks) so the bundle stays small.

### Added — Wave 1: shared substrate (`59c2999`)
- **8 KV-doc stores** (`case_thread` / `case_activity` / `case_tasks` / `inbox` /
  `notif_prefs` / `custom_roles` / `price_overlay` / `shift_handoff`) over the existing KV
  layer — no new index/table.
- **`EnrichmentProvider` SPI** (`enrichment/`: base ABC + registry + dispatch + aggregate)
  with a `tlsoc.enrichers` entry-point group; the default `max()` fusion is byte-identical
  to the legacy path, weighted fusion is opt-in.
- **Multiplexed SSE `EventBus`** (`realtime.py`, `GET /api/events`, **default OFF** with a
  graceful polling fallback) — pure transport, frames published AFTER save, never feeds
  `decide()`.
- **RBAC resource split** + custom-role / inheritance / explicit-**DENY** `effective_matrix()`.

### Added — Wave 2: backend features (`2295363`)
- **Posture metrics + MITRE coverage** — server-side MTTA/MTTR/dwell (p50/p90), SLA/aging,
  quality mix, period-over-period deltas, MITRE coverage vs the bundled 697-technique
  corpus + an ATT&CK Navigator layer export (`routes_metrics.py`).
- **Shift report** — `engine/shift_report.py` (a forward attention queue ranked by an
  urgency = risk/severity/age/SLA score + SLA aging + per-analyst workload + deltas, all
  deterministic, no LLM) folded into `StandupService`; the forward-looking JSON still goes
  to the cheap model as a compact fenced aggregate (#7/#9). `routes_standup.py`.
- **Enrichment providers** — **17 new providers** behind the SPI (**19 registered**
  classes; abuse.ch is one config entry spanning the urlhaus/threatfox/malwarebazaar
  classes) with multi-indicator routing (IP/domain/hash/url/email), per-provider rate
  guard, fail-open + cached (`routes_enrichment.py`).
- **Models registry + `BudgetGate`** — a `PROVIDER_REGISTRY` replacing the gateway
  if/elif + a bundled `llm/model_registry.json` + operator **price overlays**; a pure
  pre-flight `BudgetGate` (`engine/budget.py`) that raises **before** any billable
  completion (never an auto-close) (`routes_models.py`).
- **In-app channel** — an `InAppChannel` fanning out to the per-user `InboxStore` (no
  network) (`routes_inapp.py`); **case collaboration** (threaded human/ai/system messages
  + reactions + tasks + @mentions → inbox + an activity feed) (`routes_cases_collab.py`);
  **triage/priority** chips + a typed ReAct trace timeline (`routes_triage.py`);
  **custom-role CRUD** + preview/simulate/assignment (`routes_roles.py`).

### Added — Wave 2.5: backend gap-closure (`8b25ca2`)
- **Cloud LLM, first-class** — `Provider` widened to `azure` / `bedrock` / `vertex` /
  `openai_compatible`; the gateway authenticates Azure, **Bedrock via a stdlib SigV4 ladder
  (no `boto3`)**, and Vertex (OAuth Bearer); 12 cloud/enrichment `Secrets` (booleans-only
  in `public()`); `ProjectHoneypotProvider` registered.
- **Server-side custom-role enforcement** — a pure `can_for_roles(base, custom_roles, …)`
  (role-union, deny-wins, super_admin hard-allow) drives `_enforce`, so assigned custom
  roles are honored on routes (consistent with `/api/account/permissions`).
- **Test netguard** — an autouse `conftest` socket guard blocks non-loopback egress (opt
  out per test with `@pytest.mark.allow_network`), keeping the enrichment tests
  deterministic + offline.

### Added — Wave 3: webui surfaces (`3610147`)
- Hamburger **`NavSidebar`** (two width states, Cmd/Ctrl+B) + a **`NotificationBell`**;
  a Settings **card-grid** + `BrandingEditor`; a **Roles** matrix editor; a standalone
  **Models** page; **Metrics** tabs + a MITRE heatmap; a **Standup** attention queue;
  CaseDetail's **4 triage chips** + `TraceTimeline` + threaded collaboration; an **Inbox**;
  and an `EnrichmentProvidersEditor`. (webui `tsc --noEmit && vite build` exit 0,
  code-split preserved; #9 audit PASS — no `dangerouslySetInnerHTML` on data, untrusted
  values escaped, secrets boolean-only.)

### Fixed / Security — Wave 4: live wiring + RAG-fencing TRUSTED allowlist
- **RAG-knowledge fencing inverted to a TRUSTED allow-list** — operator-imported RAG
  documents previously rendered to the model **unfenced**; now only the built-in/verified
  corpus is TRUSTED and everything else is fenced UNTRUSTED before any prompt, closing an
  **OWASP-LLM01** prompt-injection gap (no behavior change for legitimate content).
- **Live SSE wiring** (poller / dispatch / pipeline → `EventBus`; webui `EventSource`
  with a polling fallback, still default-OFF); **`PUT /api/branding`** server-side
  contrast-warning computation; a WCAG 2.2 polish pass; and a docs sync.

### Notes
- The **~25 Round-3 cloud-LLM + enrichment secrets** are now wired through both deploy
  compose files (`deploy/docker-compose.{agnostic,tlsoc}.yml`) as commented-optional
  `TLSOC_*` → unprefixed passthroughs, so the documented durable `.env` path works
  end-to-end (`docs/ENVIRONMENT.md` §2.6–2.7, `.env.example`).
- All new providers are **default-off** and **advisory only** — enrichment never feeds the
  deterministic close/escalate decision (#3).

---

## Development snapshot — 2026-06-30 — Round 2: account/sessions, Settings IA, Demo Mode, per-feed sources, email + customization

A second multi-wave round focused on operator experience: a redesigned login + account
self-service, real sessions with an access policy, a Settings-centric information
architecture, a reversible/isolated Demo Mode, per-feed source configuration, Resend +
SES email channels with customizable templates, pervasive per-user customization, and a
command palette + global search + bulk actions + audit viewer. Every wave was
**additive** with **zero new runtime dependencies** (sessions/JWT, the template renderer,
the SES SMTP-credential derivation, and the per-user prefs store are all Python standard
library; the webui composes the existing vendored shadcn + Tailwind). The backend offline
suite grew **649 → 794 tests green**; the webui `tsc + vite build` is GREEN with the
dev-only Vitest harness expanded to **86 tests** (19 files), and eslint is clean
(0 `react-hooks/rules-of-hooks` errors, 2 exhaustive-deps warnings). The
non-negotiables hold throughout — in particular **`case_manager.decide()` is
byte-identical** (CI-verified): Demo Mode runs FP through the real `decide()` against
a *sandboxed* policy copy (live policy untouched) and keeps NEEDS_HUMAN open; bulk
actions run the analyst human-action path, never an auto-close; templates/terminology
only ever RECOMMEND/relabel and all untrusted text stays fenced (#9). New here? See
[`docs/HANDOFF.md`](docs/HANDOFF.md). Developed on the `Testing` branch
(commits `6adf195`…`763ded9`).

### Added — Wave 1: critical bug fixes
- Webui/presentational fixes (RiskGauge, MFA QR + copy, a duplicate close `X`, chat
  framing, store-degraded UX). The store-degraded notice is derived client-side from
  `/api/health.store_type` (in-memory-store detection); the health endpoint returns
  `{status, version, es_connected, store_type, setup_complete}` (no `persistent` field).
  No data-model changes.

### Added — Wave 2: login redesign + account self-service
- **Two-column login** (brand hero + form) restyling the existing 4-mode `Login.tsx`
  with no change to any submit handler or the mode state machine; per-provider SSO brand
  icons, a segmented MFA OTP, and a client-only password-strength meter (no new dep).
- **Self-service profile** — additive defaulted `User` fields (`display_name` / `alias` /
  `avatar` / `alt_email` / `timezone` / `locale` / `prefs`; old KV docs load unchanged,
  no migration) projected through `User.public()` (secrets stay excluded). Routes:
  `GET/PUT /api/account/me` (env-managed single-admin is read-only → 400) and
  `PUT /api/me/avatar`. The avatar validator allows only small `data:image/(png|webp|jpeg)`
  (rejects SVG/oversize/malformed), magic-byte sniffed and capped.

### Added — Wave 3: sessions & access policy
- **SessionStore** (`stores/sessions.py`, over the existing KV layer; EsKVStore /
  SqlKVStore adapters; persisted so it survives `_wire()` rebuilds and an ephemeral JWT
  secret). Access tokens now carry a `sid` (128-bit) + `tv` (token_version) claim, minted
  at all session-create sites (login / mfa-verify / sso-callback).
- **Enforcement in `require_auth`** (async — not in the sync hot-path `verify()`): reject
  missing / revoked / `tv`-mismatch / past-absolute / past-idle, lazily bumping
  `last_active`; failures return `401 {code: session_invalid|session_expired|reauth_required}`.
  `require_fresh_auth(window)` is a step-up gate. The no-auth no-op path is preserved.
- **Refresh rotation + reuse detection** — a replay of the previous refresh hash is treated
  as theft (revoke + bump `tv` + audit + notify). Routes: `POST /api/auth/refresh`,
  `POST /api/auth/reauth`; own-session `GET /api/sessions`,
  `POST /api/sessions/{sid}/revoke`, `POST /api/sessions/revoke-others`; admin
  `GET /api/admin/sessions`, `POST /api/admin/sessions/{sid}/revoke`. A UI-editable token
  policy (access TTL / idle / absolute / refresh TTL / sudo window + notify toggles) on
  Preferences. Every create/revoke is audited (#2).

### Added / Changed — Wave 4: Settings-centric IA consolidation
- **Two-scope Settings** (Personal Account / Organization) in one left rail with grouped
  headers; Users / Security / SSO and the W2 profile / W3 sessions pages move into Settings
  sub-sections, with RBAC hiding sections the role can't see (allow-all when auth/rbac off).
  No new endpoints — Settings round-trips via the existing `/api/settings`, `/api/branding`,
  `/api/roles` + the W2/W3 routes.
- **Page consolidation** — near-duplicate top-level pages folded into tabbed surfaces and
  the rail grouped into a handful of areas (Overview / Triage / Intelligence / Analytics /
  Admin), honouring the ONE-chat-engine rule. Settings hook ordering kept above the early
  returns (guards against React #310).

### Added — Wave 5: Demo Mode + Experimental Settings
- **Reversible, isolated, $0 Demo Mode** — a first-class tenant `demo.mode`
  (`off` / `seeded` / `live`) on Preferences. A `DemoPullConnector` + `demo_generator`
  (a fixed fictional org, a diurnal-Poisson benign baseline, and seeded MITRE ATT&CK
  storylines) feed synthetic OCSF events through the REAL pipeline, but generated
  workload writes land in a SEPARATE in-memory store with a deterministic mock LLM
  (`pricing_source='zero'`, a plausible synthetic `$`). The real poll path is gated
  so the durable cursor (#4) is
  untouched; cases are run-tagged + `demo`-tagged (seeded IDs are also namespaced). FP
  runs through the real `decide()` against a *sandboxed* AutoClosePolicy copy;
  NEEDS_HUMAN stays open. Routes:
  `POST /api/demo/{enable,incident,reset,disable}`, `GET /api/demo/status`
  (`demo:manage` for mutations). A demo banner + `(simulated)` labels + a write-guard
  keep demo and prod distinct; lifecycle mutations intentionally remain in the real audit.

### Added — Wave 6: per-feed source configuration
- **`IndexPattern` → richer per-feed `Feed`** (same wire key `config['index_patterns']`,
  back-compat: legacy `{pattern, role, auto_correlate}` and bare-string entries still
  validate). Adds an **`ignore`** `IndexRole`; splits the overloaded `auto_correlate` into
  `correlate` + `auto_investigate` with a behaviour-preserving migration; and adds per-feed
  `query` (connector-native, operator-TRUSTED), field-mapping override, `message_field`,
  `severity_floor`, and an optional schedule. `engine/poller.py` keys a **durable cursor
  per `{source.id}:{feed.id}`** so a fast alerts feed and a slow events feed never skip
  (#4); a severity floor demotes auto-forwarding but registers a candidate and **never
  drops events** (#4); `IGNORE` feeds skip ingest and are excluded from the derived
  `data_view_pattern`. `/api/sources` round-trips the config verbatim (no new endpoint).

### Added / Changed — Wave 7: email (Resend + SES + templates) + pervasive customization
- **Resend channel** (`notifications/resend.py`, type `resend`) — an HTTPS-API channel over
  the `_HttpChannel` base (Bearer key, optional idempotency key, client-side rate limit,
  retry only on 429/5xx). **Amazon SES** ships as an email SMTP preset
  (`email-smtp.{region}.amazonaws.com`) that can derive the SMTP password from a raw IAM
  key pair via a stdlib HMAC chain — no new dep, SMTP as the simple default.
- **Customizable email templates** (`notifications/templates.py`) — a ~80-LOC stdlib
  mustache-subset renderer (`{{var}}` auto-escaped via `html.escape`, `{{{var}}}` raw only
  for trusted header HTML, sections, dotted lookup, no eval/getattr) with `header_safe()`
  (CRLF/header-injection guard) and `text_safe()`. 5 preloaded, operator-overridable
  templates (`case.new` / `case.escalation` / `case.resolved` / `digest.daily` / `test`);
  server-side render via `POST /api/notifications/preview`. Deterministic threading headers
  (`Message-Id` / `In-Reply-To` / `References` / `X-TLSOC-*`).
- **Per-user customization** — a `UserPrefsStore` (`stores/user_prefs.py`, over the KV
  layer, keyed by user, `'default'` when auth off; no new index) plus org-level Preferences
  hold **saved views**, per-table column state, **terminology** overrides, and a personal
  light/dark/system theme, resolved through a merged cascade. Routes:
  `GET /api/prefs/effective`, `GET/PUT /api/prefs/{user,org}` (org PUT admin),
  `GET/POST/PUT/DELETE /api/views` (+ `POST /api/views/{id}/clone`),
  `PUT /api/prefs/user/tables/{table_id}`, `GET/PUT /api/terminology` (PUT admin).
- **Command palette, global search, bulk actions, audit viewer** — a Cmd/Ctrl-K palette;
  a cross-entity **global search** (`GET /api/search`); **bulk case actions**
  (`POST /api/cases/bulk`, max 500 ids) that run each id through the EXACT single-case human
  action path (`_perform_case_action`) — RBAC enforced up front, each case audited
  individually, partial-failure tolerant, NEVER `case_manager.decide()`; and an **audit
  viewer** (`GET /api/audit`) over the append-only trail.

### Fixed — Audit & remediation (commits `aae7a76` + `763ded9`)
- **16-agent adversarial audit** (commit `aae7a76`) — a fleet review of the full Round 2
  surface (RBAC gates, the poller cursor, sessions, Demo Mode, email templates, the gauge)
  plus a docs refresh and `docs/research/2026-06-round2/ROUND2_AUDIT.md`. It surfaced real
  bugs → **8 confirmed fixes auto-applied**, mostly missing/incorrect RBAC gates (no-ops in
  the default-OFF profile), a poller cursor edge case, and a RiskGauge rendering bug.
- **HIGH/MEDIUM remediation** (commit `763ded9`, **+22 regression tests**) — the confirmed
  review items: **#4 feed cursor starvation** (a fast feed could starve a slow one — each
  `{source.id}:{feed.id}` advances independently); **demo-chat isolation** (chat in Demo
  Mode stays on the sandboxed in-memory store); **env single-admin token-version lockout**
  (the env-managed admin no longer self-locks on a `tv` bump); **`set_status` → `RESOLVED`
  RBAC** (resolving via `set_status` now requires the same permission as `resolve`); and
  **email hardening** — `text_safe()` on plain-text bodies, `{{{ }}}` raw-output restricted
  to trusted header HTML, and branding-SVG rejection. A **strengthened authZ-coverage CI
  test** now **fails if any non-GET `/api` route lacks an authZ gate**.
- Deferred / low-severity items are tracked in
  `docs/research/2026-06-round2/ROUND2_AUDIT.md` (session-KV optimistic concurrency,
  multi-generation refresh-reuse, an ES-only CONFIG_INDEX nested-type collision, a cosmetic
  deep-link breadcrumb); the best-of-best Tier 2/3 backlog (API keys, dashboard builder,
  scheduled reports, watchlists, SLA timers, a hunting/query builder) is in
  `docs/research/2026-06-round2/ROUND2_BEST_OF_BEST.md`.

### Notes
- Auth remains **DEFAULT OFF**; sessions/account/customization gates no-op when auth is off
  (`'default'` user prefs, allow-all RBAC), preserving the zero-auth back-compat behaviour
  and the offline suite. Enabling it (`TLSOC_AUTH_ENABLED=true`) seeds an
  `Admin` / `Admin@123` super-admin (forced password change on first login).
- **Run the demo locally:** `./scripts/run-demo.sh` (backend on :8088, webui on :5173).

---

## Development snapshot — 2026-06-29 — Agentic SOC overhaul (Waves 1–7)

A seven-wave SOC overhaul: multi-user identity + RBAC, MFA + SSO, a two-axis case
taxonomy + custom case IDs, pluggable notifications, multi-source / cross-source
correlation, playbook automation + threat context, and a consolidated Settings +
UI pass. Every wave was **additive** with **zero new runtime dependencies**
(MFA/TOTP, SSO, and SMTP email all use the Python standard library). The backend
offline suite grew **395 → 649 tests green**; the webui `tsc + vite build` is GREEN
with a dev-only Vitest harness (27 tests). The non-negotiables hold throughout —
in particular **`case_manager.decide()` is byte-identical** (CI-verified): the new
status/disposition taxonomy, notifications, and threshold automation all sit on an
additive layer and run only *after* the deterministic decision. Developed on the
`Testing` branch (commits since `91f8616`).

### Added — Wave 1: identity (multi-user + RBAC)
- **Persisted multi-user store** backed by the existing KV layer (no new index or
  SQL table); a first-run **OOBE** creates the first admin, and when auth is enabled
  on an empty store the suite seeds an `Admin` / `Admin@123` **super_admin** with a
  `must_change_password` flag (forced replacement on first login).
- **Six-role RBAC** (`super_admin` / `soc_manager` / `analyst_tier2` /
  `analyst_tier1` / `responder` / `auditor`) with a permission matrix
  (`app/rbac/policy.py`), `require_permission` / `require_role` FastAPI deps on every
  state-changing route, and React `<Can>` guards filtering nav + actions. Routes:
  `POST /api/setup/init-admin`, `POST /api/auth/change-password`,
  `GET /api/roles`, `GET|POST /api/users`, `PUT|DELETE /api/users/{username}`.

### Added — Wave 2: MFA + SSO
- **MFA (TOTP)** — stdlib RFC-6238 (verified against the official RFC test vectors),
  a browser **inline-SVG QR** enrolment (no QR dependency), single-use recovery
  codes, and a two-phase login (password → `requires_mfa` → verify). Routes:
  `POST /api/auth/mfa/{setup,confirm,verify,disable}`.
- **SSO (OIDC)** — Google / Microsoft / generic providers via **server-side code
  exchange + `userinfo`** (no `id_token`-signature-verify dependency), with
  group→role auto-provisioning. Routes: `GET /api/auth/sso/{providers,authorize,
  callback}`, `POST /api/auth/sso/providers/{id}/secret`.

### Added — Wave 3: case taxonomy + custom case IDs
- **Two-axis taxonomy** — `CaseStatus` extended additively
  (`new` / `investigating` / `escalated` / `on_hold` / `resolved`; `open` /
  `needs_human` / `closed` retained, `needs_human` kept as a deprecated alias) plus
  a new `Disposition` enum (`true_positive` / `false_positive` / `benign` /
  `suspicious` / `duplicate` / `undetermined`). New lifecycle actions
  (`hold` / `resume` / `resolve` / `set_status` / `set_disposition` / `deescalate`)
  on `POST /api/cases/{id}/action` with a transition guard (illegal moves → 400) and
  a status history. **`decide()` is byte-identical** — the taxonomy is layered in
  `apply()` and analyst actions only.
- **Customizable case-ID nomenclature** — `engine/case_id.py` renders a template
  (e.g. `CASE-{year}-{seq:06d}`) backed by an atomic KV sequence, with a live preview
  via `POST /api/settings/case-id/preview`. `Case.case_number` is additive; the
  immutable `case_id` is unchanged.

### Added — Wave 4: notifications
- **Pluggable `NotificationChannel`** abstraction (`app/notifications/`) with
  **email** over stdlib SMTP (**13 provider presets** — gmail / o365 / yahoo / zoho /
  icloud / sendgrid / mailgun / postmark / brevo / sparkpost / … + custom), plus
  **Slack / Microsoft Teams / webhook / PagerDuty / Telegram** channels. Per-condition
  triggers (create / verdict-change / escalate / close) with dedup, per-recipient
  rate-limiting, and digest batching; sends are **fire-and-forget after `apply()` +
  save** (never inside `decide()`) and audited. Channel secrets live in the secret
  tier. Routes: `GET /api/notifications/providers`, `POST /api/notifications/test`,
  `POST /api/notifications/channels/{id}/secret`, `POST /api/cases/{id}/notify`.

### Added — Wave 5: multi-source + cross-source correlation
- **Auto-Correlate toggle** per **source** *and* per **sub-source** (the
  `events` / `alerts` index pattern); disabling it routes that source's clusters to
  candidates instead of auto-forwarding.
- **Opt-in cross-source correlation** (`CrossSourceCorrelationConfig`,
  default OFF) links **RELATED** cases that share an entity (IP / host / user /
  file hash / domain) within a window — surfaced as related cases, **not** a forced
  merge (the 1:1 cluster→case signature/audit invariant is preserved).
- **Per-source field-mapping overrides** + per-connector **contextual setup help**
  (`AuthField.help_link` / `help_code`, rendered as `HelpTip`s) + an
  analyze-a-sample affordance.

### Added — Wave 6: automation + threat context
- **Run-a-playbook** action (`POST /api/cases/{id}/run-playbook`) re-investigates a
  case through the shared pipeline with the chosen playbook **forced as context**
  (recommend-only, #3-safe).
- **Threshold automation** (`engine/threshold_automation.py`, default OFF) matches
  cases *after* the decision and may **tag / recommend / notify / run a playbook /
  request approval** (→ a HITL `Proposal`) — but it **never sets status directly**;
  `NEEDS_HUMAN` never auto-closes.
- **Threat-context panel** (`GET /api/cases/{id}/threat-context`) assembles IOC
  reputation, a **bundled MITRE ATT&CK corpus (697 techniques)**, and related cases,
  **fail-open** per section. A resolved-case → RAG knowledge loop auto-chunks a
  closed case into the corpus so future investigations retrieve prior decisions;
  `POST /api/threat-context/import` ingests threat-intel docs (fenced UNTRUSTED).

### Added / Changed — Wave 7: consolidated Settings + UI
- **Consolidated Settings** — a single surface across **13 sections / 4 nav groups**
  (Data Sources, Models & LLM, Correlation & Cases, Automation, Notifications,
  Security, Knowledge & Threat Context, Enrichment, Appearance, Advanced, plus the
  admin areas). Everything rides `GET/PUT /api/settings` (deep-merge + validate);
  `GET /api/settings/schema` and `GET /api/settings/{section}` support form
  generation.
- **UI cleanup** — RiskGauge redesign (fixes the Active-Risk-Index gauge glitch),
  skeleton/shimmer loading + staggered reveals, 8px-grid alignment, and a WCAG-AA
  contrast pass. The UI stack is Vite + React + **Tailwind + shadcn** (the legacy
  `@elastic/eui` surface was removed).

### Notes
- **Auth is DEFAULT OFF** (`Secrets.auth_enabled`) for back-compat and the offline
  tests. Enable it with `TLSOC_AUTH_ENABLED=true` to get the login screen, the OOBE,
  and the `Admin` / `Admin@123` seed (which must be changed on first login).

---

## Development snapshot — 2026-06-24 — HITL proposal approvals, white-screen fix + error boundary, cost/branding

Backend offline suite **395 tests green** (was 380); webui `npm run build` GREEN +
a new dev-only Vitest harness; no new runtime npm deps. Additive; the 12 non-negotiables
intact — **`case_manager.decide()` is byte-identical (verified in tests)**; suppression
is a pre-LLM cost-gate filter only; human approval is the ONLY write path. Developed on
the `Testing` branch.

### Fixed
- **"Notes & feedback" tab white-screened the whole app** — four `<EuiAvatar color={tint(...)}>`
  passed an `rgba()` string, which EUI 95's EuiAvatar rejects (throws unless a valid hex /
  'plain' / 'subdued'); with no error boundary the throw unmounted the entire tree.
  Removed the `tint()` wrapper on the 4 avatars (EuiBadge tint() usages are fine and kept).
- **Added a top-level React ErrorBoundary** (flyout tab body + app root, resets on
  tab/case/page change) so any future render throw degrades to a callout instead of a
  white screen. (Audit confirmed the other suspected EuiIcon/EuiAvatar "crashes" were
  false alarms — EuiIcon accepts CSS colors, EuiAvatar accepts hex.)

### Added
- **Agent-drafted suppression/asset PROPOSALS with human approval (HITL)** — on FP-confirm/
  close, a code-guarded proposer drafts a *pending* `Proposal` (suppression `field==value`
  only from values literally present in the case's events; hard denylist of over-broad
  selectors; fail-safe so it can never break the close). `GET /api/proposals`, `POST
  /api/proposals/{id}/approve|reject` (approve appends a live `SuppressionRule` via the
  settings write path or a `MemoryEntry`; admin-gated via a `require_admin` seam). Webui
  **Approvals** queue. `SuppressionRule` gained `enabled`/`expires_at`/provenance, honored
  by the cost gate.
- **Deeper Cost & usage breakdown** — sortable detailed ledger (cost/%/tokens/calls/avg
  cost-per-call/cost-per-1K-tokens) across Model/Role/Surface/Top-drivers, composition
  donut with "Other" roll-up, spend-over-time stats, efficiency tiles.
- **Expanded white-label branding** — favicon, secondary accent, login subtitle, footer
  text, support URL, default-dark-mode (validated, additive).

### Deferred (unchanged from prior round; designed in docs/research/CUSTOMIZATION_AND_RBAC.md)
- Full RBAC enforcement (the `require_admin` seam is default-allow today with a clear TODO).
- True cross-source aggregation.

---

## Development snapshot — 2026-06-23 — Deep source customizability, no-IP fix, UI standardization + chat rebuild

Backend offline suite **380 tests green** (was 364); webui `npm run build` GREEN,
no new npm deps. Additive; the spine and the 12 non-negotiables intact (#3 the
close/escalate decision stays deterministic; #1 read-only scoped access; #4 case
idempotency). Developed on the `Testing` branch.

### Fixed
- **No-source-IP alerts were silently dropped** — correlation grouped by a single
  entity and discarded events whose entity field was null, so a source without
  `source.ip` produced **no cases**. Now entity-agnostic: `entity_strategy`
  (per-source or global, default `auto`) falls back **IP→host→user→rule** so a case
  always forms; the entity type used is recorded on the case. Back-compat preserved.
- **Chat layout glitch + wasted space** — the result table detached/clipped and the
  panel left large empty bands (brittle `calc(100vh-160px)` + an unconstrained
  table). Rebuilt as a robust full-height flex layout; result tables now scroll
  within the bubble and **all-empty columns are hidden** (no more wall of `—`).
- Standup render hardening carried forward; invalid icons removed.

### Added
- **Per-source multiple index patterns with roles** — `config.index_patterns:
  [{pattern, role}]`; `alerts`-role patterns auto-investigate every match (SIEM
  alerts), `events`-role correlate then triage. N patterns; back-compat with the
  single `data_view_pattern`. Editable in the source wizard/manager.
- **`source_id`/`source_name` on every case** + a **filter-by-source** facet and
  comprehensive **sort options** on Cases & Automated-scans; a **source selector** in
  Chat (default "All sources"); `POST /chat` gained `source_id` scoping.
- **Per-source field mapping + `message_field` + entity-strategy selector**, and a
  **CA-certificate file picker + drag-and-drop** (PEM) alongside paste.
- **Knowledge & Memory upgrades** — sortable/filterable/density-toggle documents
  table, multi-file batch import with progress, ranked retrieval with relevance
  scores; Memory KPIs, search/category/author/active filters, sort, group-by-category.
- **Read-only Test-connection clarity** — the success callout explains the
  `read_only` mode (cluster-monitor not required).
- **UI standardization** — a design-token layer (`SPACE`/`RADIUS`/`WEIGHT`/
  `MAX_CONTENT_WIDTH`), denser/cleaner primitives, refined Shell nav + global CSS
  (hover elevation, focus rings, scrollbars, GPU-friendly transitions), and a
  redesigned **Notes & feedback** tab + denser in-case **Ask** chat.
- **Research + design docs** — `docs/research/UX_AND_DESIGN.md` and
  `docs/research/CUSTOMIZATION_AND_RBAC.md` (competitor study + an RBAC/user-management
  design and a cross-source-aggregation design, both scoped as the next round).

### Deferred (designed, documented in docs/research/CUSTOMIZATION_AND_RBAC.md)
- **RBAC + user management** (roles admin/analyst/viewer, route-layer capability gate,
  Users admin UI) — a dedicated security-focused follow-up.
- **True cross-source aggregation** (poll/query all configured sources) — today only
  the primary pull source is actively polled; chat source-select is single-source.

---

## Development snapshot — 2026-06-23 — UI polish, filtering, in-case chat, reinvestigate + icon fix

Backend offline suite **364 tests green** (was 349); webui `npm run build` GREEN,
no new npm deps. Additive; the spine and the 12 non-negotiables are intact
(#3 the close/escalate decision stays deterministic; #6 every LLM call through the
one gateway — the chat/reinvestigate model override is a per-call prefs copy).
Developed on the `Testing` branch.

### Fixed
- **Blank EUI icons app-wide** — icons rendered as empty gray squares because EUI
  lazy-`import()`s each glyph and those chunks don't resolve in the nginx bundle.
  Now statically pre-registered via `appendIconComponentCache` (`webui/src/lib/icons.ts`,
  128+ icons, imported first in `main.tsx`). Also fixed an invalid Cost-page icon
  (`appsApp`→`visPie`) and stale icon names elsewhere.
- **Standup never works on a degraded store** — `GET /api/standup` now always
  returns HTTP 200 with a graceful `{degraded, error}` payload instead of 500ing;
  the page renders disabled/degraded/empty states cleanly.

### Added
- **Reinvestigate a case** — `POST /api/cases/{id}/reinvestigate` re-runs the AI
  investigation (pipeline `force=True`), with an optional per-call **model** override;
  surfaced as a model-customizable button in the case flyout.
- **Ask about this case** — an in-flyout chat tab (reusable `<ChatPanel caseId/>`)
  scoped to the open case; `POST /api/chat` gained an optional `model` override.
- **Structured lifecycle actions** — `POST /api/cases/{id}/action` accepts optional
  `resolution`/`assignee`/`priority`/`tags`; the flyout actions now have icons,
  in-product explanations (tooltips), and per-action optional fields.
- **Full filtering** on Cases + Automated-scans (verdict/status/risk-range/rule/
  persona/playbook/assignee/tags/time + search; self-healing facets).
- **Redesigned Chat** — modern message bubbles, polished empty state + composer,
  per-conversation model picker; extracted a reusable `ChatPanel`.
- Shell/nav + global CSS polish (active-nav accent, health pill, hover elevation,
  focus rings, refined scrollbars; `prefers-reduced-motion` respected).

---

## 2026-06-23 — Browse a source's logs + read-only Test-connection & per-source TLS fixes

Backend offline suite **349 tests green** (was 340); webui `npm run build` GREEN,
no new npm deps. Additive; the spine and the 12 non-negotiables are intact.
Developed on the `Testing` branch.

### Added
- **Browse a source's logs** — `GET /api/sources/{id}/logs?limit=&query=&from=&to=`
  (auth-protected). **Pull** sources (Elasticsearch / OpenSearch / Wazuh) run a
  bounded (hard-cap **200**), read-only, field-mapping-aware scoped search honoring
  the source's own `data_view_pattern` / field mapping / TLS; **push** sources return
  the last N events from a new in-memory **live-tail ring buffer** (cap 500/source)
  in `IngestService` (or `501` if the connector does not support browse). Each row is
  `{ ts, source_ip, user, host, rule, severity, message, _raw }` — `_raw` is the full
  log document; **secrets are never returned**. `404` for an unknown source, `502`
  for a read failure.
- **`capabilities: ["browse"]`** on the pull connector manifests, auto-applied to
  every push receiver (`registry._with_browse`), so the UI shows the Logs tab only
  where it is supported.
- **webui — `SourceLogsFlyout`** — a per-source Logs panel (opened by a "Logs"
  button on each source card, gated on the connector's `browse` capability): an
  `EuiBasicTable` (timestamp · source.ip · module/rule · severity · message) with
  expandable rows showing the raw `_source` in an `EuiCodeBlock`, a search box, an
  `EuiSuperDatePicker` time range (default last 15m), and a **10s live-tail
  auto-refresh** toggle. All log content renders as plain text / code blocks
  (UNTRUSTED-safe, non-negotiable #9). `api.sourceLogs` + types added; no new deps.

### Changed / Fixed
- **Test connection now works for read-only API keys.** `ElasticConnector.test_connection()`
  no longer gates on `ping()` (a correctly-scoped read-only key cannot do `HEAD /`).
  It runs the cheap scoped read-only search **first**; HTTP 200 (any/zero hits) →
  `ok:true, mode:"read_only"` with a green *"Read-only access verified — N events
  readable in <pattern>. Cluster-monitor privilege not granted (expected for a
  read-only key)."* `ping()` is now only an extra `cluster_monitor` signal
  (`mode:"full"` when present), never the pass/fail gate; `ok:false` only when the
  scoped read fails (auth `401`/`403` on the index, or network/TLS). `ConnectionTest`
  gained `mode` + `cluster_monitor`; the webui Test-connection result renders the
  read-only / full success callout.
- **Per-source TLS is now honored.** Pull connectors previously used the global ES
  client + field-mapping config only, so a source's `es_verify_certs:false` /
  `es_ca_cert` / `es_url` / `es_api_key` never applied (observed
  `CERTIFICATE_VERIFY_FAILED` despite `es_verify_certs:false`). Now
  `AppState.es_client_for_source()` builds a **per-source ES client** from the
  source's merged config + secrets (dropping any global mgmt key); the primary log
  source and the browse endpoint use it, and owned clients are closed on
  rebuild/shutdown. Sources with no overrides keep using the shared global client
  (no behaviour change).

## Development snapshot — 2026-06-22 — Case explainability, RAG management & visibility, agent memory + dashboards/collaboration

Backend offline suite **340 tests green** (was 310); webui `npm run build` GREEN
(2330 modules), no new npm deps. Additive; the spine and the 12 non-negotiables are
intact. Developed on the `Testing` branch.

### Added
- **RAG ingest + management + visibility ("see the RAG")** — `engine/chunking.py`
  (`chunk_text`, a dependency-free paragraph-pack + overlap chunker); the
  `VectorStore` ABC gained `list_documents()` / `list_chunks()` / `delete_document()`
  / `stats()` (implemented in the InMemory, ES `dense_vector`, and SQL stores) — a
  "document" is the chunks sharing `metadata["document_id"]`, seeds grouped as
  `seed:<source>`. `RagService` gained `import_document(title, text, *, source, tags)`,
  `list_documents()`, `get_document(id)`, `delete_document(id, *, force)`,
  `rag_stats()`; the built-in seed sources (`runbook` / `mitre` / `suppression` /
  `resolved_case`) are **guarded against deletion unless `force=true`**. New routes:
  `GET /api/rag/stats`, `GET /api/rag/documents`, `GET /api/rag/documents/{id}`,
  `POST /api/rag/import`, `DELETE /api/rag/documents/{id}?force=`, and
  `GET /api/rag/search?q=&top_k=` (run a live retrieval to SEE what RAG returns).
  Tests: `test_rag_management.py` (11).
- **Agent memory (Claude.ai-style durable operator facts)** — `stores/memory.py`
  `MemoryStore`, backed by the existing **KVStore** (no new index or migration: ES
  via a new `EsKVStore` adapter on the config doc, SQL via `SqlKVStore`); a
  `MemoryEntry` model (`id`, `text`, `category`, `tags`, `source` (`human`|`agent`),
  `author`, `created_at`, `updated_at`, `active`). Memory is auto-injected into BOTH
  automated investigations and chat as a DISTINCT **`<<<MEMORY>>>` TRUSTED block**
  (separate from the fenced UNTRUSTED evidence), with the precedence
  policy > base > playbook > MEMORY > untrusted; `prompts.render_memory()` + `fence()`
  neutralise forged `<<<MEMORY>>>` markers. **Memory NEVER overrides the deterministic
  CaseManager** — it only informs the LLM. Editing is EXPLICIT: REST
  (`GET/POST/PUT/DELETE /api/memory`, `source=human`) or conversationally in chat
  ("remember:" / "forget", `source=agent`, user-directed text only, audited). The
  chat JSON contract gained `memory_action` (executed deterministically + audited)
  and `memory_suggestion` (returned for UI confirm, never auto-saved). Tests:
  `test_memory.py` (14).
- **Case explainability** — the investigator now emits a **CONTEXT audit record**
  (new `ActionType.CONTEXT`) summarising the persona / playbook / memory / knowledge
  (RAG snippets) / enrichment it was given, and the VERDICT record carries a reasoning
  excerpt. New `GET /api/cases/{id}/rationale` assembles a pure, defensive "why"
  object: verdict / confidence / status / decision_by, persona, playbook (+ reason),
  `memory_used[]`, `knowledge[]` (RAG/runbook source + snippet), enrichment,
  `tools[]` (the commands / ES queries the agent ran), reasoning, the **DETERMINISTIC
  `decision_rationale`** (the close/escalate rationale), `mitre[]`, and `evidence[]`.
  Tests: `test_explainability.py` (5).
- **webui — Knowledge & Memory pages + the case "Why" tab** —
  - **Knowledge page** (`components/Knowledge/KnowledgePage.tsx`): RAG corpus stats
    header; import (paste textarea + `.txt`/`.md`/`.json`/`.csv` file upload read
    client-side); a documents table + chunk drill-in flyout; guarded force-delete;
    and a "Try a retrieval" search showing exactly what RAG returns. New **Platform**
    nav entry.
  - **Memory page** (`components/Memory/MemoryPage.tsx`): add / inline-edit / delete /
    active-toggle durable facts; human-vs-agent source badges; an explainer that you
    can also say "remember:" / "forget" in Chat. New **Platform** nav entry.
  - **Case "Why" tab** (`CaseDetailFlyout.tsx`): consumes `/cases/{id}/rationale` —
    the deterministic decision (prominent), agent reasoning, knowledge used (RAG /
    runbook snippets with provenance), the exact commands / queries the agent ran,
    operator memory applied, enrichment, playbook, and MITRE; plus trace-tab polish.
  - **Chat memory UI** (`ChatPage.tsx`): a calm memory-action confirmation echo + a
    dismissible "remember this?" suggestion that calls `POST /api/memory`, with a
    per-message double-save guard.

### Changed
- **Dashboards** — the Metrics page gained a "Knowledge base & memory" section (RAG
  docs/chunks, embedding model + dim, memory facts/active, corpus-by-source,
  memory-by-author); the Overview gained compact RAG/memory nav tiles. Loading is
  non-fatal.
- **Cases list collaboration** (`CasesPage.tsx`) — a sortable assignee column, tags +
  comment-count badges, and collaboration / assignee filters.
- All attacker-influenceable text (RAG chunks, memory text, tool queries, tags, chat
  suggestions) renders as plain text / `EuiCodeBlock` — never
  `dangerouslySetInnerHTML` (non-negotiable #9 upheld). A review pass fixed one
  invalid EUI icon.

## Development snapshot — 2026-06-22 — Wave 3: metrics, feedback loop, collaboration, white-label UI + CI

Backend offline suite **310 tests green**; webui builds clean. Additive; spine
untouched. Developed on the `Testing` branch.

### Added
- **Analytics / metrics dashboard** — `engine/metrics.compute_metrics` (verdict &
  status mix, persona/playbook usage, avg risk, coarse MTTR, per-day trend) +
  `GET /api/metrics` (merges the cost ledger), surfaced as a new **Metrics** page.
- **AI-decision feedback / grading loop** — `Case.feedback` (append-only),
  `POST /api/cases/{id}/feedback`, `GET /api/feedback/stats` (agreement rate, grade
  averages, outcome mix, time saved). UI: a grading widget in the case flyout +
  a feedback-quality panel on the Metrics page. Measures triage quality / builds
  an eval corpus.
- **Case collaboration** — `Case.tags/comments/assignee`; `POST /api/cases/{id}/
  {comment,tags,assign}`; flyout UI (comments thread, tag editor, assignee) + tag
  chips/filter on the Cases list.
- **Org branding / white-label** — `BrandingConfig` (org/product name, logo upload
  as a validated base64 data URL, primary+secondary accent, theme) on Preferences;
  public `GET /api/branding` + protected `PUT`. UI: a runtime-themeable design
  system (accent via CSS vars), a Branding settings panel with live preview, and a
  branded shell + login screen.
- **Case export** — `GET /api/cases/{id}/export?format=json|md` + a flyout export
  menu (no-dep Blob download).
- **Case hover preview** — a rich, debounced, keyboard-accessible hover card on the
  Cases list / Scans board / Overview rows (verdict, risk gauge, entity, persona,
  playbook, evidence, MITRE, age).
- **CI/CD** — `.github/workflows/ci.yml` gates every PR on the offline backend
  suite (incl. the auth route-coverage test) + the webui build, with an aggregate
  `CI passed` check to require in branch protection (see CONTRIBUTING.md).

### Changed
- Web UI visual overhaul: skeleton loaders, `PageHeader`, KPI deltas, flat nested
  cards, inline-markdown chat, hero numbers, copy/print, capped badge rows, page
  fade-ins, `prefers-reduced-motion` support. Fixed the dead Scans card click and
  the Cases stat-tile/total mismatch.

## Development snapshot — 2026-06-21 — Wave 2: Markdown playbooks + optional auth

Backend offline suite **300 tests green**; webui builds clean. Additive; the spine
(typed OCSF, StateStore, one LLM gateway, durable cursor) is untouched.

### Added
- **Markdown playbook engine** (`backend/app/playbooks/` + `backend/playbooks/*.md`):
  operator-authored phased procedures with strict-validated YAML front-matter
  (`PlaybookManifest`), a deterministic, explainable `PlaybookRegistry.select`
  (rule_ids / entity_types / min_event_count are hard criteria; mitre/tags are
  advisory — clusters carry no MITRE pre-investigation), atomic hot-reload, and the
  matched playbook injected as a DISTINCT `<<<PLAYBOOK>>>` TRUSTED block separate
  from the fenced UNTRUSTED evidence (+ a precedence line). It can only RECOMMEND.
  3 seed playbooks (brute-force login, suspicious outbound, reported phishing).
  Endpoints: `GET /api/playbooks`, `POST /api/playbooks/reload`,
  `GET /api/playbooks/selection/{case_id}`. `Case.playbook_id` + audit record the
  selection/fallback. A playbook's `rag_queries` augment retrieval (bounded by top_k).
- **Optional auth (default OFF — the no-auth "old version" remains the default and
  fully available)**: stdlib-only `app/auth/` (PBKDF2 password hashing + HS256 JWT)
  + `app/middleware/` (security headers / CSRF / Redis-free rate limit); a
  router-level `require_auth` gate that is a strict no-op when disabled, with a tiny
  `PUBLIC_API_PATHS` allowlist; `/api/auth/{login,me,logout}`; and a CI
  route-coverage test that fails if any `/api` route bypasses auth.
- webui: an optional login gate (no-op when auth is off) + a read-only
  **Playbooks & Agents** catalog surface.

### Changed
- **Case Manager → operator-configurable `AutoClosePolicy`** (`engine/case_manager.decide`
  is now a pure fn over `(verdict, confidence, risk_score, policy)`): per-verdict-class
  enable / min-confidence / max-risk / objection-window. FALSE_POSITIVE auto-closes
  above a bar by default; **TRUE_POSITIVE auto-close is an explicit opt-in (off by
  default)**; **NEEDS_HUMAN never auto-closes (code-enforced)**. The deprecated
  `fp_auto_close` is migrated into `auto_close.false_positive` for stored configs.
  (This generalises the old "a TP is never auto-closed" invariant into a tunable,
  code-enforced policy — see CLAUDE.md non-negotiable #3.)
- Runbooks are now the RAG **knowledge** corpus only; per-cluster procedure
  injection is owned by the new playbook system.

## Development snapshot — 2026-06-21 — Vigil-inspired overhaul (Wave 1) + plugin archived

A deep end-to-end study of the open-source **Vigil** AI-SOC (10 Opus research
agents; see `docs/VIGIL_STUDY.md`) drove an additive overhaul that keeps our
spine (typed OCSF, `StateStore`, the single LLM gateway, deterministic case
manager) fully intact. Backend offline suite: **244 tests green**; webui builds
clean (`tsc` + Vite).

### Added
- **Multi-agent roster** (`backend/app/agents/personas.py`): a declarative
  `AgentPersona` registry (identity / web-app / network-recon / malware /
  threat-intel + generalist) over the ONE investigator. The cluster is routed to a
  specialist deterministically; the persona specialises the system prompt and is
  recorded on the case + audit. `GET /api/personas`. Surfaced as a badge on the
  case-detail flyout.
- **Plain-text runbooks** (`backend/app/runbooks/*.md` + `engine/runbooks.py`):
  Markdown playbooks with frontmatter, selected per cluster and injected as TRUSTED
  guidance into the investigator, and indexed into the RAG corpus. `GET /api/runbooks`.
- **Hybrid RAG retrieval** (`tools/rag.py`): drawer-floor-first vector search +
  dependency-free BM25 re-ranking — recovers exact IOC/rule tokens that embed as
  noise. Toggle `rag.hybrid` (default on).
- **Tool safety tiers** (`constants.ToolTier` + `tools/base.py`): safe / managed /
  requires_approval / forbidden capability firewall; the investigator gates
  non-safe tools (proposes them for human approval, never auto-executes).
- **Cost provenance** (`llm/pricing.py`): `pricing_source` (exact / heuristic /
  zero / default) + a tier-prefix price heuristic, threaded onto every `UsageDoc`.

### Changed
- **Hardened untrusted-data fencing** (`agents/prompts.py` `fence()`): neutralises
  forged close-markers and carries `source=`/`tool=` provenance (non-negotiable #9).
- **Archived the legacy Kibana plugin** → `archive/kibana-plugin/` (history
  preserved). The standalone webui is now the sole supported surface.

## [2.0.0] — 2026-06-21 — Vendor-agnostic, self-hosted agentic SOC

The project transitions from an ELK/Kibana-coupled triage suite into an
**open-source, self-hosted, vendor-agnostic agentic SOC**. It now ingests from any
SIEM/EDR/XDR, normalises everything to OCSF, and ships its own standalone web UI —
the Kibana plugin becomes legacy/optional. Backend offline suite: **221 tests
green**; standalone web UI builds clean (`tsc` + Vite).

### Added

- **OCSF canonical schema** (`backend/app/ocsf/`). Every record, whatever its
  origin, is normalised to OCSF (with an ECS→OCSF mapping) before the engine
  reasons over it.
- **Connector SPI + registry** (`backend/app/connectors/`). A `PullConnector` /
  `PushReceiver` SPI, a process-wide registry, and a `tlsoc.connectors`
  entry-point group so out-of-tree connectors install via `pip` and appear in the
  wizard with zero core change.
- **PULL connectors — Elasticsearch, OpenSearch, Wazuh.** Poll an ES-API-compatible
  search API on a durable cursor (Wazuh reads the OpenSearch-based Wazuh indexer);
  per-source field mapping is set in the wizard.
- **16 PUSH / queue / object-store receivers + push runtime.** webhook, Splunk-HEC,
  syslog, Kafka, AWS SQS, AWS Kinesis, Azure Event Hub, GCP Pub/Sub, RabbitMQ,
  NATS, MQTT, Redis Streams, S3, GCS, Azure Blob, file. Formats parsed:
  JSON / NDJSON / CEF / LEEF / GELF / syslog / kv; optional client libs imported
  lazily (no new hard dependency). HTTP push lands via `POST /api/ingest/{source_id}`;
  syslog/queue/object-store receivers run as background receivers; all flow into the
  same `correlate → risk → cost-gate → LLM → case` pipeline the poller feeds.
- **Per-source secrets.** `POST /api/sources/{id}/secrets` stores secret field
  values in the in-memory secret tier (never persisted); only the field NAMES are
  recorded on the source.
- **Multi-source wizard backend.** `GET /api/connectors` (+ `/{source_type}`) lists
  every connector and its auth/config field schema; `GET|POST|DELETE /api/sources`
  and `POST /api/connectors/test` add, update, remove, mark-primary, and test
  sources.
- **SQL StateStore** (`backend/app/stores/sql/`). `STATE_BACKEND` selects where the
  app's OWN state (cases/audit/usage/config/cursor/RAG) lives: `elasticsearch`
  (default), `postgres` (asyncpg + pgvector), or `sqlite`. With postgres/sqlite, no
  Elasticsearch is required at all.
- **Standalone web UI + first-run wizard** (`webui/`, Vite + React +
  `@elastic/eui`). The new primary front door: a self-hosted SPA talking to the
  backend directly over `/api`, with a multi-step setup wizard (connector picker +
  dynamic per-connector form + connection test, LLM providers + per-role models,
  enrichment/detection defaults), a sources manager, and full Preferences editing.
- **Deploy artifacts.** `deploy/docker-compose.agnostic.yml` — a self-contained
  stack (Postgres+pgvector + Redis + backend + web UI; open http://localhost:8080,
  add the SIEM in the wizard) — plus a web UI container image (`webui/Dockerfile`).

### Changed

- **Kibana plugin is now legacy/optional.** The standalone `webui/` replaces it as
  the primary UI; the plugin and the legacy `deploy/docker-compose.tlsoc.yml`
  (merge-into-ELK) path remain for existing ELK deployments.

## Development snapshot — pre-standardized work-order cycle

Work-order cycle (live status in [`ROADMAP.md`](ROADMAP.md); session notes in
[`Journal.md`](Journal.md)). 8.19.12 zip rebuilt + verified; backend
`pytest -q` = 124 passed; plugin `tsc` clean. (Offline-verified only — there is no
live-stack validation this cycle.)

### Case detail flyout + unified cards + Settings nav (done)
- **Click-to-open now opens a right-side flyout** (`case_detail_flyout.tsx`) over any
  surface — no more scrolling to a detail panel at the bottom. The flyout has a header
  (entity + verdict/status/risk/confidence), tabs (Overview · Agent trace · History ·
  Ask) and a sticky footer with the contextual lifecycle actions + Re-investigate.
- **One unified case card** (`case_card.tsx`) and **one grid** (`case_grid.tsx`) now back
  Investigate, Automated Scans, and the Board: a severity-banded accent, a prominent
  (restrained) risk number, verdict/status chips, hover + selected states.
- **Grid controls:** a KPI strip, a sort control (risk/date), a filter popover
  (status · risk band · verdict) with removable active-filter chips, and an auto-filling
  responsive grid that fills the width. Shared case logic lives in `lib/cases.ts`.
- **Settings** now uses a **left section navigation** (all sub-sections listed on the
  left, the selected section on the right) instead of an accordion stack — every field
  preserved.
- **Full-width layout** (`restrictWidth={false}`) across the app to use the previously
  wasted horizontal space; a `casesVersion` signal keeps the grids in sync after a
  lifecycle change in the flyout. Removed the superseded inline `case_detail.tsx`.

### UI redesign — shared design system + every surface (done)
- **New shared design system.** `public/lib/format.ts` (date/money/number/percent
  formatters + `humanizeToken`) and `public/components/ui.tsx` (the single
  `COLORS` palette + `tint()`; `verdict/status/risk` colour helpers; reusable
  `SectionHeader`, `StatTile`, `EmptyState`, and `RiskBadge`/`VerdictBadge`/
  `StatusBadge`/`ConfidenceBadge`); plus layout utilities in `public/index.scss`
  (`tlsocIconChip`, `tlsocStatTile`, `tlsocCard`, `tlsocBoard__*`). No new deps.
- **Case Board** now usable: a **visible drag handle** AND a per-card actions menu
  (Open / Close / Escalate / Reopen) — both routed through the same confirm flow —
  fix the "can't move the cards" problem; columns sit in a horizontal scroll lane
  with coloured headers; cards carry a verdict/status accent + shared badges.
- **Investigate ("Security Investigation")** rebuilt to a supplied reference design:
  an IP/user/host search bar (`EuiFieldSearch`), an **Active Cases** 3-column card
  grid (ENTITY/RISK/RULES/CREATED with a prominent colour-coded risk number and a
  status pill), Refresh + a functional **Filters** popover, and a tall "Select a case
  to begin Agentic Triage" prompt that swaps to the case detail + follow-up chat on
  selection. A subtle global footer was added to the app shell. Uses the previously
  wasted horizontal/vertical space.
- **Automated Scans** rebuilt from a plain table into a KPI strip + a responsive
  card grid (entity icon, shared verdict/status/risk/confidence badges, formatted
  timestamps, Open / Reproduce / Why-this-fired) with a proper empty state.
- **Cost & Tokens** rebuilt into KPI tiles + weighted breakdown cards (proportional
  bars), a tidy dependency-free cost-over-time list, and a resilient top-cost-driver
  table.
- **Settings** visually refreshed (section header, accented section icons,
  `EuiHealth` credential status) with **every field and handler unchanged**.
- **App shell** — page-header description, per-tab icons + clearer nomenclature
  (Chat / Investigate / Case Board / Automated Scans / Standup / Cost & Tokens /
  Settings), wider layout. **Standup / Investigate / Case detail / Verdict card**
  adopt the shared badges + headers for a consistent console.
- Behaviour, data contracts, and the backend↔plugin API are unchanged — this is a
  presentation-only pass over the existing surfaces.

### Cycle 2 — bug fixes (done)
- **BUG-1 — chat does a real 2-turn analysis.** Turn 1 only chooses the query
  (before any rows exist); after the `es_query` runs, the engine re-prompts over a
  **compact, fenced-UNTRUSTED aggregate** of the results (top facets + time span +
  a few sample rows, never the raw dump) so chat shows analysis, not just a
  "fetching logs" preamble + table. Degrades to the turn-1 answer + row-count
  summary on any model error; both turns are metered (`agents/chat.py`,
  `prompts.CHAT_SYSTEM`).
- **BUG-2 — investigate no longer 400s on a fixed `now-24h` window.** New
  `Preferences.investigate_lookback` + per-request `InvestigateRequest.lookback` +
  an auto-widen ladder (configured → `now-7d` → `now-30d` → `now-365d`); the
  frontend renders a **neutral empty-state** ("No events found …") instead of a
  red error.
- **BUG-3 — the Standup tab no longer blanks.** `aggregate.cases` is now an object
  (`{ opened, by_status, by_verdict }`); the FE renders the opened tile +
  by-verdict / by-status tables, wrapped in an **error boundary**.
- **BUG-4 — header chat button contrast.** The global chat button is a native
  `EuiHeaderSectionItemButton` (correct light/dark contrast).
- **BUG-5 — correlation over a sliding look-back window.** Correlation now runs
  over the widest configured rule window (plus a margin, never less than a poll
  interval), not just the incremental poll batch, so a real-time burst spread
  across more than one poll interval still reaches its threshold
  (`engine/poller.py`).
- **IMPROVEMENT — manual-investigation provenance.** Manual investigations get a
  synthesized `TriggerReason` ("Why this fired"), a preserved `origin_surface`, and
  a normalized `reproduce_query`.

### Cycle 3 — features (done)
- **C3-1 — config-driven rule catalog.** `Preferences.rule_catalog` of
  `RuleDefinition { name, enabled, match{field,op,value}, correlation,
  model_override, priority }`; seeds the 13 real `event.module` rules + 5
  ModSec sub-rules (`modsec_xss`/`sqli`/`lfi`/`rce`/`scanner` by `rule.id` prefix,
  lower priority) into `tlsoc-agent-config` on first run. **Version-guarded** —
  never clobbers operator edits. Editable in Settings; this is how XSS-specific
  triggering is enabled.
- **C3-2 — Board tab.** A drag-and-drop Kanban of cases
  (Open · Needs human (escalated) · Closed); a drag maps to `close` / `reopen` /
  `escalate`.
- **C3-3 — agent trace.** `GET /api/cases/{id}/trace` + an "Agent trace" timeline
  on the case detail (router / investigator / tool-calls / verdict / formatter /
  case-manager, projected from `tlsoc-agent-audit`). `prefs.trace.include_prompts`
  gates whether prompt excerpts are returned.
- **C3-4 — re-investigate a stored case.** `POST /api/cases/{id}/investigate` + an
  Investigate button on stored cases; re-runs the agent in place (`force=True`),
  preserving provenance.
- **C3-5 — resolved-case RAG baseline.** Closing / confirm-FP indexes the case
  (entity + rules + verdict + risk + analyst note + trigger reason) into the
  resolved-case RAG store; the close modal has a note textarea; future
  investigations see a "Prior analyst decisions (baseline)" block. Gated by
  `rag.enabled` + `rag.use_resolved_cases`; fail-safe.
- **C3-6 — expanded model catalog + per-rule models.** Added OpenAI
  `gpt-4.1` / `gpt-4.1-mini` / `gpt-4-turbo` / `gpt-4` / `o4-mini` / `gpt-5` /
  `gpt-5-mini` to `pricing.py` (operator-verifiable approximate prices) + per-model
  param quirks (`gpt-5`/o-series omit `temperature`, use `max_completion_tokens`) +
  per-rule model overrides (`Preferences.rule_model_override`; `model_for_rule`
  precedence: `RuleDefinition.model_override` → `rule_model_override` → per-role)
  with a Settings table.
- **C3-7 — merged case history timeline.** The case history is now a merged,
  de-duplicated `EuiCommentList` timeline.

### Added (prior cycle — done)
- **Feature 1 — Global header chat button + context-aware flyout.** `plugin.ts`
  registers `core.chrome.navControls.registerRight`; `global_chat_control` +
  `global_chat_flyout` reuse the Chat engine; `lib/screen_context.ts` snapshots
  app/data-view/time-range/query/selection at send time; backend `ChatContext` /
  `ChatRequest.context`, fenced as UNTRUSTED and used only as es_query defaults.
- **Feature 2 — Per-log "AI overview".** Discover doc-viewer tab ("TLSOC AI
  Overview", guarded `unifiedDocViewer` registration) + in-app per-row overview
  button; backend `POST /api/overview` single-event agent on the cheap
  `overview_model`, metered through the gateway, reusing IP enrichment.
- **Feature 3 — "Why was this triggered".** `TriggerReason` (deterministic matched
  window + human sentence) carried onto every case and rendered in scans + case
  detail; case index-template priority raised to 600.
- **Feature 4 — Comprehensive settings + per-task model selection.** `settings.tsx`
  renders EVERY `Preferences` field; per-role model pickers from `GET /api/models`.
- **RAG (P1).** `use_resolved_cases` retrievable memory; ES `dense_vector` kNN
  store behind the `VectorStore` ABC; mixed-embedding-space guard (clear+reseed,
  no truncation); min-cosine threshold; richer query; chat grounded in RAG.

### Deferred
- **Feature 5 — wizard rewrite.** The original 4-step wizard is functional; the
  enhancement (dataViews create, auto-suggest, per-role models) is best validated
  against a live 8.19 Kibana. Tracked in ROADMAP.

### Changed (done this cycle)
- **P0 — Case detail + lifecycle in the UI.** Selected case lifted into app
  state; case-detail rehydrates via `GET /api/cases/{id}`; table rows open the
  stored case (no re-investigate); `VerdictCard` lifecycle controls →
  `POST /api/cases/{id}/action`.
- **P1 — Case/verdict stability + provenance.** Don't re-run the LLM pipeline on
  an already-investigated open case every attach; preserve original surface;
  keep verdict history.
- **P2 — Risk/verdict correctness.** CIDR asset tagging; velocity edge case;
  enforce `caps.timeout_seconds` in the investigator loop; normalize
  `reproduce_query` syntax.

## [1.0.0] — 2026-06-16

Phase-1 POC of the agentic SOC triage suite — a read-only consumer alongside the
TrustLab / IIT Bombay ELK pipeline.

### Added
- **Backend (FastAPI + LangGraph) — the full agentic spine.** Durable-cursor
  polling → deterministic correlation → deterministic risk scoring → cost gate →
  cheap router → strong investigator (ReAct) → formatter → deterministic Case
  Manager (close/escalate; a TRUE_POSITIVE is never auto-closed). Tools:
  `es_query` (read-only logs), `enrich` (Redis-cached AbuseIPDB/VirusTotal),
  `rag_retrieve`. One LLM gateway with a usage/cost ledger for every call.
- **Two-scoped-key Elasticsearch model.** Physically separate read-only
  (`all-logs-*`) and management (`tlsoc-agent-*`) clients; never `kibana_system`
  or the superuser at runtime (`es/client.py`).
- **The suite's own indices:** `tlsoc-agent-{cases,audit,usage}-*` plus the
  single-doc `tlsoc-agent-config` and `tlsoc-agent-cursor`.
- **Append-only audit trail** and **prompt-injection fencing seam** (all
  log-derived values wrapped as UNTRUSTED data).
- **Kibana plugin (React + EUI)** — five surfaces (Chat, Investigate/Alerts,
  Automated Scans, Daily Standup, Cost) plus Settings/Wizard; a thin viewer that
  talks to the backend only through the Kibana server-side proxy `/api/tlsoc/*`.
- **Plugin artifact for Kibana 8.12.2** (`plugin/dist/tlsocAgenticTriage-8.12.2.zip`)
  and bundled saved-object dashboards (Audit + Cost & Tokens).
- **Deploy assets** — `deploy/docker-compose.tlsoc.yml`, index-template mappings,
  dashboards; `.env.example`.
- **Offline test suite** (fake ES + mock LLM) — 49 backend tests green.

### Security
- Applied a security/correctness review pass over the backend (commit
  `942bc49`): scoped-key separation, fail-to-human on every error path, and the
  prompt-injection fencing seam.

## [Plugin build 8.19.12] — 2026-06-16

- **Built the plugin for Kibana 8.19.12** from the single source tree
  (`plugin/dist/tlsocAgenticTriage-8.19.12.zip`), keeping the 8.12.2 artifact.
  Portability via `@kbn/*` import aliases + `--kibana-version` stamping; legacy
  `kibana.json` manifest; Node 22.22.0, no bazel. No backend or contract change
  between versions (`COMPATIBILITY.md`).

## [Docs] — 2026-06-16

- **Exhaustive build/deploy/usage/troubleshooting guides** (commit `585647b`):
  `plugin/BUILD.md`, `DEPLOY.md`, `docs/USAGE.md`, `docs/TROUBLESHOOTING.md`,
  `COMPATIBILITY.md`.
- **Coordination & context docs** (commit `a9db0af`): `CLAUDE.md` (master
  context), `Journal.md` (work diary), `ROADMAP.md` (live work tracking),
  `docs/ENVIRONMENT.md` (the two environments).
