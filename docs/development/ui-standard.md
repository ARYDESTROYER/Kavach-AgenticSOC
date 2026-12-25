---
title: Console UI standard
description: The current enforceable visual, interaction, loading, navigation, and accessibility contract for every Agentic SOC Console page.
---

# Console UI standard

This is the current implementation contract for the Agentic SOC Console. It turns the
Cyber Defence Center visual language into reusable rules for every route. New work
must use these primitives; existing pages migrate toward them as they are touched.

## Migration contract

The shared shell, navigation rail, route-loading fallback, in-app Help Center
index, Case Manager, Settings frame, and Entity investigation workflow are the
current reference surfaces. Other routes remain supported while they move to this
grammar incrementally; a page is not called migrated merely because the shell around
it changed.

When touching an older page, include its loading/empty/error states, menus and
popovers, both themes, narrow layout, and keyboard path in the same change. Remove
page-local card, color, spacing, and motion inventions rather than layering new chrome
over them. Keep deep links and permissions stable, and record any intentional legacy
route in the feature registry and operator documentation.

## Visual character

The Console is a calm SOC command surface: near-black dark mode, quiet light mode,
hairline dividers, dense but readable information, and semantic color only when the
meaning warrants it. Avoid decorative gradients, nested cards, heavy resting shadows,
large rounded marketing panels, emoji status symbols, and animation that competes with
case state.

- Use `background`, `surface`, `card`, `border`, `foreground`, and
  `muted-foreground` tokens from `theme.css`; never add page-local hex colors.
- Use the shared severity/status/verdict/risk palette. Color supplements an icon or
  label; it never carries meaning alone.
- Prefer transparent sections separated by `border-border` over card-inside-card
  layouts. A card is reserved for a selectable record, contained editor, dialog, or
  genuinely independent widget.
- Controls are compact and quiet with concentric radii (`Button`, `Select`,
  `SegmentedControl`, `TimeRangePicker`); keep one visual grammar in light and dark
  themes.

## Foundations

Restraint is expressed through space, type, and one material for floating chrome, not
through new chrome. These rules are implemented once — `tailwind.config.js`,
`styles/theme.css`, `lib/ui-recipes.ts`, `components/motion/variants.ts`, and the
`src/ui` primitives — and pinned by `src/design-system/__tests__/foundations.test.ts`
and `src/ui/__tests__/foundations.round12.test.tsx`. Compose them; do not restate them.

**Spacing.** Tailwind's 4px scale on an 8px rhythm, in `rem` so zoom and text size
scale the layout. Dense inside, generous between: `1` (4px) inside chips and menu
insets, `2`–`3` (8–12px) between related controls and for row padding, `4`–`5`
(16–20px) for instrument and pane insets (a grouped dashboard panel grows to `6`, 24px,
from 1920px), `6` (24px) for column gutters (between grouped panels the gutter matches
the panel padding: 16, 20, then 24px), `8`–`10` (32–40px) between bands on a page that
still lays out its own bands (on a page of panels, modules sit one panel gutter apart: see
Page anatomy), and otherwise `12` (48px) only for sparse
identity screens. The container sets rhythm with `gap-*`/`space-y-*`; children never add
sibling margins, and a run of siblings that needs a different rhythm gets its own group
container. One 16–24px rail per pane; never stack page, pane, and panel padding.

**Radii.** One concentric scale on the brandable `--radius` (10px by default):
inner radius = outer radius − inset.

| Surface | Radius | Class |
|---|---|---|
| Badges, chips, menu and list items, tab triggers, segments | 6px | `rounded-sm` |
| Buttons, inputs, selects, segmented rails, cards | 8px | `rounded-md` |
| Menus, popovers, hover cards, tooltips, toasts | 10px | `rounded-lg` |
| Dialogs, sheets (leading edge only, from `sm`), the command palette | 14px | `rounded-xl` |
| Panels (`Panel` and the `.surface-panel` recipe: every module on every page, `KpiStrip`) | 14px | `rounded-xl` (in the recipe) |
| Bands, list rows, tables, tile grids, split panes | 0 | divider-led; a table on a `Panel padding="none"` is clipped to the panel's corners |

