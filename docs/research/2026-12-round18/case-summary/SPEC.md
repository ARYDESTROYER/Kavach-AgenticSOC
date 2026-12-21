# Round 18: a visual case Summary (package SUM)

Status: built on `claude/round18` (base `d1533adc`). Research: the Round 18 Summary report and its
critique (sections 2 and 6 binding). This page is the contract the code, the tests and the
measurement script (`measure-case-summary.mjs`, beside it) check.

## 1. Goal

The operator said the Round 17 Summary "is just text". Measured on five Demo cases it held 126 to
168 words and no data graphic, and half of a 1460px pane was empty. The Summary becomes an
incident overview in the manner of Sentinel, Defender XDR, XSIAM and Falcon: a band of three
instruments, the AI's reading as the one block of prose, and one data graphic in every other
module, on recorded data only. Nothing on it decides, calls a model or changes the case (#3, #6).

## 2. Decisions as taken

- **D1 (yes).** The one-home rule is amended: the header keeps the current values as chips; the
  Summary draws the instrument behind them (the confidence against the auto-close bar, the risk's
  composition, the SLA clock). No other tab repeats the header's values.
- **D2 (yes, `/events` only).** After first paint the Summary reads
  `GET /api/cases/{id}/events?limit=50` once per case, only for a viewer who holds `sources:read`
  (the route writes one coalesced audit row per viewer, case and ten minutes). It never reads
  `/threat-context` (it can call enrichment providers). It does not read `/stages`: the gate meter
  labels its bar "today's policy" because the triage read carries today's policy, and the decision
  explainer around the meter still reads the recorded gate when opened.
- **D3.** The inspector keeps its Signal digest (the risk meter and the event count) and drops the
  "Show risk factors" disclosure: the Summary draws the factors.
- **D4.** No `event_digest` on the Case this round (no new mapping exception).
- **D5 (yes).** The Situation band sits before the AI summary.
- **Backend.** The triage read gains `related`: at most five cases from the case store, the ones
  correlation linked to this case first, then cases with the same entity, each
  `{case_id, case_number, title, verdict, status, created_at, relationship}` where `relationship`
  is a list of tokens (`correlated`, `same_entity`, `same_rule`). No enrichment, no log read, no
  model call; `[]` on the not-found shell and on any store failure.

## 3. Modules, order and layout

Fixed DOM order (reading, tab and screen reader order agree): the review note and an
investigation error (notices), then **Situation**, **AI summary**, **Response**, **Attack chain**,
**Activity**, **Scope**, **Related**. A module with nothing to draw does not render.

The grid follows the case pane (`@container/summary`): one column below 36rem, two from 36rem,
three from 64rem. Spans are packed row by row (`summarySpans`): each module has a preferred span
(Situation all, AI summary 2 or all, Response 1, Attack chain 1 when compact or all when full,
Activity 2, Scope 1, Related all), a module that does not fit closes its row by widening the
module before it, and the last module fills its row, so no cell is ever empty. With a compact
Attack chain at three columns, the Activity spans two rows and the chain and the Scope stack in
the column beside it (as built: a compact chain beside the Activity alone left a tall empty
panel). Typical rows at three columns: Situation; AI summary and Response; the chain over the
Scope beside a two-row Activity; Related.

| Pane | Situation | Below it |
|---|---|---|
| ~1460px | three instruments side by side | AI summary 2/3 + Response 1/3; chain and Scope stacked 1/3 + Activity 2/3 over two rows; Related full width |
| ~1100px | three instruments, captions wrap | the same rows, narrower |
| ~700px | verdict on its own row, then Risk and SLA side by side | every module full width; Scope and Related side by side |
| 390px | one instrument a row | one column; no horizontal overflow |

## 4. Each module and its encoding

**Situation** (one panel, three instruments with a hairline between them, each `role="img"` with a
full reading and a visually hidden list):

1. *Verdict and decision.* The verdict word with its glyph in the verdict colour and the confidence
   as a large numeral; a 0 to 100 percent track filled to the confidence with a labelled tick at
   the auto-close bar of today's policy for the verdict class. Auto-close off: the track is hatched
   and says so; needs human: "never closes automatically", no tick; policy unknown: no tick,
   "policy not known". The caption states the combined result in words (confidence at or above the
   bar and risk at or below the ceiling, or which one held it). Under it the decision line with
   its tag (Code, or Analyst when a person settled it): "Sent to an analyst by the case policy.",
   "Closed automatically by the case policy.", "Resolved by asha.iyer." and, for a person's
   classification, whether it agrees with the AI. "View record" opens the Decision record sheet.
   The meter sits inside `DecisionExplain`. An unassessed case reads "Awaiting AI" (and the run
   line while a run is queued or running), with no meter.
2. *Risk composition.* The score as a large numeral in `RiskExplain`, its band word, and a 0 to 100
   track filled by five stacked segments, one per factor, each `value x weight / total_weight`
   (the score is a weighted mean, so the segments add up to it), in five fixed chart colours, each
   placed at the sum of the parts before it with a 2px separator inside it (section 12). A ceiling tick at `max_risk_score` when auto-close is on for the
   verdict. A legend lists every factor with its contribution, largest first; each label opens the
   factor's definition and this case's reason. "Mostly reputation" names the largest part. A case
   scored before 0.2.0 (no recorded weights) shows one segment, says the weights in force were
   not recorded, and lists the stored factor values (section 12).
3. *SLA clock.* The shown clock's phrase (the header's formatter) as the headline, then one bar per
   clock (response, resolution): elapsed against the target with a target tick; an overrun extends
   past the tick, hatched in the critical colour, and an overrun beyond four times the target is
   drawn with a break mark. Words on each row: "Met in 10m of 2h", "1h 56m left of 2h", "Overdue by
   44h". No SLA reading: the instrument is left out and the band reflows.

