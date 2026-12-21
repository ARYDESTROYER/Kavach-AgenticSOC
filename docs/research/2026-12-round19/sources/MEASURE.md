# Sources smoothness measurement (Round 19, SRC)

The sources SPEC section 7.3 item 13 asks for measured smoothness on the Sources page, the
source page and the Test panel. This file holds the results of
[`measure-sources.mjs`](measure-sources.mjs), which follows the UIX method
(`docs/research/2026-12-round19/ui/measure-smoothness.mjs`): the same performance observers
installed before any page script, no CPU throttle, a 1440x900 viewport at device scale 1,
and the median of 5 runs. UIX owns its script and `ui/MEASURE.md`, so this one sits beside
the sources spec.

## Recipe

```bash
cd webui
TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=$(git rev-parse HEAD) \
  TLSOC_BUILD_DATE=2026-12-13T00:00:00Z npm run build:app
BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
cd ..
node docs/research/2026-12-round19/sources/measure-sources.mjs \
  --url http://127.0.0.1:<web> --runs 5 --themes light,dark
```

The backend is the seeded Demo (`DEMO_MODE=seeded ./scripts/run-demo.sh`, sign-in Admin /
Admin@123). The target is a production build served by `vite preview`, never the dev server.

On the package branch the Demo's Elasticsearch source mapped `@timestamp` as a keyword, so a
live test of it stopped the data checks at the time field and its sample viewer had no
samples. By default the script answers the indices, data and preview groups of `POST
/api/sources/test` from the part 1 fixtures `fixtures/demo-elastic-with-dates-*.json` (the
same Demo run with the date line EVT adds, R-EVT-1) through Playwright's `page.route`, so the
viewer opens on real samples. The connection and identity groups, the list, the page and every
other read go to the backend. `--live-data` sends every group to the backend. On the merged
tree the Demo source types `@timestamp` as a date (EVT), so a live test returns samples as well
(six in C18 on 2026-12-14).

## Integrated tree on an idle machine (2026-12-14)

**These are the release figures.** The integrated Round 19 tree, `claude/round19` at
`d0f2cb5f`, built stamped as CI builds it (entry chunk 316,622 B), served by `vite preview`
over the seeded Demo backend, on a 4-CPU machine running nothing else (no build, test suite or
other Demo). The recipe above: `--runs 5 --themes light,dark` with the fixtures from 00:55:12Z
(load average 0.88 at the start, 0.74 to 1.86 during the run, 0.58 at the end), then
`--runs 5 --themes light --live-data` from 00:57:05Z (0.53 at the start, 0.69 to 1.30 during,
1.20 at the end). The load during a run is the measurement itself (Chromium, the Demo backend
and `vite preview`). Exit code 0 for both: every budget passes.

### With the date-line fixtures (the default)

| Measure | Budget | light | dark |
|---|---|---|---|
| CLS, `#/sources` cold load | at most 0.02 | 0.003 | 0.003 |
| CLS, source page cold load | at most 0.02 | 0.000 | 0.000 |
| Route ready, Sources from What's new (warm, p50) | at most 200 ms | 84 ms | 85 ms |
|   of which the shell's route swap, to the Sources title | reported | 38 ms | 32 ms |
|   of which the Sources page, title to ready | reported | 56 ms | 48 ms |
| Route ready, source page from Sources (warm, p50) | at most 200 ms | 52 ms | 50 ms |
| INP, tab switch | at most 120 ms | 32 ms | 40 ms |
| INP, Run test | at most 120 ms | 32 ms | 32 ms |
| INP, open a check row | at most 120 ms | 32 ms | 24 ms |
| INP, open the sample viewer | at most 120 ms | 24 ms | 32 ms |
| INP, switch sample views | at most 120 ms | 32 ms | 32 ms |
| Run test to the first "Checking" row | reported | 55 ms | 56 ms |
| Sample events click to the viewer | reported | 69 ms | 70 ms |
| Cold ready, `#/sources` | reported | 364 ms | 320 ms |
| Cold ready, source page | reported | 363 ms | 362 ms |
| Longest task, `#/sources` cold | reported | 0 ms | 0 ms |
| Longest task, source page cold | reported | 0 ms | 0 ms |
| Total blocking time, `#/sources` cold | reported | 0 ms | 0 ms |
| Total blocking time, source page cold | reported | 0 ms | 0 ms |