A 10px menu with a `p-1` inset holds 6px items; a 14px dialog holds its own 8px
controls. Focus rings follow the element's radius. Use the `rounded-tr-xl
rounded-br-xl` pair rather than `rounded-r-xl`, which collides with the `r-xl` token
key. Page files never use an arbitrary radius (`rounded-[3px]`, `rounded-t-[6px]`): the
console grammar guard test fails on one (see Page anatomy). The 14px step is
`--radius + min(--radius, 4px)`, so the brand "Square" preset
(`--radius: 0rem`) squares every step, dialogs and sheets included. A rounded side
sheet clips its children to the curve (`overflow-hidden`), so a full-bleed child with
its own fill never paints square corners over it.

**Typography.** Inter Variable stays the face (identical metrics offline, tabular
figures, the `ss01`/`cv01`/`zero` sets that keep IOCs legible). Tracking is
size-specific and follows Inter's dynamic-metrics curve, carried by each `fontSize`
step: +0.005em at 11px, 0 at 12px, −0.003 to −0.011em from 13 to 16px, tightening to
−0.022em at 32px. Do not add `tracking-tight`/`tracking-wide` on top of a size step.
Leading is inverse (looser body, tighter display); `leading-none` only on single-line
numerals. Hierarchy comes from weight + size + leading together; weights stay 400–650.
Figures are proportional by default (Round 14, defect F2): the `body` sets
`proportional-nums`, because Inter's tabular forms widen the hyphen as well as the digits
(5.91px against 8.36px at 13px), and a body-wide `tabular-nums` printed "Auto - tuning",
"Read - only" and "Highest - risk" on every page. Tabular figures are set only where
numbers are compared or must not jitter, each with `tabular-nums`: KPI numerals and their
context lines, numeric table cells (counts, scores, times, ids), timestamps, meta rows,
the time-range pill and live counters. A cell or chip that holds words ("Auto-closed",
"demo-synthetic", a case title) stays proportional; never put `tabular-nums` on a whole
table or a whole row. The chat's reading surfaces (answers, questions, suggestion text,
conversation titles, answer block titles, captions and scope lines) keep their explicit
`proportional-nums`, which is now also the default they inherit. A short reference in chat text (a case number, technique id or rule id of up to
27 characters, its punctuation not counted: "CASE-000089?", "sigma-win-proc-creation-01")
never breaks inside, not even at its hyphen; the sentence wraps between words, and a word
of 28 characters or more breaks where its line ends, its ends kept
(`starters/soft-breaks.tsx`; 27 is also the longest reference the server writes into a
start question). On start cards and case chips a kept reference is an inline block no
wider than its line, so one wider than the whole card line wraps inside it instead of
running past the card. A start card's question is `text-wrap: balance`, so its last word
never stands alone.
11px (`text-2xs`) is for badges, axis ticks and timestamps only; content text,
legends, captions and stat context are 12px or larger. A size comes from the type scale,
never an arbitrary `text-[13px]` or `text-[0.8125rem]`: since Round 19 the console grammar
guard counts every arbitrary text size in `soc/` and `ui/` (outside the badge primitive),
with today's offenders on a ratchet.

**Numerals.** A numeral never truncates and is never broken inside its digits: no
ellipsis, no clip, no `break-words` split, because a cut number is a plausible wrong
number ("≥77,77" over "7"). Nothing shares its line — a metric's context sits on its
own line under it and wraps, a delta chip wraps under it when the row is short, and a
tile's corner icons (help, drill-down) sit in the label row's corner, which reserves
their width, never over the numeral. The hero ladder counts what is drawn, the `≥`
floor mark included. `KpiTile` then measures the numeral against the row it is really
in and steps the size down — then abbreviates through `formatCompact`, with the exact
value as text, and keeps measuring the short form (it starts on the size its own length
earns and steps down again) — until it fits; only a value with a real space may take a
second line, after the smallest step. The smallest step is the floor (18px): a cell whose
numeral row is narrower than the short form at 18px (under about 100px of tile) cannot
hold a number, so never lay one out that narrow — `KpiTileGrid` keeps every tile at
least 10rem wide. `KpiTile size="fluid"` sizes the hero numeral from its own
tile, never the viewport: the numeral row is a size container and the rungs are `cqi`
clamps (25 / 20 / 15% of the row, 24–44px on the top rung) with −0.021em tracking.
Use it inside a sized cell. Tile grids use `KpiTileGrid`, whose column count follows
the tile count, so a grid never draws an empty track. Every numeral in one `KpiStrip`
shares one size (Round 19): each tile reports the step its ladder and fit guard chose, and
every tile of the same scale shows the smallest size any of them needs, so a long figure
never leaves the headline smaller than its neighbours (the Cost strip's "$0.4480" beside
"149K").

**Materials.** One translucent material, for floating chrome only: the top bar, sticky
page/control/filter bars, a sticky table or record header. Use the `materialBar`
recipe (or `materialThick` for large floating panes, or `MaterialBar` from
`@/design-system`); never a page-local `bg-*/95 backdrop-blur`. Content — tables,
charts, transcripts, evidence — always sits on an opaque canvas or card, and menus,
popovers, dialogs and sheets are solid, so translucent never stacks on translucent (a
material nested in another material, or in the glass top bar, is painted solid). On a
material the semantic tints (`--<axis>-text`) resolve to the grouped panel's stronger inks
(`--panel-<axis>-text`) in `theme.css`, so coloured text on it (the top bar's Demo and release
chips, a status badge in a sticky header) keeps 4.5:1 with any content scrolled beneath
(`material-chip-contrast.test.ts`). The
fill hides what scrolls beneath on its own, in every engine: 0.97 for bars and the top
bar, 0.98 for thick panes. The backdrop blur is decoration that cannot be relied on, and
it stops at a backdrop root: never put a filling animation (`both`/`forwards`), `opacity`
below 1 or a `filter` on an ancestor of a bar. The entrance utilities (`animate-fade-in`,
`animate-rise-in`, `animate-scale-in`) fill `backwards` for this reason; the route
wrapper's `both`-filled fade once stopped the sticky Overview band's blur on first load
(`material-gate.test.ts`). Text beneath must read as a wash of
colour, never as words: at most about 1.07:1 against the bar in both themes, measured by
`src/design-system/__tests__/foundations.test.ts` (a 0.80 fill let chart labels and
card text read through). On a material, small
text uses `text-foreground` or `text-secondary-foreground` at `font-medium`, and colour
lives on solid chips (a sticky table header lifts its column labels to
`text-secondary-foreground`). Under sticky chrome the scroll-edge fade replaces a hard
divider: `PageHeader`, `ControlBar`, `FilterBar` and `TableHeader` with `sticky`,
`MaterialBar` and the Settings section strip show it only while content is scrolled
beneath the pinned bar (`useScrollEdge` / `useScrollEdgeRef`), and drop their own
hairline while pinned. The fade hangs below the bar, so a material never sets `overflow`
on itself (a horizontally scrolling row goes inside it). Each recipe has its own opaque
token (`--material-solid`: the background for a bar, the popover colour for a thick
pane), which both the fade and every solid fallback paint, so neither changes the surface's
colour. Never animate `backdrop-filter`. `src/design-system/__tests__/material-gate.test.ts`
fails on a new page-local blur or translucent sticky fill.

Nothing lands under a sticky page band, neither keyboard focus nor a heading (WCAG
2.4.11). While a `sticky` `PageHeader` is pinned it sets the document scroller's
`scroll-padding-top` to the top bar, its measured height and the 16px scroll-edge fade
(`bandScrollPadding`), and clears it when it unmounts or stops being pinned (a
`max-sm:static` band on a phone). Every scroll-into-view honours scroll padding: Tab and
Shift+Tab, in-page links, `scrollIntoView` and find-in-page all stop with the target in
full view below the band. Do not add a `scroll-margin-top` for the band on the page's
own elements as well: margin and padding add up and push the target too low.

A pinned leading table column follows the same rule sideways (WCAG 2.4.11, technique C43).
While a `DataTable` has `stickyFirstColumn`, it sets its horizontal scroller's
`scroll-padding-inline-start` to the pinned cells' right edge, the selection column
included, and clears it when the table unmounts. Tab, Shift+Tab and `scrollIntoView` then
stop with a cell in full view beside the pinned column, never under it. Do not add a
`scroll-margin-inline-start` to the cells as well.

Sticky chrome needs a scroller that actually scrolls. The shell clips horizontal
overflow with `overflow-x-clip`, never `overflow-x-hidden`: a lone hidden axis turns
the element into a vertical scroll container that never scrolls, and every sticky
descendant — the top bar included — then leaves with the page. Pin below the top bar
with `top-[var(--header-h)]`, never a bare `top-0`/`top-4` in a window-scrolled page. A
full-width sticky bar (anything on the material) pins FLUSH at `top-[var(--header-h)]`:
an offset such as `calc(var(--header-h)+0.5rem)` leaves an unpainted slit between the top
bar and the bar through which scrolled content shows. Want breathing room? Pad inside
the material. A `calc()` offset is only for a sticky aside in its own column (a section
rail), which no content scrolls past. `material-gate.test.ts` fails on an offset material.

**Elevation.** Borders for tiled and scrolled content; shadows only for detached
portals. Menus and select lists use `shadow-menu`; popovers, hover cards, tooltips,
dialogs, sheets and the palette use `shadow-overlay`. No resting shadows on
instruments; `hover-lift` only on genuinely clickable standalone tiles. Modal tasks dim
the page with the shared scrim; a non-blocking side pane gets no scrim.

**Side sheets (Round 19).** A right-hand sheet is one of two kinds (`SideSheet` from
`@/ui/side-sheet`). An **inspector** reads a record (an audit row, an event, a rule, a
person, a source): from 1280px it sits beside the list, non-modal, with no scrim, as a
region named by its title; a click or focus on another row swaps the record and never
closes it, and Escape in a text field beside it belongs to the field; below 1280px it is
modal. A **task** edits or confirms: always modal, with the scrim and focus trapped.
Widths are named, never arbitrary: `record` (560px) for an inspector, `wide` (736px) for a
reader with charts, `default` (448px) or `lg` (672px) for a task, `full` for the case
sheet. The Audit inspector is the reference behaviour. When either kind closes, focus goes
back where it came from (WCAG 2.4.3): a sheet opened from a list row has no Radix trigger,
so `SideSheet` remembers the element focused when it opened (beside the list, the last row
focused while it was open) and hands focus back to it; a page that returns focus itself (the
Audit inspector, to the row last shown) prevents the default in its own `onCloseAutoFocus`.
Since Round 20 an inspector's host may decide its modality from its own geometry with the
`beside` prop (true: non-modal at any width; false: modal; omitted: the 1280px rule), as the
chat's one step inspector does when 640px of the conversation stay uncovered; a task sheet
ignores it.

**One event viewer (Round 19).** An event opens in `EventSheet`
(`soc/components/logs/EventSheet.tsx`, an inspector at `record` width) wherever it is listed:
Logs, a source's Events tab, a case's Evidence and a chat answer's matching events. No page keeps
its own event sheet or JSON dialog; a host passes what it already holds (`initial`) or a
reference the sheet reads again. **Keep the current record, dimmed.** When Previous or Next
(or `[` and `]`) asks for another record, the sheet keeps the one on screen, dimmed and marked
busy, until the next one lands, so the reader never sees an empty sheet and focus stays on the
control they pressed; only when that control goes away does focus move to the record's
heading. Any inspector that steps through records follows the same rule.

**Motion.** One spring vocabulary (`components/motion/variants.ts`): `SPRING_UI`
(critically damped, `bounce: 0`, 0.3s visual duration) is the default for tabs,
disclosure, row reflow and the bulk bar; `SPRING_PANE` (0.35s) for sheets, side panes
and the report panel; `SPRING_MOMENTUM` (a little bounce) only after a pointer release
that carried velocity, never for click-driven motion. `HOUSE_SPRING` is a deprecated
alias of `SPRING_UI`. Exits are short tweens. CSS overlays use the same curve through
`ease-spring` (a sampled critically damped `linear()` where supported) with
`duration-ui` / `duration-pane`. Overlays scale from their trigger: menus, popovers,
hover cards, tooltips and selects zoom from Radix's `--radix-popper-transform-origin`
through one base rule in `theme.css` (no per-primitive class), and a
dialog opened from state passes `origin` (the trigger's centre) to `DialogContent`.
Enter and exit follow the same path. Press feedback is immediate: buttons settle to
97% in 100ms on pointer-down (`motion-safe` only; link-styled buttons never scale),
and full-width rows darken on `:active` instead of scaling — the `Button` base does
this for any `w-full` button. Animate `transform` and
`opacity` only, from the current value, and never lock input during a transition.
Data on an automatic refresh never animates (`KpiTile roll={false}`).

**Accessibility media queries.** All three signals are honoured.
`prefers-reduced-motion`: JS motion keeps only opacity (`MotionConfig
reducedMotion="user"`), CSS overlays swap their scale/slide keyframes for a 150ms
opacity-only cross-fade, and press scale is dropped. `prefers-reduced-transparency`
(and `data-transparency="reduced"` on `<html>`, the in-app override for browsers that
never report it): every material and the top bar become solid. The override is the
per-user Settings → Account → Appearance → "Reduce transparency" choice
(System / On), stored in `UserPrefs.misc.transparency`, mirrored on the device in
`soc.transparency` and stamped before first paint by `index.html`
(`design-system/transparency.ts`); Safari never reports the media query and Firefox
only behind a flag.
`prefers-contrast: more`: hairlines become ≥3:1 structural lines — including the
alpha hairline variants (`border-border/70` and the like), through the
`--border-alpha-floor` the `border` colour carries — secondary text strengthens (and
is never weaker than muted text), and materials turn solid with a defined bottom rule
instead of the scroll-edge fade. The sign-in page's identity canvas re-declares its own
neutrals, so it has its own increased-contrast block: borders and the field edge at least
3:1 on the slab and the canvas, secondary text at least 7:1, the tile guides visibly
stronger (see Identity surfaces).

## Page anatomy

Every page uses the Cyber Defence Center's grammar (Round 14, operator choices C7 option 1
"panels everywhere" and C8 option 1 "title and controls only"). This section is the binding
statement; `src/soc/__tests__/console-grammar.guard.test.ts` enforces its mechanical parts.

1. **`PageContainer` owns the width and the rhythm.** It picks the width archetype
   (`fixed`, `wide`, `fluid`, `prose`) and spaces its children: 24px from the page header
   to the first module, then one panel gutter between modules, 16px, 20px from 1280px and
   24px from 1920px (the `.page-rhythm` rule in `theme.css`). Pages do not set `space-y-*`
   on it. The rule has the specificity of one type selector: it beats the browser reset of
   a paragraph, heading or list placed directly on the page (so those are spaced like any
   module) but loses to every class, so a page that still sets its own spacing keeps it
   until it migrates; a page that lays itself out (a full-height workspace) passes
   `rhythm="none"`.
2. **One `PageHeader`, the Overview header.** The title is the page's `h1` (20px on a
   phone, 24px from `sm`, 30px from 1536px; weight 650 and Inter's tracking come from the
   size step, never `tracking-tight`). Beside it: a help tip (`help`, one or two plain
   sentences, a popover so touch and keyboard reach it) and the `controls` slot (the one
   `TimeRangePicker`, Live, `RefreshButton`). On the right: `actions` (the freshness stamp
   or the primary action). There is no icon chip, no overline, no breadcrumb (the top bar
   owns the trail) and no description line: a page's explanation is its help tip text. The
   title row starts 8px below the content inset, so the title does not move between pages
   (measured 89px from the top at 1440px, 88px at 1920px). The one sanctioned extra is
   `back={{ label, href }}`, a 13px primary link with a back arrow above the title for a
   page opened from a list ("All dashboards"); it is a link, never a breadcrumb. A plain
   click on an in-app back link goes through the router, so a route-leave guard (an
   unsaved draft) is asked first; a modified click opens a new tab as usual. Only a hash
   route, a same-origin root-relative path or an http(s) URL becomes a link.
3. **Modules sit on panels.** Each module is a `Panel` from `@/design-system`: the tinted
   borderless `.surface-panel` (14px corner, no border, no resting shadow) with the
   Overview's padding (16px, 20px from 1280px, 24px from 1920px) and its title row, a 14px
   semibold `h2` with an optional muted count and caption (the window: "last 24 hours",
   "open now") on its baseline and an aside or actions on the right. `as="section"` makes it
   a region named by that heading. A table or list bleeds to the panel edge with
   `padding="none"`, which keeps the title on the panel inset and clips the rows to the
   corners, so the first column lines up with the title. A module title that sits on the
   canvas above a panel or a group (Settings groups) is a `SectionTitle` (15px semibold
   sentence case). Panels in a row or grid are one gutter apart (`PANEL_GAP`). A panel's
   title is an `h2` under the page `h1`; a panel inside a titled group passes `level={3}`
   (`ChartCard` takes the same prop), so the heading outline keeps the group above it.
   A link in the title row ("View all", "Detail") is a `PanelLink` (Round 18,
   `@/design-system/panel-link`): 14px medium primary text, underlined on hover with no
   fill, a decorative trailing arrow icon (never a typed arrow in the name) and a 24px
   target; a link that must stay an `<a>` uses `PANEL_LINK_CLASS`.
4. **No nested cards.** `Card` is for a selectable record, a contained editor or dialog
   content; never inside a panel (`Panel`, `ChartCard` or `KpiStrip`), and neither is a
   `StatCard` or a `chrome="framed"` `KpiTile` (the guard test fails on each). Charts use
   `ChartCard`, which renders on the panel; figures inside a panel are strip tiles.
5. **At most one KPI strip per page**, the shared `KpiStrip`: strip tiles on a panel,
   13px sentence-case labels, ink numerals (red only for a critical tile counting something
   above zero, always with the number), one muted context line, no icons, rules that only
   ever separate two tiles, two columns below 768px. Its tiles take the panel inset, so each
   row starts on the module edge, and every numeral sits on one row whether a tile is
   clickable or not and whether it has a context line (a tile without one keeps the empty
   two-line slot). Up to eight tiles share one row on a wide strip (seven from 56rem, eight
   from 64rem of strip). A tile that filters the page is a toggle (`pressed`): the selected
   wash plus a 2px rule drawn as a border (so forced colours keep it), with its muted text
   raised to the foreground ink (muted text on the wash is below 4.5:1). A second split of
   the same total starts with `breakBefore` (a strong rule), on the tile itself or on a
   wrapper around it such as a hover trend card. `KpiTile` outside a strip uses the same
   `chrome="strip"` grammar on pages; `chrome="framed"` (the bordered tile with an icon
   chip) is kept for `StatCard`; chat answer blocks draw the strip chrome on their panel
   since Round 20.
6. **Sections are underline tabs.** Page and record sections use
   `TabsList variant="underline"` (13px labels, no icons, a full-width hairline). The
   selected tab is its label colour and a 2px primary rule under the label, never colour
   alone; the rule is a border, so forced colours keep it, and the weight does not change
   (a bolder label would nudge its neighbours). Each tab has 6px of room on both sides so
   its focus ring frames the label; the list reaches 6px past the column to hold that room
   and insets its hairline by the same 6px, so the first label and the hairline stay on
   the column edge. The boxed rail is for an in-module view switch, and a value selector
   that is not navigation is a `SegmentedControl`.
7. **Sentence case and shared primitives.** Labels and headings are sentence case, never
   tracked capitals (since Round 19 the guard reads every shared component under `soc/` and
   `ui/`, not only pages). Interface copy uses British spelling: `-ise` ("customise",
   "summarise"), "normalised", "colour" in prose; CSS and token names are unchanged, and so
   are existing proper names such as the "Cyber Defence Center" (Round 19 D26). Refresh is the `RefreshButton` (never a hand-rolled spinning
   `RefreshCw`); numbers are a `NumberField` (never a raw `type="number"` input); a live
   condition is a `Callout`, an explanation a help tip (never `Alert variant="info"` on a
   page); nothing is smaller than 11px except the badge primitive; a destructive icon
   button is neutral at rest and red only on hover, focus and in its confirm dialog.
8. **States keep the geometry.** Loading, empty, denied, error and partial-data states
   occupy the same geometry as the final content, so the layout does not jump.

Durations, overages and case labels use the shared formatters in `@/lib/format`:
`fmtDuration(minutes)` ("6d 21h", never "165h"), `fmtOverage(minutes)` ("12d 22h over",
never "+18613m") and `caseLabel(case)` (always the case number, never the internal id).

**The guard and its allow-list.** Round 19 (UIF) widened the tracked-capitals rule to every
product file under `soc/` and `ui/` and added two rules: `arbitrary-text-size` (any numeric
`text-[...]` size there, outside the badge primitive) and `direct-date-format`
(`toLocaleDateString`, `toLocaleTimeString`, `Intl.DateTimeFormat`, or a `toLocaleString`
that formats a date, its options naming a date or time part or its receiver a `new
Date(...)`, in `soc/` and `lib/format.ts`; dates go through `@/lib/time`). Their offenders are exact entries in one allow file per Round 19
package by file ownership (`UIX.json`, `EVT.json`, `SRC.json`, `TRIAL.json`, `EVR.json`,
and `backlog.json` for unowned files such as the chat answer blocks); an entry only goes
down. `console-grammar.guard.test.ts` fails on: `eyebrow=` or
`breadcrumb=` in a page file; a page's `PageHeader` passing `icon`, `description` (unless
`embedded`) or `variant="hero"`; tracked capitals in a page file; an arbitrary radius in a
page file; a card (`Card`, `StatCard`, a framed `KpiTile`) inside a panel (`Panel`,
`ChartCard`, `KpiStrip`); a spinning `RefreshCw` outside `RefreshButton`;
`SectionShell rail`; a raw `type="number"`; `Alert variant="info"` in a page file; an icon
button red at rest outside a dialog; any arbitrary text size below 11px (`text-[10px]`,
`text-[0.65rem]`) outside the badge primitive; and any prototype preview folder or
prototype data attribute in any file under `src`, stylesheets included. Round 21 (UIL) added
the four loading rules: `inline-spinner` (a lucide `Loader2` or `LoaderCircle` import under any
alias, an `animate-spin` class, or `console-spin` outside `RefreshButton`), `page-local-pulse`
(an `animate-pulse` class), `text-only-loading` ("Loading" as JSX text or a string child, or a
KPI `sub="Loading"`, in `soc/`; a label, sr-only text and words after a `LoadingGlyph` are not
counted) and `page-layout-in-page` (`layout="page"` outside the route fallback and the boot
spinner). Their permanent floors (the header counts, the hidden case title, the pending window
captions, the Live dot and the terminal timeline marker) are in `UIL.json`. A page file is a
routed page or rule screen, or any other file that renders a routed (not `embedded`)
`PageHeader`. Violations that existed when the guard landed are listed per owning package
in `src/soc/__tests__/guard-allow/<package>.json` (one file per package, so page
migrations running in parallel never edit the same file; `backlog.json` holds files no
package owns until the orchestrator assigns them). Each entry is the exact count for one
rule in one file, so it is a ratchet: a change that fixes a violation lowers the entry in
the same change (and deletes it at 0), and the test fails until it does. A package empties
its own file as it migrates its pages. Prototype leftovers can never be allowed.

Do not repeat a page title inside the first content panel. Do not add an eyebrow such
as “Decision brief” when the actual outcome heading is already explicit. A nested
workflow can have its own section label only when it adds information.

Tabbed or embedded leaves yield width, heading, and page-action authority to their
host. They may contribute a labelled `ControlBar`, but must not nest another
`PageContainer` or detach an unlabelled refresh row. Queue filters belong in that control
band; `PageHeader` stays focused on route identity, the page's time range and refresh, and
the single primary action. An `embedded` `PageHeader` is an `h2` and may still show its
description as a line, because it is a section of a host page, not a routed page.

`ControlBar` adapts to its own available width, including inside a split pane. Put the
task-defining controls in its primary slot so they remain first in visual and tab order;
lower-priority fields, selects, and segmented controls belong in the secondary slot and
wrap after them. Only simple button-like commands may use the overflow-action contract:
they stay inline on a roomy desktop band and move behind one visibly labelled **More
actions** menu below the shared component breakpoint. Menu items keep visible text,
disabled and consequential styling, Radix arrow-key/Enter/Escape behavior, and return
focus to the trigger when the menu closes. Never move form fields, value selectors, a
sole primary action, or an in-progress command into overflow. Keep `role="group"` for
ordinary independently tabbable controls; do not advertise `role="toolbar"` unless the
implementation also supplies the toolbar roving-focus keyboard model.

## Tables, filters and lists

Round 14 (SPEC §4.9.2, operator choice C7 option 1): one grammar for every list of
records, implemented once in `ui/table.tsx`, `DataTable`, `FilterBar` and the
`@/design-system` list primitives. Compose them; do not restyle a table or a row on a
page.

**Tables.** `DataTable` is the one record table.

- A table that is a page module sits on `Panel padding="none"` with `surface="panel"`:
  it has no box of its own, its rows bleed to the panel edge and its first and last
  columns sit on the panel inset (16px, 20px from 1280px, 24px from 1920px), so the
  first column lines up with the panel title. `surface="bordered"` (the default) keeps
  the one hairline box for a table on the canvas.
- Operational tables are compact (the default): a 36px header row and rows of about
  38px. Column headers are 12px medium, sentence case, muted, with no wash behind
  them; a pinned header wears the material (see Materials).
- Declare a `kind` per column: `id`, `time`, `ip` and `number` never wrap and use
  tabular figures (`number` aligns right); `id` is also set in the identifier face (12px
  JetBrains Mono), so "CASE-000100" fits a 120px column whole; `text` (the default)
  stays proportional. Never set tabular figures on a whole table or row, and never break
  inside an identifier.
- Declaring a `width` on any column switches the table to `table-layout: fixed`, so the
  widths hold; give flexible columns a `minWidth` (the Cases title column is 280px). A
  fixed layout shares the spare width equally among the flexible columns, so the table
  plans for every one of them at the largest of their minimums and scrolls sideways
  rather than squeeze any below it. In a fixed-layout table every cell is one line and
  never runs over its neighbour. A text cell, and inline text inside rich content (a
  link, a label), is cut with an ellipsis. An atomic piece (a badge, a chip, an icon)
  cannot take an ellipsis, so it is clipped at the column edge and the cell's trailing
  1.5rem fades out (`data-cut="fade"`, measured after each render and on every column
  resize), so a cut always shows. Rich content clips sideways only, and its clip box
  reaches 4px into the cell padding, so a focus ring on a control in the cell is drawn
  on all four sides. The full value is the hover title only while the cell is cut
  (`TruncatedText`, which custom cells use too) and stays in the DOM for screen readers;
  a rich cell names its plain value with the column's `text` (else its text content is
  used), so a cut badge still has a readable title. A column meant to be read whole
  sets `wrap`, and a page gives its columns widths that fit their usual values (a badge
  column as wide as its longest common label) rather than relying on the fade. A control
  in a cell (a link button, a menu trigger) must fit its column, or shrink inside it
  (`max-w-full` on the control, `truncate` on its label), because a control cut at the
  column edge loses the trailing side of its focus ring with the rest of it.
- A table wider than its panel scrolls inside it with a right-edge fade while more
  columns are hidden; `stickyFirstColumn` keeps the record's name in view (its cells
  keep the row's hover and selected tint, and a `rowAccent` band moves onto the leading
  sticky cell, composed with that tint). Prefer fewer default columns, with the rest
  behind Columns, over a sideways scroll.
- Nothing to list at all: `emptyState` replaces the whole table, header row included,
  with an `EmptyState` on the panel. Nothing matches the filters: `empty` keeps the
  header and puts the explanation in one row under it. An emptied later page (rows
  closed by bulk work, a stale page in the link) is not "nothing at all": it keeps the
  header, the `empty` row and the pager, so the reader can go back.
- No pager for one page: the footer appears only when there is a second page, a page
  size that would change what is shown, or a selection to count.
- A label read inside a sentence is sentence case there too: the table's loading status
  reads "Loading cases" from `ariaLabel="Cases"` (`inSentence` in `DataTable.tsx`), and a
  leading acronym keeps its capitals ("Loading RBAC roles"). Use `inSentence` wherever a
  title is spliced into a sentence.

**Event tables (Round 19).** `EventTable` (`soc/components/logs/EventTable.tsx`) is the one
table of raw events (Logs, a source's Events tab, a case's Evidence), on `DataTable`'s grammar
with fixed row heights (38px, 30px compact), so loading, dimming or a swap never moves a
row; above 400 rows only the rows in view (and 20 either side) are drawn. It is **one tab
stop** (a roving tab index): only the keyboard's row (the first drawn row until one is
chosen) is in the tab order, so Tab leaves the table in one press. On a row, `j` or Down
and `k` or Up move, `Enter` or `o` opens the event, Right and Left move between the row's
time (its open button) and its rule link, and each move is announced ("Row 3 of 200:
21:12:35, Splunk, web_access"). A long keyboard list of records follows the same rule
rather than putting every row's controls in the tab order.

**Filters.** `FilterBar` is the only filter layout: the search, at most three primary
filters (the rest behind "More filters", whose button counts the active ones), the
active filters as removable chips ("Remove filter: Severity: High") and "Clear all".
It is a labelled group, never a toolbar. On a panel it draws no rules (`variant="plain"`,
the default) and sits on the panel inset above the table it filters; the hairline band
(`variant="band"`) is only for a page not yet on panels. Below 768px the bar is the
search and one "Filters (n)" button that opens a bottom sheet holding every filter with
its visible label. Removing a chip moves focus to the next chip, else the previous one,
the search, the bar's first control or the bar itself, never to the page body; "Clear
all" in the phone sheet keeps focus inside the sheet, on "Done". The "More filters"
popover is a dialog named "More filters". Each filter control's accessible name contains
its label ("Filter by status" for Status).

**Page data controls.** A windowed page has one `TimeRangePicker` in the page header's
controls slot, with the page's own `presets` and `refreshOptions` when it supports fewer
ranges or cadences, and one `RefreshButton display="icon"` beside it (its name shows in
the shared tooltip on hover and keyboard focus, never as a native `title`). The picker's
trigger is named from what it shows: its accessible name starts with the words on the
trigger and then says what they are ("Last 24h, time range"). When the trigger shows
words other than the whole range (the `chrome="command"` abbreviation, or a range's
`shortLabel` on a phone), its description and its tooltip give the whole range. The
auto-refresh cadences read "Off" and "Live" in sentence case. A section that refreshes
on its own (Users, Sessions) uses the labelled `RefreshButton` in its actions. No other
spinner exists.

Since Round 19 the picker is the only time range control and draws one chrome: a quiet
outline (transparent fill, the 3:1 input edge, foreground text) in the proportional face
with tabular figures; `chrome="command"` only selects the short label form a page header
uses ("Last 24h"; only a counted unit shortens, so "Last week" stays whole). The cadence
trigger is led by its timer icon (the Live pulse replaces it). Two opt-in sections:
`calendar` (Today, Yesterday, This week, Last week, This month, rounded in the viewer's
zone; a week starts on Monday) and `custom` (From and To, each a date and a time field,
under a line naming the zone, "Times in UTC" or "Times in Europe/London (UTC+0)",
validated on Apply with the error tied to the fields; it emits ISO bounds and a
`formatRange` label). A page that turns either on accepts any `from` and `to` and sends
`resolveRange` bounds, never date math the server would round in UTC. A page-local range
control (a `Select` of look-back windows, a team range control, a second Custom button)
is replaced by these sections.

**Record lists.** A list of records that are not a table (enrichment providers,
runbooks, sessions, system workers) is `ListRows` of `ListRow`s on a panel: the title,
one muted line, a status only for exceptions, an optional control (an on/off switch
named for the record), one trailing action and the rest in the row menu. Rows are
divided by hairlines, never boxed: a list of bordered cards is not a list. The row opens
its record from one control named by its title, whose hit area covers the row.

**A link standing alone.** A link that stands alone in a row or a list (a rule name in the
Auto-tuning or rule sheet lists) is at least a 24px box (WCAG 2.5.8): `RuleLink
target="block"` (`block px-0 py-1`, no horizontal padding, so the text keeps its column
edge), or another 24px box. A link inside a sentence keeps its line height.

**Links that navigate.** A row, row action or Settings row that opens another Console
page is an `<a href>`, and a plain click on it goes through the router
(`useRouteLinkClick` in `soc/route-link.ts`), so a page's unsaved-changes guard is asked
before the page changes; a modified click keeps the browser's own behaviour (new tab,
new window). Only a safe href becomes a link (`safeRouteHref`: a hash route, a
same-origin path or an http(s) URL); anything else renders the title as text, the row
action disabled, or the Settings row without a link.

**Fact grammar (Round 21).** A case or system fact is never a chip. A state is a glyph and
words with no border, fill or padding (`CaseStatus`, `SeverityWord`, `OutcomeWord`,
`AiVerdictWord`, `DispositionWord`, `UrgencyWord` in `soc/components/fact-words.tsx`). A number
is a tabular figure: `RiskFigure` reads "Risk 21 Low", the label muted, the number in the
foreground ink and the band word in the band's text colour, by the one rounding rule the risk
explanation uses (`displayScore`, `displayBand`); `ConfidenceFigure` is a plain "55%" with no
colour, since the product defines no confidence bands. A chip is kept for labels and tags only
(a category, a kind, the Analyst provenance tag, a tag on a case). A system state is a
`StatusDot` from `soc/components/system-states.ts`: neutral when healthy or in progress, coloured
only for an exception; a running job keeps the info tone. An outcome always draws its actor
glyph (a person, the AI or a question mark for an outcome not recorded), never a severity glyph,
so a reader sees who decided before reading the words; a disposition nobody has classified keeps
its own glyph and axis colour. The retired chips (`OutcomeBadge`, `AiVerdictChip`, `RiskBadge`,
`VerdictBadge`, `DispositionBadge`, `ConfidenceBadge`, `UrgencyPill`, `StatusBadge`,
`AutoClosedBadge`) stay exported for one release, and the fact grammar guard
(`soc/__tests__/fact-grammar.guard.test.ts`) holds their remaining uses to an exact ratchet.

**Case status.** A case's lifecycle status is `CaseStatus` everywhere it shows (Round 19):
the status glyph and sentence-case words ("Investigating", "On hold", "Open · awaiting
analyst"), no chip and no colour, `size="sm"` in a cell or row and `size="md"` in a record
header. An ended case shows its outcome instead, its actor glyph and words (`OutcomeWord`);
the AI verdict is the AI glyph and words (`AiVerdictWord`), labelled "AI verdict" where it
could be mistaken for a person's outcome (Round 21). `StatusBadge`, the tinted chip, has no
page left (the chat tables and the case's WhyPanel moved at the Round 19 integration); it
stays exported for one release.

**Severity in rows (Round 19, D43).** A row on Cases, Logs, case Evidence or a chat table
shows severity as `SeverityWord`: the band's glyph and word in the band's text colour, no
tinted chip. A record header's meta strip uses `SeverityWord` too ("Critical severity", Round
21). A log row's level is `LogLevelBadge` (`soc/components/logs/LogLevelBadge.tsx`),
which renders `SeverityWord` and keeps the source's own reading in its tooltip ("Severity 12
on this source's 0 to 15 scale."), so a source's scale is never lost; the word, never the
colour alone, carries the meaning.

**Badges and disabled actions.** A dense badge (a table cell, a meta row, a panel title) is
`Badge size="sm"` (`px-1.5 py-0 text-2xs`), never the padding by hand. A disabled primary
button is neutral at full opacity: no fill, muted text and the decorative hairline edge, so
an idle form's disabled action is never the loudest thing on it and never looks like an
enabled secondary button (whose fill is the muted fill in both themes); other variants keep
half opacity. Where a form is
idle rather than invalid, prefer an enabled action that explains on press, or a disabled
one with the reason beside it.

**Status and actions.** A status is a `StatusDot`: a 6px dot and words, coloured only
when it is not the healthy default ("Needs key", "Unsupported"); "Ready" and "Active"
are the default and are not badged. The system vocabularies live in
`soc/components/system-states.ts` (Round 21): a worker reads the Health page's words and
tones (Running, Paused and Off neutral, Failing critical, Stopped warning); a job is neutral
when queued, succeeded or cancelled, the info tone while it runs, warning when partial and
critical when failed; a proposal's decided status is neutral and an expiry warning; a tuning
rule's Needs attention is warning and its other states neutral. Row actions are `RowActions`: neutral ghost icons
named by their label (also the tooltip), with destructive ones neutral at rest and red
only on hover, keyboard focus and in their confirm dialog; the row menu is named for
its row ("More actions for CASE-000048") and lists destructive actions last. Row action
targets are 44px on a phone, where they are the row's primary controls, and 32px from
640px.

**Demo mode.** A page says Demo mode is shaping what it shows with one `DemoNotice` (Round
19): one quiet line under the page header (or at the top of the panel or sheet it
concerns), the flask glyph, "Demo mode:" in the foreground ink and the page's own plain
sentence. The spelling is "Demo mode" in interface copy. The top bar chip stays the only
amber Demo signal; never an amber badge on a panel title or right-aligned header text.

**Messages.** A `Callout` has three intents only: `warning` (a live condition), `error`,
and `intro` (a first-run explanation the reader dismisses once, remembered per user in
`UserPrefs.misc.dismissed_intros`). An intro's id follows the server's grammar
(`DISMISSED_INTRO_ID_PATTERN`: lower case letters and digits, then `_ . : -`, at most 64
characters); an intro with any other id is not dismissible, since the server would drop
the id and the note would come back. Dismissing moves focus to the next visible control.
Reassurance that does not change what the reader
does is a help tip, not a callout; `Alert variant="info"` in a page file fails the
console grammar guard.

**Forms.** Every labelled control goes through `Field` (label above, help below; inside
a `SettingRow`, label and help on the left with the control on the row's end, or, for a
`wide` row, label and help above the control at full width). `Field` itself draws only
the stacked layout, because it ships at first paint with Login and Wizard; a row layout
is a `FieldLayoutRenderer` that places the parts `Field` has already wired. The two
Settings rows are `inlineFieldLayout` and `wideFieldLayout` in the lazy Settings
primitives (`pages/settings/field-layouts.tsx`, re-exported by `primitives.tsx`):
`SettingRow` provides one through `FieldLayoutContext`, and a lone `Field` takes one
through its `layout` prop (`layout="stacked"` wins over the context). Every number is a
`NumberField`: one box holding the number, its unit and, when the field accepts values
of up to four digits, the − and + steppers inside its right edge (pointer conveniences
outside the tab order). It is an editable spinbutton: its bounds and value are
announced, the arrow keys step and PageUp and PageDown step by ten, while Home and End
keep moving the caret. It is as wide as its numbers, never as wide as its column: 8rem
for up to four digits with a short unit, the next size up (12rem, else full) when the
digits, the unit and the steppers need more room, and 12rem when there is no maximum.
A field the reader only tabs through commits nothing, so a stored value is never
rewritten by focus alone.

## Activity and audit logs

Round 14 (SPEC §4.5, operator choice C1 A): every record of who did what reads the same
way, whether it is the Audit log page or a case's activity.

**The list.** An audit list is one keyboard grid on one full-bleed panel, newest first,
with a single roving tab stop: Up and Down move, J and K move and open the record (focus
stays on the row), Enter opens it (focus moves to the inspector title), Home and End jump,
and moving past the last loaded row loads the next page. The columns read Time, Outcome,
Event, Actor, Target and Summary; Outcome is the second column so it stays in view beside
an open inspector, a phone shows Time, Outcome and Event, and Target folds away below
1280px. Every column is one line (`table-layout: fixed`): a long value truncates with its
full text in its title, and nothing scrolls sideways. A scope line under the controls says
what the list holds ("Showing 1 to 50 of 1,284 events · last 7 days · times in UTC ·
newest first", "at least" when the store can only bound the total). "Load more" at the
foot pages through one fixed snapshot, so the total does not move under it. Agent activity
folds each investigation into one row whose steps show and hide in place.

**The inspector.** Opening a record shows it in a 560px sheet from the right. From 1280px
it is non-modal, a labelled region beside the live list (clicking another row swaps the
record); below 1280px it is a modal dialog with a focus trap; below 640px it fills the
screen. Its sections are divider-led, never nested cards: **Who**, **What changed**,
**Details**, **Raw record**, **Record** and **Related**. A field an older row does not
carry is left out, never shown empty. Escape or Close hands focus back to the row last
shown. The record's address is part of the URL (`record=`), so a link opens the same
record; opening and paging records replaces the hash, so J and K never flood the history.

**Values.** Every value is a plain text node (#9): the prompt excerpt and tool output sit
in code blocks labelled as untrusted log data, stored data is shown verbatim, and a secret
is never shown, only that it changed. Times are UTC by default with a per-viewer local
option (the page's own switch, which moves to the Appearance time zone when the page
adopts `@/lib/time`). A filter change is a navigation, so Back returns to the previous view.

**Case activity.** A case's activity (`CaseActivityFeed`) is a timeline, not a log
viewer: each row reads as one plain sentence, with internal actor tokens shown as names
("Case manager") and `key=value` summaries rewritten as words, and the recorded text one
click away under **Details**, exactly as the audit log holds it (#2). One in-module
`SegmentedControl` ("Show activity by": All, Human, AI, System) filters it. A running
investigation adds transient step rows above the persisted timeline; they are narration,
never a record, and nothing is decided from them (#3).

## Empty-state semantics

Use the shared `EmptyState` with an explicit `state` whenever a Console surface has
loaded but cannot render its ordinary content. The state is an operator truth, not a
decorative tone:

- **`first-use`** — the capability is available, but its prerequisite configuration
  or first record has not been created. Name the missing prerequisite and offer the
  safest create/configure action when the operator is allowed to take it.
- **`no-data`** — the requested scope loaded successfully and contains no records.
  State that scope without implying success, failure, or a disabled capability.
- **`no-results`** — records may exist, but the current search or filters exclude all
  of them. Preserve the operator's filters and provide one clear/reset action.
- **`success`** — absence is the confirmed desirable outcome, such as a completed or
  clear attention queue. Say what was checked and what the operator should do next;
  do not infer success from missing, degraded, or unavailable evidence.
- **`unavailable`** — a known disabled, unsupported, or unmet prerequisite prevents
  the content from being produced. Explain the prerequisite and the safe recovery;
  a request failure remains an error, and authorization denial keeps its own gate.
- **`error`** — a load or operation failed. Keep the failure actionable, preserve any
  usable stale content, and offer Retry when safe. Legacy `variant="error"` remains a
  compatibility alias for this semantic state.

The title names the outcome; the description says why content is absent and gives the
next safe action. `EmptyState` supplies the state-appropriate marker and accessible
group/status/alert semantics. Do not use a calm no-data state for a failed request, or
celebrate a clear queue unless the loaded evidence proves it.

## Queue and detail workspaces

A desktop list/detail split uses one hairline, focusable separator rather than two
unrelated cards. Pointer resizing and keyboard resizing are the same operation: Arrow
keys make a documented small step, Shift+Arrow a larger step, Home/End reach the safe
bounds, and double-click resets. Clamp both panes to usable minimums, persist only a
presentation preference locally, and remove the handle below the desktop breakpoint;
compact layouts use an explicit back-to-list path. A compact layout lands on the list
(Material 3 list-detail: one pane at a time, the list until an item is chosen): a split
may open its first record on arrival only where both panes show, and a deep link that
names a record still opens it at any width (Round 18; the Case Manager opens its newest
case on arrival only in the xl split).

A routed split workspace may reclaim the shared shell gutter down to a consistent
16px operational inset on every side, but it remains framed rather than touching the
navigation or viewport edge. Such a workspace may own its frame as Chat does: no routed
page header (the top bar's breadcrumb already names the page) and an `sr-only` h1. The
Case Manager does both (Round 16): its board takes 8px of the shell's 24px top and
bottom inset back (`-my-2`, `h-[calc(100dvh-5.5rem)]`), so the split frame starts 72px
from the top of the window and the page never scrolls. Below the split, its back-to-list
bar steps aside once the case header carries a Back of its own (marked
`data-case-header-back`), so a phone keeps one back path. Inside the detail pane, header,
tabs, and every tab panel share one responsive 16 to 24px content rail. Do not stack
page, pane, and panel padding into separate 32px gutters; the resizable detail pane must
spend its width on evidence.

Queue rows are a divided list, not boxed cards. A row has two lines: the title and its
relative age, then the severity word, risk score, the status as sentence-case text with
its glyph (a queue that has an outcome of record shows that instead, see below) and the
display id. The status comes before the id and truncates only when nothing else can give
(Round 18): the id never truncates, and below a 26rem queue a case number shows only its
trailing sequence ("000046"; `splitCaseNumber`, `CASE_NUMBER_PREFIX`), with the full number
in the row's accessible name and hover title. The prefix hides only when every numbered row
loaded in the queue shares it (`sharedCaseNumberPrefix`, at least two rows), so the digits
left on screen still tell any two rows apart; a template with a date after the sequence, a
yearly reset across years or a changed prefix keeps every number whole. A status lozenge cut to "Investigat..." hides
the one word the row exists to show. A secondary fact that adds to the title stays in the row's
accessible name. The word carries severity. A left rail marks a Critical or High case
nobody has responded to yet, by the SLA response rule (Round 21, `queueRail`); that fact is
also in the row's accessible name ("awaiting a first response"), the severity word's title, the
queue footer's count of the railed rows beside a swatch of the rail, and the page help, so the rail
is never the only place it is said. Hover, keyboard focus, selected (checked box and a
light tint) and open (a stronger tint, a primary edge rail and `aria-current`) never
look alike. Labels and titles are sentence case, never tracked capitals. Panels inside a
resizable pane lay out against the pane width with container queries, not the viewport.

The Case Manager queue (Round 12, calmed in Rounds 15 and 16) keeps that grammar and
adds to it. Its scope (Active, Mine, Review with its pending count, All), filters, search
and sort are answered by the server over every case, paged with Load more, and the scope
line in the list footer, beside Load more, always states loaded against total ("1 of 68
active · 50 loaded"); a client-side filter of a recent window is never the queue. Its
default width is 28% of the board, 340 to 520px. Above the list is one control band of
two 32px rows in 10px padding with an 8px gap (92px inside its hairline). Row 1 holds the
scope `SegmentedControl`, then Live (a dot, with its word once the queue is 28rem wide),
Refresh, a view menu (sort, compact density, Hide queue where the split shows, and the
keyboard shortcuts) and the "About Case Manager" help tip; below a 400px queue the scope
fills the row, so Refresh and "About Case Manager" move into the view menu. Row 2 holds,
for a role that may do bulk work, the "Select visible" checkbox, then a `FilterBar` with
the search and `primaryCount={0}`, so Severity, Status and Closed by sit behind its one
"Filters (n)" control with their removable chips and Clear all. The AI queue notice ("AI
is investigating 2 new alerts. They join the queue when the investigation finishes.") is
the band's third line, one 16px line that truncates and takes no room while it has
nothing to say, so the band grows by 20px at most (see AI investigation signals). A bulk
bar with the selection count appears only while something is selected (or a bulk job
runs or reports). Rows are two lines beside a 40px leading slot. The slot shows the severity
glyph; for a role that may do bulk work it becomes the row checkbox on hover and focus,
and stays the checkbox while anything is selected or a bulk job runs, and always on a
touch screen (a role with no bulk action keeps the glyph). Line one is the title (one
line, its full value accessible) and the age; line two the severity word, "Risk N", the
case number, and either the status of an open case or the outcome (its actor glyph and
words) of a case that ended, never both, with the owner monogram at the end. "Risk N" is neutral
(`text-foreground/80`): the severity word (and, on an unanswered Critical or High case, the
rail) carries the row's colour, and the
risk keeps its band colour in the case header and in the inspector's Signal section. It
wears the risk explainer's mouse-only row hover card, with no focusable content inside
the row; the row's accessible name carries the number. While the AI investigates a case,
its run mark takes the status glyph's place inside the status node (before the outcome
on a case that ended), never the case chat glyph's slot before the age, so a row
can show both, and the row's accessible name says so. The runbook chip and the source
fact are not on the row. A compact density is one line. The
list is one tab stop with a roving focus (↑/↓ or J/K move and open, X or Space select,
Enter moves into the case, / searches, ? lists the shortcuts) and rows update live from
the `cases` realtime topic. Where the split shows, `[` (or Hide queue) folds the queue to
a 44px strip with Show queue, Previous and Next and the open case's position; while it is
folded, J and K step through the cases from anywhere on the page, / shows the queue and
searches it, and the choice is kept per viewer. A live change is checked against the
whole view (scope, status, owner, search, severity): a row that no longer matches leaves
the window and the total, a case that now lists inside the loaded window appears, and
Load more re-reads the window rather than skip a case when the live order has shifted.
"N new cases · Show" re-reads the window grown by the new cases, never just the first
page, so rows the analyst loaded (and the open case) keep their place. When the open case
leaves the view (a plain Close, or a live change), the roving stop moves to the row that
took its place and the first J/↓ (K/↑ when the last row closed) or Enter opens that row
rather than skipping it. With no case open, the detail pane says "No case open" and
offers up to three counted shortcuts into the queue (critical cases, cases awaiting an
analyst, reviews waiting); each count is the server's exact total for the filter its
button applies, and an unknown or zero count leaves its button out. A count that claims
an exact total (the Cases "Needs human" tile) is made from structured filters (status, AI
verdict), never the free-text search. A single-letter shortcut never fires while focus is
in a control that takes letters itself (text, a select, a menu, a radio group), and the
shortcuts sheet lists only the keys the viewer's role and layout can use.

Row selection is independent of row navigation. “Select visible” means the filtered
rows in the loaded client window and never implies every server match; "Select all N
matching" is a separate, explicit control that snapshots the server's matches. A row
checkbox is a sibling of the row's open control, never nested in it; it may appear on
hover or focus, but stays visible on touch screens and once anything is selected (the
Case Manager shows it in the row's leading slot; X or Space selects a row whose checkbox
is not showing yet). Mixed bulk operations expose progress and per-record
partial failures; successful records leave the selection while failures remain
retryable. Every bulk or single path that ends a case (close, resolve) collects a
disposition first. Permission hiding in the Console is guidance; the API must recheck
every action.
A bulk Set status or Set disposition leaves out the cases the AI agent closed (terminal,
with an agent close as the first decision): the form says how many and why ("Cases the
AI agent closed are left out; review them instead."), the confirmation repeats it, and
a selection made only of such cases queues nothing. A bulk close says that screenshots
are added on each case, never collected in bulk.

**Case outcome.** Status answers "where is the work", the outcome answers "what was it"
and the AI verdict answers "what did the model think"; the three never share a style
(status is its glyph and words, the outcome its actor glyph and words in the disposition's
colour with an `Analyst` tag, the AI verdict the AI glyph and words; Round 21, the fact
grammar). Once an analyst classifies a
case (the classification history entry, exactly as the ground-truth authority reads
it), the classification is the headline ("Closed as false positive") and the AI verdict
stays as a labelled secondary line. On a case the AI agent closed, a recorded auto-close
review grade (the same `isReviewGrade` test the statistics read) is the headline instead:
"Reviewed: false positive" when the reviewer agreed or was unsure, "Review disagreed: true
positive" when not, with the AI verdict still secondary. Ordinary feedback never becomes
the headline. One shared helper decides it for the case header,
queue rows, the Cases list, hover cards and grading; a disposition value alone is never
treated as an analyst's call.

**Case header.** The header stays put above every tab and is the same height for every
case: a 44px title row, a 24px meta strip and 36px underline tabs, 118px in all, with the
same padding at the top of every tab body. The title row holds the title (from a 40rem
pane one line, truncating first; below it, up to two lines clamped inside the 44px row;
its full text on hover and in its accessible name at every width), one
primary contextual action, the Take action menu (every other verb), Ask AI, a "More
options" menu (copy link, open in new tab), the inspector toggle (`]`) and Back. Below a
40rem pane (a phone) the primary action keeps a short visible word ("Close", "Acknowledge",
"Resolve", "Reopen", "Resume", "Review") inside its full accessible name, never an icon
alone; Take action shows as an icon named for assistive technology; and the header has one
overflow menu: More options hides and Take action holds the case link (Copy link, Open in
new tab) as its last group. The meta strip never wraps: the case number with its copy control, severity,
the status while the case is open or its outcome once it ended, the risk ("Risk 21 Low",
its explanation on hover or click), the AI verdict (explained the same way) with the live AI
run chip after it, the owner (its one editable home, opened with M), the SLA while open
and the review chip while an auto-close review waits. As the pane narrows, items give way
by container query, never the viewport: the risk below 30rem, the long severity
label and the outcome's `Analyst` tag below 36rem (its word is still read aloud), the
verdict below 40rem (below 48rem while the AI run chip shows: below those widths, beside
the longest status words, it would sit at its floor), the owner's name and the review
chip below 44rem, the SLA below 52rem. The owner's
monogram never hides, and the case number never hides. On a short line the owner's name
gives way first, whole: a name that would show cut is hidden (the monogram stays, with the
full name as the owner button's hover title) and comes back on a new owner or once the
strip has grown by the name's width; then the verdict's words down to the verdict's 5rem floor (its label and
confidence keep their width), then the start of a long case number, and the status words
or the outcome give way last, only once the others are at their minimum: on a phone-width
strip, where the owner's name and the verdict are already hidden, a long case number and
then the status truncate. A control on the strip never shrinks to a box of no size: an item
that no longer fits hides, so it leaves the tab order and the accessibility tree. A case
number longer than twelve characters ends in a middle ellipsis on a short line, down to its
first five characters and its last six ("CASE-…000041"), and takes the room of 20
characters at most; its whole value is its hover title and what assistive technology reads.
The default template's numbers ("CASE-000046") never shrink. The
outcome is never cut: when the outcome gives way, the `Analyst` tag drops whole first
at any pane width (a long case number leaves the line short on a wide pane too), then the
outcome's words end in an ellipsis after its glyph, and the whole outcome is its hover
title. A review
sample has no band in the header: its sentence is the review chip's hover and the
Summary's first block. Tags, the campaign, Ask AI about the case and the Sample mark live
in the inspector; the factor reading of the risk is the Summary's risk composition (the
inspector's Signal keeps its digest and has no factor disclosure since Round 18). The primary action follows the status: Acknowledge when new; Close case while open,
investigating or awaiting an analyst (Escalate is in Take action, and C opens the close
dialog wherever a close is allowed); Resume when on hold; Mark resolved when escalated;
Close case when resolved; Reopen when closed. A case the AI agent closed whose auto-close
review is pending shows Start review instead, and Reopen moves into Take action; on any
other case the agent closed, Take action offers "Review this auto-close" in place of Set
disposition while a review can still be recorded (Set disposition stays hidden either
way). Facts about the case live once, in the inspector: a column beside every tab from a
52rem pane (272px, 304px from a 72rem pane), shown or hidden with `]` or the header's
toggle and kept per viewer, and a non-blocking side sheet in a narrower pane, where the
toggle opens it. It has six sections divided by hairlines, each heading the plain control
that folds it, kept open or closed per viewer: Outcome (with why the case is waiting),
Signal, Times, Source and entity (with the related-cases link to Evidence), Tags and
campaign, and Record, closed at first (the cost with its per-call rows, the build, the
investigator runbook, the classification history and "View all fields"). T and "Edit
tags" open a hidden column first when it fits, and the sheet first when it does not; they
open a folded Tags and campaign section and bring it into view, so the editor is never
out of sight. The
record sections are six underline tabs, one lane each: Summary, Evidence, AI
investigation, Response, Activity and Chat, on Alt+1 to Alt+6. The Summary keeps the id
`overview`, and a link may name it `tab=summary`. Older links still land:
the retired Timeline tab and the "what happened" section open Evidence there, and so do
the retired Threat context tab and the threat-context and related-cases sections.

**Case tab bodies.** Every tab body except the Summary is flat: sections divided by one
hairline, each under a plain `text-base` heading (no icon, no card, no tinted panel), with
a section's secondary detail behind a disclosure rather than a nested card. The parts of
one section (Threat context's MITRE techniques, indicator reputation, clustering and asset
context) are set apart by space under a smaller heading, never by a second hairline that
would read as a sibling section. A link to a section holds it at the top of the pane while
the content above it loads, and lets go when the analyst scrolls. A fact has one home: no
tab repeats the header meta strip's current values (severity, risk, the AI verdict and
confidence, owner, SLA, and the current status or outcome) as values. The header keeps the
current values as chips, and the Summary's Situation band draws the instrument behind
them (Round 18): the confidence against the auto-close bar, the risk's composition and the
SLA clock, which a chip cannot show. A tab may name what happened as an event: the
Summary's Activity clock marks a decision, an acknowledgement or a close when it happened,
and its Situation band says who settled the case. The inspector is a digest beside the
tabs, so a tab may name what it lists (the Summary's scope and related cases).
The **Summary** (Round 17, the Brief before it; redrawn in Round 18 as a visual incident
overview in the manner of Microsoft Sentinel, Defender XDR, Cortex XSIAM and CrowdStrike
Falcon) is the one case tab drawn as modules, and every module but the AI summary carries
one data graphic drawn from recorded data. Each module is the design system's `Panel` (the
tinted borderless `.surface-panel`, a 14px semibold `h3` title, at most one provenance tag,
and one title-row link to the tab or section that holds the whole of it, a `PanelLink` like
every panel's (a module's in-body links, "+N more" and the sheet links at its foot, stay
quiet muted words)), on a grid that follows the case pane through `@container/summary`: one column, two
from a 36rem pane, three from 64rem, with a 16px gap (20px from 64rem). A module without a
tag keeps the tag's 18px box, so titles side by side share one baseline, and a module with
nothing to draw does not render. The order is fixed in the DOM: the review note and an
investigation error as notices above the grid, then:

- **Situation** (a band, the row at every width, before the AI summary: D5): three
  instruments side by side from a 48rem band; from 34rem the verdict and the risk side by
  side with the SLA under them. The band has no visible title: a visually hidden `h3`
  "Situation" names it, and each instrument's label is an `h4`, so heading navigation
  reaches it like every other module. *AI verdict*: the verdict word with its icon, the
  confidence as the band's large figure inside the decision explainer, a gate meter (the
  confidence as a solid fill and a dot on a 0 to 100 track at most 28rem long, the
  auto-close bar of today's policy as a labelled tick, the part past the confidence
  hatched when that verdict's auto-close is off, never the confidence itself) and ONE
  caption line against **today's policy** ("Meets bar 85% and ceiling 30 · today's
  policy", "Auto-close off for true positives", "Never auto-closes") inside the decision
  explainer, which holds the whole two-condition sentence and reads the gate recorded at
  decision time beside it; then ONE decision row (who settled the case, below, with
  "agrees with AI" as a small check mark on a person's classification that agrees) and
  "View record", which opens the Decision record. The band is a picture, not a
  paragraph: it never repeats the policy fact in a second sentence, and never says "a
  person decides" once someone has. *Risk*: the score over 100 inside the risk explainer, a
  stacked bar of the recorded factors (each segment its contribution to the score, its
  value times its weight over the weights in force, coloured from the chart ramp and
  never told by colour alone: the legend names each factor with its points, each in its
  own explainer), each part placed at the sum of the parts before it with its separator
  painted inside it, so the fill ends exactly at the score and a score under the ceiling
  never crosses its tick, the auto-close ceiling as a tick, and one lead line ("Mostly
  reputation", "Led by volume and velocity"); a case scored before the weights were
  recorded says "The weights in force were not recorded, so the parts cannot be drawn.",
  draws the score alone and lists the five stored factor values (0 to 100), each in its
  own explainer. *SLA* (only under an enabled SLA policy): the server's SLA reading as a
  headline and one row per clock (response, resolve), each a bar of the time used against
  its target, broken past four times the target so an overrun never flattens the rest,
  with its words ("Met in 10m of 2h", "1h 53m left of 2h", "Overdue by 42h") in an
  explainer. Every track (gate, risk, SLA, the case clock, the Scope bars) is the muted
  fill with a 1px `--border-strong` outline, 3:1 against the panel in both themes (the
  contrast gate's "Summary track outline" pair), so an empty track never disappears; a
  threshold tick's 11px label keeps 4px clear of the next line. Every fill the graphics use
  as a cue is 3:1 against the panel in both themes (the contrast gate's "Summary graphic"
  fills): where the light theme's own fill is under it (medium, warning) the graphic takes
  that colour's panel text step. Under forced colours every drawn part keeps a system
  colour (a fill CanvasText, Highlight or GrayText, a hatch its stripes, a separator
  Canvas) through its `data-summary-fill`, `data-summary-hatch` or `data-summary-sep`
  marker, and a track draws a real outline in place of its ring.
- **AI summary** (ai, two columns at three with the Response beside it, else the row: the
  model's own reading in at most three sentences at 16px medium, clamped to five lines;
  the recommended action as one pill, "Recommended action: ...", while the case is open,
  wrapping to two lines rather than cut; one muted line naming the logs the investigation
  queried; and **Key findings**, up to four rows from the rationale's evidence, with an
  event-count chip that opens those events on Evidence. One finding sits under the
  reading; two or more sit beside it from a 48rem module. A finding's mark follows the
  verdict, never an alarm on a benign case: "Found" in the high tone on a true positive,
  "Found" in the foreground on needs-human, otherwise a neutral "Finding"; a ruled-out
  check reads "Clear". A case the AI has not assessed is titled
  "Summary", untagged, with its system summary; a queued or running run adds one muted line
  in the queue's words).
- **Response** (the runbook run as a phase strip: one cell per step in phase order, every
  cell the same width, done, skipped (hatched in the full muted ink, 3:1), waiting or
  current, the steps not yet done outlined at 3:1, grouped by phase with the phase's name
  at 12px under its group, or its short form ("Invest.", "Recov.") with the whole name as
  its title when the group is narrow, never a lone letter or a cut word; when even the
  short form does not fit (a one-step phase on a phone), one row per phase with the whole
  name first; a one-line key of the cell states the run shows; bars when the run has more
  than 30 steps; the runbook's name as one muted line; the next required step on an open
  case with "Open step"; its link reads "Open runbook").
- **Attack chain** (ai: the MITRE techniques from the triage read on the ATT&CK tactics in
  kill-chain order, `lib/attack-tactics.ts`. The reading counts TECHNIQUES, never tactics:
  ATT&CK files one technique under several tactics, so each technique is drawn once, at
  its home tactic (the first of its tactics in kill-chain order) with "+3 tactics" in
  muted words, and the caption says "1 technique, listed under 4 tactics". Under the chips
  a 15-tick strip: a home tactic filled, a tactic a technique is only also listed under
  outlined, the rest a thin rail at 3:1, and one bracket labelled with its id over a
  multi-tactic technique's tactics. A module narrower than 48rem lines the chips up with an
  arrow between different home tactics, never between the tactics of one technique; a
  wider one stands each chip over its home tactic. "+N more" opens Threat context).
- **Activity** (two lanes with their own scales, so a ten-minute burst beside a four-day
  hold reads correctly: the *detection window*, the case's events as ticks, or a 24-bucket
  histogram past 40 events, coloured by the case's severity band at full ink (a higher
  source severity is a taller tick, never a fainter one), with its span as a
  bracket under the axis ("span 9m") and the first and last time; when the case holds more
  events than the read returned, the header says so ("500 events · first 50 shown") and
  the window runs to the last event at scoring when that is later; or without the events
  read a muted span band with severity caps "at scoring"; fewer than two distinct times
  draw one point and words ("1 event at 21:19 UTC"), never an empty axis; the trigger reads
  "source severity 90" (the source's scale, not the case's band). A dashed connector runs
  from the window's end to the case's opening with "16m to detect · 2m after the last
  event". The *case clock* runs from the opening to now or the close, with every marker at
  its REAL time (opened, decided, a person's acknowledgement, assignment and status moves,
  closed), markers of one moment merged into one ("1-2") and never moved along the axis,
  braces in words ("10m to first response" ending on the acknowledgement, "3h 52m to
  resolve"), the SLA's due times inside the lane as ticks ("Response due") with the
  overdue stretch of a running clock hatched, and a numbered legend. The close time is the
  recorded one, never padded: a case closed within a minute of opening draws one combined
  marker, "Opened and closed automatically at 01:34 UTC", headed "Closed at opening" or
  "Closed in under 1m", and no lane. "How this case was built" sits under the legend and
  opens the six-stage story; times in the viewer's zone, named in the caption, "Times in
  UTC" or "Times in Asia/Kolkata (UTC+5:30)", as on Evidence).
- **Scope** (source: who touched what. With the Summary's own events read (a viewer who
  holds `sources:read`), a small flow from the events' sources (source IPs, else users; a
  user case starts at the user) to their targets (destinations, else hosts), each node a
  value with its role words, Internal or External, Copy and Ask AI, one connector with the
  events between them; then the other values the events name. The flow is a group, never
  an image (its nodes hold buttons); the connector is its graphic, named with the whole
  reading. Each Copy button names the role and the value it copies ("Copy host vpn01"). When every value is in
  every event the caption says it once ("Each value in all 9 events read") and no bar is
  drawn; bars show only when the counts differ, beside the value in a wide module and
  under it in a narrow one, so a value is never cut to make room. The primary IP carries
  its reputation as recorded at scoring, a small meter and its words ("Malicious, at
  scoring"), never a fresh lookup. Without the read, the primary entity and the rule's
  values with one muted line saying why ("The events need access to read sources. Showing
  what the case recorded.")).
- **Related cases** (code: the triage read's `related` cases, with one dot per case up to
  three and a verdict mix bar from four, their counts in words, and one row each, at most
  five, with its number (a hover card), title, short verdict and the relationship in words
  ("Same IP · linked by correlation", "Same user"), under the title in a narrow module; a
  linked case the read did not resolve is "not read", its own outlined class, never "not
  assessed"; "+N more in Related cases" opens the rest on Evidence.
  The campaign the case belongs to is one chip above them, named by its name or, without
  one, by what ties it together ("Campaign of 2 cases: user vpatel, T1566 and T1078"),
  never an unnamed control; the link reads "All related").

The packing is `summarySpans`: at two columns every module takes the row except a short
Scope (no events read) and the Related cases, which sit side by side; at three the Situation band takes the row, the AI
summary takes two columns with Response beside it, the Attack chain takes the row (its
strip is the kill chain's rail across the pane), Activity takes two columns with Scope
beside it, and Related cases take the row. A short Scope (no events read) sits beside the
Related cases instead and the Activity takes the row, so a short panel never stands beside
a tall one. A row is packed so no cell is left empty. Each graphic is hand-built SVG or CSS
(no chart library in the case pane), marked `data-summary-graphic`, with `role="img"`, a
name that reads the whole graphic, and a visually hidden list of the same values; content
text, legends and captions are 12px or larger (11px only for axis times, threshold tick
labels and marker numbers); motion is limited to state-change cues and is static under
reduced motion. The
Summary's own reads come after first paint: the case's events
(`/api/cases/{id}/events?limit=50`, one coalesced audit row) only for a viewer who holds
`sources:read`, never the threat context (which can call enrichment providers); the
techniques and related cases ride on the triage read, and the trace and the stages load
only when their sheets open. The span the Summary names is the first event plus the span
recorded at scoring, labelled "at scoring", or the events read's last time once loaded
(the case records no last-seen time). The decision line is a sentence about who settled
the case and how, never the `key=value` record, which the Decision record keeps word for
word: "Sent to an analyst by the case policy" for every routing to a person (an
escalation included), "Closed automatically by the case policy" for every close the code
made (never "by the AI": the code closes against the operator's policy, #3), and on a
person's close the person's own decision ("Resolved by asha.iyer"); what the policy
recorded before them is the Decision record's (and the row's title), never a second
paragraph on the band. The AI summary never
falls back to the deterministic decision's text, which belongs to the code and is shown,
attributed to the code, only in the Situation band's decision line (G17). Every number on
the Summary is a raw count, a recorded time or span, an id, quoted data, a threshold of
today's policy, or a visually hidden mirror of a graphic (`data-summary-value`: `count`,
`time`, `span`, `id`, `quoted`, `policy`, `mirror`), or sits inside an explain trigger.
A module's link to a tab gives the selected tab's trigger focus, and a section link focuses the section's
heading. The Decision record and "How this case was built" (the six-stage story) open
beside the case in non-modal right sheets (34rem), one right-edge sheet at a time: either
closes the other, the facts sheet and the review, and a tab change or a case switch closes
them. The Decision record is a flat label and value list on the sheet's own surface (no
tinted card, badge or accent bar), with what the decision did labelled "At decision time".
Each sheet focuses its title on open and gives focus back to the control that opened it
only when it is itself dismissed (Close, Escape); when another sheet, the review, a tab or
a case takes its place, focus stays where that went. The case's own side sheets carry
`data-case-sheet` (`casedetail/caseSheet.ts`): a click in one never dismisses a case opened
as a modal sheet (from the Overview or Investigate), the wheel scrolls it there, and an
open one never blocks Alt+1 to Alt+6 or J and K. The trace loads only when the Decision
record opens and the stages only when the story opens. While nobody has settled a case,
the inspector's Outcome reads "Not classified yet" rather than repeat the AI verdict the
header shows. **Evidence** is what the sources
said, and nothing the AI or the code made of it: What happened (the trigger, the source
stage and the case's events, filtered when a finding's "Cites N events" opened the tab),
Entities, Threat context, Related cases and the baseline. The events table is fixed
layout and joins its columns by container query as the pane widens, so the message
always keeps at least 12rem: below 36rem it shows the time (the date over the time) and
the message, with the rule above the message; the Rule column joins from 36rem, Severity
from 44rem, Source IP from 56rem, and User and Host from 80rem. **AI investigation** is
what the model said and did: one muted line saying it is advisory and that code decides
the route, the AI assessment (reasoning, the findings, found and ruled out, the
reproduce query, the full evidence one click away), the action the AI recommended
("Recommended action" while the case is open, "Recommended at triage" once it ended), the
investigation inputs, the trace
(open while an AI run is under way; runbook AI help a person asked for is its own actor,
Runbook, named after the person who asked and with its own call's cost) and earlier
gradings; no code provenance tag shows on it. **Response** is the runbook run
for a viewer who may read runbooks and the case's tasks for everyone. **Activity** is
Discussion and Files in the main column with History in a side column from a 52rem pane
(a container query, never the viewport); it has no owner control and no tasks. History is the case's own lifecycle,
newest first, with who, when and the actions taken. A decision entry gives the reason
the code recorded, in the Summary decision line's words; a status move gives the reason its
dialog collected (Hold, De-escalate) when it differs from the note, and the resolution
it recorded. A note longer than three lines is clamped with "Show more", so the whole
note is one press away, and the list shows eight entries with "Show N earlier" below
them. The full activity feed is one disclosure away and names a load failure while
closed. The tab row, like every underline tab list, scrolls sideways when its tabs do
not fit: a new selection or a resize moves the list (never the page) just enough to
bring the selected tab into view clear of the edge, and an edge with more tabs past it
fades out. A label or count that changes width (the live AI step count) keeps the
selected tab in view only while the person has not scrolled the list since, so a list
they swiped stays where they left it. The title row never wraps: the
title takes the room the actions leave and truncates, and the actions keep their place.
Lifecycle dialogs keep their actions in a footer that never scrolls
away, open with focus on the field the analyst must fill (the disposition), and return
focus to the control that opened it, or, when that control left with its row, to the
row that took its place ("Close & next" lands on the next case's row). The close
dialog asks "what was it" once: one list of disposition radio rows, opened empty, with
the AI verdict as a hint beside it (never a default). The relation to the AI verdict is
derived and shown as text after a choice ("Your classification agrees with the AI",
"Your classification overrides the AI (X → Y)", "Your classification settles the AI's
hand-off"), never asked. From a 40rem dialog the
classification sits on the left and what was done on the right: open runbook steps and
their reason, Actions taken (toggle chips from a fixed vocabulary, at most eight, "No
action needed" exclusive), the note (required only on an override, because it is kept as
precedent, with the footer naming what is missing), the screenshots slot, and a
collapsed "Rate the AI (optional)". There is no resolution select, no outcome select and
no tag field in it; tags are edited in the inspector. The confirmation
after a close offers **Reopen**, never "Undo": reopening keeps the recorded outcome until
the case is closed again with a new one, and the toast says so. Closing a Needs-human
case the analyst did not grade records no AI agreement either way; a grade the analyst
does give there (or on a duplicate close, or a case with no AI verdict) carries no
assessment, and the Agreement rate counts only grades that compare with the AI verdict.

**AI investigation signals.** Anyone who may see a case can see that the AI is working
on it before they act, and the run's result stays authoritative (Round 16, SPEC D10).
The words are fixed: "AI working" while a run is under way, "AI queued" while it waits
for an investigation slot, "AI stopped" for a run that failed or was cancelled, and "AI
investigation running", "AI investigation waiting", "AI investigation stopped" or "AI
investigation finished:" with the new status in words, in titles and announcements.
Never "Investigating" alone: that is the acknowledged status a person sets. Every signal reads
one store (`soc/investigations/store.ts`, a lazy chunk), fed by
`GET /api/investigations/active`, the `case.investigation` frames of the
`investigations` topic on the page's one event stream, and the `202` of a Reinvestigate.
A run shows only once it is 1 s old, because most runs end at once and a mark that
flashes helps nobody (a run the server says began earlier shows at once), and its elapsed
time is counted in the browser's clock. Frames and
views carry ids, enums, times and counts only; a requester's name is plain text, and only
a viewer who may manage users sees it.

- **Header chip.** On the case header's meta strip, after the AI verdict, adding no row:
  the turning ring with "AI working · 0:42" (the clock ticks each second) or "AI queued",
  and for 6 s after a run this console showed ends, a success tint with "AI finished", or
  for a run that failed or was cancelled the neutral tint, an alert mark and "AI stopped"
  (its popover title says "AI investigation stopped"). It keeps its words from a 30rem
  strip. Below that it shows its mark with the word "AI" and no clock, and its name still
  says the whole state; the status words truncate before it does. There is never a clock
  without its words, nor a bare ring: the ring alone is the case chat glyph, and under
  reduced motion a still ring says nothing. While it shows, lower-priority items give way first: the verdict's label
  word, the owner's name below a 56rem pane (the monogram stays), and the SLA, the
  review chip and the outcome's `Analyst` tag below 64rem (the SLA stays in the
  inspector's Signal section). The status
  words truncate last and never vanish. A click opens its popover, named by its title:
  the five steps (Triage, Specialist and runbook, Looking up evidence, Verdict, Deciding)
  with the current one marked, who or what started it ("You started it.", "Started by a
  person.", the name for a viewer who may manage users, a background job, a freed
  investigation slot or event detection), the time against the time cap or, while queued,
  the slots in use ("Waiting for a free slot: 3 of 3 investigations are running."), what
  acting now does ("If you close or change the status before it finishes, its result sets
  the status again. Your disposition, note, actions taken, comments and screenshots are
  kept."), and "See its steps in the audit log". While the popover is open the run is read
  again every 3 s.
- **Queue row mark.** The ring and "AI working" or "AI queued" in the row's status node
  (see the queue above). The words always show. In a queue narrower than 30rem the status
  words give way to the run's words while it runs (the outcome of a case that ended
  does the same), and so does the severity word at the start of line two, so the words
  never run under the owner monogram; the row's accessible name keeps all three, the
  leading glyph keeps the severity, and the case header still shows the
  status. It is decorative for assistive technology: the row's accessible
  name ends with "AI investigation running" or "AI investigation waiting". It carries no
  elapsed time: the row is drawn again only when its run changes, so a time in the name
  would stay at its first value, and a name that ticks would make a focused row read
  itself again. The header chip has the clock.
- **Band line.** Runs on new events that have no case yet are the control band's third
  line, "AI is investigating 2 new alerts. They join the queue when the investigation
  finishes.", and nothing at 0.
- **Navigation count.** The Case Manager item carries how many cases the AI investigates
  now: the number after the label in the drawer, and a badge on the rail icon's corner
  ("9+" above nine), with the hidden text "AI investigating 2 cases" joined to the item's
  description. Only a viewer who may read cases loads it. The number lives in the
  entry-safe `investigations/count.ts`; the store itself loads after first paint. While
  the count is above zero, the item's activity glyph turns, as it does for a running case
  chat. A case chat answer that waits, failed or is unread keeps its own mark, and the
  count still shows.
- **Close dialog notes.** The close, bulk close and status change dialogs say before you
  act that the run's result replaces what you do now: "An AI investigation is running on
  this case." with "When it finishes, its result replaces a close you make now." (or "the
  status you set now"), and for a selection "2 of the selected cases have an AI
  investigation running." The note is a polite status, never an alert, and it never blocks
  the submit. A run that finishes while the dialog is open turns it into an info note that
  says the investigation finished, names its verdict in the verdict's own words when there
  is one, never as a change ("The AI investigation finished with the verdict Needs human
  review. Check it before you close."), and asks you to check it before you close (or
  change the status). A run that failed or was cancelled never reads as finished: the note
  says it stopped (or could not finish) and that the case was not changed, with the alert
  mark. While a close or status dialog's note covers a case, the case page
  shows no finish toast for it: the note already says so, and a toast would sit over the
  dialog's buttons.
- **Reinvestigate** never blocks: the dialog closes on the `202` and the header chip shows
  at once. A second request while a run is queued or running answers with a toast, and the
  case is read again when its run finishes. The finish toast shows for your own run or a
  status that changed under you. When a person closed or resolved the case on screen while
  the run was queued or running, and the run left it open, it is a warning that names the
  replaced close, the same close the server records as replaced and the Inbox notice names
  (a close made before the run was asked for, or by the AI or the system, is not one):
  "The AI investigation replaced your close of CASE-0042. Status: Open · awaiting analyst.
  Your disposition and note are kept." ("the close" and "The disposition" when the record
  does not show it was yours).
- **Announcements and Inbox.** Each change is announced politely through the app's one
  live region, at most once every 10 s, and the last state is never dropped. The end of a
  run is said once on a console: when the finish toast or a close dialog's finished note
  says it, the header chip does not; the chip waits a moment before it says an end, and
  longer while the page reads the case to decide on its toast. The ring
  stands still under reduced motion. A manual run's requester gets an Inbox item when it
  finishes ("AI investigation finished on case CASE-0042"), and a person whose close a run
  replaced gets one that says so, written after its `case.close_replaced` audit row.

Campaigns is analyst-first. The default **Campaign review** workspace owns the current
group list, detail, and read-only refresh; manual correlation and saved cadence belong
only in the permission-gated **Policy & schedule** workspace. Do not append the policy
editor below the analyst queue or expose mutation controls to read-only roles. Each
workspace keeps its own stable loading, error, and empty geometry, while campaign
grouping remains advisory and never becomes deterministic case-decision authority.

## Case investigation-input provenance

Case Manager may disclose the context and platform configuration recorded for one
investigation run, but it must never turn global feature availability into case
provenance. Project the **latest run only** and render applicable inputs conditionally:

- approved operator **memory consulted**;
- indexed **RAG knowledge retrieved**;
- **runbook passages retrieved** through RAG, separate from the matched runbook;
- the **matched Published runbook actually given to the investigator**, never merely
  selected; and
- an immutable **platform threshold-tuning snapshot** for a correlation threshold or
  severity floor that this case traversed.

Call the last item threshold tuning, not model fine-tuning. The section belongs in the
flat Investigation evidence flow, after the Decision; do not add a nested feature-badge
card or repeat it on the Overview. Hide a successful empty section, preserve a stable loading
geometry, and distinguish an unavailable projection from “no inputs.” All displayed
model, memory, retrieval, and operator-authored strings remain plain untrusted text.
Close the section with the authority boundary: these inputs may inform preprocessing
or the agent assessment, while deterministic case policy makes the final route.

## Conversation workspaces

Workspace Chat is a three-zone conversation workspace: a history rail, the
conversation, and an on-demand report panel. Zones follow the **measured** width of
the chat frame (a ResizeObserver), never viewport breakpoints, because the app
navigation rail (240 or 64 px) and the shell gutter have already taken their share.
The conversation always keeps at least 640 px:

- The history rail docks at 264 px plus a hairline while the frame minus 265 px still
  leaves 640 px; below that it becomes a 48 px icon strip (New chat, Search, Show
  history), and below a 640 px frame a left Sheet opened by **History** in the toolbar.
  A viewer may collapse the docked rail to the strip; that choice persists locally.
- The report panel opens as a split column (default 360 px, 320–480 px, plus its 9 px
  separator handle) only when the conversation keeps 640 px, collapsing the docked rail
  to the strip first if that is enough; otherwise it is an overlay Sheet. The split
  reuses the queue/detail separator idiom: one focusable 9 px handle around a centred
  1 px hairline (`role="separator"` with value attributes), arrow keys in small steps,
  Shift for larger ones, Home/End, double-click to reset, pointer drag, and a width
  persisted per viewer. Split mode never moves focus; the overlay moves focus to the
  panel heading and returns it on close. The first Add to report of a conversation
  opens the split without moving focus; in overlay geometry it never auto-opens, and a
  toast offers **Open** instead.
- Exactly one **New chat** is visible at every width: in the docked rail header, in the
  icon strip, or in the toolbar when the rail is a Sheet.

**Chrome.** The Chat route owns its frame: it bleeds the shell's whole inset with
`-mx-4 -my-6 sm:-mx-6` and `w-auto` (the matched pair of `CONTENT_INSET`'s
`px-4 py-6 sm:px-6`), so the rail, strip and report panel sit flush with the nav rail and
the window edge with no canvas strips beside them, and it is exactly
`h-[calc(100dvh-3.5rem)]` tall, so the document never scrolls at 1280×560, 1440×900,
1920×1080 or 390×844. The frame is `overflow-clip`, never `overflow-hidden`: a clipped box
cannot be scrolled by a `focus()`, a contents jump or find-in-page, so the toolbar never
slides under the header and no blank band opens below the composer. It
does not sit inside a `PageContainer` or `PageHeader`. Headings: one `sr-only`
`<h1>Chat</h1>`; the thread title is the 48 px toolbar's `<h2>` (52 px and two lines on a
phone: the title over the scope line, `ScopeLine`, one button that opens the composer's
scope editor) (click to rename, full
text in a tooltip, rendered as text only); every turn has a hidden `<h3>`. The toolbar
holds, left to right, History (Sheet mode only), the title, **Report** (with a count
badge only when the analyst has added items; its tooltip and accessible name say "items
you added from this chat", never "Report · 0"), New chat (Sheet mode only) and ⋯. It
carries no inline total (Round 13, SPEC-chat T10, A68): the ⋯ menu opens with the
conversation's usage line, "This chat: 12.4k tokens · $0.03" (`tabular-nums`, muted;
"Usage not recorded" for an older thread, never a dash placeholder), then Rename, Pin
(Unpin), Export ▸, Save conversation as report and Delete once the thread is saved (the
rail's words), a separator, and a **View** group whose conversation width is three radio
items described in words about data, not pixels: Comfortable ("Charts and tables stay
in the column"), Wide ("Charts and tables wider, centred") and Full width ("Charts and
tables fill the space (default)"), offered on drafts too, but only where a choice can
change anything (`laneWidthChoiceMatters`: the lane is at least 56rem, the column plus
8rem; not on a phone).
While a New chat's first answer is written, the title is the client title (the
question's first 48 characters cut at a word boundary, with an ellipsis after the last
whole word) and the thread has no actions until it is saved; the title the model names
in the first answer's header replaces it when the answer lands (SPEC-chat T6, T21, A67).
Tooltips of History, Collapse/Show history and New chat name
their shortcut (Ctrl/⌘+Shift+S, Ctrl/⌘+Shift+O); `aria-keyshortcuts` carries the
machine form. An inline rename (title or rail row) returns focus to what it replaced,
and a rename started from a menu begins only after the menu has closed, so the menu's
focus trap cannot pull focus out of the field. Focus handed back by code (a rename
ending, a sheet, panel or popover closing, such as the Read-only chip's) never opens that
control's tooltip; focus the analyst moves (Tab, arrow keys) still shows it. When the
control that had focus leaves the page (Collapse history and Show history swap the rail
and the strip; the docked report's Close leaves with its panel), focus moves quietly to
the toggle on screen then; focus kept elsewhere stays where it is.

**Column (Round 20, CHATUI D2, D3).** One centred column, one edge (`message/lane.ts`).
Every element of a conversation sits in one column, `--chat-col` = 48rem, centred on the
lane's axis (`CHAT_COL`): the process line (its 24 px assistant mark first), the prose,
every block, notices, the clarify card, the action row, the follow-ups label and list,
the start stack and the composer start on its start edge; the question bubble, the
composer and every block that does not break out end on its end edge. Boxes span the
column and pad their own text (the composer, start tiles and notices 16 px, blocks 20 px,
a Brief 24 px; blocks and Briefs 16 px below a 28rem block column, a phone); text outside a
box starts on the edge. A follow-up row is not a box: its glyph and text stay on the
edge and only its hover wash reaches 8 px past it. Answer prose keeps its own measure,
`--chat-prose` = 40rem (`PROSE_COL`), at 16/28 (`text-lg leading-7`); a first paragraph
of at most 280 characters is the **lead** at 18/28 (`text-xl leading-7`, `lead.ts`), latched
to the body size once a streaming first paragraph passes 280 characters. The viewer's
**Width** preference (Comfortable 48rem, Wide 72rem, or Full width (no cap, the default since
the Round 12 final review), which is the whole lane) governs only how far a wide block (a
time chart, a wide table, a timeline, a heatmap, a Brief; `data-block-width`,
`blocks/layout.ts`) breaks out, and it breaks out
only where the lane is at least the column plus 8rem (`wideBreaksOut`), decided from the
before-paint geometry so no block changes width after it paints. The View hints read
"Charts and tables stay in the column", "Charts and tables wider, centred" and "Charts
and tables fill the space (default)". The Case Manager embed keeps its own 42rem column
on its start edge through the variables' fallbacks. The gutters are grid tracks, never
padding, so the transcript and the composer resolve the same edges; every exchange
repeats the same track list and each message subgrids it. Off-screen exchanges use
`content-visibility: auto`. The scroll lane is `relative`, so no absolutely positioned
descendant escapes its clip.

**Start layouts (Round 20, CHATUI D7, D8, D22).** A new chat is a **hero** where the
conversation is at least 560 px wide and the section holds the whole hero (652 px of
section height, 676 px below a 45rem conversation): centred on the axis, the 40 px mark,
the greeting (30/36), the catch-up or capability line in a slot reserved for two lines,
the 88 px composer, the trust line "Answers can be wrong. Check the evidence." 8 px under
it, the 2 x 2 tiles of one fixed height and the outlined category pills. On the first
Send the head and the tiles unmount and the dock (the same DOM node) glides to the foot
(a 350 ms CSS FLIP, none under reduced motion); its size never changes. Elsewhere (a
phone, a short screen, an arrival with a send on its way) the **docked** start is the
**bottom-anchored stack** above the composer: the 32 px mark, the greeting at 24/30, one
column of three tiles below 560 px and two columns of four from 560 px, the trust line
under the composer. The layout is decided once per start screen (`useStartLayout`) and
never re-decided while the composer holds focus or a draft; a restore keeps the
transcript hidden behind its loader until the blocks chunk is in (1,000 ms at most).

**Answer anatomy (Round 20, CHATUI D5, D9, D15, D40).** An assistant turn reads: the
process line (`ProcessLine`, the same node from the first stream event to the settled
answer: running, the state sentence, the lookups and the running totals; settled, the
"what" from the tool steps that ended well, `process-text.ts`, then "N lookups · time" or
"Answered in …", an outcome word first for a stopped, failed or partial turn; it is the
run log's disclosure), the run log as a timeline under the mark (18 px nodes on a 1 px
rail, parameter **data tokens** "Name value", progress only where a step reports it), a
notice (the Callout look by class, always `role="note"`, never a live region), the prose
with its lead, the blocks, the **action row** (`ActionRow`: Sources and the cost, which
opens the usage card, and "simulated" in the Demo, on the start edge; In report, Copy, the
rating pair and ⋯ on the end edge; one DOM order whose two groups swap below a 30rem row,
so a phone keeps Sources and the cost in sight and nothing moves into ⋯), then **one
list** (`AnswerList`): up to three follow-up rows under the visible label "Follow-ups"
(the group named "Suggested follow-ups"), each at least 44 px with a hairline between
rows, and the widening rows after them, each starting "Widen the search:", appended
without moving anything above.



**Suggestions (Round 13).** The Workspace start stack (`chat/starters/`) is, top to
bottom: the greeting, an `h3` (`text-2xl`, 20/26, 600; "Good morning", "Good afternoon"
or "Good evening" by the browser's local time, then the display name's first word, else
the username, else nothing); the catch-up line ("Since 09:12: 5 new cases (2 critical), 1
of your cases changed and Wazuh quiet for 3 hours.", `text-base` muted, each clause a
`text-foreground font-medium` inline button named by its text and described by the
question it sends) or else the capability line "Ask about cases, logs, metrics or this
console."; 16 px; the card grid (`gap-2`, `auto-rows-fr`); 12 px; the category pills.
Columns follow the stack's MEASURED width, never a viewport query: 1 column and 3 cards
below 560 px, 2 columns and 4 cards from 560 px (the hero always 2 x 2; Round 20 removed
the 4-column row). A card is a `button` on the panel surface (Round 20, D37): from two
columns every card has one fixed height of 104 px, the question clamped to two lines with
the whole question in its tooltip; `bg-hover` on hover, `bg-accent` pressed, the shared
`focusRing`, and a 1 px `border-border-strong` under `prefers-contrast: more`
(`CanvasText` in forced colours). It leads with its family eyebrow (the 14 px family icon
and the server's `ChatStarter.label`, muted, `aria-hidden`), then the question in
`text-base font-medium` and the reason line in `text-xs text-muted-foreground` after
a decorative 6 px urgency dot (`bg-critical` or `bg-warning`, `aria-hidden`; the reason
words carry the meaning). No coloured badges. The stack is a `section` labelled by its
greeting; the cards are a `ul` named "Suggested questions", each card named by its
question and described by its reason. The grid is one tab stop (roving `tabIndex`): every
arrow key moves in reading order and wraps, Home and End jump to the ends, Enter or Space
sends, and a send hands focus to the composer. **Hide for a day** is a 24 px `X` in the
card's top-right corner, shown by opacity on hover and keyboard focus (always on touch
screens, never an invisible target), `tabIndex=-1`; Delete or Backspace (never its
auto-repeat, never on a card paused by a running turn) hides the focused card. The next ranked
card takes the hidden card's OWN slot and every other card keeps its slot and DOM node
(`starterSlots` replays the hide and Undo history over the server order); a "Hidden for a
day" toast offers **Undo** for 10 seconds, which puts the card back in its slot with focus
on it, and in either order the first card hidden from a slot comes back to it. The toast
opens 20 px under the thread toolbar, centred over the conversation lane, so neither it nor
the 15 px strip above it that also takes clicks covers the console header, the toolbar, the
navigation, the history rail or the composer. The `dismissed` event is
posted only when the toast closes without Undo (or the page hides, or after 60 seconds),
so Undo posts nothing. A swap is an opacity cross-fade (no translate or scale on cards);
within one applied result and card count the stack never gets shorter (cards landing
shorter than their skeleton, or a shorter stand-in, leave their spare height as a spacer
under the cards, above the pills, so the greeting, the catch-up line, the cards' top and
the pills hold still and the cards keep their 16 px under the catch-up line; the stack is
anchored at its bottom, so spare height above the greeting would move it), and a fresh result
is held while the pointer is over the grid or focus is inside it, so nothing reorders
under the analyst. Nothing on the start screen is a live region and a refresh is never
announced. States: skeletons of exactly the visible count at the cards' height (the heights last
measured for this viewer and width, else a typical question and its reason line at the
current card width, the first card of one column a long one; no pulse under reduced
motion), and while they load in one column the capability line keeps two lines for the
catch-up line that usually replaces it; "Couldn't load suggestions." with **Retry**, which keeps its
row busy until the read lands and hands focus to the first card only when focus was still
on Retry; a viewer who switched suggestions off gets the greeting, the capability line and
the pills, and no request is made; below a 480 px lane height the greeting is visually
hidden (it still names the section). The category pills are one row of outlined pills
(Round 20, D29: `h-7`, a hairline border, a 14 px icon, `gap-1.5`, `hover:bg-hover`;
centred in the hero):
Investigate, Hunt, Posture, Report, Learn the app and All prompts, each opening the
prompt library filtered to its categories (`openPromptLibrary({categories})`); a pill
whose categories hold no allowed prompt is hidden (all show while the catalogue is
unavailable), cancelling the library returns focus to the pill, and below 560 px the row
scrolls sideways under a right-edge fade with scroll margins that keep a focused pill and
its ring clear of the fade. The 12 px above the pills is a margin on an outer box, never
one merged onto the scrolling row, whose 4 px of ring padding its negative margins pull
back, so the gap is 12 px at every width. The start screen has no "What can the assistant access?" or
"Browse the prompt library" link (the Read-only chip and the All prompts pill do those
jobs). Every card, reason and clause is server text rendered as React text only; a send
card's question goes out byte for byte with `origin: "starter"` and nothing from a card
ever enters the composer; a Continue card selects its conversation and moves focus to the
composer, and a saved-prompt card runs the library's **Use** (`pickPromptFromLibrary`).
In an open conversation whose last answer settled 30 minutes ago or more, one quiet
catch-up line can sit above the composer (`ThreadCatchUp`): it goes when the composer gets
text, a turn starts, the thread changes, or **Hide this summary** is pressed (focus then
moves to the composer), and it shows at most once per thread per visit. The viewer's
"Suggestions when a chat starts" switch (`UserPrefs.misc.chat_suggest_start`) turns off
both the cards and the thread line.

**Block chrome (Round 13; Round 20, CHATUI D6, D36, D38).** A framed block is the Console's
Panel surface (`BlockFrame`: `.surface-panel rounded-xl`, no border, no shadow, no hang),
20 px at its sides and foot (16 px in a block column under 28rem), publishing its side
padding as `--frame-px` so a table bleeds to the panel's edges and scrolls sideways inside
it; its header is the 14/20 semibold title, the 12/16 caption 2 px under it and the one
control at rest. A Brief is a document panel padded 24 px with a 20/26 title and 18/24
section headings. KPI groups draw the Overview's strip tiles on the panel. A chart legend
draws a severity series as its `SeverityWord` and every series' total summed from the
block's own data when the unit is a count. Table cells: `status` as `CaseStatus`, `case`
as a case link, `risk` as the score and an `aria-hidden` 32 x 4 px bar in its band's
colour, `entity` and `code` in mono without the inline-code chip, and the last text column
at least 8.5rem, clamped to two lines with its whole text in `title`, before the table
scrolls. A table with a `record_kind` column draws LOGS's word with its glyph (`BellRing`,
`Activity`, `CircleDashed`), offers the kind view ("Rows shown", a `SegmentedControl` named
"Rows shown by kind") when its rows hold two kinds or more, and below a 30rem block reads
as the event list; a categories block counting by LOGS's record-kind dimension reads as
Records by kind (one neutral bar and an entry per kind with its count and its
largest-remainder share). At rest a block card's header shows only its ⋯ menu (T9,
BLOCKS amendment 33). The menu's first line is a non-interactive provenance line
("Measured by a lookup", "Computed by code", "Stated by the model"), then Add to report,
Expand, Show as, the chart's Series (when its lines are labelled at their ends), Show
table or chart, Copy data, the downloads, Copy query and Open in; the italic "Values
stated by the model, not measured" caption stays under a model-stated block. When two or
more consecutive framed data blocks of one answer share caption parts (split on " · ")
and the same "as of" minute, ONE scope line (`text-xs text-muted-foreground`, on the
column edge) states them above the first, and each card's caption keeps only its other parts
(the full caption stays available to screen readers). Only prose may sit between the
cards a line covers, so no card sits under a neighbour stating another window. Print,
every export, Add to report and the expanded sheet keep each block's full caption. A
Brief reads "Brief: {title}" (no prefix when the title already says brief), states its
window once, from engine text only (a model subtitle never becomes the scope line), shows
its provenance counter only when model-stated figures exist ("Includes 2 figures stated
by the model"), and shows its on-screen Contents from 4 sections (the static and print
Contents from 2); an infographic hero inside a Brief draws no inner frame. However wide a
Brief, its prose keeps the reading measures: a `markdown` leaf and a section summary 38rem,
a note 42rem (print keeps the page width). A block table wider than its frame scrolls
inside it, and the side that holds more columns fades out over 1.5rem (`data-x-scroll`,
`blocks/scroll-edges.ts`, the start pills' fade), so a cut column reads as more, not as
clipped. The Active
Risk Index tile in a `kpi_group` is a 56×28 decorative arc beside a text numeral with the
band word stacked over "/100", and its context line holds only the context ("Right now"
for a figure that is not windowed), so the tile has a captioned neighbour's three lines at
every width (the arc narrows, never the figure). A case reference reads its case number
(mono) then its title; without a number, the title is followed by a muted mono short id
(middle ellipsis; the full id in its tooltip and as sr-only text), and titles wrap.

**History rail.** New chat and a server-side content search sit in the header; every
hit shows its snippet under its title (`text-xs text-muted-foreground`, two lines, the
match in `font-medium` through text segments, as plain text: `plainSnippet` strips inline
Markdown markers, and the command palette's chat hits use it too; the hit's name states a
snippet that repeats the title only once), and opening it scrolls to and highlights the
matching message. In the phone Sheet the search field takes focus on open
(`data-autofocus`), so no tooltip opens over it. While a New chat's first answer is
written, its temporary row sits at the top of Today with the running glyph and
`aria-current`, no menu and no message count; activating it closes the phone Sheet.
Time labels are `shrink-0 pl-3 tabular-nums`; a row's time is hidden exactly while its
⋯ shows (hover, keyboard focus in the row, its menu open), so a row focused by a click
keeps its time. When opening the report panel collapses the
docked rail to the strip, that is announced once per opening ("History collapsed to make
room for the report"), and closing the panel restores a rail that was docked. Groups are Pinned, Today, Yesterday, Previous 7 days, Previous 30 days, then
month; the group labels label `role="group"` lists and are not headings (the page
outline is h1 Chat → h2 thread title → h3 turns). Rows are one line (title and a quiet
relative time, with the full title and exact date in a tooltip) whose accessible name
is "title, state, exact date · N messages" (the state, "answering", "needs your input",
"answer failed" or "new answer", only when the row has one; the temporary row has no
count); the active row carries `aria-current`, and ↑/↓/
Home/End move between rows through a single roving tab stop that always lands on an
existing, enabled row. The row menu offers Rename (inline, IME-safe), Pin/Unpin, Open
report (when the thread has one; disabled with its reason while another thread's turn
runs), Export and Delete; Delete asks before it removes the thread (its confirmation
adds that the report stays in Reports only when the thread has one) and is disabled for
the thread a turn is running in. History truth is fail-closed: a read failure is an explicit
retryable error, never the calm **No previous conversations** state. The footer
discloses retention when history was truncated or at least 45 conversations exist.

**Turns.** A user turn is a compact muted bubble, right-aligned, at most 36rem, showing
the display form of the prompt, ending on the column's end edge. An assistant turn is
unboxed and led by its process line (Round 20, D5; see Answer anatomy). While it runs,
the run log sits expanded under the process line as a timeline. Before the first lookup it reads
"Reading your question…", then "Choosing lookups…" (never "No lookups yet."). Then one
row per tool call or framed parallel batch, each with a leading 16 px status icon (a
check with an sr-only "Done"; the status word is written only for Failed, Timed out,
Denied, Skipped and Stopped), the engine label, a muted "61 ms", parameter data tokens in
product words (`h-5 rounded-sm bg-muted`, the name muted and the value at 500; Round 20,
D29) (verdicts, statuses, kinds and transitions through the shared label maps,
"Open to Escalated"; known reason codes in the server's words, unknown codes as written; a
chip over several sources reads "3 sources" as a disclosure whose names element has an id
per lookup), the summary, rows/basis/coverage, **Inspect** on the right, and the exact query
behind a collapsed disclosure rendered as untrusted code. Engine values are never shown
raw: a case reads by its number (mono) then title, the internal id in its tooltip. Model
steps add no rows except the step the turn is waiting on and a failed call; their tokens
tick on the process line: "Working · 3 lookups" on the start edge and "1.2k tokens ·
$0.002" at its end, muted and `tabular-nums` (Round 13, T20; Round 20, D5). Progress (the
words and a 2 px bar at most 240 px wide) shows only for a step that reports
`step.progress`; a log search never draws one (D39). The state sentence wraps between words
and only the figure groups stay whole, so on a phone the usage drops under the progress
and the chevron never covers text. A block placeholder is the block's real panel frame (`BlockFrame`, in the route chunk)
with its own title, the caption it will show and the scope line above it, and a body box
of the height the block will take (`placeholder-geometry.ts`, from the block's data and
width, the legend's wrap measured on a canvas, a cut block's note included; measured equal
within 1 px by `measure-chat.mjs` M10), with no dashed border and no pulse. The log collapses
in the same frame that first draws answer text (the open state is derived while rendering,
never set by an effect, so the text never paints under an open log and jumps); once the
analyst toggles it, their choice holds for the rest of the turn. A
finished turn reads process line → notice → prose → blocks → action row → the one list
(latest turn only).
The action row is one 28 px `text-xs` line (Round 13, T10, A68; Round 20, D40, without the
lead, which is on the process line): on the start edge **Sources n**, the cost, which opens the usage card that holds the
tokens (a popover: click, tap, Enter, or hover with a mouse; a turn without a cost keeps
the token figure as the trigger; its accessible name starts with the visible figure,
"$0.004 · 2.1k tokens. Usage details"), and "simulated" in the Demo; on the end edge an
"In report" chip while the whole answer is in the report (a pressed toggle that shows at rest on every
turn), then Copy, the rating pair and ⋯ (Add answer to report, Add to case…, Ask again).
The actions are always visible on the latest turn and revealed on hover or focus-within on
older ones by opacity, never `visibility: hidden` (a hidden control cannot take focus),
with their space reserved. Below a 30rem row the two groups swap ends in one DOM order
(`flex-row-reverse`): Copy, the rating pair and ⋯ on the start edge, Sources and the cost
on the end edge, "In report" as its check mark alone; nothing moves into ⋯.
A turn without recorded usage reads "Usage not recorded", never 0 and never a dash,
followed by the model and source it ran on when known; Demo Mode appends "simulated".
Follow-ups are ONE list (Round 20, D9): the visible label "Follow-ups" (`aria-hidden`; the
group is named "Suggested follow-ups"), then rows of at least 44 px (`text-base`, a leading
`CornerDownRight` glyph, an `ArrowRight` on hover or focus) with a hairline between rows
that hides beside a hovered row; the row's glyph and text sit on the column edge and only
its hover wash reaches 8 px past it. Zero-result suggestions join the same list after them
as rows with a `ZoomOut` glyph, each starting with a muted "Widen the search:". After five answers in a row whose
chips were shown and none used, only the first chip shows until one is used again (per
browser, `soc.chat.followups.ignored`, every storage access guarded);
`UserPrefs.misc.chat_suggest_follow_ups === false` hides the follow-ups but never the
zero-result chips. Quiet lines
follow when relevant: a memory echo or proposal (confirmable only with
`memory:manage`; a removal first resolves its ids and lists exactly the facts it would
forget, skipping unknown ones) and the not-saved line: **Not saved**, the notice's own
sentence, and, when the save can be retried, **Run again to save** with "asks the model
again and uses tokens again" (honestly a new, billed run, not a save-only retry).
Restored turns render collapsed. Aim for no more than 40 px of chrome per historical
turn.

**Add to report.** The answer's toggle is "Add answer to report" in its ⋯ menu, and the
"In report" chip on the action row is its pressed state. A block's Add to report shows
beside its ⋯ on hover or focus-within (opacity), always while the block is in the report,
and is also the first action of the block's ⋯ menu, so touch screens reach it. The
toggles keep one stable name and use `aria-pressed`. They never unmount while a request is
in flight (a click then is ignored) or when the report is full: the answer's item becomes
`aria-disabled` with the reason ("Report is full (60 items)") under it, a new add is
refused with that reason, and an item already in the report stays removable. The report
panel lists "Saved from this chat" at its top (each saved report's title, **Open** and
**Export**; re-read when the panel opens, on report events and when a turn of the
conversation settles), reads "Nothing added yet. Use Add to report on an answer or a
block." while the working report is empty, titles itself with the working report's title
(else "Report"), counts "1 of 60 items", uses sentence-case section headings, and lets
full item titles wrap.

**Answer features (Round 12).** A clarify answer shows its question in a card with up
to four option chips and "Something else…" (a pick is `origin: clarify`, typed words are
the analyst's own); the card says "Needs input" on the latest turn and becomes a quiet
"Asked: …" line once answered. A lookup that matched nothing offers the engine's
widen-the-search chips LAST, after the follow-ups in the same row (Round 13): they load
after the answer, so they only append (nothing before them moves, and a chip a shown
follow-up already asks is left out instead of removing that follow-up). Their labels are
display words ("Without the source IP filter", "Open and closed cases"), and the question
a chip sends keeps the label's own case after its first word ("Show the same without the
source IP filter"). Every settled lookup in the run log has **Inspect**, a side sheet that opens
on its title, with what was sent (an input shown as untrusted is not repeated as a plain
value), its rows and tokens under a heading named for what it holds ("Sources and
tokens", "Coverage and tokens" or "Tokens"), and the stored observation the model saw as
untrusted text. The header is "Step N:" and what the lookup did, in its run-log words
("Step 2: Searched logs"), over one status line (status, time, then rows or coverage).
**What was sent** opens with **Lookup**: the catalogue label with the tool id beside it in
muted mono text ("Search logs (search_logs)"); **Explain this step** and **Retry step**
are secondary buttons (the chat has no filled primary button), and the query and the
result keep their lines (`whitespace-pre overflow-x-auto`). In both halves (untrusted inputs, the query
as run, and the observation) invisible and bidi characters are written as visible `\uXXXX`
escapes as the model read them; a copy cut for storage says the model saw the full result.
**Explain this step** and, for a failed lookup, **Retry step** name the answer by quoting
its question (step numbers restart in every answer) and, when several answers replied to
the same question, by its recency ("your second most recent answer to …"). The thumbs are
one single-choice group ("Rate this answer", radios, one tab stop): a rating can be
changed, not withdrawn. Thumbs down opens a reason panel (Wrong, Incomplete, Slow, Other,
an optional comment, "never used to train a model"), scrolled clear of the transcript's
bottom band; **Add details** beside a down rating reopens it. The stored rating shows on
reload. A report the server saved reads "Saved to Reports: {title} · Open · Export", once,
with no second success toast (the announcement stays); when
that save failed and may work later, **Save as report** saves the same report once per
answer and records it on the answer. **Add to case** previews the exact comment as plain
text (no Markdown syntax; a cited `[D1]` marker is kept and resolved by a "Sources:" list
at the end, an uncited one is dropped), picks the case from a single-choice list with a
result count, and posts only after a case is picked; chart and table blocks stay in chat.
A long answer gets a one-line contents row and **Jump to end** (an in-flow end marker, so
it lands where the answer ends), and Ctrl/⌘+Shift+C copies the latest answer under the
chat shortcut rules (the typed character decides, never during IME composition or on
repeat, and never while a dialog or sheet owns the keyboard). An investigation brief is
labelled "Advisory: the case decision is made by policy, not by this brief" in chat, in
the Reports library, in Print and in every export.

**Notices.** Partial, denied, timeout, provider, breaker, cancelled, unsupported, limited,
stopped-repeating and budget notices are one callout at the top of the answer, under the
process line, with Retry only when the notice is retryable. Since Round 20 (D15) a notice
takes the design-system `Callout`'s look by its classes only (error for failures, warning
for partial and limited answers, neutral for stopped and unsupported ones) and keeps
`role="note"` with no live region, so a restored thread with a failed turn announces
nothing. Chat has no answer limits (Round 12 SPEC D2/D3):
there is no Continue chip, and a limit never earns a "Partial" label (that word is kept
for a real failure); in the operator's bounded mode a capped answer says so in its
callout. A summary of earlier messages is a quiet line and a run-log note, never a
callout; continuation and a very long investigation's wrap-up are run-log notes. An
unsupported answer names a console page only when one resolved. A failed turn offers **Retry same request** (same idempotency key) or, when retrying
cannot help, **Ask again** (a new key). A locally stopped turn says "Stopped. The saved
version appears after refresh." The daily AI budget never limits chat (Round 12 SPEC D5):
it bounds automatic investigations, and chat's spend is recorded in the cost ledger without
counting against it. So budget state appears as one window-neutral, dismissible warning
above the composer that says what happens to automatic investigations ("paused until it
resets, so new cases wait for an analyst") and that chat keeps answering; it never uses a
critical tone, never says AI answers are paused, and a spent budget never disables Send.
Only the optional chat cap, off by default, stops a chat answer, and then the answer's own
budget notice says so.

**Composer.** A textarea over ONE 32 px control row of 28 px chips, 88 px at rest in every
layout (hero, docked and conversation; Round 20, D10, with `shadow-elev1` and a 40 px fade
above it), never more; there is no permanent footer line. While the browser reports
offline, one quiet line with a `WifiOff` glyph sits above it ("You seem to be offline.
Sending may fail until the connection is back."), also in the field's description; Send
is never blocked (D23). Left: the **Read-only** chip (it
opens the access popover), the Scope chip (source and time range in one popover) and removable
`@` scope chips. The Scope chip reads "<source> · <range>": the source truncates, the range
never does. Its time presets sit in a three-column grid of radios (`SegmentedControl
orientation="both"`, so every arrow key moves to the next or previous preset); the default,
**Auto**, chooses no range and names its meaning to screen readers, and **24h** is a separate
explicit range, so the chip never shows "24h" for a default that is not 24 hours. The
popover says the range in one line ("Auto: each lookup uses its own default window.") with
the rest behind a "How ranges work" disclosure; its source list is at most `max-h-48`
with a bottom fade only while it can scroll, it is never taller than the space it has (it
scrolls instead), and opening it focuses the chosen source, else the chosen time range.
Right: the token estimate with the context-window ring (the next request ÷ the model's
`context_window`, "<1%" rather than "0%" for a real share; never today's spend), Options ⋯
(Model, Type out answers with the one-line helper "Shows the answer as it is written.",
the viewer's **Suggestions when a chat starts** and **Suggested follow-ups** checkboxes,
Prompts with "Favourites", Keyboard shortcuts) and Send, which becomes Stop while a turn
runs. At rest (an empty draft and under half the context window used) the meter keeps its
slot but is invisible and not focusable; typing, or a conversation past half the window,
shows it as "≈ 4.1k tokens" (only the ring below 560 px, inside the button that names the
estimate). The placeholder is "Ask about cases, logs, metrics or this console" ("Ask a
question" below 560 px); a muted "/ commands · @ scope" hint sits at the right of the
control row only while the Workspace field is focused and empty (not below 560 px). The
focus frame is a 1 px `border-ring` plus `ring-1 ring-ring` (`COMPOSER_FOCUS_FRAME`, about
4.7:1 against the resting border in light and 8:1 in dark, measured by a test), quieter at
rest than the Round 12 frame. The Options tooltip never opens while a composer layer is
open, and stays held after the menu closes until the pointer leaves ⋯ (or the next hover,
when the pointer was elsewhere). Below `sm` Options lists Model (in a 12rem scroll box) and
Prompts inline instead of as submenus. Every chat layer keeps a 16 px gap from the screen
edge (`collisionPadding={16}`). The access popover shows an allowed lookup's label and
data source only; a locked one reads as a sentence with its code muted ("Needs permission
to read sources (sources:read)"), so an administrator can still grant it.
Below 560 px of composer width the Scope and `@` chips merge into "Scope · n", the
**Read-only** chip shows only its lock (its accessible name is unchanged), and a
non-default model chip turns icon-only but stays visible and removable. The Case Manager composer has no menus and
reads "Ask about this case" on one line (its resting estimate takes no width; below
560 px its estimate shows as the context ring, the estimate in the button's name). In the `/` and `@` menus only Enter chooses; Tab keeps its focus
meaning and never sends a command or adds a scope, and the `@` menu waits for the tool
catalogue. The `/` menu has one icon per group heading, sticky headings
(`sticky top-0 bg-popover`), rows that put the label (`text-sm`) over a wrapping
description (`text-xs` muted, at most 60 characters by copy; a ready-made prompt reads
"{Category} · Asks for …"; the analyst's own prompts clamp to two lines) and a bottom fade
while it can scroll. Each menu opens on its first row; arrow keys and list changes keep
the highlighted row clear of the sticky heading and the fade, and a pointer highlight
never scrolls the list. The composer listens for the library events
(`openPromptLibrary({categories})`, `pickPromptFromLibrary(id)`) and runs a picked prompt
through the library's **Use**; an id that is no longer saved shows "That saved prompt is no
longer available." and a failed read "Saved prompts could not be loaded. Try again.", and
neither changes the draft. A command that takes a value fills the composer and selects its placeholder rather
than sending, so the value goes out as the analyst's own text. A blocked Enter announces its
reason and adds it to the field's description. Esc closes the topmost layer first and stops a
running turn only from inside the composer with no layer open. The meter card is a Popover
(mouse hover, click or tap; it never takes focus), because a HoverCard trigger cancels taps on
touch screens. It leads with the context window ("12% used · ≈ 24k of 200k tokens" and, in
unlimited mode, "summarised automatically near the limit … no hard cap"), then the next
request, and ends with the daily AI budget: a bar, the spend, and the note that automatic
investigations count against it while chat is recorded but never paused by it. Its
history row counts what the next request replays: "History: none yet" on a new chat (0 is
a count, never missing), "History: 3 exchanges, summarised near the limit" in unlimited
mode (no exchange cap to name), and "History: summary of earlier messages" after
`/compact`. When the tool catalogue cannot load, one line, "Couldn't load what the
assistant can access.", with **Retry** replaces the access list; the start screen then
shows every category pill (the library gates its own prompts), and its cards come from
their own read.

**Scrolling and announcements.** On send, the user turn moves to the lane top with a
48 px peek of the previous turn; the lane follows new content only while the reader is
within 72 px of the bottom and only until that turn's top reaches the lane top.
**Jump to latest** shows whenever any content is hidden below the fold (more than 8 px),
as a round pill centred on the lane's bottom edge over a band the lane fades out with a
scroll-edge mask while the pill shows, so it never covers a line of text, a chip or a row.
The lane keeps a bottom padding equal to the pill zone (the 28 px pill, a 12 px gap and
8 px) whenever the transcript has turns, so the last line scrolls fully clear and showing
the pill never snaps the scroll; the mask covers exactly that zone.
The mask spares the scrollbar gutters (the thumb and arrows stay visible), and a
transparent band inside the lane takes the pointer over the faded strip, so nothing that
cannot be seen there is clickable or hoverable, while wheel and touch still scroll. The
pill's focus ring is never clipped (the compact embed's bar keeps room above and below
it). After a jump, or when a thread opens, the lane sticks
to the bottom while a turn runs or late content lands (lazy answer blocks), until the
reader scrolls, points or focuses inside it; content growth is observed, so **Jump to
latest** returns whenever new content lands below a reader who scrolled away. A requested
message that is not in the restored thread is dropped and the thread opens at its
latest turn. Reduced motion means no smooth scrolling and no typewriter effect.
Off-screen exchanges use `content-visibility: auto`, except the latest two and, after a deep
link, the requested exchange, the one before it and every later one for the rest of the thread;
block cards inside those are laid out at once too (Round 20), so a card's first frame is its
real box and a requested message stays where the scroll put it. The transcript is `role="log"` with
an explicit `aria-live="off"` (the role is implicitly polite and would read every
delta); every announcement ("Working", throttled step progress, "Answer ready",
"Stopped", "Error: …", "Added to report (n items)") goes through the shell announcer.
Focus never jumps on new content, and an action whose control is replaced or disabled
by the send — a starter, a quick action, a follow-up, Continue, Ask again, Retry, Jump
to latest — hands focus to the composer instead of dropping it to the page.

**Truth and persistence.** A new conversation is a local draft until its first answer
is saved; selecting a thread restores the server transcript and its time range in the
still-mounted frame, with **Retry** and **Start new chat** on a restore failure. The model
returns to the default and the source to **All sources**, and `@` scopes are cleared:
the stored model and source are what the server resolved for the last turn, not the
analyst's choice, so adopting them would pin both on the next question. Each restored
answer still names the model and source it ran on.
Drafts are kept per thread and never written to the server. Every persisted turn
carries one stable idempotency key; a turn whose first model call failed is shown but
never enters model history. A deep link (`#/chat?conversationId=&messageId=`) selects,
scrolls to and highlights the message for 2 s and is cleared from the hash once the
selection moves; a missing thread reads "This conversation is no longer available".
History is bounded (50 conversations, 10 of them pinnable beyond the limit) and every
boundary is disclosed rather than inferred. Since Round 12 no message is removed: the
transcript opens on the newest 100 messages, and a quiet **Show earlier messages** control
above the first turn (with how many remain) pages older ones in, 50 at a time, keeping the
reader's position: the first message in view is measured before the load and the lane is
scrolled by exactly how far it moved. The control keeps focus through loading (never
`disabled`), shows an error with Retry, and gives way to "Start of the conversation".

