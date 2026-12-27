# UIX research: standardisation, loading language, log sources and logos (Round 21)

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Researcher id: UIX. Tree: the Round 21 worktree of `Testing` at `dfbcd6bf` (0.2.1 re-dated). Read-only.
User ask covered here: "UI UX standardization and more aesthetic, clean and appealing to the eye as
usual please. More log sources and logos. Loading animations better and cleaner."

## 0. Summary

1. The mechanical Console grammar is nearly done. The guard allow files hold only 12 known
   violations (2 tracked capitals, 5 arbitrary text sizes, 4 direct date formats, 1 spinning
   refresh). What still makes the Console look uneven is grammar the guard cannot see: three ways to
   show a case fact (coloured word, bordered chip, outline chip) side by side in one row, a few
   pages still built from bordered cards instead of panels (Hunts, parts of Logs, Sources page,
   Personas), three date formats and two zone spellings on neighbouring pages, and header actions
   that differ page to page.
2. Loading is the most visible problem and the cheapest big win. Under a throttled network every
   page shows a chain of two or three different loaders in different places (route ring in the
   page centre, then a second page-level ring inside the page, then panel rings), up to 11 animated
   elements at once (Overview: 4 rings plus 7 pulsing numerals), the word "Loading" up to 9 times
   on one screen, a static skeleton whose geometry does not match the page (the route skeleton
   still draws the pre-Round-14 eyebrow, title, description and bottom tiles), four rotation
   periods (1.0, 1.2, 1.35, 1.6 s) and four spinner shapes (the ring, lucide `Loader2`, the spinning
   refresh glyph, pulsing bars). Runbooks moves by CLS 0.103 when its data lands (above the 0.1
   "poor" line). Twelve pages render a second `layout="page"` ring inside themselves. A unified
   language (one delayed ring per view, static frames that match the final layout, one label per
   region, no chained page loaders, one period) fits inside the entry budget because most of it is
   CSS plus a rewrite of the existing `LoadingShape` geometry.
3. Sources: 19 built-in connector types (Elasticsearch, OpenSearch, Wazuh pull; 16 push receivers)
   and 11 reserved `SourceType` values; 31 `SourceMark` glyphs. The Add a source catalogue lists
   transports only, so a person searching "Palo Alto", "Fortinet", "CrowdStrike", "Okta" or
   "CloudTrail" finds nothing. The receivers already parse CEF, LEEF, key=value, syslog, JSON,
   NDJSON and GELF, and the OCSF mapping already takes per-source field mappings and a severity
   ceiling, so about a dozen vendor presets can ship as write-time seeds over existing receivers
   with no storage change. A second wave needs four small receiver capabilities (a records
   envelope unwrap for CloudTrail and Azure diagnostic or Defender streams, a delimited-with-header
   parser for VPC Flow Logs, a CrowdStrike FDR queue message adapter, the Okta event hook
   verification handshake). New pull connectors (Splunk, Sentinel, CrowdStrike, Okta System Log)
   are a separate, larger track and should wait until OpenSearch and Wazuh, which the catalogue
   itself marks "Not read by this backend yet", are read.
4. Logos: the design-system rule says marks are "original, not copied vendor logos", but several of
   the current marks evoke the vendor's own logo closely enough to be a trademark risk: the Sentinel
   mark is a perspective four-pane window (the Microsoft Windows logo silhouette), the Kafka mark is
   a node graph very like the Apache Kafka logo, the Defender mark is a split shield, Wazuh and
   SentinelOne marks embed letterforms, Splunk uses chevrons, CrowdStrike a bird. Microsoft's
   guidelines say "Don't use Microsoft's logos, icons, or designs, in any manner" and the ASF says
   trademark law "does not allow you to apply any confusingly similar derivative logo to software".
   Proposal: a written logo policy (vendor names in text only, nominative; marks describe the
   category, never the vendor), redraw 10 vendor-evocative marks, add 10 category marks for the
   presets, and an optional operator-supplied source icon for people who want their own logos in
   their own deployment.
5. Ten work packages are proposed (Section 5), loading first.

## 1. Method and state changes

- Pages walked: 33 routes (every registry page plus Settings Health, Users and Roles sections and
  the Help Center hub) in light and dark at 1440x900, and 14 routes in light and dark at 390x844,
  deviceScaleFactor 2, reduced motion on, after closing What's new. Each capture also ran a DOM
  audit (h1 geometry, panels, KPI strips, tables, bordered boxes, radii, shadows, text sizes, icon
  sizes, button heights, tracked capitals, empty states, loaders, horizontal overflow).
- Theme: the shared account's stored `theme_mode` is `system` and the organisation default is
  dark, so light was produced by rewriting the `GET /api/prefs/effective` response in the browser
  only. Nothing was written to the account.
- Loading: 16 pages recorded as frame sequences (60 ms to 5 s) with every `/api` request delayed
  1.4 s and the route's page module delayed 0.7 s, starting from a settled Inbox, with a layout
  shift observer and per-frame counts of loaders. The running Console is the Vite dev server, so the
  route-chunk wait is longer than a production build; the shape of the sequence, not its absolute
  time, is the finding.
- Add a source: the Demo hides "Add source", so for the catalogue pictures the browser was told the
  Demo was off and the sources were not Demo sources (response rewriting in the page). The flow was
  opened and closed without saving.
- State changes on the shared Demo: about 30 sign-ins (one per browser context, each writes a
  session and the "Signed in" and "Session started" audit rows) and the coalesced view rows the
  pages write themselves (Audit log viewed, Team activity viewed, case events viewed). No settings,
  sources, cases, runbooks or preferences were changed.
