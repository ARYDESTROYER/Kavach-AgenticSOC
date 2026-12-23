# Round 21 wave 3: leftovers (W3FIX)

The eight leftovers the SIGNOFF rulings W8, W14 and W16 and WAVE2.md section 6 hand to wave 3,
built on `r21/w3fix` from `5dc9b92e`, one focused commit each. Every item that a test can hold has
a test that fails on the base tree and passes with the change.

## Items

| # | Item | Commit | Test |
|---|---|---|---|
| 1 | W8 (UIG2 UX-10): a report lead shows one rule, its footer's. The rows of a report's lead list no longer draw a divider, so the footer's top rule is the only line between a lead's last row and its footer. | `7418aad2` | `webui/src/soc/hunts/__tests__/panels.round21.test.tsx`, "a report lead shows one rule" |
| 2 | W14 (TOUR TX-14): in forced colours the Switch thumb reads `ButtonText`, a checked track reads `Highlight`, and the primary Button has a `ButtonText` edge (`GrayText` when disabled). | `22ef2654` | `webui/src/ui/__tests__/forced-colours.round21.test.tsx` (3 of its 4 cases fail on the base tree) |
| 3 | RBS X8: the chosen runbook selection card has a 2px `Highlight` edge in forced colours. The other cards keep their 1px edge. | `5a60d977` | `webui/src/soc/runbooks/selection/__tests__/review-fixes.test.tsx` |
| 4 | RBS D-27: the rollback lane writes a case with `Case.selection_facts` and a runbook with a `pattern:` rule. It also saves a non-default `runbooks.selection.min_score`. The previous release must keep the case and the setting readable. Back on this release, the facts are either intact or read "not recorded". | `71a988e0` | `scripts/test_rollback_lane.py`, `Round21RbsPlantTests` (11 cases; the lane has 64) |
| 5 | KGD: step 6 of `KGD/check-guides.mjs` opens Browse connectors from the Sources page, then the Elasticsearch connector's guides. It no longer probes an address. | `5b662842` | the script itself: 22 of 22 checks in both themes on a seeded Demo |
| 6 | UIG1 L1-5: `_scheduler_failure` stamps `last_attempt_at` as well as `last_error`, so a failure reads newer than the last success. | `17a596c0` | `backend/tests/test_intelligence_hardening.py`, "a failure recorded without an attempt reads newer than the last success" |
| 7 | W16: the Cases search matches the case number, as its placeholder promises. | `f8907df8` | `webui/src/soc/pages/__tests__/Cases.status.round19.test.tsx`, "Cases search (Round 21, W16)" |
| 8 | W16: the job progress bars on Jobs and in the Inbox are named after their job. When the Jobs tables are wider than the screen, they become a named scroll region with a tab stop. | `823e3a49` | `DataTable.row-label.test.tsx` ("DataTable scrollLabel", 3 cases), `BatchJobs.render.test.tsx`, `Inbox.render.test.tsx` |

## Decisions

- **W14, the primary Button's edge.** The Button is part of the entry chunk, so the classes the
  review named would have added about 52 B to it. Only TOUR part 2 may add bytes to the entry
  (W15). The edge is therefore a plain rule at the end of `webui/src/styles/theme.css`, inside
  `@media (forced-colors: active)` and keyed on `active:bg-primary/85`, which only the default
  variant carries. The result in forced colours is the same, and the entry gains 0 B. The Switch
  is not in the entry chunk, so it takes the classes as the review named them.
- **W8, which rule stays.** A lead drew two lines at its foot: the row divider and the footer's
  top rule. The footer's rule stays because it belongs to the lead card, which renders the same
  way everywhere. The list's `divide-y` goes.

## Item 8: what reproduced

These checks ran with real job rows in a seeded Demo. Durable jobs are refused in Demo Mode, so
the jobs were submitted with Demo off and the seeded Demo was then turned back on.

- `aria-progressbar-name` reproduced on the Jobs table and on the Inbox, at both widths and in
  both themes. It is fixed, and axe reads 0 on both.
- `scrollable-region-focusable` did not reproduce with audit export rows, because their Open
  audit log and Download links take focus. It did reproduce at phone width with jobs that have
  no action of their own. With the fix, the table at phone width is a region named
  "Application jobs, scrolls sideways" with a tab stop. At desktop width it has no tab stop.
- **Not fixed, handed on.** The top bar's Notifications popover also reports
  `aria-progressbar-name` (five bars) and `heading-order` (one). Its row code is in the entry
  chunk, and a bell test pins the status wrapper's name.

## Checks

- **Seeded Demo, in light and dark at 1440 and 390, and in forced colours at 1440.** axe read 0
  on every touched surface: Hunts leads, Cases, the selection cards, Jobs and the Inbox.
  Screenshots are kept outside the repository, in the round's W3FIX shots folder.
- **Rollback lane.** Both scenarios ran against a local PostgreSQL 16 (74 ok lines): the pinned
  v0.2.0 and self-forward.
  - On v0.2.0, the previous release's save drops the selection facts, and its selection read
    then says "not recorded".
  - The `pattern:` rule is compared as a literal on v0.2.0, and it matches again on return.
  - `min_score` is kept.
  - In CI the scenarios run in their lane.
- **Gates.**
  - `tsc --noEmit` and eslint on the changed files: clean.
  - `npm run gates`: passed, with contrast on 430 axes.
  - The touched Vitest files with the grammar, spelling, loading, relative-time and Demo
    guards: 57 files and 580 tests. The touched files alone under the strict runner: 47 files
    and 436 tests, with no console output.
  - The touched backend tests passed, and so did the lane's 64 unit tests. ruff 0.12.5, the
    version CI pins, is clean on the fatal set over the four trees CI checks.
  - The console map and the knowledge corpus are current (1,540 chunks).
- **Entry chunk.** Built stamped as CI builds it, the entry is 309,954 B, the same as on the base
  tree, so this package adds 0 B. bundle-first-paint passed 41 of 41 with `REQUIRE_DIST_BUILD=1`.
  The forced-colours rules are present in the built stylesheet.
- **Dashes and the spine.** No em or en dash appears on any added line or in any commit message.
  `engine/case_manager.py`, `engine/risk.py` and `engine/signatures.py` are unchanged.
