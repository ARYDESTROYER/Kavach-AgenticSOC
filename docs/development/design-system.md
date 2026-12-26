---
title: Console design system
description: Canonical tokens, primitives, feedback states, source marks, and machine-readable contracts for the Agentic SOC Console.
---

# Console design system

Agentic SOC keeps visual decisions in a small set of explicit layers. Pages compose
these layers; they do not invent another palette, loader, source icon, control shape,
or motion language.

| Layer | Owns | Location |
|---|---|---|
| Theme | Semantic CSS variables, Light/Dark values, material, motion and reduced-motion / reduced-transparency / increased-contrast rules | `webui/src/styles/theme.css` |
| Primitives | Accessible shadcn-style wrappers over Radix | `webui/src/ui/` |
| Cross-cutting system | Loading feedback, the Console material, the panel and list grammar (Round 14), source identities, stable catalog exports | `webui/src/design-system/` |
| SOC components | Tables, case badges, charts, page anatomy, editors, RBAC guards | `webui/src/soc/components/` |
| Product surfaces | Routed operator workflows | `webui/src/soc/pages/` |

Read the [Console UI standard](ui-standard.md) for the visual and interaction
contract. This page describes where shared implementation belongs.

Some Console modules build on these layers without being part of them. The guided tour
engine (`webui/src/soc/tours/`, Round 21) is one: it composes the primitives and tokens into
its card, sheet and spotlight, but it is not exported from `@/design-system` and is not in
`DESIGN_SYSTEM_CATALOG`. Its rules are in the UI standard's Guided tours section.

## Public design-system boundary

Import cross-cutting contracts from `@/design-system`:

```tsx
import { LoadingState, Panel, SourceMark } from '@/design-system';
```

The public barrel currently exposes:

- `LoadingState`, `LoadingGlyph`, `LoadingShape`, the `LoadingPresence` type, and the
  non-blocking `LoadingBar`;
