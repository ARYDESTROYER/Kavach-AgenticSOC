# Round 19 UIX: smoothness measurements

The measurement script is `measure-smoothness.mjs` beside this file (UIX SPEC section
7.3). It runs against a production build (`npm run build:app`, stamped) served by
`vite preview` over a seeded Demo backend, never the Vite dev server:

```bash
cd webui && TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
  TLSOC_BUILD_DATE=2026-12-12T00:00:00Z npm run build:app
BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
node docs/research/2026-12-round19/ui/measure-smoothness.mjs --url http://127.0.0.1:<web> \
  --themes light,dark --runs 5 --axe --reduced-motion
node docs/research/2026-12-round19/ui/measure-smoothness.mjs --url http://127.0.0.1:<web> \
  --themes light,dark --runs 5 --scale --pages overview,standup,cases,case_manager,investigate,audit
```

`--report a.json,b.json` merges earlier result files without a browser (a later file's
pages replace an earlier file's) and recomputes the budget failures. The budgets are in
the SPEC (7.3) and in the script (`BUDGETS`); only a UIX page's budget sets the exit code.

**The release figures are the first section below, "Integrated tree on an idle machine
(2026-12-14)".** The sections after it (Before, After, Part 2 and the Review fix round) were
measured on 2026-12-13 on a sandbox whose 4 CPUs were shared with three other agents building
and testing at the same time (the load average is recorded with each run); they are the
package's history, and their figures are indicative.

## Integrated tree on an idle machine (2026-12-14)

The integrated Round 19 tree, `claude/round19` at `d0f2cb5f`, built stamped as CI builds it
(`TLSOC_RELEASE_CHANNEL=testing`, `TLSOC_BUILD_SHA` the commit,
`TLSOC_BUILD_DATE=2026-12-14T00:00:00Z`; entry chunk 316,622 B) and served by `vite preview`
over the seeded Demo backend (80 cases, 3 of them Event activity). The machine has 4 CPUs and
ran nothing else: no build, test suite or other Demo. The recipe is the one above, with
`--label idle-main` and `--label idle-scale`; 1x CPU, 5 runs (medians), both themes, the main
run with `--axe --reduced-motion` over all 33 pages.

Load average (1 minute, sampled every 15 seconds): 0.15 when the main run started at 00:27:08Z
and 0.37 to 2.19 while it ran; 0.44 when the scale run started at 00:44:46Z and 0.44 to 1.68
while it ran; 0.32 when the repeat below started at 00:50:18Z and 0.75 to 2.06 while it ran.
The load during a run is the measurement itself (Chromium, the Demo backend and `vite
preview`).

Summary:

- **axe:** 0 violations on all 33 pages and the 12 overlays, both themes, the open Approvals
  "Group" select included (the shared `ui/select.tsx` now makes the page inert while a list is
  open, so `aria-hidden-focus` is gone).
- **Reduced motion:** 0 non-identity samples and 0 CSS transform animations on every surface
  (the 33 routes, the Audit inspector, the rule sheet and the command palette), both themes.
- **Demo column, UIX budgets:** every UIX page is inside its budgets except two route headers
  at the line in the main run, Knowledge 101 ms (light) and Overview 110 ms (dark) against
  100. Both are run-to-run spread, not a fixed cost: their single runs read 73 to 139 ms and
  44 to 134 ms, and a repeat of both reads Overview 58 to 60 ms and Knowledge 97 to 104 ms.
  Cases (118 to 158 ms against 100 on the shared machine) reads 47 to 62 ms in the main run and
  93 to 102 ms in the repeat (single runs 38 to 172 ms); its INP 96 to 112 ms against 120.
  The Sources, Logs, Case Manager and Runbooks route timings are inside the every-page
  budgets.
- **Every-page budgets (reported, never gating):** Chat CLS 0.102 (both themes, every run) and
  Runbooks CLS 0.106 (light) and 0.095 (dark; single runs 0.047 to 0.106) against 0.1.
- **Scale column (2,000 cases, 500 audit rows a page):** cold ready of Cases 412 ms (light) and
  498 ms (dark), and of Standup 407 ms (dark), against 400; every other scale figure is inside
  its budget (the other cold loads read 280 to 467 ms). The repeat reads Cases 382 to 497 ms
  and Standup 431 to 498 ms; there the Cases INP at scale reads 120 to 128 ms against 120 and
  its route header 62 to 106 ms against 100.

### Demo column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 314 | 52 | 105 | 0.000 | 65 | 15 |  | loader 5 |
| dashboards | UIX | 129 | 36 | 40 | 0.018 | 0 | 0 |  | busy 5 |
| standup | UIX | 315 | 39 | 75 | 0.000 | 51 | 1 |  | loader 5 |
| cases | UIX | 300 | 47 | 108 | 0.000 | 82 | 32 | 96 | loader 5 |
| case_manager | EVR | 278 | 60 | 174 | 0.025 | 0 | 0 | 56 | loader 5 |
| campaigns | UIX | 169 | 43 | 46 | 0.000 | 0 | 0 |  | loader 5 |
| logs | EVT | 201 | 50 | 144 | 0.000 | 51 | 1 | 144 | loader 5 |
| chat | backlog | 208 | 48 | 52 | 0.102 | 0 | 0 |  | loader 5 |
| investigate | UIX | 197 | 41 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| reports | backlog | 192 | 45 | 48 | 0.000 | 0 | 0 |  | loader 5 |
| approvals | UIX | 164 | 39 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| knowledge | UIX | 278 | 101 | 112 | 0.000 | 91 | 41 |  | loader 5 |
| runbooks | TRIAL | 277 | 57 | 90 | 0.106 | 0 | 0 |  | busy 1, loader 4 |
| memory | UIX | 159 | 44 | 47 | 0.000 | 0 | 0 |  | loader 5 |
| personas | UIX | 185 | 36 | 39 | 0.000 | 0 | 0 |  | loader 5 |
| metrics | UIX | 257 | 61 | 87 | 0.000 | 0 | 0 |  | loader 5 |
| team | UIX | 194 | 41 | 47 | 0.000 | 0 | 0 |  | loader 5 |
| effectiveness | UIX | 258 | 40 | 73 | 0.002 | 0 | 0 |  | loader 5 |
| cost | UIX | 242 | 47 | 66 | 0.000 | 0 | 0 |  | loader 5 |
| models | UIX | 245 | 79 | 88 | 0.000 | 73 | 23 |  | loader 5 |
| baseline | UIX | 186 | 34 | 39 | 0.000 | 0 | 0 |  | loader 5 |
| jobs | backlog | 163 | 42 | 46 | 0.000 | 0 | 0 |  | loader 5 |
| inbox | UIX | 181 | 44 | 51 | 0.000 | 0 | 0 |  | loader 5 |
| whats_new | UIX | 189 | 48 | 52 | 0.000 | 0 | 0 |  | loader 5 |
| sources | SRC | 288 | 67 | 80 | 0.003 | 0 | 0 |  | loader 5 |
| audit | UIX | 279 | 69 | 102 | 0.001 | 53 | 3 |  | loader 5 |
| tuning | UIX | 291 | 51 | 66 | 0.010 | 0 | 0 |  | busy 5 |
| settings | backlog | 220 | 39 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| settings_rules | backlog | 235 | 47 | 54 | 0.000 | 0 | 0 |  | loader 5 |
| users | UIX | 250 | 39 | 51 | 0.001 | 0 | 0 |  | loader 5 |
| roles | UIX | 272 | 48 | 61 | 0.000 | 0 | 0 |  | loader 5 |
| docs | UIX | 109 | 40 | 44 | 0.000 | 0 | 0 |  | loader 5 |
| account | backlog | 315 | 86 | 103 | 0.000 | 72 | 22 |  | loader 5 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 368 | 110 | 138 | 0.000 | 92 | 42 |  | loader 5 |
| dashboards | UIX | 157 | 44 | 49 | 0.018 | 0 | 0 |  | busy 5 |
| standup | UIX | 290 | 47 | 81 | 0.000 | 62 | 12 |  | loader 5 |
| cases | UIX | 325 | 62 | 145 | 0.000 | 90 | 40 | 112 | loader 5 |
| case_manager | EVR | 249 | 62 | 173 | 0.025 | 0 | 0 | 72 | loader 5 |
| campaigns | UIX | 160 | 41 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| logs | EVT | 202 | 51 | 154 | 0.000 | 0 | 0 | 160 | loader 5 |
| chat | backlog | 193 | 41 | 45 | 0.102 | 0 | 0 |  | loader 5 |
| investigate | UIX | 203 | 38 | 42 | 0.000 | 0 | 0 |  | loader 5 |
| reports | backlog | 176 | 46 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| approvals | UIX | 150 | 40 | 45 | 0.001 | 0 | 0 |  | loader 5 |
| knowledge | UIX | 253 | 78 | 89 | 0.000 | 81 | 31 |  | loader 5 |
| runbooks | TRIAL | 269 | 51 | 74 | 0.095 | 0 | 0 |  | busy 2, loader 3 |
| memory | UIX | 157 | 44 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| personas | UIX | 174 | 39 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| metrics | UIX | 224 | 54 | 80 | 0.000 | 0 | 0 |  | loader 5 |
| team | UIX | 173 | 46 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| effectiveness | UIX | 257 | 44 | 57 | 0.002 | 0 | 0 |  | loader 5 |
| cost | UIX | 205 | 49 | 55 | 0.000 | 0 | 0 |  | loader 5 |
| models | UIX | 240 | 60 | 67 | 0.000 | 0 | 0 |  | loader 5 |
| baseline | UIX | 163 | 38 | 42 | 0.000 | 0 | 0 |  | loader 5 |
| jobs | backlog | 165 | 38 | 41 | 0.000 | 0 | 0 |  | loader 5 |
| inbox | UIX | 183 | 40 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| whats_new | UIX | 145 | 51 | 54 | 0.000 | 0 | 0 |  | loader 5 |
| sources | SRC | 210 | 49 | 58 | 0.003 | 0 | 0 |  | loader 5 |
| audit | UIX | 216 | 57 | 81 | 0.001 | 0 | 0 |  | loader 5 |
| tuning | UIX | 276 | 46 | 56 | 0.010 | 0 | 0 |  | busy 5 |
| settings | backlog | 180 | 43 | 48 | 0.000 | 0 | 0 |  | loader 5 |
| settings_rules | backlog | 204 | 37 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| users | UIX | 201 | 38 | 43 | 0.001 | 0 | 0 |  | loader 5 |
| roles | UIX | 222 | 45 | 53 | 0.000 | 0 | 0 |  | loader 5 |
| docs | UIX | 95 | 41 | 44 | 0.000 | 0 | 0 |  | loader 5 |
| account | backlog | 283 | 82 | 93 | 0.000 | 80 | 30 |  | loader 5 |

#### Budget failures (every page)

| Page | Column | Measure | Value | Budget | UIX page |
|---|---|---|---|---|---|
| knowledge | Demo light | routeHeader | 101 | 100 | yes |
| overview | Demo dark | routeHeader | 110 | 100 | yes |
| chat | Demo light | cls | 0.102 | 0.1 | no |
| chat | Demo dark | cls | 0.102 | 0.1 | no |
| runbooks | Demo light | cls | 0.106 | 0.1 | no |

### Scale column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 467 | 54 | 157 | 0.000 | 58 | 8 |  | loader 5 |
| standup | UIX | 396 | 40 | 77 | 0.000 | 0 | 0 |  | loader 5 |
| cases | UIX | 412 | 51 | 137 | 0.000 | 81 | 31 | 96 | loader 5 |
| case_manager | EVR | 403 | 97 | 170 | 0.025 | 58 | 8 | 64 | loader 5 |
| investigate | UIX | 320 | 42 | 45 | 0.000 | 0 | 0 |  | loader 5 |
| audit | UIX | 297 | 84 | 149 | 0.001 | 51 | 1 | 88 | loader 5 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 419 | 68 | 147 | 0.000 | 58 | 8 |  | loader 5 |
| standup | UIX | 407 | 41 | 95 | 0.000 | 0 | 0 |  | loader 5 |
| cases | UIX | 498 | 51 | 133 | 0.000 | 111 | 61 | 120 | loader 5 |
| case_manager | EVR | 403 | 93 | 170 | 0.025 | 54 | 4 | 56 | loader 5 |
| investigate | UIX | 330 | 40 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| audit | UIX | 280 | 76 | 157 | 0.001 | 51 | 1 | 88 | loader 5 |

#### Budget failures (every page)

| Page | Column | Measure | Value | Budget | UIX page |
|---|---|---|---|---|---|
| cases | scale light | coldReady | 412 | 400 | yes |
| cases | scale dark | coldReady | 498 | 400 | yes |
| standup | scale dark | coldReady | 407 | 400 | yes |

### Repeat of the pages at the line

The same recipe again on the pages at or over a line (labels `idle-repeat` and
`idle-scale-repeat`), 5 runs each, both themes.

Demo column:

| Page | Theme | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP |
|---|---|---|---|---|---|---|---|---|
| cases | light | 320 | 102 | 124 | 0.000 | 89 | 39 | 112 |
| cases | dark | 301 | 93 | 133 | 0.000 | 87 | 37 | 112 |
| knowledge | light | 273 | 97 | 120 | 0.000 | 80 | 30 |  |
| knowledge | dark | 291 | 104 | 122 | 0.000 | 79 | 29 |  |
| overview | light | 341 | 60 | 108 | 0.000 | 78 | 28 |  |
| overview | dark | 327 | 58 | 108 | 0.000 | 68 | 18 |  |

Scale column:

| Page | Theme | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP |
|---|---|---|---|---|---|---|---|---|
| cases | light | 382 | 106 | 145 | 0.000 | 81 | 31 | 120 |
| cases | dark | 497 | 62 | 132 | 0.000 | 111 | 61 | 128 |
| standup | light | 431 | 45 | 88 | 0.000 | 0 | 0 |  |
| standup | dark | 498 | 33 | 80 | 0.000 | 71 | 21 |  |

### Reading the idle run

- **Route headers at the line (Knowledge, Overview, Cases).** Each page's route header spreads
  widely from run to run (single runs: Knowledge 73 to 139 ms, Overview 44 to 134 ms, Cases 38
  to 172 ms), so a median of 5 can land on either side of 100: the medians over the two runs
  are Knowledge 78 to 104 ms, Overview 52 to 110 ms and Cases 47 to 102 ms. No median is over
  by more than that spread. These three pages have the largest first renders of the UIX pages
  (a longest task of 65 to 92 ms on a cold load).
- **Cold ready at scale (Cases, Standup).** The last signal is the loader in every run and the
  main thread is not the bottleneck (blocking time at most 84 ms). A probe of the resource
  timings shows two costs inside the measured load. Cases asks for its first page
  (`/api/cases?limit=200`), and the generator answers 200 full case documents, 839 KB (312 KB
  for the Demo's 80 cases), in 37 to 108 ms through `page.route`; the five count reads start
  after it lands. Standup reads no generated data, yet its two Standup reads start at 349 to
  410 ms in the scale context against 201 to 336 ms in the Demo column: with a context route
  in place, every request of the page passes through Playwright's interception. The Demo
  column's cold loads of the same pages are 290 to 325 ms. The figure cannot separate the
  harness's share from the product's; the product's is the size of the case list page, which
  the compact row projection for the case list (ROADMAP, Round 19 follow-ups, Event routing)
  would shrink.
- **Chat CLS 0.102 (a backlog page).** The start screen is drawn top-anchored (y = 124) in the
  first frame and then moves to the bottom of the column (0.075); when the starters and the
  "Since ..." catch-up line arrive, the stack grows upward (0.025). The shared-machine before run
  read 0.104 to 0.105.
- **Runbooks CLS 0.095 to 0.106 (a TRIAL page).** In the first frames the library table moves
  up about 156 px when what sits above it settles, the "Rules with no runbook" line is drawn
  below the table for one frame and removed, and the table's columns move sideways as the rows
  arrive (automatic column widths).
- **Compared with the shared machine** (the Review fix round below): Cases route header 118 to
  158 ms became 47 to 102 ms, its route ready 143 to 235 ms became 108 to 145 ms and its INP 120
  to 176 ms became 96 to 112 ms; the Knowledge cold ready 391 to 424 ms became 253 to 291 ms;
  the Overview cold ready 475 to 524 ms became 314 to 368 ms; the Audit INP at scale 120 to
  128 ms became 88 ms; the scale cold loads 413 to 741 ms became 280 to 498 ms.

## Before (UIX base)

The UIX base: `claude/round19` at `c7088cbd` plus UIX part 1 (backend only), built
stamped (entry chunk 318,103 B). Measured 2026-12-13T04:21:21.544Z (before), 1x CPU, 3 runs, Demo column. Load average during
the run: 3.7 to 7.6 (from 2.6 for the re-run of Tuning and What's new). Tuning and What's
new were re-measured after two script fixes (Tuning's ready selector; What's new is reached
from Memory, not from itself), merged with `--report`.

### Demo column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 745 | 335 | 408 | 0.002 | 239 | 192 |  | loader 3 |
| dashboards | UIX | 426 | 260 | 265 | 0.020 | 65 | 15 |  | busy 3 |
| standup | UIX | 531 | 282 | 298 | 0.002 | 101 | 75 |  | loader 3 |
| cases | UIX | 545 | 398 | 465 | 0.065 | 127 | 110 | 176 | loader 3 |
| case_manager | EVR | 511 | 360 | 458 | 0.027 | 87 | 79 | 104 | loader 3 |
| campaigns | UIX | 268 | 288 | 296 | 0.002 | 0 | 0 |  | loader 3 |
| logs | EVT | 837 | 480 | 519 | 0.016 | 264 | 356 | 48 | loader 3 |
| chat | backlog | 437 | 300 | 376 | 0.104 | 0 | 0 |  | loader 3 |
| investigate | UIX | 343 | 263 | 272 | 0.002 | 65 | 15 |  | loader 3 |
| reports | backlog | 399 | 247 | 253 | 0.002 | 0 | 0 |  | loader 3 |
| approvals | UIX | 310 | 284 | 292 | 0.003 | 57 | 7 |  | loader 3 |
| knowledge | UIX | 491 | 313 | 345 | 0.002 | 153 | 132 |  | loader 3 |
| runbooks | TRIAL | 701 | 257 | 268 | 0.056 | 104 | 54 |  | busy 2, loader 1 |
| memory | UIX | 205 | 257 | 266 | 0.002 | 0 | 0 |  | loader 3 |
| personas | UIX | 237 | 248 | 255 | 0.002 | 0 | 0 |  | loader 3 |
| metrics | UIX | 535 | 273 | 291 | 0.002 | 69 | 19 |  | loader 3 |
| team | UIX | 344 | 287 | 296 | 0.002 | 60 | 10 |  | loader 3 |
| effectiveness | UIX | 435 | 266 | 278 | 0.114 | 69 | 28 |  | loader 3 |
| cost | UIX | 377 | 264 | 275 | 0.002 | 68 | 35 |  | loader 3 |
| models | UIX | 434 | 249 | 260 | 0.002 | 101 | 76 |  | loader 3 |
| baseline | UIX | 270 | 256 | 262 | 0.002 | 0 | 0 |  | loader 3 |
| jobs | backlog | 272 | 257 | 262 | 0.002 | 54 | 4 |  | loader 3 |
| inbox | UIX | 274 | 260 | 268 | 0.002 | 0 | 0 |  | loader 3 |
| whats_new | UIX | 140 | 253 | 258 | 0.002 | 0 | 0 |  | loader 3 |
| sources | SRC | 334 | 260 | 265 | 0.105 | 60 | 10 |  | loader 3 |
| audit | UIX | 439 | 285 | 301 | 0.004 | 61 | 14 |  | loader 3 |
| tuning | UIX | 247 | 260 | 278 | 0.012 | 0 | 0 |  | busy 3 |
| settings | backlog | 520 | 271 | 276 | 0.002 | 105 | 55 |  | loader 3 |
| settings_rules | backlog | 421 | 262 | 273 | 0.002 | 75 | 31 |  | loader 3 |
| users | UIX | 587 | 264 | 280 | 0.003 | 91 | 41 |  | loader 3 |
| roles | UIX | 462 | 259 | 267 | 0.089 | 59 | 9 |  | loader 3 |
| docs | UIX | 150 | 259 | 267 | 0.021 | 0 | 0 |  | loader 3 |
| account | backlog | 453 | 277 | 319 | 0.002 | 118 | 86 |  | loader 3 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 488 | 373 | 417 | 0.002 | 143 | 102 |  | loader 3 |
| dashboards | UIX | 359 | 244 | 249 | 0.020 | 0 | 0 |  | busy 3 |
| standup | UIX | 316 | 249 | 256 | 0.002 | 54 | 4 |  | loader 3 |
| cases | UIX | 350 | 258 | 265 | 0.065 | 91 | 41 | 104 | loader 3 |
| case_manager | EVR | 259 | 278 | 314 | 0.069 | 53 | 3 | 88 | loader 3 |
| campaigns | UIX | 171 | 252 | 256 | 0.002 | 0 | 0 |  | loader 3 |
| logs | EVT | 254 | 266 | 298 | 0.016 | 80 | 30 | 40 | loader 3 |
| chat | backlog | 210 | 251 | 255 | 0.105 | 0 | 0 |  | loader 3 |
| investigate | UIX | 206 | 250 | 254 | 0.002 | 0 | 0 |  | loader 3 |
| reports | backlog | 322 | 251 | 254 | 0.002 | 0 | 0 |  | loader 3 |
| approvals | UIX | 311 | 256 | 261 | 0.002 | 58 | 8 |  | loader 3 |
| knowledge | UIX | 542 | 327 | 336 | 0.002 | 121 | 71 |  | loader 3 |
| runbooks | TRIAL | 411 | 327 | 357 | 0.056 | 67 | 17 |  | busy 1, loader 2 |
| memory | UIX | 477 | 267 | 277 | 0.002 | 93 | 43 |  | loader 3 |
| personas | UIX | 285 | 254 | 264 | 0.002 | 0 | 0 |  | loader 3 |
| metrics | UIX | 321 | 250 | 253 | 0.002 | 53 | 3 |  | loader 3 |
| team | UIX | 263 | 254 | 259 | 0.002 | 0 | 0 |  | loader 3 |
| effectiveness | UIX | 328 | 261 | 267 | 0.114 | 0 | 0 |  | loader 3 |
| cost | UIX | 223 | 259 | 264 | 0.002 | 0 | 0 |  | loader 3 |
| models | UIX | 257 | 269 | 280 | 0.002 | 60 | 10 |  | loader 3 |
| baseline | UIX | 158 | 259 | 266 | 0.002 | 0 | 0 |  | loader 3 |
| jobs | backlog | 182 | 258 | 262 | 0.002 | 0 | 0 |  | loader 3 |
| inbox | UIX | 197 | 260 | 277 | 0.002 | 0 | 0 |  | loader 3 |
| whats_new | UIX | 230 | 252 | 258 | 0.002 | 61 | 11 |  | loader 3 |
| sources | SRC | 581 | 283 | 294 | 0.106 | 68 | 29 |  | loader 3 |
| audit | UIX | 508 | 304 | 309 | 0.003 | 70 | 20 |  | loader 3 |
| tuning | UIX | 409 | 258 | 266 | 0.012 | 52 | 3 |  | busy 3 |
| settings | backlog | 197 | 257 | 265 | 0.002 | 0 | 0 |  | loader 3 |
| settings_rules | backlog | 410 | 280 | 297 | 0.002 | 100 | 68 |  | loader 3 |
| users | UIX | 520 | 259 | 263 | 0.003 | 85 | 35 |  | loader 3 |
| roles | UIX | 414 | 256 | 260 | 0.089 | 60 | 10 |  | loader 3 |
| docs | UIX | 138 | 269 | 274 | 0.002 | 0 | 0 |  | loader 3 |
| account | backlog | 564 | 349 | 377 | 0.002 | 157 | 129 |  | loader 3 |

#### axe, light

| Surface | Violations (nodes) |
|---|---|
| overview | 0 |
| dashboards | 0 |
| standup | 0 |
| cases | 0 |
| case_manager | 0 |
| campaigns | 0 |
| logs | 0 |
| chat | 0 |
| investigate | 0 |
| reports | 0 |
| approvals | 0 |
| knowledge | 0 |
| runbooks | 0 |
| memory | 0 |
| personas | 0 |
| metrics | 0 |
| team | 0 |
| effectiveness | 0 |
| cost | 0 |
| models | 0 |
| baseline | 0 |
| jobs | 0 |
| inbox | 0 |
| whats_new | 0 |
| sources | 0 |
| audit | 0 |
| tuning | target-size (10) |
| settings | 0 |
| settings_rules | 0 |
| users | 0 |
| roles | 0 |
| docs | 0 |
| account | 0 |
| overlay: audit_inspector | 0 |
| overlay: rule_sheet | 0 |
| overlay: team_person_sheet | 0 |
| overlay: metric_samples_sheet | 0 |
| overlay: range_custom | not measured (overlay not found) |
| overlay: range_custom_error | not measured (overlay not found) |
| overlay: release_popover | 0 |
| overlay: filter_sheet_whats_new | not measured (overlay not found) |
| overlay: filter_sheet_tuning | not measured (overlay not found) |
| overlay: filter_sheet_models | not measured (overlay not found) |
| overlay: approvals_group_open | not measured (overlay not found) |
| overlay: phone_controls_sheet | 0 |

#### axe, dark

| Surface | Violations (nodes) |
|---|---|
| overview | 0 |
| dashboards | 0 |
| standup | 0 |
| cases | 0 |
| case_manager | 0 |
| campaigns | 0 |
| logs | 0 |
| chat | 0 |
| investigate | 0 |
| reports | 0 |
| approvals | 0 |
| knowledge | 0 |
| runbooks | 0 |
| memory | 0 |
| personas | 0 |
| metrics | 0 |
| team | 0 |
| effectiveness | 0 |
| cost | 0 |
| models | 0 |
| baseline | 0 |
| jobs | 0 |
| inbox | 0 |
| whats_new | 0 |
| sources | 0 |
| audit | 0 |
| tuning | target-size (10) |
| settings | 0 |
| settings_rules | 0 |
| users | 0 |
| roles | 0 |
| docs | 0 |
| account | 0 |
| overlay: audit_inspector | 0 |
| overlay: rule_sheet | 0 |
| overlay: team_person_sheet | 0 |
| overlay: metric_samples_sheet | 0 |
| overlay: range_custom | not measured (overlay not found) |
| overlay: range_custom_error | not measured (overlay not found) |
| overlay: release_popover | 0 |
| overlay: filter_sheet_whats_new | not measured (overlay not found) |
| overlay: filter_sheet_tuning | not measured (overlay not found) |
| overlay: filter_sheet_models | not measured (overlay not found) |
| overlay: approvals_group_open | not measured (overlay not found) |
| overlay: phone_controls_sheet | 0 |

#### Reduced motion, light

| Surface | Samples | Non-identity samples | CSS transform animations |
|---|---|---|---|
| overview | 0 | 0 | 0 |
| dashboards | 0 | 0 | 0 |
| standup | 0 | 0 | 0 |
| cases | 0 | 0 | 0 |
| case_manager | 0 | 0 | 0 |
| campaigns | 0 | 0 | 0 |
| logs | 0 | 0 | 0 |
| chat | 0 | 0 | 0 |
| investigate | 0 | 0 | 0 |
| reports | 0 | 0 | 0 |
| approvals | 0 | 0 | 0 |
| knowledge | 0 | 0 | 0 |
| runbooks | 0 | 0 | 0 |
| memory | 0 | 0 | 0 |
| personas | 0 | 0 | 0 |
| metrics | 0 | 0 | 0 |
| team | 0 | 0 | 0 |
| effectiveness | 0 | 0 | 0 |
| cost | 0 | 0 | 0 |
| models | 0 | 0 | 0 |
| baseline | 0 | 0 | 0 |
| jobs | 0 | 0 | 0 |
| inbox | 0 | 0 | 0 |
| whats_new | 0 | 0 | 0 |
| sources | 0 | 0 | 0 |
| audit | 0 | 0 | 0 |
| tuning | 0 | 0 | 0 |
| settings | 0 | 0 | 0 |
| settings_rules | 0 | 0 | 0 |
| users | 0 | 0 | 0 |
| roles | 0 | 0 | 0 |
| docs | 0 | 0 | 0 |
| account | 0 | 0 | 0 |
| overlay: audit_inspector | 0 | 0 | 0 |
| overlay: rule_sheet | 7 | 0 | 0 |
| overlay: command_palette | 6 | 0 | 0 |

#### Reduced motion, dark

| Surface | Samples | Non-identity samples | CSS transform animations |
|---|---|---|---|
| overview | 0 | 0 | 0 |
| dashboards | 0 | 0 | 0 |
| standup | 0 | 0 | 0 |
| cases | 0 | 0 | 0 |
| case_manager | 0 | 0 | 0 |
| campaigns | 0 | 0 | 0 |
| logs | 0 | 0 | 0 |
| chat | 0 | 0 | 0 |
| investigate | 0 | 0 | 0 |
| reports | 0 | 0 | 0 |
| approvals | 0 | 0 | 0 |
| knowledge | 0 | 0 | 0 |
| runbooks | 0 | 0 | 0 |
| memory | 0 | 0 | 0 |
| personas | 0 | 0 | 0 |
| metrics | 0 | 0 | 0 |
| team | 0 | 0 | 0 |
| effectiveness | 0 | 0 | 0 |
| cost | 0 | 0 | 0 |
| models | 0 | 0 | 0 |
| baseline | 0 | 0 | 0 |
| jobs | 0 | 0 | 0 |
| inbox | 0 | 0 | 0 |
| whats_new | 0 | 0 | 0 |
| sources | 0 | 0 | 0 |
| audit | 0 | 0 | 0 |
| tuning | 0 | 0 | 0 |
| settings | 0 | 0 | 0 |
| settings_rules | 0 | 0 | 0 |
| users | 0 | 0 | 0 |
| roles | 0 | 0 | 0 |
| docs | 0 | 0 | 0 |
| account | 0 | 0 | 0 |
| overlay: audit_inspector | 0 | 0 | 0 |
| overlay: rule_sheet | 8 | 0 | 0 |
| overlay: command_palette | 5 | 0 | 0 |

#### Budget failures (UIX pages only; summary)

| Column | Measure | UIX pages over budget |
|---|---|---|
| Demo | cls | 5: cases, dashboards, docs, effectiveness, roles |
| Demo | coldReady | 13: audit, cases, dashboards, effectiveness, knowledge, memory, metrics, models, overview, roles, standup, tuning, users |
| Demo | inp | 1: cases |
| Demo | longTask | 2: knowledge, overview |
| Demo | routeHeader | 23: approvals, audit, baseline, campaigns, cases, cost, dashboards, docs, effectiveness, inbox, investigate, knowledge, memory, metrics, models, overview, personas, roles, standup, team, tuning, users, whats_new |
| Demo | routeReady | 23: approvals, audit, baseline, campaigns, cases, cost, dashboards, docs, effectiveness, inbox, investigate, knowledge, memory, metrics, models, overview, personas, roles, standup, team, tuning, users, whats_new |
| Demo | tbt | 3: cases, knowledge, overview |
| axe | target-size | 1: tuning |

### Scale column

Measured 2026-12-13T04:16:46.083Z (before), 1x CPU, 3 runs, scale column (2,000 cases, 500 audit rows per page).

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 951 | 366 | 401 | 0.002 | 143 | 149 |  | loader 3 |
| standup | UIX | 655 | 306 | 329 | 0.002 | 62 | 12 |  | loader 3 |
| cases | UIX | 1393 | 330 | 384 | 0.105 | 273 | 541 | 160 | loader 3 |
| case_manager | EVR | 592 | 291 | 398 | 0.027 | 94 | 49 | 96 | loader 3 |
| investigate | UIX | 384 | 252 | 257 | 0.002 | 0 | 0 |  | loader 3 |
| audit | UIX | 746 | 579 | 628 | 0.003 | 259 | 222 | 152 | loader 3 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 664 | 300 | 337 | 0.002 | 134 | 84 |  | loader 3 |
| standup | UIX | 683 | 256 | 268 | 0.002 | 78 | 28 |  | loader 3 |
| cases | UIX | 758 | 335 | 386 | 0.105 | 116 | 66 | 128 | loader 3 |
| case_manager | EVR | 841 | 318 | 498 | 0.027 | 92 | 160 | 112 | loader 3 |
| investigate | UIX | 374 | 250 | 255 | 0.002 | 0 | 0 |  | loader 3 |
| audit | UIX | 537 | 416 | 432 | 0.006 | 209 | 160 | 96 | loader 3 |

#### Budget failures (UIX pages only; summary)

| Column | Measure | UIX pages over budget |
|---|---|---|
| scale | cls | 1: cases |
| scale | coldReady | 4: audit, cases, overview, standup |
| scale | inp | 2: audit, cases |
| scale | longTask | 2: audit, cases |
| scale | routeHeader | 5: audit, cases, investigate, overview, standup |
| scale | routeReady | 5: audit, cases, investigate, overview, standup |
| scale | tbt | 3: audit, cases, overview |

## After (UIX P0)

The same recipe on `r19/uix` after P0 (a) to (g) (commits `a0f23542` to `2425d38c`, plus the Cases fix made in
(g)), built stamped (entry chunk 314,907 B, 3,196 B under the base). The whole Demo column was measured from
05:05Z (load average 5.4 falling to 2.4) and the scale column from 05:17Z (2.4 to 2.2); after the Cases fix below,
Cases and Audit were measured again from 05:26Z (load 3.3 to 3.0, with the Audit custom range overlays the script
now opens) and merged with `--report`, so their rows come from the second run. 1x CPU, 3 runs, both themes.

What changed, against the before tables:

- **Route header and route ready.** The route transition enters only (no exit animation and no
  `AnimatePresence` wait), so a route's header shows in 37 to 160 ms (before: 244 to 480 ms) on every page but
  Overview's light run (315 ms, its own heavy first render).
- **Cases.** CLS 0.065 to 0.000: the strip, the filter band and (in Demo mode) the Demo line hold their places
  through the first load. A probe of the layout shifts showed the band and the Demo line, mounted only once the
  rows arrived, pushing the table 70 px down (0.0241). Cold ready 545 to 376 ms (light).
- **axe.** 0 violations on every page and every measured overlay, both themes (before: Auto-tuning
  `target-size`, 10 nodes; now `RuleLink target="block"`).
- **Reduced motion.** No transform changes between frames and no CSS transform animations on any surface.

### Demo column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 1020 | 315 | 416 | 0.000 | 277 | 299 |  | loader 3 |
| dashboards | UIX | 556 | 46 | 55 | 0.018 | 86 | 36 |  | busy 3 |
| standup | UIX | 473 | 63 | 177 | 0.000 | 65 | 17 |  | loader 3 |
| cases | UIX | 376 | 115 | 184 | 0.000 | 94 | 44 | 112 | loader 3 |
| case_manager | EVR | 570 | 123 | 535 | 0.040 | 132 | 145 | 136 | loader 3 |
| campaigns | UIX | 388 | 56 | 63 | 0.000 | 68 | 18 |  | loader 3 |
| logs | EVT | 542 | 160 | 181 | 0.015 | 181 | 150 | 48 | loader 3 |
| chat | backlog | 397 | 91 | 128 | 0.103 | 0 | 0 |  | loader 3 |
| investigate | UIX | 375 | 47 | 50 | 0.000 | 0 | 0 |  | loader 3 |
| reports | backlog | 228 | 41 | 48 | 0.000 | 0 | 0 |  | loader 3 |
| approvals | UIX | 261 | 47 | 50 | 0.000 | 0 | 0 |  | loader 3 |
| knowledge | UIX | 435 | 103 | 151 | 0.000 | 140 | 104 |  | loader 3 |
| runbooks | TRIAL | 337 | 67 | 112 | 0.054 | 0 | 0 |  | loader 1, busy 2 |
| memory | UIX | 265 | 41 | 46 | 0.000 | 0 | 0 |  | loader 3 |
| personas | UIX | 204 | 37 | 45 | 0.000 | 0 | 0 |  | loader 3 |
| metrics | UIX | 231 | 48 | 83 | 0.000 | 0 | 0 |  | loader 3 |
| team | UIX | 163 | 45 | 56 | 0.000 | 0 | 0 |  | loader 3 |
| effectiveness | UIX | 236 | 60 | 66 | 0.138 | 0 | 0 |  | loader 3 |
| cost | UIX | 320 | 63 | 81 | 0.000 | 0 | 0 |  | loader 3 |
| models | UIX | 279 | 82 | 102 | 0.000 | 71 | 21 |  | loader 3 |
| baseline | UIX | 156 | 40 | 44 | 0.000 | 0 | 0 |  | loader 3 |
| jobs | backlog | 191 | 43 | 49 | 0.000 | 0 | 0 |  | loader 3 |
| inbox | UIX | 213 | 45 | 55 | 0.000 | 0 | 0 |  | loader 3 |
| whats_new | UIX | 139 | 51 | 55 | 0.000 | 0 | 0 |  | loader 3 |
| sources | SRC | 219 | 60 | 65 | 0.000 | 0 | 0 |  | loader 3 |
| audit | UIX | 275 | 40 | 79 | 0.002 | 0 | 0 |  | loader 3 |
| tuning | UIX | 278 | 54 | 73 | 0.010 | 0 | 0 |  | busy 3 |
| settings | backlog | 247 | 39 | 61 | 0.000 | 0 | 0 |  | loader 3 |
| settings_rules | backlog | 340 | 54 | 59 | 0.000 | 59 | 9 |  | loader 3 |
| users | UIX | 273 | 46 | 54 | 0.001 | 0 | 0 |  | loader 3 |
| roles | UIX | 263 | 49 | 54 | 0.087 | 0 | 0 |  | loader 3 |
| docs | UIX | 114 | 39 | 55 | 0.020 | 0 | 0 |  | loader 3 |
| account | backlog | 313 | 106 | 126 | 0.000 | 124 | 74 |  | loader 3 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 415 | 133 | 152 | 0.000 | 119 | 69 |  | loader 3 |
| dashboards | UIX | 165 | 40 | 44 | 0.018 | 0 | 0 |  | busy 3 |
| standup | UIX | 374 | 50 | 121 | 0.000 | 0 | 0 |  | loader 3 |
| cases | UIX | 393 | 107 | 218 | 0.000 | 85 | 35 | 128 | loader 3 |
| case_manager | EVR | 296 | 73 | 183 | 0.025 | 55 | 6 | 104 | loader 3 |
| campaigns | UIX | 241 | 40 | 46 | 0.000 | 0 | 0 |  | loader 3 |
| logs | EVT | 386 | 42 | 143 | 0.015 | 132 | 88 | 48 | loader 3 |
| chat | backlog | 277 | 57 | 74 | 0.102 | 0 | 0 |  | loader 3 |
| investigate | UIX | 312 | 37 | 41 | 0.000 | 0 | 0 |  | loader 3 |
| reports | backlog | 222 | 43 | 47 | 0.000 | 0 | 0 |  | loader 3 |
| approvals | UIX | 261 | 38 | 43 | 0.001 | 60 | 10 |  | loader 3 |
| knowledge | UIX | 336 | 111 | 141 | 0.000 | 91 | 41 |  | loader 3 |
| runbooks | TRIAL | 371 | 66 | 122 | 0.054 | 0 | 0 |  | loader 2, busy 1 |
| memory | UIX | 227 | 41 | 45 | 0.000 | 0 | 0 |  | loader 3 |
| personas | UIX | 202 | 38 | 43 | 0.000 | 0 | 0 |  | loader 3 |
| metrics | UIX | 352 | 50 | 92 | 0.000 | 0 | 0 |  | loader 3 |
| team | UIX | 461 | 62 | 72 | 0.000 | 75 | 25 |  | loader 3 |
| effectiveness | UIX | 395 | 64 | 79 | 0.155 | 0 | 0 |  | loader 3 |
| cost | UIX | 361 | 67 | 85 | 0.000 | 60 | 13 |  | loader 3 |
| models | UIX | 225 | 69 | 78 | 0.000 | 0 | 0 |  | loader 3 |
| baseline | UIX | 185 | 42 | 46 | 0.000 | 0 | 0 |  | loader 3 |
| jobs | backlog | 199 | 41 | 48 | 0.000 | 0 | 0 |  | loader 3 |
| inbox | UIX | 213 | 42 | 45 | 0.000 | 0 | 0 |  | loader 3 |
| whats_new | UIX | 114 | 51 | 55 | 0.000 | 0 | 0 |  | loader 3 |
| sources | SRC | 308 | 63 | 68 | 0.104 | 0 | 0 |  | loader 3 |
| audit | UIX | 244 | 39 | 82 | 0.001 | 0 | 0 |  | loader 3 |
| tuning | UIX | 355 | 51 | 58 | 0.011 | 69 | 19 |  | busy 3 |
| settings | backlog | 267 | 38 | 49 | 0.000 | 0 | 0 |  | loader 3 |
| settings_rules | backlog | 184 | 44 | 48 | 0.000 | 0 | 0 |  | loader 3 |
| users | UIX | 233 | 39 | 50 | 0.001 | 0 | 0 |  | loader 3 |
| roles | UIX | 245 | 54 | 64 | 0.088 | 0 | 0 |  | loader 3 |
| docs | UIX | 140 | 44 | 55 | 0.000 | 0 | 0 |  | loader 3 |
| account | backlog | 531 | 100 | 106 | 0.000 | 141 | 91 |  | loader 3 |

#### axe, light

| Surface | Violations (nodes) |
|---|---|
| overview | 0 |
| dashboards | 0 |
| standup | 0 |
| cases | 0 |
| case_manager | 0 |
| campaigns | 0 |
| logs | 0 |
| chat | 0 |
| investigate | 0 |
| reports | 0 |
| approvals | 0 |
| knowledge | 0 |
| runbooks | 0 |
| memory | 0 |
| personas | 0 |
| metrics | 0 |
| team | 0 |
| effectiveness | 0 |
| cost | 0 |
| models | 0 |
| baseline | 0 |
| jobs | 0 |
| inbox | 0 |
| whats_new | 0 |
| sources | 0 |
| audit | 0 |
| tuning | 0 |
| settings | 0 |
| settings_rules | 0 |
| users | 0 |
| roles | 0 |
| docs | 0 |
| account | 0 |
| overlay: audit_inspector | 0 |
| overlay: rule_sheet | 0 |
| overlay: team_person_sheet | 0 |
| overlay: metric_samples_sheet | 0 |
| overlay: range_custom | 0 |
| overlay: range_custom_error | 0 |
| overlay: release_popover | 0 |
| overlay: filter_sheet_whats_new | not measured (overlay not found) |
| overlay: filter_sheet_tuning | not measured (overlay not found) |
| overlay: filter_sheet_models | not measured (overlay not found) |
| overlay: approvals_group_open | not measured (overlay not found) |
| overlay: phone_controls_sheet | 0 |

#### axe, dark

| Surface | Violations (nodes) |
|---|---|
| overview | 0 |
| dashboards | 0 |
| standup | 0 |
| cases | 0 |
| case_manager | 0 |
| campaigns | 0 |
| logs | 0 |
| chat | 0 |
| investigate | 0 |
| reports | 0 |
| approvals | 0 |
| knowledge | 0 |
| runbooks | 0 |
| memory | 0 |
| personas | 0 |
| metrics | 0 |
| team | 0 |
| effectiveness | 0 |
| cost | 0 |
| models | 0 |
| baseline | 0 |
| jobs | 0 |
| inbox | 0 |
| whats_new | 0 |
| sources | 0 |
| audit | 0 |
| tuning | 0 |
| settings | 0 |
| settings_rules | 0 |
| users | 0 |
| roles | 0 |
| docs | 0 |
| account | 0 |
| overlay: audit_inspector | 0 |
| overlay: rule_sheet | 0 |
| overlay: team_person_sheet | 0 |
| overlay: metric_samples_sheet | 0 |
| overlay: range_custom | 0 |
| overlay: range_custom_error | 0 |
| overlay: release_popover | 0 |
| overlay: filter_sheet_whats_new | not measured (overlay not found) |
| overlay: filter_sheet_tuning | not measured (overlay not found) |
| overlay: filter_sheet_models | not measured (overlay not found) |
| overlay: approvals_group_open | not measured (overlay not found) |
| overlay: phone_controls_sheet | 0 |

#### Reduced motion, light

| Surface | Samples | Non-identity samples | CSS transform animations |
|---|---|---|---|
| overview | 9 | 0 | 0 |
| dashboards | 20 | 0 | 0 |
| standup | 16 | 0 | 0 |
| cases | 15 | 0 | 0 |
| case_manager | 11 | 0 | 0 |
| campaigns | 20 | 0 | 0 |
| logs | 15 | 0 | 0 |
| chat | 19 | 0 | 0 |
| investigate | 19 | 0 | 0 |
| reports | 20 | 0 | 0 |
| approvals | 20 | 0 | 0 |
| knowledge | 14 | 0 | 0 |
| runbooks | 20 | 0 | 0 |
| memory | 19 | 0 | 0 |
| personas | 20 | 0 | 0 |
| metrics | 19 | 0 | 0 |
| team | 20 | 0 | 0 |
| effectiveness | 19 | 0 | 0 |
| cost | 19 | 0 | 0 |
| models | 17 | 0 | 0 |
| baseline | 20 | 0 | 0 |
| jobs | 19 | 0 | 0 |
| inbox | 20 | 0 | 0 |
| whats_new | 19 | 0 | 0 |
| sources | 20 | 0 | 0 |
| audit | 17 | 0 | 0 |
| tuning | 20 | 0 | 0 |
| settings | 20 | 0 | 0 |
| settings_rules | 20 | 0 | 0 |
| users | 20 | 0 | 0 |
| roles | 19 | 0 | 0 |
| docs | 20 | 0 | 0 |
| account | 16 | 0 | 0 |
| overlay: audit_inspector | 18 | 0 | 0 |
| overlay: rule_sheet | 9 | 0 | 0 |
| overlay: command_palette | 5 | 0 | 0 |

#### Reduced motion, dark

| Surface | Samples | Non-identity samples | CSS transform animations |
|---|---|---|---|
| overview | 18 | 0 | 0 |
| dashboards | 21 | 0 | 0 |
| standup | 16 | 0 | 0 |
| cases | 11 | 0 | 0 |
| case_manager | 7 | 0 | 0 |
| campaigns | 20 | 0 | 0 |
| logs | 13 | 0 | 0 |
| chat | 20 | 0 | 0 |
| investigate | 19 | 0 | 0 |
| reports | 20 | 0 | 0 |
| approvals | 19 | 0 | 0 |
| knowledge | 13 | 0 | 0 |
| runbooks | 20 | 0 | 0 |
| memory | 20 | 0 | 0 |
| personas | 20 | 0 | 0 |
| metrics | 18 | 0 | 0 |
| team | 20 | 0 | 0 |
| effectiveness | 19 | 0 | 0 |
| cost | 19 | 0 | 0 |
| models | 20 | 0 | 0 |
| baseline | 20 | 0 | 0 |
| jobs | 19 | 0 | 0 |
| inbox | 19 | 0 | 0 |
| whats_new | 20 | 0 | 0 |
| sources | 20 | 0 | 0 |
| audit | 17 | 0 | 0 |
| tuning | 20 | 0 | 0 |
| settings | 20 | 0 | 0 |
| settings_rules | 20 | 0 | 0 |
| users | 19 | 0 | 0 |
| roles | 19 | 0 | 0 |
| docs | 20 | 0 | 0 |
| account | 15 | 0 | 0 |
| overlay: audit_inspector | 17 | 0 | 0 |
| overlay: rule_sheet | 9 | 0 | 0 |
| overlay: command_palette | 7 | 0 | 0 |

#### Budget failures (UIX pages only; summary)

| Column | Measure | UIX pages over budget |
|---|---|---|
| Demo | cls | 2: effectiveness, roles |
| Demo | coldReady | 5: dashboards, knowledge, overview, standup, team |
| Demo | inp | 1: cases |
| Demo | longTask | 1: overview |
| Demo | routeHeader | 3: cases, knowledge, overview |
| Demo | routeReady | 2: cases, overview |
| Demo | tbt | 2: knowledge, overview |

### Scale column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 970 | 172 | 211 | 0.000 | 145 | 119 |  | loader 3 |
| standup | UIX | 548 | 45 | 125 | 0.000 | 50 | 0 |  | loader 3 |
| cases | UIX | 507 | 64 | 166 | 0.033 | 121 | 74 | 136 | loader 3 |
| case_manager | EVR | 611 | 165 | 293 | 0.025 | 88 | 46 | 112 | loader 3 |
| investigate | UIX | 559 | 41 | 48 | 0.000 | 0 | 0 |  | loader 3 |
| audit | UIX | 681 | 189 | 254 | 0.001 | 176 | 133 | 104 | loader 3 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 652 | 160 | 225 | 0.000 | 126 | 76 |  | loader 3 |
| standup | UIX | 519 | 44 | 93 | 0.000 | 61 | 11 |  | loader 3 |
| cases | UIX | 461 | 108 | 172 | 0.033 | 91 | 41 | 120 | loader 3 |
| case_manager | EVR | 647 | 109 | 213 | 0.025 | 90 | 65 | 96 | loader 3 |
| investigate | UIX | 432 | 43 | 47 | 0.000 | 0 | 0 |  | loader 3 |
| audit | UIX | 583 | 252 | 357 | 0.001 | 226 | 176 | 112 | loader 3 |

#### Budget failures (UIX pages only; summary)

| Column | Measure | UIX pages over budget |
|---|---|---|
| scale | cls | 1: cases |
| scale | coldReady | 5: audit, cases, investigate, overview, standup |
| scale | inp | 1: cases |
| scale | longTask | 1: audit |
| scale | routeHeader | 3: audit, cases, overview |
| scale | routeReady | 1: audit |
| scale | tbt | 2: audit, overview |

### Reading the remaining failures

- **Overview** (cold ready, long task, total blocking time, route header in light): its loading and first render
  are part 2's item (i).
- **Knowledge** (route header 103 to 111 ms, cold ready 435 ms, blocking time 104 ms): part 2's item (j).
- **Agent effectiveness** (CLS 0.138 to 0.155) and **Roles** (CLS 0.087): part 2's items (l) and (k).
- **Cases** in the Demo column sits at the line under the shared load: route header 107 to 115 ms against 100,
  route ready 218 ms against 200 (dark), INP 112 to 128 ms against 120. At scale its CLS is 0.033: the "Showing
  the newest 200 of 2,000 cases" notice appears above the queue with the first page and moves it 86 px. Moving
  that notice into the queue panel's header, or holding its line while the first page loads, is part 2's, with
  item (i).
- **Audit at scale** (500 rows per page): the first page's render is one long task of 176 to 226 ms; route header
  189 to 252 ms. The Demo column is well inside every budget (route header 39 to 50 ms, CLS 0.002).
- **Dashboards, Standup, Team, Investigate** (cold ready 432 to 559 ms against 400 to 500): the cold load under a
  load average of 3 to 5; their route figures are inside budget. The orchestrator re-measures on an idle machine
  (done: "Integrated tree on an idle machine (2026-12-14)" above).
- Overlays "not measured (overlay not found)": the filter sheets of What's new, Auto-tuning and Models and the
  Approvals "Group" select arrive with part 2's items (j) and (k).


## Part 2 (UIX P1): axe

Measured 2026-12-13 on the seeded Demo with `--axe --no-timing --themes light,dark` over the 23 UIX pages and the
overlays, after items (h) to (n) (label `uix2-after`).

- **Pages:** 0 violations on every UIX page in both themes (Overview, Dashboards, Standup, Cases, Campaigns, Entity
  investigation, Approvals, Knowledge, Memory, Personas, Metrics, Team, Agent effectiveness, Cost, Models, Baseline,
  Inbox, What's new, Audit, Auto-tuning, Users, Roles, Help Center).
- **Overlays:** 0 in both themes for the Audit inspector, the rule sheet, the Team person sheet, the samples sheet,
  the custom range and its error, the release popover, the filter sheets of What's new, Auto-tuning and Models, and
  the phone console controls.
- **The open "Group" select on Approvals:** `aria-hidden-focus` on 8 nodes in both themes. A Radix `Select` is a
  modal listbox: while it is open it marks the shell `aria-hidden`, traps focus in the list (Tab does nothing) and
  turns pointer events off outside it. axe treats `aria-hidden` content holding focusable controls as a failure unless
  it detects a modal, and its modal detection sees dialogs, not listboxes; with a sheet or dialog open the same shell
  passes. Every `Select` in the Console reads the same while open (the Models Provider, the Auto-tuning State, the
  What's new Area, the Inbox Group). The remedy belongs to the shared primitive (`ui/select.tsx`, for example marking
  the hidden shell `inert` while the list is open), which is not a UIX file; it is listed for INT.
- **Keyboard and focus** (a scripted pass, 8 of 8): the Team range picker and person sheet, the rule sheet and the
  samples sheet return focus to their opener; the Approvals Group select works from the keyboard and keeps focus on
  its trigger; the What's new search is followed by Area; the Overview phone disclosure toggles `aria-expanded` and
  its label and keeps focus.

The timing columns are not re-measured here: the machine is shared with four other Demos (load average 3 to 5).
The orchestrator re-measures the Demo and scale columns on an idle machine at INT (done: "Integrated tree on an
idle machine (2026-12-14)" above).


## Review fix round (Demo and scale columns)

Measured 2026-12-13 on the fix round's tree (`981a2ce9`, built stamped, entry chunk 315,582 B), served by
`vite preview` over a seeded Demo backend: the 23 UIX pages, 1x CPU, 3 runs, both themes, with `--reduced-motion`
(label `uix-fix`, from 09:33:06Z), then the scale column (label `uix-fix-scale`, from 09:39:43Z). Load average:
1.1 at the start, 2.5 between the two runs, 2.4 at the end (4 CPUs shared with other agents' builds and tests).

### Demo column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 524 | 82 | 175 | 0.000 | 83 | 55 |  | loader 3 |
| dashboards | UIX | 303 | 43 | 49 | 0.018 | 51 | 1 |  | busy 3 |
| standup | UIX | 381 | 47 | 104 | 0.000 | 59 | 9 |  | loader 3 |
| cases | UIX | 446 | 158 | 235 | 0.000 | 102 | 52 | 176 | loader 3 |
| campaigns | UIX | 267 | 56 | 60 | 0.000 | 0 | 0 |  | loader 3 |
| investigate | UIX | 327 | 42 | 46 | 0.000 | 0 | 0 |  | loader 3 |
| approvals | UIX | 281 | 48 | 67 | 0.001 | 0 | 0 |  | loader 3 |
| knowledge | UIX | 391 | 138 | 168 | 0.000 | 121 | 71 |  | loader 3 |
| memory | UIX | 268 | 45 | 50 | 0.000 | 55 | 5 |  | loader 3 |
| personas | UIX | 223 | 41 | 46 | 0.000 | 0 | 0 |  | loader 3 |
| metrics | UIX | 307 | 45 | 82 | 0.000 | 0 | 0 |  | loader 3 |
| team | UIX | 272 | 64 | 71 | 0.000 | 0 | 0 |  | loader 3 |
| effectiveness | UIX | 307 | 51 | 69 | 0.002 | 0 | 0 |  | loader 3 |
| cost | UIX | 262 | 66 | 72 | 0.000 | 0 | 0 |  | loader 3 |
| models | UIX | 309 | 81 | 89 | 0.000 | 79 | 29 |  | loader 3 |
| baseline | UIX | 200 | 45 | 50 | 0.000 | 0 | 0 |  | loader 3 |
| inbox | UIX | 252 | 39 | 46 | 0.000 | 0 | 0 |  | loader 3 |
| whats_new | UIX | 232 | 57 | 65 | 0.000 | 0 | 0 |  | loader 3 |
| audit | UIX | 294 | 71 | 115 | 0.001 | 0 | 0 |  | loader 3 |
| tuning | UIX | 394 | 61 | 107 | 0.011 | 61 | 13 |  | busy 3 |
| users | UIX | 388 | 48 | 70 | 0.001 | 0 | 0 |  | loader 3 |
| roles | UIX | 365 | 51 | 76 | 0.000 | 50 | 0 |  | loader 3 |
| docs | UIX | 205 | 48 | 52 | 0.019 | 0 | 0 |  | loader 3 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 475 | 76 | 169 | 0.000 | 108 | 84 |  | loader 3 |
| dashboards | UIX | 231 | 47 | 52 | 0.018 | 0 | 0 |  | busy 3 |
| standup | UIX | 346 | 51 | 115 | 0.000 | 57 | 7 |  | loader 3 |
| cases | UIX | 398 | 118 | 143 | 0.000 | 108 | 58 | 120 | loader 3 |
| campaigns | UIX | 273 | 51 | 70 | 0.000 | 0 | 0 |  | loader 3 |
| investigate | UIX | 296 | 37 | 40 | 0.000 | 0 | 0 |  | loader 3 |
| approvals | UIX | 205 | 40 | 50 | 0.002 | 0 | 0 |  | loader 3 |
| knowledge | UIX | 424 | 96 | 122 | 0.000 | 126 | 78 |  | loader 3 |
| memory | UIX | 197 | 48 | 53 | 0.000 | 0 | 0 |  | loader 3 |
| personas | UIX | 218 | 40 | 44 | 0.000 | 0 | 0 |  | loader 3 |
| metrics | UIX | 282 | 52 | 97 | 0.000 | 0 | 0 |  | loader 3 |
| team | UIX | 248 | 42 | 61 | 0.000 | 0 | 0 |  | loader 3 |
| effectiveness | UIX | 296 | 40 | 67 | 0.002 | 0 | 0 |  | loader 3 |
| cost | UIX | 234 | 63 | 86 | 0.000 | 53 | 3 |  | loader 3 |
| models | UIX | 312 | 78 | 87 | 0.000 | 73 | 23 |  | loader 3 |
| baseline | UIX | 219 | 43 | 50 | 0.000 | 0 | 0 |  | loader 3 |
| inbox | UIX | 183 | 41 | 49 | 0.000 | 0 | 0 |  | loader 3 |
| whats_new | UIX | 256 | 64 | 71 | 0.000 | 54 | 4 |  | loader 3 |
| audit | UIX | 298 | 55 | 107 | 0.001 | 54 | 4 |  | loader 3 |
| tuning | UIX | 359 | 72 | 88 | 0.011 | 0 | 0 |  | busy 3 |
| users | UIX | 321 | 53 | 70 | 0.001 | 55 | 5 |  | loader 3 |
| roles | UIX | 348 | 58 | 95 | 0.000 | 0 | 0 |  | loader 3 |
| docs | UIX | 168 | 41 | 48 | 0.000 | 0 | 0 |  | loader 3 |

#### Reduced motion

Both themes: 0 non-identity samples and 0 CSS transform animations on every surface (the 23 routes, the Audit
inspector, the rule sheet and the command palette). The route wrapper is now sampled from the frame of the hash
change and must sit at identity on every sample, its first included (UIX-R-10).

#### Budget failures (every page)

| Page | Column | Measure | Value | Budget | UIX page |
|---|---|---|---|---|---|
| overview | Demo light | coldReady | 524 | 500 | yes |
| cases | Demo light | routeHeader | 158 | 100 | yes |
| cases | Demo light | routeReady | 235 | 200 | yes |
| cases | Demo light | coldReady | 446 | 400 | yes |
| cases | Demo light | inp | 176 | 120 | yes |
| knowledge | Demo light | routeHeader | 138 | 100 | yes |
| cases | Demo dark | routeHeader | 118 | 100 | yes |
| knowledge | Demo dark | coldReady | 424 | 400 | yes |

### Scale column

#### light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 741 | 73 | 215 | 0.000 | 94 | 56 |  | loader 3 |
| standup | UIX | 640 | 49 | 101 | 0.000 | 66 | 22 |  | loader 3 |
| cases | UIX | 636 | 75 | 226 | 0.000 | 128 | 78 | 144 | loader 3 |
| case_manager | EVR | 679 | 124 | 226 | 0.025 | 99 | 72 | 96 | loader 3 |
| investigate | UIX | 520 | 48 | 52 | 0.000 | 0 | 0 |  | loader 3 |
| audit | UIX | 413 | 54 | 133 | 0.001 | 77 | 61 | 128 | loader 3 |

#### dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 642 | 91 | 174 | 0.000 | 73 | 23 |  | loader 3 |
| standup | UIX | 554 | 37 | 107 | 0.000 | 0 | 0 |  | loader 3 |
| cases | UIX | 527 | 69 | 188 | 0.000 | 88 | 38 | 120 | loader 3 |
| case_manager | EVR | 618 | 125 | 306 | 0.025 | 88 | 47 | 104 | loader 3 |
| investigate | UIX | 478 | 47 | 52 | 0.000 | 0 | 0 |  | loader 3 |
| audit | UIX | 466 | 91 | 191 | 0.002 | 89 | 46 | 120 | loader 3 |

#### Budget failures (every page)

| Page | Column | Measure | Value | Budget | UIX page |
|---|---|---|---|---|---|
| overview | scale light | coldReady | 741 | 500 | yes |
| standup | scale light | coldReady | 640 | 400 | yes |
| cases | scale light | routeReady | 226 | 200 | yes |
| cases | scale light | coldReady | 636 | 400 | yes |
| cases | scale light | inp | 144 | 120 | yes |
| case_manager | scale light | coldReady | 679 | 600 | no |
| investigate | scale light | coldReady | 520 | 400 | yes |
| audit | scale light | coldReady | 413 | 400 | yes |
| audit | scale light | inp | 128 | 120 | yes |
| overview | scale dark | coldReady | 642 | 500 | yes |
| standup | scale dark | coldReady | 554 | 400 | yes |
| cases | scale dark | coldReady | 527 | 400 | yes |
| case_manager | scale dark | coldReady | 618 | 600 | no |
| investigate | scale dark | coldReady | 478 | 400 | yes |
| audit | scale dark | coldReady | 466 | 400 | yes |

### Reading the fix round

- **CLS (UIX-R3, UIX-R-2):** Agent effectiveness 0.002 (was 0.138 to 0.155) and Roles 0.000 (was 0.087), both
  themes. Every UIX page is now inside the 0.02 budget in both columns; the highest are Help Center 0.019 (light),
  Dashboards 0.018 and Auto-tuning 0.011.
- **Audit at scale (500 rows per page, UIX-R3):** the stepwise mount takes the longest task from 176 to 226 ms down to
  77 to 89 ms, total blocking time from 133 to 176 ms to 46 to 61 ms, the route header from 189 to 252 ms to 54 to
  91 ms and route ready from 254 to 357 ms to 133 to 191 ms. Its INP reads 120 to 128 ms against 120 (104 to
  112 ms in the part 1 after run), at the line.
- **Cases** (Demo route header 118 to 158 ms against 100, route ready 235 ms light, INP 120 to 176 ms; scale route
  ready 226 ms light, INP 120 to 144 ms) and **Knowledge** (route header 96 to 138 ms, cold ready 391 to 424 ms) stay
  at or over the line under the shared load, as in the part 1 after run; the fix round does not touch their render
  path (the Cases change is the failed-load header only).
- **Cold ready at scale** is over its budget on every UIX page measured (413 to 741 ms): the generator answers the
  2,000-case and 500-row lists through `page.route`, inside the measured load.
- **The script's sign-in** now waits for the shell's release chip rather than any `main h1` (the sign-in page has its
  own), and a theme write that is not answered 2xx stops the run, so a theme column can never be measured under the
  other theme by mistake. In this run every theme write was answered 200 (the Demo backend's access log); the fix
  came after it, from the screenshot pass, whose own copy of the sign-in had written its themes too early.
- These figures are indicative; the orchestrator re-measures both columns on an idle machine at INT (done:
  "Integrated tree on an idle machine (2026-12-14)" above).
