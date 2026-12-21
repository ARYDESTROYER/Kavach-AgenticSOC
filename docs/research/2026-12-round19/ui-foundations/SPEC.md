# Round 19 UI foundations (UIF): specification

Package UIF of Round 19 (DECISIONS "UIF", critique 4.3 UIF, sweep findings 1, 2, 3, 4, 6, 8,
11, 19, 20 and 25). Base: `claude/round19` at `c8cf92ca`, version 0.2.1. UIF lands first; the
Wave 1 packages (TRIAL, SRC, EVT, EVR, UIX) branch from it and migrate their own pages.

Rules for every primitive below:

- Lazy unless measured: nothing new is imported from the entry path. The entry chunk budget is
  318,986 B (318,690 B at the base, stamped). Where a primitive must live in an entry module
  (`ui/badge.tsx`, `ui/button.tsx`, `ui/sheet.tsx` reach first paint through the shell), UIF
  pays for it with savings in the same file.
- Existing callers keep working: new props are optional, old props keep their meaning, and a
  page migration is the page owner's change, not UIF's.
- Plain text only for untrusted values (#9). British spelling and sentence case in copy (D26).

## 1. `@/lib/time`: one time module and one zone policy

Module `webui/src/lib/time.ts`, framework free, no `Intl` formatting (fixed English month
names, so output never drifts with the browser locale). Import it from `@/lib/time`.
`@/lib/format` re-exports only `formatTimestamp` (its old home; a re-export keeps the module
out of the entry chunk), which now prints a stored time to the minute in the viewer's zone
with the zone ("12 Dec 2026, 21:26 UTC"), reading the zone from `<html data-viewer-zone>`
that the prefs provider stamps (fix round, UIF-D2, UIF-R6).

| Export | Output (UTC zone) | Use |
|---|---|---|
| `formatEventTime(v, { zone, ms })` | `2026-12-12 21:26:31 UTC` | an event or audit instant |
| `formatClock(v, { zone, seconds })` | `21:26:31` | a table cell under a header that names the zone |
| `formatDay(v, { zone, year })` | `12 Dec 2026` | a day; `year: 'auto'` drops the current year |
| `formatDayTime(v, { zone })` | `12 Dec 2026, 21:26 UTC` | a record's time to the minute |
| `formatRelative(v, { now })` | `5m ago`, `in 3h`, `just now` | the console's compact relative grammar; `humanizeUntil` stays only for a deadline whose past reads "expired" |
| `formatRange(from, to, { zone, compact })` | `12 Dec 2026, 09:00 to 17:00 UTC` | a window; one zone suffix; `compact` is the phone form (`10 to 12 Dec, UTC+5:30`) |
| `addDays(v, n, zone)` | epoch ms | calendar days in the zone (date math `d` and `w`) |
| `formatTimestamp(iso)`, `currentViewerZone()`, `applyViewerZone(zone)` | `12 Dec 2026, 21:26 UTC` | a stored time outside a hook, in the zone stamped on `<html>` |
| `zoneLabel(zone, ms)` | `UTC`, `UTC+1`, `UTC+5:30` | the printed zone |
| `zoneName(zone)` | `UTC`, `Europe/London` | the zone named in prose and the custom range |
| `otherZoneText(v, zone)` | `Local time (Europe/London): ...` | the tooltip: the same instant in the other zone |
| `timeHeader(label, zone)` | `Time (UTC)` | a column header |
| `startOfDay`, `startOfWeek` (Monday), `startOfMonth` | epoch ms | calendar presets in a zone |
| `toZonedParts`, `fromZonedInput` | `{ date, time }` / ms | the Custom range fields |

`ViewerZone` is `'local' | 'utc'`. The zone is always printed: in the value, or in the column
header when cells use `formatClock`. Every formatter takes `zone` (default `'local'`); React
code gets the viewer's zone from `useViewerZone()` or bound formatters from `useTimeFormat()`
(section 7), so a change in Appearance re-renders every time on screen. `TimeText`
(`soc/components/TimeText.tsx`) renders `<time dateTime>`; a relative or clock reading
carries its full instant as screen reader text, and `detail` adds the shared tooltip (the
full instant and the other zone) on hover and keyboard focus, never a native `title`
(UIF-D11). Unparseable input returns the dash (`DASH`), never `Invalid Date`.

Guard: the `direct-date-format` rule (section 9) counts `toLocaleDateString(`,
`toLocaleTimeString(`, `Intl.DateTimeFormat(` and a `toLocaleString(` that formats a date (its
options name a date or time part, or its receiver is `new Date(...)`) in `soc/**` product
files and `lib/format.ts`, with a ratchet for today's offenders. A number's `toLocaleString`
stays legal (it groups digits).

## 2. `TimeRangePicker` v2

File `webui/src/soc/components/TimeRangePicker.tsx` (lazy: only pages import it).

- **One chrome.** Both `chrome` values draw one control: a quiet outline (transparent fill,
  the 3:1 `border-input` edge, foreground text, the proportional face with tabular figures;
  no mono face). `chrome` keeps one meaning only: `command` asks for the short label form
  ("Last 24h") a page header uses; `default` shows the whole label. Callers keep compiling and
  their tests keep their names.
- **Quick ranges** as today (`presets`).
- **Calendar ranges** (opt-in, `calendar`): Today (`now/d` to `now`), Yesterday (`now-1d/d` to
  `now/d`), This week (`now/w` to `now`, Monday start), Last week (`now-1w/w` to `now/w`),
  This month (`now/M` to `now`). `parseDateMath` gains the month unit `M` and a `zone`
  argument, so rounding happens in the viewer's zone. `/w` rounds to Monday (ISO 8601, which
  is also what Elasticsearch does; the old comment said Sunday). A `d` or `w` offset moves by
  calendar days in the zone (`addDays`), never a fixed 86,400,000 ms, so Yesterday and Last
  week stay whole across a daylight saving change (UIF-R1); `s`, `m` and `h` stay fixed.