**Case Manager chat** is the same engine scoped to one case: compact presentation, its
one-line status and quick actions, the compact composer, no rail, no report panel and no
Add to report. Case turns never enter personal Workspace history. Its empty state is the
compact capability line (with the access popover link) and up to three case chips read from
`GET /api/chat/starters?surface=case` (`CaseStarterChips`: ghost chips like the
follow-ups, 28 px, wrapping, never truncated), chosen from the case state and naming no
value, sent in the case chat with `origin: "starter"`. While the chips show or load, the
quick-action row ("Summarise the case", "Check indicators", "Suggest remediation") stays
hidden; it appears after the first message or when no chip loads.

**Context failures.** When `/chat/context` fails with nothing cached, the empty state and
the composer's access popover say so with **Retry** (in Workspace and Case Manager
alike); they never show skeletons or "Checking…" forever.

**Chart interactions (Round 12).** Every chart interaction is client-side and read-only,
never a re-query or a model call, and is stated wherever the chart travels: **Group by**
re-bins a calendar series only to a unit the server allowed (`allowed_rebin`) and the
caption, table, Copy data, CSV and image say "grouped by month"; **zoom** on line and
area charts keeps a zoom row on screen at all times (a hint before a zoom, then the range
and **Reset zoom**) so the plot never moves under the pointer, and is dropped when the view
changes. Since Round 13 (T16) Group by and the zoom row share ONE 28 px control row:
Group by on the left, the hint, range and Reset zoom on the right; the hint is never cut
("Drag to zoom" on a narrow row, nothing where even that does not fit). **Legend
toggles** keep at least one series and say "Showing 1 of 2 series"; a chart whose line
end labels are all whole and distinct draws no legend (it would name each series twice),
and its series toggles move to the block menu's **Series** (checkbox items with the line
colour, at least one kept); otherwise the legend stays, on screen and on paper. A donut's
legend uses one marker (the shape in the series colour), `max-w-[16rem]`, beside the
donut from a 30rem card and under it below; a horizontal bar's value sits just after the
bar's end;
**Download PNG / SVG** draws the chart as shown, in the card's theme, with its grouping,
zoom and hidden series written on the image; **Full width** lets one block leave the
conversation lane for the conversation's gutters and is offered only when there is room to
gain (under Comfortable or Wide, never in a Full width lane). Line charts with 2 to 4 series
label each line's end with as much of its name as fits in a quarter of the chart (never fewer
than 14 characters), with the whole name as the label's hover title when it is clipped. Calendar axes name their time zone and draw the in-progress period lighter with
"(in progress)".