### Every group from the backend (`--live-data`, light)

The live test now has samples, so the sample viewer is measured on the Demo's own six.

| Measure | Budget | light |
|---|---|---|
| CLS, `#/sources` cold load | at most 0.02 | 0.003 |
| CLS, source page cold load | at most 0.02 | 0.000 |
| Route ready, Sources from What's new (warm, p50) | at most 200 ms | 90 ms |
|   of which the shell's route swap, to the Sources title | reported | 42 ms |
|   of which the Sources page, title to ready | reported | 48 ms |
| Route ready, source page from Sources (warm, p50) | at most 200 ms | 54 ms |
| INP, tab switch | at most 120 ms | 48 ms |
| INP, Run test | at most 120 ms | 40 ms |
| INP, open a check row | at most 120 ms | 32 ms |
| INP, open the sample viewer | at most 120 ms | 32 ms |
| INP, switch sample views | at most 120 ms | 32 ms |
| Run test to the first "Checking" row | reported | 62 ms |
| Sample events click to the viewer | reported | 69 ms |
| Cold ready, `#/sources` | reported | 290 ms |
| Cold ready, source page | reported | 295 ms |
| Longest task, `#/sources` cold | reported | 0 ms |
| Longest task, source page cold | reported | 0 ms |
| Total blocking time, `#/sources` cold | reported | 0 ms |
| Total blocking time, source page cold | reported | 0 ms |

### Reading the idle run

- **Acceptance 13 is met.** Route ready from What's new to Sources reads 84 to 90 ms against
  200 (209 to 253 ms on the package branch): the shell's route swap to the Sources title takes
  32 to 42 ms now that the route transition enters only (UIX), and the Sources page's own
  share, title to ready, is 48 to 56 ms.
- **Every INP and CLS budget passes** with room: INP 24 to 48 ms against 120, CLS 0.003 on the
  list and 0.000 on the source page against 0.02.
- No task reached the 50 ms long-task threshold on either cold load.

## Results on the package branch (2026-12-13, shared machine)

History: the package's own run, before the merge. Its figures are indicative (see the load
note at the end).

Measured on 2026-12-13 on this package's tree (`r19/src`, the commit that adds this file),
stamped build, entry chunk 318,139 B.

### With the date-line fixtures (the default)

| Measure | Budget | light | dark |
|---|---|---|---|
| CLS, `#/sources` cold load | at most 0.02 | 0.005 | 0.005 |
| CLS, source page cold load | at most 0.02 | 0.002 | 0.002 |
| Route ready, Sources from What's new (warm, p50) | at most 200 ms | 253 ms | 209 ms |
| of which the shell's route swap, to the Sources title | reported | 191 ms | 173 ms |
| of which the Sources page, title to ready | reported | 62 ms | 36 ms |
| Route ready, source page from Sources (warm, p50) | at most 200 ms | 48 ms | 36 ms |
| INP, tab switch (Test, Events, Configuration, Overview) | at most 120 ms | 40 ms | 40 ms |
| INP, Run test | at most 120 ms | 40 ms | 32 ms |
| INP, open a check row | at most 120 ms | 24 ms | 32 ms |
| INP, open the sample viewer | at most 120 ms | 40 ms | 32 ms |
| INP, switch sample views (Raw, Normalised, Fields) | at most 120 ms | 32 ms | 32 ms |
| Run test to the first "Checking" row | reported | 45 ms | 52 ms |
| Sample events click to the viewer | reported | 85 ms | 70 ms |
| Cold ready, `#/sources` | reported | 412 ms | 369 ms |
| Cold ready, source page | reported | 525 ms | 454 ms |
| Longest task, `#/sources` cold | reported | 0 ms | 0 ms |
| Longest task, source page cold | reported | 0 ms | 0 ms |
| Total blocking time, `#/sources` cold | reported | 0 ms | 0 ms |
| Total blocking time, source page cold | reported | 0 ms | 0 ms |

