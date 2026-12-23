# R21-UIL measurements

Two scripts, run on production builds (`vite build`, stamped as CI builds it) served with `vite
preview` in front of a seeded Demo on the builder's machine. Nothing here records its address or
the account.

* **Before:** the round base `05583ede` (entry 318,059 B).
* **After:** this branch after part B (entry 310,055 B).

## The loading language (`measure-loading.mjs`, SPEC 13.4)

Every API response held 1,400 ms and every lazy chunk 700 ms; each page reached by a hash change
from a settled page; every animation frame sampled until the page is ready plus 500 ms; CLS from
the hash change to 5 s. Marks are moving loading marks visible in one frame (live markers
excluded); words are visible text nodes starting with "Loading"; page loaders are the
`layout="page"` loaders seen in order (`route` is a route fallback on the base build, which does
not name its page; `inner` is a page-level loader inside a page). Budgets: marks at most 1, words
at most 2 (the ring's label and a header count), only the route fallback of the page navigated
to, CLS at most 0.05.

**Result.** At 1440x900 every page meets every budget in both themes. At 390x844 every page meets
every budget except Chat (CLS 0.242 light, 0.247 dark), which reads the same as before (0.242):
the start screen's suggestion grid grows when the starters land, outside the loading language
(handed on in AS-BUILT). Runbooks reads 0.007 with its trial and 0.006 with the trials read
answered empty, from 0.103 and 0.121. Two fixes came from the after run itself: the Overview's
posture tiles captioned "Loading 1 day" on the window's first posture read (six words in one
frame), and Agent effectiveness at phone width moved 0.13 to 0.32 when its two upper panels
landed taller than their boxes.

### Desktop (1440x900), light

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | 11 | 1 | 10 | 1 | route | overview | 0.000 | 0.000 |
| dashboards | 1 | 1 | 1 | 1 | route | dashboards | 0.018 | 0.018 |
| standup | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| cases | 9 | 1 | 9 | 2 | route | cases | 0.000 | 0.000 |
| case_manager | 2 | 1 | 1 | 1 | route, inner | case_manager | 0.040 | 0.001 |
| campaigns | 2 | 1 | 2 | 2 | route, inner | campaigns | 0.000 | 0.000 |
| logs | 8 | 1 | 1 | 1 | route | logs | 0.028 | 0.028 |
| chat | 4 | 1 | 1 | 1 | route, inner | chat | 0.001 | 0.001 |
| investigate | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| reports | 1 | 1 | 1 | 1 | route, inner | reports | 0.000 | 0.000 |
| hunts | 1 | 1 | 1 | 1 | route | hunts | 0.000 | 0.000 |
| approvals | 2 | 1 | 1 | 1 | route | approvals | 0.001 | 0.001 |
| knowledge | 4 | 1 | 4 | 1 | route | knowledge | 0.000 | 0.000 |
| runbooks | 7 | 1 | 7 | 1 | none | none | 0.103 | 0.007 |
| memory | 5 | 1 | 5 | 1 | none | none | 0.000 | 0.000 |
| personas | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| metrics | 9 | 1 | 9 | 1 | route | metrics | 0.000 | 0.000 |
| team | 1 | 1 | 1 | 1 | route | team | 0.000 | 0.000 |
| effectiveness | 3 | 1 | 3 | 1 | none | none | 0.016 | 0.013 |
| cost | 1 | 1 | 1 | 1 | inner | none | 0.001 | 0.001 |
| models | 2 | 1 | 1 | 1 | route, inner | models | 0.000 | 0.000 |
| baseline | 2 | 1 | 1 | 1 | route | baseline | 0.000 | 0.000 |
| batchjobs | 2 | 1 | 1 | 1 | route | batchjobs | 0.000 | 0.000 |
| inbox | 2 | 1 | 1 | 1 | route, inner | inbox | 0.000 | 0.000 |
| whats_new | 0 | 0 | 0 | 0 | none | none | 0.000 | 0.000 |
| sources | 2 | 1 | 2 | 2 | route | sources | 0.003 | 0.004 |
| audit | 2 | 1 | 1 | 1 | route | audit | 0.002 | 0.002 |
| tuning | 2 | 1 | 1 | 1 | route, inner | tuning | 0.010 | 0.010 |
| settings | 1 | 1 | 1 | 1 | route, inner | settings | 0.000 | 0.000 |
| users | 2 | 1 | 1 | 1 | inner | none | 0.001 | 0.001 |
| roles | 2 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| account | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |

### Desktop (1440x900), dark

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | 11 | 1 | 10 | 1 | route | overview | 0.000 | 0.000 |
| dashboards | 1 | 1 | 1 | 1 | route | dashboards | 0.018 | 0.018 |
| standup | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| cases | 9 | 1 | 9 | 2 | route | cases | 0.000 | 0.000 |
| case_manager | 2 | 1 | 1 | 1 | route, inner | case_manager | 0.040 | 0.039 |
| campaigns | 2 | 1 | 2 | 2 | route, inner | none | 0.000 | 0.000 |
| logs | 8 | 1 | 1 | 1 | route | logs | 0.028 | 0.028 |
| chat | 4 | 1 | 1 | 1 | route, inner | chat | 0.001 | 0.001 |
| investigate | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| reports | 1 | 1 | 1 | 1 | route, inner | reports | 0.000 | 0.000 |
| hunts | 1 | 1 | 1 | 1 | route | hunts | 0.000 | 0.000 |
| approvals | 2 | 1 | 1 | 1 | route | approvals | 0.001 | 0.001 |
| knowledge | 4 | 1 | 4 | 1 | route | knowledge | 0.000 | 0.000 |
| runbooks | 7 | 1 | 7 | 1 | none | none | 0.103 | 0.007 |
| memory | 5 | 1 | 5 | 1 | none | none | 0.000 | 0.000 |
| personas | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| metrics | 9 | 1 | 9 | 1 | route | metrics | 0.000 | 0.000 |
| team | 1 | 1 | 1 | 1 | route | team | 0.000 | 0.000 |
| effectiveness | 3 | 1 | 3 | 1 | none | none | 0.011 | 0.013 |
| cost | 1 | 1 | 1 | 1 | inner | none | 0.001 | 0.001 |
| models | 2 | 1 | 1 | 1 | route, inner | models | 0.000 | 0.000 |
| baseline | 2 | 1 | 1 | 1 | route | baseline | 0.000 | 0.000 |
| batchjobs | 2 | 1 | 1 | 1 | route | batchjobs | 0.000 | 0.000 |
| inbox | 2 | 1 | 1 | 1 | route, inner | inbox | 0.000 | 0.000 |
| whats_new | 0 | 0 | 0 | 0 | none | none | 0.000 | 0.000 |
| sources | 2 | 1 | 2 | 2 | route | sources | 0.003 | 0.004 |
| audit | 2 | 1 | 1 | 1 | route | audit | 0.002 | 0.002 |
| tuning | 2 | 1 | 1 | 1 | route, inner | tuning | 0.010 | 0.010 |
| settings | 1 | 1 | 1 | 1 | route, inner | settings | 0.000 | 0.000 |
| users | 2 | 1 | 1 | 1 | inner | none | 0.001 | 0.001 |
| roles | 2 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| account | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |

### Phone (390x844), light

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | 9 | 1 | 8 | 1 | route | overview | 0.027 | 0.027 |
| dashboards | 1 | 1 | 1 | 1 | route | dashboards | 0.000 | 0.000 |
| standup | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| cases | 9 | 1 | 8 | 1 | route | cases | 0.000 | 0.000 |
| case_manager | 2 | 1 | 1 | 1 | route | case_manager | 0.002 | 0.002 |
| campaigns | 2 | 1 | 2 | 2 | route, inner | campaigns | 0.000 | 0.000 |
| logs | 8 | 1 | 1 | 1 | route | logs | 0.034 | 0.038 |
| chat | 3 | 1 | 1 | 1 | route, inner | chat | 0.242 | 0.242 |
| investigate | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| reports | 1 | 1 | 1 | 1 | route, inner | reports | 0.000 | 0.000 |
| hunts | 1 | 1 | 1 | 1 | route | hunts | 0.000 | 0.000 |
| approvals | 2 | 1 | 1 | 1 | route | approvals | 0.023 | 0.023 |
| knowledge | 4 | 1 | 4 | 1 | route | knowledge | 0.000 | 0.000 |
| runbooks | 12 | 1 | 5 | 1 | none | none | 0.025 | 0.021 |
| memory | 5 | 1 | 5 | 1 | none | none | 0.000 | 0.000 |
| personas | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| metrics | 9 | 1 | 9 | 1 | route | metrics | 0.016 | 0.016 |
| team | 1 | 1 | 1 | 1 | route | team | 0.003 | 0.003 |
| effectiveness | 3 | 1 | 3 | 1 | none | none | 0.316 | 0.000 |
| cost | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| models | 2 | 1 | 1 | 1 | route, inner | models | 0.000 | 0.000 |
| baseline | 2 | 1 | 1 | 1 | route | baseline | 0.000 | 0.000 |
| batchjobs | 2 | 1 | 1 | 1 | route | batchjobs | 0.000 | 0.000 |
| inbox | 2 | 1 | 1 | 1 | route, inner | inbox | 0.000 | 0.000 |
| whats_new | 0 | 0 | 0 | 0 | none | none | 0.000 | 0.000 |
| sources | 1 | 1 | 1 | 1 | route | sources | 0.000 | 0.000 |
| audit | 2 | 1 | 1 | 1 | route | audit | 0.007 | 0.007 |
| tuning | 2 | 1 | 1 | 1 | route, inner | tuning | 0.016 | 0.016 |
| settings | 1 | 1 | 1 | 1 | route, inner | settings | 0.009 | 0.009 |
| users | 2 | 1 | 1 | 1 | inner | none | 0.001 | 0.001 |
| roles | 2 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| account | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |

### Phone (390x844), dark (no before run at this width)

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | not run | 1 | not run | 1 | not run | overview | not run | 0.027 |
| dashboards | not run | 1 | not run | 1 | not run | dashboards | not run | 0.000 |
| standup | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| cases | not run | 1 | not run | 1 | not run | cases | not run | 0.000 |
| case_manager | not run | 1 | not run | 1 | not run | case_manager | not run | 0.002 |
| campaigns | not run | 1 | not run | 2 | not run | campaigns | not run | 0.000 |
| logs | not run | 1 | not run | 1 | not run | logs | not run | 0.034 |
| chat | not run | 1 | not run | 1 | not run | chat | not run | 0.247 |
| investigate | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| reports | not run | 1 | not run | 1 | not run | reports | not run | 0.000 |
| hunts | not run | 1 | not run | 1 | not run | hunts | not run | 0.000 |
| approvals | not run | 1 | not run | 1 | not run | approvals | not run | 0.023 |
| knowledge | not run | 1 | not run | 1 | not run | knowledge | not run | 0.000 |
| runbooks | not run | 1 | not run | 1 | not run | none | not run | 0.022 |
| memory | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| personas | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| metrics | not run | 1 | not run | 1 | not run | metrics | not run | 0.016 |
| team | not run | 1 | not run | 1 | not run | team | not run | 0.003 |
| effectiveness | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| cost | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| models | not run | 1 | not run | 1 | not run | models | not run | 0.000 |
| baseline | not run | 1 | not run | 1 | not run | baseline | not run | 0.000 |
| batchjobs | not run | 1 | not run | 1 | not run | batchjobs | not run | 0.000 |
| inbox | not run | 1 | not run | 1 | not run | inbox | not run | 0.000 |
| whats_new | not run | 0 | not run | 0 | not run | none | not run | 0.000 |
| sources | not run | 1 | not run | 1 | not run | sources | not run | 0.000 |
| audit | not run | 1 | not run | 1 | not run | audit | not run | 0.007 |
| tuning | not run | 1 | not run | 1 | not run | tuning | not run | 0.016 |
| settings | not run | 1 | not run | 1 | not run | settings | not run | 0.009 |
| users | not run | 1 | not run | 1 | not run | none | not run | 0.001 |
| roles | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| account | not run | 1 | not run | 1 | not run | none | not run | 0.000 |

### Runbooks with the trials read answered empty (no-trials), desktop light

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| runbooks | 7 | 1 | 7 | 1 | route | runbooks | 0.121 | 0.006 |

The after build read 0.006 in three of four light runs and 0.006 in all four dark runs; one
light run, taken while the phone run was going on the same machine, read 0.046 (still inside
the budget). With its trial (the default scenario) a third run read 0.007 in both themes.

## Smoothness (`measure-smoothness.mjs` of Round 19)

The Round 19 script, unchanged, on the same two builds and the same seeded Demo, 28 pages, 1x
CPU, no API or chunk delay.

**axe and reduced motion.** On the after build, axe reads 0 violations on all 28 pages and the
twelve overlays in both themes, and the reduced-motion context reads 0 non-identity samples and 0
CSS transform animations on all 28 pages and three overlays in both themes. The route outlines,
the reveal and the static frames add no axe finding.

**Timing, light, medians of three runs.** Before: 11 budget readings over (Overview cold 532 against
500, Standup cold 508 against 400, Cases route ready 250 against 200, cold 447, TBT 113 and INP 144,
Logs INP 232 against 200, Knowledge route header 107 against 100 and cold 402, Audit cold 405,
Tuning cold 404). After: 3 over (Overview cold 540, Cases INP 192, Knowledge route header 150).
Standup's cold ready fell from 508 to 345 ms and Case Manager's route ready from 302 to 109 ms (the
inner page loaders are gone).

These timing figures move a lot between runs on this machine, so the over readings were repeated:

| Page, measure | Before runs | After runs |
|---|---|---|
| Knowledge route header (ms) | 107, 45, 117, 125 | 150, 121, 63, 91 |
| Cases INP (ms) | 144, 200 | 192, 136 |
| Overview cold ready (ms) | 532, 424 | 540, 689 |

The Knowledge and Cases figures overlap between the builds. The Overview's cold ready differs by
what "ready" now includes: the script waits until nothing inside `main` is `aria-busy`, and the
figures strip now stays busy until the posture figures land (its last ready signal is `busy` on
the after build and a loader on the before build), where the before build showed a caption and
was "ready" without them, so the two builds time different moments.