**The working indicator (Round 12).** While an answer is being written, the Chat item
shows one glyph in every navigation form (expanded rail, collapsed rail, mobile sheet):
a turning quarter arc while running, an accent dot for an unread answer, amber for a
question waiting for input that the analyst has not opened yet, red for a failure; its
text ("Chat: 1 answer in progress: <title>") is the item's description, never a live
region. Glyph and text come and go together: a question already looked at keeps "Needs
input" on its history row only, and a fresh visit to Chat opens the newest conversation
rather than that thread. Reduced motion keeps the same
static arc and the tooltip says "Working"; forced colors use system colors. The optional
ring around the logo tile follows `chat_agent.animated_brand`; an operator's logo itself
never moves. Below `sm` (Round 13, T32) the ring attaches to the Chat item's glyph only,
the mobile menu button gets a 6 px dot instead, and the logo ring is hidden. The tab title takes a "●" (running) or "✓" (unread) prefix, and an answer that
finishes off screen raises one "Answer ready" toast and one announcement.

## Navigation and information architecture

`src/soc/registry.tsx` is the only feature registry. It derives routes, the left rail,
and command-palette destinations. Add, rename, gate, hide, or deprecate a feature there;
do not hand-build a second nav list. A row or child may name a `target`: the page it
opens when pressed (it defaults to its own id). `navTarget` and `navDest` in
`soc/nav.ts` resolve it the same way for the rail, the phone sheet, the command palette
and the generated console map, and a row whose target the viewer cannot read opens its
own page instead.

