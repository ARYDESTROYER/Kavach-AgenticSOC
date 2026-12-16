# Round 20 HEALTH: as built

Package HEALTH of Round 20 (a Health page in Settings), built on branch `r20/health` from
`7d1bfb65` in two parts. Part 1 built the backend and the contracts (`HANDOFF-part2.md` holds
its wire shapes, figures and deviations); part 2 built the Console and the docs, tiers P0, P1
and P2 of SPEC section 8 in full, including P2's Copy diagnostics and the second-process row.
The measured budgets are in `MEASURE.md`.

## Commits

| Commit | Part | What |
|---|---|---|
| `4d104641` to `e47f77ad` | 1 | counters, probes, sampler, the 45-check catalogue, the two routes, instrumentation, tests, samples and the hand-off |
| `abf53c6b` | 2 | the Health page (P0 and P1), Copy diagnostics, the restart and second-process lines, the top bar scope, the Help Center pages, the console map and knowledge corpus |
| the next commit | 2 | `measure-health.mjs`, `MEASURE.md`, this file, and the measurement's fix: a failed refresh no longer moves the page on a phone |

## What part 2 built

- **Registration** (6.1): `health` first in the Organization group of
  `settings-sections-meta.ts` (`settings:read`, width full, icon Activity) and its renderer in
  `settings-sections.ts`; `soc/pages/settings/health.tsx` wraps the lazy `soc/health/HealthSection`
  in the section shell, with the held loading state ("Checking health") and an error panel if
  the chunk cannot load.
- **Preferences failure** (HEALTH-D16): `Settings.tsx` renders Health under the preferences load
  error when the address names it, and the error offers "Health may show why. Open Health" for a
  reader of Settings on any other section.
- **Toolbar** (6.2, 6.3): the Checked line in the viewer's zone, its failed and planned update
  words in a place that never moves (two lines kept below 640 px), Hour or Day (kept in this
  browser), Copy diagnostics and Refresh.
- **Status panel** (6.4): the verdict with its icon and word, the server's sentence, the restart
  line, Problems (the second-process row first when it shows) with "View" or "Open {page}", Notes
  (four shown, "Show N more"), and the Not measured line.
- **Strip** (6.4): eight tiles with a state word each and one context line, each scrolling to
  and focusing its group; a hidden section is not a button.
- **Groups** (6.5): Application, State store, Sources, AI and models, Background work, Live
  updates, Caches, Audit trail, with every row of 6.5, phone rows below 640 px, tables with
  `th scope="col"`, and each restriction's sentence.
- **States** (6.8): first load, first read failed (network, `503`, planned update), refresh
  failed with data, planned update, Demo, hidden for the role, sources empty and needing access,
  workers needing access, restricted footer.
- **Sentences** (HEALTH-D26): `copy.ts` builds every check's title and detail from its arguments
  with times in the viewer's zone through `@/lib/time`; a withheld check reads its neutral title
  and "Open {page} for the detail." or nothing.
- **Polling** (6.3): every 15 s while visible, paused while hidden, at once when shown again or
  when the window changes; only a Refresh press spins the button. The verdict change is announced
  once ("Health changed to Degraded."). The instance id gives the restart line (uptime under 15
  minutes) and the second-process row (two ids alternating within 5 minutes) (HEALTH-D13).
- **Trends** (6.6): inline SVG, a line or bars with failures stacked, an accessible name with the
  first, last and highest values, "max" beside it, "Collecting since {time}" under three points,
  CanvasText in forced colours; Day uses the eight day series and a second hour read for the rest.
- **Copy diagnostics** (6.7): the support summary as indented JSON on the clipboard, "Copied" for
  1.5 s, a dialog with the text selected when the clipboard refuses, focus back on the button.
- **Top bar** (6.14, HEALTH-D33): the platform health popover and the phone controls say "This
  covers the state store and knowledge corpus only." and link "Open Health for every check" for a
  reader of Settings, inside HEALTH's 400 B entry allowance (+389 B).
