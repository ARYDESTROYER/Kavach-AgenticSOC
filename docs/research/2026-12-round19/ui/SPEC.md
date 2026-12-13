# Round 19 standardisation sweep and measured smoothness (UIX): specification

Package UIX of Round 19 (DECISIONS "UIX", critique 2.5 and 4.3 UIX, D24, D26). Revision 1 (2026-12-13), after the
independent critique `SPEC-CRITIQUE.md`; section 13 records how each finding was resolved. Base: `claude/round19`
after UIF merges (UIF branch `r19/uif`, head `07a1f17f`, the UIF review fixes; its API is quoted from that code,
not from its plan). Version stays 0.2.1; the What's new update id is `0.2.1.2026-12-r19`. Everything here is
Console work except five small backend pieces (section 4). No em or en dashes anywhere the builder writes; British
spelling and sentence case in copy.

## 1. Goal and the operator's words

> "just keep improving the UI UX, theming, feel of the app and just standardizing things up ... Thats
> kind of important."
> "UI UX really needs to be excellent and smooth okay."

Goal: every page UIX owns uses the Round 19 primitives (one time range picker, one time grammar with the zone
printed, one case status grammar, one sheet behaviour per kind, one badge size, one bar fill, one KPI rung, the
viewer's table density), the sweep findings in section 2 are fixed on those pages, and "smooth" becomes numbers: a
measurement script with per-page budgets for route change, interaction to next paint (INP), layout shift (CLS) and
long tasks, run on a production build of the seeded Demo and at working-SOC scale, plus axe at 0 violations on
every page in both themes. Beyond fixes, the Console should feel premium: a route change that shows the next page
header within 100 ms, no spinner flash on fast loads, no layout jump when data lands, one motion vocabulary that
honours reduced motion, and focus that is always somewhere sensible.

Out of scope (owned elsewhere, critique 2.5): sweep 5 and 17 on Logs (EVT), 16 and 17 on Sources (SRC), 18 and 24
(TRIAL), 13 in the Case Manager (EVR), 26 (configuration forms on Analytics pages, a known limitation). UIX
provides primitives only to those files.

## 2. What exists (verified)

Code read on `c8cf92ca` (main checkout) and `r19/uif` at `07a1f17f`. Baseline figures were measured on a
production build (`vite build`, served by `vite preview` against the seeded Demo backend, 1440x900, Chromium,
unthrottled, this 4-CPU sandbox); raw probes in the session scratchpad's `round19/uix/`.

| # | Finding (sweep) | Verified at |
|---|---|---|
| 1 | Five range controls. Audit: default picker plus `AuditCustomRange`; Team: `TeamRangeControl` (server day tokens, operator zone, refuses over 92 days); Investigate: a `Select` "Lookback". Most analytics endpoints take `window_hours` only (a rolling window ending now); `GET /api/metrics/breakdown`, `GET /api/rules/summary` and reports take the window grammar (calendar tokens, `A..B` ranges, resolved in the operator zone); the Audit route rounds date math (`now/d`) in UTC | `pages/Audit.tsx:644-650`; `audit/AuditFilters.tsx:447`; `team/team-format.ts:30-84`; `Investigate.tsx:93-97`, `:568-580`; `routes_metrics.py:1641`, `routes_rule_summary.py:1192-1215`, `routes_audit.py:315-375`; `dashboard/widgets/requests.ts:12-44` |
| 2 | Dates through `Intl`/`toLocale*` (browser locale). UIF's guard lists 16 UIX files under `direct-date-format` (29 entries in `UIX.json`, TeamActivity and TraceTimeline added by the UIF fix). Audit keeps its own zone in `localStorage` (`soc.audit.timezone`, default UTC). Two of the entries compute with an IANA zone, which `@/lib/time` cannot (`ViewerZone = 'local' \| 'utc'`): chat chart re-binning and Team event times in the operator zone. Four surfaces print a server zone on purpose (UTC buckets, a shared snapshot) | `guard-allow/UIX.json` (UIF); `lib/time.ts:29` (UIF); `chat/blocks/charts/rebin.ts:56-80`; `team/PersonSheet.tsx:218-220`, `team-format.ts:128-153`; `MetricHoverTrend.tsx:107-124`, `widgets/mix.tsx:277`, `chat/message/case-snapshot.ts:42-47`, `RuleSheet.tsx:1203` |
| 3 | `StatusBadge` tinted chips: Cases table and phone rows, Standup, hover card, shift widget (two lines), Investigate, the Overview drill-down, chat `CaseListView` and `TableView`, `casedetail/WhyPanel` | `Cases.tsx:1424`, `:2333`; `Standup.tsx:711`; `CaseHoverCard.tsx:153`; `widgets/shift.tsx:247`, `:279`; `Investigate.tsx:233`; `KpiDrilldownPanel.tsx:1949`; `CaseListView.tsx:30`; `TableView.tsx:227`; `WhyPanel.tsx:194` |
| 4 | Strip density differs: `compact` on Models, Knowledge, Memory, Tuning; Cases `compact` on a phone only; Cost Total tile has a delta and a context line. Table density (D24) is applied in `DataTable` only (`useTableDensity`, `py-1` when compact); raw tables ignore it | `Models.tsx:221`, `Knowledge.tsx:1745`, `Memory.tsx:814`, `Tuning.tsx:990`, `Cases.tsx:2027`, `Cost.tsx:946-963`; `DataTable.tsx:633-636` (UIF); `AuditTable.tsx:288-494`, `Metrics.tsx:1447`, `RuleSheet.tsx:765`, `PersonSheet.tsx:325` |
| 6 | Tracked capitals and arbitrary text sizes: the non-date entries of `UIX.json` (AppShell 1+4, BlockCard 2, ExportMenu 1, ActiveRiskIndex 2, BaselineGauge 2, BudgetCard 1, NotificationBell 1+1, RiskGauge 1+3, SavedViewsBar 2, charts-soc 1) | `guard-allow/UIX.json` |
| 7 | Filters outside `FilterBar`: What's new area buttons that turn semibold (10 areas plus All), Inbox two `SegmentedControl`s, Approvals a `SegmentedControl` plus a `Switch` "Group by", Tuning search plus a `SegmentedControl`, Models a `Select`. `FilterBar` has no start slot (search, filters, More filters, meta, end); Inbox and Approvals already hold their controls in the panel title row | `WhatsNew.tsx:203-216`, `whats-new/notes.ts:103-114`; `Inbox.tsx:600-627`; `Approvals.tsx:937-954`; `Tuning.tsx:1021`; `Models.tsx:800`; `FilterBar.tsx:4-24`, `:107-138` |
| 8 | Sheets: rule sheet modal (Round 14 choice C4 A: "a destination, not an inspector"; a modal owns the keyboard) at `size="xl"` capped by `max-w-[46rem]`; Team person sheet `size="xl"` (56rem) holding a per-day table; metric samples `lg:max-w-5xl` (64rem); Audit inspector with its own modality, focus (title only for a click, Enter or the modal form) and a 44px phone close button. UIF's `SideSheetContent` passes `onOpenAutoFocus` through and never prevents the auto-focus itself | `RuleSheet.tsx:1-11`, `:1208-1220`; `team/PersonSheet.tsx:223-235`; `metrics-explain/SamplesSheet.tsx:89`; `audit/AuditInspector.tsx:1-16`, `:643-690`; `ui/side-sheet.tsx:149-195` (UIF) |
| 9 | Top bar: amber Demo chip, amber `ReleaseBadge` (Testing tone `warning`), amber-outline source notice, outline "Updates unavailable". "Updates unavailable" has two causes (`!capability.supported`, and `connection === 'unavailable'`, a status read failure) and its button opens the only sheet that lists the blockers with their remediation | `AppShell.tsx:560-584`, `:742-800`, `:1105-1125`, `:1752-1768`, `:1950-1975`; `SystemUpdateControl.tsx:135-193`, `:230-240`, `:375-425` |
| 10 | Panel title links: Metrics "Open Cost" is a `RouteTextLink`; Help Center an outline button with an arrow | `Metrics.tsx:857`; `Docs.tsx:418-422` |
| 11 | Demo lines: Audit "Demo Mode: agent activity ...", Team "Demo Mode: showing Demo work.", Cases amber "Demo" badge on the queue panel | `Audit.tsx:839-842`; `TeamActivity.tsx:408-411`; `Cases.tsx:2091-2093` |
| 12 | axe `target-size` (serious), 10 nodes: Auto-tuning `RuleLink` 129.6x16px inside the row button | `Tuning.tsx:1445-1450`; `RuleLink.tsx:236-242` (`inline ... p-0`) |
| 13 | Cases header says "0 cases · all time" while loading and drops the strip (`pageEmpty`, which also covers errors); Knowledge drops its strip; Metrics and the Overview swap the page for one ring. Two loading-tile grammars exist: KpiTile `pending` (a numeral being replaced) and the Runbooks `LoadingNumeral` (a first load) | `Cases.tsx:1649-1659`, `:2024`; `Knowledge.tsx:1735-1745`; `Metrics.tsx:685`; `Overview.tsx:4314-4320`; `KpiTile.tsx:524-529` (UIF); `Runbooks.tsx:256`, `:687` |
| 14 | Overview header has no help tip; Users shows a labelled outline Refresh beside the primary; Help Center an outline "Browse all guides". `PageHeader` already stacks and wraps its actions below the title on a phone; it has no overflow menu | `Overview.tsx:4439-4462`; `Users.tsx:345-354`; `Docs.tsx:413-422`; `PageHeader.tsx:306-342` |
| 15 | Phone strips: Cases (7 tiles) leaves "Low" alone; Overview's six tiles take about 390px | `KpiTile.tsx` `STRIP_COLUMNS` (UIF); `Overview.tsx:4517-4530` |
| 19 | `bg-accent-bar` is `linear-gradient(90deg, primary, accent)`; 11 users remain after UIF's `BarList` fix | `webui/tailwind.config.js:210` |
| 20 | Disabled primaries on idle forms: Investigate "Run investigation" disabled while empty; the type-aware error "Enter a {type} value to investigate." (`role="alert"`) already exists | `Investigate.tsx:445-452`, `:561-563`, `:594-599` |
| 21 | Models puts its strip above the tabs; Metrics and Auto-tuning below | `Models.tsx:221-233` |
| 22 | Knowledge lists resolved cases by `resolved_case:<case_id>` (no `title`); a "Vector dimensions 256" tile. No resolved-case, seed or runbook document carries `added_at` (only imports stamp it); in the seeded Demo 0 of 70 do | `tools/rag.py:2896-2919`, `:4010-4022`; `tools/vectorstore.py:119-148`; `Knowledge.tsx:985-1030`, `:1760-1763` |
| 23 | No count on Approvals in the rail. The rail already carries one numeric badge (the AI count on Case Manager) from an entry-safe store. `ProposalStore.list` is fail-soft and its `pending` filter returns `pending` and `applying` | `NavSidebar.tsx:157-168`, `:468-500`; `investigations/count.ts`; `stores/proposals.py:422-437`, `:474-484` |
| 25 | `px-1.5 py-0 text-2xs` badge overrides in UIX files (Cases, RuleSheet `:827`, shift widget `:247`, `:279`) | grep |
| 27 | Icon sizes drift for one role; relative times (`humanizeAge`) carry no full instant (65 call sites, 30 in UIX files) | sweep 27; grep |
| 28 | "Demo Mode" spelling; Title Case persona labels; "Platform-defined role" in every built-in Roles row; "organization", "authorized" in UIX copy | `agents/personas.py:50-184`; `Roles.tsx:313-316`; `Memory.tsx:159`; `Docs.tsx:190` |
| 29 | Breadcrumb leaf is the group label for a page whose id is also its group's id | `AppShell.tsx:1290-1292`; `registry.tsx:311-320`, `:432-439` |
| 30 | Arbitrary widths in UIX files (`min-w-[...]`, `max-w-[...]`) | sweep 30 |

UIF primitives this spec adopts (`r19/uif` at `07a1f17f`): `@/lib/time` (`formatEventTime`, `formatClock`,
`formatDay`, `formatDayTime`, `formatRelative`, `formatRange`, `timeHeader`, `toZonedParts`, `fromZonedInput`,
`zoneLabel`, `zoneName`, `addDays`, `startOfDay`; `formatTimestamp` now lives here, prints the viewer's zone read
from `<html data-viewer-zone>`, and is re-exported by `@/lib/format`); `soc/appearance.ts` (`useViewerZone`,
`useTimeFormat`, `useTableDensity`, `TIME_ZONE_PREF_KEY`, `TABLE_DENSITY_PREF_KEY`); `soc/components/TimeText.tsx`
(`kind` `event | dayTime | day | clock | relative`; a relative or clock reading carries the full instant as
screen reader text, and `detail` adds the shared tooltip on hover and focus; never a native `title`);
`TimeRangePicker` props `presets`, `calendar` (`CALENDAR_PRESETS`: `now/d`, `now-1d/d..now/d`, `now/w`,
`now-1w/w..now/w`, `now/M`), `custom` (a date and a time field per end, emitting ISO bounds and a `formatRange`
label), `zone`, `chrome`, and `resolveRange(range, nowMs, zone)`; `@/ui/side-sheet` (`SideSheet kind`,
`SideSheetContent width`, `useInspectorBeside`); `SHEET_WIDTH` `sm | default | record (35rem) | lg | wide (46rem)
| xl (56rem) | full`; `Badge size="sm"`; `CaseStatus {status, size}` and `severityBand` in `badges.tsx`;
`DemoNotice`; `BarList` fill `bg-chart-1`; the `KpiStrip` rung.

Baseline smoothness (production build, medians of 3, seeded Demo of 77 cases):

| Page | Cold load to ready | Warm route: header present | Warm route: ready | 4x CPU: ready | CLS (load) | Longest task |
|---|---|---|---|---|---|---|
| Overview | 320 ms | 241 ms | 241 ms | 675 ms | 0.002 | 93 ms |
| Cases | 112 | 150 | 220 | 642 | **0.065** | 102 |
| Case Manager | 201 | 149 | 190 | 412 | 0.027 | 0 |
| Logs | 236 | 157 | 246 | 672 | 0.016 | 98 |
| Audit | 118 | 153 | 191 | 353 | 0.004 | 0 |
| Metrics | 230 | 144 | 173 | 374 | 0.002 | 0 |
| Standup | 302 | 160 | 202 | 412 | 0.002 | 61 |
| Knowledge | 245 | 210 | 211 | 502 | 0.002 | 86 |
| Sources (SRC) | 150 | 156 | 174 | 336 | **0.106** | 0 |
| Runbooks (TRIAL) | 141 | 153 | 194 | 380 | 0.063 | 0 |
| Chat (backlog) | 242 | 158 | 164 | 392 | **0.105** | 0 |

INP probes: Cases sort 96 ms, row checkbox 64 ms, search keystrokes 48 ms; Case Manager tab switches 56 ms. The
warm route's header time is dominated by the route transition: the outgoing page runs a 120 ms exit tween before
the next mounts (`components/motion/PageTransition.tsx`, `AnimatePresence mode="wait"`; `variants.ts:72-76`). The
"ready" signal of these probes was the visible-loader rule that 7.3 replaces; the "before" column of `MEASURE.md`
is re-measured with the 7.3 script.

## 3. User flows

1. **Moving between pages.** An analyst clicks Cases in the rail. The Cases header shows within 100 ms (no exit
   wait), the strip's seven tiles are already there, each with a muted loading numeral and "Loading" under it, the
   rows land, no element moves. Focus is on the page's main landmark (`#socMain`, unchanged).
2. **Reading a time.** Every time on a UIX page reads in one order with its zone ("12 Dec 2026, 21:26 UTC+1", or
   a clock under "Time (UTC+1)"). The analyst switches Settings, Account, Appearance, Time zone to UTC and every
   record time follows at once, Audit included. Some readings keep the zone the server used, and say so: chart
   buckets the server counted in UTC (metric trend hovers, the Human vs AI mix, the rule sheet chart, Agent
   effectiveness day labels) read "UTC"; a chat case snapshot reads UTC so it reads the same for everyone; Team
   days and the person sheet's event times read in the SLA time zone the days are counted in; chat charts keep
   the axis zone their answer names.
3. **An absolute window.** On Audit the analyst opens the range menu, picks Yesterday (calendar ranges) or Custom,
   enters From 11 Dec 09:00 and To 11 Dec 17:00 (the form names the zone), Apply; the trigger reads "11 Dec 2026,
   09:00 to 17:00 UTC+1"; Back returns to the previous range.
4. **Team over a quarter.** On Team activity the analyst picks Custom, enters 1 Aug to 30 Nov as days (no time
   fields); the page keeps the last 92 days, the trigger reads "31 Aug to 30 Nov 2026, days in Asia/Kolkata", and
   a warning says the range was shortened.
5. **Work waiting.** A responder sees "2" on Approvals in the rail (hidden text "2 approvals waiting"), opens it,
   approves one; the badge reads 1 within a second.
6. **Phone.** At 390px the Cases strip ends with "Low" spanning both columns; the Overview shows four tiles and
   "Show all figures (6)".
7. **Reduced motion.** With the OS setting on, routes, tabs and sheets cross-fade only; nothing slides.

## 4. Backend contracts

UIX adds no config field, no constant, no KV namespace, no index, no table, no audit action and no model call.
Five additive pieces:

### 4.1 `GET /api/nav/counts` (new router `backend/app/api/routes_nav.py`)

- Permission: `require_permission("proposals", "read")` (passes `test_read_routes_declare_authz` with no list
  edit). The Console calls it only for a viewer with `proposals:read`.
- Request: none. Response model `NavCounts` (defined in `routes_nav.py`, not `models.py`): `approvals: int` (the
  proposals waiting for a decision: `pending` or `applying`, the set the Approvals page's Pending view shows).
- Computation: `len(await state.proposals.list(status="pending"))` (that filter returns `pending` and `applying`;
  the store's read-time projection reports a lapsed row as `expired`, so it is not counted). No
  `sweep_expired()`: a read never writes. Demo-aware through `state.proposals` as `GET /api/proposals` is.
- Errors: `401` (auth on, no session), `403 forbidden` (the shared `require_permission` body). The store read is
  fail-soft (`_load` returns `[]` on an exception), so a broken store answers `{"approvals": 0}`, as the Approvals
  page shows no rows then. Never `500`.
- Not audited (a read). No server cache; the Console polls (5.1). The docstring states it is the navigation's
  count and never writes.

### 4.2 `GET /api/rag/documents`: additive `case_label` and `case_closed_at` (`backend/app/api/routes_rag.py:163-170`)

- For each document whose `source == "resolved_case"` and whose `document_id` starts with `resolved_case:`, add
  `case_label: str | None` and `case_closed_at: str | None` (ISO). Other documents carry neither key.
- Only when the caller also holds `cases:read` (`await has_permission(request, "cases", "read")`,
  `api/deps.py:1056`); otherwise both are `None` and no case is read.
- Which cases: the documents carry no time (`added_at` is stamped only on imports, `tools/rag.py:4010-4022`) and
  case ids are random, so the route asks the case store for the most recently updated closed cases. New helper
  `backend/app/api/case_labels.py`, `async def resolve_case_labels(store, case_ids: set[str], *, visible:
  Callable[[Case], bool] | None = None, limit: int = 200, deadline_s: float = 0.3) -> dict[str, CaseLabel]` with
  `CaseLabel = TypedDict("CaseLabel", {"label": str | None, "closed_at": str | None})`:
  - two reads run together under one `asyncio.wait_for(deadline_s)`: `store.list(status=s, sort_field=
    "updated_at", sort_order="desc", limit=limit)` for `s` in `TERMINAL_CASE_STATUSES` (`resolved`, `closed`);
    `updated_at` is an allowed sort on both stores (`routes.py:6926`);
  - the two pages merge, the `limit` newest by `updated_at` (ties by `case_id`) are kept, and an entry is returned
    for each whose `case_id` is in `case_ids` and which `visible` accepts;
  - `label` is `case.case_number` when non-empty, else `None` (never the internal id); `closed_at` is the instant
    the case became terminal by the rule of `engine/metrics._resolved_dt` (the first terminal transition in
    `status_history`, else `updated_at`), as ISO;
  - a timeout or an exception returns `{}` (logged at warning): every label and date stays `None`.
- Row scope: when row-level data scope applies to the caller (`engine.chat_starters.object_scoped(state, role)`,
  the rule `routes.py:4398-4408` and `routes_metrics.py:1421` use, fail closed), `visible` is
  `can_object(user, "cases", "read", case, rbac_config=state.prefs.rbac)` with any exception reading `False`.
- Store: `state.cases` (Demo-aware). No projection: the case repository has no projecting list read, so the two
  reads return whole cases, at most 400, the size of two Cases pages (known limitation).
- Plain text (#9): the label is a case number. The precedent projection (`tools/rag.py`) and its stored metadata
  are untouched.

### 4.3 Persona labels (`backend/app/agents/personas.py`)

Sentence case, labels only (ids unchanged; no test pins them, verified by grep; labels reach no prompt,
`pipeline.py:1459` logs `persona.id`):

| id | From | To |
|---|---|---|
| (generalist) `:50` | Generalist Analyst | Generalist analyst |
| `cloud_identity` | Cloud Identity Analyst | Cloud identity analyst |
| `identity_access` | Identity & Access Analyst | Identity and access analyst |
| `web_application` | Web Application Analyst | Web application analyst |
| `network_recon` | Network / Recon Analyst | Network and reconnaissance analyst |
| (data protection) `:145` | Data Protection Analyst | Data protection analyst |
| (malware) `:166` | Malware / EDR Analyst | Malware and EDR analyst |
| (threat intel) `:184` | Threat-Intel Analyst | Threat intelligence analyst |

### 4.4 Demo Inbox (`backend/app/engine/demo_inbox.py`, new; `backend/app/state.py`)

`build_demo_notifications(seed: int, now_millis: int, cases: list[Case], recipients: list[str]) ->
list[InAppNotification]`, pure and deterministic. Cases are those with a non-empty `case_number` and an
`origin_role` that is not `event` (`getattr`, so it compiles before EVR's field exists), ordered by `case_number`.
Four items, `created_at` at now minus 1 day 3 h, 2 h 10 min, 26 min and 4 min (built oldest first):

| n | category | title | body | case | state |
|---|---|---|---|---|---|
| 1 | `system` | Demo mode is on | Agent activity is demo data; sign-ins and settings changes are real. | none | `read` |
| 2 | `assignment` | {case_number} was assigned to you | {title, cut to 80 characters} | the first open case | `seen` |
| 3 | `mention` | A teammate mentioned you on {case_number} | Can you check the outbound connections on this host before we close it? | the first escalated case not used by item 2 | `unseen` |
| 4 | `case_escalated` | {case_number} was escalated | The agent escalated it for an analyst: {title, cut to 80 characters}. | the next escalated case | `unseen` |

- Ids `ntf-demo-{seed}-{n}-{recipient}`; `case_id` and `ref` `{"demo": true}` set for the case items; `url` stays
  `None` (the Inbox opens a case by `case_id` and never uses `url` as an href, `Inbox.tsx:16`, `:248-253`). An item whose case does not exist in the seed is left out (never a placeholder).
- No `approval` item: no code path emits `NotificationCategory.APPROVAL` (grep of the emitters), so the Demo shows
  only what the product sends.
- `state.py` gains `_seed_demo_inbox(self, demo_stack, cases, seed, now_ms) -> int`, defined directly after
  `_seed_demo_runbook_trial` and called in `_enable_demo_unlocked` only, on the line directly after
  `await self._seed_demo_runbook_trial(demo_stack, list(seeded_counter_cases), new_demo.seed, now_ms)`
  (`state.py:4179` on `c8cf92ca`) and before the funnel comment. `reset_demo` already disables and re-enables
  through `_enable_demo_unlocked` (`state.py:4294-4312`), so a reset re-seeds once into a fresh Demo inbox. If EVR's
  Demo seed lands at the same spot, the order is TRIAL, EVR, UIX; whoever merges second keeps all three calls.
- Recipients: with auth on, `await self.users.list()` sorted by username, at most 50; with auth off
  (`not self.secrets.auth_enabled`), the `default` bucket (`stores/inbox.py:69-73`). One `demo_stack.inbox.fanout`
  call writes everything: its recipient list is the (item, recipient) pairs item-major, oldest item first, and the
  `build` closure returns the next pair's notification, so one read-modify-write stores all and the newest item
  lists first. Never the real inbox. Never raises (a failure logs a warning and returns 0).
- Existing Demo pins unchanged (the Demo inbox was empty; the builder greps `demo_stack.inbox` and `inbox` in
  `tests/test_demo*` and re-pins in the same change if one counts it).

**As built after the Round 19 integration review (DEMO-7).** The table above is the plan. Every item now says what the
seed holds, and the Demo inbox follows what the product sends:

- The assignment goes only to the account that owns the open case it names, titled "{case_number} was assigned to
  you" and dated when the owner took the case (the instant its Team activity row records). It follows the meaning of
  the Inbox's Assignments category ("A case was assigned to you"); a live case assignment writes no Inbox item (the
  product writes that category when an AI run replaces a close and for an auto-close review disagreement). Nobody is
  told about a teammate's assignment. The seeded cases are owned by the Demo teammates, so the stock Demo has no
  assignment item.
- The mention is a real message on the case's thread by a teammate (the case's owner, else one the seed chooses),
  mentioning the accounts it is sent to and never its own author, titled "{author} mentioned you on
  {case_number}", with `ref` carrying `message_id`. Its words ask about the host only on a host case. The seed writes
  what the thread route writes beside it: the post's audit row, the case's "commented" activity entry and one
  delivery row per mention notice. With auth off there is no account to mention, so there is no mention.
- The escalation is dated when the case was escalated, and the system line at the enable instant lists first.

So the seeded Demo shows three items per account with auth on (system, mention, escalation) and two with auth off
(system, escalation). `samples/demo-inbox.json` is the as-built capture.

### 4.5 `GET /api/roles`: additive `modified_builtin_roles` (`backend/app/api/routes.py:6374-6406`)

`modified_builtin_roles: list[str]`, next to `matrix` in the same return: the built-in role names whose resolved
grants differ from the built-in defaults, computed as `[r for r in DEFAULT_MATRIX if norm(resolved[r]) !=
norm(defaults[r])]` with `resolved = resolve_matrix(rbac)`, `defaults = resolve_matrix(None)` and `norm` mapping
each resource to its sorted action set (an absent resource is an empty set). Read-only; no audit. The Roles page
marks those rows (5.12).

## 5. Console design

### 5.0 Rules every UIX page follows

- **Times.** A record time goes through `useTimeFormat()` or `TimeText` in the viewer's zone, the zone printed; a
  clock cell sits under `timeHeader(label)`. A relative time is `<TimeText kind="relative" value=... />` (the full
  instant reaches screen readers; add `detail` where it stands alone outside a table, for the hover). A calendar
  date the server gives as `YYYY-MM-DD` (Team days, What's new dates) is `formatDay(date, { zone: 'utc' })`, so it
  never shifts a day. **A server zone stays**: an instant the server bucketed in UTC, or a shared artefact, is
  formatted with `{ zone: 'utc' }` and its axis or line names UTC: `MetricHoverTrend.bucketWhen`, `widgets/mix.tsx`
  `humanVsAiTick`, `AgentEffectiveness.tsx` `dayLabel`/`dayRangeLabel`, `case-snapshot.ts` `snapshotTime`, and the
  rule sheet chart ("times in UTC", unchanged). The two IANA-zone computations stay as they are (5.6, 5.16).
  `formatTimestamp` (zone-aware since UIF) stays allowed in non-React helpers and CSV text; a UIX page component
  reads `useTimeFormat()` so it re-renders when the zone changes.
- **Status and severity.** A case status is `CaseStatus` (`sm` in rows, `md` in headers); an ended case keeps its
  outcome badge; severity in a row is `SeverityWord` (5.3; the one grammar is an orchestrator decision, section 12).
- **Badges.** A dense badge is `Badge size="sm"`; no hand padding.
- **Sheets.** A record reader beside a list is `SideSheet kind="inspector"`; an editor or a confirmation
  `kind="task"`; a destination opened over another surface (the rule sheet) stays a modal `Sheet`. Widths by name.
  The primitive does not choose where focus lands on open: each inspector keeps its own `onOpenAutoFocus`
  (`SideSheetContent` passes it through) and its own `onCloseAutoFocus`.
- **Tables.** A raw table in a UIX file reads the viewer's density through the new hook
  `soc/hooks/useRowPad.ts` (`useRowPad(): '' | 'py-1'`, `'py-1'` when `useTableDensity() === 'compact'`, the
  `DataTable` compact rhythm), appended last to each body cell's `className` (`cn`/tailwind-merge resolves it).
  Applies to `AuditTable.tsx`, `Metrics.tsx:1447`, `RuleSheet.tsx:765` and `team/PersonSheet.tsx:325`.
- **Strips.** A page's strip uses `useStripDensity()` (new, `soc/components/strip-density.ts`): `compact` below
  768px, `comfortable` from 768px. `density="compact"` is removed from page strips.
- **Demo.** `DemoNotice` with the page's own sentence; no amber Demo badge on a panel title.
- **Loading.** A header count never shows a number before its data: it reads "Loading {noun}". A KPI tile on a
  first load shows `value={<LoadingNumeral />}` with `sub="Loading"`: `soc/components/LoadingNumeral.tsx` (new,
  the Runbooks shape promoted: `inline-block h-[0.9em] w-12 animate-pulse rounded bg-muted align-middle
  motion-reduce:animate-none`, `aria-hidden`); a tile whose figure is being replaced keeps KpiTile `pending`. On a
  failed first load each tile reads the dash, with no sub, and the page shows `LoadError`. A blocking
  `LoadingState` renders `invisible` (geometry kept, nothing announced) for its first 200 ms, then shows (new hook
  `soc/hooks/useDelayedFlag.ts`, `useDelayedFlag(active: boolean, ms = 200): boolean`). A refresh with content on
  screen keeps the content and shows `LoadingBar`.
- **Empty.** The shared `EmptyState` (icon tile, title, one line, at most one action); copy per page below.
- **Errors.** The shared `LoadError` with the page's title sentence and Retry; never a raw server string outside a
  code block.
- **Phone (390px).** No horizontal page scroll; header actions keep `PageHeader`'s own stacking and wrapping
  (no page adds a third header action); rows stack; 44px targets for row controls.
- **Dark theme.** Only tokens; no new colour; the design gates must pass in both themes.
- **Widths (sweep 30, where cheap).** A sheet width is a `SheetContent` or `SideSheetContent` name, never
  `max-w-[...]`. Other arbitrary widths in UIX files stay unless the file is edited for another reason, then they
  move to a scale step.
- **Icons.** 12px beside 12px text, 14px beside 13 to 14px text, 16px in buttons; UIX fixes the files it edits.
- **Spelling.** British in copy: "organisation", "authorised", "customise", "normalised", "colour", "behaviour"
  (D26). Identifiers, API values and CSS names unchanged.

### 5.1 Shell (`AppShell.tsx`, `components/NavSidebar.tsx`, `top-bar-fold.ts`, `SystemUpdateControl.tsx`)

Top bar (sweep 9):
- `ReleaseBadge` is neutral: `badgeVariants({ variant: 'outline' })` for Testing and Stable; `warning` only when
  `release.mismatch` or `!release.provenanceComplete`. Words unchanged ("v0.2.1 · Testing").
- The source notice leaves the bar. The body of `UpstreamSourceNoticeButton`'s popover (title, sentences and the
  two links, text unchanged) moves into a new `UpstreamSourceNoticeSection({ notice })` in `AppShell.tsx`;
  `ReleaseBadge` takes `sourceNotice?: UpstreamReleaseNotice | null` (passed only when `showSourceNotice` holds,
  `AppShell.tsx:1105-1110`) and renders that section after the context paragraph, separated by the popover's
  border-top. While a notice exists the chip shows a 6px `bg-primary` dot at its top right (aria-hidden) and its
  accessible name ends ", source update noticed". `UpstreamSourceNoticeButton` is deleted, with its inline
  (`:1758-1760`) and compact-sheet (`:1950-1958`) uses. `top-bar-fold.ts` drops `source` from
  `TOP_BAR_FOLD_ORDER` and `TOP_BAR_FOLD_HIDDEN`.
- "Updates unavailable" leaves the bar, never its explanation. `SystemUpdateControl.tsx` exports
  `systemUpdateUnavailableCause(upgrade): 'unsupported' | 'unreadable' | null` next to
  `systemUpdateTriggerPresentation`, with the same predicates in the same order (`unsupported`: a status whose
  capability is not supported and needs no bootstrap; `unreadable`: the `connection === 'unavailable'` branch).
  When the cause is not null and `canApplySystemUpdates` holds (the control's own gate, `AppShell.tsx:1048-1050`
  over `canUseSystemUpdateControl`, `:300-306`):
  `showSystemUpdateDirect` and the compact-sheet row are false; AppShell still mounts `<SystemUpdateControl
  trigger="none" returnFocusTo={releaseBadgeRef} ... />` (new props: `trigger?: 'button' | 'none'`, default
  `button`, where `none` renders the sheet and the confirm dialog without the button; `returnFocusTo` is the
  element focus returns to when the sheet closes and no trigger exists); and the release popover shows a row
  "System updates" with "Unavailable on this deployment" (`unsupported`) or "Update status could not be read"
  (`unreadable`) and a ghost `size="sm"` button "Why" that closes the popover and calls
  `deploymentUpgrade.setProgressOpen(true)`, opening the existing sheet with its blockers and remediation. Every
  other update state (Review vX, Update failed, Enable updates, Updated, Check updates, in progress) stays where it
  is.
- The Demo chip is unchanged (the only amber Demo signal).
- The phone controls sheet's section titles lose `uppercase tracking-*` (`AppShell.tsx:1902`, `:1946`, `:1980`,
  `:2010`) and become `text-xs font-medium text-muted-foreground`; the health popover's `text-[11px]` becomes
  `text-2xs` (UIX.json AppShell entries to 0).
- Docs this contradicts are updated: `docs/operations/upgrades.md:1052` and `docs/administration/settings.md:333`
  (UIX, section 9: "a Source available section in the release badge's popover, marked by a dot on the badge");
  `AGENTS.md` section 8 and `docs/HANDOFF.md:280` (REC); `docs/development/ui-standard.md:1913-1916` (the top bar
  fold order; UIX proposes the sentence, INT applies it).

Breadcrumb (sweep 29): the leaf is the child's label when the page id is also a child id:
`const pageLabel = NAV_CHILDREN.find((c) => c.id === page)?.label ?? navItem(page)?.label ?? navLabel(page)`
(import `NAV_CHILDREN` from `./nav`). Chat reads "Agentic SOC / Chat", Inbox "Agentic SOC / Inbox".

Navigation count (sweep 23): Approvals only. Case Manager already carries the AI count, the Review count lives in
the Case Manager's scope control and the Inbox count on the bell, so each figure keeps one home.
- Entry-safe core `soc/nav-counts/count.ts` (mirrors `investigations/count.ts`): module state `{ approvals: number
  | null }`, `setNavCounts(next)`, `clearNavCounts()`, `requestNavCountsRefresh()`, and `useNavCount(item:
  'approvals', enabled: boolean): number | null`, which loads `./poll` with `import()` after first paint while
  enabled.
- Lazy `soc/nav-counts/poll.ts`: `GET /api/nav/counts` now, then every 60 s while `document.visibilityState ===
  'visible'`, immediately on becoming visible, and on `requestNavCountsRefresh()`; a network or 5xx failure keeps
  the last value; a `401` or `403` clears the count and stops polling until the next enable.
- `NavSidebar.tsx`: generalise `ai` to `count` per item: Case Manager uses the AI count, Approvals uses
  `useNavCount('approvals', hasPermission('proposals','read'))`; the same two badge spans render for either (rail
  pill "9+" above 9; drawer and phone sheet the full number); `null` and 0 render nothing. Hidden text in
  `ActivityDescriptions`: "{n} approval waiting" / "{n} approvals waiting".
- `Approvals.tsx` calls `requestNavCountsRefresh()` after an approve, reject or bulk reject succeeds.

Entry budget (CR-28): the only entry-path changes in UIX are this core, the two `NavSidebar` lines and the top bar.
The orchestrator owns the round's allocation; the requests on record are:

| Package | Entry-path change | Requested |
|---|---|---|
| UIF (base) | merged primitives | measured stamped by INT on the merged base (the UIF worktree's last build, `07a1f17f`, wrote a 318,103 B entry file) |
| EVT | `logs` deep-link keys in `router.tsx` | 80 B (events SPEC 5.10) |
| SRC | `sources` router entry and the wizard's import | 64 B (sources SPEC 9.3) |
| TRIAL, EVR | none | 0 B |
| UIX | nav-count core, `NavSidebar`, top bar | 150 B |

UIX measures stamped at its base and final commit and stays within its allocation and the 318,986 B budget. If it
does not fit, the count renders in the drawer and phone sheet only (the rail's lazy interaction layer), and the
rail pill is a known limitation.

### 5.2 Overview (`pages/Overview.tsx`, `components/KpiDrilldownPanel.tsx`)

- Header help (sweep 14): "The Cyber Defence Center for the range you pick: what needs attention now, how the
  agent and the team are doing, and what it cost. Select a figure to see how it is calculated."
- Loading (CR-26): the blocking ring (`:4314-4320`, `LoadingState layout="page"`) goes. While `loading &&
  !firstLoadSettled` the page renders its header, the strip with `LoadingNumeral` tiles and each panel's frame with
  its own delayed `LoadingState layout="panel"`, in the same `containerClass`.
- Phone strip (sweep 15): below 640px the six-cell strip shows its first four tiles, then a full-width ghost
  button "Show all figures (6)" (`aria-expanded`, `aria-controls` the strip); expanded it reads "Show fewer
  figures". Not remembered. From 640px every tile shows.
- Drill-down (`KpiDrilldownPanel.tsx`): `StatusBadge` (`:1949`) to `CaseStatus size="sm"`; `SeverityBadge` in rows
  to `SeverityWord`.
- Relative times `:1239`, `:1646` through `TimeText kind="relative"` (where a string is built, `formatRelative`
  plus the full instant in the hidden text of the element that shows it).
- Bars `:517`, `:1979` keep `bg-accent-bar` (solid by 5.15). Chart axis dates via `formatDay(..., { year: 'auto'
  })` where `toLocale*` is used today.
- Calendar ranges: not offered (its reads take `window_hours`, a rolling window; known limitation). The EVR
  open-case counts are applied by INT (5.3).

### 5.3 Cases (`pages/Cases.tsx`) and the new `SeverityWord`

- `soc/components/SeverityWord.tsx` (new): `SeverityWord({ severity, scaleMax = 100, size = 'sm' })`: the band's
  glyph (`semanticIcon(band)`) plus the band word ("Critical", "High", "Medium", "Low", "Info") in the band's
  `-text` token, no border, no fill; unknown reads as the dash. Sizes as `CaseStatus`. It imports `severityBand`
  from `badges.tsx`, `SEVERITY_LABEL` from `semantic-labels.ts:18` and `semanticIcon` from `palette.ts:208`
  (imports only). The `--severity-*-text` tokens on the hovered row (`--panel-hover`) and the selected wash join
  the text pairs of `webui/scripts/gate-contrast.mjs` if they are not measured there yet (both themes).
- Table and phone rows (sweep 3): Status column `<CaseStatus status={c.status} />` (`:1424`, `:2333`; drop the
  `px-1.5 text-2xs` overrides); Severity column `<SeverityWord />`; Outcome stays the filled `OutcomeBadge`. Updated
  column `:1495`, `:2328` through `TimeText kind="relative"`.
- Loading (sweep 13): `headerCount` is "Loading cases" while `loading && cases.length === 0`; the strip always
  renders (`pageEmpty` no longer hides it) with `LoadingNumeral` tiles until the first page lands; on a failed
  first load the tiles read the dash beside `LoadError` "Couldn't load cases". The strip appearing with the data is
  the likely cause of the 0.065 CLS (inference; the script confirms it drops to at most 0.02).
- Demo (sweep 11): the amber "Demo" badge on the queue panel title (`:2091-2093`) is replaced by `<DemoNotice>These
  cases are synthetic, not from a real environment.</DemoNotice>` above the table; bulk refusal copy "Bulk changes
  are off in Demo mode. Open a case to change it." (`:2210`).
- Strip (sweep 15): seven tiles at 390px end with "Low" spanning both columns (5.15).
- EVR adoption (`caseMemberCount`, `compact=true`, `activity=exclude`) is not in UIX: those names exist only on
  EVR's branch. INT applies the three call sites (Cases tiles and rows, `Investigate.tsx`, the Overview's open-case
  counts) after merging EVR, with a test (section 11).

### 5.4 Standup (`pages/Standup.tsx`)

- Attention queue rows: `StatusBadge` (`:711`) to `CaseStatus`; severity chip to `SeverityWord`. Relative times
  `:285`, `:997`, `:1091`, `:1150` through `TimeText kind="relative"`.
- "Show all 15" stays a disclosure button: `variant="ghost" size="sm"` with a trailing `ChevronDown` (14px) that
  rotates 180 degrees when expanded (`motion-safe:transition-transform`).
- Strip density through `useStripDensity()`. Calendar ranges: not offered (shift handoff windows in hours; known
  limitation).

### 5.5 Metrics, Cost and the analytics pages

- Metrics LLM spend panel (`Metrics.tsx:857`, sweep 10): "Open Cost" uses the panel link grammar: `RouteTextLink`
  gains `variant?: 'inline' | 'panel'`; `panel` applies `PANEL_LINK_CLASS` from `@/design-system/panel-link` and
  appends the decorative `ArrowRight` (14px, aria-hidden).
- Metrics loading: the page-level ring (`:685`) is replaced by the strip with `LoadingNumeral` tiles and each
  panel's own delayed `LoadingState layout="panel"`. The lifecycle timing table (`:1447`) reads `useRowPad()`.
- Metrics age bars (`:1853`) solid (5.15).
- Cost (sweep 4): the Total cost tile passes `context` only when no delta is shown. The rung (UIF) makes "$0.4480"
  and "149K" one size. Cost's client-built hourly and daily buckets (`:445`, `:448`) use the viewer zone through
  `formatClock`/`formatDay`.
- `AgentEffectiveness.tsx` (`dayLabel`, `dayRangeLabel`, UTC report days) and `AgentOutcomeReview.tsx` (2 date
  lines) through `@/lib/time`, the UTC ones with `{ zone: 'utc' }` and the line "UTC days"; TRIAL adds one link row
  to `AgentEffectiveness.tsx`; UIX touches only date lines there. `MetricHoverTrend.tsx` `bucketWhen` through
  `formatDay`/`formatDayTime` with `{ zone: 'utc' }` (output unchanged in meaning: "12 Dec, 14:00 UTC").
- Calendar ranges: not offered on Metrics, Cost and Agent effectiveness (`useAnalyticsWindow` sends
  `window_hours`; known limitation).

### 5.6 Team activity (`TeamActivity.tsx`, `team/**`)

- Range (sweep 1): `TeamRangeControl.tsx` is deleted. The header uses `TimeRangePicker chrome="command"
  presets={TEAM_RANGES} custom="days"` (the days mode, below), with `TEAM_RANGES` (in `team-format.ts`): Today
  `now/d` to `now`, Yesterday `now-1d/d` to `now/d`, Last 7 days `now-7d` to `now`, Last 30 days `now-30d` to
  `now`, each carrying its server token (`today`, `yesterday`, `now-7d`, `now-30d`).
- Days mode (`custom="days"`): `TimeRangePicker`'s `custom` prop becomes `boolean | 'days'` (a contained edit in
  UIF's file, section 12). In `'days'` the form shows a date field per end and no time fields; Apply emits `from` =
  the start of the From day and `to` = the start of the day after the To day, both in the form's zone, with the
  same validation ("The start must be on or before the end."). Fallback if not signed off: Team keeps `custom` and
  sets its own label from the day tokens; the form then shows a muted line "Team counts whole days; times are
  ignored."
- Mapping, picker to server: a preset sends its token. A custom range sends `${a}..${b}` with `a =
  toZonedParts(range.from, zone).date` and `b = toZonedParts(ms(range.to) - 1, zone).date`; in days mode `to` is a
  day start, so `- 1` lands on the To day itself (30 Nov to 1 Dec 00:00 gives `b = 2026-11-30`).
- Mapping, URL token to picker (a link or a reload): `today`, `yesterday`, `now-7d`, `now-30d` select their preset;
  `A..B` (two `YYYY-MM-DD` dates) becomes `{ from: iso(fromZonedInput(A, '00:00', zone)), to:
  iso(fromZonedInput(addDays(B, 1), '00:00', zone)) }` with the label below; anything else falls back to Today.
- Label: Team writes the trigger label from the day tokens and the operator zone the response names: "1 Aug to 30
  Nov 2026, days in Asia/Kolkata" (both ends through `formatDay(token, { zone: 'utc' })`, so a date never shifts;
  the first end drops its year when both ends share it).
- Over 92 days: the page keeps the last 92 (`a' = b - 91 days`), rewrites the URL token and the trigger label to
  the kept range, and shows `Callout intent="warning"` "Team activity reads at most 92 days, so it shows the last
  92 days of the range you picked."
- Zone line: when the response's operator zone differs from `zoneName(viewerZone)`, a muted line under the header:
  "Days are counted in {zone}, the SLA time zone." (plain text).
- Dates: day labels `formatDay(isoDate, { zone: 'utc', year: 'auto' })` (the two `en-GB` UTC formatters at
  `team-format.ts:85-91` go). The person sheet's event times keep `eventClock(timezone)` in the operator zone, so an
  event and the day that counted it agree, and the sheet names it ("Times in Asia/Kolkata"). `eventClock`'s two
  `Intl.DateTimeFormat` calls stay in the ratchet with a reason (the IANA zone `@/lib/time` does not offer).
  `TeamActivity.tsx:232` (`title={new Date(...).toLocaleString()}`) becomes `TimeText kind="relative" detail`.
- Person sheet: `SideSheet kind="inspector"` with `width="xl"` (56rem, as today); it keeps its `onOpenAutoFocus`
  that focuses the title (it opens from a click) and its `onCloseAutoFocus`; its per-day table reads
  `useRowPad()`.
- Demo: `<DemoNotice>Showing Demo work.</DemoNotice>`.

### 5.7 Audit log (`Audit.tsx`, `components/audit/**`)

- Range: `TimeRangePicker size="sm" chrome="command" presets={AUDIT_RANGES} calendar custom`. Quick ranges and
  custom ISO bounds go to the server as today. A calendar range is resolved in the viewer's zone before it is sent,
  because the Audit route rounds date math in UTC (`routes_audit.py:315-350`): `auditQuery(view)` replaces any bound
  holding a rounding (`/`) with the ISO instant from `resolveRange(view, now, zone)`; the view and the URL keep the
  token, so the trigger reads "Yesterday" and Back works. `AuditCustomRange` and its tests are deleted.
- Zone: `readZone`, `writeZone` and `TIMEZONE_STORAGE_KEY` are deleted; the zone is `useViewerZone()`. The Time
  header menu (`AuditTable.tsx:124-137`) keeps "Show times in" with "UTC" and "Local time ({zoneLabel('local')})";
  choosing one calls `patchMisc({ [TIME_ZONE_PREF_KEY]: zone })` and the menu shows a muted line "Applies to every
  page." The scope line keeps "times in UTC" or "times in local time (UTC+1)". `formatMinute` (`audit-model.ts:359`)
  and the inspector's times use `@/lib/time`.
- Migration (CR-35): on first load, if `localStorage['soc.audit.timezone'] === 'utc'` and the viewer's
  `UserPrefs.misc` has no `time_zone`, the page shows one `Callout` above the table: "Audit times now follow your
  Appearance time zone (local time, UTC+1). You chose UTC on this page before." with "Use UTC everywhere"
  (`patchMisc({ time_zone: 'utc' })`) and "Keep local time"; either action, or any stored `time_zone`, deletes the
  key; a key reading `local` is deleted silently. Storage access is wrapped in try/catch.
- Inspector (CR-07): `AuditInspector` moves onto `SideSheet kind="inspector"` and `SideSheetContent width="record"`.
  Deleted: the `modal` prop on the root, the role spread, `onInteractOutside` and the Escape guard (the primitive
  does these). Kept: `onOpenAutoFocus` with `focusTitleOnOpen` (focus to the title only for a click, Enter or the
  modal form; J and K keep focus on the row), `onCloseAutoFocus`, `aria-labelledby`, `data-audit-inspector`, and the
  close button classes (36px, 44px on a phone). The page computes `modal` with `useInspectorBeside()` so both
  agree. J/K paging and hash replacement are unchanged.
- Density: `AuditTable` body cells append `useRowPad()`.
- Demo: `<DemoNotice>Agent activity is demo data; sign-ins and settings changes are real.</DemoNotice>` (replaces
  `:839-842`).

### 5.8 Entity investigation (`Investigate.tsx`)

- Lookback (sweep 1): the `Select` is replaced by `TimeRangePicker presets={LOOKBACKS}` (Last 24 hours
  `now-24h`, Last 7 days `now-7d`, Last 30 days `now-30d`, `to` `now`) inside `<div role="group"
  aria-labelledby="investigate-lookback-label">` with the visible label "Lookback". The value sent stays the `from`
  token; the saved `investigate_lookback` seed is unchanged.
- Run investigation (sweep 20): only the disabled condition changes, to `disabled={loading}` (busy, not idle). The
  existing empty-press path stays as it is: `setEmptySubmit(true)`, `aria-invalid`, `aria-describedby` and the
  sentence "Enter a {type} value to investigate." with `role="alert"`; the press also moves focus to the field.
  While running the button reads "Running".
- Result card: `StatusBadge` (`:233`) to `CaseStatus`; "updated" time (`:216`) through `TimeText kind="relative"`.

### 5.9 Knowledge (`Knowledge.tsx`)

- Resolved cases (sweep 22): rows read "Resolved case {case_label}" when `case_label` is set, else "Resolved case,
  closed {formatDay(case_closed_at)}" when only the date is known, else "Resolved case"; the internal id appears
  only in the document reader's details. The panel orders rows by `case_closed_at` descending (ties by
  `document_id`), unlabelled rows last by `document_id`. Imported documents keep their `added_at` reading through
  `TimeText kind="relative"` (`:330`, `:1027`, `:1349`). Threat intel rows unchanged.
- Strip: "Vector dimensions" is replaced by "Resolved cases" (the count of `resolved_case` documents in the list the
  page already loads; a raw count). The dimension count moves to the Corpus by source panel's model line ("{model},
  {dim} dimensions"). Strip density through `useStripDensity()`; while loading the strip shows `LoadingNumeral`
  tiles (no longer dropped).
- Corpus bars solid (UIF `BarList`).

### 5.10 Memory, Models, Auto-tuning, Baseline, Campaigns

- Memory: `density="compact"` removed; "authorized operator" to "authorised operator" (`:159`); times through
  `@/lib/time` (`:439` relative).
- Models (sweep 21): the strip moves inside the Catalog tab; the provider filter `Select` (`:800` area) sits in a
  `FilterBar` with search "Search models" and the primary filter "Provider".
- Auto-tuning (sweep 7, 12): search plus the state `SegmentedControl` become one `FilterBar` (search "Search
  rules", a primary filter "State" as a `Select`); `RuleLink` gets `target="block"` (5.13); relative times `:869`,
  `:1459`, `:2056` through `TimeText` or `formatRelative`; strip density through `useStripDensity()`.
- Baseline and Campaigns: `BaselineGauge` `text-[...]` (2) to scale steps; badge overrides to `size="sm"`; times
  through `@/lib/time` (Campaigns `:302`, `:604`, `:608` relative).

### 5.11 What's new, Inbox, Approvals

- What's new (sweep 7, 14): the area buttons become a `FilterBar` with search "Search this release" and one
  primary filter "Area" as a `Select` ("All areas", then the areas the release has, at most 10); no weight change
  on selection. Release dates via `formatDay(date, { zone: 'utc' })` (`whats-new/notes.ts`). The header keeps only
  the release line ("Running v0.2.1 · Testing"); the Switch "Show What's new after updates" and the button "Show the
  welcome screen" (`WhatsNew.tsx:141-154`) move to a panel "Welcome screen" at the bottom of the page, the Switch as
  a `SettingRow`-like row and the button `variant="ghost" size="sm"`.
- Inbox: its controls stay in the panel's title row (the Case Manager pattern; there is no search, so no
  `FilterBar`): the scope `SegmentedControl` "Show" (All, Unread), then grouping as a `Select` labelled "Group" with
  "Feed" and "By category" (it replaces the second `SegmentedControl`, `Inbox.tsx:613`), then "Mark all read".
  Relative times (`:203`) through `TimeText kind="relative"`. Demo shows the seeded items (4.4). Empty: title
  "Nothing in your inbox", line "Case escalations, assignments, mentions and finished jobs appear here.", no
  action.
- Approvals: controls in the panel's title row: the status `SegmentedControl` "Show" (Pending, All), then grouping
  as a `Select` labelled "Group" with "None" and "By source or rule" (it replaces the `Switch`, `:947-952`; shown
  while there are proposals, as today). `requestNavCountsRefresh()` after a decision (5.1). Relative times (`:488`,
  `:659`) through `TimeText kind="relative"`. Empty pending: "No approvals waiting", "Proposed tuning and rule
  changes appear here for review."

### 5.12 Roles, Users, Personas, Help Center

- Roles (sweep 28): built-in descriptions from `ROLE_DESCRIPTIONS` in `Roles.api.ts`, next to `ROLE_LABELS`,
  written against `DEFAULT_MATRIX` (`rbac/policy.py:440-521`) and `docs/administration/users-rbac.md:107-114`, each
  shown as "By default: {sentence}":
  - `super_admin`: "every permission, including people, roles and the role-based access switch."
  - `soc_manager`: "every case, source, setting, runbook and approval, plus people, the audit log and the team's
    work."
  - `analyst_tier2`: "works and closes cases, reinvestigates, and runs runbooks."
  - `analyst_tier1`: "works cases and runs runbooks; cannot close a case."
  - `responder`: "works cases, runs runbooks and approves proposed changes; cannot close a case."
  - `auditor`: "reads cases, sources, settings, the audit log and the team's work, and exports the audit log;
    changes nothing."
  A built-in row whose name is in `modified_builtin_roles` (4.5) shows `Badge size="sm" variant="outline"`
  "Modified" after the description, with the help tip "This role's permissions were changed from the defaults.
  The matrix shows what it can do now."
- Users and Roles headers (sweep 14): one primary `size="sm"` ("Add user" at `Users.tsx:348`, the create action at
  `Roles.tsx:345`), the `RefreshButton` as `display="icon"` (`Users.tsx:353`, `Roles.tsx:349`); "Ask about this"
  stays in the help tip. Users relative times (`:322`, `:329`) through `TimeText kind="relative"`.
- Personas: labels from the server (4.3); no Console change beyond rendering.
- Help Center (sweep 10, 14): "Browse all guides" becomes a `PANEL_LINK_CLASS` link with the arrow in the header
  actions (an `<a href>`); "Configure the organisation, access, sources, automation and model controls."
  (`Docs.tsx:190`).

### 5.13 Rule sheet and `RuleLink`

- `RuleLink` gains `target?: 'inline' | 'block'` (default `inline`, unchanged in prose). `block` swaps the link's
  `inline` and `p-0` for `block py-1` (a 16px line plus 8px is 24px; axe measures the element's own box), so a
  host's `truncate` still ellipsises (a block box, not a flex container). Tables and lists where the link stands
  alone use `block` (Auto-tuning, the rule sheet's lists, Standup if present).
- `RuleSheet` stays a modal `Sheet` (Round 14 choice C4 A; it opens over the Case Manager, whose J, K, `[`, `]` and
  Alt+1 to Alt+6 must not hear its keys): `SheetContent size="wide"` (46rem, as today) and the `max-w-[46rem]` class
  removed. Its badge overrides (`:827`) to `size="sm"`; its case statuses `CaseStatus`; its bars solid (5.15); its
  latest-alerts table reads `useRowPad()`; "Last tuned" (`:891`) relative through `TimeText`.
- Rule sheet ranges (CR-08): `calendar` and `custom` turn on. `windowParam` maps the calendar presets to the
  server's tokens: `now/d..now` to `today`, `now-1d/d..now/d` to `yesterday`, `now/w..now` to `this_week`,
  `now-1w/w..now/w` to `last_week`, `now/M..now` to `this_month`; a custom range sends `${from}..${to}` (ISO, which
  `resolve_window` reads). The server resolves calendar periods in the operator zone and returns a label that names
  it (`time_windows._with_zone`); the sheet already shows the server's label (`shownWindowLabel`). A test pins each
  mapping.

### 5.14 Dashboards and widgets (`pages/Dashboards.tsx`, `dashboard/**` except EVR's files)

- Shift widget (`widgets/shift.tsx:247`, `:279`) to `CaseStatus`; `Library.tsx` times to `@/lib/time`;
  `widgets/format.ts`, `executive.tsx` date entries to `@/lib/time` (viewer zone); `mix.tsx` `humanVsAiTick` with
  `{ zone: 'utc' }`; `detection.tsx:271` (the date line only; EVR edits that file's labels and `trend.tsx`,
  `strip.tsx`, `kpi-bindings.ts`, `registry.ts`, `builtins.ts`, which UIX leaves alone).
- "New dashboard" stays the one header action (`size="sm"`, outline) beside the help tip.
- Calendar ranges: not offered on boards (most providers send `window_hours`; known limitation).

### 5.15 Shared fixes UIX makes in shared files (after UIF merged)

- `webui/tailwind.config.js`: remove `'accent-bar'` from `backgroundImage` and add `'accent-bar':
  'hsl(var(--chart-1))'` to `colors` beside `chart-1`. Every `bg-accent-bar` (11 users, including EVR's widget
  files, TRIAL's strips and `LoadingBar`) becomes a solid chart-1 fill with no file edit. A Vitest grep test asserts
  no `linear-gradient` in the config's `backgroundImage` other than `hero-glow`. EVR (`widgets/detection.tsx:117`,
  `:132`) and TRIAL are told their bar screenshots change.
- `soc/components/KpiTile.tsx` (UIF's file; one class, orchestrator sign-off, section 12): in the panel branch of
  `KpiTileGrid`, add `'max-md:[&>*:last-child:nth-child(odd)]:col-span-2'` so an odd last tile spans both phone
  columns for every strip.
- `components/motion/PageTransition.tsx`: enter only. `AnimatePresence` is removed; the keyed `m.div` (now with
  `data-route-transition`) animates `hidden` to `show`: opacity 0 to 1 as a 120 ms tween on `EASE_STANDARD`, y 4
  to 0 on `SPRING_UI`; `pageVariants.exit` is removed and `hidden.y` becomes 4. With reduced motion `MotionConfig
  reducedMotion="user"` keeps the opacity fade only. Tabs (`TabTransition`) keep their exit.
  `motion/__tests__/motion.test.tsx:62-69`, `:84-99` (they assert `pageVariants.exit`) are rewritten in the same
  commit to assert the enter-only variants.

### 5.16 Chat files UIF assigned to UIX

`chat/blocks/BlockCard.tsx` (2 tracked capitals), `chat/report/ExportMenu.tsx` (1): sentence-case 12px labels.
`chat/message/case-snapshot.ts` `snapshotTime`: `formatDayTime(ms, { zone: 'utc' })` (output unchanged: "11 Oct
2026, 14:03 UTC"). `chat/blocks/charts/rebin.ts` is unchanged: its one `Intl.DateTimeFormat` assigns buckets to
periods in the axis's IANA zone (a computation `@/lib/time` cannot do), so it stays in the ratchet with a reason.
`chat/blocks/renderers/CaseListView.tsx:30`: `StatusBadge` to `CaseStatus`, `SeverityBadge` to `SeverityWord`.
`TableView.tsx:227` (EVT owns an import in that file) is applied by INT after EVT merges. `HBarChart.tsx:118` keeps
`bg-accent-bar` (solid by 5.15).

### 5.17 Explain

UIX adds no computed figure. The Approvals count and Knowledge's "Resolved cases" are raw counts (no Explain;
their hidden text and label name them). Every existing Explain on the pages UIX edits stays attached (tests check
the triggers still render).

### 5.18 Keyboard

Unchanged except: the picker (UIF: Enter applies, Escape closes, focus returns to the trigger); the Overview "Show
all figures" button is a normal tab stop after the strip; the Investigate empty press moves focus to the field;
the Audit inspector opened with J or K leaves focus on the row and opened with Enter or a click moves it to the
title (its own handler, 5.7); the person sheet focuses its title; the rule sheet stays modal and owns the keyboard;
the release popover's "Why" opens the update sheet, whose close returns focus to the release badge.

### 5.19 States per screen

| Screen | Loading | Empty | Error | Partial | Demo | No permission | 390px |
|---|---|---|---|---|---|---|---|
| Cases | header "Loading cases", loading-numeral tiles, table skeleton rows | existing `EmptyState` | tiles read the dash, `LoadError` "Couldn't load cases" | "Newest N of M" unchanged | `DemoNotice` (5.3) | existing gate | stacked rows, odd tile spans |
| Audit | table skeleton | existing | existing | "at least" totals unchanged | `DemoNotice` | `audit:view` gate | inspector modal full width, 44px close |
| Team | loading-numeral tiles | existing | existing | Callout "Counts are lower bounds" unchanged | `DemoNotice` | `team:view` gate | picker short labels |
| Knowledge | loading-numeral tiles | existing panels | existing | labels for the 200 most recently updated closed cases | unchanged | `rag:read` gate; no `cases:read` reads "Resolved case" | stacked |
| Approvals | existing | 5.11 | existing | none | seeded (2 pending) | `proposals:read` gate; no count fetched | title-row controls wrap |
| Inbox | existing | 5.11 | existing | none | seeded (4.4) | own inbox | title-row controls wrap |
| Overview | header, loading-numeral tiles, panel frames | existing | existing | existing | unchanged | per-panel grants | four tiles plus "Show all figures (6)" |
| Investigate | "Running" | existing | existing | existing widening text | unchanged | existing | stacked form |
| Shell | count absent until first read | 0 shows nothing | keeps last count; 401/403 clears it | none | Approvals count from the Demo store | no `proposals:read`: no fetch | count in the phone sheet |

## 6. Demo data

- Demo Inbox: four notifications per recipient (4.4). Approvals: the seeded Demo already has 2 pending (rail count
  "2").
- Nothing else changes; `engine/demo_generator.py` output and existing Demo pins are unchanged.

## 7. Tests and acceptance

### 7.1 Backend (pytest, offline)

- `test_round19_nav_counts.py`: the count equals the store's `pending` list (pending plus applying); an expired
  proposal is not counted and nothing is written (store call log); a store whose read raises answers
  `{"approvals": 0}` with 200; 403 without `proposals:read` (RBAC on); `test_route_auth_coverage.py` passes
  unchanged.
- `test_round19_rag_case_labels.py`: a resolved-case document whose chunks carry no `added_at` gains its case number
  and closed instant; a case without a number gives `case_label` None and `case_closed_at` set; a caller without
  `cases:read` gets None everywhere and no case read happens; 250 closed cases: only the 200 most recently updated
  are labelled; a case closed then reopened is not labelled; the two store reads stall past 0.3 s (patched) and
  every key is None; row-level scope on with a predicate that refuses one case leaves that one None; other
  documents carry neither key; Demo mode reads the Demo case store.
- `test_round19_personas_labels.py`: every label sentence case (first character upper, no other word capitalised
  except `EDR`), ids unchanged.
- `test_round19_demo_inbox.py`: four items with the stated ids, categories, states and order; deterministic across
  two calls; no `approval` category; cases ordered by `case_number`, an `origin_role="event"` case skipped; auth off
  seeds the `default` bucket; one `fanout` call; the real inbox stays empty; `reset_demo` leaves exactly four per
  recipient.
- `test_round19_roles_modified.py`: no override gives `[]`; an override that adds `cases:close` to `analyst_tier1`
  gives `["analyst_tier1"]`; a deny gives the role too; a custom role never appears. It also asserts
  `docs/research/2026-12-round19/ui/samples/roles-default.json` (the part 1 sample) equals the response's `matrix`
  with no override, so the Console's pinned descriptions (7.2) cannot drift from `DEFAULT_MATRIX` silently.
- Files that import what changed: `test_route_auth_coverage.py`, the routes_rag tests (`grep -l routes_rag
  backend/tests`), `test_demo*.py`, the persona importers (`test_demo_runbooks.py`,
  `test_intelligence_hardening.py`, `test_vigil_wave1.py`, `test_settings_roundtrip.py`), and the `/roles` tests
  (`grep -l '"/api/roles"' backend/tests`).
- Known to break and listed for INT and REC (not UIX's files): `test_docs_round13_records.py:51-54` (the router
  count in `AGENTS.md`) and `test_docs_round16_integration.py:28-35` (the path count in `docs/reference/api.md`
  against `webui/openapi.json`).

### 7.2 Console (Vitest, `npm run test:strict` clean)

- `soc/nav-counts/__tests__/count.test.ts`: no import while disabled; one read on enable; poll at 60 s visible,
  none hidden, one on becoming visible; `requestNavCountsRefresh` reads once; a 500 keeps the last value; a 403
  clears it and stops.
- `components/__tests__/NavSidebar.nav-count.round19.test.tsx`: Approvals shows "2" in the rail and the drawer,
  "9+" above 9 in the rail, hidden text "2 approvals waiting"; no badge at 0 or null; Case Manager's AI count
  unchanged.
- `soc/__tests__/AppShell.topbar.round19.test.tsx`: release chip outline for Testing and Stable, warning on
  mismatch; no `upstream-source-notice` in the bar; the notice section inside the release popover with the dot and
  the name suffix; for each cause, no "Updates unavailable" in the bar, the popover row's words ("Unavailable on
  this deployment", "Update status could not be read"), "Why" opens the update sheet with the blockers, closing it
  returns focus to the release badge, and no row without the control's permission; Demo chip unchanged; breadcrumb
  leaf "Chat" on `chat` and "Inbox" on `inbox`.
- `soc/__tests__/release-badge.test.tsx`: the two `UpstreamSourceNoticeButton` cases (`:222-245`) are rewritten to
  render `UpstreamSourceNoticeSection` (same sentences and link).
- `pages/__tests__/Cases.status.round19.test.tsx`: `CaseStatus` and `SeverityWord` in table and phone rows, no
  `StatusBadge`; "Loading cases" and loading-numeral tiles before the first page; the dash and `LoadError` on a
  failed first load; `DemoNotice` in Demo and no amber Demo badge.
- `pages/__tests__/Audit.range.round19.test.tsx`: custom range applies ISO bounds; Yesterday sends the viewer-zone
  ISO bounds while the URL keeps `now-1d/d`; no `AuditCustomRange`; the zone menu writes `time_zone`; the scope line
  names the zone; the migration Callout shows for a stored `utc` key with no `time_zone`, "Use UTC everywhere"
  writes it and deletes the key, a `local` key is deleted silently; a compact density makes body cells `py-1`.
- `components/audit/__tests__/AuditInspector.focus.round19.test.tsx` (1440px, non-modal): opened with J, focus
  stays on the row; opened with Enter, focus moves to the title; the phone close button is 44px.
- `pages/team/__tests__/team-range.round19.test.tsx`: preset to token; custom days to `A..B` (30 Nov stays 30 Nov);
  token `2026-08-01..2026-11-30` back to the picker value and label; the 92-day clamp rewrites the token and the
  label and shows its Callout; the zone line only when zones differ; an event at 23:30 operator time (operator zone
  `Asia/Kolkata`, viewer UTC) is listed under the operator day that counted it, and the sheet names the zone.
- `pages/__tests__/Investigate.lookback.round19.test.tsx`: picker presets; the button enabled while empty; an empty
  press shows "Enter a {type} value to investigate." with `role="alert"` and moves focus to the field; the seeded
  lookback.
- `pages/__tests__/Knowledge.labels.round19.test.tsx`: "Resolved case CASE-000039", "Resolved case, closed 12 Dec
  2026", plain "Resolved case", the closed-date order, no internal id in rows, the "Resolved cases" tile.
- `components/__tests__/RuleSheet.window.round19.test.tsx`: each calendar preset maps to its token, a custom range
  to `A..B`; the sheet stays modal (`role="dialog"`, `aria-modal`) at 1440px.
- `pages/__tests__/Roles.descriptions.round19.test.tsx`: each built-in row reads "By default: ..." with the 5.12
  sentence; "Modified" appears only for a role in `modified_builtin_roles`; each sentence is checked against
  `samples/roles-default.json` (tier 1 and responder lack `cases:close`, tier 2 has it, the auditor holds only read,
  view and `audit:export`).
- `components/__tests__/SeverityWord.test.tsx`, `strip-density.test.ts`, `useDelayedFlag.test.ts`,
  `useRowPad.test.ts`, `LoadingNumeral.test.tsx`.
- `components/__tests__/RuleLink.target.round19.test.tsx`: `block` renders `block py-1`, not `inline-flex`, and a
  long id with `truncate` keeps `text-overflow: ellipsis` on the link element.
- `components/motion/__tests__/PageTransition.round19.test.tsx`: no `AnimatePresence`, no exit variant,
  `data-route-transition` present.
- `soc/__tests__/tailwind-accent-bar.test.ts` (5.15) and `components/__tests__/KpiTileGrid.odd.round19.test.tsx`.
- `soc/__tests__/relative-time.round19.test.ts`: in the UIX page files of section 9, `humanizeAge(` appears only
  inside the exceptions the test lists by file and count (strings built for CSV or for an aria name); every other
  relative reading is `TimeText kind="relative"` or `formatRelative` beside the full instant.
- `soc/__tests__/copy-spelling.guard.test.ts`: over the files of section 9's "Owned" and "New" lists (the test holds
  the list), JSX text nodes (one word or more), string literals in JSX attributes named `label`, `title`,
  `description`, `help`, `caption`, `placeholder`, `aria-label`, `emptyHint` or `fallback`, and any other string
  literal that contains a space, excluding `className` values and class-list strings (every word a Tailwind-like
  token), match none of `\b(customiz|normaliz|summariz|prioritiz|organiz|recogniz|analyz|authoriz|visualiz|
  standardiz|optimiz)(e|es|ed|ing|ation|ations)\b`, `\bcolor(s|ed|ing)?\b`, `\bbehavior(s|al)?\b` or "Demo Mode".
- `pages/__tests__/headers.round19.test.tsx`: the Overview help tip; below 640px four Overview tiles and "Show all
  figures (6)", then six and "Show fewer figures"; Users and Roles refresh as an icon button; the What's new header
  holds only the release line and the Welcome screen panel exists; the Help Center link carries
  `PANEL_LINK_CLASS`.
- `pages/__tests__/filters.round19.test.tsx`: What's new, Auto-tuning and Models render one `FilterBar` (its
  labelled group) with the named primary filter ("Area", "State", "Provider") and no toggle buttons; What's new's
  area control keeps one font weight; Inbox and Approvals render, in their panel title row, a scope
  `SegmentedControl` and a `Select` labelled "Group", and no `Switch`; Approvals calls `requestNavCountsRefresh`
  after a decision.
- `components/motion/__tests__/motion.test.tsx` rewritten for the enter-only variants (5.15).
- Existing suites of every edited file pass; renamed copy updated in their specs.
- The guard: `guard-allow/UIX.json` keeps three entries, each counted down to its floor and explained in the file's
  `note`: `soc/chat/blocks/charts/rebin.ts` 1 and `soc/pages/team/team-format.ts` 2 (`direct-date-format`, the IANA
  computations), and `soc/components/BudgetCard.tsx` 1 moves to EVR's file at INT. Every other entry is 0 and
  removed.

### 7.3 The smoothness measurement script

File `docs/research/2026-12-round19/ui/measure-smoothness.mjs` (outside the build; Playwright from the script's
resolution path, else `PLAYWRIGHT_MODULE`, else `/opt/node-tools/node_modules/playwright`, as the Round 18 script
does). It writes `measure-results.json` and the tables in `docs/research/2026-12-round19/ui/MEASURE.md`.

Target: a production build, never the Vite dev server. Recipe: `npm run build:app` with the stamped variables, then
`BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web>` against a seeded Demo backend. Arguments:
`--url`, `--user Admin`, `--password Admin@123`, `--themes light,dark`, `--runs 5`, `--cpu 1` (CPU throttle
through CDP `Emulation.setCPUThrottlingRate`; `--cpu 4` is an informative run, no budget), `--scale` (below),
`--pages <ids>`, `--axe`, `--reduced-motion`, `--json`.

Sign-in: two steps (username, Enter, password, Enter); dismiss `[data-testid="whats-new-dialog"]` with Escape. An
init script installs `PerformanceObserver`s for `layout-shift` (excluding `hadRecentInput`), `longtask` and
`event` (`durationThreshold: 16`), all `buffered`.

Pages: the 33 routes of the sweep (`#/<id>`); for each, the expected `h1` text is learned on a warm visit.

**Ready** (CR-13): all three of: no `[data-loading-layout]` element in the DOM (visible or not, so the 200 ms
invisible loader still counts as loading); no `[aria-busy="true"]` inside `main`; and the page's ready selector
matches (a map in the script, default `main table tbody tr, main [data-empty-state], main [role="list"] > li`,
overridden per page where needed). The JSON records which signal ended the wait last; 10 s without ready is "not
ready" and fails that page.

Measures per page (median of `--runs`):
- **Cold ready**: `page.reload()`, then the time until `main h1` exists and the page is ready.
- **Route header** and **route ready**: from a settled `#/whats_new`, `performance.now()` before `location.hash =
  '#/<id>'`, then requestAnimationFrame polling until an `h1` with the expected text exists and the product of its
  ancestors' computed opacity is at least 0.5 (header), and until ready.
- **CLS**: sum of layout-shift values from navigation to ready plus 1 s (cold load).
- **Long tasks**: the longest task and the total blocking time (sum of `duration - 50`) from navigation to ready
  plus 1 s.
- **INP** (worst interaction by `interactionId`, max event duration): Cases: type "demo" into the search (120 ms
  apart) and clear; sort by the first sortable header twice; toggle the first row's checkbox twice; open the first
  row's title. Case Manager: focus the queue, press J four times (500 ms apart); Alt+2, Alt+3, Alt+1; click the
  second queue row. Logs: type into the search and press Enter; open the first event row (`[data-testid=
  "event-row"]`, else `tbody tr`) and press Escape. Audit (scale mode): press J five times in the inspector. Missing
  selectors report "not measured", never a pass.
- **Scale** (`--scale`, CR-15): Playwright `page.route` answers `GET /api/cases*` (list and queue reads) from a
  deterministic generator (seed 19, 2,000 cases with realistic statuses, severities and member counts, the page
  size the request asks for, `total` 2,000) and `GET /api/audit*` with 500 rows per page; every other request
  passes through. No backend change. The same INP, long-task and ready budgets apply; `MEASURE.md` shows a Demo
  column and a scale column.
- **Reduced motion** (`--reduced-motion`, context `reducedMotion: 'reduce'`, CR-14): after each route change, on
  opening the Audit inspector, the rule sheet and the command palette (Ctrl+K), the script samples
  `getComputedStyle(el).transform` every animation frame for 300 ms on `[data-route-transition]`, the opened sheet
  (`[data-sheet-kind]`, `[data-testid="rule-sheet"]`) and the palette dialog, and requires `none` or the identity
  matrix on every sample (motion.dev writes transforms per frame, outside `getAnimations()`). It also requires 0
  running `document.getAnimations()` whose keyframes animate `transform` (CSS).
- **axe** (`--axe`): `webui/node_modules/axe-core`, tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`, on every
  route in both themes, plus these overlays: the Audit inspector, the rule sheet, the Team person sheet, the metric
  samples sheet, the range menu open with Custom and with its error state ("The start must be before the end."),
  the release popover with the source section and the update row, the FilterBar phone sheet on What's new,
  Auto-tuning and Models at 390px, the seeded Inbox, the Approvals queue with "Group" open, the phone controls sheet
  at 390px.

Budgets (unthrottled `--cpu 1`, production build, 1440x900, both the Demo and the scale column):

| Measure | Budget, UIX pages | Budget, every page (reported) | Today (Demo) |
|---|---|---|---|
| Route header shown, warm | p50 at most 100 ms | at most 150 ms | about 150 ms (opacity not checked) |
| Route ready, warm | p50 at most 200 ms; Overview at most 250 ms | at most 350 ms | 155 to 246 ms (old ready rule) |
| Cold ready | p50 at most 400 ms; Overview at most 500 ms | at most 600 ms | 112 to 320 ms (old ready rule) |
| CLS during load | at most 0.02 | at most 0.1 | Cases 0.065; Sources 0.106, Chat 0.105 |
| Longest task during load | at most 150 ms | at most 200 ms | at most 102 ms |
| Total blocking time | at most 100 ms | at most 150 ms | at most 52 ms |
| INP, listed interactions | at most 120 ms | at most 200 ms | Cases sort 96 ms |
| Transform under reduced motion | identity on every sample | identity on every sample | not measured |
| axe violations | 0 | 0 | 10 nodes (Tuning) |

"UIX pages" are the pages in UIX's file plan; Logs, Sources, Runbooks, Case Manager and Chat are reported against
the "every page" column with their owners named in `MEASURE.md` (Sources and Chat CLS go to SRC and the backlog).
Exit code: 1 only when a UIX-page budget fails (in either column) or a UIX page is "not ready"; the "every page"
column is reported and never sets the exit code. The script is not a CI lane; INT runs it once on the merged tree
and REC copies the tables.

### 7.4 Acceptance (measurable)

1. Every sweep finding in critique 4.3 UIX is closed on UIX files as specified in section 5 (a checklist in
   `docs/research/2026-12-round19/ui/AS-BUILT.md` with the screenshot per item), or listed in section 11.
2. `measure-smoothness.mjs --axe --reduced-motion` and `--scale` pass every UIX-page budget in 7.3 on the UIX
   branch, in both themes; the results are committed in `MEASURE.md`.
3. axe 0 violations on all 33 routes and the 7.3 overlays in both themes (Tuning included).
4. The guard: `UIX.json` holds only the three entries of 7.2; `copy-spelling.guard` and `relative-time` pass; no
   `StatusBadge` import in UIX files; no `toLocaleDateString`, `toLocaleTimeString`, `Intl.DateTimeFormat` or
   `formatTimestamp` in UIX page components outside those entries.
5. Entry chunk, stamped build: UIX's delta within its allocation (150 B requested) and the total at most 318,986 B;
   `REQUIRE_DIST_BUILD=1 npx vitest run src/soc/__tests__/bundle-first-paint.test.ts` passes.
6. `npm run lint` 0 errors and 0 warnings; `npx tsc --noEmit -p .`; `npm run gates` (5.15 changes a fill; 5.3 may
   add contrast pairs); `npm run check:types` for `NavCounts`, the two RAG keys and `modified_builtin_roles`;
   `python scripts/check_docs.py`; `scripts/build_app_knowledge.py --check` after `npm run gen:console-map`; ruff
   fatal set; the backend files in 7.1.
7. Seeded Demo screenshots under the session scratchpad's `round19/shots/UIX/`, light and dark,
   1440 and 390 unless noted: top bar (idle; release popover with the source section and the update row), Cases
   (loading, loaded, phone), Audit (custom range, Yesterday, compact density, the migration Callout), Team (custom
   days with the 92-day Callout), the Team person sheet and the metric samples sheet (1440 and 1280), Investigate
   empty press, Knowledge resolved cases, Approvals with the rail count, Inbox seeded, Overview phone strip
   collapsed, Roles (with one "Modified" row), What's new filter row, the rule sheet with a calendar range.

## 8. Non-negotiables

1. No log read added; Knowledge labels read the case store only.
2. No new write path; the Demo inbox seed writes only the throwaway Demo store, inside `POST /api/demo/enable` and
   the Demo reset (both through `_enable_demo_unlocked`), which already audit on the real log
   (`routes.py:3751-3794`). The Audit page's zone menu and migration Callout write the existing per-user
   preference.
3. `decide()`, `engine/risk.py`, `engine/signatures.py` untouched; no routing change.
4. No cursor or case identity change.
5. Chat engine untouched; only date and label formatting in chat files.
6. No model call added.
7. No log value reaches a model.
8. Enrichment untouched.
9. Case labels, notification titles, role names and every value render as plain text; no
   `dangerouslySetInnerHTML`.
10. Defaults unchanged, with one visible exception: Audit now follows the Appearance time zone (local by default,
    D24) where it defaulted to UTC; an explicit earlier UTC choice is offered back (5.7); What's new says so.
11. Tests first per piece; breadth degrades: a failed count or label read shows nothing, never an error.
12. No dependency, index, table or KV namespace; additive fields only; row-level scope respected by the new label
    read.

## 9. File plan

Owned (edit): `webui/src/soc/AppShell.tsx`, `top-bar-fold.ts`, `components/NavSidebar.tsx`,
`components/SystemUpdateControl.tsx` (the `trigger`/`returnFocusTo` props and `systemUpdateUnavailableCause`
only), `pages/{Overview, Cases, Standup, Metrics, Cost, TeamActivity, Audit, Investigate, Knowledge, Memory,
Models, Tuning, Baseline, Campaigns, WhatsNew, Inbox, Approvals, Roles, Users, Personas, Docs, Dashboards,
analytics-shared}.tsx`, `pages/Roles.api.ts`, `pages/AgentEffectiveness.tsx` (date lines only), `pages/team/**`
(delete `TeamRangeControl.tsx`), `components/audit/**` (delete `AuditCustomRange`), `components/{RuleLink,
RuleSheet, CaseHoverCard, TraceTimeline, ActiveRiskIndex, BaselineGauge, NotificationBell, RiskGauge,
SavedViewsBar, charts-soc, MetricHoverTrend, AgentOutcomeReview, KpiDrilldownPanel}.tsx`,
`components/metrics-explain/SamplesSheet.tsx` (width `xl` only), `components/motion/PageTransition.tsx`,
`variants.ts` (page variants only), `motion/__tests__/motion.test.tsx`, `soc/__tests__/release-badge.test.tsx`,
`dashboard/Library.tsx`, `dashboard/widgets/{shift, executive, format, mix}.ts(x)`, `dashboard/widgets/detection.tsx`
(line 271 only), `chat/blocks/BlockCard.tsx`, `chat/report/ExportMenu.tsx`, `chat/message/case-snapshot.ts`,
`chat/blocks/renderers/CaseListView.tsx`, `pages/casedetail/StageTimeline.tsx` (dates only), `whats-new/notes.ts`
(dates only), `webui/tailwind.config.js` (5.15), `webui/scripts/gate-contrast.mjs` (severity text pairs, 5.3),
`soc/__tests__/guard-allow/UIX.json`. With orchestrator sign-off (section 12): `components/KpiTile.tsx` (one
class), `components/TimeRangePicker.tsx` (`custom: boolean | 'days'`). Backend: `api/routes_rag.py` (documents
route only), `api/routes.py` (`list_roles` return only, 4.5), `agents/personas.py` (labels), `state.py`
(`_seed_demo_inbox` and its one call, 4.4).

TraceTimeline and StageTimeline clocks (`terminalTime`, `storyTime`) are case records, not server buckets: they
follow the viewer's zone with the zone printed (`formatClock` plus `zoneLabel`).

New: `backend/app/api/routes_nav.py`, `backend/app/api/case_labels.py`, `backend/app/engine/demo_inbox.py`, the
backend tests in 7.1; `webui/src/soc/nav-counts/{count, poll}.ts`, `soc/components/{SeverityWord.tsx,
LoadingNumeral.tsx, strip-density.ts}`, `soc/hooks/{useDelayedFlag, useRowPad}.ts`, `webui/src/lib/api-nav.ts`
(`fetchNavCounts`), the Vitest files in 7.2; `docs/research/2026-12-round19/ui/{measure-smoothness.mjs, MEASURE.md,
AS-BUILT.md, samples/}`. Help Center prose UIX owns this round: `docs/administration/users-rbac.md` (the built-in
role table gains the 5.12 sentences and "Modified"), `docs/administration/audit-log.md` (the calendar and custom
ranges; times follow Settings, Account, Appearance, Time zone; the migration Callout), `docs/analyst/team-activity.md`
(the range menu, days, the 92-day clamp, the zone line), `docs/automation/approvals.md` (the navigation count),
`docs/operations/upgrades.md:1052` and `docs/administration/settings.md:333` (the source section in the release
popover; "Updates unavailable" and its Why). The Appearance page itself is UIF's
(`docs/administration/customization.md`).

Shared contract files: `webui/src/lib/types.ts` (`NavCounts`; `case_label?: string | null` and `case_closed_at?:
string | null` on the RAG document type, next to it; `modified_builtin_roles?: string[]` on the roles response
type in `Roles.api.ts`); `api-types.gen.ts` only as `check:types` needs.

Must not touch: `pages/CaseManager.tsx`, `casedetail/**` except `StageTimeline.tsx` dates (so `WhyPanel.tsx` keeps
its `StatusBadge`, section 11), `Sources.tsx`, `SourceEditor.tsx`, `ConnectorPicker.tsx`, `UnifiedLogsSheet.tsx`,
`SourceLogsSheet.tsx`, `components/logs/**`, `pages/UnifiedLogs.tsx`, `chat/blocks/renderers/TableView.tsx` (INT),
`runbooks/**`, `pages/Runbooks.tsx` (its local `LoadingNumeral` swaps to the shared one at INT), `BudgetCard.tsx`,
`NoiseFunnel.tsx`, `AgentOperationalOutcomes.tsx`, `HumanVsAiCard.tsx`, `NoiseLineage.tsx`, `dashboard/{kpi-bindings,
registry, builtins}.ts`, `widgets/{strip, trend}.tsx`, every UIF file except the two signed-off edits, `tools/rag.py`,
`engine/case_manager.py`, `risk.py`, `signatures.py`, `docs/development/ui-standard.md` and `design-system.md` (UIF
owns them: UIX proposes the text in its report: `SeverityWord`, `LoadingNumeral`, strip density, `useRowPad`,
delayed loading, enter-only route, nav count, the top bar fold order without `source`, the server-zone rule),
`Journal.md`, `CHANGELOG.md`, `docs/releases/**`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`.

## 10. Build split and cut line

**Part 1 (backend, small)**: 4.1 to 4.5, the tests in 7.1, ruff, `test_route_auth_coverage.py`. Hands to part 2:
`NavCounts`, the RAG keys and `roles-default.json` with one sample JSON each from the seeded Demo under
`docs/research/2026-12-round19/ui/samples/`, the persona labels, and the Demo inbox running.

**Part 2 (Console, script, docs)**, in priority order, each a commit. **P0** (must ship): (a) the measurement script
and its "before" run on the UIX base; (b) shared fixes 5.15 and the route transition; (c) shell 5.1 with the entry
measurement; (d) Cases (status, severity, loading geometry, Demo) and Standup status; (e) Audit and Investigate
ranges, Audit zone, inspector and density; (f) Auto-tuning target size (`RuleLink target="block"`); (g) axe to 0 and
the "after" run. **P1**: (h) Team range and days mode; (i) Overview and Metrics loading, Overview phone strip,
drill-down; (j) Knowledge, Memory, Models, Tuning filters, Baseline, Campaigns; (k) What's new, Inbox, Approvals,
Roles, Users, Docs; (l) rule sheet ranges and density, dashboards, chat files, Effectiveness dates, relative times;
(m) the guard counted down, the spelling and relative-time guards; (n) Help Center pages, console map and knowledge
regeneration, screenshots, `AS-BUILT.md`.

If P1 slips, what is not done becomes a known limitation with its sweep number, and the matching `UIX.json` entries
stay at their current counts (the ratchet still only goes down); P0 alone closes sweep 9, 12, 13 (Cases), 1 (Audit
and Investigate), 3 (Cases and Standup), 19, 23, 29 and the measurement and axe acceptance.

## 11. Known limitations and what the records package needs

Known limitations:
- Calendar ranges and custom ranges are offered on Audit, Team (days) and the rule sheet only. Overview, Metrics,
  Cost, Agent effectiveness, Standup and dashboards read `window_hours` (a rolling window ending now) from their
  endpoints, so "last week" or "this month" needs the window grammar on those endpoints first (ROADMAP).
- Only Approvals gets a rail count; Review and Inbox keep their counts in the Case Manager scope control and on the
  bell.
- Knowledge labels and closed dates cover the 200 most recently updated closed cases, read within 300 ms as whole
  cases (no projecting read); older or reopened ones read "Resolved case".
- `@/lib/time` knows the viewer's two zones only: chat chart re-binning and the Team person sheet's event times keep
  their own IANA formatters (two ratchet entries) so they agree with the zone the server counted in.
- `casedetail/WhyPanel.tsx` keeps its `StatusBadge` (no package owns it this round); the chat `TableView` status cell
  changes at INT.
- Configuration forms on Analytics pages (Baseline, Campaigns, Auto-tuning policy) keep their own layout (sweep
  26).
- The measurement budgets are for this sandbox's 4 CPUs on the Demo and on synthetic scale; a slower laptop is
  reported with `--cpu 4`, not gated. Sources and Chat exceed the 0.1 CLS line today (owners: SRC and backlog).
- Audit times now follow the Appearance zone (local by default) instead of Audit's own UTC default.
- The real mention notification names the case by its internal id (`routes_cases_collab.py:246`); the Demo seed
  uses the case number (observation for the backlog).

Records (REC):
- CHANGELOG `[Unreleased]`: the top bar (neutral release chip, the source notice and "Updates unavailable" with its
  Why in the release popover), one range picker on Audit, Team, Entity investigation and the rule sheet with
  calendar and custom ranges, times with zones, case status and severity words, density on record tables, the
  Approvals count, the enter-only route transition, the measurement script and its budgets, Knowledge labels, the
  Demo Inbox, persona and role wording with "Modified", British spelling.
- What's new `0.2.1.2026-12-r19`: one highlight "A calmer, quicker Console" with three screenshots (Cases light, the
  release popover dark, Audit custom range) and one line that Audit times follow the Appearance time zone.
- Known limitations (Version 0.2.1): the list above.
- AGENTS.md: section 4 `routes_nav.py` (the router count rises by one beyond the other Round 19 routers;
  `test_docs_round13_records.py` checks it), `nav-counts/`, `SeverityWord`, `LoadingNumeral`, `strip-density`,
  `useDelayedFlag`, `useRowPad`, `engine/demo_inbox.py`, `api/case_labels.py`; section 8's "A separate amber source
  notice" sentence (now a section of the release badge's popover); section 10 Round 19 bullet; the smoothness
  figures.
- `docs/reference/api.md`: the OpenAPI path count rises by one (`test_docs_round16_integration.py:28-35`).
- HANDOFF: `:280` (the source notice sentence) and the measurement recipe. ROADMAP: Review and Inbox rail counts,
  the window grammar on the `window_hours` endpoints, an IANA zone option in `@/lib/time`, `WhyPanel` status,
  page-aware document titles, Analytics configuration forms into Settings, a projecting case read for labels.
- Generated files: console map and knowledge corpus (Roles, Audit, Team, Investigate, What's new, Inbox copy).
- INT: apply the EVR adoption (5.3), the `TableView.tsx:227` status cell (5.16), the Runbooks `LoadingNumeral` swap,
  `BudgetCard` into EVR's ratchet, the `ui-standard.md:1913-1916` fold sentence.

## 12. Orchestrator decisions this spec needs

1. **One severity grammar** (CR-09). Recommended: `SeverityWord` (glyph and word, no fill) for rows on Cases, Logs,
   case Evidence and chat; EVT's `LogLevelBadge` renders `SeverityWord` inside it (keeping its tooltip), and
   `SeverityWord.tsx` lands as a small serial commit before Wave 1 branches so EVT can import it. INT checks that no
   new tinted severity chip remains in those rows.
2. **`TimeRangePicker` `custom: 'days'`** in UIF's file (CR-16). Recommended: allow UIX this contained edit (one
   prop value, the date-only form branch, its test), since UIF is merged. Otherwise the 5.6 fallback ships.
3. **The `KpiTile.tsx` odd-tile class** in UIF's file (CR-29). Recommended: allow it (one class string).
4. **Entry allocation** (CR-28). Recommended: the 5.1 table (UIX 150 B, EVT 80 B, SRC 64 B), measured by INT on the
   merged UIF base.

## 13. Critique resolution

| Id | Resolution |
|---|---|
| UIX-CR-01 | Accepted. Verified: only imports stamp `added_at` (`rag.py:4010-4022`). `resolve_case_labels` returns label and closed instant from the case store's 200 most recently updated closed cases; rows "Resolved case CASE-000048", else "Resolved case, closed <day>"; ordered by closed date; "Vector dimensions" becomes "Resolved cases"; no "Last indexed"; a test with no `added_at` (4.2, 5.9, 7.1). |
| UIX-CR-02 | Accepted, option (b). Verified `ViewerZone = 'local' \| 'utc'` and the two IANA computations. `rebin.ts` and `eventClock` stay with reasons in `UIX.json` (3 entries left, BudgetCard included); the person sheet keeps and names the operator zone; a 23:30 test (5.6, 5.16, 7.2). |
| UIX-CR-03 | Accepted. Verified both causes and the blockers sheet. The popover row names the cause and its "Why" opens the existing sheet under the same gate (`trigger="none"`, `returnFocusTo`); both causes tested (5.1, 7.2). |
| UIX-CR-04 | Accepted. `upgrades.md` and `settings.md` join UIX's pages; AGENTS section 8 and HANDOFF `:280` listed for REC; `ui-standard.md:1913-1916` for INT; the two `release-badge.test.tsx` cases named for rewrite (5.1, 7.2, 9, 11). |
| UIX-CR-05 | Accepted. The rule sheet stays a modal `Sheet` at `size="wide"`, class cap removed; a test pins the modal at 1440px (5.13, 7.2). |
| UIX-CR-06 | Accepted. Person sheet `xl` (unchanged width), samples sheet `xl`; both in the screenshots at 1440 and 1280 and in the axe overlays (5.6, 7.3, 7.4). |
| UIX-CR-07 | Accepted. Verified `SideSheetContent` passes `onOpenAutoFocus` through. The Audit inspector deletes only the modal prop, role spread, outside-click and Escape guard and keeps its focus rules, labelling and 44px close; J and Enter tests; 5.18 corrected (5.0, 5.7, 7.2). |
| UIX-CR-08 | Accepted in part. Audit gets calendar ranges (resolved in the viewer zone because the route rounds in UTC) and keeps custom; the rule sheet gets calendar and custom with a token mapping to the window grammar. Overview, Metrics, Cost, Effectiveness, Standup and dashboards send `window_hours` (verified, `requests.ts:12-44`, `analytics-shared.tsx:97-131`), so they cannot express a calendar period without backend work: a known limitation per page (5.2 to 5.5, 5.7, 5.13, 5.14, 11). |
| UIX-CR-09 | Accepted as an orchestrator decision (section 12 item 1, recommending `SeverityWord`); contrast pairs for its tokens on hovered and selected rows added to the gate (5.3). |
| UIX-CR-10 | Accepted. `Investigate.tsx:233`, `KpiDrilldownPanel.tsx`, `CaseListView.tsx` and the second shift line (`:279`) join UIX; `TableView.tsx:227` goes to INT; `WhyPanel.tsx` is a known limitation (5.2, 5.8, 5.14, 5.16, 11). |
| UIX-CR-11 | Accepted. `useRowPad()` on the Audit, Metrics, rule sheet and person sheet tables; a test and an Audit compact screenshot (5.0, 7.2, 7.4). |
| UIX-CR-12 | Accepted. Inbox and Approvals keep their controls in the panel title row (no search, so no `FilterBar`), with grouping as a `Select` "Group" on both; What's new, Auto-tuning and Models use `FilterBar` with a primary `Select`; the test follows (5.11, 7.2). |
| UIX-CR-13 | Accepted. Ready needs no loader in the DOM, no busy `main` and a per-page selector; the JSON records the last signal (7.3). |
| UIX-CR-14 | Accepted. Per-frame computed transform sampling for 300 ms on the route wrapper, sheets and palette; `getAnimations()` kept for CSS (5.15 adds `data-route-transition`, 7.3). |
| UIX-CR-15 | Accepted. `--scale` with 2,000 cases and 500 audit rows per page through route interception; both columns in `MEASURE.md` (7.3, 7.4). |
| UIX-CR-16 | Accepted. Days mode (`custom="days"`, a decision) or the label fallback; both mappings specified (30 Nov stays 30 Nov); the trigger and URL relabelled after the clamp (5.6, 7.2, 12). |
| UIX-CR-17 | Accepted. Verified no emitter for `approval`. Mention item instead; new empty line; seeded only in `_enable_demo_unlocked`; deterministic ids; cases by `case_number`, event candidates skipped; `default` bucket with auth off; one `fanout` call over (item, recipient) pairs (4.4, 5.11, 7.1). |
| UIX-CR-18 | Accepted. A 5.0 server-zone rule names the UTC surfaces (trend hovers, the mix widget, Effectiveness days, snapshots, the rule sheet chart) and flow 2 lists them with Team and chat charts (3, 5.0, 5.5, 5.14, 5.16). |
| UIX-CR-19 | Accepted. UIX ships without the EVR names; INT applies Cases, Investigate and the Overview counts with a test (5.3, 11). |
| UIX-CR-20 | Accepted. P0 and P1 with a cut line and the known-limitation rule (10). |
| UIX-CR-21 | Accepted. "Pending or applying"; `null` dropped (the store is fail-soft, a failure reads 0); 401 or 403 clears the count and stops polling (4.1, 5.1, 7.1, 7.2). |
| UIX-CR-22 | Accepted. `block` is `block py-1`, not a flex box; a long-id ellipsis test (5.13, 7.2). |
| UIX-CR-23 | Accepted. The existing sentence and `role="alert"` stay; only `disabled` changes (5.8, 7.2). |
| UIX-CR-24 | Accepted. "By default:" sentences checked against `DEFAULT_MATRIX` (tier 1 and responder both "cannot close a case"); "Modified" from a new additive `modified_builtin_roles` on `GET /api/roles`; tests on both sides of a sample (4.5, 5.12, 7.1, 7.2). |
| UIX-CR-25 | Accepted. One first-load treatment, the shared `LoadingNumeral` with "Loading"; `pending` stays for a replaced figure; the dash beside `LoadError` on a failed first load (5.0, 5.3, 7.2). |
| UIX-CR-26 | Accepted. The Overview's blocking ring goes, as Metrics' does (5.2). |
| UIX-CR-27 | Accepted. Sites listed per page for `TimeText kind="relative"` (UIF's `TimeText` carries the instant as screen reader text and an optional tooltip, never a native title); a guard test with listed exceptions (5.0, 5.2 to 5.12, 7.2). |
| UIX-CR-28 | Accepted. A per-package allocation table on the measured UIF base, owned by the orchestrator (5.1, 12). |
| UIX-CR-29 | Accepted. Exact `state.py` insertion line and the TRIAL, EVR, UIX order; EVR and TRIAL told their bars repaint; the `KpiTile.tsx` class is a sign-off item (4.4, 5.15, 12). |
| UIX-CR-30 | Accepted. `motion.test.tsx` rewritten by UIX; the router-count and API path-count tests listed for INT and REC (5.15, 7.1, 11). |
| UIX-CR-31 | Accepted. The guard reads one-word JSX text and copy attributes, adds `color` and `behavior` stems, and excludes class strings (7.2). |
| UIX-CR-32 | Accepted (rule dropped). Verified `PageHeader` already stacks and wraps actions on a phone; no overflow pattern is added (2, 5.0). |
| UIX-CR-33 | Accepted in part. 300 ms deadline and row-level scope through `can_object`. No projection: the repository has no projecting list read and adding one is outside UIX; the read is two bounded pages of at most 200 cases instead of per-document gets (4.2, 11). |
| UIX-CR-34 | Accepted. The overlays added (person and samples sheets, phone FilterBar sheets, the custom range error, the seeded Inbox, Group open); exit 1 only on UIX-page budgets (7.3). |
| UIX-CR-35 | Accepted. A one-time Callout for a stored `utc` choice with "Use UTC everywhere", then the key is deleted; tested (5.7, 7.2). |