- Primary navigation contains distinct operator jobs, not alternate reports over the
  same objects. Legacy destinations may stay hidden and routable for bookmarks during a
  transition. The retired ones redirect through the router's `PAGE_REDIRECTS`:
  `#/dashboard` to `#/overview`, `#/analytics` to `#/metrics`, `#/playbooks` and
  `#/catalog` to `#/runbooks`, and `#/scans` (the Automated scans page, removed in
  Round 14) to Case Manager filtered to cases the agent closed. The retired Metrics tabs
  `#/metrics?tab=effectiveness` and `?tab=cost` open the Agent effectiveness and Cost
  pages, while the Metrics tabs that remain are deep-linkable (`#/metrics?tab=performance`,
  `?tab=posture`).
- **One name per page.** The page title is the label of the navigation element that is
  current for it (the child that opens it, else the row), so "Sources", "Baseline",
  "Models" and "Help Center" are the same words in the rail, the palette and the page
  `h1`; a longer form belongs in the page's help tip. Group rows are exempt (the
  Overview row reads "Overview" while its pages are titled "Cyber Defence Center" and
  "Dashboards"), as are hosts whose own id is also one of their pages (Workspace and
  Chat, Communication and Inbox). `nav-titles.round14.test.ts` checks it.
- **Landing and the Overview group.** The Console lands on the Cyber Defence Center
  (`#/overview`) after sign-in, at `#/`, at an unknown hash and after the first-run
  wizard; `#/dashboard` is its old alias and is replaced by `#/overview`. The Overview
  group lists **Cyber Defence Center**, **Dashboards** and **Standup** (both gated on
  `metrics:view`, which the standup reads require). Pressing the Overview row opens the
  Dashboards library (its target), or the Cyber Defence Center for a viewer without
  `metrics:view`. The brand link opens the
  Cyber Defence Center.
- The **Intelligence** group uses four direct, non-overlapping operator destinations:
  **Knowledge corpus** is indexed RAG material; **Runbooks** are the team's step-by-step
  response procedures (one feature; the retired `#/playbooks` and `#/catalog` routes
  redirect to `#/runbooks` for one release); **Operator memory** is approved durable
  context; and **Agent personas** are read-only specialist profiles. Each destination is
  a first-level child and stable deep link. Do not use the generic labels "Knowledge",
  "Memory" or "Catalog" when the specific contract is known.
- Intelligence catalogs are divider-led reference lists, not card galleries. Each
  persona or runbook row exposes identity, purpose, and the smallest useful evidence
  summary first; criteria, tools, coverage, and replay evidence disclose in place.
  Reserve a Sheet for a full source document or create/edit workflow so scanning the
  catalog never replaces the operator's route context.
- **The docked rail** (`components/NavSidebar.tsx`, `styles/nav.css`). Two states only:
  a 64px icon rail or a 240px labelled drawer, switched by one explicit toggle (the
  quiet 28px row under the brand, Ctrl+B or ⌘B, or the 6px strip just past the panel's
  right edge, which follows the edge and never lies over the destination scrollbar). Hover
  never expands it. The toggle's vocabulary is **Collapse navigation** (its
  visible text in the drawer) and **Expand navigation** (its tooltip in the rail); its
  accessible name follows the state, and the shortcut is shown in the platform's own
  spelling (`lib/platform-keys.ts`, never a hard-coded ⌘). The toggle stays mounted in
  one slot, so focus and the pointer stay on it.
