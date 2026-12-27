# Guided tours: the browser pass

The TOUR SPEC 12.6 pass, run with [`measure-tours.mjs`](measure-tours.mjs) on 2026-12-23 against
a production build of `r21/tour` (stamped as CI builds it, served by `vite preview`) and a fresh
seeded Demo started from the same worktree for this run only. Chromium through Playwright 1.63,
axe-core from `webui/node_modules`. Before each tour the account's tour keys were reset
(`tours_seen: []`, `tours_offer: null`, `tours_auto: true`) and the browser's tour storage cleared;
every tour was started from the Help Center's **Guided tours** panel.

## Every tour, both themes, 1440 by 900 and 390 by 844

28 runs, 138 steps, every run ended on **Done**. For each step: axe-core with colour contrast over
the page, the ring against the anchor's target rect grown by its 4 px, `elementFromPoint` at the
middle of each ring edge with `pointer-events: auto` forced on the ring for the check only, layout
shifts whose sources are tour elements, focus on the step title, the step inside the viewport, and
a screenshot.

| Tour | 1440 light | 1440 dark | 390 light | 390 dark |
|---|---|---|---|---|
| Get to know the Console | 6 | 6 | 4 | 4 |
| Triage a case | 6 | 6 | 6 | 6 |
| Ask the assistant | 5 | 5 | 5 | 5 |
| Search logs | 5 | 5 | 4 | 4 |
| Connect and test a source | 5 | 5 | 4 | 4 |
| Work with runbooks | 5 | 5 | 5 | 5 |
| Hunts and the daily review | 5 | 5 | 4 | 4 |

The phone drops the steps SPEC 6 drops there: the Case Manager and Help Center rows (in the menu),
a source's last test (the cell is not shown), the chart's field list and the hunts' days.

| Check | Budget | Result |
|---|---|---|
| axe violations inside a step or the ring | 0 | **0** on all 138 steps |
| ring against its anchor's target | within 2 px | **0 px** on every anchored step |
| ring edges covered by another layer | 0 | **0** (the navigation included) |
| layout shifts from tour elements | 0 | **0** |
| focus on the step title | every step | every step |
| step inside the viewport | every step | every step |

Outside the tour, axe reported one finding twice (light and dark, 1440, triage step 6): `region`
on a risk factor's hover card that opened because the pointer, resting where the previous step's
Next had been, was over the factor once the card moved. It is the page's own hover card, not
part of a tour.

The first pass found two layout shifts on the hunts tour at 390 (light and dark, steps 3 and 4):
the ring following the report summary while the report loaded above it. The ring is now placed
with a transform and each step is its own element; the second pass above has none.

## The other checks

| Check | Result |
|---|---|
| Alt+2 with focus in the triage step "Views of one case" | Evidence selected; the step stays |
| `]` with focus in the same step | the case facts open (this width shows them as a sheet); the step stays |
| Escape in the chat composer with a chat step shown | the step stays (the key is the composer's) |
| Reduced motion | the step and the ring: no animation, transitions at the reduced-motion rule's 0.000001 s |
| Forced colours (Chromium emulation), Console and triage tours at 1440 | 12 steps, axe 0 in the steps, ring and edges as above |
| 320 by 256 and 1280 by 450 | the second Console step is inside the viewport at both sizes |
| The offer on Overview (`tours_offer: console:3`) | shown; Alt+T moves focus into the toaster |
| The offer on Chat at 390 by 844 | not shown |

## Not run here

A screen reader pass (NVDA with Firefox, VoiceOver with Safari) needs a machine this sandbox does
not have; it is a known limitation for the records. The Demo determinism check (two fresh seeded
Demos giving the same planned step ids per tour, width and theme) was run once, not twice.