**AI summary** (ai). The model's reading in at most three sentences (16px, clamped), the
recommended action as one pill while the case is open, and "Logs queried" with the first query the
AI ran in a code fence and its matched count. **Key findings** from `rationale.evidence[]` sit in
the same module (beside the reading when it is 48rem wide): each finding's first sentence with a
Found or Clear mark (icon and word) and, when it cites events, an event-count chip that opens
Evidence narrowed to them.

**Response** (runbook run, any state). "3 of 12 steps done", then a strip of step cells grouped by
phase, each group labelled, each cell filled by state (done filled, not applicable hatched,
blocked outlined in the critical colour, waiting dashed, in progress half filled, to do empty), the
next step ringed; past 30 steps each phase is one progress bar. Under it the next step's title and
"Open step" while the case is open.

**Attack chain** (ai). From the triage read's techniques and their tactics in kill-chain order
(`lib/attack-tactics.ts`). One or two lit tactics: compact connected chips (tactic, then its
technique ids and names) over a 15-tick position strip. Three or more: the full strip of 15 tactic
cells, lit cells carrying their technique ids. "+N more" opens Threat context.

**Activity** (source and code). Two lanes with their own scales, never one axis: the *detection
window* (event ticks from the `/events` read, height and colour by severity, or a histogram past 40
events; without the read, a span bar from the first event to the first event plus the recorded
span, labelled "at scoring") and the *case clock* (opened, decided, people's actions, attachments
and the close or "now", from the case history). Between them "Xm to detect"; on the case clock
braces for the time to first response and to resolve. The lifecycle markers are numbered and listed
under the lane with their times in UTC; "All activity" opens Activity and "How this case was built"
opens the build story.

**Scope** (source). With the `/events` read: the distinct source IPs, users, hosts and destinations
with their event counts as bars, the primary entity first, at most six rows and "+N more". Without
it: the primary entity and the recorded rule values, and one muted line saying why (no access,
aged out, a push source, the source unavailable). Each value has Copy and Ask AI.

**Related** (code). A verdict mix bar over the related cases, then one row per case: a verdict dot
and word, the case number (a hover card, opens the case), the relationship words ("Same user",
"Linked by correlation", "same rule") and the status; the campaign as its own row.

## 5. Data sources

| Module | Source (already loaded unless marked) |
|---|---|
| Situation | case `verdict`, `confidence`, `risk_score`, `risk_breakdown.inputs`, `history`; triage `auto_close_policy`, `chips.risk.breakdown`, `sla` |
| AI summary | rationale `reasoning`, `tools[]`, `evidence[]`; case `recommended_action` |
| Response | the case's runbook run (Response tab read) |
| Attack chain | triage `mitre`, `mitre_total` |
| Activity | case `first_seen_millis`, `inputs.span_seconds`, `trigger_reason`, `history`, `status_history`; `/events` rows (lazy, `sources:read`) |
| Scope | case `entity`, `inputs.rule_values`; `/events` rows (lazy, `sources:read`) |
| Related | triage `related` (new); case `related_case_ids`; the campaign read |