- **One DOM for both states.** Every row is `[40px icon cell at x 12][fixed-width
  label]`; icons are 18px and sit at the same x and y in both states; nothing is
  swapped. The panel is fixed and always 240px wide; the in-flow spacer
  (`desktop-navigation-frame`) changes width once per toggle, without a transition, so
  the page moves once. The panel and the spacer change in consecutive frames and the
  opaque 240px panel always covers the seam: collapsing moves the spacer first, and the
  panel (with an open group's pages) closes over the moved page one frame later,
  sliding a clipping layer closed while its content slides back the same amount
  (160ms), so the icons never drift; expanding fills the panel and fades the labels in
  first (120ms after 60ms), and the spacer moves one frame later. An open group's pages
  leave or rejoin the tab order in the toggle's own commit; only their look follows the
  panel. The rail preference is mirrored to local storage at once and sent to the server
  one frame plus one task later, with changes made in that frame merged into one write.
  The morph animates only `transform` and `opacity`; on expand an open group's pages
  reveal with the grid-rows and opacity transition of `.nav-children` (after the labels'
  60ms delay).
- **Links and groups.** Every row that navigates is an `<a href>`: a plain click goes
  through the router (so route guards still ask; a guard for one URL of a page, such as a
  dashboard board's unsaved edits, registers with `sameRoute` so the way back to the
  page's other URL asks too), a modified click opens a new tab. A
  group row opens its target and never opens or closes its group; the chevron beside it
  is a separate 28px button named "Show <group> pages" or "Hide <group> pages" that only
  toggles the list. A group whose only page is its own is a plain destination with no
  chevron. Communication holds two pages, Inbox and What's new, so it is a disclosure
  whose row opens Inbox; the top-bar bell keeps the name Notifications. A section holding
  one item of its own name (Intelligence, Analytics, Communication) gets a hairline, not a
  heading that repeats it; other section headings are 12px sentence case. The current page is a tinted pill
  and a tinted icon, never an accent bar at the window edge. The Case Manager row also
  carries the count of cases the AI investigates now (see AI investigation signals under
  Queue and detail workspaces).
- **What's new** is a quiet dialog shown once per newest release-notes update id, only
  inside the Console (never over sign-in, setup, a forced password change or the wizard),
  and never blocking: 40rem wide on the shared scrim (full screen below 640px), focus on
  its title, at most five highlights (an area tile, a title and one line), the first
  screenshot among them as the hero (when two or more have one, pressing a row shows its
  screenshot instead), and nothing that moves on its own. Any close writes
  the marker once (`misc.whats_new_seen`, an audited preference); closing an automatic
  dialog returns focus to the main landmark, a re-open to the control that opened it. A
  highlight that needs a grant the viewer lacks stays on the Communication page only.
  The personal switch "Show What's new after updates" turns it off. The entry chunk holds
  only the marker compare and one import thunk; the page, the dialog and the notes are
  lazy.
- **The 64px rail.** A grouped icon opens its page on a click, with no flyout flash. Its
  pages appear in one flyout after a 300ms pointer rest (any movement restarts the
  clock), switch to a neighbour after 120ms once one is open, close 400ms after the
  pointer leaves the icon and the flyout, keep a safe triangle toward the flyout, open
  at once on keyboard `:focus-visible` (never on pointer focus or a press). ArrowRight
  enters the flyout; arrows, Home and End move inside; Escape, ArrowLeft or Shift+Tab
  return to the icon; Tab moves on to the next rail destination (flyout items are out of
  the tab order); Enter and Space on a grouped icon do what a click does. A grouped
  icon carries `aria-haspopup`, `aria-expanded` and `aria-controls` naming the flyout's
  list, labelled "<group> pages". A flyout opened by the pointer also closes on Escape
  wherever focus is, and stays closed until the pointer leaves its icon. Other icons
  share one rail tooltip surface: it moves to the icon after a 300ms rest, shows at once
  on keyboard focus, never on a press and never while a flyout is open, and is
  `aria-hidden` (every control has its own name). It meets WCAG 1.4.13: Escape dismisses
  it (until the pointer leaves that icon or focus moves), the pointer can move onto it
  (a 100ms grace and an 8px bridge), and it stays while hovered or focused. Hit boxes and
  focus rings match the visible state: 48px around the icon in the rail, the full row in
  the drawer. Collapsing never strands focus: a focused chevron or group page hands focus
  to its row (the group icon) before it becomes inert.
- **Exactly one `aria-current="page"`** in the navigation landmark ("Console
  destinations", which holds the flyout too): the current page in a group's list while
  that list is shown (drawer group open, flyout open, phone sheet), otherwise its group
  row (drawer group closed) or rail icon (flyout closed).
- **Forced colours** (Windows high contrast) drop the tints and the inset focus ring, so
  the current page's pill is drawn as a `Highlight` outline (`.nav-tint[data-active]` in
  `styles/nav.css`) and every control keeps the system focus outline: use
  `focus-visible:outline-none` (a transparent outline that forced colours paint), never a
  bare `outline-none`.
- **State** (`soc/nav-store.ts`): the rail state, the open groups and the open flyout
  live in a small external store read with `useSyncExternalStore`, so a toggle
  re-renders the navigation only, never the shell or the routed page. It hydrates
  synchronously from a `localStorage` mirror, reconciles once from `UserPrefs.misc`
  (`nav_collapsed`, `nav_open_groups`), and persists every change to both.
- **First paint** carries only what paints the navigation: the rows, the toggle, the
  stable morph and the disclosure attributes. The 64px rail's interaction layer (the
  group flyouts, their hover intent, the one rail tooltip and the handlers that drive
  them, `components/nav-rail-interactions.tsx`) is a lazy chunk that
  `components/nav-rail-loader.ts` loads on the rail's first pointer move or focus. A
  first interaction that arrives before it lands is not lost: once the handlers attach
  (before paint), the control the pointer still rests on, or that still holds keyboard
  focus, receives that event again, so the 300ms rest or the keyboard open starts as if
  the layer had always been there (a grouped icon registers itself, for its flyout's
  position, in a layout effect, which runs before that replay); a control the pointer or
  focus has left is forgotten, and a press made meanwhile acts as a press does (no
  tooltip, and on a grouped icon no flyout until the pointer leaves). The desktop rail
  also prefetches the chunk into the HTTP cache when the browser is idle, so that first
  load is a cache read. A failed load is retried on a later interaction after a pause
  (5s, doubling after each further failure, at most a minute), never on every pointer
  move, and the rail navigates and toggles without it.
  Never import the layer, `nav-hover-intent.ts` or `nav-rail-tip.tsx` statically from a
  first-paint module (`bundle-first-paint.test.ts` guards it).
- **The phone sheet** (below `md`) is the existing Radix Sheet with the labelled rows at
  touch size: 44px destinations, 40px pages inside a group, no inner fade (the sheet's
  slide is the only motion). It opens the current page's group when it opens and keeps
  its groups still for that open and close cycle.
- Insets are 8px left and right; the nav scroller has a 6px scrollbar (not
  `scrollbar-gutter: stable both-edges`, which moves the icon column). In the 64px rail
  the scroller is as wide as the rail, so a list that overflows a short window shows its
  scrollbar there too.
- Reduced motion: layout changes are instant; labels, the flyout and the rail tooltip
  cross-fade with opacity only.
- The global command palette uses progressive disclosure. Each destination opens what
  the navigation opens ("Cyber Defence Center" opens `#/overview`, the Overview row and
  "Dashboards" open `#/dashboards`). Its blank state contains
  recent work, a few safe quick actions, and top-level destinations only. Deep child
  routes, individual Settings sections, cases, and sources appear after the operator
  types a query. Do not render the entire route and Settings registry before input: a
  launcher should offer one calm first decision, then reveal precision on demand.
  Because the palette has wide, compact, and keyboard openers outside its Dialog,
  remember the exact opener and restore focus to it on Escape, selection, or close.
  Enter opens the first row on screen (Round 18): pages whose name is the query, starts
  with it, or has a word that starts with it lead under "Go to page" (at most five, exact
  names first), and when the remote case and source hits render above the local rows cmdk
  already selected, the palette moves its controlled selection back to the first row and
  keeps it in view, unless the person moved it with the keys or the pointer since the
  query changed. Each time the palette opens, the selection starts afresh on the first
  row once the list and its Recent rows have rendered, never on a row kept from the
  previous jump.
- The top bar compacts by its OWN width (`@container/topbar`; the tiers are
  `TOP_BAR_TIERS` in `soc/AppShell.tsx`), never the viewport, because the rail decides
  its width as much as the window does. The current page name has priority: it never
  wraps on a desktop bar and is never squeezed while anything else can give (a phone may
  give a long name a second line, breaking only between words; a single word wider than
  its room ends in an ellipsis, with the full name in its tooltip, and never breaks
  inside). Below `sm` the bar's gaps are 6px, so "Workspace" stays whole beside
  "v0.2.0 · Testing" on a 360px phone. The search field shrinks first, down to 11rem,
  and becomes its icon opener below 46rem of bar; below 62rem the chips
  (Demo mode, platform health, update, account name) go icon-only, each
  with a tooltip and its full accessible name; below 72rem the product name leaves the
  breadcrumb (the rail carries the logo); below 40rem appearance and the account menu move
  into the Console controls sheet. Since Round 19 a source notice is not a chip: it is a
  "Source available" section of the release badge's popover, marked by a dot on the badge. Width tiers cannot know which
  chips are present, so the bar also measures itself (`useTopBarFold`,
  `soc/top-bar-fold.ts`): while the field would get less than 11rem, labels fold one at
  a time, least important first (product name, account name, update, health, Demo
  mode), and only when every label has folded may the field narrow further. The
  field reads by its own width (its own size container): the full placeholder from
  19rem, "Search…" and the shortcut from 9.5rem, below that only its icon, never a
  clipped word. Nothing in the bar wraps or squeezes:
  the cluster and every chip are `shrink-0` and `whitespace-nowrap`. Release identity,
  the notification bell (with its unread, jobs and health marks), the demo chip and an
  actionable update stay in the bar at every desktop width. One chip says "Demo mode": while
  demo mutes platform health, the health indicator leaves the bar and the demo chip's
  popover says health checks are muted (a backend outage still shows). On a phone the
  Console controls opener carries agent health as a small dot and says it in its name
  ("Open console controls, agent health needs attention"), since the bell inside the
  closed sheet is out of the accessibility tree; the search chip's shortcut uses the
  platform's spelling ("Ctrl+K" or "⌘K"); menu icons are 16px; nothing in the bar is set
  below 11px.
- The breadcrumb keeps one leaf ("Agentic SOC / Overview" on the landing page,
  "Agentic SOC / Dashboards" on the library). A page that is a child of a list may add
  segments while it is mounted (`useBreadcrumbTrail` from `soc/nav-store.ts`, re-exported
  by the shell): a dashboard board reads "Agentic SOC / Dashboards / SOC operations",
  where "Dashboards" is a link followed through the router and the board name is the
  current page. Below 46rem of bar only the current segment shows.
- Product documentation is a bottom utility destination, separate from operational
  feature groups.
- The in-app **Help Center** destination opens the version-matched Help Center
  shipped with the application at `/docs/<major.minor>/`; it never substitutes a
  GitHub directory for product help. Generate that static site from the same Markdown
  and accepted source identity as the application instead of copying articles into
  React components or maintaining a second manual.
- Installed documentation is authoritative for the running build and does not carry
  a blanket freshness warning. Latest Stable, Development, “View source”, and “Edit
  this page” are secondary destinations with explicit version/channel context.
- Deep links remain stable. If a page is consolidated, add an explicit redirect or a
  hidden compatibility route and document the replacement.

## Motion and loading

The Console has one loading language (Round 21, UIL). Every Console surface follows these
rules, and the grammar guard enforces L1, L4, L5 and L7.

1. **L1 One wait, one mark.** A view shows at most one moving loading mark at a time: the
   shared ring (`LoadingGlyph`). Every other region still loading is a static frame. The ring
   sits in the page's primary region while that region waits (its main table, the
   conversation being restored, the Logs results), else in the first waiting region in
   reading order, and never in the page centre once the page header is drawn. When the ring's
   region lands, the next waiting region takes the ring on the same clock
   (`RegionLoadingState`, `useLoadingTurn`), so a view that still waits always shows one ring
   and says what it waits for. A `LoadingBar` over content that is already mounted counts as
   the view's one mark while it runs. Not loading marks: the sanctioned live markers (the time
   range picker's Live dot, the newest terminal timeline marker, the chat activity glyph, the
   AI run mark, the chat brand ring, and the glyph of a running background job), each marked
   with `data-live-marker` or its own `chat-activity` or `chat-brand-ring` class; and a
   control's own glyph while the action the person started on it runs (a waiting button, a
   pressed Refresh).
2. **L2 Frames match the final layout.** The route fallback (`PageSkeleton`) draws today's page
   outline: a title bar where the page title sits, a KPI strip frame on pages that have a
   strip, a panel frame for the main region, a section rail on Settings, and no title on Case
   Manager and Chat. The outline is chosen in CSS by the page id (`theme.css`,
   `.route-frame`, keyed by `data-route-fallback`). A table's first load draws its own rows,
   with its own displayed columns, at the viewer's density. Frames are static and draw at
   once: no pulse, no shimmer, no hold.
3. **L3 The ring waits 200 ms.** On every blocking loader, the route fallback included, the
   ring and its words, and any loading status a screen reader would hear, stay unseen and
   unannounced for the first 200 ms of the wait, then fade in over 120 ms. Frames draw at
   once, so the page keeps its shape. It is CSS (`.loading-reveal` on the loader's status
   element), not a timer. A wait is one-shot: it opens when you navigate, or when a region of
   the page starts waiting while none is open; every region that starts waiting while it is
   open shares its clock, so a hand-over never restarts the hold or the ring's phase; it
   closes one frame after its last waiting region lands, and a later wait (a filter change,
   another report) opens its own, with the full 200 ms.
4. **L4 Never chain page loaders.** Only the route fallback is a page-level loader
   (`layout="page"`, beside the boot spinner). A page that still waits after its chunk arrived
   draws its header and the controls that do not depend on the data, then frames
   (`PageBodyFrame` for a body with a strip and panels), and puts the ring in its region. A
   page that has nothing of its own to draw yet renders the route fallback for the same page,
   which continues the same wait.
5. **L5 One label per region.** The ring's label names the wait ("Loading cases"). First-load
   states carry no description line. KPI tiles on a first load show a static numeral bar and
   no caption (`KpiTile loading`); the strip carries one `aria-busy` and one screen reader
   line, "Loading figures", which holds 200 ms like the ring (`KpiStrip loading`). A header
   count keeps "Loading {noun}" until it has a number. A control whose options are still
   loading shows the glyph followed by its words (a select's placeholder included), never the
   words alone.
6. **L6 Refresh is for refreshes.** `RefreshButton` turns only after its own press, never
   during a first load and never during a reload it did not start. A reload of mounted
   content the person did not press (a filter, a range, a tab, a realtime update) shows the
   slim `LoadingBar` on the region it reloads.
7. **L7 One glyph, one period.** A button or inline wait uses `LoadingGlyph size="xs"` (16 px)
   in the place of the icon it replaces, never lucide `Loader2` or `LoaderCircle`. A waiting
   button keeps its action label (never "Loading…", "Loading 200 more"). A running background
   job's glyph is the same ring (a live marker, L1). One period, 1.35 s, for the ring, the
   refresh glyph, the chat activity glyph, the AI run mark and the chat brand ring.
   `animate-spin` does not appear in product code.
8. **L8 Hold the height.** A frame is as tall as what replaces it. A panel that appears only
   after its data draws its frame from the first paint. First-load layout shift is at most
   0.05 on every page, on a production build, throttled and cold. A region whose height
   depends on the answer (the Logs source strip, the field lists beside the results) keeps
   its last known height, or one line, until the first answer arrives.
9. **L9 Land quietly.** Content replaces a frame with a 120 ms opacity fade (`.loading-land`)
   on the shared primitives (table rows, KPI numerals). No KPI entrance stagger, and a figure
   never counts up on a first load (counting stays for changes the person caused).
10. **L10 Reduced motion.** The ring is its static partial arc. The 200 ms hold of the ring and
    its words stays (it is not motion); the fades are instant. Frames are static already.
11. **L11 Long work is a job.** Work over about 10 s (exports, imports, bulk work, the
    supervised update) shows the existing Jobs progress (determinate when known, with Cancel),
    never a ring alone.
12. **L12 Guarded.** `console-grammar.guard.test.ts` enforces L1, L4, L5 and L7 through four
    rules: `inline-spinner`, `page-local-pulse`, `text-only-loading` and
    `page-layout-in-page`.

Never show a blank canvas, only the word "Loading", a page-local spinner, or several
competing shimmer animations. Do not add another animation dependency.

Manual page and queue reloads use the shared `RefreshButton`. Keep its visible action
label and fixed icon slot mounted while the request runs; the refresh glyph turns only
after its own press, while the reload that press started is in flight, at 1.35 s
(`console-spin`, reduced-motion safe), with `aria-busy` and a disabled control. A reload
you did not press shows the slim `LoadingBar` on the region it reloads, never the glyph.
Do not swap the glyph for a differently sized spinner, rename the action to
“Refreshing…”, or allow a second click while the request is in flight: those variants
create toolbar movement and inconsistent feedback. Initial blocking loads and
background data refreshes still follow the `LoadingState` / `LoadingBar` contract above.

Motion explains state change: route entry, disclosure, row insertion/removal, or a
terminal live marker. It does not decorate static content. Honor
`prefers-reduced-motion`; no required information depends on animation. Only these may
animate continuously: the newest terminal timeline marker, the agent-activity glyph
while a chat turn is running, and the same glyph as the AI run ring while an AI
investigation runs or waits on a case (the header chip, the queue row mark and the Case
Manager navigation item). The glyph is a rotation or arc sweep with a period of 1.35 s,
never a slow "breathing" loop. Under reduced motion it is a static mark,
with the word "Working" for a chat turn and "AI working" or "AI queued" for a run (on a
case header strip narrower than 30rem, the word "AI", never the mark alone). A
successfully committed data refresh
may replay one short transform/opacity-only cue tied to the new payload; it must never
run on its own timer or imply that a request is in flight when it is not. Springs,
press feedback and overlay origins follow **Foundations → Motion**.

The left navigation's timings are the standard for every side pane (the chat history
rail, the report panel, inspectors, the rule sheet): one curve, `ease-standard`
(`cubic-bezier(0.2, 0, 0, 1)`); 200ms to open a pane or drawer, 160ms to close it;
150ms for chevrons, flyouts and menus; 120ms for tooltips. Animate `transform` and
`opacity` only; under reduced motion layout changes are instant and overlays cross-fade
with opacity only.

## Detection-rule authoring honesty

The normal Detection & Rules editor exposes only capabilities that survive Save and
affect the current runtime. A detection-match rule authors exactly one predicate plus
its active correlation threshold: group-by, event count, and time window. Do not add an
**Add condition** affordance, nested AND/OR builder, MITRE metadata input, per-rule
suppression editor, or per-rule cadence input until that capability is persisted,
validated, executed, previewed, and explained end to end.

The Schedule tab remains useful as a read-only explanation: detection cadence is owned
by the source feed and its durable cursor; case-automation rules run after a case
decision. Direct or legacy API clients may already have additive `mitre`, `schedule`,
or `suppression` metadata. Keep those values in the form adapter solely for invisible,
lossless compatibility round-trip so editing a name or threshold cannot erase them;
never badge them as active or let hidden metadata influence deterministic case
authority. Rule preview sends the same single authoritative predicate that Save emits.

## Operational metric and tuning surfaces

Operational summaries use one continuous strip rather than a row of independent
cards. The strip owns its outer hairlines (on the primary dashboard its grouped panel
takes their place, see "Dashboard bands"); each metric supplies only the responsive
internal divider needed for the current column count. At every column count a strip
uses — they differ per surface, and the primary dashboard runs one, two, three and six
— no cell may acquire both a left and top divider or lose the line that separates it
from the preceding row. A strip that HEADS a dashboard page uses the `comfortable`
density (between compact and default: `px-4 py-3` at `xl`, `px-5 py-4` at `2xl`, about
120px tall, 13px label and context lines) with the fluid hero numeral (`size="fluid"`,
24 → 44px, growing with its own tile). Use the compact density when the strip is a band
embedded in a denser surface (a panel, a tab, a chat answer), and the default density for a
strip that stands alone. Density changes padding and numeral scale only; it must never alter
the cell count or the per-breakpoint divider rules above, which are tuned to an exact number
of cells. Numerals never count up on a first load (they land at their value, Round 21 L9);
they roll on a window change, never on a LIVE or manual refresh (`roll={false}`): data on an
automatic refresh does not animate. The rule
covers every counting numeral on the page — donut centres, hero counts and flow stage totals
included — not only the strip; a one-shot sweep may replay on a refresh, its numerals may not. A strip tile's focus ring is drawn inset: the tile's cell clips anything
drawn outside it, and an outset ring there is invisible to a keyboard user.

A hero strip (`numeral="hero"`, the primary dashboard) reads top to bottom as a quiet
sentence-case label, the numeral, and exactly one muted **context line** that answers
"compared to what?" ("17% of 47 cases", "36 of 47 verdicted"). The line is data, never a
sentence about the metric; that belongs in help. A state disclosure (loading,
unavailable) takes the line first, then a conditional bound, then the context, so the
row's rhythm never changes with state. The line wraps and is never ellipsized: every hero
line reserves a two-line slot (`min-h-[2lh]`), so a caption that wraps keeps its numeral
level with its neighbours' and nothing is left to a mouse-only `title`. Never put context
beside the numeral: at six columns flex shrinks the numeral first. Hero numerals are
neutral ink; only a non-zero critical count is red. Hero tiles carry no icon, and their help and drill-down marks
appear on hover or focus beside the numeral (always shown on devices without hover). A
tile's math follows "Explainable numbers": on the numeral of a tile that does not drill
down, and inside the drill-down dialog of one that does.
A strip on the canvas is followed by the next band after the normal band gap; its own
bottom rule closes the strip, and the band below draws no second rule against it. The
primary dashboard's strip sits on its own grouped panel instead (see "Dashboard bands").

**Dashboard bands: modules on grouped panels, one gutter apart, no section titles.** The
primary dashboard is the KPI strip, two rows of modules and the Deeper analytics fold, with
no band or row titles (Round 14, operator choice C3 B: the "Alert flow" and "Cases and
response" headers are gone). Every module sits on its own **grouped panel**, so where one
module ends and the next begins reads at a glance, without a line or a box edge: each
instrument, the KPI strip, and the Deeper analytics header and, open, its timing strip and
instruments sit on the soft tinted `.surface-panel` recipe in `theme.css` (the `--panel`
fill, a step deeper than the canvas in light, a step lighter in dark), a 14px `rounded-xl`
corner, no border and no resting shadow. Every module title sits inside its panel and names
the window it reads after the title ("last 24 hours", "open now"), since no band caption
names it for a row any more. Panel padding, the gutters between panels in a row and the gap
between rows are one value that grows with the screen: 16px, 20px from 1280px, 24px from
1920px (`PANEL_PADDING` and `PANEL_GAP` from `@/design-system`). The KPI strip, the flow row
(the noise reduction flow and Human vs AI), the cases row (case state, response time, latest
cases) and the Deeper analytics header are one group with that gap, set by the group's own
flex `gap`, never by sibling margins; the page's own 32px rhythm (40px from 1920px) only
spaces the masthead from that group. Each row is a plain `div` with a `data-band` hook
(`flow`, `cases`) for tests and the print rules; it is not a landmark. The page outline is
the `h1` and one `h2` per module in reading order. Never nest a panel in a panel, and never
add a border, a resting shadow or a lattice of hairlines between modules: the panels do the
separating. Two modules that share one panel (the two case snapshots) are split by one thin
hairline centred in the gap between them. The first KPI tile of each strip row (the page's
strip and the Deeper analytics timing strip, whose rows follow its own width) starts at the
panel padding, so the KPI labels and the module titles share one left edge, and from 1280px
the strip's column rules stop 12px short of the panel's top and bottom edges. A module's
inner layout follows the panel, not the viewport: a ring and its legend sit side by side only
when the panel holds both (a container query), and stack otherwise. Inside a panel every
neutral step that paints on it moves with it, in the canvas's own order: muted (progress
tracks, `hover:bg-muted`, secondary badges), hover and the selected wash each one notch deeper
(`--panel-muted`, `--panel-hover`, `--panel-accent`), the structural line one step deeper
(`--panel-border-strong`, the panel's `--input` and `--border-strong`), and the semantic text
retuned (`--panel-<axis>-text`: darker in light, critical one notch lighter in dark), so
nothing that shows on the canvas (a track, a hovered row, a KPI hover wash, a selected
item) vanishes into the panel, a control edge clears 3:1 against the panel, and a
badge clears 4.5:1 on a resting panel and on a hovered row. A chip that lifts on hover uses
the hover step, never `--popover`. MEASURED by the contrast gate: the panel against the canvas
is 1.09:1 in light and 1.12:1 in dark (a grouping cue, not a WCAG bar), muted 1.08:1 and
1.11:1 against the panel, and body, muted and link text clear AA on the panel and on its
hovered row in both themes. No
operator-writable brand token is redefined inside a panel. Increased contrast gives every
panel a solid 1px structural edge (3.46:1 against the light canvas, 3.17:1 against the panel)
and turns every rule inside it into a ≥3:1 line against the panel; forced colours give it a
system-colour edge. Nothing on a panel is translucent or moves, so reduced transparency and
reduced motion change nothing. On paper a panel prints as its fill. The dashbar is clear at
rest and takes the Console material once content scrolls under it, so the top of the page
shows two surface levels, canvas and panel.

Modules in one row share one height (`items-stretch`, modules `h-full flex flex-col`),
and a list fills its share of that height (a queue shows as many rows as fit, within a floor
and a cap) instead of driving the row taller. The floor is set in rem, so a larger browser
text size grows it with the rows, and a wider screen never shows fewer rows than a narrower
one. A module with spare height spreads it between its parts rather than pooling it at the
bottom (the response pair). From 1920px the queue holds eight rows: its row becomes two rows
(the snapshots over the response pair on the left, the queue spanning both on the right, the
rail at `4xl`) and the snapshot rings grow to 192px, so the modules, not blank space, take the
height the queue sets. On paper the queue is laid out in flow and kept on one page with its
header. Modules side by side that share a structure (two snapshots) share their rows
(`grid-rows-subgrid`), so a caption that wraps in one moves both donuts and both footnotes
together. The dashbar pins from `sm` up; on a phone it scrolls away with the page. Above
1920px a dashboard widens by COLUMN COUNT, not by stretching: `wide` width, rising to 2400px
at `4xl` (≥2200px), where both rows share one track template with a 460px rail. A secondary fold
is ONE disclosure, with no nested panels or collapsibles, whose open/closed choice is
remembered and whose collapsed header states what it holds. That summary wraps (beside the
title from `md`, under it below) and never truncates; a long item label in it is capped so
the count after it stays visible, and the whole sentence is the header's tooltip.

Dashboard type ladder: page title 30px at `2xl` (the `4xl` step; 24px below); no band titles
(a sub-band title inside the Deeper analytics fold is 15px semibold); instrument titles 14px
with a 13px muted caption naming the window; KPI numerals fluid (24 → 44px);
instrument numerals 24–28px; lists, legends and stage labels 13–14px; metadata 12px (mono
only for identifiers); 11px only for chart ticks, badges and timestamps. Section titles are
sentence case; tracked uppercase is not used for titles or for labels on the dashboard.
The page header carries ONE quiet right-hand freshness stamp ("Updated 2m ago"). Slices load
independently, so the stamp is the OLDEST of the slices the visible modules read (the case
list and metric totals, the flow while its panel shows it, the posture rollup); it never
claims a freshness one of them does not have, and a slice whose modules are hidden is left
out. Pressing it opens a popover (click, tap, Enter or Space; a tooltip would never open on
touch) that names the slices it covers and the oldest one's time in UTC ("Oldest of cases,
flow and response data: 14:02:31 UTC"); a screen reader hears the same with the stamp. A figure that repeats on the page (a cohort
count beside a stock, a tile beside the instrument that partitions it) gets a distinct label
and a quiet cross-reference line, never a second identical label.

