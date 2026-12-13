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

**Treat every figure here as indicative.** The sandbox has 4 CPUs shared with three other
agents building and testing at the same time; the load average is recorded with each run.
The orchestrator re-measures on an idle machine at integration.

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

## After

Filled in by UIX P0 (g).