- Screenshots: a raw walk at DPR 2 (`walk/`), half-size views, contact sheets (`light-1..6`,
  `dark-1..2`, `phone-1..2`), loading frames with a loading report, one filmstrip per page with
  `combo-1` and `combo-2`, and the sources set (catalogue, connect steps, source page, the mark
  sheet). They and the walk, loading, picker and mark scripts stayed in the research area; the
  mark sheet is kept as [img/uix-source-marks-sheet.png](img/uix-source-marks-sheet.png).

## 2. Visual walk: inconsistencies ranked by visibility

Rules cited from `docs/development/ui-standard.md` (UIS) and `docs/development/design-system.md`
(DS). "Seen on" names the screenshot stem of the walk.

| # | Finding | Seen on | Rule | Fix direction |
|---|---|---|---|---|
| V1 | Loading: chained loaders, many simultaneous marks, text-only "Loading", skeleton that does not match the page (detail in Section 3). | every page, `filmstrips/*` | UIS Motion and loading ("one named ... ring", "never several competing ... animations", "states keep the geometry") | WP-U1 |
| V2 | Three grammars for one kind of fact in the same row. Cases list: severity is a coloured word with a glyph, status a neutral word with a glyph, outcome a bordered chip ("Undetermined", "Auto-closed", red "True positive"). Standup and Case Manager header add an outline "Risk 26" chip (amber square or blue circle) beside word-style severity and status; Case Manager's header shows "Critical severity" as an outline chip but "Investigating" as a word. | `cases-*`, `standup-*`, `case_manager-*` | DS "CaseStatus: glyph and sentence-case words, no chip"; UIS "colour supplements a label" | WP-U2: one fact grammar (glyph plus word for state facts; numbers as tabular figures with a band word; chips only for user labels and tags) |
| V3 | Hunts page is not on panels: a bordered date list, a flat report column, every lead a bordered `rounded-lg border bg-card` card with 3 outline buttons plus 3 text grade buttons, and a "Demo" dot badge beside the title on top of the Demo line and the top bar chip. | `hunts-*` | UIS Page anatomy 3 and 4 ("modules sit on panels", "no nested cards") | WP-U3 |
| V4 | Logs explorer mixes grammars: the table sits in its own bordered 8px box, the field sidebar, chart and source strip sit flat on the canvas, the source column truncates every name ("Splunk Enter...", "IBM QRadar ..."), the live control reads "Off" where Overview reads "Live", and an unlabelled keyboard icon sits beside refresh (also on Audit log). | `logs-*`, `audit-*` | UIS Page anatomy 3, 7 | WP-U3, WP-U5 |
| V5 | Date and zone formats differ between neighbouring pages: Health "Checked 2026-12-22 18:50:13 UTC+0", Audit "22 Dec 18:50:01" under "Time (UTC+0)", Hunts and Runbooks "22 Dec 2026, 06:00 UTC+0", Overview footnote "times in UTC", the Source page chart prints "21 Dec 2026, 19:00 UTC+0" on each axis end and "Times in UTC" under it. "UTC" and "UTC+0" both appear for the same zone. | `settings_health-*`, `audit-*`, `hunts-*`, `runbooks-*`, `sources/source-page-*` | UIS Foundations, Round 19 `@/lib/time` | WP-U4: one instant format per density (row, sentence, axis), the zone said once per surface, one zone spelling |
| V6 | Case Manager queue: every row carries a 3px severity rail; with 9 of 10 rows Critical the queue reads as a red wall and the rail, the red glyph and the red "Critical" word say the same thing three times. | `case_manager-*` (both themes) | UIS "semantic colour only when the meaning warrants it" | WP-U6: one signal per row (glyph plus word), rail only for unacknowledged Critical and High, or a 2px neutral rail with colour on the glyph |
| V7 | Header actions differ per page: Runbooks and Hunts show only a "..." overflow on the right (on a phone it wraps to its own line under the title), Dashboards duplicates "New dashboard" as a dashed tile, Entity investigation explains itself in a "How an investigation works" panel instead of the help tip, Inbox has "Preferences" as the primary slot. | `runbooks-*`, `hunts-*-390`, `dashboards-*`, `investigate-*` | UIS Page anatomy 2 ("a page's explanation is its help tip text"; `actions` holds the freshness stamp or the primary action) | WP-U5 |
| V8 | Phone KPI strips behave differently: Overview collapses to 4 figures with "Show all figures (6)", Cases shows all 7 (Low alone on its row, the whole first screen), Metrics and Standup show all 6. | `phone-1`, `phone-2` | UIS Page anatomy 5 | WP-U5: `KpiStrip` owns the phone collapse (first 4, "Show all figures (n)") |
| V9 | Repeated "Loading" captions in KPI strips and the empty-state titles that do not name the outcome ("Nothing here yet" on Knowledge threat intel). | `knowledge-*`, `loading/cases-*` | UIS Empty-state semantics ("the title names the outcome") | WP-U1, WP-U3 |
| V10 | Source page header carries an icon chip (the source mark in a bordered square) and a 20px title, unlike every other page; the "Status: Ready" panel spends a full-width panel on one line. | `sources/source-page-*` | UIS Page anatomy 2 ("no icon chip") | WP-U3 |
| V11 | Bordered icon chips on list rows: Personas (8 bordered icon squares), the connector catalogue cards (bordered mark chip inside a bordered card), Sources table type cell. Each adds a border and a radius the panel grammar avoids. | `personas-*`, `sources/picker-*` | UIS Visual character ("prefer transparent sections") | WP-U3, WP-S3 |
| V12 | Models catalogue rows wrap capability chips to three lines ("1000K ctx", "128K out", "+5") and prices to three small lines, so row heights jump between 2 and 3 lines. | `models-*` | UIS Tables (density, numerals) | WP-U3: one capability summary cell ("1M context, 128K out, +5") |
| V13 | Settings content width changes by section: Data scope uses a 704px column, Health and Roles 872px; the help column on Data scope ends far from the page edge. | `settings-*`, `settings_health-*` | DS Settings workspace ("stable responsive pattern") | WP-U5 |
| V14 | Baseline: the "Baseline policy" settings form sits on the Analytics page at half width with an empty right half. | `baseline-*` | UIS Page anatomy 1 and 3 | WP-U3 (move to Settings or a full-width group) |
| V15 | Status words for system rows vary: Jobs "Gated", Health "OK", Sources "Ready", Auto-tuning "Collecting" chip, Approvals "Expires in 1mo" chip. Each is fine alone; together there is no shared state vocabulary or glyph set. | `batchjobs-*`, `settings_health-*`, `sources-*`, `tuning-*`, `approvals-*` | DS `StatusDot` ("coloured only for a state that is not the healthy default") | WP-U2 |
| V16 | Phone top bar: the release pill "v0.2.1 · Testing" takes about a quarter of the bar at 390px beside the Demo flask, search and menu. | `*-390` | UIS Release identity | WP-U5: release pill collapses to the dot plus "Testing" below 480px |
| V17 | Chat start screen "Since 10:48" names no zone, while the time rules say every time names its zone (Round 19). Minor. | `chat-*` | Round 19 UIF time rule | WP-U4 |