- **Custom range** (opt-in, `custom`): From and To, each a date and a time field, under a
  line naming the zone ("Times in UTC" or "Times in Europe/London, UTC+0"), an inline error
  when From is not before To, and Apply. It emits absolute ISO bounds (`...Z`) with a label
  from `formatRange` and a phone `shortLabel` that shows whole and ends in the zone
  (`shortLabelForRange`). A link that carries ISO bounds labels them the same way
  (`labelForRange`, and `parseRange` adds the same `shortLabel`).
- **Auto-refresh** trigger led by its icon (`Timer`), then the cadence ("Off", "30 sec").
- `zone` prop (default the viewer's zone) and `resolveRange(range, now, zone)`.
- Opt-in because today's callers map a pick onto their own windows (Analytics keeps hours,
  Logs keeps a start): a page that turns on `calendar` or `custom` must accept any `from`/`to`
  and, when it sends bounds to the server, send `resolveRange` results, never date math the
  server would round in UTC.
- Accessibility: three groups named by their visible headings ("Quick ranges", "Calendar
  ranges", "Custom range", through `aria-labelledby`), `aria-current` on the active range,
  which also carries the menus' 3:1 leading rule (`menuHighlight`, kept in forced colours),
  and on the Custom range form with a visible "Current" while an absolute window is on the
  trigger; every field labelled, the error tied by `aria-describedby`, Enter submits, Escape
  closes and focus returns to the trigger. The last-refreshed stamp prints the clock in the
  zone with the zone ("· 14:35 UTC+5:30").

The five controls today and who migrates them: the `command` pickers (Overview, Standup,
Analytics pages, Dashboards boards: UIX; Logs: EVT) already use this component and change
look with no edit; Audit's default picker plus `AuditCustomRange` (UIX: `custom`), the rule
sheet (UIX), `TeamRangeControl` (UIX: `calendar`), Entity investigation's Lookback select
(UIX).

## 3. Sheet kinds

`ui/sheet.tsx` stays the primitive. Its 20 compound size variants become two small maps (the
saving pays for the additions below), and it gains two named widths: `record` (35rem, 560px)
and `wide` (46rem, 736px). The unused `top` side is removed (no caller).

New `ui/side-sheet.tsx` (lazy):

- `SideSheet kind="inspector"`: a record reader. Non-modal from 1280px (`(min-width: 1280px)`),
  modal below. Non-modal: no scrim, `role="region"` named by its title, a click outside never
  closes it (the list beside it stays live), Escape in a text field outside belongs to that
  field. Default width `record`.
- `SideSheet kind="task"`: editing or confirming. Modal, dimmed scrim, focus trapped. Default
  width `default` (448px); `lg` (672px) for a long form.
- `SideSheetContent width` overrides (`default`, `record`, `wide`, `lg`, `full`).
- Focus return, both kinds (UIF-D3): a sheet opened from a list row has no `Dialog.Trigger`,
  so the sheet remembers the element focused when it opened (beside the list, the last
  element focused outside it while open) and focuses it on close; a caller that returns
  focus itself prevents the default in its own `onCloseAutoFocus`.
- The Audit inspector is the reference behaviour this generalises. Existing sheets keep
  working; readers migrate (rule sheet, View event, Team person, metric samples, source
  Browse) in their owners' packages.

## 4. Badge size, the neutral disabled primary, the solid bar

- `Badge size="sm"`: `px-1.5 py-0 text-2xs` (the shape 32 call sites draw by hand). Default
  unchanged. UIF migrates the overrides only in files it owns; the rest are listed for their
  owners (UIX mostly).
- `Button variant="default"` disabled: no fill, muted text and the decorative hairline edge
  (an inset ring) at full opacity, so an idle form's disabled primary is no longer the loudest
  element and never looks like an enabled secondary (whose fill is the muted fill in both
  themes, UIF-D1). Other variants keep 50% opacity.
- `BarList`: a solid `bg-chart-1` fill on the muted track by default (no gradient); `color`
  still sets a semantic fill. The other `bg-accent-bar` users are listed for their owners.

## 5. One KPI numeral rung per strip

`KpiStrip` shares one numeral size across its tiles: each tile showing a figure (a rolled
count, or a value with a digit in it) reports the size step its ladder and fit guard chose,
the strip takes the smallest size any figure needs, and every tile of the same scale renders
at it. A text placeholder ("Not measured", the dash) keeps its own ladder and never lowers the
shared size (UIF-D9). A tile alone (no strip) is unchanged. A context that carries only
`density` (the `AgentOperationalOutcomes` provider) keeps working: no registry, no sharing.

## 6. `CaseStatus` and `DemoNotice`

- `CaseStatus` (`soc/components/badges.tsx`): the status glyph (`semanticIcon`, reopened reads
  as investigating) plus sentence-case words (`statusLabel`), no chip, no colour. Sizes `sm`
  (12px text, 12px glyph, a table cell) and `md` (13px, 14px glyph, a header). A status with
  no glyph of its own (the live `open`, an unknown value) draws the neutral circle, as the Case
  Manager queue does (UIF-D6). Empty reads as a dash. `StatusBadge` stays for compatibility and is documented as replaced; UIX
  moves the Cases table, Standup, hover cards and the shift widget to `CaseStatus`.
- `DemoNotice` (`soc/components/DemoNotice.tsx`): one quiet line, the Demo chip's flask glyph,
  "Demo mode:" in the foreground ink, then the page's own sentence in muted text. One spelling:
  "Demo mode" (sentence case) in interface copy.

## 7. The Appearance group: table density and time zone

Settings, Account, Appearance (`CustomizationSection.tsx`), beside Theme and Reduce
transparency:

- **Table density**: Default or Compact (`UserPrefs.misc.table_density`, `'default' |
  'compact'`, absent = Default). Compact steps every `DataTable` one rung tighter (rows about
  30px instead of 38px; a `normal` table becomes today's compact). Read through
  `useTableDensity()`; `DataTable` stamps `data-density` on its table. The help names only
  `DataTable` pages (Cases, Sources, Users, Runbooks); the audit log (`AuditTable` on
  `ui/table`, UIX), the Case Manager queue (EVR) and the Logs table (EVT) are not
  `DataTable`s and adopt `useTableDensity()` in their owners' packages (UIF-D4).
- **Time zone**: Local or UTC (`UserPrefs.misc.time_zone`, `'local' | 'utc'`, absent = Local).
  The help line names the device zone and its offset and says which times follow it (record
  times through `formatTimestamp`, the picker); no claim of a tooltip. Read through
  `useViewerZone()`; outside React through `currentViewerZone()`. Settings search finds both
  ("time zone", "UTC", "density", "compact", "row height").

Both apply at once (optimistic `patchMisc`) and follow the user across devices. Module
`soc/appearance.ts` (lazy) holds the keys, the pure readers and the hooks. The backend
normalises both keys on load (`UserPrefs` misc validator): a bad value is removed, never
rejected, so the default applies.

## 8. Event tables

EVT builds `EventTable` on `DataTable`, so it inherits density; the time cell is
`formatClock` under a header from `timeHeader`, the row's tooltip the full instant.

## 9. The console grammar guard and the ratchet

`soc/__tests__/console-grammar.guard.test.ts`:

- `uppercase-tracking` now reads every product file under `soc/**` and `ui/**`, not only page
  files.
- New `arbitrary-text-size`: any numeric arbitrary text size (`text-[11px]`,
  `text-[0.8125rem]`) in `soc/**` and `ui/**` (the badge primitive excepted).
- New `direct-date-format` (section 1) in `soc/**`.

Today's offenders are listed exactly in per-package allow files under
`soc/__tests__/guard-allow/` (`UIF.json`, `UIX.json`, `EVT.json`, `SRC.json`, `TRIAL.json`,
`EVR.json`, and `backlog.json` for files no Round 19 package owns), so parallel packages never
edit one file. An entry is an exact count and only goes down: fixing an offender fails the test
until the entry is lowered in the same change. UIF clears its own files where it can (the
`Eyebrow` primitive goes).

## 10. How Wave 1 migrates

| Package | Adopts |
|---|---|
| EVT | `@/lib/time` in the event tables and View event; `TimeRangePicker calendar custom` on Logs; `SideSheet kind="inspector"` for View event and source Browse; `Badge size="sm"`; `useTableDensity()` in the Logs table (or `EventTable` on `DataTable`) |
| SRC | `SideSheet` for the source record and editor (`task`); `DemoNotice` on Sources; `@/lib/time` in test reports |
| TRIAL | `DemoNotice` in the library and editor; `@/lib/time` in trial records; `BarList` and the strip rung in trial telemetry |
| EVR | `CaseStatus` where the scope shows statuses; `useTableDensity()` in the Case Manager queue if its rows change; copy only otherwise |
| UIX | `CaseStatus` (Cases table, Standup, hover cards, shift widget); `DemoNotice` (Audit, Team, Cases, Knowledge); the picker's `custom` on Audit (retiring `AuditCustomRange`), `calendar` on Team (retiring `TeamRangeControl`), the rule sheet and Investigate; `SideSheet` for the rule sheet, Team person and metric samples; `Badge size="sm"` for its overrides; the remaining `bg-accent-bar` bars; `useTableDensity()` in `AuditTable` (it draws `ui/table` cells at a fixed `compact` today); its guard entries, the `direct-date-format` ones included (`MetricHoverTrend`, `TeamActivity`, `analytics-shared` and the rest of `UIX.json`) |

Times printed through `formatTimestamp` (case history and timeline, the decision card, the
facts rail, case files, Sessions, Approvals, Memory, Sources, the Dashboards library, trace
timelines, the logs sheets, metric samples, the Team person sheet) follow the viewer's zone
with the zone printed without a page edit (fix round, UIF-D2). The remaining direct date
formats are exact `direct-date-format` entries under their owners' allow files; `backlog.json`
holds the unowned ones (`soc/pages/Sessions.tsx` session clock, the case Summary
`activity-model.ts`, the chat history rail and the case policy settings) for the orchestrator
to assign.

## 11. Acceptance

Unit tests per primitive; the existing callers' specs pass; `tsc`, lint, `npm run gates`; axe
0 violations on the touched surfaces in both themes; the stamped entry chunk within 318,986 B
(reported); seeded Demo screenshots of the picker (closed, open, custom), each sheet kind,
badges, `DemoNotice` and the Appearance group in light and dark.