Every instrument describes ONE population: a donut's centre, its legend and any row beside
it count the same cases over the same span, and a centre labelled "AI verdicts" counts only
verdicted cases. Where a fold mixes spans (window figures, store-wide all-time
counts and live coverage), each instrument's caption names its span ("last 24 hours", "all
time", "right now"), and a row that drills through opens a list over that same span — an
all-time count opens the list without a window. A tally over a bounded case page says so on
the instrument ("Lower bound · counted from the newest 200 of 450"), and its change chip is
withheld, since a change between two floors is not a change. A collapsed summary names a
"top" item only when it genuinely leads (more than one case, ahead of the next) and states
its count.

Period-over-period chips on small counts state the absolute difference ("+8"), not a
percentage of a tiny base; percentages are for bases of 20 or more and moves under 100%,
and the chip's title names both counts. On a dashboard the chip is borderless tinted text.
Hover trends — and any dashboard chart of counts per period — draw one column per bucket in
its real time slot (unmeasured buckets as a muted floor tick, never as zero) with a readout
of the pointed bucket; never a smoothed line over measured points only.

**Metric drill-down dialogs** grow out of the tile that opened them. Their chrome text is
12–13px; the trend and the page-scoped scalars share one row (chart about 60%, a 2 × 2 or
1 × 4 set of unboxed stats about 40%) so the table keeps most of the height (about ten rows
at 1440 × 900). What the rows ARE stays on screen — the rows-read sentence with its "lower
bound", the completeness badge, any range narrowing — while the long explanation of how
they were read sits behind one "About these rows" disclosure. A whole-window partition beside
the stats lays its label · value pairs out two per row, so it never makes the stats column
taller than the trend (Resolved or closed keeps ten rows at 1440 × 900). Below `sm` the
dialog's actions sit under its title; below `md` the switcher, the filters and the evidence
scroll as one body, so a phone never shows three fixed bands over a sliver of rows. When the
dialog closes and focus returns to its tile, the tile's hover trend refuses a FOCUS-driven
open until the operator moves on (Radix restores focus after the exit animation, and a card
springing back over a strip just dismissed with Escape reads as a bug); pointer movement over
the tile is a hover and still opens it.

Observed-outcome metrics embedded in another operational page use the integrated
`ComparisonMetric` variant. Keep the shared reporting window, evidence state, and
safety guardrails in one summary band; do not repeat them in every metric cell. An
unavailable metric says why it is unavailable and never renders a synthetic zero.
Definitions remain available from the metric's keyboard-accessible **How** control.

Auto-tuning uses three task-focused Radix tabs: **Operations** (default), **Outcomes**
(`metrics:view`), and **Policy & history**. Do not place all three workflows in one
continuous page. Operations owns authority, rule state, recommendations, approval
routing, and selected-rule detail in one review surface. Outcomes owns the reporting
window, comparisons, daily evidence, and quality controls. Policy & history owns the
append-only ledger and editable tuner policy.

Operations begins with one compact authority/status band and one continuous three-cell
state strip. The cells form one mutually exclusive distribution rather than four
unrelated KPIs; the monitored total belongs in nearby supporting copy. Rule state
vocabulary is fixed: **Collecting** below `min_samples`,
**Within target** when sufficiently sampled and at or below policy, and **Needs
attention** when sufficiently sampled and above policy. Never label under-sampled
evidence healthy.

Recommendations and monitored evidence share exactly one attention-ordered
**Rule review** workspace. Do not introduce a second review queue, recommendation
card stack, or duplicate rule action. Recommendation-only rows remain visible in the
same workspace. Recommendations are grouped by rule and expose exactly one mutation
affordance per rule. The visual and reading order is **Why it needs attention → Recommended action →
Expected operational effect → Safety replay**. Processing one rule may apply multiple
eligible bounded changes and queue restricted changes; same-rule actions lock together
while unrelated rules remain usable. Never label a recommendation merely **Safe**:
use **Can apply after safety check**, because the evidence and safeguards are recomputed
before the write and may still route the change to Approvals. A restricted-only rule
links to Approvals when the operator has access.

All monitored rules use a responsive diagnosis-first list rather than a wide
statistics-first table. Each row states the rule's evidence state and the bounded next
step before exposing supporting measurements. The observed false-positive ratio is
supporting context; the conservative Wilson lower-bound estimate is the policy gate,
and its distance from policy is stated in **percentage points**. The list provides
search and state filtering, truncates long identifiers without letter-wrapping, and
opens a labelled contextual inspector beside the list only at genuinely wide (1536px+)
layouts or in a focus-managed Sheet below that breakpoint. The inspector owns the
diagnosis, current recommendation, expected effect, replay result, supporting
measurements, optional technical context, and recent history. The page must not
introduce horizontal document overflow.

In **Policy & history**, policy controls precede audit history. Advanced statistical
controls may be collapsed, while the append-only ledger exposes rollback only for the
newest active reversible row per rule.

The Outcomes tab shows one daily trajectory at a time—analyst-reported agreement,
material correction rate, or review-turnaround p50—through a keyboard-operable
`SegmentedControl`. Ratios and elapsed minutes must never share one axis. Preserve
every nullable daily point as a visible gap, show how many current-window days are
measurable, and provide the same values in a visually hidden table. Label the series
as raw eligible daily cohorts: the comparison cells above are source × severity mix
adjusted, while the daily series are deliberately unadjusted. Applied tuning events
belong in a collapsed disclosure as chronological context only; never draw a causal
connector or attribute an outcome shift to a change without an explicit future
analysis contract.

Keep these workspaces flat and divider-led rather than nesting them in rounded cards.
Initial loading uses `LoadingState`; refresh keeps the last usable data mounted beneath
one `LoadingBar`, and a refresh error is reported without replacing that data.

## Operational flow visualizations

The Dashboard Noise Reduction instrument has two deliberately separate presentations.
**Simple** is the default direct-labelled, Carbon-informed full alert-to-case flow.
**Detailed** is the compatibility view of the Testing renderer: preserve its 640x220
stretched canvas, proportional processing spine, direct overlapping Cases outcome fan,
loss badges, excluded-count spur, reduction headline, and complete stage evidence rail.
Do not reinterpret Detailed through the Simple geometry. The selected mode carries into
full-screen inspection. Labelled counts, definitions, coverage, and truncation evidence
are authoritative:

- Preserve the familiar left-to-right lifecycle order and the current selected-window
  scope. Do not invent, relabel, or hide volume to make a branch look fuller.
- **Records ingested**, **After clustering**, and **Cases opened** change unit. In Simple,
  draw both transitions as real filled, tapered ribbons so the complete path is visible.
  Use the documented square-root display scale to keep later stages legible, disclose that
  compression beside the graph, and keep exact counts plus record/cluster/case units in the
  labels. Never present those mixed-unit ribbons as mathematically conserved.
- In Simple, treat **Auto-cleared by AI**, optional **Closed by analyst policy**, and
  **Escalated** as the conserved split of opened cases. Split Escalated again into
  **Closed by human** and **Not analyst-closed**, with equal source/target thickness for
  every same-unit ribbon. Detailed intentionally retains Testing's direct Cases-to-outcome
  fan, including the overlapping human-closure view; its aligned evidence rail is the
  authoritative arithmetic.
- Every Simple stage label carries its exact count **and** a percentage; the count stays
  primary and the share is rendered quietly beside it. Simple uses exactly one share rule:
  each stage's share of the stage it came from (clusters of records ingested, cases of
  clusters, the conserved case split of cases opened, and human closure of escalated
  cases). That one rule governs **every surface Simple can render**. The flow band and the
  narrow-width evidence rail are alternative presentations of the same flow and are never
  on screen together, so the rail repeats the graph's parent-relative shares—including the
  em-dash baseline—rather than Detailed's funnel-top arithmetic. That denominator must be
  named wherever the share is announced (the accessible label and the hover card name it
  in words; a disclosure beside the graph states the rule for sighted readers), because
  two shares with different bases must never invite comparison. The first stage is the
  baseline and shows an em dash rather than a self-referential 100%. A zero, absent, or
  unmeasured denominator also renders an em dash and says why—never a fabricated 0%, and
  never a share carried over from another base. Detailed keeps its own published
  funnel-top ("of ingested") arithmetic in the evidence rail; do not restate Simple's rule
  there or Detailed's rule in Simple.
- A disclosure must describe the surface that is actually rendered at the reader's width.
  Gate a sentence about ribbons and display compression to the same container condition as
  the flow band, drop it when conservation fails and only the rail renders, and give the
  rail its own sentence whenever the rail is what shows. Copy that states one rule while
  the visible percentages follow another is a defect, not a wording preference; keep any
  always-rendered clause true on every surface it can be read against.
- Whether the flow band or the rail shows is decided by the **measured** labels against the
  **measured** container, never by a fixed breakpoint (Round 12 polish 3: a 656px column
  sat just over a 38rem cut-off and drew labels on top of the Escalated node). A drawn flow
  keeps every label clear of every other label and of every node marker, keeps a stretch of
  at least 32px of every case-flow ribbon that no label covers (a label right of its node,
  such as "Closed by analyst policy", hides the escalated ribbons as easily as one left of
  its node), and spreads labels that share a column instead of stacking them, clear of any
  ribbon crossing that column. Labels start on one line; the ones that collide switch
  to two lines (name over count and share, a column switching together, the right-hand
  resolution labels first); when that still collides, the rail replaces the graph. Before
  anything has measured, the container query stands in. The drawing is exactly as wide as
  its measured box, never letterboxed, so the HTML labels stay on their nodes. Measure
  layout sizes (`offsetWidth`, `offsetHeight`), never painted ones: Full screen measures
  while its dialog's opening animation still scales it to 95%, and a transform is not a
  resize, so a `getBoundingClientRect` reading stays 5% small after the animation ends.
- **Open cases** is current lifecycle state from the selected-window posture count. It is
  not equal to Escalated minus human closure, so keep it outside the conserved graph as a
  labelled, keyboard-operable queue action. If the bounded scan is truncated, display the
  count as a lower bound and retain the complete-active-case drill-through.
- When the backend emits an **Awaiting review / Candidate** cohort, keep it distinct
  from the mandatory lifecycle; it is not a parent of Cases opened. Simple names it as
  side evidence, while Detailed retains Testing's side-cohort branch.
- Keep Simple's direct labels and Detailed's evidence rail readable in both themes. Stage
  detail must be available to keyboard and pointer users, not hover-only. At narrow widths,
  use the evidence rail rather than crushing either desktop graph's labels—and carry that
  view's share rule and disclosure into the rail with it.
- Outcome activation opens the matching selected-window Cases filter. Earlier stages
  open the selected-window Cases context because raw alert and cluster records are not
  exposed through the case list.
- Counter coverage, the bounded case-store page, the bounded lineage sample, and any
  truncation remain visible. A chart must never imply that partial evidence is complete.
- In Simple only, a successful payload may replay one short left-to-right matte sweep
  clipped to its ribbons. Key it to `generated_at`, remove it under reduced motion, and
  use no gradient, blur, glow, autonomous five-second loop, or additional animation
  dependency. Detailed retains Testing's static presentation.

The implementation layers, public design-system exports, source-asset rules, and
machine-readable catalog contract are documented in the
[Console design system](design-system.md).

## Evidence-led analytics

Analytics surfaces distinguish measurements, evidence quality, and policy. Use the
shared `ComparisonMetric`/definition disclosure for a current value, comparable
baseline, direction, sample, and formula. A measured value may remain visible beside
an **Insufficient** state, but missing evidence renders as an em dash—never zero.
Loading, unavailable, collecting, insufficient, and not-applicable are different
operator states and must not be collapsed into one neutral card.

A trend of bucketed values (spend per day, cases per hour) is drawn as it is (Round 18,
`TrendArea`): a straight line between buckets (`linear`, never a smoothed curve that bulges
between days and shows values no bucket had), each bucket marked as a point when there are
14 or fewer, a Y axis sized to its widest label, and a tooltip that names the series
("Spend", never "Value").

A chart's slices are told apart by colour as well as by their legend (Round 18). Where a
semantic palette maps two categories to one token, a categorical chart gives them distinct
steps of the colour-blind-safe chart ramp instead, and a label keeps one colour across the
charts on a page: the Metrics disposition donut keeps True positive red, Suspicious orange
and False positive the blue-grey `info` (the Verdict mix donut beside it draws them the
same) and draws Benign, Duplicate and Undetermined as `chart-5`, `chart-4` and the dark
yellow `chart-7` (`DISPOSITION_DONUT_TOKEN`), where the verdict palette had given four of the
six two near-identical greys. A neutral grey is not used beside `info`: the two read as one
slice. Each such mixed set is its own group in `gate-cvd.mjs` (`CATEGORICAL_SETS`), measured
apart under normal vision and the three dichromacies in both themes, and the legend still
names every slice with its count and share.

Agent Effectiveness is aggregate-only and deliberately has no composite score.
Analyst agreement and correction share one graded-case quality domain; human review
turnaround is the independent second domain. A favorable headline requires both
domains plus evaluable, unbreached safety guardrails. Always expose the two complete
UTC windows, sample counts, comparable source×severity coverage, exclusions,
suppressed strata, and truncation. Do not show raw case/source identifiers or imply
causal model learning from an observed period-over-period change.

Cost execution tiers report what the ledger recorded, not what Settings requested.
Keep the fixed Standard/Flex/Batch/Unconfirmed buckets visible even when zero, include
Unconfirmed in coverage denominators, and never label a Standard row as a Flex
fallback unless a future ledger contract explicitly records that provenance.

## Explainable numbers

A number the Console derives (a score, a share, a median, a priority, an SLA reading, a
cost) can show its math (Round 16, SPEC A7): hover it for one line with the real numbers,
select it for the full arithmetic. The Explain kit renders it and computes nothing.

- **One contract.** A pure builder (`lib/explain/builders.ts`, and
  `soc/components/metrics-explain/builders.ts` for dashboard figures) turns the data the
  page already holds into one `Explanation`: the value as shown, the hover line, the
  formula, the inputs with where each came from, the arithmetic steps, the rounding, the
  provenance and the caveats. `lib/explain/explain.contract.json` pins the numbers on both
  ends, so the Console and the server cannot drift. Explanations carry our own numbers,
  ids and enums; every value, a rule name or an entity included, renders as a text node.
- **Hover line.** Pointer rest (300ms) or keyboard focus opens a hover card with the
  summary ("Risk 38.31 = (0.25 x 65.24 + 0.20 x 20 + ...) / 1.00. Click for inputs.") and,
  unless the summary already points at the panel like that one, "Select it for the full
  calculation." under it. The summary prints a division only when its printed numbers
  give the score; when the stored factors do not reproduce it, it says the score came
  "from the unrounded factors" and prints what the stored factors give. It meets WCAG
  1.4.13: Escape dismisses it, the pointer can move onto it, and it stays until the
  pointer or focus leaves (150ms grace). A touch never opens it, so a tap goes straight to
  the panel. The trigger is the number itself, with a dotted underline on hover,
  `cursor-help` and ", explain" in its accessible name.
- **Click panel.** A click, Enter, Space or a tap opens a popover, at most 28rem wide and
  scrolling inside the space it has, named by its title: the result as shown, the
  summary, the formula in mono, the inputs (name, value, source), the steps as a table
  (step, calculation, result), any detail the component adds, the rounding, the
  provenance and the caveats, then **Copy calculation** and an optional link to the
  records behind the number. Focus moves to the panel, so reading starts at its title;
  closing it returns focus to the trigger, and the hover line stays down until the
  pointer or focus leaves.
- **Copy calculation** copies the whole explanation as plain text (the summary without its
  pointer to the panel). The button reads "Copied" for 1.5 s and a status says
  "Calculation copied."; a failure shows "Could not copy." beside it.
- **Provenance is never guessed.** Each explanation says where its numbers came from:
  "Recorded when the number was computed" (success text), "Computed by the server for this
  reading" (neutral), "Reconstructed with today's settings" or "Not recorded" (warning
  text). A case scored before its risk inputs were recorded reads "not recorded" and lists
  its stored factors, never a re-derivation presented as the record; a decision whose
  thresholds were not recorded labels today's policy values as today's.
- **One rounding rule.** A score shows as an integer rounded half up
  (`lib/explain/rounding.ts`, the server's `round_half_up`), its band is the band of that
  integer, and the panel's Rounding line names the rule. The rounding is presentation
  only: `decide()` compares the unrounded score.
- **Where a trigger may sit.** Never inside another control. A queue row uses the
  mouse-only `row-hover` mode: no focusable content and no pointer to a panel, the row's
  accessible name carries the number, and the case header chip is the keyboard path. A
  KPI tile takes the explanation through its `explain` slot only when the tile is not a
  button and its numeral is not abbreviated; a tile that drills down shows the same panel
  inside its drill-down dialog instead, as a labelled, scrollable "How X is calculated"
  region. Lifecycle timings (time to acknowledge, resolve, dwell) hover with the median,
  p90 and mean; opening the panel reads the cases behind the figure once
  (`GET /api/metrics/explain`) for the rank arithmetic and a "Show all N" side sheet.
- **Off the entry path.** Import the kit from `@/design-system/explain`, never the
  `@/design-system` barrel, and only from lazy route chunks; `bundle-first-paint.test.ts`
  fails if it reaches the entry.

## Theme and appearance

**Times (Round 19).** Every instant goes through `@/lib/time` (import it from there; `@/lib/format`
re-exports only `formatTimestamp`), in one British order with the zone always printed, in
the value ("12 Dec 2026, 21:26 UTC", "2026-12-12 21:26:31 UTC+1") or in the column header a
clock cell sits under ("Time (UTC)"). The zone is the viewer's Appearance choice (local by
default): React code reads it through `useViewerZone()` or `useTimeFormat()`, and
`formatTimestamp` (a stored time to the minute, "12 Dec 2026, 21:26 UTC") reads it from
`<html data-viewer-zone>`, which the prefs provider stamps. A relative reading ("5m ago")
carries its full instant for a screen reader (`TimeText`), never in a native `title`; with
`detail` the shared tooltip shows it and the same instant in the other zone, on hover and
keyboard focus. Relative times use `formatRelative` (past and future: "5m ago", "in 3h");
`humanizeUntil` is only for a deadline, where a past one reads "expired" (an approval's
expiry). Never `toLocaleDateString`, `toLocaleTimeString`, `Intl.DateTimeFormat` or a
date's `toLocaleString` on a page: they drift with the browser locale and print no zone (the
guard counts them). A day offset in date math (`now-1d`, `now-1w`) moves by calendar days in
the zone, so Yesterday and Last week stay whole across a daylight saving change.
`@/lib/time` is **lazy only**: the entry path never imports it (the entry chunk budget), so an
entry module reaches a time through `@/lib/format`'s `formatTimestamp` re-export at most. A
page whose times follow the viewer's zone reads and writes the zone only through
`@/lib/time` and `soc/appearance.ts`; it never keeps a zone key or switch of its own.

**Appearance choices (Round 19, D24).** Settings, Account, Appearance holds the viewer's
personal presentation choices beside Theme and Reduce transparency: **Table density**
(Default, or Compact, which steps every `DataTable` one rung tighter; the Case Manager
queue, the Logs table and the audit log are not `DataTable`s and keep their spacing until
their owners adopt `useTableDensity()`, so their copy never names them) and **Time zone**
(Local, the device zone named with its offset, or UTC). Both live in `UserPrefs.misc`
(`table_density`, `time_zone`; absent means the default), apply at once, follow the user
across devices, and are read only through `soc/appearance.ts`, so an unknown stored value
reads as the default. Round 19 adds no colour themes.

**Bars.** A bar in a `BarList` is a solid fill on the muted track (the first chart colour,
or the row's semantic colour), never the old primary-to-accent gradient, which faded every
bar's end and weakened the length reading.

System, Light, and Dark are the three supported modes. Signed-in appearance entry points
use `PrefsProvider.setThemeMode`; the pre-auth Login delegates directly to the same
underlying `ThemeProvider.setTheme` persistence path because user preferences are not
available yet. First paint, the persisted choice, and every visible selection must
agree. Test every changed surface in both themes; hard-coded light-only dropdowns,
popovers, tooltips, and native-looking menu surfaces are defects.

The semantic SOC palette is system-owned. Severity, status, verdict, and risk fills
must remain coupled to their measured on-fill foreground and standalone-text tokens;
Branding cannot override only one member of that axis. Legacy semantic keys are ignored
compatibly. Small copy on a 10% semantic wash uses the corresponding `*-text` token,
while the base token remains available for icons, borders, charts, and sufficiently
large non-text marks. The contrast gate must test those text tokens on the actual
card-plus-wash composition in both themes, not merely against pure white or black.

Organisation accent overrides are theme-independent fills. Always derive the higher-
contrast black/white `--primary-foreground` from the effective accent and apply that
same pair in Light and Dark. Reapplying or discarding Branding clears the complete
writable inline-token set first so an older override cannot leak into the next preview.
Persist display-font choices as their stable allow-listed key; expand the key to the
self-hosted stack only when writing CSS. Normalise legacy hex primary/ring/secondary
accent tokens to the HSL triplets expected by `hsl(var(--token))` consumers.

## Release identity and supervised updates

The version badge remains the always-visible release identity. For a built-in
super-administrator with the dedicated update permission, place one compact update
control immediately beside it only when the backend reports a newer Stable candidate
and a supported supervisor capability. Do not replace the badge, add a persistent
banner, infer installability from SemVer alone, or expose a Testing observation as an
installable release.

Below the desktop breakpoint (and on a desktop bar narrower than 40rem), the top bar
still shows that release badge and any candidate, active, or failed update action
directly; a desktop bar also keeps its notification bell. Group secondary utilities
(appearance, health detail, account links, source-only observations, non-actionable
update setup or receipts, and on a phone notifications) in one labelled, non-menu Sheet. The
Sheet must use normal buttons and sections rather than ARIA menu roles, provide 44px
touch targets, close on Escape, and return focus to its trigger. Do not let shell
chrome create document-wide horizontal scrolling at 320px, 390px, or 600px.

The control must begin with server-bound preflight, then open the shared confirmation
dialog with the exact target, components, backup, rollback guarantee, warnings, and
blocking checks. A known unsaved draft withholds Start and directs the operator to
save or discard it. Cancellation returns focus to its trigger. Announce availability
once through a polite live region, never by repeated toast.

After confirmation, show one durable global progress surface with named stages,
bounded progress, the expected reconnect, automatic rollback state, actionable error,
and receipt. Reloading or navigating back must resume the host-side active job; the
browser must never pretend a disconnected request failed if the supervisor may still
be working. Cancel is offered only before switching starts. Manual rollback is offered
only when the supervisor reports a retained rollbackable snapshot.

Following a successful job, activation repeats the no-store release manifest,
backend identity/readiness, and entry-document checks before preserving the hash route
across a full-page navigation. If automatic activation cannot finish, keep an explicit
**Open updated Console** fallback visible. Background discovery failures stay quiet;
explicit failures use one actionable error surface and leave the current document
interactive. Never expose browser-editable image names, release URLs, commands, host
paths, registry/deployment credentials, migration instructions, or Compose fragments.

## Identity surfaces

The sign-in page is one opaque slab on an isolated identity canvas. Round 17 restored the
Round 15 design at the operator's ask (Round 16 SPEC D9 had replaced it with a column on
Console tokens) and kept every Round 16 behaviour: the fixed failure sentences, the inline
field errors, the step transition, Remember me without a duration, the 44px phone targets
and the three-button appearance group. The form is the page. Do not add a marketing hero,
split context pane, assurance rail, trust-path diagram, decorative illustration, fake
telemetry or repeated security claims.

- **Canvas.** `.login-auth-canvas` holds a fixed, login-scoped palette that is
  independent of Console branding: light canvas, slab and muted tile `#fbfbf8`, `#fff` and
  `#f5f4ef`; dark `#1a1a1e`, `#101013` and `#27272b`. The block re-points the Console
  tokens (`--canvas`, `--background`, `--foreground`, `--muted-foreground`, `--border`,
  `--input`, `--ring` and the rest), so every shared primitive on the page follows it;
  `--primary` stays the organization accent (the mark, the setup buttons). The canvas
  clips the drifting tiles (`overflow: clip`, `hidden` where `clip` is unknown), so they
  never add a scroll range. Its text, field edges and ring are measured by the contrast
  gate's sign-in pairs with the block laid over each theme (text 4.5:1 on the slab and on
  the canvas; `--input` and `--ring` 3:1 on both), and the translucent field edge
  (`--login-input-border` over the field fill, 3:1) by `gate-login-accents`. Increased
  contrast (`prefers-contrast: more`) strengthens every neutral of the block, measured in
  `foundations.test.ts`.
- **Slab.** One borderless slab with no radius or elevation: 480px wide with a 384px
  content measure, at least 492px tall, 48px top and side and 96px bottom insets from the
  small breakpoint up. It is centred across the viewport, and its top sits where a centred
  492px slab would (`max(3rem, 50dvh - 15.375rem)`), so a step change or an error grows it
  downward and never moves the field being retyped. Below the small breakpoint it fills
  the screen with 32px side insets, the form starting at `max(4rem, 12dvh)`, in the
  ordinary document scroll (no nested scroller). Every mode (sign-in, setup, the code step,
  MFA enrollment, forced password change) uses the same slab; taller modes grow. The
  section aligns its items to the start, so the frame that holds the backdrop is exactly
  as tall as the slab and never stretches past it.
- **Backdrop.** `LoginAuthBackdrop`, its own chunk, loaded with the startup probes (the
  first paint waits for it, so it never pops in; a chunk that cannot load leaves the slab
  without tiles). Four explicit 0.5px guides align to the slab edges. Exactly four neutral
  240px tiles reveal sparsely, dwell, move on a 1,800ms ease-in-out transition and fade
  before their next randomized cycle; top and bottom use two horizontal endpoints, left
  and right a two-by-two outer lattice. Only the top and bottom tiles may leave an
  occasional warm directional trail (gold, amber, orange, vermilion or red) that retracts
  when the move settles. The layer is pointer-inert, `aria-hidden`, below the opaque slab,
  and not drawn at all below the small breakpoint (phones get the full-screen slab and no
  backdrop). Under `prefers-reduced-motion: reduce` no timer runs and the tiles are
  removed; the guides stay as a still grid. The cycle stops on its own after 30 seconds
  (`LOGIN_AMBIENT_CADENCE.runMs`): the tiles fade out where they are and the still grid
  remains. Motion that starts by itself and lasts more than five seconds needs a way to
  pause or stop it (WCAG 2.2.2, Pause, Stop, Hide); a page whose only content is a sign-in
  form has no place for a pause control, so the motion ends instead, well before most
  people finish signing in. A theme change snaps the tile palette, the fields and the
  appearance buttons over two frames instead of cross-fading them through grey. Do not
  replace it with a gradient, glow, blurred blob or perpetual CSS drift.