What is already good and should be kept: the page header position is identical on 29 of 33 pages
(h1 top 89px, 24px, weight 650; Logs and Team activity sit 2px lower at 91px, a small V7 item;
Case Manager and Chat have no page header by design); no page overflows horizontally at 390px; dark mode is consistent
everywhere (no light-only colours found); the panel and KPI strip grammar holds on Overview,
Metrics, Cost, Runbooks, Memory, Knowledge, Team, Effectiveness, Sources list, Approvals, Inbox and
Settings; 3 radii (6, 8, 14px) dominate as the scale requires.

## 3. Loading states

### 3.1 Inventory (code, Console `webui/src`)

| Mechanism | Where | Count | Notes |
|---|---|---|---|
| `LoadingState` (ring, label, optional static shape) | `design-system/loading.tsx` | 93 render sites in 80 files | `layout` page, panel, table, inline; `shape` page, panel, rows (58 sites pass a shape) |
| `DelayedLoadingState` (invisible for 200ms) | `soc/components/DelayedLoadingState.tsx` | 16 files | JS timer (`useDelayedFlag`) |
| `PageSkeleton` (route Suspense fallback) | `soc/components/PageSkeleton.tsx`, `soc/App.tsx` | 1 | shown immediately, `layout="page"`, `shape="page"` |
| Page-level ring inside a page | `layout="page"` in Models, CaseDetail, Dashboards, Cost, Campaigns, Settings, Tuning, Standup, Inbox, Reports, ReportsLibrary, Workspace | 12 | a second full-page ring after the route ring |
| `LoadingNumeral` (pulsing bar) plus "Loading" caption | `soc/components/LoadingNumeral.tsx` | 8 files | pulses; one caption per tile |
| `LoadingBar` (slim indeterminate bar) | `design-system/loading-bar.tsx` (re-exported from `soc/components/LoadingBar.tsx`) | 14 files | refresh of mounted content |
| `Skeleton`, `SkeletonCard` (static) | `ui/skeleton.tsx` | 16 files, 101 sites | static, but `SkeletonCard` draws a bordered card with an icon chip (pre-Round-14 card grammar) |
| `animate-pulse` page-local placeholders | LogsExplorer (8 rows), Runbooks (3 places, two without `motion-reduce`), RunbookEditor, TrialsPanel, TrialPanel, StartLayout, TimeRangePicker live dot, StageTimeline | 10 files | competing shimmer regions; `Runbooks.tsx:701`, `Runbooks.tsx:1184` and `RunbookEditor.tsx:1561` lack `motion-reduce:animate-none` |
| lucide `Loader2` or `LoaderCircle` with `animate-spin` | 35 files (ConfirmDialog, ReauthDialog, CaseTasks, DangerZone, BudgetCard, Login, Wizard, Inbox, Cases, CaseManager, Tuning, Campaigns, ...) | 104 sites | a second spinner shape at 1.0s period |
| Spinning refresh glyph | `RefreshButton` | 1 | also spins during a page's first load (Cases, Sources, Audit), next to the page ring |
| Text-only "Loading ..." | `sources/page/tabs.tsx` (2), `sources/add/AddSourceSteps.tsx`, `sources/test/CheckRow.tsx`, `hunts/ScheduleTab.tsx` (2), `hunts/LeadsTab.tsx`, `casedetail/records/CaseUsageButton.tsx`, `chat/composer/ScopeControls.tsx`, `PromptLibrary.tsx`, `ComposerOptions.tsx` (2), `casedetail/InvestigationPanel.tsx` | 13 | UIS forbids "text-only Loading" |
| Chat activity glyph, AI run ring | `styles/activity.css`, `chat-activity/glyph.tsx`, `investigations/AiRunMark.tsx` | sanctioned | 1.2s and 1.6s periods; the ring is 1.35s; `animate-spin` is 1.0s |
| Route entry | `AppShell.tsx` `animate-fade-in` on the content key | 1 | plus a KPI tile entrance stagger observed on Overview's first load |

### 3.2 What the recordings show (API +1.4 s, page module +0.7 s)