The "first seen" defect is fixed: the Case has no `last_seen_millis`; the end of the detection
window is the `/events` maximum when loaded, else `first_seen_millis + span_seconds` labelled
"at scoring".

## 6. Empty and partial states

Never draw zero for a missing value: "not recorded" or the reason. AI not assessed: "Awaiting AI",
no meter. No SLA: the band shows two instruments. No runbook run: no Response. No technique: no
Attack chain. No events read: the span bar and a reason line, Scope with the recorded values. No
related case and no campaign: no Related.

## 7. Accessibility and motion

Every graphic is `role="img"` with a name that states the full reading, and a visually hidden list
or table carries the same data. Colour is never alone: words, glyphs, heights, hatching and outlines
carry it too. Interactive parts are buttons with 24px targets and focus rings. Numerals are tabular
and never truncated. Motion is state change only (the AI run ring); reduced motion is static. The
inspector's Signal digest stays; its factor disclosure is gone (D3).

## 8. Header (UI/UX items 11 and 18)

- The owner never shows a cut word: when the name would truncate it is dropped and the monogram
  stays, with the name in the accessible name and the tooltip.
- Below a 40rem pane the primary action keeps a short visible word ("Close", "Resolve", "Reopen",
  "Acknowledge", "Resume", "Review") and the case link actions move into Take action, so the header
  has one overflow menu (an icon with the name "Take action").

## 9. Acceptance checks (the measurement script)

A1. Every module other than the AI summary holds at least one data graphic (`role="img"` on an
svg, meter or bar). A2. The Situation band starts within the first 240px of the case pane. A3. At a
1460px pane no module in a row has more than 40% of its height blank below its content while its
neighbour is taller. A4. At 390px the document's `scrollWidth` is at most 390. A5. Light and dark.
A6. The contrast gate (`npm run gates`) passes. Screenshots at panes about 700, 1100 and 1460px and a
390px phone, light and dark, for a true positive resolved by a person, a false positive closed
automatically, a needs-human case open with a runbook, and a case with several ATT&CK tactics.

## 10. As built

