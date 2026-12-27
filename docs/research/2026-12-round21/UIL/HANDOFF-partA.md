# R21-UIL part A hand-off: the language and its primitives

Part A of the UIL SPEC (section 16), built on the round base `05583ede` in its own worktree.
Part B (the page sweep and the measurements) follows on the same branch.

## What part A shipped

* `design-system/loading.tsx`: `LoadingState` is two parts. The root is the box and its static
  frame (`aria-busy`, `data-loading-layout`, `data-loading-presence`, every caller prop); the
  status element inside it (`role="status"`, `data-loading-status`, the ring and the label)
  carries `.loading-reveal`, reads `startedAt` once at its own mount and, when it continues a
  wait, carries `data-loading-continued` and `--loading-elapsed`. New props `presence`,
  `reveal`, `startedAt`; `LoadingGlyph size="xs"`; `LoadingShape` has no `page` kind;
  `LAYOUT_CLASS.page` is `w-full`. `LoadingPresence` is exported from `@/design-system`.
* `styles/theme.css`: `.loading-reveal`, `.loading-land`, `.console-spin` (1.35 s), the
  elapsed reset, the in-phase rule, the unlayered reduced-motion hold after the global reset,
  and the four route outlines (`.route-frame`, keyed by `data-route-fallback`).
  `styles/activity.css`: one period, 1.35 s.
* `soc/components/PageSkeleton.tsx`: the outline markup and the navigation's wait clock
  (`markRouteStart`, `routeStartedAt`, `routePage`, `holdRouteWait`). `soc/nav.ts`:
  `routeLoadingLabel`. `soc/App.tsx`: `markRouteStart(page, opts)` on the render that returns
  the shell, `<PageSkeleton page={page} />`, `CenterSpinner reveal={false}`.
* New lazy modules `soc/components/RegionLoadingState.tsx` (`RegionLoadingState`,
  `useLoadingTurn`) and `soc/components/PageBodyFrame.tsx`.
* `KpiTile loading` (and `value` is optional), `KpiStrip loading`, static `LoadingNumeral`;
  `DataTable` frame rows (default 6), `loadingPage`, `loadingPrimary`, `loading-land`;
  `RefreshButton` turns only after its own press (`console-spin`, `data-refresh-spinning`);
  `DelayedLoadingState` is the shared loader; `HealthDiagnostics` and
  `AutoCloseReviewModule` take `loadingPage`.
* Removed: `useDelayedFlag` and its test, `SkeletonCard` and its test case, `Stagger` (the
  Overview strip draws its cells with a plain wrapper that keeps the divider classes).
* The four guard rules and `guard-allow/UIL.json` at today's exact counts (93 entries:
  inline-spinner 37 files, page-local-pulse 9, text-only-loading 35, page-layout-in-page 12).
* Docs: `ui-standard.md` "Motion and loading" (L1 to L12, refresh, period, the guard),
  `design-system.md` "Loading feedback", the design-system catalogue.
* SIGNOFF S4: `Wizard.tsx` and `NotificationBell.tsx` import `LoadingState` from
  `@/design-system/loading`.

## Entry chunk (stamped as CI builds it)

| Tree | Entry |
|---|---|
| R21-BASE (`05583ede`) | 318,059 B |
| R21-BASE with only the S4 imports | 309,457 B |
| Part A | 310,305 B |

The S4 imports take the design-system barrel (the source-mark catalogue and the design-system
catalogue) out of the entry: 8,602 B. UIL's own code adds 848 B on top of that (the wait clock,
the outline markup, the status element, `routeLoadingLabel`), less the removed page shape. Net,
part A is 7,754 B below the round base, inside the 300 B allowance of the ledger; measured
apart from S4, UIL's own code is over 300 B, which the as-built note reports for the
orchestrator. No section 12 fallback was taken.

## Moved to part B

* The Overview strip's `KpiTile loading` and regions (part A replaced only its `Stagger`).
* The five inner page loaders that used `shape="page"` (CaseDetail, Cost, Dashboards,
  Standup, Tuning) read `shape="panel"` until part B replaces them (section 7.1).

## For RBT's merge

RBT has not merged into this base. `soc/runbooks/run/StartRunbookDialog.tsx` and
`soc/rules/RuleEditor.tsx` break `text-only-loading` once each on the base; `UIL.json` holds
those two entries until the rebase on RBT's merged tree, where they should read 0 and be
deleted (no `RBT.json`). The one `RuleEditor.tsx` attribute (`size="sm"` to `size="xs"`) waits
for that rebase.
