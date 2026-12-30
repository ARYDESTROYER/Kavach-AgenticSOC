# Round 21: orchestrator sign-off on the specifications

Recorded on 2026-12-22 after every package SPEC was written, critiqued independently and revised.
The specs live beside this file, one folder per package (`FIX/`, `RBT/`, `UIL/`, `RBS/`, `KGD/`,
`SRC/`, `UIG1/`, `UIG2/`, `TOUR/`), each with its `SPEC.md` and the `CRITIQUE.md` it answers.
Where a spec and this note differ, this note wins.

## User questions (PLAN section 4)

The user has not answered the four questions yet. Every package builds on the recommended
default, and each spec keeps an "If the user answers ..." section so a different answer changes
only that section.

| Question | Default in force |
|---|---|
| 1. Start a runbook's trial version by hand | No. Start runbook lists it under "In trial (not published yet)" with the reason and starts only a Published version (RBT part 3 is not built). |
| 2. Vendor logos and vendor screenshots | No vendor logos or vendor screenshots. Original category marks with the vendor name in text; key guides from schematic drawings, our own Console screenshots and official links. |
| 3. More log sources | Presets over the existing receivers plus the records-envelope streams. No native pull connector this round. |
| 4. The fork's autorun | Not built. A narrower "AI assists the run" goes to ROADMAP. |

## Cross-package decisions

| Id | Decision |
|---|---|
| S1 | FIX-D13: `steps_skipped` stays a note-only Health check; it never degrades the verdict this round. |
| S2 | RBT reads PLAN 5.2's "first_specific fix" as the pre-selection fix. Best match stays the case's top-ranked match (RBT-D7); one pre-selection rule everywhere (RBT-D8). |
| S3 | UIL-D20 approved: UIL edits all four `RunbookEditor.tsx` placeholders; RBS part 4 owns the file after UIL. No `guard-allow/RBT.json`; UIL may change the one `LoadingGlyph` size attribute in `RuleEditor.tsx` after RBT merges. |
| S4 | UIL takes SRC's two one-line import changes (`Wizard.tsx`, `NotificationBell.tsx` import `LoadingState` from `@/design-system/loading`), which keep the mark catalogue out of the entry chunk. |
| S5 | RBS G10 corpus thresholds are approved as stated in RBS STEP-1. A method that misses its gate is built but stays out of the Settings choices and is recorded in known limitations; the orchestrator decides, not the builder. |
| S6 | RBS Demo behaviour: prefer a Demo-scoped selection method (held in the Demo state, never written to the stored preferences, never ending a real trial) so a person evaluating in the seeded Demo can switch methods and see the result. Only if the Demo architecture cannot hold it without touching real stores does the spec's `409 runbook_selection_demo` lock apply, and then the Compare methods sheet must show every method on the Demo cases. |
| S7 | KGD's guide data path is `docs/guides/keys/*.toml` (excluded from the Help Center build by the anchored `/guides/` pattern). FIX SPEC 14.3 and its file table, SRC SPEC 2.1 (`http-syslog.md` order) and SRC SPEC 2.2 and 4.9 (no `draft.ts` predicate) follow KGD. The `elastic.py` manifest edit is KGD part 1. |
| S8 | KGD open point 1: the support matrix page links each connector's guide. Open point 2 (a page-level link in the wizard) is not built; the triggers under the credential fields cover the wizard's source flow. |
| S9 | SRC-D23 approved: the ceiling resolver split in `engine/priority.py` fixes the pre-existing bug where a declared ceiling on a push source made every event Critical. Tests must cover pull and push sources. |
| S10 | SRC-D9 approved, including the one-line `engine/demo_sources.py` edit that keeps the seeded history deterministic. |
| S11 | SRC-D30: the Palo Alto Networks CEF preset is held (the vendor no longer supports CEF on current PAN-OS). The generic CEF preset ships. CrowdStrike SIEM Connector stays held. |
| S12 | UIG1 part 2a (the Demo seed change for On hold cases) is not built this round; it goes to ROADMAP. UIG1's What's new highlight text must not depend on it. |
| S13 | UIG1-D2 and the jobs table are reconciled to the existing token: a running job keeps the info tone; UIG1-D2 is amended to say so. |
| S14 | UIG2 converts `Investigate.tsx` to UIG1's fact components (UIG2-D26) and deletes its guard allowance. |
| S15 | UIG2 15.1 and 15.2 (reversing the Round 14 operator choices C9 A and C2) are not built: they reverse decisions the user made, so they wait for the user. |
| S16 | The release pill change that amends AGENTS.md's release identity rule is declined; UIG2 15.3 applies (the version stays visible at every width, the accessible name gains the channel word). |
| S17 | TOUR: the one-shot tour router key and the Demo chip item are dropped (entry bytes); tour deep links go to ROADMAP. All seven tours are required. The gate uses whichever store measures smaller on the stamped build, the counter store by default. |
| S18 | PLAN 5.3 gains the rows the specs list: `state.py` (RBS part 1); `engine/runbook_trial_running.py`, `engine/demo_runbook_trial.py`, `api/routes_runbook_trials.py` (RBT, then RBS part 2); `models.py` `RunbookCandidate` (RBT, then RBS part 2); `lib/types-runbooks.ts` (RBT, then RBS part 4); `engine/priority.py` and `engine/demo_sources.py` (SRC part 1); `engine/demo_elastic.py` (FIX); `design-system/catalog.ts` (UIL, then SRC part 2, then UIG1); `webui/scripts/gate-contrast.mjs`, `gate-cvd.mjs` and `soc/__tests__/design-gates.test.ts` (UIG1); `bundle-first-paint.test.ts` (RBT, UIL, KGD part 2, UIG1, TOUR part 2, in merge order). |
| S19 | Anchor grammar for the tour: `data-tour="<area>.<name>"`, set only where a tour step names it, added by TOUR part 2 after every UI package merges. |
| S20 | Push-event band rounding (SRC open point) goes to ROADMAP. |

## Process for the builds

Wave 1: FIX, RBT, UIL, RBS part 1, KGD part 1, SRC part 1, each in its own worktree from the
`claude/round21` base, built, reviewed through two independent lenses (contract and correctness;
experience, copy and accessibility where there is Console work), fixed and verified, then merged in
the order FIX, RBT, RBS part 1, KGD part 1, SRC part 1, UIL. The full backend suite and the full
Console suite run once on the merged wave rather than in every package, which keeps the machine's
load reasonable; each package runs its own targeted tests and gates.

## Wave 1 rulings (2026-12-23)

Wave 1 (FIX, RBT, RBS part 1, KGD part 1, SRC part 1, UIL) merged into `claude/round21` with every
gate green (`WAVE1.md`). Rulings on what the packages left open:

| Id | Ruling |
|---|---|
| W1 | UIL-R7: UIL's own 634 B of entry code is accepted against its 300 B allowance. The merged entry chunk is 310,091 B stamped, 7,968 B below the Round 21 base, because S4 took the design-system barrel out of the entry. The ledger's allowances are re-based on the new headroom: UIG2 at most 80 B, TOUR at most 350 B, every other package 0 B, reserve at least 150 B; no package may spend the S4 saving. |
| W2 | RBS D-14 (S6) stands: the Demo holds a selection method in the Demo state, never in the stored preferences. RBS part 2 reads it from the Demo state on Demo paths, `GET /api/settings` overlays it while Demo is on, and RBS part 4 replaces the SPEC 9.1 refusal sentence with Demo copy that says the choice lasts for this Demo session and changes nothing stored. |
| W3 | RBT-X5 (the rule editor names both ways out of a trial skip) is accepted. |
| W4 | Journal headings carry the real UTC time of the work. |

## Wave 2 rulings (2026-12-23)

