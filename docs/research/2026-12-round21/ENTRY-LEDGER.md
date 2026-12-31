# Round 21 entry chunk ledger

The Console's entry chunk (`dist/assets/index-*.js`, the file `dist/index.html` loads first) is
held to `PRE_REVAMP_ENTRY_BYTES` 317,962 B plus `REVAMP_ENTRY_BUDGET_BYTES` 1,024 B, a budget of
**318,986 B**, under a hard ceiling of 400,000 B
(`webui/src/soc/__tests__/bundle-first-paint.test.ts`). Round 21 does not rebase the baseline:
a rebase needs an explicit decision recorded in the Journal (PLAN 5.5).

## Measured at the start of the round (R21-BASE)

Measured on the R21-BASE tree: version 0.2.2, the placeholder What's new update
`0.2.2.2026-12`, and no product change since `dfbcd6bf`. Both builds are the full
`npm run build` (Help Center bundle, `tsc --noEmit`, Vite) with 3,828 modules and no warnings.
Sizes are bytes on disk, as the test reads them.

| Build | Stamp | Entry chunk | Headroom to 318,986 B |
|---|---|---|---|
| Unstamped | none (`TLSOC_*` release variables unset) | **318,013 B** | 973 B |
| Stamped as CI builds it | `TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`, a 40-character `TLSOC_BUILD_SHA`, an ISO `TLSOC_BUILD_DATE` | **318,059 B** | 927 B |

The stamp adds 46 B (the full commit id and the build time). For comparison, the Round 20
closing gates read 318,063 B stamped and 318,017 B unstamped with the update id
`0.2.1.2026-12-r20`.

### The update id is in the entry

The newest What's new update id is compared in the entry chunk (`WHATS_NEW_LATEST` in
`webui/vite.config.ts`), so its length moves the entry byte for byte. The placeholder
`0.2.2.2026-12` is 13 characters, 4 fewer than `0.2.1.2026-12-r20`, which is why this tree reads
4 B below Round 20. The records package (REC) replaces it with the round's update id:

| Final id form | Length | Stamped entry | Headroom |
|---|---|---|---|
| `0.2.2.2026-12-r21` | 17 | about 318,063 B | about 923 B |
| `0.2.2.2026-12-28-r21` (a full date) | 20 | about 318,066 B | about 920 B |

The allocations below are made against **920 B**, the smaller of the two, so REC's id never
needs a byte from a package.

## Allocations (PLAN 5.5)

Each package measures its stamped entry in its as-built note and states the bytes it used.

| Package | Allowance | Fallback if over |
|---|---|---|
| UIL | at most 300 B (route fallback anatomy, one archetype attribute) | one archetype for every page |
| UIG2 | at most 80 B (release pill collapse as CSS) | CSS only, 0 B |
| TOUR | at most 350 B (gate, start store, router key) | fold into `WhatsNewGate` as one `OnboardingGate`; drop the Demo chip item |
| Every other package | 0 B (lazy only; a bundle-first-paint case per new module) | none: a byte in the entry fails review |
| Reserve for INT | at least 150 B | |
| **Allocated** | **880 B** | |
| Unallocated | 40 B (43 B with the 17-character id) | kept unspent |

## Running record

Packages append a row when they merge into `claude/round21`; the integration package (INT)
appends the merged figure.