- **Measured** (`measure-case-summary.mjs` beside this file, against the seeded Demo, light and
  dark, the four layouts, five cases: a true positive resolved by a person, a false positive
  closed automatically, a needs-human case escalated with a runbook, a true positive with four
  ATT&CK tactics and a needs-human case on hold with a runbook): 40 of 40 layouts pass. A1: every
  module but the AI summary draws at least one `role="img"` graphic (the Situation band up to
  eight). A2: the band starts 135px into the case pane at every width (the 118px header and the
  tab body's padding). A3: at the 1460px pane the largest blank share is 38%, the Scope beside a
  two-row Activity when the Attack chain is full. A4: `scrollWidth` 390 on the phone. A6 is the
  design gate; no token or colour changed in this package.
- **D2 as taken**: the Summary reads only the case's events (`/events?limit=50`) after first
  paint, for a viewer who holds `sources:read` and `cases:read`. It does not read `/stages`; the
  stages still load only when "How this case was built" opens.
- **The decision line** moved from the Round 17 Decision module into the Situation band, under the
  verdict. The authority sentence is no longer printed beside it; the gate caption and the
  decision explainer carry who decides and against what.
- **Layout**: with a compact Attack chain at three columns, the chain and the Scope stack beside a
  two-row Activity; with a full chain, the chain takes its own row and the Scope sits beside the
  Activity. Related cases take a full row at three columns.
- **Removed**: the Round 17 Next step, Decision, Detection, Context and Timeline modules and their
  tests (their rules moved to the Response, Situation, Activity, Scope and Attack chain models,
  tested in `summary/__tests__/models.test.ts`), `detectionFacts`, and the inspector Signal's
  factor disclosure (`RiskFactorProfile`, D3).
- **Records**: the Round 15, 16 and 17 records tests that pinned the Round 17 module files and
  wording now pin the Round 18 ones; `test_round18_case_summary_records.py` adds the `related`
  field, the read rule, the number kinds, D3 and the compact header.
- **Known limitations**: the docs screenshot `case-manager.webp` (README and quickstart) still
  shows the Round 17 Summary, with alt text to match, until a records package recaptures it; the
  Related module draws a campaign with no related case as one row without a mix bar; the
  scope counts come from at most the first 50 events the source returns.

## 11. Design review fixes (as built)

An independent design critic reviewed the first build from Demo screenshots (22 findings: 1
blocker, 10 majors, 11 minors). Where this section differs from sections 3, 4 and 10, this
section is what shipped. The fixes, each tested:

- **The Attack chain counts techniques, never tactics** (the blocker). ATT&CK files T1078 Valid
  Accounts under four tactics; the first build lit four cells, said "4 of 15 tactics" and drew
  four chips joined by arrows, a progression the case never showed. Each technique is now drawn
  once, at its home tactic (the first of its tactics in kill-chain order), with "+3 tactics" in
  muted words; the caption reads "1 technique, listed under 4 tactics"; on the 15-tick strip the
  home tactic is filled, the tactics it is only also listed under are outlined, and one bracket
  labelled with its id spans them. Arrows join only different home tactics. The full strip is
  picked by the number of techniques (four or more), never by lit tactics. The chain takes the
  row at two and three columns; a module 48rem wide stands each chip over its home tactic.
- **The case clock never invents time.** The close time is the recorded one; the drawn end alone
  keeps a minute so a lane has length. A case closed within a minute of opening reads "Closed at
  opening" or "Closed in under 1m" and draws one combined marker ("Opened and closed
  automatically at 01:34 UTC") and no lane.
- **Markers at their real times.** Co-timed markers merge into one ("1-2") instead of being
  pushed along the axis; a person's acknowledgement, assignment and status moves (from the
  status timeline and `acknowledged_at`) are markers; the first-response brace ends on the
  acknowledgement; the SLA's due times inside the lane are ticks, with the overdue stretch of a
  running clock hatched; a dashed connector joins the detection window's end to the opening
  ("16m to detect · 2m after the last event").