| Page | Loader sequence (left to right in time) | Max animated marks at once | "Loading" words at once | CLS on landing |
|---|---|---|---|---|
| Overview | route ring (3.4 s, header absent) then 3 panel rings + 7 pulsing numerals | 11 | 7 | 0.000 |
| Cases | route ring, then table ring + 7 pulsing numerals + spinning refresh | 9 | 9 (count, 7 tiles, table) | 0.000 |
| Case Manager | route ring (3.4 s), then panel ring, then `LoadingBar` | 1 | 1 | 0.026 |
| Logs | route ring, then 8 pulsing rows (no label) | 8 | 1 | 0.027 |
| Chat | "Loading Workspace" ring, then "Loading chat" ring (different label, no description), then inline "Loading conversations" + "Restoring this conversation..." in the composer | 2 | 2 | 0.001 |
| Sources | route ring, then table ring + spinning refresh | 2 | 2 | 0.003 |
| Runbooks | route ring, then 2 table rings + 5 pulsing numerals, then two panels appear below | 7 | 6 | **0.103** |
| Metrics | route ring, then 3 panel rings + 6 pulsing numerals | 9 | 6 | 0.000 |
| Hunts | route ring, then nothing for about 0.8 s, then "Loading the daily event review", then "Loading the report" | 1 | 1 | 0.000 |
| Settings (Health) | route ring, then a second page ring "Loading settings" (centre moves), then "Checking health" panel ring | 1 | 1 | 0.000 |
| Standup | route ring, then a second page ring "Loading shift handoff" | 1 | 1 | 0.000 |
| Cost | route ring, then a second page ring "Loading cost data" | 1 | 1 | 0.000 |
| Effectiveness | route ring, then 2 inline rings + 1 panel ring | 3 | 3 | 0.016 |
| Knowledge | route ring, then 3 pulsing numerals without ring, then a panel ring | 4 | 4 | 0.001 |
| Audit, Team | route ring, then one table or panel ring (+ spinning refresh on Audit) | 2 | 1 | 0.002 |

Visual notes (from the loading frames and the filmstrips):

- The route ring sits in the centre of an empty canvas. Its "page" shape is drawn at 30% opacity
  and is close to invisible, and its geometry (an eyebrow, a 56-wide title, a description line, three
  tiles pinned to the bottom) is the pre-Round-14 page, not today's header at 89px with a KPI strip
  and panels. When the page arrives, nothing lines up with what was drawn.
- The ring then jumps: centre of the page, centre of the content column (Settings), centre of a
  panel. Three positions in three seconds read as three different waits.
- KPI strips repeat "Loading" under every tile and pulse every numeral bar at the same time.
- `LoadingShape kind="rows"` draws three equal columns regardless of the table, so its bars do not
  align with the eight columns of the Cases table under it (`loading/cases-1600.png`).

### 3.3 Outside guidance

- NN/g response time limits: below 0.1 s feels instant, below 1 s keeps the flow of thought with no
  special feedback, beyond about 1 s show that work is happening, beyond 10 s give a percent-done
  indicator and a way to stop. [NN/g, Response Times: The 3 Important Limits]
- NN/g on skeletons: under 1 s use neither a skeleton nor a spinner; for 2 to 10 s a skeleton for a
  full page and a spinner for a single module; over 10 s a progress bar; frame-only skeletons
  (header and background only) are not recommended. [NN/g, Skeleton Screens 101]
- Carbon: skeletons for containers, data tables and data text only, never for the modal container
  itself; plan the load order when several skeletons appear. [Carbon loading pattern]
- Evidence that skeletons feel faster is mixed (Viget's 136-person test found the skeleton worst on
  perceived time; a 2018 study found the opposite on average). Their reliable benefit is layout
  stability, which is exactly the Console's measured problem (CLS, jumping rings). [Viget; NN/g]

### 3.4 Proposed loading language (one page of rules for the UI standard)

- **L1 One wait, one mark.** A view shows at most one moving mark at a time: the shared ring.
  Everything else that is still loading is a static frame. The ring sits in the region the page is
  about (the main table, the main chart, the conversation), never in the page centre once the page
  header is drawn.
- **L2 Frames match the final layout.** The route fallback draws today's page anatomy (header row at
  the content inset with the real page title from the registry, a KPI strip frame when the page has
  one, two panel frames) using the real `surface-panel` class, so the page replaces it in place. A
  table's first load draws rows with the table's own column template (the `DataTable` already knows
  its columns), at the viewer's density. Static: no pulse, no shimmer.
- **L3 Nothing for 200 ms.** Every loader, the route fallback included, stays invisible for 200 ms
  and then fades in over 120 ms. Do it in CSS (`animation: loading-reveal 120ms 200ms backwards`)
  so it costs no entry JavaScript and needs no timer; `DelayedLoadingState` becomes the CSS version.
- **L4 Never chain page loaders.** Only the route fallback uses `layout="page"`. A page that still
  waits for data after its chunk arrived draws its header and frames (L2) and puts the ring in its
  main region. The 12 inner `layout="page"` sites move to `panel` or `table` (Section 3.1).
- **L5 One label per region.** The ring's label names the wait ("Loading cases"). KPI tiles on a
  first load show a static numeral bar and no caption; the strip carries one `aria-busy` and one
  screen reader line ("Loading figures"). The header count keeps "Loading {noun}" (UIS Round 19).
- **L6 Refresh is for refreshes.** `RefreshButton` spins only after a click, not during the first
  load; a background refresh of mounted content uses the slim `LoadingBar` under the panel title.
- **L7 One glyph, one period.** Button-level waits use `LoadingGlyph size="xs"` (a new 16px step of
  the same ring) instead of lucide `Loader2`. One period, 1.35 s, for the ring, the chat activity
  glyph and the AI run ring; `animate-spin` no longer appears in product code.
