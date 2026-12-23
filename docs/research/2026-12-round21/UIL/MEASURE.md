# R21-UIL measurements

Two scripts, run on production builds (`vite build`, stamped as CI builds it) served with `vite
preview` in front of a seeded Demo on the builder's machine. Nothing here records its address or
the account.

* **Before:** the round base `05583ede` (entry 318,059 B).
* **After:** this branch after part B (entry 310,055 B).

## Review rerun (2026-12-23, after the review fixes)

The review found that `measure-loading.mjs` never drew the light theme: the Console takes its
colour mode from the effective preferences (`prefs/effective`), which the script did not rewrite,
so every "light" run below this section was drawn dark (UIL-X4). The script now rewrites both
preference reads, sets the stored choice and the colour scheme, and stops unless the page draws the
theme it measures. Both builds were measured again on a freshly seeded Demo: the round base
`05583ede` (entry 318,059 B) and this branch after the review fixes (stamped entry 310,091 B), with
the same delays (1,400 ms per response, 700 ms per chunk). The base was measured again in light
only; the builder's dark readings of it, in the tables after this section, were drawn dark and
stand.

**Result.** At 1440x900 every page meets every budget in both themes. At 390x844 every page meets
every budget except Chat (CLS 0.244 light, 0.257 dark), which reads 0.247 on the base: the start
screen's suggestion grid reserves estimated heights for its frames at phone width and the landed
cards are taller, so the column grows when they land (a CHATUI layout, outside the loading
language; handed on in AS-BUILT). Runbooks with the trials read answered empty reads 0.006 in both
themes (0.121 before).

#### Desktop (1440x900), light

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | 11 | 1 | 10 | 1 | route | overview | 0.000 | 0.000 |
| dashboards | 1 | 1 | 1 | 1 | route | dashboards | 0.018 | 0.018 |
| standup | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| cases | 9 | 1 | 9 | 2 | route | cases | 0.000 | 0.000 |
| case_manager | 2 | 1 | 1 | 1 | route, inner | case_manager | 0.040 | 0.039 |
| campaigns | 2 | 1 | 2 | 2 | inner | none | 0.000 | 0.000 |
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

#### Desktop (1440x900), dark (no before run in dark)

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | not run | 1 | not run | 1 | not run | overview | not run | 0.000 |
| dashboards | not run | 1 | not run | 1 | not run | dashboards | not run | 0.018 |
| standup | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| cases | not run | 1 | not run | 2 | not run | cases | not run | 0.000 |
| case_manager | not run | 1 | not run | 1 | not run | case_manager | not run | 0.024 |
| campaigns | not run | 1 | not run | 2 | not run | none | not run | 0.000 |
| logs | not run | 1 | not run | 1 | not run | logs | not run | 0.028 |
| chat | not run | 1 | not run | 1 | not run | chat | not run | 0.001 |
| investigate | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| reports | not run | 1 | not run | 1 | not run | reports | not run | 0.000 |
| hunts | not run | 1 | not run | 1 | not run | hunts | not run | 0.000 |
| approvals | not run | 1 | not run | 1 | not run | approvals | not run | 0.001 |
| knowledge | not run | 1 | not run | 1 | not run | knowledge | not run | 0.000 |
| runbooks | not run | 1 | not run | 1 | not run | none | not run | 0.007 |
| memory | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| personas | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| metrics | not run | 1 | not run | 1 | not run | metrics | not run | 0.000 |
| team | not run | 1 | not run | 1 | not run | team | not run | 0.000 |
| effectiveness | not run | 1 | not run | 1 | not run | none | not run | 0.013 |
| cost | not run | 1 | not run | 1 | not run | none | not run | 0.001 |
| models | not run | 1 | not run | 1 | not run | models | not run | 0.000 |
| baseline | not run | 1 | not run | 1 | not run | baseline | not run | 0.000 |
| batchjobs | not run | 1 | not run | 1 | not run | batchjobs | not run | 0.000 |
| inbox | not run | 1 | not run | 1 | not run | inbox | not run | 0.000 |
| whats_new | not run | 0 | not run | 0 | not run | none | not run | 0.000 |
| sources | not run | 1 | not run | 2 | not run | sources | not run | 0.004 |
| audit | not run | 1 | not run | 1 | not run | audit | not run | 0.002 |
| tuning | not run | 1 | not run | 1 | not run | tuning | not run | 0.010 |
| settings | not run | 1 | not run | 1 | not run | settings | not run | 0.000 |
| users | not run | 1 | not run | 1 | not run | none | not run | 0.001 |
| roles | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| account | not run | 1 | not run | 1 | not run | none | not run | 0.000 |

