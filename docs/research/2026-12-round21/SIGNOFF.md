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