- **L8 Hold the height.** A region keeps its last known height (or its frame's height) until its
  data lands; panels that only appear after data (Runbooks "Rules with no runbook", "Recent runs")
  render their frames from the first paint. Budget: first-load CLS at most 0.05 per page.
- **L9 Land quietly.** Content replaces a frame with a 120 ms opacity cross-fade; no KPI entrance
  stagger on a first load; figures do not count up on a first load (counting stays for user-driven
  changes, `roll` already false on refresh).
- **L10 Reduced motion.** The ring is the static partial arc (already); the reveal and cross-fade
  become instant; no other change is needed because frames are static.
- **L11 Long work is a job.** Over about 10 s (exports, imports, bulk work) the existing Jobs progress
  (determinate when known, with Cancel) is the feedback, never a ring.
- **L12 Guarded.** Extend `console-grammar.guard.test.ts`: `text-only-loading` (a text node that
  starts "Loading" outside `LoadingState`), `page-local-pulse` (`animate-pulse` outside
  `LoadingNumeral` and the sanctioned live markers), `inline-spinner` (lucide `Loader2` or
  `LoaderCircle`), `page-layout-in-page` (`layout="page"` outside `PageSkeleton` and `App.tsx`),
  each with a ratchet allow file.

Budget: the entry chunk is 318,063 B against a 318,986 B budget (about 920 B of headroom,
`soc/__tests__/bundle-first-paint.test.ts`). L2 for the route fallback is a rewrite of the existing
`LoadingShape kind="page"` geometry (net zero) plus one optional `data-archetype` attribute read by
CSS (`dashboard`, `table`, `workspace`, `settings`), a lookup of about 40 page ids that should cost
at most about 300 B; if it does not fit, ship L2 with one archetype. L3, L7 (period), L9 and L10 are
CSS. L4, L5, L6 and L8 are page code in lazy chunks. No dependency is added; `motion` stays lazy.

## 4. Log sources and logos

### 4.1 Inventory

- Registry (`backend/app/connectors/registry.py`): pull `ElasticConnector`, `OpenSearchConnector`,
  `WazuhConnector`; push `BUILTIN_RECEIVERS` (`receivers/__init__.py`): Webhook, HEC, Syslog,
  Kafka, AWS SQS, AWS Kinesis, Azure Event Hubs, GCP Pub/Sub, RabbitMQ, NATS, MQTT, Redis Streams,
  S3 (with SQS notification mode), GCS, Azure Blob, File. Out-of-tree connectors register through
  the `tlsoc.connectors` entry point group.
- Reserved `SourceType` values with marks but no connector (`backend/app/constants.py`): splunk,
  sentinel, qradar, chronicle, crowdstrike, sentinelone, defender, beats, fluentd, otlp, pulsar.
  The Demo uses some of them as source types (its sources show "QRadar", "Sentinel", "Splunk").
- Formats (`receivers/formats.py`): JSON, NDJSON, CEF (header fields `vendor`, `product`,
  `signature_id`, `name`, `severity` 0..10, extension aliases `src`, `dst`, `suser`, `dvchost`,
  `msg`, `act`), LEEF 1.0 and 2.0 (aliases `src`, `usrName`, `sev`, `devTime`), RFC 5424 and 3164
  syslog, GELF, key=value. CEF or LEEF inside a syslog line is detected before the syslog header.
  Objects ending `.gz` are decompressed; `.jsonl` and `.ndjson` are read line by line.
- OCSF mapping (`backend/app/ocsf/ecs.py` `generic_to_ocsf`): alias lists for IP, user, host, rule,
  rule name, severity, message and time, overridden by the source or feed `field_mapping`; severity
  words map to 1..10 (`utils.coerce_float`); each source declares `severity_scale_max`, which is a
  write-time seed ("No read path anywhere branches on source_type", `config.py`).
- Catalogue (`webui/src/soc/components/ConnectorPicker.tsx`, `sources/add/AddSourceSteps.tsx`):
  six category groups, search on name, type and description, one line of description cut near 90
  characters, "Not read by this backend yet" on OpenSearch and Wazuh.
- Marks (`webui/src/design-system/assets/source-marks.ts`): 31 single-colour 24x24 definitions
  (19 built-in, 11 reserved, 1 generic fallback), category metadata, rendered by `SourceMark`.

Catalogue and configure-step observations (the sources screenshots):

- A search for a product finds nothing: the catalogue has transports, not products. A firewall
  administrator does not know that "Syslog (RFC 3164 / 5424)" is the answer for a Palo Alto
  firewall, nor which format to choose on the firewall.
- Every mark is primary blue in a bordered chip inside a bordered card (two borders per card).
- Descriptions are cut mid-phrase ("Consume security events from a ...").
- The webhook configure step shows Bearer token, HMAC secret and Signature header while
  Authentication is "none" (no progressive disclosure), and select values are wire values
  ("none", "auto", "bearer") quoted in help text.

### 4.2 Presets over existing receivers

A preset is a named, static starting point over an existing connector: the transport settings, the
format hint, a field mapping, a severity ceiling, the feed role, the vendor-side setup steps, a
synthetic sample line for the existing parse preview (`POST /api/sources/parse-preview`, which never
ingests), and an honest capability label. It is applied once, when the source is created, exactly
like the Wazuh severity seed: after save the source is an ordinary connector instance whose settings
the operator can change, and no read path looks at the preset. The only stored trace is an additive,
non-secret `preset_id` in the source's `config` so the Source page can say "Started from the Palo
Alto Networks firewall preset".

Capability labels (shown on the card and on the Source page, in words):

- **Fields mapped**: address, user, host, rule, severity and time come out of the box.
- **Partly mapped**: some of those need a mapping in the Field mapping step; the preset says which.
- **Message only**: stored and searchable as text; entities are not extracted until a parser lands.
- Transport words stay as today (Syslog listener, HTTP push, Queue consumer, Object store), plus
  "Held in memory" for push sources, which the Logs strip already says.

A preset that needs an unbuilt receiver capability is not shown in the catalogue; it is listed in
the documentation as planned.

Wave 1: works with seeds only (verify each against the vendor's current documentation when built).

| Preset | Base connector | Seeds | Parse and mapping notes | Label |
|---|---|---|---|---|
| Palo Alto Networks firewall (CEF) | Syslog | protocol `tcp` or `tls`, format auto, role alerts for Threat, events for Traffic | Configure a Custom Log Format of CEF on the syslog server profile (IETF format for TCP or TLS). CEF header gives `signature_id`, `name`, `severity` 0..10; `src`, `dst`, `suser` aliases map address and user. Seed `severity_scale_max` 10. PAN-OS default CSV is not mapped (message only), so the preset tells the person to pick CEF. | Fields mapped (CEF) |
| Fortinet FortiGate (key=value) | Syslog | `format_hint` kv, protocol udp or tcp | FortiOS 7.4 `config log syslogd setting`, `set format default` is key=value: `srcip` (already an alias), `dstip`, `user`, `devname` (map to host), `level` (words map to 1..10, seed ceiling 10), `logid` or `subtype` (map to rule). `set format cef` also works with the CEF path. | Fields mapped |
| Check Point (Log Exporter, CEF) | Syslog | format auto | Log Exporter emits CEF; same mapping as the CEF row. | Fields mapped |
| Cisco ASA | Syslog | format auto | `%ASA-6-302013: Built inbound ...` is RFC 3164 with a message id; severity comes from the PRI; addresses sit inside free text. | Message only (until an ASA message-id parser, Wave 2) |
| Generic CEF over syslog | Syslog | format auto, ceiling 10 | Any ArcSight-style sender. | Fields mapped |
| Generic LEEF over syslog | Syslog | format auto, ceiling 10, rule field `event_id` | LEEF has no standard rule name; `event_id` from the header becomes the rule. | Partly mapped |
| CrowdStrike Falcon SIEM Connector | Syslog | format auto | The connector's CEF or LEEF sample config (`cs.falconhoseclient.cef.cfg`) with syslog push on; CEF mapping applies. | Fields mapped (CEF) |
| GitHub Enterprise audit log streaming | HEC | HEC token | GitHub streams to a Splunk HTTP Event Collector at `<domain>:<port>/services/collector`; map user `actor`, rule `action`, address `actor_ip`. | Partly mapped |
| Splunk HEC compatible senders (Vector, Fluent Bit, OpenTelemetry Collector, Cribl) | HEC | HEC token | Mapping depends on the payload; ECS-shaped events map through the aliases. | Partly mapped |
| AWS GuardDuty findings (S3 export) | S3 | discovery list or SQS, format ndjson | Exports `*.jsonl.gz` encrypted with SSE-KMS (the reader needs `kms:Decrypt` on the key); new findings within about 5 minutes, updates every 6 hours by default. Map rule `type`, rule name `title`, severity `severity` (ceiling 10), address `service.action.networkConnectionAction.remoteIpDetails.ipAddressV4`. | Partly mapped |
| Google Cloud audit logs (Pub/Sub sink) | GCP Pub/Sub | format json | Log sink to a Pub/Sub topic; map user `protoPayload.authenticationInfo.principalEmail`, address `protoPayload.requestMetadata.callerIp`, rule `protoPayload.methodName`. | Partly mapped |
| Suricata EVE JSON | File or Kafka | format ndjson | `src_ip`, `alert.signature` are aliases; `alert.severity` is 1 (high) to 3 (low), inverted, so severity reads wrong until a severity inversion option exists. | Partly mapped |
| Zeek JSON logs | File or Kafka | format ndjson, address `id.orig_h` | conn and dns logs; no severity. | Partly mapped |
| ECS JSON on Kafka (Logstash, Vector, Beats output) | Kafka | format json | The ECS aliases already cover it. | Fields mapped |

Wave 2: needs one small receiver capability each (each with its own tests; values stay untrusted
and fenced, #9).

| Capability | Unlocks | Change |
|---|---|---|
| Records envelope unwrap (`records_path`) | AWS CloudTrail on S3 (`{"Records": [...]}`), Azure diagnostic settings and Microsoft Entra ID on Event Hubs (`{"records": [...]}`), Microsoft Defender XDR streaming API on Event Hubs or Storage | `formats.records_from_payload` today returns one record per object for an enveloped batch; add an optional path to iterate. |
| Delimited with header | AWS VPC Flow Logs on S3 (space-delimited text with a header line), PAN-OS default CSV with a per-log-type field list | A small parser keyed by a header line or a declared field list. |
| CrowdStrike FDR queue message | CrowdStrike Falcon Data Replicator (S3 plus SQS, message `{"bucket", "pathPrefix", "files": [{"path"}]}`, not S3 `ObjectCreated`) | An alternative message shape in `S3Receiver`'s SQS mode. |
| Okta event hook verification | Okta event hooks (a one-time `GET` with `X-Okta-Verification-Challenge`, answered with `{"verification": "<value>"}`) | A per-source opt-in on the webhook receiver, answered only for a configured source. |
| ASA message-id parser | Cisco ASA, FTD | A table of message ids to field names. |

Track 3: new pull connectors (larger, separate). Splunk search export, Microsoft Sentinel (Log
Analytics query), Microsoft Graph security alerts, CrowdStrike alerts or event streams, Okta System
Log, Google SecOps. Each needs the read-only key rules (#1), the Test connection checks, the Logs
explorer read path and the source page; each is an L. Recommendation: finish OpenSearch and Wazuh
reads first, because the catalogue tells people today that two of its three SIEM pull connectors
are "Not read by this backend yet".

Constraints check: presets are static data in the backend package (no KV namespace, index or table,
#12); no model call (#6); `decide()` untouched (#3); sample lines are synthetic and the parse
preview never sends to a model (#9); the Demo shows the catalogue with presets at $0 and still
manages its own sources.

### 4.3 Logo policy

What the repository says today (DS "Source identity assets"): marks are "Agentic SOC artwork, not
copied or downloaded vendor logos", single colour, `currentColor`, no embedded text, 24x24.

What the mark sheet shows ([img/uix-source-marks-sheet.png](img/uix-source-marks-sheet.png)): the transport and storage
marks are generic and safe. These marks evoke the vendor's own logo or embed a letter, which the
rule forbids in spirit or in letter:

| Mark | Resemblance | Risk |
|---|---|---|
| sentinel | perspective four-pane window: the Microsoft Windows logo silhouette | high |
| kafka | five-node branching graph: very close to the Apache Kafka logo | high |
| defender | vertically split shield | medium |
| wazuh | shield with a "W" letterform | medium (letterform) |
| sentinelone | hexagon with an "S" form | medium (letterform) |
| splunk | ">>" chevrons with a cursor | medium |
| crowdstrike | swooping bird or talon | medium |
| elasticsearch | lowercase "e" built from arcs and a bar | medium (letterform) |
| rabbitmq | stepped block with ears | low to medium |
| redis_streams | three stacked layers | low |

Outside rules: Microsoft: "Don't use Microsoft's logos, icons, or designs, in any manner", while
word marks "can be used to truthfully convey information about your product". ASF: graphic logos
need written approval for uses beyond linking, and "trademark law does not allow you to apply any
confusingly similar derivative logo to software"; nominative use may use "only so much of the mark
... as is reasonably necessary". Simple Icons (CC0 artwork) disclaims any trademark permission and
asks users to "seek the correct permissions". Courts apply the same "no more of the mark than
necessary, no implied sponsorship" test to nominative use, and a name in text is the safest form.

Proposed policy (for `docs/development/design-system.md`):

1. Vendor and product names appear in text only, as the name of a preset or a source type, never in
   a mark. No vendor logo, product icon, colour or trade dress is shipped.
2. A mark describes the category or transport (firewall, identity, endpoint, cloud audit, flow,
   queue, object store), never a vendor. Two presets in one category share the category mark.
3. No letterforms, no shapes that trace or imitate a vendor logo; a review checklist names the
   vendor logo each new mark was compared against.
4. The reserved types keep stable mark ids, redrawn as category marks (Splunk and QRadar take the
   SIEM mark, Sentinel the cloud SIEM mark, CrowdStrike, SentinelOne and Defender the endpoint
   mark, Kafka the log stream mark, RabbitMQ the broker mark).
5. A short notice on the catalogue and in the Help Center: product names are trademarks of their
   owners; their use identifies compatibility and implies no endorsement.
6. Optional: an operator-supplied icon per source (PNG or WebP only, at most 32 KB, re-encoded and
   metadata-stripped by the existing case image path, stored as a data URL in the source's
   non-secret config, never SVG). The deployment owner then chooses to show a vendor logo in their
   own Console; the product ships none.

How many marks: redraw 10 (the table above) and add 10 category marks for the presets: firewall,
identity provider, endpoint, cloud audit, network flow, IDS or IDS sensor, email security, DNS, web
proxy or WAF, SaaS audit. Total 41 definitions. Marks drop the bordered chip in the catalogue and
take the foreground ink with the category shown as words, which also answers V11.

## 5. Prioritised work packages

| Id | Priority | Size | Package | Files |
|---|---|---|---|---|
| WP-U1 | P0 | M-L | Loading language L1 to L12: route fallback anatomy and CSS reveal, no inner page loaders, static KPI and row frames, one label per region, refresh only on click, one glyph and period, hold the height, guard rules, standard rewrite, catalogue entry | `design-system/loading.tsx`, `soc/components/PageSkeleton.tsx`, `soc/App.tsx`, `soc/components/DelayedLoadingState.tsx`, `soc/components/LoadingNumeral.tsx`, `soc/components/KpiTile.tsx`, `soc/components/KpiStrip.tsx`, `soc/components/RefreshButton.tsx`, `soc/components/DataTable.tsx`, `ui/skeleton.tsx`, `styles/theme.css`, `styles/activity.css`, the 12 `layout="page"` pages, the 13 text-only sites, `components/logs/explorer/LogsExplorer.tsx`, `pages/Runbooks.tsx`, `runbooks/editor/RunbookEditor.tsx`, 35 `Loader2` files, `soc/__tests__/console-grammar.guard.test.ts`, `design-system/catalog.ts`, `docs/development/ui-standard.md` |
| WP-S3 | P1 | M | Logo policy and marks: redraw 10, add 10 category marks, notice, completeness test, optional operator icon | `design-system/assets/source-marks.ts`, `design-system/source-mark.tsx`, `design-system/catalog.ts`, `docs/development/design-system.md`, `soc/components/ConnectorPicker.tsx`, Help Center sources page |
| WP-S1 | P1 | M-L | Presets wave 1: static preset data, manifests list presets (additive), catalogue shows presets with vendor search and capability labels, create-time seeding, `preset_id` on the Source page, parse preview prefill, docs | `backend/app/connectors/presets.py` (new), `connectors/base.py` (`ConnectorManifest.presets`), `connectors/registry.py`, `api` sources route that lists manifests, `webui/src/lib/types.ts`, `soc/components/ConnectorPicker.tsx`, `soc/sources/add/AddSourceSteps.tsx`, `soc/sources/draft.ts`, `soc/sources/page/OverviewTab.tsx`, Help Center |
| WP-U2 | P1 | M | One fact grammar: severity, status, outcome, risk, AI verdict as glyph and words (chips only for labels and tags), shared state vocabulary for system rows | `soc/components/badges.tsx` (`OutcomeBadge`, `RiskBadge`, `AiVerdictChip`, `ConfidenceBadge`, `CategoryBadge`), `pages/Cases.tsx`, `pages/Standup.tsx`, `pages/CaseManager.tsx`, `pages/casedetail/*` header, `pages/Approvals.tsx`, `pages/Inbox.tsx`, `pages/Tuning.tsx`, `design-system/status-dot.tsx`, UIS |
| WP-U3 | P1 | M | Panels for the stragglers: Hunts (reports, report view, lead card, leads, schedule), Logs explorer modules, Source page header and status panel, Baseline policy, Entity investigation explainer to help tip, Personas and Models rows, empty-state titles | `soc/hunts/*.tsx`, `soc/components/logs/explorer/*`, `soc/sources/SourcePage.tsx`, `soc/sources/page/OverviewTab.tsx`, `pages/Baseline.tsx`, `pages/Investigate.tsx`, `pages/Personas.tsx`, `pages/Models.tsx`, `pages/Knowledge.tsx` |
| WP-U4 | P1 | S | Time and zone consistency: one instant format per density, the zone said once per surface, one zone spelling | `lib/time.ts` consumers in `pages/settings/health*`, `soc/health/**`, `soc/hunts/**`, `soc/runbooks/trial/**`, `soc/sources/page/*`, `chat/workspace/StartLayout.tsx` |
| WP-S2 | P2 | M (4 x S) | Receiver capabilities for wave 2 presets: records envelope, delimited with header, FDR message, Okta verification, ASA message ids | `backend/app/connectors/receivers/formats.py`, `objectstore.py`, `queues.py`, `webhook.py`, tests in `backend/tests/` |
| WP-U5 | P2 | S-M | Header and phone consistency: header action slot rules, live control naming, keyboard shortcut button labelled or moved to the palette, one Demo indicator per page, phone KPI collapse in `KpiStrip`, release pill collapse, Settings content width | `soc/components/PageHeader.tsx`, `soc/components/KpiStrip.tsx`, `soc/AppShell.tsx`, `pages/Runbooks.tsx`, `soc/hunts/HuntsPage.tsx`, `pages/Dashboards.tsx`, `pages/Settings.tsx`, `components/logs/explorer/*`, `pages/Audit.tsx` |
| WP-U6 | P2 | S | Case Manager queue signal weight | `pages/CaseManager.tsx`, `pages/casedetail/queue.ts`, `soc/components/DataTable.tsx` (`--row-accent`) |
| WP-S4 | P3 | L each | Pull connectors (after OpenSearch and Wazuh reads) | `backend/app/connectors/*`, source test, explorer |

Order: WP-U1 alone first (it touches shared primitives every other package uses), then WP-U2 and
WP-U3 in parallel by file ownership, WP-S3 before WP-S1 (presets need the category marks), WP-U4
and WP-U5 last. Acceptance for every UI package: the walk script and the throttled recording in this
folder rerun clean (no new inconsistency, at most one moving mark per view, no chained page loader,
first-load CLS at most 0.05 per page), axe 0 in both themes, `bundle-first-paint` within budget, and
the full Console gates.

## 6. Risks and open questions

- Entry budget: about 920 B of headroom; the route skeleton must stay a geometry rewrite.
- Changing chips to words on Cases and Standup changes the look people know; show both in the Demo
  before merging.
- Redrawing marks changes `data-source-mark` ids only if ids are renamed; keep ids, change geometry.
- Presets name vendor products; the notice in 4.3 is needed, and each preset's vendor steps must be
  checked against the vendor's current documentation when written (formats change: FortiOS 8.0
  adds a custom format; PAN-OS CEF templates are per log type).
- Operator-supplied icons put image bytes in source config; the size cap and re-encode are required,
  and the icon must never be sent to a model or rendered as SVG.
- The recordings ran on the dev server; production chunk timings are shorter, but every chained
  loader and every simultaneous mark found here is independent of timing.

## 7. Sources

- [NN/g, Response Times: The 3 Important Limits](https://www.nngroup.com/articles/response-times-3-important-limits/)
- [NN/g, Skeleton Screens 101](https://www.nngroup.com/articles/skeleton-screens/)
- [Carbon Design System, loading pattern](https://carbondesignsystem.com/patterns/loading-pattern) and [v9 skeleton states](https://v9.carbondesignsystem.com/patterns/loading/)
- [Viget, A Bone to Pick with Skeleton Screens](https://viget.com/articles/a-bone-to-pick-with-skeleton-screens)
- [Microsoft Trademark and Brand Guidelines](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks)
- [Apache Software Foundation trademark policy](https://www.apache.org/foundation/marks/)
- [Simple Icons disclaimer](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md)
- [Wikipedia, Nominative use](https://en.wikipedia.org/wiki/Nominative_use)
- [FortiOS 7.4 log settings and targets](https://docs.fortinet.com/document/fortigate/7.4.3/administration-guide/250999) and [FortiOS 8.0 custom log format](https://docs.fortinet.com/document/fortigate/8.0.0/new-features/779135)
- [PAN-OS Configure Syslog Monitoring](https://docs.paloaltonetworks.com/pan-os/9-1/pan-os-admin/monitoring/use-syslog-for-monitoring/configure-syslog-monitoring) and [Syslog field descriptions](https://docs.paloaltonetworks.com/pan-os/10-1/pan-os-admin/monitoring/use-syslog-for-monitoring/syslog-field-descriptions)
- [Okta event hooks](https://developer.okta.com/docs/concepts/event-hooks/)
- [GitHub, Streaming the audit log for your enterprise](https://docs.github.com/en/enterprise-cloud@latest/admin/monitoring-activity-in-your-enterprise/reviewing-audit-logs-for-your-enterprise/streaming-the-audit-log-for-your-enterprise)
- [Microsoft Defender XDR streaming API](https://learn.microsoft.com/defender-xdr/streaming-api) and [to Event Hubs](https://learn.microsoft.com/defender-xdr/streaming-api-event-hub)
- [CrowdStrike FDR reference tool](https://github.com/CrowdStrike/FDR) (`standalone/falcon_data_replicator.py`, message `files[].path`)
- [IBM QRadar DSM guide, CrowdStrike Falcon SIEM connector](https://www.ibm.com/docs/en/SS42VS_DSM/com.ibm.dsm.doc/t_dsm_guide_CrowdStrike_Falcon_Host_enable_comm.html)
- [AWS GuardDuty, exporting findings to S3](https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_exportfindings.html)
- [AWS VPC Flow Logs to S3](https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs-s3.html)