- **Docs** (section 10): the Health page in `operations/health-backup.md` (the 45-check table
  included), and Health sections or lines in Settings, Audit log, API, Permissions and
  Troubleshooting; the console map's Health question is "What does Settings › Organization ›
  Health show, and what does each check mean?" and the knowledge corpus answers it from the Health
  page.

## Deviations from the SPEC

| Where | SPEC | As built | Why |
|---|---|---|---|
| 6.5 rows | values truncate with a tooltip | values and source names wrap | the settings rows' 60 ch cap is lifted inside Health so values sit at the panel's end as in the mockup; a wrapped name needs no tooltip and no tab stop |
| 6.3 Refresh | spins while a read runs | spins on a Refresh press only | a poll disabling a focused button would drop keyboard focus every 15 s |
| 6.6 Day | the day series | the day series plus a second hour read | the day answer carries eight series; the other rows keep their hour trend |
| 4.8.2 sentences | provider and budget sentences | also name the provider's channel and the daily cap | the contract test requires `copy.ts` to read every argument the server sends |
| 6.14 scope sentence | "This covers the state store and the knowledge corpus. Health checks everything." | "This covers the state store and knowledge corpus only." | entry allowance; the link carries the rest |
| 6.14 link | closes the popover | the popover is keyed on the page, so the page change closes it (2 B); from Settings itself it stays open | `PopoverClose` cost 40 B of entry |
| planned update | read from the shell | `data-updating` on `<main id="socMain">` | the lazy chunk reads one attribute instead of a context import into the entry |
| 6.5 Details | Collapsible | a plain disclosure button with `aria-expanded` | Radix Collapsible split a shared chunk that the entry names (+61 B) |
| 6.4 strip words | the tile's value size | one size (`text-2xl`) for every word | "Needs attention" drew smaller than "OK" under the tile's numeral ladder |
| tests | the argument table in `copy.ts` | read from `backend/app/engine/health_assess.py` by the contract test | 2 KB off the lazy chunk |
| 9.4 chunk | under 60 KB | two chunks after the review, 51,244 B and 35,111 B | the eight groups load as `HealthGroups` in parallel with the first read (`MEASURE.md`) |
| 6.3 Refresh | disabled while it spins | spins with `aria-disabled` and ignores a second press (`RefreshButton` `holdFocus`, opt-in) | a disabled focused button drops keyboard focus (review HX-2) |
| 6.6 trend label | "max {value}" | "highest {value}, last hour" in the value's unit, the current reading included; the failure legend only when the window holds a failure; "None, last hour" for a window of zero bars | the review's HX-4 and HX-6 |
| Explain | (the SPEC is silent) | the verdict, each group's state word (and each strip tile on hover) and the computed figures (memory, event loop, API, data volume, store response time, cache hit rate, model calls) have an Explain, its thresholds pinned to `health_assess.py` by `explain.contract.test.ts` | the house rule "Every new figure has an Explain" (review HX-3) |

## Screenshots

Under the session scratchpad's `round20/shots/HEALTH/` (deviceScaleFactor 1). `final/` is the
seeded Demo at 1440x900 and 390 wide, light and dark, with full-page copies; `rel/` is the set
SPEC section 10 names, from the live Demo and then with the Demo off on the in-memory store.

| File | Alt text |
|---|---|
| `rel/health-light.png` | Settings, Organization, Health in the light theme: the verdict reads Degraded with one check needing attention (the cache server is not answering) and two notes, above a strip of eight tiles in which Caches needs attention and the other seven read OK. |
| `rel/health-dark.png` | The same Health page in the dark theme on the live Demo: Degraded, the cache server problem with when it started, two notes, and the eight-tile strip with 121 model calls and none failed under AI and models. |
| `rel/health-degraded-dark.png` | Health with Demo mode off on the in-memory store, dark theme: Degraded with three checks needing attention (state kept in memory, investigations cannot call a model, the cache server not answering), each with a link, and the strip showing State store, AI and models and Caches needing attention. |
| `rel/health-phone-light.png` | Health on a 390 px phone, light theme: the section chooser, the Checked line, Hour or Day at full width, Copy diagnostics and Refresh, the Demo notice and the Degraded verdict with its problem stacked under it. |
| `rel/health-copy-dialog-light.png` | The Copy diagnostics dialog over the Health page: the clipboard was refused, so the secret-free JSON summary is shown selected, with "It holds no keys, addresses, names or case data." and a Close button. |