| Step | Stamped entry | Change | Headroom | Note |
|---|---|---|---|---|
| R21-BASE | 318,059 B | | 927 B | version 0.2.2, placeholder update id |
| FIX | 318,059 B | 0 B | 927 B | as built (FIX AS-BUILT section 5) |
| RBT | 318,059 B | 0 B | 927 B | as built; the Start runbook picker stays in the RunbookPanel chunk |
| RBS part 1 | 318,059 B | 0 B | 927 B | backend only |
| KGD part 1 | 318,059 B | 0 B | 927 B | the generated guide files are not imported yet |
| SRC part 1 | 318,059 B | 0 B | 927 B | Console types only |
| UIL | 310,091 B | 7,968 B smaller | 8,895 B | as built; the S4 imports take the design-system barrel out (8,602 B), UIL's own code adds 634 B against its 300 B allowance (UIL-R7, for the orchestrator) |
| Wave 1 merged (`5616538d`) | **310,091 B** | 7,968 B smaller than R21-BASE | 8,895 B | measured on the merged head, stamped as CI builds it; equal to UIL's figure (WAVE1.md section 5) |
| SRC part 2 | 310,091 B | 0 B | 8,895 B | measured on the merge commit `50e193e8`; marks and Browse connectors stay lazy |
| KGD part 2 | 310,091 B | 0 B | 8,895 B | measured on `09d73798`; the trigger rides in the SecretField chunk, the panel is its own chunk (KGD C1 is a host chunk question, not the entry) |
| UIG1 | 310,070 B | 21 B smaller | 8,916 B | as built and measured on `1098cb35`; the fact words, the severity word and the system states ride in chunks their pages already load (UIG1 AS-BUILT 3.4); the 21 B are not an allowance (W1) |
| UIG2 | 310,094 B | 24 B | 8,892 B | measured on `2c76ae40`; 24 B of its 80 B allowance (the release pill as CSS) |
| UIG2 follow-ups | 309,954 B | 140 B smaller | 9,032 B | measured on `2164c040`: with `HuntsPage` importing `system-states.ts`, Rollup moves `toPercentValue` off the entry into a lazy shared chunk; the preload map is unchanged; not an allowance (W1) |
| RBS parts 2 to 4 | 309,954 B | 0 B | 9,032 B | measured on `7911bd5e`; the selection kit and Compare methods stay lazy |
| TOUR part 1 | 309,954 B | 0 B | 9,032 B | measured on `044547d9`; part 2 holds TOUR's 350 B (best measured gate +351 B) |
| Wave 2 merged (`12de7044`) | **309,954 B** | 137 B smaller than wave 1 | 9,032 B | the full `npm run build`, stamped as CI builds it; `bundle-first-paint` 41 of 41 (WAVE2.md section 5) |
| RBS gate step | 309,954 B | 0 B | 9,032 B | measured on the merge commit `bdf91468`; the gate step changes the Settings and lazy selection chunks only |
| W3FIX | 309,954 B | 0 B | 9,032 B | measured on `a6be5d13`; the primary Button's forced colours edge (W14) is a stylesheet rule, not entry code |
| TOUR part 2 | 310,220 B | +266 B | 8,766 B | the Console tree of `599a9856`, built on `0e3b1d1c`; inside W15's 400 B and its 350 B aim; `TourHost` 40,626 B, the shared start chunk 7,406 B and `TourStart` 1,600 B stay lazy, and a lazy page that offers a tour lists one shared tour chunk beside `TourStart` |
| Wave 3 merged (`0e3b1d1c`) | **310,220 B** | 266 B more than wave 2 | 8,766 B | the full `npm run build`, stamped as CI builds it; `bundle-first-paint` 43 of 43 (WAVE3.md section 6) |
| INT console track | 310,261 B | +41 B | 8,725 B | measured on `ae8a8aef` with the full `npm run build`, stamped as CI builds it, against 310,220 B on `f408c29e`; all 41 B are W22's Notifications popover (each job bar named like its status, the popover title an h2), inside W22's 96 B; the selection copy, the key guide level, the source page fallback, the open row's forced colours edge and the chat tour's first anchor are in lazy chunks; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`; the second fixer's V-CON-1 split of the chat tour's first step measured 310,261 B again (lazy `TourHost` 40,626 B to 40,801 B) |
| INT merged (`89b8aeba`) | **310,261 B** | 41 B more than wave 3 | 8,725 B | the four fix tracks merged on `f408c29e` and the two seam fixes; the full `npm run build`, stamped as CI builds it; all 41 B are the console track's W22 Notifications popover; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 7) |
| INT browser fix (`3d125c18`) | 310,261 B | 0 B | 8,725 B | measured with `vite build` stamped as CI builds it, on `a20b149a` and on `3d125c18`; the chat start's reserve while the conversation list is unread lives in the lazy chat chunk (INT.md section 10.4) |
| I11 to I13 merged (`0a87e300`) | **310,261 B** | 0 B | 8,725 B | the perf track (`9cb7290b`) and the severity track (`4d0bbb67`) merged on `08248fa4`; the full `npm run build`, stamped as CI builds it; the perf track changes no Console file and the Severity section's changes are in the lazy source page chunk; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 11.6) |
| I17 to I28 merged (`229e66fd`) | **310,261 B** | 0 B | 8,725 B | the perf (`22defeed`), flake (`81af6392`) and src (`7fbc737f`) tracks merged on `fcefb16b`; the full `npm run build`, stamped as CI builds it; the perf track changes no Console file, and the flake track's one Console source change (`InvestigationReads.tsx`) and the src track's source page changes are in lazy chunks; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 13.7) |
| I30 to I37 and Testing merged (`c6293fdc`) | **310,337 B** | +76 B | 8,649 B | the src (`47595b5e`) and flake (`37ff6ca9`) tracks and `origin/Testing` (`1d5362b2`, the 0.2.1 re-date) merged on `f61d4439`; the full `npm run build`, stamped as CI builds it; all 76 B are the preload map, which lists the new shared `useToastClearance` chunk (1,308 B) that I34's save bar makes Rollup split out of the Settings grid chunk, and the entry's own code is unchanged (the base `f61d4439` with the same stamp reads 310,261 B); the flake track changes no product file; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 15.7) |
| Records merged and closing gates (`daa9a944`) | **310,341 B** | +4 B | 8,645 B | the three records parts (`768c4667`, `d12f657f`, `6e3fe321`) merged on `bb070af5`, with the What's new seam fix and the regenerated corpus; the full `npm run build`, stamped as CI builds it; all 4 B are the newest update id in the entry, `0.2.2.2026-12-r21` in place of the 13-character placeholder `0.2.2.2026-12`, the four characters the allocation kept ("43 B with the 17-character id"); with the chunk hashes and the build SHA taken out, the entry differs from `c6293fdc`'s, built with stamps of the same lengths, in that constant only, and no entry code changed; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 16.5) |
| I41 to I44 merged (`848b3b13`) | **310,763 B** | +422 B | 8,223 B | the list (`213093e6`) and flake (`1d39be64`) tracks merged on `8789c1c7`, with the regenerated corpus; the full `npm run build`, stamped as CI builds it; all 422 B are the setup wizard's I41 code (the revision its Make primary sends, the shared `source_changed` check, the list's sentence and the refusal path), since the wizard is eager: the list track's own scratch builds read 310,341 B on `8789c1c7` and 310,763 B on `213093e6` with the same 285 chunks and an identical preload map; W1 gives the list track no entry allowance and I41 names none, so whether the 422 B stand is open for a ruling (NP-LIST-V2-1); the flake track changes no product file and the corpus is not in the entry; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 17.8) |
| I46 to I54 merged (`1937aec5`) | **310,493 B** | -270 B | 8,493 B | the src (`3abee7ec`), polish (`e3319c9e`) and docs (`088a5180`) tracks merged on `090db1f1`, with the regenerated corpus; the full `npm run build`, stamped as CI builds it; I51 moved the wizard's `source_changed` check, its refusal sentences and its refusal path out of the entry into the lazy `sources-refusal` chunk (847 B), which the wizard and the Sources list load on the refusal path only, so the entry is 152 B over 310,341 B, inside I51's 160 B for the I41 to I50 work (8 B spare): the wizard's revision line and its dynamic import of the refusal module, and 18 B for the wizard's Edit hold while its own Make primary reads the list (310,475 B without it, the src worker's figure); 286 chunks, one more than `848b3b13`; the src track's own scratch builds read 310,763 B on `da99f84c` and 310,493 B on its heads; the polish track's key guide change is in a lazy chunk, the docs track changes no Console file and the corpus is not in the entry; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 18.9) |
| I56 to I69 and Testing merged (`48744195`) | **310,547 B** | +54 B | 8,439 B | the src (`aab0dbee`), btiming (`25c6fe89`), ctests (`1bec1fd4`) and docs (`44d063ae`) tracks merged on `59904823`, then `origin/Testing` (`e8adb96e`, the squash of pull request 166, whose tree equals `79852774`), with the regenerated corpus; the full `npm run build`, stamped as CI builds it; all 54 B are the src track's I65 wiring in the eager setup wizard (its setter passed to the step and to its own Add flow, with the minifier's renames), inside the 64 B the track's task allowed, the src track's own stamped builds reading 310,493 B with the base's three Console files and 310,547 B at its head (10 B less than its first round's 310,557 B, since the wizard no longer passes its list); `withDemoted` and the I56 code are in lazy chunks; 286 chunks and four preloads, as on `1937aec5`; the ctests, btiming and docs tracks change no product Console file and the corpus is not in the entry; no ruling of SIGNOFF names the allowance, so whether it comes from W1's reserve for INT is open for a ruling (INT.md sections 19.10 and 19.11); `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 19.9); I71 accepted the 54 B under W1 as a correctness fix, with no package allowance or reserve spent (INT.md section 20.1) |
| I72 to I77 merged (`40ec7e2e`) | **310,547 B** | 0 B | 8,439 B | the src (`cb645884`), kv (`bd56ef7f`) and docs (`a967031f`) tracks merged on `e0dcc478`, with the conftest comment (`5e03dd44`) and the regenerated corpus (`40ec7e2e`); the full `npm run build`, stamped as CI builds it; the src track's I72 code is in the lazy Sources chunk (32,054 B to 32,286 B), the kv track changes no Console file and the docs track only one Console test fixture, and the corpus is not in the entry; 286 chunks and four preloads, as on `48744195`; the src verifiers read 310,547 B at the track's base and head too; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 20.12) |
| I79 to I84 merged (`028a6dd2`) | **310,547 B** | 0 B | 8,439 B | the src (`017f7b50`) and docs (`4fa943a7`) tracks merged on `c4dd6f57`, with the regenerated corpus (`028a6dd2`); the full `npm run build`, stamped as CI builds it; I80's `canBePrimary` change is in the entry (`sources-primary.ts`) and adds 0 B, the worker having replaced a first form with optional chaining that measured 310,589 B (+42 B) by a destructured parameter, so the W1 acceptance I80 allows (a correctness fix of up to 64 B) is not drawn on; I79's code is in the lazy Sources chunk (32,286 B to 32,668 B); the docs track changes no Console file and the corpus is not in the entry; 286 chunks and four preloads, as on `40ec7e2e`; both src verifiers read 310,547 B at the track's base and head too; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 21.11) |
| I94 wizard change (`295922bb`) | **310,607 B** | +60 B | 8,379 B | stamped as CI builds it on the Console tree of `295922bb`, which the head `e9eb55aa` keeps: by the orchestrator after `295922bb`, by the I94 verifier with `vite build` on `e9eb55aa`, and by the I96 records step with the full `npm run build` on `e9eb55aa` (3,908 modules, 286 chunks, four preloads, no warnings), each reading 310,607 B, so the verifier's figure is the same; the verifier read 310,547 B with the I89 `Wizard.tsx` under the same stamp; all 60 B are the Make primary in flight held in the eager setup wizard (its `primaryBusyId` state) and the two props it passes to the Data sources step (`busyId` and `setBusyId`); ruling I94 accepts them under W1 as a correctness fix with this row, as I71 did, with no package allowance or reserve spent; no merge; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 22.9) |
| I97 wizard change (`5e6f97e5`) | **310,616 B** | +9 B | 8,370 B | stamped as CI builds it on the Console tree of `5e6f97e5`, which the head `954feac6` keeps: by the orchestrator after `5e6f97e5`, by the I97 source verifier with a stamped build of `954feac6`, and by the I99 records step with the full `npm run build` on `954feac6` (3,908 modules, 286 chunks, four preloads, no warnings), each reading 310,616 B, so the verifier's figure is the same; the verifier read 310,607 B with the I94 `Wizard.tsx` under the same stamp; all 9 B are the `leaveBusy` condition in the eager setup wizard, which adds the Make primary in flight (`primaryBusyId !== null`) to what disables **Close** and the last step's finish button (**Apply changes** or **Launch Agentic SOC**); ruling I97 accepts them under W1 as a correctness fix with this row, as I71 and I94 did, with no package allowance or reserve spent; no merge; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 22.11) |
| I100 wizard change (`7117d3da`) | **310,701 B** | +85 B | 8,285 B | stamped as CI builds it on the Console tree of `7117d3da`, which the head `94d5ef27` keeps: by the orchestrator after `7117d3da`, by the I100 source verifier with a stamped `vite build` of `94d5ef27`, and by the I101 records step with the full `npm run build` on `94d5ef27` (3,908 modules, 286 chunks, four preloads, no warnings), each reading 310,701 B, so the verifier's figure is the same; the verifier read 310,616 B with the I97 `Wizard.tsx` and `LoadError.tsx` under the same stamp; all 85 B are in the eager setup wizard and the shared `LoadError`: the guards that make `finish` and an exit navigation return at once while a Make primary is in flight (`primaryBusyId !== null`), with `primaryBusyId` added to both callbacks' dependencies, the optional `retryDisabled` prop on `LoadError`, which disables its retry button, and the wizard passing `retryDisabled={leaveBusy}` to the finish error's **Try again**; reported by ruling I100 as over 64 B and accepted under W1 as a correctness fix with this row, as I71, I94 and I97 were, with no package allowance or reserve spent; no merge; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 22.13) |
| I102 wizard change (`8bcd2451`) | **310,722 B** | +21 B | 8,264 B | stamped as CI builds it on the Console tree of `8bcd2451`, which the head `386ffa87` keeps: by the orchestrator after `8bcd2451`, by the I102 source verifier with a stamped `vite build` of `386ffa87`, and by the I103 records step with the full `npm run build` on `386ffa87` (3,908 modules, 286 chunks, four preloads, no warnings), each reading 310,722 B, so the verifier's figure is the same; the verifier read 310,701 B with the `595cc73f` `Wizard.tsx` under the same stamp; all 21 B are in the eager setup wizard: the wizard passing its transition state to the Data sources step (`transitionBusy={transitionBusy}`), the `transitionBusy` condition added to what disables each row's **Make primary**, and the guard that makes `setPrimary` return at once while it is set; under 64 B, so ruling I102 records them with this row and no report, with no package allowance or reserve spent; no merge; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` (INT.md section 22.15) |