#### Phone (390x844), light

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | 9 | 1 | 8 | 1 | route | overview | 0.027 | 0.027 |
| dashboards | 1 | 1 | 1 | 1 | route | dashboards | 0.000 | 0.000 |
| standup | 1 | 1 | 1 | 1 | inner | none | 0.000 | 0.000 |
| cases | 9 | 1 | 8 | 2 | route | cases | 0.000 | 0.000 |
| case_manager | 1 | 1 | 1 | 1 | route | case_manager | 0.001 | 0.002 |
| campaigns | 2 | 1 | 2 | 2 | route, inner | campaigns | 0.000 | 0.000 |
| logs | 8 | 1 | 1 | 1 | route | logs | 0.038 | 0.034 |
| chat | 3 | 1 | 1 | 1 | route, inner | chat | 0.247 | 0.244 |
| investigate | 1 | 1 | 1 | 1 | none | none | 0.000 | 0.000 |
| reports | 1 | 1 | 1 | 1 | route, inner | reports | 0.000 | 0.000 |
| hunts | 1 | 1 | 1 | 1 | route | hunts | 0.000 | 0.000 |
| approvals | 2 | 1 | 1 | 1 | route | approvals | 0.023 | 0.023 |
| knowledge | 4 | 1 | 4 | 1 | route | knowledge | 0.000 | 0.000 |
| runbooks | 12 | 1 | 5 | 1 | none | none | 0.026 | 0.021 |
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

#### Phone (390x844), dark (no before run in dark)

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| overview | not run | 1 | not run | 1 | not run | overview | not run | 0.027 |
| dashboards | not run | 1 | not run | 1 | not run | dashboards | not run | 0.000 |
| standup | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| cases | not run | 1 | not run | 2 | not run | cases | not run | 0.000 |
| case_manager | not run | 1 | not run | 1 | not run | case_manager | not run | 0.002 |
| campaigns | not run | 1 | not run | 2 | not run | campaigns | not run | 0.000 |
| logs | not run | 1 | not run | 1 | not run | logs | not run | 0.034 |
| chat | not run | 1 | not run | 1 | not run | chat | not run | 0.257 |
| investigate | not run | 1 | not run | 1 | not run | none | not run | 0.000 |
| reports | not run | 1 | not run | 1 | not run | reports | not run | 0.000 |
| hunts | not run | 1 | not run | 1 | not run | hunts | not run | 0.000 |
| approvals | not run | 1 | not run | 1 | not run | approvals | not run | 0.023 |
| knowledge | not run | 1 | not run | 1 | not run | knowledge | not run | 0.000 |
| runbooks | not run | 1 | not run | 1 | not run | none | not run | 0.021 |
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

#### Runbooks with the trials read answered empty, desktop light

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| runbooks | 7 | 1 | 7 | 1 | route | runbooks | 0.121 | 0.006 |

#### Runbooks with the trials read answered empty, desktop dark

| Page | Marks before | Marks after | Words before | Words after | Page loaders before | Page loaders after | CLS before | CLS after |
|---|---|---|---|---|---|---|---|---|
| runbooks | not run | 1 | not run | 1 | not run | runbooks | not run | 0.006 |







### Is the ring on screen? (review findings X1, X2, X9)

A probe beside the script (the same sampler and delays, not kept in the repository) counted the
frames after the first 400 ms in which a first-load region existed and no ring was visible inside
the viewport, light theme, this branch after the fixes:

| Page | 1440x900 | 1366x768 | 390x844 |
|---|---|---|---|
| Chat | 1 frame | 1 frame | 1 frame (73 frames, 2.2 s, before the review fixes) |
| Runbooks | 0 (ring at y 583 to 704) | 0 (ring at y 517 to 703; at y 803 before) | 86 frames, 1.4 s: the library list starts below the fold |
| Agent effectiveness | 0 | 40 frames, 0.64 s | 41 frames, 0.65 s: once Agent health lands, the auto-close review is the next region, below the fold |
| Cases | 0 | 0 | 0 (a moving bar and no ring before) |
| Settings | 0 (ring at y 266 to 270 through the hand-over; 470 then 297 before) | 0 | 0 |
| Audit log, Models | 0 | 0 | 0 |

The one frame on Chat is the hand-over frame between the unseen-layout region and the suggestions'
frames. The Runbooks phone list and the Agent effectiveness case are recorded as limitations: no
waiting region is on screen there, so a viewport-aware choice of ring would change nothing.

## The loading language (`measure-loading.mjs`, SPEC 13.4)