## Lines for REL

SPEC section 10's lines stand, with these changes:

- **CHANGELOG** (Changed): "The top bar's platform health popover says it covers the state
  store and knowledge corpus only, and links to the Health page for a reader of Settings."
- **AGENTS.md section 4**: as SPEC section 10; the Console files are `soc/health/**`
  (`HealthSection`, `HealthToolbar`, `StatusPanel`, `SubsystemStrip`, `HealthTrend`,
  `CopyDiagnostics`, `useRuntimeHealth`, `copy`, `format`, `health-view`, `parts`, `groups/**`),
  `soc/pages/settings/health.tsx`, `lib/types-health.ts` and `lib/api-health.ts`.
- **Known limitations**: add "The Health page's chunk is 72 KB against its 60 KB budget." if the
  integration keeps one chunk.
- **Screenshots**: the five files of `rel/` above, with their alt texts; `health-degraded-light.png`
  is there too if the notes want a light example.

## The review fixes

Two reviewers (contract and experience) reported 17 findings; the fixer's report lists each.
Fixed: the hour trend leaves out the running investigations series for a viewer without
`cases:read` (C1); the three limiter fixture tests in `test_health_producers.py` strip
LOGS' row field and patch `runtime_health._limiter_merged`, so they hold before and after
LOGS merges (C2, checked on a tree built from `claude/round20` with LOGS part 1); a withheld
`worker_failing` check gets a neutral key (`worker_failing:1`, `:2`), the Background group's
link and no detail (C3); every windowed counter counts the buckets from the start-up minute
on (C4); the Demo's readiness and rows are one cache slot each, tagged with the run (C5); the
groups chunk (C6); Live updates add the Demo's own event bus while Demo mode is on (HX-1);
keyboard focus survives Refresh, Copy diagnostics and Try again (HX-2); the Explains (HX-3);
the trend label (HX-4); peak memory is never below the current figure (HX-5); the failure
legend (HX-6); "No calls to a real provider" (HX-7); "Never polled" on a phone and one rate
format (HX-8); the Details row reads Platform without the versions (HX-9); and "Ask about
this" on Health leads with the Health page and the renamed "What each check means" section,
pinned by the console map topic's `docs` (HX-10). HX-11 (a laptop Demo shows the Compose-only
cache address as a problem) is a request to REL: `scripts/run-demo.sh` is not HEALTH's.

## Open at integration

- `backend/tests/test_health_producer_contracts.py` skips with "producer merges at integration"
  until LOGS' `read_limiter` and HUNT's `daily_event_review` row exist; enable it on the merged
  tree. On a tree with LOGS part 1 its three LOGS tests pass and the two HUNT tests skip.
- `backend/tests/test_health_producers.py` runs before and after LOGS merges (its three
  limiter fixture tests remove LOGS' row field and patch the merged check themselves); rerun
  it on the merged tree.
- The failing `daily_event_review` worker links to the Background group until HUNT's route id is
  final; add it to `WORKER_LINKS` and `HealthLink` in `engine/health_assess.py`.
- Shared files in merge order: `AppShell.tsx` (the scope lines sit between the popover's help and
  detail, and after the phone sheet's status card), `settings-sections-meta.ts` and
  `settings-sections.ts` (one `health` entry each, first in Organization), `uix-files.ts`
  (appended), `console-map.contract.test.ts` (`SETTINGS_QUESTION_OVERRIDES`), then
  `npm run gen:console-map` and `scripts/build_app_knowledge.py` on the merged tree.
- The audit log's "How do I search the audit log?" answer sat within 0.01 of the Logs page's
  palette section once the Health pages joined the corpus; "Each search runs on the server
  across the whole audit log" in the audit log's Finding events puts it 0.41 ahead. Other
  packages' docs move these scores too; rerun `tests/test_app_knowledge.py` after regenerating.