A longest task of 0 ms means no task reached the 50 ms long-task threshold.

### Every group from the backend (`--live-data`, light)

| Measure | Budget | light |
|---|---|---|
| CLS, `#/sources` cold load | at most 0.02 | 0.005 |
| CLS, source page cold load | at most 0.02 | 0.002 |
| Route ready, Sources from What's new (warm, p50) | at most 200 ms | 232 ms |
| of which the shell's route swap, to the Sources title | reported | 179 ms |
| of which the Sources page, title to ready | reported | 42 ms |
| Route ready, source page from Sources (warm, p50) | at most 200 ms | 45 ms |
| INP, tab switch | at most 120 ms | 40 ms |
| INP, Run test | at most 120 ms | 48 ms |
| INP, open a check row | at most 120 ms | 40 ms |
| INP, open the sample viewer (no samples: "No samples to show.") | at most 120 ms | 32 ms |
| INP, switch sample views | at most 120 ms | 16 ms |
| Run test to the first "Checking" row | reported | 54 ms |
| Cold ready, `#/sources` | reported | 398 ms |
| Cold ready, source page | reported | 300 ms |
| Longest task, `#/sources` cold | reported | 56 ms |
| Total blocking time, `#/sources` cold | reported | 6 ms |

## Reading the results

- **Every INP and CLS budget passes**, as does the warm route from the list to a source
  page.
- **Acceptance 13 is not met on this branch: route ready from What's new to Sources is over
  its 200 ms budget** (209 to 253 ms). It is not reported as passing. Unless INT's re-run of
  this script on the merged tree shows it inside the budget, the records list it as a known
  limitation of Version 0.2.1. (INT's idle re-run reads 84 to 90 ms: see "Integrated tree on an
  idle machine (2026-12-14)" above.) The time before the Sources title appears (173 to 191 ms) is the shell's
  route swap: `RouteMotion` runs `AnimatePresence mode="wait"`, so the outgoing page plays
  its exit before the Sources page mounts. Cases measured the same way waits about 150 to
  170 ms before its title appears. The Sources page's own share, from its title to ready,
  is 36 to 62 ms. UIX's section 5.15 replaces the swap with an enter-only transition;
  INT should re-run this script on the merged tree, where the route is expected to fall
  well inside the budget. The route from the list to a source page stays inside one page
  and has no swap (36 to 48 ms).
- **Source page CLS fell from 0.014 to 0.002** during this measurement: the Overview's
  insights placeholder reserved 144 px where the volume, polls and cases panels take
  about 360 to 400 px at this width, so the Last test panel below moved when the insights
  arrived. The placeholder now reserves 288 px from the `xl` breakpoint and 384 px below
  it. What remains is the shell header (the release badge and the Demo mode pill, about
  0.0022) and two Overview figures whose numeral grows 6 px when the cases arrive (the KPI
  strip's shared size step, a UIF rule).
- **Sources list CLS 0.005**: about 0.0022 from the same shell header and 0.0026 from the
  table header cells moving sideways when the rows arrive (automatic column widths). No
  row moves vertically: the list renders in one frame once every read has answered.
- **Run test** paints its first "Checking" row 45 to 54 ms after the click; the first
  group's request is in flight by then.

## Load note

For the package branch's runs (2026-12-13), the sandbox had 4 shared CPUs and other packages
built and tested on it while these runs took place, so those timings are indicative (the idle
run at the top is the release figure): repeated runs moved the route figures by up to
about 40 ms and the INP figures by one or two 8 ms steps. INP below 16 ms is reported as
"under 16 ms" by the script (the event observer's threshold). The budgets are for this
sandbox on the seeded Demo; a slower laptop is slower.