Every API response held 1,400 ms and every lazy chunk 700 ms; each page reached by a hash change
from a settled page; every animation frame sampled until the page is ready plus 500 ms; CLS from
the hash change to 5 s. Marks are moving loading marks visible in one frame (live markers
excluded); words are visible text nodes starting with "Loading"; page loaders are the
`layout="page"` loaders seen in order (`route` is a route fallback on the base build, which does
not name its page; `inner` is a page-level loader inside a page). Budgets: marks at most 1, words
at most 2 (the ring's label and a header count), only the route fallback of the page navigated
to, CLS at most 0.05.

These are the builder's runs, before the review. Their "light" tables were drawn in the dark
theme (UIL-X4); the review rerun above supersedes them.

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

### Review rerun: the 10 ms rule (SPEC 13.4)

SPEC 13.4 also asks that no page's route header or route ready read worse than its before figure by
more than 10 ms; the builder's record counted only the Round 19 absolute budgets (UIL-R6). In the
review both builds were timed in the same session on the freshly seeded Demo (the Round 19 script,
light, medians of three runs, 1x CPU), the round base against this branch after the review fixes:

| Page | Route header before | after | change | Route ready before | after | change | Over 10 ms |
|---|---|---|---|---|---|---|---|
| overview | 71 | 52 | -19 | 148 | 209 | +61 | ready |
| dashboards | 42 | 44 | +2 | 46 | 49 | +3 | no |
| standup | 48 | 40 | -8 | 105 | 76 | -29 | no |
| cases | 48 | 106 | +58 | 210 | 150 | -60 | header |
| case_manager | 73 | 64 | -9 | 210 | 186 | -24 | no |
| campaigns | 44 | 40 | -4 | 49 | 44 | -5 | no |
| logs | 56 | 46 | -10 | 153 | 197 | +44 | ready |
| chat | 52 | 55 | +3 | 64 | 73 | +9 | no |
| investigate | 45 | 45 | +0 | 59 | 50 | -9 | no |
| reports | 43 | 46 | +3 | 48 | 49 | +1 | no |
| hunts | 44 | 45 | +1 | 62 | 61 | -1 | no |
| approvals | 44 | 46 | +2 | 52 | 50 | -2 | no |
| knowledge | 95 | 96 | +1 | 110 | 113 | +3 | no |
| runbooks | 51 | 44 | -7 | 84 | 77 | -7 | no |
| memory | 52 | 44 | -8 | 58 | 48 | -10 | no |
| personas | 37 | 46 | +9 | 42 | 53 | +11 | ready |
| metrics | 52 | 45 | -7 | 92 | 69 | -23 | no |
| team | 46 | 44 | -2 | 53 | 49 | -4 | no |
| effectiveness | 45 | 51 | +6 | 58 | 57 | -1 | no |
| cost | 48 | 54 | +6 | 52 | 57 | +5 | no |
| models | 59 | 59 | +0 | 66 | 68 | +2 | no |
| baseline | 41 | 45 | +4 | 46 | 50 | +4 | no |
| jobs | 41 | 38 | -3 | 46 | 42 | -4 | no |
| inbox | 46 | 43 | -3 | 50 | 47 | -3 | no |
| whats_new | 46 | 47 | +1 | 51 | 51 | +0 | no |
| sources | 56 | 54 | -2 | 69 | 66 | -3 | no |
| audit | 63 | 58 | -5 | 77 | 74 | -3 | no |
| tuning | 49 | 51 | +2 | 65 | 65 | +0 | no |
| settings | 40 | 39 | -1 | 45 | 50 | +5 | no |
| settings_rules | 48 | 46 | -2 | 54 | 50 | -4 | no |
| users | 44 | 46 | +2 | 49 | 53 | +4 | no |
| roles | 43 | 43 | +0 | 55 | 56 | +1 | no |
| docs | 43 | 45 | +2 | 48 | 51 | +3 | no |
| account | 75 | 100 | +25 | 92 | 114 | +22 | header, ready |

Five pages read over 10 ms in that session. Each was timed twice more on both builds (three runs a
time); the three medians of each build:

| Page, measure | Base | This branch | Reading |
|---|---|---|---|
| Cyber Defence Center, route ready (ms) | 148, 180, 181 | 209, 162, 168 | overlap; median of medians 180 against 168 |
| Cases, route header (ms) | 48, 114, 55 | 106, 49, 117 | two clusters, about 50 and 110, on both builds: not decidable from these runs |
| Logs, route ready (ms) | 153, 142, 131 | 197, 123, 150 | overlap; 142 against 150, within 10 ms |
| Agent personas, route ready (ms) | 42, 43, 42 | 53, 47, 50 | 8 ms later on the median, within 10 ms, every run later |
| Account, route header and route ready (ms) | header 75, 91, 93; ready 92, 117, 103 | header 100, 84, 85; ready 114, 103, 97 | overlap; header 91 against 85, ready 103 against 103 |

So no page is shown worse by more than 10 ms on repeated runs, but the Cases route header cannot be
decided from them, and the Cyber Defence Center's route ready now waits for its strip's posture
figures (its strip stays `aria-busy` until they land; the base was ready on a caption). Both are in
the known-limitations hand-off. axe reads 0 on all 46 surfaces in both themes and the reduced-motion
context 0 non-identity samples and 0 transform animations on all 37 surfaces in both themes, on
this branch after the review fixes.