- **Hierarchy.** The organization logo, 56px tall at its own width up to 192px
  (`object-contain`, left aligned, never squeezed into a square), or the built-in shield
  (48px, `text-primary`), 24px above the heading. The page's one `h1` (`text-display`) is
  "Sign in to {organization}"; "Welcome back" appears only when this device remembers a
  username, and not after **Change account**, when someone is choosing another account;
  an operator `login_headline` replaces either and never stacks above a second `h1`. A
  hyphenated word in the heading ("two-factor") never breaks after its hyphen. A description appears only when it carries information: the operator's
  `login_body` or `login_subtitle` on the identity step, and the instructions of the
  other modes. The password step has none, because the identity row above the field
  already names the account. The hierarchy is left aligned inside the centred slab.
- **Fields and actions.** Labels above fields; inputs 48px (`.login-auth-control`: the
  measured edge, a stronger edge and a soft halo on focus), 16px text on phones (no
  browser focus zoom) and 14px from the small breakpoint up. **Continue**, **Sign in** and
  **Verify and continue** are the shine button (see *Identity accents*), full width and
  48px; the setup and forced-change submits are the ordinary primary `Button` at the same
  size. Credential fields keep password-manager `autocomplete` and paste. Every phone
  target is at least 44px tall: the text links (`min-h-11`, natural height from the small
  breakpoint up), **Back** and the demo **Use these** (44px, 32px from the small breakpoint up,
  with `-mr-2` so their text ends on the content edge), the appearance buttons (44px, 28px
  from the small breakpoint up) and the password reveal toggle. **Continue**, **Sign in**,
  "Verify and continue" and "Set password & continue" stay enabled while their field is
  empty and explain an empty submit under the field ("Enter your username.", "Enter your
  password.", "Enter the 6-digit code.", "Enter a recovery code.", "Enter a new
  password."): a disabled button explains nothing. **Verify and continue** sends only a
  whole code: fewer digits than the code has read "Enter the 6-digit code." (the length is
  the `mfa.digits` setting the sign-in challenge reports as `mfa_digits`), and a recovery code
  that is not eight hexadecimal characters once case, spaces and dashes are set aside
  reads "Enter a recovery code in the form XXXX-XXXX.", so a code that cannot be right
  spends none of the pending sign-in's five attempts. The first-admin form and the mandated
  setup keep their submit disabled until the policy hint or the saved-codes box is met.
  Rows sit on one 16px rhythm in every mode.
- **Identity first.** The identity step holds the username and **Continue**, which is
  always rendered. The password step repeats the identity as a quiet row with **Back** (or
  "Use a different account" for a remembered device), the password with its reveal
  toggle, a "Forgot password?" disclosure that says to ask an administrator, the Remember
  me row, and **Sign in**. A hidden `autocomplete="username"` field stays in the password
  form.
- **Single sign-on.** When providers exist, an "or" divider follows the identity form,
  then one full-width outline button per provider, at least 48px tall, with its mark and
  visible text "Sign in with {name}"; a long name wraps. The name is the provider's
  display name or, when none is set, "Google" or "Microsoft" by its type. When single
  sign-on is offered, the Remember me row also sits under Continue.
- **Remember me.** When it can be ticked, the row is the label "Remember me" alone, with
  no duration and no accessible description (Round 16 D6). The warning dialog the first
  tick opens ("Stay signed in on this device?") is the disclosure and states no duration.
  When an administrator turned it off, or the connection is not secure, the row stays
  visible and disabled with its one-line reason.
- **Errors.** A field error renders under its field: `text-critical-text` with a 16px
  alert icon, `id="login-error"`, `role="alert"`, the field `aria-invalid` and described
  by it. Page errors that belong to no field (a single sign-on callback failure, an
  expired enrollment, a spent code step) keep the top alert. A single sign-on error is a
  backend code mapped to a fixed sentence; the page never renders a query-string value
  (B25). A refused sign-in, code or password change shows a fixed sentence ("The username
  or password is not correct.", "That code is not correct. Try again.", "Could not reach
  the server. Try again.", "Too many attempts. Wait a few minutes, then try again.",
  "Sign in failed. Try again.", "Could not create the admin account.", "Could not change
  the password."); the page never renders the server's raw text, except a 400 password
  rule on the first-admin step. A refused request puts focus back in the field to fix.
- **Appearance.** One `role="group"` named "Appearance" in the top-right corner, above the
  slab: three round icon buttons, "Use system theme", "Light theme" and "Dark theme", each
  with `aria-pressed`. The first is named "Use the organization default theme" while
  Branding sets a light or dark default. The pressed one is an inverted fill, and under
  forced colours the system highlight. It delegates to `ThemeProvider.setTheme`. (The
  Round 15 Light/Dark pill is not restored.)
- **The code step.** See *One-time code entry* below. Its heading is "Enter your code"
  ("Enter a recovery code" in the recovery mode) and its description "Open your
  authenticator app and enter the 6-digit code for {organization}." (the code length the
  sign-in challenge reports). Under the code entry and **Verify and continue** sit one muted
  line, "Can't use your app?" with **Use a
  recovery code instead** (and back), a thin rule, and "Signing in as {username}" with
  **Change account**, which discards the pending token and returns to the username step
  with the name selected. An authenticator code cannot be sent again, so the step never
  offers "resend". The step is its own chunk (`CodeStep`), whose load starts with the
  sign-in request, so a two-factor account never waits for the answer and then for the
  chunk; a chunk that cannot load leaves a reload line and **Back to sign in**. A code
  step that ends in a forced password change shows **Set a new password**, never the
  Console.
- **Mandated two-factor setup.** The heading takes focus programmatically and draws no
  focus box (`[outline:none]`). The QR code sits centred above the steps, the secret
  wraps, and the confirm step uses the one-time code entry with a full-width 48px **Verify
  and sign in**; a complete code is checked on its own only once "I have saved my recovery
  codes" is ticked. A refused code shows under the entry, never in the card's alert above
  the QR code. "Back to sign in" is left aligned.
- **Motion.** The slab enters once (opacity and an 8px rise, 280ms), the incoming form of
  a step change slides 12px (200ms), a field error fades in (150ms) and the spinners
  reveal after 300ms; each keyframe animates only `opacity` and `transform`, fills
  `backwards` and exists only under `prefers-reduced-motion: no-preference`. The tiles move
  by transitions under the backdrop's own timers, only where motion is allowed and the
  screen is at least 640px wide. `login-motion-guard.test.ts` holds `theme.css` to this.
- **Loading.** The page waits for the setup status, the single sign-on providers, the
  branding, the Remember me chunk and the backdrop chunk before it paints the form.
  Meanwhile the final shell is in place: the canvas, the appearance group and the empty
  slab, with a small `LoadingGlyph` that reveals only after 300ms. On a cold load the page
  waits for ThemeProvider's own branding fetch instead of sending a second one; after a
  sign-out, or when that fetch is older than 30 seconds, it fetches again.
- **Hand-off.** The boot and hand-off spinner (`CenterSpinner`) paints the identity
  canvas (`#fbfbf8` light, `#1a1a1e` dark) at once and reveals only its spinner after
  300ms, so a boot that ends on the sign-in page never changes colour, and a fast sign-in
  goes from the form to the Console without a spinner flash. The one colour change is the
  hand-off itself, from the identity canvas to the Console canvas. What's new appears only
  inside the Console, after the hand-off.
- **Footer.** The support link (it says it opens a new tab), operator notes and
  `footer_text` as one muted 12px line under the form, all plain text. Seeded demo
  credentials label the username and password under the form; their **Use these** action fills
  the form and moves to the password step, and never submits it.

Legacy `split`, `centered` and `full` branding values remain readable and round-trip for
configuration compatibility, and so does `login_illustration`; all render the same slab
and no illustration is drawn. The Branding editor preview mirrors this slab, a still frame
of the tiles and the appearance group.

### One-time code entry

`OtpCodeInput` (`webui/src/soc/components/auth/`) is the one way the Console takes an
authenticator code: the sign-in code step, the mandated setup at sign-in, the MFA setup
card in Settings and the fresh sign-in dialog (`ReauthDialog`) of an account with
two-factor. It follows the GOV.UK Design System guidance for security codes and the
WAI input-purpose guidance:

- **One field.** One native text input carries the label (visible, or screen-reader only
  where the heading says it), the hint (`aria-describedby`), the error and every autofill
  path: `autocomplete="one-time-code"`, `inputMode="numeric"`, `pattern="[0-9]*"`,
  `maxLength` of the code length. Never six separate inputs.
- **Drawn as boxes.** Under the transparent field, two joined groups of boxes (three and
  three for a six-digit code, four and three for seven, four and four for eight) with a
  small square between them, 56px tall, on Console
  tokens only (`border-input`, `bg-background`, `text-foreground`, `ring-ring`). The box
  for the next digit carries a caret and the focus ring while the field has focus,
  including focus that arrives with the step (`autoFocus`), and never sits past the
  digits there are, so after a refused code it is the first box again. The caret blinks
  five times after it moves, then holds steady (WCAG 2.2.2), and only under no-preference
  motion. The boxes are `aria-hidden`. Under forced colours the boxes give way to the
  field itself, a plain bordered field in system colours with its own digits and caret,
  because the boxes' fills and the small square are dropped there and typed digits would
  land on top of them.
- **Input.** Digits only; a pasted or autofilled code with spaces or a dash fills every
  box (the paste is read and normalised, never blocked).
- **Checked once.** A complete code is handed over once; the same code is not sent again
  until the field holds fewer digits. **Verify** stays for a recovery code and as a
  fallback.
- **Errors.** The boxes take the critical colour, the sentence shows under them in a
  `role="alert"` region the field is described by, the code clears for the next try, and
  the focus returns to the field unless the person moved it elsewhere.
- **Busy.** While a code is checked the field is read only and `aria-busy`, so focus never
  drops to the page; `disabled` is the native state.
- **Length.** Six by default, up to 8 (`mfa.digits`): the sign-in code step draws as many
  boxes as the sign-in challenge's `mfa_digits`, the fresh sign-in dialog as many as the
  signed-in account's `mfa_digits`, and the MFA setup card as many as the enrollment URI's
  `digits`.

The fresh sign-in dialog (`ReauthDialog`) asks for the code only when the account has
two-factor sign-in (the session says so, or the server answers `reason: code_required`),
because the server then checks it under the sign-in rules. Its code field is its own
chunk (`ReauthCode`), so the entry carries only the dialog. A refused code shows a fixed
sentence under the boxes ("That code is not correct. Try again."), and the lock a fixed
sentence above the actions.

### Identity accents

The identity canvas, and only the identity canvas, carries one expressive control:
`ShineButton`, the primary CTA (`webui/src/soc/components/auth/ShineButton.tsx`). It is
styled entirely by `.login-auth-canvas`-scoped CSS in `theme.css` and animates with CSS
transitions and one keyframe; no animation library. Used off the canvas it degrades to a
plain, legible button. It is a deliberate exception to the surface grammar, not a licence
to reintroduce decoration elsewhere: no Console page may adopt it. (The Round 15
appearance pill, the second accent then, stays retired; the corner keeps the three-button
appearance group.) Round 16 (SPEC D9) retired this control and its gate as subject
removal; Round 17 restored both together, so the gate never lapsed while the control
shipped.

The exception holds only while these rules do:

- **Colour is measured, never eyeballed.** The button paints text on a raw gradient, so
  the token contrast gate cannot see it. `webui/scripts/gate-login-accents.mjs` (step 6 of
  `npm run gates`, and `design-gates.test.ts`) re-derives the worst case from `theme.css`,
  compositing each face stop with the sweep at its peak keyframe opacity and the overlay
  tint at its declared per-theme opacity, and measuring against both label stops. Every
  composite clears 4.5:1. The same gate measures the canvas's translucent field edge over
  its fill at 3:1, at rest and under increased contrast.
- **Decoration never reaches the measured surface.** The halo renders outside an opaque
  face (`z-index` 0 below 1, checked by the gate), and the button paints no background of
  its own.
- **The focus ring is drawn on the opaque face, never on the button**, with a 2px slab
  offset, because an outer box-shadow on the button would sit underneath the halo.
- **Disabled and busy are different states.** Busy keeps the identity and lets the
  spinner carry the state (`[data-busy]` is excluded from the inert treatment).
- **Every fallback is explicit.** The sweep runs once per hover or focus, only under
  `prefers-reduced-motion: no-preference`; translucent and blurred layers, the tint
  included, are dropped under `prefers-reduced-transparency: reduce`; under
  `forced-colors: active` the button returns to the system palette and the
  gradient-clipped label is un-clipped. Those fallbacks carry `!important` deliberately.
- **The accessible name is the label alone.** The sweep is `aria-hidden`, the halo is a
  pseudo-element, and an icon renders outside the clipped label span.

## Forms, Settings, and dangerous actions

Settings is one responsive configuration workspace, not a collection of unrelated
admin cards:

- On desktop, use one searchable, registry-derived, grouped section rail beside the
  active editor. Below the desktop breakpoint, replace that long rail with one compact
  contextual trigger and a searchable Sheet chooser; do not stack the full inventory
  above the form.
- **Grouped panels** (Round 14, operator choice C9 option A). The active renderer is one
  `SettingsSection` (`pages/settings/primitives.tsx`): its `h2` is the section's title
  from `settings-sections-meta.ts`, with a help tip beside it (the explanation, never a
  description line), "Ask about this" and the section's actions (Refresh as a
  `RefreshButton`, Add user) on the same row, and nothing else above the settings. A
  form section is capped at 44rem (704px) so a switch sits within reach of its label;
  a table section (Users, Roles, Sessions, Admin sessions, Enrichment providers) takes
  the full width. In a full-width section a labelled control row (`switch`, `select`, an
  inline `field`, `control`, `status`, `action`) still spans the panel, its hairline and
  hover included, but caps its content at a form row's content width
  (`SETTINGS_ROW_CONTENT_MAX_WIDTH`: 42rem, 41.5rem from 1280px, which is 44rem less the
  row inset), so its control sits as near its label as in a form section. A `block` row
  of form-like content (fields and a button, a callout between two switches) takes the
  same cap with `width="form"`, so a group keeps one right edge; tables, lists, `bleed`,
  `link` and `wide` rows keep the full width. In a form section the cap changes nothing.
  The Settings shell hands the section its "Ask about this" topic and unsaved state
  through `SettingsSectionContext`.
- Related settings form a `SettingsGroup`: its title (15px semibold) and an optional
  one-line caption sit above one tinted panel, on the rows' inset (16px, 20px from
  1280px), with an optional trailing action; 40px between groups. The panel holds
  `SettingRow`s divided by hairlines and never another card.
- A `SettingRow` is a label (14px medium) and at most one line of help (13px muted, at
  most 42rem) with its control on the row's end: `switch`, `select`, `field` (any
  `Field`-based control: `NumPref`, `NumberField`, `TextPref`, `SecretInput`; the row
  provides its row renderer, `inlineFieldLayout` (or `wideFieldLayout` for a `wide` row),
  through `FieldLayoutContext`, every control in a group
  sharing one right edge in a 16rem column), `status` (a `StatusDot` and an optional
  action), `action` or `link` (a row that opens another page: an `<a href>` with its
  value and a chevron, "Connected sources · 5 of 5 enabled"; a plain click goes through
  the router, so the unsaved-changes confirmation is asked before Settings is left). A
  wide control (a text area, a tag list, a segmented choice) is a `field` row with
  `wide`: the same 14px medium label and 13px help line, then the control at full width
  under them, at every width; identifiers (field paths, evidence fields) are `mono`,
  13px mono, with
  the placeholder "Add a field". Below 640px every field stacks under its label, so a
  field never draws over its label on a phone; switches stay on the row's end.
- Numbers use `NumberField` (through `NumPref` in Settings) at 8rem with the unit inside
  ("h", "s", "min"), wider only when a long unit and the steppers need the room; a
  reading such as "(24 hours)" goes in the help line. A preference's `step` sets how far
  the arrows and steppers move and never snaps a typed or stored value (0.72 with a step
  of 0.05 stays 0.72); steppers show for values of up to four digits only. An emptied
  preference field restores its current value and saves nothing, and a field that is
  only tabbed through saves nothing.
- Dirty state: the Settings rail shows a dot on the section, and Save and Discard live
  in one sticky, opaque hairline action bar (`StickySaveBar width="form"` under a form
  section), with 72px of room under the last row so the bar never covers a control.
  Nothing in the section header says "Modified". Never introduce a second
  section-local preference save path. A sticky save bar registers the toast clearance
  (`soc/hooks/useToastClearance.ts`) while it shows, so toasts stack above it and never cover
  its buttons: every `StickySaveBar` does, and so does the source page's Configuration bar
  (Round 21, ruling I34).
- **Connector field help** (Round 21, KGD-D4). A connector field never has a (?) help popover.
  Its help line stays under the field; a `help_link` is an inline **Learn more** link under that
  line (a new tab, with "opens in a new tab" for screen readers), and a `help_code` is a closed
  **Show an example** disclosure with **Copy** after it. A field with a ready key guide shows
  **Where do I find this?** in the example's place. A field with a guide or an example spans
  the Connection grid and stops at 46rem. Nothing sits beside a label or a switch. The key guide's rules are in the design system's Key guides
  section.
- `SectionTitle`, `SectionShell`, `SettingsCard` and in-section anchor rails are the
  pre-Round-14 grammar, kept only until every section has moved; a new section never
  uses them.
- A dirty preference or write-only-secret draft must not disappear silently. Protect
  reload/tab close and pause Console-driven cross-page navigation before changing
  React state or the hash; use the shared accessible confirmation dialog rather than
  `window.confirm`. Section and anchor jumps inside Settings preserve the same draft
  and do not prompt.

The responsive shell is presentation only. Preserve `#/settings?s=<id>&a=<anchor>`
deep links, registry/RBAC visibility, schema and API fields, write-only secret drafts,
and partial-update/dirty semantics when changing it. Search may expose matching
in-section anchors, but it must not reveal a section the current role cannot access.

Secrets remain write-only. Destructive or externally consequential actions require a
clear label, scoped confirmation, permission gate, and audited backend operation. Never
place deterministic case decisions behind an LLM-generated button.

## Guided tours

Round 21 (TOUR) adds short guided tours (`webui/src/soc/tours/**`). A tour is data: seven
definitions in `tours/defs/`, each step naming one anchor, its copy and the variants a grant,
Demo mode or a phone picks. The engine is a Console module, never a design-system export.

- **Non-modal, never a Radix layer.** A step is a portalled `role="dialog"` panel with no
  `aria-modal` and no `data-state`, carrying `data-tour-step`. The page's modal checks
  (`blockingDialogOpen`, the chat composer's `anyLayerOpen`, hover cards'
  `[role="dialog"][data-state="open"]`) read no dialog while it shows, so Escape in the
  composer, the rail flyout and hover cards keep working; What's new waits for it. On a case,
  Alt+1 to Alt+6 and `]` act on the case with focus in the step (TOUR-D25); any other key typed
  in a step belongs to the step, so a page's own key handler returns for a target inside
  `[data-tour-step]` (Case Manager's `/`, `?`, `[`, J and K do).
- **Anatomy.** Desktop: a card (z-42) beside a 2px spotlight ring (z-41) on the target, the
  card holding the tour title and the progress line ("{tour} · Step {n} of {total}"), the step
  title (which takes focus), one or two sentences, Back, Next or Done, and **Close the tour**.
  Phones: a bottom sheet, the target scrolled into view above it, docked under the top bar
  instead when the target sits where the sheet would. The desktop card never covers the top
  bar for a target below it (WCAG 2.4.11); card and ring are placed with a transform, so a
  target that appears late moves neither as a layout shift. Nothing moves under reduced
  motion; forced colours draw the ring as a system colour outline.
- **Anchors.** An anchor id is `<area>.<name>`. A shell anchor is an alias of a literal the
  shell already renders (`tours/anchors.ts`), so the entry gains no attribute. A page anchor is
  `data-tour="<area>.<name>"`, set in a lazy page chunk only where a step names it (S19), and an
  anchor on a `Panel` resolves to its title row (the panel itself is what scrolls into view).
  A tour's first step resolves at once, on an element drawn on the page's first render (W10);
  the four second wait starts once the routed page has drawn, an optional step gives up after
  one and a half seconds once nothing on the page is loading, and a required step shown as
  missing is placed as soon as its anchor appears. A step reached without a focus move (a case
  the person opened, a modal that closed) is announced in a polite live region.
- **Copy.** Section 9 of the TOUR SPEC, guarded by `tour-copy.guard.test.ts`: sentence case,
  British spelling, no dash, "Demo mode", no figure except key names, 06:00 (with its zone) and
  24 hours, log rows are records, never "the AI closes" a case, and the RBS-D24 guidance
  sentence word for word. Every Console label a step quotes is listed in
  `tours/__tests__/tour-labels.ts` with the file that draws it.
- **One offer.** A new account is offered the Console tour once, at most three times and once
  per browser tab, never in a tab where What's new opened, never on Chat; **Don't show again** needs no
  confirmation, and the Help Center says where the switch is (W13).
- **Entry points.** One control, `TourStart` (help tip footer, menu item, link, button), labels
  itself by the tour's state, renders nothing when the viewer cannot take the tour, and passes
  itself as the invoker so focus returns to it (in a help tip, the tip's trigger, since the
  button goes with the tip).
- **Review checklist.** A page change that moves an anchor or renames a quoted label updates the
  definition and `tour-labels.ts` in the same change; the anchor contract
  (`tour-anchors.contract.test.ts`) and the copy guard fail otherwise.

## Guided setup workflows

The first-run setup workspace is the reference pattern for a short, stateful guided
workflow. It uses one wide, height-bounded shell rather than a marketing card: a
compact product header, a desktop progress rail, a compact progress strip below the
desktop breakpoint, one scrollable content region, and one sticky footer aligned to
the content column. Long manifest-driven editors consume the available width and
scroll inside that frame.

- Keep the sequence short and job-named. The current setup contract is **Workspace →
  Data sources → AI runtime → Review & launch**.
- Focus the new stage heading after every transition, expose `aria-current="step"`,
  announce progress, provide a skip link, and keep exactly one `h1` in the active
  stage.
- Derive progress status from actual readiness, not from which stages were visited.
  A review must distinguish **Ready**, **Needs attention**, and **Optional** and may
  allow a deliberately limited launch when it says what is unavailable.
- Route Back, Continue, progress links, Close, and Launch through one guarded
  transition. Save write-only credential drafts before leaving their stage; keep the
  operator in place on failure. Confirm before abandoning an open editor draft.
- A first-run terminal action names the product outcome (**Launch Agentic SOC**).
  The same flow used as a Settings re-run uses **Apply changes** and offers Close;
  it does not imply a destructive reset.
- Fail closed when authoritative setup state is unknown. Show a shaped error with
  Retry instead of rendering an operational surface on an assumed default.
- Present the default automation posture as an explanation, not a ceremonial switch.
  Detailed tuning belongs in Settings, and deterministic close/escalate authority is
  never altered by setup copy or controls.

## Accessibility and verification

- Keyboard focus is always visible; use the shared focus ring.
- The highlighted row of a menu, a select list and the command palette (keyboard or
  pointer, Radix `data-highlighted` or cmdk `data-selected="true"`) keeps the `bg-accent`
  wash and adds a 2px leading rule in `--ring` (Round 18: the `.menu-highlight` class in
  `theme.css`, applied through `menuHighlight` in `lib/ui-recipes.ts` by the `DropdownMenu`,
  `Select` and `Command` items and the `menuItem` recipe). The wash alone
  is 1.27:1 against the popover in light and 1.09:1 in dark, which likely fails WCAG 1.4.11
  focus indicator contrast; the rule measures at least 3:1 against both colours it touches
  (`--ring` on `--accent` and on `--popover`, bar 7 of `gate-contrast.mjs`: 3.72:1 and
  4.74:1 in light, 6.52:1 and 7.14:1 in dark). The rule is a border on the row's
  `::before`, drawn only while the row is highlighted, so forced colours keep it and a
  resting row draws nothing. A hand-built list with its own highlight uses the recipe too.
- Icon-only controls have an accessible name and a target of at least 24×24 CSS pixels.
  So does a selection checkbox, whose box stays 16px (Round 18): in a `DataTable` the whole
  leading cell toggles its row and the header cell selects every selectable row (never the
  row's own click; keyboard users still reach the checkbox itself); a checkbox outside a
  table gets an invisible `::before` 6px around its 14px padding box (`before:-inset-1.5`,
  26px; a 4px inset measures only 22px), as the Case Manager row and "Select all visible
  cases" checkboxes do.
- Radix primitives provide menu, dialog, radio, tabs, tooltip, and focus behavior.
- Render source/log/user text as plain text. Truncation has an accessible full-value
  path (hover/focus detail, title, or expanded view).
- An operationally load-bearing caveat—a filter that never ran, a volatile buffer, a
  result that is not what the controls asked for—is visible text or an accessible string.
  A `title` on a non-focusable element is a mouse-only affordance and never the sole
  carrier of such a caveat.
- Maintain WCAG AA token contrast in both themes and never disable paste. A measured
  `*-text` token has no headroom left: do not dim it with an `opacity-*` modifier on the
  wash it was tuned for—use the token as rendered, or pick a different token.
- Honour reduced motion, reduced transparency, and increased contrast as described in
  **Foundations**; the increased-contrast border and secondary-text values are measured
  in both themes by the foundations test, alongside the design gates.

Before handoff, run typecheck, lint, design gates, focused tests, the complete Console
suite, and the production build. Use the in-app browser to inspect both themes, a narrow
viewport, hover/focus behavior, lazy-route loading, and console errors. Update this
standard when a deliberate shared pattern changes; do not let implementation and the
document drift. Stable promotion additionally requires the complete
[release-candidate browser acceptance matrix](testing.md#release-candidate-browser-acceptance)
against the exact built candidate.