- **The verdict cell is a picture, not a paragraph**: one caption line ("Auto-close off for true
  positives · today's policy", "Meets bar 85% and ceiling 30"), one decision row ("Resolved by
  asha.iyer" with "agrees with AI" as a check mark) and View record; the whole two-condition
  sentence is the decision explainer's and the row's title. The gate fill is solid and only the
  part past the confidence is hatched. The band is three up from a 48rem band (verdict and risk
  side by side with the SLA under them from 34rem), the gate track at most 28rem.
- **Scope tells values apart**: a who-to-what flow from the events read (sources to targets,
  counted per pair; a user case starts at the user), the primary IP's reputation as recorded at
  scoring ("Malicious, at scoring" with a small meter), the counts said once when every value is
  in every event ("Each value in all 9 events read", no bars), bars only when counts differ and
  never at the cost of cutting a value. A short Scope (no events read) sits beside the Related
  cases and the Activity takes the row; a Scope that draws its flow takes the row at two
  columns.
- **Contrast**: every track (gate, risk, SLA, case clock, Scope bars) and every runbook step not
  yet done carries a 1px `--border-strong` outline, 3:1 against the panel in both themes; the
  contrast gate now measures that outline and the `primary`, `success` and `critical` fills the
  graphics use as their only cue, against the panel (226 axes).
- **Smaller fixes**: the campaign is one named chip (its name, else "Campaign of 2 cases: user
  vpatel, T1566 and T1078", never an empty control); the related cases draw one dot each up to
  three and a mix bar from four; the recommended action wraps to two lines rather than cut; a
  finding's mark follows the verdict ("Finding" on a benign case, "Found" in the high tone only
  on a true positive) and one finding sits under the reading; a one-event case reads "1 event at
  21:19 UTC" with no axis; the detection span is a bracket ("span 9m") and the trigger says
  "source severity 90"; Response cells are one width and phase names shorten to fit; content
  text is 12px; module links use action words ("Open runbook", "All related"); the phone header
  lets the title take two lines and shows the outcome as a short word ("TP", "Auto-closed")
  while the whole badge stays for assistive technology.
- **Measurement**: A1 counts only elements marked `data-summary-graphic` (a provenance tag's
  icon is `role="img"` and no longer passes a module); A3 runs at the 1100 and 1460px panes and,
  with `--fallback`, with the events read answered as aged out, and also fails a module whose
  largest blank band inside it passes 25% of its height. The build-story link sits under the
  legend, not at the panel's foot.
- **Screenshots** for the review were taken with the real fonts: the Vite dev server now allows
  the real folder a worktree's linked `node_modules` points to (`server.fs.allow`), where it had
  answered 403 for the Inter and JetBrains Mono files.

## 12. Code and accessibility review fixes (as built)

Two independent reviewers (code and accessibility) checked the integrated build against the seeded
Demo and the code: 11 findings (4 majors, 7 minors), all confirmed and fixed. Where this section
differs from the sections above, this section is what shipped.

- **The risk fill ends at the score (SUM-R1).** The parts were laid out by flow with a 2px gap
  between them, so each gap added 2px past the percentages: CASE-000045 (risk 29.1, ceiling 30)
  drew its fill to 30.7% and crossed the ceiling tick. Each part now sits at the sum of the parts
  before it (`RiskSegment.offset`), its width its contribution, and the separator is painted inside
  the part (an inset shadow), so the fill ends at exactly the score.
- **The detection window is honest about a sampled read (SUM-R2).** The events read returns the
  first 50 members. When the case holds more, the lane's header says so ("500 events · first 50
  shown"), the window runs to the later of the last event read and the last event at scoring, and
  a read collapsed to one moment reads "500 events, the first at 06:33 UTC", never "500 events at
  06:33". The histogram starts past 40 events (`TICK_MAX`), below the 50-row page, so it is
  reachable.
- **No stale events after a case switch (SUM-R3).** The events read is held with its case id; on
  the render after a switch the new case reads "loading" until its own read answers.
- **Related cases (SUM-R4).** A linked case the read did not resolve is "not read", its own outlined
  class in the mix, never counted as "not assessed". At most five rows show; "+N more in Related
  cases" opens the rest on Evidence.
- **A case scored before 0.2.0 (SUM-R5)** says "The weights in force were not recorded, so the
  parts cannot be drawn." and lists the five stored factor values (0 to 100), each in its own
  explainer: the factors are on the case, only the weights are not.
- **The Scope flow is a group, not an image (A11Y-1).** Its nodes hold Copy and Ask AI buttons, the
  role and scope words and the reputation meter, which an image's presentational children hid
  from Safari and Firefox screen readers (axe `nested-interactive`). The connector alone is the
  image, named with the whole reading, each node's role, internal or external, and the primary IP's
  reputation included. The accessibility spec now renders the flow.
- **Forced colours (A11Y-2).** Windows High Contrast painted every fill as Canvas and dropped
  gradients and ring outlines, so the meters, bars, ticks, done steps and the tactic strip
  vanished, and done runbook cells read as empty ones. Each drawn part carries a marker
  (`data-summary-fill`, `data-summary-hatch`, `data-summary-sep`) that the theme's forced-colours
  block maps to system colours (CanvasText, Highlight, GrayText, Canvas), and a track draws a real
  outline. The measurement script checks it (`--forced-colors`, A7).
- **Contrast of the cues (A11Y-3).** Event ticks keep their full ink and show the source severity
  by height only; a medium tick, a low reputation, a clock due soon and the needs-human share of
  the related mix take the panel text step of a fill that is under 3:1 on a light panel. The
  contrast gate now measures every fill the Summary uses as a cue (246 axes).
- **Response labels (A11Y-4).** A phase name shows whole or as its short form ("Invest.",
  "Recov."), never a lone letter or a cut word; when even the short form does not fit, the strip
  draws one row per phase with the whole name first. A one-line key names the cell states the run
  shows, and the not-applicable hatch is the full muted ink (3:1 or more).
- **Headings (A11Y-5).** The Situation band has a visually hidden h3, and its instruments ("AI
  verdict", "Risk score", "SLA") are h4s, so heading navigation reaches the band.
- **Copy names (A11Y-6).** A Copy button names the role and the value it copies ("Copy host
  vpn01"), so two hosts never share a name and no separator glyph is read aloud.
- **Measurement**: A6 checks the risk fill ends at the shown score and never crosses the ceiling
  tick at or below it; A7 (`--forced-colors`) checks every fill, hatch and track keeps a system
  colour under forced colours.