- the page grammar added in Round 14 (see [Page anatomy](ui-standard.md#page-anatomy)
  and [Tables, filters and lists](ui-standard.md#tables-filters-and-lists)):
  - `Panel`, one module on the tinted borderless panel (14px corner, no border, no
    resting shadow) with its title row: a 14px semibold heading (`level` 2 or 3), an
    optional muted `count` and `caption`, and an `aside` or `actions` on the right;
    `as="section"` makes it a region named by that heading, and `padding="none"` lets a
    table or list bleed to the panel edge while the title keeps the panel inset;
  - `SectionTitle`, the 15px semibold sentence-case title for a module or group that
    sits on the canvas above its panel;
  - `PANEL_PADDING`, `PANEL_PADDING_X` and `PANEL_GAP`, the one value for panel padding
    and the gutter between panels (16px, 20px from 1280px, 24px from 1920px), for a
    page that lays out its own grid of panels (the Cyber Defence Center);
  - `ListRow` and `ListRows`, a list of records that are not a table, divided by
    hairlines and never boxed, each row opened from one control named by its title;
  - `RowActions`, the neutral ghost icon actions at a row's end and its named row menu,
    destructive actions neutral at rest and red only on hover, focus and in their
    confirm dialog;
  - `StatusDot`, a 6px dot and words, coloured only for a state that is not the healthy
    default;
  - `Callout`, with three intents only (`warning`, `error`, and a dismissible `intro`
    remembered per user in `UserPrefs.misc.dismissed_intros`, whose id follows
    `DISMISSED_INTRO_ID_PATTERN`; `DISMISSED_INTROS_KEY` and `DISMISSED_INTROS_MAX` are
    exported beside it);
- the Console material: `MaterialBar`, the `materialBar` / `materialThick` recipes, and
  `useScrollEdge` / `useScrollEdgeRef` (the scroll-edge fade under sticky chrome; the
  shared sticky `PageHeader`, `ControlBar`, `FilterBar` and `TableHeader` already use
  it). Shared primitives import it from `@/design-system/material` rather than the
  barrel, so the catalog never rides into their chunks;
- the per-user transparency override: `applyTransparencyPreference` with
  `TRANSPARENCY_PREF_KEY` and `TRANSPARENCY_STORAGE_KEY`;
- `SourceMark` and the source-mark metadata (the category marks of the vendor presets are a
  separate entry, `@/design-system/category-mark`; see Source identity assets);
- `DESIGN_SYSTEM_CATALOG`, a JSON-serializable inventory of the stable component,
  token, asset, and accessibility contracts.

The Explain kit, `ExplainTrigger` and `ExplainPanel` (catalog id `feedback.explain`), is
not in the barrel. It makes a number explainable. Hover or keyboard focus shows a one-line
formula with the real numbers, in a hover card that meets WCAG 2.2 SC 1.4.13 (Escape
dismisses it); a click, Enter, Space or a tap opens the full arithmetic with "Copy
calculation", and a queue row uses the mouse-only `row-hover` mode with no focusable
content. Like the material's subpath, it is a separate entry: import it from
`@/design-system/explain`, never from the barrel, and only from lazy route chunks, so it
never reaches the entry bundle. The numbers come from the pure builders in
`webui/src/lib/explain/`, pinned against the server by `explain.contract.json`.

Round 19 (UIF) adds shared primitives every later page reuses; all are lazy (nothing new
reaches first paint) and each has a catalog entry:

- `@/lib/time`, the one time module (React free, locale free): `formatEventTime`
  ("2026-12-12 21:26:31 UTC"), `formatClock` (under a header from `timeHeader`),
  `formatDay`, `formatDayTime`, `formatRelative`, `formatRange`, zone labels and names,
  `otherZoneText` for a tooltip, and zone-aware calendar helpers. React code reads the
  viewer's zone through `useViewerZone()` or bound formatters through `useTimeFormat()`
  (`soc/appearance.ts`), and `TimeText` (catalog id `data.time-text`) prints one instant
  (the full instant as screen reader text, the shared tooltip with `detail`, never a native
  `title`). `formatTimestamp`, which `@/lib/format` re-exports under its old name, prints a
  stored time in the viewer's zone read from `<html data-viewer-zone>` (the prefs provider
  stamps it, so the entry never loads the module); import everything else from
  `@/lib/time`. The console grammar guard's `direct-date-format` rule keeps dates out of
  `toLocaleDateString`, `toLocaleTimeString`, `Intl.DateTimeFormat` and a date's
  `toLocaleString` in `soc/` and `lib/format.ts`.
- `soc/appearance.ts`: the Appearance keys (`table_density`, `time_zone` in
  `UserPrefs.misc`), the pure readers (an unknown value reads as the default) and the
  hooks `useTableDensity()` and `useViewerZone()`.
- `SideSheet` and `SideSheetContent` (`@/ui/side-sheet`, catalog id
  `overlay.side-sheet`): the two sheet kinds, `inspector` (non-modal from 1280px, modal
  below, width `record`) and `task` (always modal). Both hand focus back to the element
  that opened them (or, beside the list, the row last focused) when they close. `ui/sheet` stays the first-paint
  primitive and gains the named widths `record` (560px) and `wide` (736px). Since Round 20
  an inspector's host may set its modality from its own geometry with the additive
  `beside` prop (true: non-modal at any width; false: modal; omitted: the 1280px rule), as
  the chat's step inspector does; a task sheet ignores it.
- `CaseStatus` (`soc/components/badges`, catalog id `feedback.case-status`): a case's
  status as glyph and sentence-case words, no chip and no colour. `StatusBadge` is kept
  only while pages migrate.
- `DemoNotice` (`soc/components/DemoNotice`, catalog id `feedback.demo-notice`): the one
  Demo mode line.
- The fact words and figures (Round 21, `soc/components/fact-words.tsx`, lazy only):
  `OutcomeWord` (the outcome of record as its actor glyph and words, with `OutcomeGlyph` and
  `outcomeTone` shared with the case header's phone word; catalog id `feedback.outcome-word`),
  `DispositionWord` (a disposition nobody has classified, in its axis colour;
  `feedback.disposition-word`), `AiVerdictWord` (the Bot glyph, the "AI verdict" label and the
  words, muted as the previous verdict while a run is under way; `feedback.ai-verdict-word`),
  `RiskFigure` ("Risk 21 Low" by the one rounding rule; `feedback.risk-figure`),
  `ConfidenceFigure` (a plain "55%", no colour; `feedback.confidence-figure`) and `UrgencyWord`
  (`feedback.urgency-word`). None draws a border, fill or padding.
- `soc/components/system-states.ts` (Round 21): one vocabulary for system rows, `jobState`,
  `batchState`, `proposalState`, `tuningRuleState` and the worker states copied from the
  Health page (`schedulerWorkerKey`, `schedulerWorkerState`, `SYSTEM_WORKER_WORDS`,
  `SYSTEM_WORKER_TONES`), each a `{ words, tone }` for a `StatusDot`: neutral when healthy or
  in progress, coloured only for an exception, a running job in the info tone.
- Deprecated for one release (Round 21): `OutcomeBadge`, `AiVerdictChip`, `RiskBadge`,
  `VerdictBadge`, `DispositionBadge`, `ConfidenceBadge`, `UrgencyPill`, `StatusBadge` and
  `AutoClosedBadge` stay exported from `soc/components/badges`, and the fact grammar guard
  holds their remaining uses to an exact ratchet.
- In existing primitives: `Badge size="sm"`, a neutral disabled primary `Button`, a solid
  `BarList` fill (`BAR_FILL`), one numeral size per `KpiStrip` (a step store the strip
  owns), `TimeRangePicker` with one chrome and the opt-in `calendar` and `custom`
  sections, and `DataTable` reading the viewer's table density.

`PanelLink` (catalog id `navigation.panel-link`, Round 18) is the one link grammar in a
panel's title row: primary text, underlined on hover, a decorative arrow icon and a 24px
target. It is also a separate entry, `@/design-system/panel-link`, used only from lazy
route chunks; `PANEL_LINK_CLASS` gives an `<a>` the same look.

The catalog also documents stable page-anatomy components in their owning modules:
`PageHeader` (the title, a help tip, the `controls` slot beside the title, `actions` on
the right, and `back`, a link to the list a page was opened from), `KpiStrip` (the one
KPI strip per page; a tile may be `pressed` as a filter or start a second split with
`breakBefore`), `KpiTile` (`chrome="strip"` on pages, `chrome="framed"` only for chat
answer blocks and `StatCard`) and `KpiTileGrid`, `Card`, `Tabs` (`TabsList
variant="underline"` for page and record sections), `SegmentedControl`, `ControlBar`,
`FilterBar`, `DataTable`, `NumberField`, `Field`, `TimeRangePicker`, `RefreshButton`,
`OwnerMonogram` (the one assignee monogram for the Cases list, the Case Manager queue
and the case header), `EmptyState`, the Settings `SettingsSection`, `SettingsGroup` and
`SettingRow`, and the pre-Round-14 divider-led `SettingsCard`. Import these from the
module named in the catalog; they remain SOC/UI-layer components rather than duplicate
wrappers in `src/design-system/`. `PageContainer` owns the page width and, since Round
14, the rhythm between modules (one panel gutter; `rhythm="none"` for a page that lays
itself out).

Keep page-specific composition in the page or an SOC-domain component. Move a
pattern into `src/design-system/` only when it is genuinely cross-cutting, has a
stable name, works in both themes, has a keyboard/screen-reader contract, and is
covered by focused tests.

## Surface and control grammar

Routine operator surfaces are border-first and quiet:

- `Card` has no resting shadow by default and uses a compact `rounded-md` edge.
  Opt into `elevation="sm"` only when the surface is genuinely detached.
- `Tabs` and `SegmentedControl` use the same rail grammar: a 36px outer control with an
  8px radius, compact 6px inner targets (concentric radii), no pill treatment, and no
  active shadow. Tabs own peer panels; segments select one value and expose radiogroup
  semantics.
- Floating surfaces follow the concentric scale in the [Console UI standard](ui-standard.md#foundations):
  10px menus, popovers and tooltips holding 6px items; 14px dialogs and sheets. Menus
  use `menuSurface` and popovers `overlaySurface` from `lib/ui-recipes.ts`; both are
  solid and scale from their trigger.
- Every page module sits on a `Panel`, one panel gutter from the next; a `Card`,
  `StatCard` or framed `KpiTile` never sits inside a `Panel`, `ChartCard` or `KpiStrip`
  (the console grammar guard test fails on it).
- `ControlBar` and `FilterBar` are the page-level action/filter bands. On a panel the
  `FilterBar` draws no rules (`variant="plain"`, the default); the hairline band is only
  for a page not yet on panels.
- Side sheets come in two kinds (Round 19): an `inspector` reads a record beside the list
  (non-modal from 1280px, no scrim, an outside click never closes it) and a `task` edits or
  confirms (modal, the scrim). Use `SideSheet` from `@/ui/side-sheet` for a new sheet;
  pick a named width (`record`, `wide`, `default`, `lg`), never an arbitrary `max-w-[...]`.
- A disabled primary button is neutral (no fill, muted text, the hairline edge, so it never
  reads as an enabled secondary); a dense badge is
  `Badge size="sm"`, never hand padding (`px-1.5 py-0 text-2xs`); a bar in a `BarList` is
  a solid fill on the muted track, never a gradient.
- `DataTable` owns a single bounded hairline (or none on `Panel padding="none"` with
  `surface="panel"`) and a compact shared `EmptyState`. It reads the viewer's Appearance
  density (Compact steps every row one rung tighter) and names it in `data-density`; an
  event table built on it inherits that.
  Do not wrap the table in decorative elevation. A pointer-clickable row is never
  itself exposed as a button when it can contain checkboxes, links, or menus; provide
  the shared named trailing action, or disable it only when a visible cell already
  contains an equivalent named keyboard action.
- A Settings section is a `SettingsSection` whose related settings form
  `SettingsGroup`s: a title above one tinted panel of `SettingRow`s divided by
  hairlines. `SettingsCard` is the pre-Round-14 divider-led section, kept only until
  every section has moved; a new section never uses it.

The Settings workspace composes these primitives with a stable responsive pattern:
one grouped/searchable desktop rail, one compact Sheet chooser on narrow layouts,
one renderer-owned section `h2` with its help tip and actions on the same row, grouped
panels of rows, and one sticky Save/Discard bar. `SettingsSection`, `SettingsGroup`,
`SettingRow`, `SettingsCard`, `SettingsGrid`, `SettingsTOC`, and `StickySaveBar` remain
SOC-layer components; their catalog entries document the contract but do not move them
into `src/design-system/`.
Section ids, anchor deep links, permission filtering, write-only secrets, and dirty
state belong to the Settings workflow and must survive visual changes. Preference and
write-only-secret drafts protect reload/tab close and pause programmatic cross-page
navigation behind the shared accessible confirmation dialog; same-page section jumps
must keep the mounted draft without prompting.

These rules apply in Light, Dark, and System mode because all colour is semantic-token
driven. Resting shadows, gradients, and decorative animation are not theme substitutes.

## Colour and token ownership

The severity, status, verdict, and risk axes in `theme.css` are measured systems, not
independent swatches. Each axis owns a base fill, a foreground for text placed on that
fill, and an AA standalone-text token. Small text on a semantic wash uses the
standalone-text token, and the contrast gate measures it on the actual card plus 10%
fill composition used by alerts, badges, and notices.

Organisation Branding may change the primary/secondary accent, radius, density,
material chrome, and display font through the bounded allow-list. It cannot override
semantic SOC fills or their derived foreground/text companions. Legacy saved payloads
containing those keys remain loadable, but the client and backend ignore the unsafe
keys rather than splitting the measured contrast and colour-blind-safe pairings.

A custom primary accent is applied identically in Light and Dark. The runtime therefore
derives the higher-contrast black or white `--primary-foreground` from the effective
accent instead of inheriting opposite theme defaults. Before branding is reapplied,
every branding-writable inline token is cleared so removing an override restores the
stylesheet default without stale colour, font, density, radius, or material state.
Display-font preferences stay as stable allow-listed keys on the wire and expand to the
self-hosted font stack only at the DOM boundary. Legacy hex values for primary, ring,
and secondary-accent tokens are normalised to the HSL triplets consumed by the CSS
system before they are written.

## Loading feedback

Use one blocking-load grammar (the rules are L1 to L12 in the
[Console UI standard](ui-standard.md#motion-and-loading)):

- `layout="page"` for the route fallback and the application boot only; a page never renders
  a page-level loader of its own;
- `layout="panel"` for the first load of a contained workflow;
- `layout="table"` when a table has no usable rows yet;
- `layout="inline"` only for a compact, named wait inside an existing surface.

A `LoadingState` has two parts (Round 21). Its root is the box and its static frame
(`aria-busy`, `data-loading-layout`, `data-loading-presence`), which draws at once; inside it
the status element (`role="status"`, the ring and the label) waits 200 ms before it shows and
is announced (`.loading-reveal`, CSS, no timer). `presence="frame"` draws only the geometry,
hidden from assistive technology, while another region of the same wait holds the ring;
`reveal={false}` is for a wait the person just started and can see on its control; `startedAt`
continues an earlier wait, so the hold and the ring's phase run from its start.

A page's first-load regions share its wait. The route fallback (`PageSkeleton`,
`@/soc/components/PageSkeleton`) draws today's page outline, chosen in CSS by the page id
(`theme.css`, `.route-frame`, keyed by `data-route-fallback`), and holds the navigation's
wait. `RegionLoadingState` and `useLoadingTurn` (`@/soc/components/RegionLoadingState`, lazy
callers only) join it, so the regions take turns with one ring in reading order, the
`primary` region first; `DataTable loadingPage` does the same for a table's first load.
`PageBodyFrame` (`@/soc/components/PageBodyFrame`, lazy) draws a page body that waits after
its header: the KPI strip from the page's exported tile labels and the panel frames, with one
ring. `KpiTile loading` and `KpiStrip loading` draw a strip's first load.

Every blocking state has a visible label and an accessible status name. The shared
Fluent/Material-style indeterminate progress ring is the only animation; the optional
background shape is static and preserves the resolved content footprint. Reduced-motion
users receive the same ring as a static partial arc. A button or inline wait uses
`LoadingGlyph size="xs"` (16 px) in place of the icon it replaces; a running background job's
glyph is the same ring with `data-live-marker` (a live marker, not a loading mark).

When usable content already exists, keep it mounted and use the slim shared
`LoadingBar` for refresh progress. Button-level work shows `LoadingGlyph size="xs"`
inside that button, keeping its action label. Do not add a page-local spinner,
bouncing-dot sequence, several simultaneous shimmer regions, blank canvas, or text-only
“Loading”.

## Source identity assets

`SourceMark` provides an original, single-colour vector identity for every built-in
connector type and stable marks for reserved native types. Geometry lives as plain
serializable data under `src/design-system/assets/`; the React renderer inherits
`currentColor`, so semantic contrast remains under the existing theme.

These marks are Agentic SOC artwork, not copied or downloaded vendor logos. This
keeps the application self-contained and avoids an external asset, trademark, or
theme-compatibility dependency. Unknown third-party connectors receive the generic
fallback mark and may supply their accessible connector label.

When adding a connector:

1. add or deliberately select its stable source-mark definition;
2. keep the wire-compatible `sourceType` unchanged;
3. use a simple 24×24 single-colour geometry with no embedded text or raw colour;
4. add it to the machine-readable catalog and focused completeness test;
5. verify the picker/editor in Light, Dark, and a narrow viewport.

### Logo policy (Round 21)

1. Vendor and product names appear in text only, as the name of a preset or a source type,
   never in a mark. No vendor logo, product icon, brand colour or trade dress ships.
2. A mark describes a category or a transport, never a vendor. Two presets in one category
   share the category mark.
3. No letterforms and no shape that traces or imitates a vendor logo. The review of each new
   or redrawn mark names the vendor logos it was compared against.
4. Reserved source types keep their mark ids; their geometry is a category drawing, unique
   per id.
5. Every mark has its own silhouette: no two marks share an outline a person would read as
   the same object at 16 px (a shield, a laptop, a monitor, a cloud, a page).
6. The connector catalogue (Add a source and Browse connectors) and the Help Center's
   Vendor presets page carry the trademark notice: "Product names are trademarks of their
   owners. Agentic SOC uses them only to say which products it works with, and this implies
   no endorsement."
7. A deployment owner who wants vendor logos in their own Console needs an operator-supplied
   icon, which is not built (ROADMAP).

Round 21 redrew the ten marks that evoked a vendor's logo (Elasticsearch, Microsoft Sentinel,
Splunk, CrowdStrike, SentinelOne, Microsoft Defender, Wazuh, Kafka, RabbitMQ and Redis
Streams) as category drawings, keeping their ids, so links, tests and the catalog stay
stable.

### Category marks

`CategoryMark` draws a vendor preset's category: firewall, endpoint, identity and sign-in,
cloud audit, threat finding, network detection, network monitoring, operating system events,
standard log format and log pipeline. Its catalogue, `CATEGORY_MARK_CATALOG`, keyed by the
server's `PresetCategory`, lives in `src/design-system/assets/category-marks.ts` and follows
the same drawing rules as the source marks. Like the Explain kit it is a separate entry:
import it from `@/design-system/category-mark`, never from the barrel, and only from lazy
chunks, so the mark catalogues never reach the entry chunk. Both catalogue maps are built
inside `/* @__PURE__ */` calls for the same reason, and the build's first-paint test checks
that the entry holds no mark id.

`DESIGN_SYSTEM_CATALOG.assets` lists the source marks and `categoryAssets` the category marks.
`source-marks.policy.test.tsx` holds the policy by structure: unique ids and geometry across
both catalogues, no two marks sharing more than half of their primitives, no text element,
none of the redrawn marks' old geometry. The look is reviewed on a mark sheet, generated from
both catalogues with the Round 21 source records, which shows every mark at 16 and 24 px in
both themes; open it with forced colours on for the third reading. Regenerate and review it
whenever a mark is added or redrawn.

## Key guides (Round 21)

The key guides ("Where do I find this?") are a Console module, `webui/src/soc/key-guides/`,
built on these layers like the tour engine: they are not exported from `@/design-system` and
are not in `DESIGN_SYSTEM_CATALOG`. The guide data is generated, never written by hand:
`scripts/build_key_guides.py` reads `docs/guides/keys/*.toml` and writes the drawings under
`docs/assets/guides/`, the two Help Center pages and the Console's `guides.gen.json` and
`guide-index.gen.json` (run it with `--check` in CI).

- **Text first.** The numbered steps are complete on their own. Pictures are supplementary:
  each picture says whether it is a drawing of the vendor's screen or a picture of this
  Console, and a picture that cannot load is replaced by "The picture is not available here.
  The steps are complete without it."
- **No vendor artwork.** A drawing is a schematic generated from frame data in both themes,
  never a vendor screenshot, logo or brand colour. Console pictures are crops of this Console
  from the screenshot pipeline's fresh scene.
- **A picture never shows wider than its own width.** Width and height come from the data, so
  a picture never shifts the layout. From a 38rem panel the pictures sit in one viewer under the
  steps; narrower, each step with a picture offers **See the picture**, which opens it full size.
- **Official links only.** A guide links only to `https` pages on the hosts the generator
  allows, each opening in a new tab, and every guide shows the date its steps were checked
  ("Checked on ... against ...").
- **Help, not a call.** A guide needs no grant, calls no API and records nothing. Pictures are
  same-origin files of the bundled Help Center, never part of a chunk.
- **Lazy, at no entry cost.** The trigger and the small guide index live in the credential
  field's chunk (`soc/components/SecretField.tsx` re-exports `core.ts`); the panel with the
  steps and pictures is its own lazy chunk behind the trigger. A closed panel is `inert` and
  hidden, so Tab never enters it, and its collapse is instant under reduced motion.
- **Plain setup text.** A connector's `setup_help` is shown by `SetupHelpText` as paragraphs
  and numbered lists, with the two inline marks (`**UI name**` and `` `code` ``) and every other
  character as text; it is never rendered as HTML.
- **Generate a token.** Under a receiver's token or shared secret, **Generate a token** writes
  32 random bytes from `crypto.getRandomValues` into the field as base64url; the value is never
  logged, stored or sent anywhere else.

The field help grammar these sit in is in the UI standard's Forms section.

## Catalog and future agent tooling

`DESIGN_SYSTEM_CATALOG` is a source-level discovery contract with stable ids,
module/export names, variants, token roles, accessibility requirements, and source
asset metadata. It can later back examples, code generators, or an MCP resource
without scraping JSX.

Round 14 added the entries for the page grammar: `surface.panel`,
`typography.section-title`, `layout.page-header`, `metric.kpi-strip`, `data.list-row`,
`control.row-actions`, `feedback.status-dot`, `feedback.callout`, `control.number-field`,
`control.field`, `control.time-range-picker`, `control.refresh-button`, and the Settings
`settings.group` and `settings.row`. `settings.section` now names `SettingsSection`,
and the pre-Round-14 `SettingsCard` has its own `settings.card` entry. Every other
existing id keeps its meaning.

Round 19 (UIF) added `data.time-text`, `overlay.side-sheet`, `feedback.case-status` and
`feedback.demo-notice`, and extended `control.time-range-picker` (one chrome, the
`calendar` and `custom` sections, `zone`), `data.table` (the viewer's table density) and
`metric.kpi-strip` (one numeral size per strip).

Version **0.2.2 does not ship a design-system MCP server, endpoint, registry
service, or remote package**. The serializable catalog is the deliberately small
input contract for that future work. A future transport must version its schema
independently and preserve existing token, component, accessibility, and asset ids.

## Change checklist

For a shared-system change:

1. update the implementation and its public barrel export;
2. update `DESIGN_SYSTEM_CATALOG` when the discoverable contract changes;
3. add focused render, accessibility, both-theme, and completeness regressions;
4. use the component in at least one real product surface;
5. run focused tests, TypeScript, lint, design gates, the full Console suite, and
   the production docs-plus-app build;
6. inspect the changed surface in Light, Dark, and a narrow viewport.