Wave 2 (SRC part 2, KGD part 2, UIG1, UIG2, RBS parts 2 to 4, TOUR part 1) merged into
`claude/round21` at `6ab6f00a` with every gate green (`WAVE2.md`). Rulings on what it left open:

| Id | Ruling |
|---|---|
| W5 | KGD C1 is accepted. The entry is unchanged; the SecretField chunk's 6,470 B (against SPEC 10's 4,000 B) and the 11,469 B of host UI are lazy and load only where a credential field shows. `ENTRY-LEDGER.md` records both figures; no known limitation. |
| W6 | RBS-A3: Weighted score stays built and choosable for now; Rules stays the default. Wave 3 commissions a second holdout from `RBS/HOLDOUT-BRIEF.md` alone, written by an agent that has no file tools and no checkout, and runs G1 to G11 on it. The second holdout decides: a method other than Rules is choosable only if it passes there, and the first holdout becomes a development split. Similar description and AI picks may be retuned on the tune corpus and the first holdout only, frozen and hashed before the second holdout enters the tree; Weighted score's weights stay frozen. |
| W7 | UIG2 UX-4 is approved: the optional `flush` prop of `components/logs/EventPhoneList.tsx` is UIG2's (a PLAN 5.3 row). |
| W8 | UIG2 UX-10: one rule. The report's lead footer keeps its top rule and the last lead row draws no rule of its own beside it, so one hairline separates the rows from the footer. |
| W9 | UIG2 UX-6 waits for the user (S15); the gap at 1920px stays in the known limitations. |
| W10 | TOUR TX-8: SPEC 5.6 stands (a first step shows nothing until its anchor resolves), and part 2 makes every tour's first step resolve at once, centred or on an element present at its page's first paint, held by the anchor contract test. |
| W11 | TOUR TX-9: part 2 ships the Help Center tours panel and the palette's tour group with the gate; the gate does not merge without them. |
| W12 | TOUR TX-10: the section keywords stay (SPEC 5.9). |
| W13 | TOUR TX-11: Don't show again stays one press with no confirmation. It writes the switch Settings shows, and the Help Center's tours page says where to turn tours back on. |
| W14 | TOUR TX-14 (forced colours: the Switch thumb and the primary Button edge) is fixed in wave 3's leftovers with the reviewer's classes, and the design gates run again. |
| W15 | TOUR part 2 may add at most 400 B to the entry (W1's 350 B plus 50 B from the reserve, which keeps at least 100 B); 350 B is the aim. |
| W16 | Wave 3 leftovers, each with a test: RBS's rollback lane step for `Case.selection_facts` and a `pattern:` rule (D-27); the chosen selection card in forced colours (X8); KGD's `check-guides.mjs` step 6 opening Browse connectors from Sources; UIG1 L1-5 (`_scheduler_failure` stamps `last_attempt_at`); the Cases search matching the case number its placeholder promises; the Jobs and Inbox progress bar names and the Jobs table's focusable scroll region where they reproduce. SRC H3 and X5, UIG1 X8 and the idle-machine timings go to ROADMAP or the known limitations through REC. |
| W17 | PLAN 5.9 item 1 reads: Settings shows the four methods, each case explains the method that chose its runbook, and Compare methods shows all four (three at $0); a method that misses its gate shows why and cannot be chosen. |
| W18 | The Journal entries the agents returned are appended by REC with their real UTC times (taken from the commits they describe where a returned heading is wrong) and without dashes. |

## Wave 3 rulings (2026-12-24)

Wave 3 (the second runbook selection holdout and its gate, the wave 2 leftovers, TOUR part 2)
merged into `claude/round21` at `c7c09af2` with every gate green (`WAVE3.md`). Rulings on what it
left open:

| Id | Ruling |
|---|---|
| W19 | RBS RS-057 and G1. Asked of the user on 2026-12-23: whether G1 should leave out a must-not pick that Rules makes too under the exact-match rule (RBS-D3, held by G11). Until the user answers, W6 stands as the gate step applied it: Rules is the only method that can be chosen, and INT reviews that state. If the user answers yes, a follow-up adds the exemption to G1, runs G1 to G11 again on both holdouts, makes Weighted score and AI picks choosable, keeps Similar description held back (G10), and the records say the rule was set after the second holdout was read. Dropping `suricata` from the built-in Scanning and reconnaissance runbook changes what Rules picks, so it goes to ROADMAP and is not done this round. |
| W20 | The second holdout stands as written. Its two recorded breaches (7 opaque scenarios against the brief's least of 8; RS-030's rule value `impossible_travel`) favour no method, nothing was edited or excluded, and `HOLDOUT2_RECORDED_BREACHES` pins them. REC states both in the RBS records. |
| W21 | TOUR's host chunk at 40,626 B is accepted and recorded as a known limitation with that figure. It is lazy and loads only when a tour starts; per-tour chunks would put a second load before the first step, which W10 rules out. TR2-C5 is accepted: a hosts chunk that fails to load renders nothing and throws nothing, as a failed lazy chunk did before. |
| W22 | The top bar Notifications popover's axe findings (aria-progressbar-name on its job bars, one heading-order) are fixed in INT. The fix may add at most 96 B to the entry, measured stamped and recorded in `ENTRY-LEDGER.md`; the bell test's pinned name changes only if the new name is at least as true. |
| W23 | INT's closing gates also run what wave 3 did not: the PostgreSQL acceptance lane against a local PostgreSQL 16, the rollback lane's two scenarios on the merged tree, and the idle-machine timings (the smoothness script's timing half and RBS D-20). The image builds need the registries this sandbox cannot reach; CI runs them on the pull request. |
| W24 | INT reviews the merged tree with all seven lenses of PLAN 5.8 plus its seams. It does not report what a ruling settles, a known limitation an AS-BUILT note already states (unless the real behaviour is worse), or Round 21 records that REC writes next; Help Center pages that describe behaviour wrongly are in scope. |

## Integration rulings (2026-12-24)

The integration review of `30560754` (eight lenses, each with an adversarial verifier) confirmed 20
findings and refuted 2 (SEAM-1, REC-3). Rulings for the fix tracks:

| Id | Ruling |
|---|---|
| I1 | Severity values (CON-1, SAFE-1, REC-1). The four preset severity value maps are re-based so each vendor level lands in the band Logs, Case Manager, the severity rail and event routing show for it (a vendor Medium reads Medium and does not fire the default severity signal). The parse preview shows that same band, from the score the event is stored at. A source cannot hold both severity values and a ladder maximum: create, update, `PUT /api/settings` and the parse preview answer `422 source_severity_map_invalid`, and the Configuration tab disables the ladder field beside severity values with one sentence saying why. The pages say what is read, including that a mapped value never reads Informational in this release. Storing a push event's projected magnitude (S20) stays in ROADMAP. |
| I2 | PERF-1. Normalisation turns each record into its event in one pass (a private generator); the public `normalise_ocsf` still returns a list. A deterministic test holds that at most two OCSF events are alive at once. |
| I3 | SEAM-2. C24 counts what polling holds back: in-scope events of the indices each feed owns under the poll's ownership rule, carve-outs left out, summed over distinct indices, and its sentences claim only that. SEAM-1 is refuted; the `_count_future` docstring is corrected to the poll's rule. |
| I4 | CON-4, EXP-3, REC-2. Settings shows the trial-ending sentence and the Demo notice only while a method other than the current one can be chosen. With Rules alone it says that Rules is the only method in this release and that Compare methods shows what the others would choose. The Help Center qualifies the same sentences. Both strings join the RBS AS-BUILT section 39 list of copy to change when a method ships. |
| I5 | TST-3. The chat tour's first step resolves while the chat layout is still pending (its anchor is drawn visible then), and a rendered test on each first-step page holds W10. |
| I6 | EXP-4 predates Round 21 and is fixed anyway: the open-row marker in the Case Manager queue reads in forced colours. EXP-1 and EXP-2 are fixed as their verifiers describe. W22's Notifications popover fix goes in the same track. |
| I7 | The Help Center findings (CON-2, CON-3, REC-4 with a version guard test, SEC-1, REC-5) are fixed in one docs track. |
| I8 | TST-1, TST-2 and TST-4 are fixed as their verifiers describe. |
| I9 | Only the merge step regenerates the knowledge corpus, the Console map and the generated types; the tracks do not commit them. |
| I10 | REC-3 is refuted as a release defect; REC indexes the research folder's README (SIGNOFF, WAVE2, WAVE3, W3FIX, INT and the package folders). |

## Rulings on what the integration left open (2026-12-24)

The integration merged its four fix tracks at `89b8aeba` with every gate green, ran the lanes and
the browser checks, and recorded what stayed open in `INT.md` sections 8 to 10 (head `f07c089d`).
Rulings:

| Id | Ruling |
|---|---|
| I11 | NEW-1 is fixed before release, as its verifier describes: the Severity section keeps the ladder maximum it saw when it opened, says the held sentence only while the field still holds that value, says for any other value that a source with severity values takes no ladder maximum, and reads an empty field as it should be. A test clears the held value, types a new one and checks the sentence and the save. |
| I12 | NP-1. A source that already holds both severity values and a ladder maximum reads as the refusal sentence says: while it holds a usable severity value map, its ladder maximum is ignored wherever a level is read, through the one per-source ceiling resolver, and the stored configuration is not rewritten. The Severity section says the held ladder maximum is ignored and offers to clear it. Saves keep the I1 rule and NP-1's leave-it-as-it-is rule. The pages, the SRC records and the known limitation say a source holding both reads by its severity values. No repair on load. |
| I13 | RBS D-20. A performance track brings the selection code within SPEC 11's design targets on an idle machine without changing any output: picks, scores, explanations, reasons and the selection record stay byte-identical on the tune split, holdout 1, holdout 2 and a differential test against the code as it stands at `f07c089d`. G1 to G11 are run again and must read exactly as `RBS/AS-BUILT.md` records. The measuring script is committed. If a target cannot be met without changing an output, the track stops at the best identical result and the known limitation states the figures. |
| I14 | The Explain hover line's axe `region` reading goes to ROADMAP. It is a best-practice rule, not a WCAG criterion, no budgeted check opens a hover line, and the Explain kit predates Round 21. It is not a known limitation. |
| I15 | The Cases route header reading (104 ms against 100 in one run, then 90, 84 and 83 ms) stays in `INT.md` only. Three repeats are inside the budget, so it is not a known limitation. |
| I16 | REC follows the I11 to I13 track. Besides PLAN 5.11 and `INT.md` section 8, it reconciles `INT.md` section 6 with the five breadcrumb warnings the knowledge check prints, copies the second verifiers' verdicts from the workflow record, marks `UIL/AS-BUILT.md`'s Chat at phone width note as superseded by `INT.md` section 10.4, and rewords the D-20 limitation with the figures I13 leaves. |

## Rulings on what the I11 to I13 tracks left open (2026-12-24)

The two tracks merged at `0a87e300` with every gate green and every SPEC 11 selection target met,
the selection outputs byte-identical to `08248fa4` (pinned digest `8623d544`), and G1 to G11
reading exactly as `RBS/AS-BUILT.md` section 33 records. The browser recheck on `c586b5f4` found no
defect (`INT.md` sections 11 and 12). Rulings on what stayed open:

| Id | Ruling |
|---|---|
| I17 | VSEV2-1. The Severity section tests scope to the section's real element (`source-section-severity`, or the region named Severity) with no fallback to the whole document. |
| I18 | VSEV2-2. The Console decides that a source holds severity values by the same usable-map rule the server reads (`clean_severity_value_map`: the key pattern after lower-casing, a number from 0 to 1000, never a boolean). One golden table of keys and values with the expected answer is read by a backend test against the server rule and by a Console test against the Console rule, so the two cannot drift. |
| I19 | The reload window after a source save (Round 19 code, found by the I11 work). Straight after a save the source page reads the source the save returned, so "Unsaved changes", the leave guard and the next save's expected revision read it too, and a second save before the list reload lands is not refused as a conflict. A test makes a second save in that window. The I11 `storedNow` work stays only if it is still needed after this. |
| I20 | A parse preview by source id whose draft changes the source's type reads the draft's type. Fix it in the parse preview with a test if the change stays inside it; otherwise it is recorded in the SRC notes as API only, and it is not a known limitation. |
| I21 | PERF2-V1. The reloaded catalogue test empties the shared caches first, as its sibling tests do. |
| I22 | PERF2-V2. The measuring script's "every runbook new" rows change Applies when too and are timed with the collector running (the paused reading may be shown beside it), and `RBS/AS-BUILT.md` section 43 is corrected. The caches keep fewer objects the collector tracks per entry (snapshots as tuples, one shared callback, compiled forms the collector can leave alone where Python allows it) with the outputs unchanged: the pinned digest, the differentials and G1 to G11 as before. Aim: under definition churn with the collector running, every method is no slower than at `08248fa4`. If that cannot be met without changing an output, record the figures in section 43 and in the known limitations. `gc.freeze()` after start-up goes to ROADMAP and is not done in this round. |
| I23 | PERF-V3. D-52 (the matcher's purity guard admits `weakref`) is ratified. D-56 (the definition caches take no lock) is ratified for the CPython the backend ships, where each table operation is one dictionary call; section 43's steps for adding the lock stay as the hand-off for a free-threaded build. The red intermediate commit `3a4f3f3c` stays in history; its merge parents and the merged head are green, and history is not rewritten. |
| I24 | The `test_rule_filter_feed_fields` flake (Round 21 code) gets a root cause and a fix before release. No retry, skip or loosened assertion. The file passes 50 runs of 50, alone and in the full suite's order of its neighbours. |
| I25 | The `InvestigationReads` act warning (a Round 20 test, the second time the `89b8aeba` mechanism has been seen) is fixed at its root. A sweep finds the other tests where lazy rows resolve after the test ends and fixes them the same way. `npm run test:strict` then reads 0 bytes of stderr in three runs in a row. |
| I26 | The idle stretch in the merge step's first full run is explained. Find the test that waited (rerun that stretch with `faulthandler_timeout` set so a stack is printed). A wait that has no bound gets one. If the machine paused instead, record the evidence in `INT.md`. |
| I27 | The `heading-order` reading on an open save-failure alert (`AlertTitle` is an `h5`) goes to ROADMAP, as I14 did. It is a best-practice rule, not a WCAG criterion, and the component predates Round 21. |
| I28 | The Knowledge route header reading (104 and 112 ms against 100, where the section 10 build reads the same in that hour) stays in `INT.md` only, as I15 did. |
| I29 | REC takes the Severity screenshots from the browser recheck only if they show no address, port or path, and it records the I11 to I28 outcomes. Rules stays the only method until the G1 question is answered. |

## Rulings on what the I17 to I28 tracks left open (2026-12-25)

The three tracks merged at `229e66fd` with every gate and lane green (19,039 backend tests with
one clock-dependent Round 20 failure, `test:strict` three times with no stderr, both rollback
scenarios), and the browser recheck on `eb219c52` found no Round 21 defect (`INT.md` sections 13
and 14). Rulings on what stayed open:

| Id | Ruling |
|---|---|
| I30 | The edited draft overwrite on the source page (Round 19, found by the I19 work) is fixed before release. A Configuration save sends the revision its draft started from. The page's own header saves (Turn on, Turn off, Make primary) move that revision forward and carry their own change into an edited draft, so a later Configuration save never undoes them. A change anyone else makes while a draft is edited is refused as a conflict with the existing alert, and that alert's Reload re-seeds the draft. A test covers each of the three paths. |
| I31 | VSRC2-1. The saved reading survives a remount inside the save window: the sources list the page and the Sources list read is patched with the saved source (keeping `can_browse`) before the reload. A test remounts between two saves with the reload pending, and the Sources list shows the saved name in the window. |
| I32 | VSRC2-2. The Console cannot know the stored order of numeral keys, because a parsed JSON object lists integer-like keys first. The golden table's comment says numeral key order is not pinned and why; the usable, held and savedBoth decisions do not depend on order. No code change. |
| I33 | VSRC1-3. A severity value too large for a float answers `422 source_severity_map_invalid`, never 500: the value check refuses it before converting it. The golden table gains the case. |
| I34 | The two Round 19 source page observations from the browser recheck are fixed: the saved toast names the source by its saved name, and the page's save bar takes the toast clearance, so toasts and the tour offer never cover its buttons. |
| I35 | V2-FLAKE-1. The Runbooks trials cases wait inside each case for the lazy Trials panel, or load its chunk once before the file, and a sweep finds every other first-render lazy chunk of the same shape. `npm run test:strict` then reads no stderr in three runs in a row. V2-FLAKE-2: the FIX as-built paragraph says the no-drain results were taken one case at a time and names the cases that warn only without the drain. |
| I36 | The clock-dependent Demo hunt test (Round 20) reads the same at every hour: it turns the Demo on at a fixed instant or picks a lead that kept its events. A run with the clock set at every half hour of a day proves it. The product is not changed unless it is wrong. |
| I37 | The three Console cases that run close to Vitest's 5 s limit under load (the Hunts Schedule axe case, and CaseDetail structure's "opens every tab" and "Alt+5 opens Activity") are made faster where a cheap cause exists; otherwise each gets an explicit 15 s timeout with a comment saying why. A timeout is not an assertion. |
| I38 | The tests that fail only under the flake worker's scheduler accelerant stay recorded in `INT.md`. The accelerant is not a CI condition, and none of them failed in a strict run. |
| I39 | I22 (c) is met in part. REC adds the known limitation in words that hold for both idle readings (`INT.md` sections 13.8 and 14), and `RBS/AS-BUILT.md` section 44 is corrected to claim no more than those readings show. ROADMAP gains `gc.freeze()` after start-up, compiled forms kept only for content seen twice, the `AlertTitle` heading level (I27) and the Explain hover line region (I14). |
| I40 | REC follows I30 to I37. It first merges `origin/Testing` (0.2.1 re-dated to 2026-12-23, #164) into the round branch and takes Testing's 0.2.1 records. It then writes the records PLAN 5.11 lists, with I16, I29 and `INT.md` sections 8, 11.8, 13.10 and 14. The What's new update id is `0.2.2.2026-12-r21`, after `0.2.1.2026-12-r20`. Rules stays the only method that can be chosen until the G1 question is answered, and no record says otherwise. |

## Rulings on what the I30 to I37 tracks and the records review left open (2026-12-25)

The two tracks merged at `c6293fdc` with `origin/Testing` (#164) and every gate and lane green
(19,002 backend tests passed, `test:strict` three times with no stderr, both rollback scenarios),
the records were written and merged, and the closing gates passed on `daa9a944` (`INT.md` sections
15 and 16). Two records reviews found twelve wording problems, all fixed (section 16.8). Rulings on
what stayed open:

| Id | Ruling |
|---|---|
| I41 | The Sources list's row switches and bulk actions (Round 19) send the revision the list reads, as the page's header saves do since VSRC3-1. A refusal saves nothing for that source, says it changed elsewhere and reloads the list; a bulk action counts its refusals apart from its failures and names one. Every other Console caller that rewrites an existing source is checked for the same gap and fixed or recorded. A test covers a row switch and a bulk action after someone else's change, each failing before. The known limitation and ROADMAP line for the list switches go, and the Help Center and `docs/USAGE.md` say the list's switches are refused the same way. |
| I42 | VSRC4-1. The I31 save window test asserts that the reopened page's More actions still lists Open in Logs, and fails when `patchSource` drops `can_browse`. |
| I43 | NP-FLAKE-V2-1. The Settings Health case loads its lazy section once before the file, and the KpiDrilldownPanel act warning in the independent drill-down spec (B34) is fixed at its root. A sweep finds the other cases whose default one second wait covers a cold lazy chunk, and fixes them the same way. Shown under load (busy loops beside the run), fail before and pass after. No retry, skip or loosened assertion. |
| I44 | The tours first-step Case Manager and Chat cases that time out under parallel load are made robust at their root, or get an explicit timeout with a comment saying why. |
| I45 | REC copies into `INT.md` section 15.2 the flake final verifier's I37 verdict and the NP-FLAKE-V2-1 text, and into section 3 the second verdicts of the ingest, docs and console tracks, from the workflow records that hold them, and records I41 to I44 in the CHANGELOG, known limitations, ROADMAP, `INT.md` and the Journal. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I41 to I44 tracks and the records review left open (2026-12-26)

The two tracks merged at `848b3b13` with every gate and lane green except one Round 13 backend
test that fails from 26 to 31 December (UTC), and the records were written and reviewed twice
(`INT.md` section 17). Rulings on what stayed open:

| Id | Ruling |
|---|---|
| I46 | The Round 13 Demo numbering test (`test_demo_numbers_keep_each_cases_own_date`) is fixed in the test, since the product is right: `1798a715` seeds the Demo with the clock pinned around `enable_demo` at three instants (mid-year, 26 December, mid-January) and checks that each case's number carries its own UTC creation year, that the sequence never repeats, and that a history seeded outside December spans both years. A verifier proves it with the clock set on every day from 20 December to 20 January and on two mid-year days, on the base and at the head. A sweep runs the backend files that seed the Demo or read the calendar with the clock moved to the last days of December, 1 January and 29 February, and fixes any other test that assumes where today falls in the calendar the same way. |
| I47 | NP-LIST-V1-1 is fixed in the server. Every source a save demotes from primary gets a fresh `updated_at`, on every path that clears `is_primary`, so a list or page save built on the reading from before someone else's Make primary is refused as `409 source_changed`. The viewer's own Make primary must not make their next save of the source it demoted refused: the Console takes the demoted source's new revision from the save's answer (an additive field) or holds that save until the reload lands. Route tests (200 before, 409 after) and a Console test of the viewer's own next save in the window. |
| I48 | A save that carries `expected_updated_at` for a source id that is not stored is refused and never creates the source again. It answers `409 source_changed` with an additive field saying the source was removed, so a client that knows only the code still refuses it, and the Console's refusal sentences say someone removed the source when that field is set. A save without a revision still creates a new source. Route and Console tests. |
| I49 | The Add flow's Save mappings sends the revision its own save returned, never one read just before, so a change someone else saved in between is refused with the existing conflict alert. A test fails before. |
| I50 | NP-LIST-V2-2. The Sources list puts each successful save's returned source into the list (keeping `can_browse`, as I31 does for the page), and the Make primary confirmation reads the row's current version by id when it is confirmed. A test: the viewer's own switch, then Make primary on that row from a dialog opened before the reload, is accepted. |
| I51 | NP-LIST-V2-1. The wizard's refusal check, sentence and refusal path leave the entry chunk and load on the error path only. The revision line stays in the entry and is accepted under W1 as a correctness fix, with its own ENTRY-LEDGER row. The I41 to I50 work adds at most 160 B to the 310,341 B entry, measured stamped; if it cannot, the worker records why and the merge step reports it. |
| I52 | NP-FLAKE-V2R2-1. Both `RunbookEditor` cases wait until their dialog takes pointer events before pressing Escape, as `openPaletteInput` does, through one shared test helper if more than one file needs it. A sweep finds every other case that presses Escape or clicks outside on a Radix layer it found outside act, and fixes it the same way; fail before under the stall model, pass after, and `npm run test:strict` three times with no stderr. |
| I53 | The load envelope (`FIX/AS-BUILT.md` section 9) stays as recorded: it needs less than about a fifth of a processor, which no CI runner or strict run has approached. No suite-wide change to Testing Library's query error, which would drop the page print from every failed query. It stays in ROADMAP section M as a test infrastructure item, not a product limitation. |
| I54 | The verifier problems copied under I45 are fixed in their own files: V-INGEST-4 (`docs/sources/pull.md`, the verifier's wording: per feed the check counts the same events as the held-back count, its total counts each index once, so on a data stream two feeds read the source page's total can be higher), V-INGEST-5 (the C8 sentence reads "The Future-dated events check counts the ones polling holds back", with its pins), V2-DOCS-1 (the two candidate promotion sentences on `docs/operations/upgrades.md` name 0.2.2, the version of this source, guarded as the other pages are), V2-DOCS-2 (`docs/reference/compatibility.md` says what the code does: the OpenSearch and Wazuh connectors are registered but this backend cannot read them yet, `read_support="not_yet"`, with a test that reads the manifests), V2-DOCS-3 (`INSTALL.md` and `README.md` name 0.2.2 where they mean this source, with the Compose excerpts matching the Compose files they quote) and V-CON-2 (each key guide's picture region is named after its own guide, so two open guides give two distinct names, with an axe test with two guides open that runs `landmark-unique`). |
| I55 | REC records I46 to I54 in the CHANGELOG, known limitations, ROADMAP, `INT.md` section 18, AGENTS, HANDOFF and the Journal, and fixes REC-V4-1 and REC-V4-2. REC-V4-3 is noted in the next Journal entry; the published entry is not rewritten. The known limitation on source revisions goes when I47 and I48 fix both server cases. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I46 to I54 tracks and the records review left open (2026-12-26)

The three tracks merged at `1937aec5` with every gate and lane green, and the records were written
and reviewed twice (`INT.md` section 18). Rulings on what `INT.md` section 18.10 left open, and on
the leftovers of the CI timing work (`FIX/AS-BUILT.md` section 10):

| Id | Ruling |
|---|---|
| I56 | NP-SRC-V2-1. On the Sources list, Make primary waits for that row's own save in flight: the row menu's Make primary is disabled while `busyId` is that row, as the switch is, and a confirmation made while the row's save is in flight waits for that save to land and builds its body on the source the save returned. Neither of the viewer's two saves is refused and no notice blames someone else. A Console test confirms Make primary while the row's switch save is held; it fails before. |
| I57 | NP-POLISH-V2-1 and NP-POLISH-V2-2. The two `round12-message` cases ("retries a failed lookup ..." and "quotes the clarified question ...") and the `RuleLink.hosts` case wait with `layerReady` before Escape, and `CaseDetail.requested-tab`'s "Loading the trace" read waits for what it reads. A sweep reruns the I52 Escape shape and the state read shape with each case alone (`vitest -t`) and with the files in shuffled order, under a late layer model and a scheduler model, so a case that is safe only because an earlier case in its file ran first is found and fixed the same way. Fail before (alone, under the models) and pass after; `npm run test:strict` three times with no stderr. `FIX/AS-BUILT.md` says the I52 sweep ran in file order. |
| I58 | `Settings.demoSelection`'s first wait, which timed out under heavy load, waits for the state it reads rather than for a timer. Fail before under the load harness or the stall model, pass after. |
| I59 | NP-DOCS-V1-2, the rest. `DEPLOY.md` (line 64 and section 3.5), `docs/concepts/architecture.md` (line 56) and `docs/ENVIRONMENT.md` (lines 163 to 164) say what the code does, as the README and the compatibility page now do: the Elasticsearch connector is read; the OpenSearch and Wazuh Indexer connectors are registered and this backend cannot read them yet. The manifest guard reads these pages too, including a sentence with no read verb. |
| I60 | NP-DOCS-V2-1. `INSTALL.md` Path D: after the step 6 excerpt, one sentence says to keep the excerpt's `TLSOC_VERSION` default equal to the `tlsoc-backend` default in the checkout's `deploy/docker-compose.tlsoc.yml`, with the guard test reading it. |
| I61 | NP-DOCS-V2-2 is settled by `6a1f7bc7`: the autouse fixture `_steady_source_test_deadlines` sets `source_test.SLOW_CALL_S` to 30 s for every test not marked `real_source_test_deadlines`, so C21 reads pass in `test_demo_elastic_pinned_statuses_and_receivers` whatever the load. The docs track proves it under a load harness on the merged head and records it; no pin is loosened. |
| I62 | NP-DOCS-V2-3. README stage 5 says what event routing does by default: a cluster from a feed declared as Events goes on when it shows a signal (or at risk 70 or more with `events_routing.mode` `volume`), a feed that declares no role goes on at risk 70 or more, and alert feeds go straight on, checked against `config.py` and `engine/events_routing.py`. |
| I63 | The threshold tuner's applied change to a feed's `severity_floor`, and its rollback, give the source a fresh `updated_at` in the same write, so a list or page save built on the earlier reading is refused (`409 source_changed`) and never writes the old floor back. A test fails before (the stale save answers 200 and restores the old floor). |
| I64 | `PUT /api/settings` gives a fresh `updated_at` to each source whose stored content it changes, and keeps the stored revision of each source it leaves unchanged, so a later page or list save built on the earlier reading is refused. The worker first finds which clients send `sources` on `PUT /api/settings`; if a Console page can write an older source over a newer one through it, the worker reports that with evidence for a ruling and does not change it in this track. A route test fails before. |
| I65 | The setup wizard's own Add a source flow takes `demoted` from its save's answer and puts each demoted source in its list with the new revision, as the Sources list does under I47, so an Edit opened on the demoted row in that window is accepted. A Console test fails before. |
| I66 | The receiver self check (`engine/receiver_test.py`, UDP) looks for its own datagram once more after its deadline passes, before it reports it as not received, so a pause after the send no longer reports a datagram that arrived as lost. A test with a pause between the send and the first read fails before. |
| I67 | The realtime bus never loses a subscriber's cancellation. The wait around `sub.drain()` in `realtime.py` is written so a cancellation that lands on the same loop pass as a frame or the timer still ends the subscriber (on Python 3.11, CI's, `asyncio.wait_for` can return the result and drop the cancellation). A test that cancels a subscriber with a frame and its timer on one pass ends promptly at the head and hangs before (bounded by the test's own timeout); the publish-many case passes under the pause plugin without `earlier_heap_frozen`. |
| I68 | The short limits the product sets by default and the tests leave alone (the runtime health probes, a source page part, the case and Logs event reads, the Logs explorer search) are swept as `FIX/AS-BUILT.md` section 10.2 swept the waits: each test a pause can fail at one of them takes `earlier_heap_frozen`, or a fake clock where the code takes one. No product limit and no test bound changes. Fail before under the pause plugin and pass after. |
| I69 | A suite-wide `gc.freeze()` after collection in `backend/tests/conftest.py` is measured over a full run in CI order (the longest pause, the total of the pauses, the wall time and the result, before and after) and adopted only if the run passes with no new failure and the longest pause falls; it must keep working with `earlier_heap_frozen`, whose `gc.unfreeze()` would otherwise undo it. The remaining heap growth by 7,500 tests is traced to its files and recorded, and a test module that keeps a cache past its file releases it as `1f7d3990` did. The setup collection cost over a full run is measured and recorded. |
| I70 | REC records I56 to I69 in the CHANGELOG (the changes a user or an API client can see: I56, I63 to I67), known limitations, ROADMAP section M (the CI timing items left open get lines), `INT.md` section 19, AGENTS, HANDOFF and the Journal. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I56 to I70 work left open (2026-12-27)

The four tracks merged at `48744195` with every gate and lane green, and the records were written
and reviewed twice (`INT.md` section 19). Pull request 166 was merged into `Testing` on 27 December
as `e8adb96e`, so this work and what follows go to `Testing` in a new pull request from this
branch. Rulings on what `INT.md` sections 19.10 to 19.13 left open:

| Id | Ruling |
|---|---|
| I71 | The 54 B of I65's wiring in the eager setup wizard stand. They are accepted under W1 as a correctness fix, as I51 accepted the wizard's revision line, with their own ENTRY-LEDGER row; no package allowance and no reserve is spent. The entry stays 8,439 B inside the 318,986 B budget. |
| I72 | NP-SRC-P7-V2-1. On the Sources list, Make primary also waits for every save of the list still in flight (the current primary's bulk or switch save among them) before it sends, and builds its body on what those saves returned, so a save of the primary source in flight when the viewer confirms Make primary on another row lands first and neither save is refused. A Console test with the primary's save held fails before. Nothing else on the list changes. |
| I73 | NP-BTIMING-V1-2. The four KV store registries (`chat_feedback`, `chat_starters`, `hunts` and `source_tests` in `backend/app/stores/`) stop keeping a store alive: each is keyed by the KV's id with a `weakref.finalize` that removes the entry when the KV goes, as `engine/source_posture.py` does. A test per registry shows a dropped KV leaves it after `gc.collect()` (it fails before), and the existing callers keep their behaviour. The conftest fixture that clears the registries stays. |
| I74 | NP-DOCS-V4-1. The three sentences that call `GET /api/health`'s `store_type` the log-surface client (`docs/TROUBLESHOOTING.md` lines 63 to 65 and 109 to 111, `docs/USAGE.md` around lines 3298 to 3311) say what `_state_store_probe` reports: `PostgresStateStore` or `SQLiteStateStore` for the SQL backends, so on a Postgres stack it confirms the state store. The health docs test reads these sentences too. |
| I75 | NP-DOCS-V4-2. The `docs/RUNBOOK.md` row and the `docs/TROUBLESHOOTING.md` note on `GET /api/setup/status`'s `es_connected` add that with no Elasticsearch key it answers true from the in-memory stand-in, and point to `es_connection_role` and `es_required_for_state` on the same response, or to Test connection, for a real check. The health docs test holds the clause. No API field changes. |
| I76 | NP-DOCS-V4-3. The read-claim guard in `test_round21_help_center_docs.py` also catches pull and pulled as verbs, the verb fetch in its forms and supported outside backticks; the verifier's six sentences join the shape test's claims, which fail before. Any page the wider guard then flags is corrected, never excluded. |
| I77 | The leftovers the docs track recorded: the `SECURITY.md` diagram's "Enrich: 19 providers" says the count the registry holds, held by the registry guard of I54; the OpenSearch and Wazuh manifest descriptions in `connectors/opensearch.py` and `connectors/wazuh.py` say what their `read_support` says (registered, not read by this backend yet), with any test that pins them updated. The frozen Compose comment stays until the next base protocol and is a known limitation. |
| I78 | REC records I71 to I77 in the CHANGELOG (I72, I73 and I77's manifest wording are visible), known limitations (the frozen Compose comment), ROADMAP section M, `INT.md` section 20, AGENTS, HANDOFF and the Journal, and names the new pull request into `Testing`. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I71 to I78 work left open (2026-12-27)

The three tracks merged at `40ec7e2e` with every gate and lane green, the records were written and
reviewed twice (`INT.md` section 20), and the branch was pushed to pull request 167 at `c38ef85e`.
I72 stands as built: Make primary waits for the row's own save and every save that leaves a source
primary, which covers every save that can refuse it or be refused by it, since the server demotes
only the primary. Rulings on what `INT.md` sections 20.13 to 20.15 left open:

| Id | Ruling |
|---|---|
| I79 | NP-SRC-P8-V2-1. The Sources list keeps the rows it is saving as a set: each row action (the Enabled switch, Make primary, Remove) adds the ids it saves and removes only its own when it settles, so one action's end never turns back on a row another action is still saving. Make primary also holds the primary source it demotes (the row the list reads as primary when it is confirmed) until it settles, so neither row's switch nor Make primary is sent on the list's reading while it runs. Console tests fail before: the verifier's case (the primary's switch save held, Make primary confirmed on another row, the switch save lands, and that row's controls stay disabled until its Make primary settles), and the demoted primary's controls stay disabled while the Make primary that demotes it is saving. Nothing else on the list changes. |
| I80 | `canBePrimary` offers Make primary only where the server keeps it: a pull ingest mode and, when the connector's manifest is known, a manifest whose ingest modes include pull, so a receiver stored with ingest mode pull is no longer offered it on the Sources list or in the wizard. A backend test checks that every registered connector's manifest lists pull exactly when `upsert_source` would keep it primary, and a Console test fails before. If the entry chunk grows, the bytes are accepted under W1 as a correctness fix with their own ENTRY-LEDGER row, as I71 did; growth over 64 B is reported before the merge. |
| I81 | NP-DOCS-V6-1 and the fallback claims I74 left. The `docs/RUNBOOK.md` State store unreachable row says a store that cannot be reached fails its probe and does not fall back, while a missing key, `es_store_enabled` off or a client that cannot be built (a CA certificate path that does not exist, for example) runs on the in-memory store with `status` ok and `store_type` `InMemoryESClient`, as `docs/TROUBLESHOOTING.md` section C says. The `COMPATIBILITY.md` state backend row and the comment on `Secrets.es_store_enabled` in `backend/app/config.py` say the same in place of "falls back if ES is unreachable" (a comment, no behaviour change). The health docs test reads all three. |
| I82 | NP-DOCS-V6-2 and NP-DOCS-V6-3, completing I76. In the read-claim guard a broad denial counts only when its clause names a connector this backend cannot read, refers back to one (it, them, neither, the source) or contrasts Elasticsearch with one; the natural denials of the verbs the guard reads (does not pull, fetch, poll or read; is not or isn't read, pulled, fetched or polled; nothing or no data is pulled, fetched, read or polled; neither is read; reads no data) count as denials. The verifier's three missed sentences join the shape test's claims and its eight true sentences its passes, every earlier shape sentence keeps its result, and a page the guard flags is corrected, never excluded. This is the guard's last widening in Round 21: what it still cannot read is written down as its limits in `FIX/AS-BUILT.md`, and a later miss is a ROADMAP line. |
| I83 | NP-DOCS-V6-4. The Enrichment bullet of `docs/TROUBLESHOOTING.md` and its pointer, the Enrichment row of `COMPATIBILITY.md` and the Help Center page `docs/intelligence/enrichment.md` give the count and names the registry holds (38 today, with the keyless providers on by default where a page lists them), written without dashes where a row holds one, and the registry guard of I54 and I77 reads all three. Records of earlier rounds (the HANDOFF commit table, `docs/ROADMAP_RESEARCH.md`, the Round 3 summary in `SECURITY.md`, the Round 3 row in `docs/ENVIRONMENT.md`) stay as history. |
| I84 | The other documentation leftovers: `docs/USAGE.md` section 32 gives the number of feature routers `discover_feature_routers` mounts (57 today) in place of 39, held by a test that counts them, and its opening sentence loses its dash; the `SECURITY.md` diagram is redrawn so every row of each box has the same width, with the two em dashes in its UNTRUSTED DATA row replaced, held by the diagram width check. The repeated card sentence in the connector detail (SRC2 X7) and the frozen Compose comment stay. |
| I85 | The holders I73 left (the read limiter's last app state, the Demo `demo_hunts` computed its reports on, a Demo task still running when Demo Mode is turned off, the existing thread race in `*_store_for`) are accepted for 0.2.2 as recorded: each holds at most one state or lasts a moment, and the race builds a second store for one KV only under threads. Their ROADMAP section M line stays as a watch item. |
| I86 | REC records I79 to I85 in the CHANGELOG (I79 and I80 are visible on the Sources list and in the wizard; I83's page is in the Help Center), known limitations where one stops being true, ROADMAP section M, `INT.md` section 21, AGENTS, HANDOFF, the 0.2.2 page and the Journal, naming pull request 167. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I79 to I86 work left open (2026-12-27)

The two tracks merged at `028a6dd2` with every gate and lane green, the records were written and
reviewed twice (`INT.md` section 21), and the branch was pushed to pull request 167 at `75c290fe`.
Rulings on what `INT.md` section 21.12 left open:

| Id | Ruling |
|---|---|
| I87 | I79's release point stands as built: Make primary lets go of the primary it demotes when its save settles, not when the whole action ends. By then the list holds the demoted revision the save returned, so a save of that row is built on it and accepted, and holding the row to the end fails the I47 case that accepts the list's next save of the demoted source before the reload lands. |
| I88 | I80's fallback stands: a connector manifest that lists no ingest modes falls back to the row's own mode. The server keeps such a connector primary when it is not a receiver, and the Console cannot see which it is, so refusing would hide Make primary from a plugin pull connector that declares no modes. A plugin receiver that declares no modes and is stored as pull stays a recorded residual: the server answers 200 with `is_primary` false and the list warns. |
| I89 | NP-SRC-P9-V2-1. The setup wizard's Data sources step runs one Make primary at a time: while one runs, every row's Make primary is disabled, as every row's Edit already is, so the busy flag never moves to another row and the saving row's Remove keeps waiting (`aria-disabled`) until it settles. Another row's Remove stays available, as the Round 14 case pins. A Console test fails before: Make primary on one row held, then the other row's Make primary is disabled and a click sends nothing, the first row's Make primary stays disabled and its Remove keeps waiting. The entry chunk may not grow; growth is reported before the merge. |
| I90 | NP-DOCS-V7-2. The enrichment bullet of `DEPLOY.md` section 3.1 gives the count the registry holds (38 today) and names the keyless providers on and off by default, keeps its abuse.ch sentence and its key list, and points to `docs/ENVIRONMENT.md` section 2.7 for the other keys. The registry guard of I54, I77 and I83 reads it. |
| I91 | NP-DOCS-V8-1. `FIX/AS-BUILT.md` section 18's list of the guard's limits adds the two shapes the verifier found, each with its probe and held by the limits test: a clause break at an abbreviation (e.g., i.e., etc.) flags a true sentence, new since I82; and a denial about something else in a clause that itself names the connector clears a claim beside it. The guard does not change (I82 was its last widening). |
| I92 | REC records I87 to I91 in the CHANGELOG (I89 is visible in the setup wizard), the 0.2.2 page, ROADMAP section M, `INT.md` section 22, AGENTS, HANDOFF, the round README and the Journal, naming pull request 167. Rules stays the only method that can be chosen until the G1 question is answered. |
| I93 | This is the last batch of follow-up rulings for Round 21. A problem the I89 to I92 verifiers find is fixed in this batch only when a built-in behaviour is wrong, a public page says something untrue, or it touches security. Anything else (record wording, a plugin-only edge case, a limit of a test guard) gets a ROADMAP section M line and is not fixed in this round. |

## Rulings on what the I87 to I92 checks found (2026-12-27)

The verifiers and the records review of I87 to I92 (`INT.md` section 22) left two problems that
ruling I93 sends back to this batch, a built-in behaviour that is wrong and a public page that says
something untrue, and one record claim the records fixer showed to be wrong:

| Id | Ruling |
|---|---|
| I94 | NP-SRC-P10-V1-1. The setup wizard, not its Data sources step, holds the Make primary in flight, so a step left and opened again while a save runs still has every row's Make primary disabled and the saving row's Remove waiting, and the second save that was refused with the notice that blames someone else is never sent. A Console case fails before (the save held, Back, then Data sources). The fix adds 60 B to the entry chunk, which this ruling accepts under W1 as a correctness fix with its own ENTRY-LEDGER row, as I71 did, no package allowance or reserve spent. With it the three pages' "one at a time" is true without a qualifier, and the records drop the "while the viewer stays on the step" qualifier and mark I89 done. |
| I95 | NP-DOCS-V9-4. The Round 3 enrichment cell of `docs/ENVIRONMENT.md` section 2.3 says Round 3 added 17 of the enrichment SPI's providers and that the registry holds 38, in place of "the 17-provider enrichment SPI", and calls its three keyless providers the ones Round 3 added. NP-REC-I92-2 is settled by the records fixer's reading: the table is laid out by round and the Round 11 row names the other keyless providers, so the clause was true as a Round 3 row. |
| I96 | REC records I94 and I95 in the CHANGELOG and the 0.2.2 page (the qualifier dropped), ROADMAP section M (NP-SRC-P10-V1-1 and NP-DOCS-V9-4 ticked), `INT.md` section 22, the ENTRY-LEDGER, AGENTS, HANDOFF, the round README and the Journal. I93 still holds: a later minor finding gets a ROADMAP line. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I94 to I96 checks found (2026-12-27)

The I94 and I95 verifiers and the I96 records review (`INT.md` sections 22.9 and 22.10) left two
problems that ruling I93 sends back to this batch: a built-in behaviour that is still wrong, with
three public pages that overstate it, and a public page that says something untrue.

| Id | Ruling |
|---|---|
| I97 | NP-SRC-P11-V1-1, with NP-SRC-V10-1 (the same path, which its verifier classed roadmap; the source verifier and the records review class it fix, and I93 agrees: the three pages state the rule without a qualifier). Closing or finishing the setup wizard unmounts it and its Make primary flag with it, so the wizard's **Close** (on a re-run) and the last step's **Apply changes** or **Launch Agentic SOC** are disabled while a Make primary saves, as the step buttons already wait for a transition. Back and the step list stay available (I94 covers them). Two Console cases fail before: a re-run wizard with the save held keeps Close and Apply changes disabled and calls neither `onExit` nor `onComplete`, and a first-run wizard keeps Launch disabled until the save settles, then launches. The fix adds 9 B to the entry chunk (310,616 B), accepted under W1 as a correctness fix with its own ENTRY-LEDGER row, as I71 and I94 did. `docs/USAGE.md`, `docs/sources/index.md` and `docs/getting-started/first-run.md` say that Close, Apply changes and Launch wait until it settles. A page reload or a session that ends while the save runs drops the Console's state with the wizard; the server's revision check refuses a second save built on the old reading, so nothing is written over. That stays a recorded residual, and "one at a time" is about the open wizard. |
| I98 | NP-DOCS-V10-1. The enrichment bullet of `DEPLOY.md` section 3.1 points to the Help Center's **Where to find other keys** for the two keys it guides (abuse.ch and GreyNoise), in place of "for where to create each key", and says each provider's sheet in **Settings → Integrations → Enrichment** lists the steps to get its key (every one of the 38 built-in manifests carries `setup_steps`, and the sheet shows them, or the key's guide where one exists). It also names the Settings path in full. The registry guard reads the new sentence and checks each provider it names has a section on that page. |
| I99 | REC records I97 and I98 in the CHANGELOG (I97 is visible in the setup wizard) and the 0.2.2 page, where the wizard sentence says Close, Apply changes and Launch wait; ROADMAP section M (NP-SRC-P11-V1-1, NP-SRC-V10-1 and NP-DOCS-V10-1 ticked; the roadmap-class findings keep their lines); `INT.md` section 22; the ENTRY-LEDGER; AGENTS, HANDOFF, the round README and the Journal. I93 still holds and this closes the batch: a finding from the I97 to I99 checks is fixed only under I93's three classes, and a page reload or a session that ends is the residual I97 records. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I97 to I99 checks found (2026-12-27)

Both I97 verifiers found the same path (NP-SRC-P12-V1-1, NP-DOCS-V11-1), which ruling I93 sends
back to this batch: a built-in behaviour that is wrong, with a public page that overstates it. The
records review found only roadmap items, which have ROADMAP section M lines.

| Id | Ruling |
|---|---|
| I100 | NP-SRC-P12-V1-1 with NP-DOCS-V11-1. The setup wizard's two ways out now refuse to run while a Make primary saves: `finish` returns at once (Launch Agentic SOC, Apply changes and the finish error's **Try again** all call it), and so does an exit navigation (Close, and the confirmation an open source editor asks for), so no control, present or later, can unmount the wizard and its flag during a save. The finish error's Try again stays shown but disabled while it saves (a `retryDisabled` prop on the shared `LoadError`, off unless a caller passes it). A Console case fails before (one failed completion, then a held Make primary: Try again is disabled, calls neither `completeSetup` nor `onComplete`, and finishes once the save settles), and a `LoadError` case holds the prop. The entry chunk grows by 85 B (310,701 B, 8,285 B to the budget), reported here as over 64 B and accepted under W1 as a correctness fix with its own ENTRY-LEDGER row, as I71, I94 and I97 were. `docs/USAGE.md` and the first-run page name Try again beside Close, Apply changes and Launch. The residual stays I97's: a page reload or a session that ends. |
| I101 | REC records I100 in the CHANGELOG and the 0.2.2 page (the wizard sentence adds Try again), ROADMAP section M (the "Source saves left after I97" line's NP-SRC-P12-V1-1 and NP-DOCS-V11-1 ticked, the NP-REC-I99-1 line settled since its clause is now true), `INT.md` section 22, the ENTRY-LEDGER, AGENTS, HANDOFF, the round README and the Journal. I93 still holds for the I100 checks: a finding is fixed in this batch only under its three classes, and a page reload or a session that ends stays I97's residual. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on what the I100 and I101 checks found (2026-12-27)

Both I100 verifiers found the same path (NP-SRC-P13-V1-1, NP-DOCS-V12-1): the other order of
NP-SRC-P12-V1-1, a Make primary started while Try again's completion is already in flight. Ruling
I93 sends it back to this batch: a built-in behaviour that is wrong, with a public page
(`docs/USAGE.md`, "so the wizard stays open while it saves") untrue on that path. NP-DOCS-V12-2 and
the records review's NP-REC-I101-1 are roadmap class and have their places in ROADMAP section M.

| Id | Ruling |
|---|---|
| I102 | NP-SRC-P13-V1-1 with NP-DOCS-V12-1. The setup wizard's Data sources step now gets the wizard's transition state: every row's Make primary is disabled while the wizard changes step, completes setup or closes, and `setPrimary` returns at once then. Every way the wizard finishes or closes runs inside a transition, so with I100 a Make primary save and a finish or close never overlap in either order. A Console case fails before (one failed completion, then Try again with the completion held: Make primary is disabled, a click sends no save, and the wizard finishes with no save in flight). The entry chunk grows by 21 B (310,722 B, 8,264 B to the budget), under 64 B, with its own ENTRY-LEDGER row. `docs/USAGE.md` adds that the wizard's Make primary waits while the wizard changes step, completes setup or closes. The residual stays I97's: a page reload or a session that ends. |
| I103 | REC records I102 in the CHANGELOG and the 0.2.2 page, ROADMAP section M (the "Source saves left after I100" line's NP-SRC-P13-V1-1 and NP-DOCS-V12-1 ticked, and the NP-REC-I99-1 line settled now that its clause is true on every path, with NP-REC-I101-1 folded into it), `INT.md` section 22, the ENTRY-LEDGER, AGENTS, HANDOFF, the round README and the Journal. I93 still holds for the I102 checks: a finding is fixed in this batch only under its three classes, and a page reload or a session that ends stays I97's residual. Rules stays the only method that can be chosen until the G1 question is answered. |

## Rulings on the user's answer to the G1 question (2026-12-30)

On 2026-12-30 the user answered the question W19 records ("Should gate G1 ignore misleading picks
that Rules itself also makes?") with "Count G1 against Rules": G1 counts against a method only the
misleading picks Rules does not make too. W19 says what that answer sets in motion.

| Id | Ruling |
|---|---|
| I104 | G1 leaves out a graded method's guided pick on a must-not runbook when Rules guides the same scenario with the same runbook. Rules guides only with an exact match, and RBS-D3 (held by G11) makes every method guide with an exact match where one exists, so such a pick is one Rules makes too and the method cannot avoid it. Every other guided must-not pick still fails G1 at its bar of 0, and the report prints the left-out picks by scenario id beside the G1 count, so none is hidden. The exemption was set after the second holdout was read, against RBS-D25's rule that thresholds are fixed before results are seen; the records say so in those words. No threshold, weight, evidence rule, holdout or pin changes, and no method changes. G1 to G11 run again on the tune split, the first holdout and the second, AI picks with the scripted and the none planners and G9 with the adversarial planner, and `GATES_MISSED`, `GATES_MISSED_HOLDOUT2` and `GATES_MISSED_HOLDOUT2_NONE_PLANNER` take what the run reads. A method that then misses no gate on the second holdout and the tune split joins `RUNBOOK_SELECTION_AVAILABLE_MODES` in `METHODS` order, Rules first and still the default, as `test_gate_holdout2` already requires. W19 expects Weighted score and AI picks to join and Similar description to stay held back (G10: 93.3% acceptable top 1 against Rules' 56.7% plus 40 points); if the run reads otherwise, the run decides and the builder stops before any copy changes and reports. Tests fail before: RS-057 passes G1 with the exemption and fails without it, and a pick on a must-not runbook that Rules does not make (Rules guides another runbook, or does not guide) still fails G1. The Console's fallback list mirrors the backend's, and the held-back reason becomes one per method: Similar description's says that in testing before release it chose better than Rules but not by the margin set before testing. A stored choice of a method that joins the list now reads as stored instead of Rules. The entry chunk is measured and reported. Dropping `suricata` from the built-in Scanning and reconnaissance runbook, and a further independent holdout, stay in ROADMAP section M (W19). |
| I105 | REC records I104: the public pages and the Help Center (Settings, runbooks, configuration, the API reference, USAGE, troubleshooting, upgrades), the What's new 0.2.2 notes and their runbook selection screenshots taken again from the seeded Demo (no address, port or path), the known limitation rewritten for Similar description and the RS-057 pick Rules makes, the CHANGELOG, the 0.2.2 page, ROADMAP section M (the G1 question answered; the `suricata` id and a further holdout kept), `RBS/AS-BUILT.md`, `INT.md` section 23, the ENTRY-LEDGER, AGENTS, HANDOFF, the round README and the Journal, with the knowledge corpus and the release notes regenerated. Each record that says the other methods can be chosen also says the G1 rule was set after the second holdout was read. I93 holds for the I104 checks: a finding is fixed in this batch only when a built-in behaviour is wrong, a public page says something untrue, a record states something false about the product, or it touches security; anything else gets a ROADMAP section M line. |
