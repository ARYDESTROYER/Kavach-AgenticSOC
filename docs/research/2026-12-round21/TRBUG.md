# TRBUG: "Trial runbooks not in start runbook option"

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Research by TRBUG, read-only, on the Testing tree at `dfbcd6bf` (release: re-date Agentic SOC 0.2.1 to 2026-12-22).
Reproduced on the shared seeded Demo. Screenshots were taken at 2x; one is kept under `img/`.

## 1. Summary

The report is real, and it has two layers.

1. **By contract, Start runbook lists only Published versions.** The Round 14 picker was specified as "a
   searchable list of Published runbooks" and the server refuses anything else. A runbook whose only working
   version is in trial has no Published version, so it is left out with no explanation. The library, one click
   away, shows the same runbook as **In trial v1** with its title. To the person using it, the runbook looks
   missing, and that is the defect. Running the trial version itself on a case should stay refused by default.
   A trial measures the AI investigation against people's classifications. People working the case from the
   trial's own checklist would contaminate that reference, and an In trial version has not been approved.
2. **Three real defects sit beside it:**
   - A runbook moved back to trial with **No version meanwhile** silently disappears from the picker.
   - A Published runbook whose next version is in trial is listed with no sign of the trial.
   - In Demo Mode the case-run path reads the real library instead of the Demo library view. The two Demo
     operator runbooks that the library lists as **Published** are missing from the picker, and starting the
     trial runbook (or either of those two) directly answers `404 runbook_not_found` "That runbook does not
     exist."

**Recommended fix (F1)** makes the picker honest without contaminating the trial:

- A runbook with a live version is listed as now, starts its Published version, and carries a "v3 in trial"
  chip.
- A runbook in trial with no Published version is listed under **In trial (not published yet)** with the
  reason. Only people who may see unpublished runbooks (`runbooks:manage` or `runbooks:publish`) see it, and it
  cannot be started.
- A direct start answers `409` with the in-trial sentence.
- The Demo reads its library view, and its two display-only runbooks become startable by hand but never
  matchable.

An opt-in "Start the trial version" (F2) is specified in section 7 with the guards it would need. It is not
recommended now.

## 2. Reproduction (seeded Demo)

| Step | What happened | Evidence |
|---|---|---|
| Library | `scanner-triage-tuned` "Scanner triage with the approved scanner list": state `trial`, `live_version` null, `in_review_version` 1, trial `collecting`, 31 of 100 paired. The library header reads "Published runbooks 14, 12 built-in, 2 yours". `brute-force-tuned` reads Published v2 and `phishing-sender-checks` Published v1 (both Demo display-only). | `01-library-in-trial.png` |
| Case | CASE-000045 (`demo-recent-00000539-0002`, New, rule LP-ES-RISK-0099, which the Demo overlay maps to scanning). Response tab: "No runbook is attached to this case." | `02-case-response-tab.png` |
| Start runbook | 12 entries, all built-ins: Best match "Scanning and reconnaissance", Fallback "Generic incident (NIST 800-61)", then 10 under "All published runbooks". No operator runbook at all. | `03-start-runbook-dialog.png`, `04-start-runbook-list-end.png` |
| Search "approved scanner" | "No published runbook matches that search." | `05-search-trial-title.png` ([img/trbug-search-trial-title.png](img/trbug-search-trial-title.png)) |
| Search "lockout" (the Published v2 Demo runbook) | "No published runbook matches that search." | `06-search-published-demo-operator.png` |
| `GET /api/cases/{id}/runbooks/candidates` | Same 12 ids. | API read |
| `POST /api/cases/{id}/runbooks` with `scanner-triage-tuned` | `404 runbook_not_found` "That runbook does not exist." | API, refused before any write |
| Same POST with `brute-force-tuned` | `404 runbook_not_found` "That runbook does not exist." | API, refused before any write |

**State changes I made:** none to cases, runs, the library or trials. Both POSTs were refused before any write,
and the case's runs read `[]` afterwards. I signed in three times (one API session and the browser sessions);
those sessions sit in the Demo's session registry. I opened the Start runbook dialog and typed in its search
box, and closed it without starting anything.

## 3. Root cause in code

1. **The catalog holds Published versions only.**
   - `backend/app/engine/runbook_runs.py` `load_catalog` (around line 339) builds `RunbookCatalog` from the
     built-ins plus `state.runbook_library.published_catalog()`.
   - `backend/app/stores/runbook_library.py` `published_catalog` (line 784) keeps only documents with
     `doc.live`: "Drafts, versions in review and retired runbooks are never listed."
   - A trial version is a version `in_review` with a running trial in the `runbook_trials` store. It is never
     `live`.
2. **The picker reads that catalog.** `candidates_for_case` (`runbook_runs.py` line 2896) adds the match
   result over `catalog.matchable`, then `catalog.everything()`. A runbook with no live version cannot appear.
3. **The server refuses the same way.** `attach_by_person` (line 1267) answers
   `409 runbook_state "Only a published runbook can be started."` when `_library_has` finds the id, else
   `404 runbook_not_found`.
4. **The Demo reads the wrong library.**
   - `state.runbook_library` (`backend/app/state.py` line 697) is always the REAL store.
   - The Demo-only runbooks (the trial's runbook and the two display-only ones) live in
     `state.runbook_library_view` (line 711, `DemoRunbookLibraryView` in
     `backend/app/engine/demo_runbook_trial.py` line 197).
   - Only the library, detail and trial routes read the view (`api/routes_runbooks.py` line 444,
     `api/routes_runbook_trials.py` line 216). The case-run path never does.
   - So in the Demo `_library_has` returns False, and the answer is the 404 above.
   - The two display-only runbooks are also left out of the view's own `published_catalog` (by design, Round
     19), so they never appear in the picker either.
5. **The Console asks for nothing else.** `webui/src/soc/runbooks/run/StartRunbookDialog.tsx` renders the
   server's groups (`best`, `other`, `fallback`, `suggested`, `all`). Its empty state says "No published runbook
   matches that search."

The Next step card, the Response tab and Case Manager **Take action → Start runbook** all open this one dialog
(`webui/src/soc/pages/casedetail/RunbookPanel.tsx` line 436, `webui/src/soc/pages/CaseDetail.tsx` around line
2550). There is one fix point per side.

## 4. Intended behaviour, from the specifications

- **Round 14 SPEC §4.10.11 (Start runbook):** "a dialog with a searchable list of Published runbooks". The
  footer reads "Attaches the published version". `docs/USAGE.md` repeats this: "Start runbook attaches another
  Published runbook by hand".
- **Governance (Help Center `docs/intelligence/runbooks.md`, Review and publishing):** "Only a published version
  guides the investigator or enters the knowledge search. A draft, a version in review and anything the AI
  writes never do." Publishing needs `runbooks:publish`, and optionally a publisher distinct from the author
  (`runbooks.require_distinct_approver`). An In trial version is a version in review: it has not been approved.
- **Round 17 trial design (CHANGELOG R17-TRIAL; `backend/app/engine/runbook_trial.py` module docstring):**
  - "a trial measures the AI investigation; the steps people follow are measured after publishing".
  - People's classifications (`analyst_outcomes.analyst_confirmed_outcome`) are the reference standard of the
    McNemar reading and of the People column.
  - Both arms stay hidden while a case is open, "so nobody working or reviewing the case can learn either AI
    path's answer, or why the case was picked" (`runbook_trial_stats.py` `blinded`).
- **Round 19 (D28, Move back to trial):**
  - "With no version, people without permission to manage runbooks do not see the runbook until a version is
    published again."
  - Critique 14: a never-published runbook in trial stays hidden from viewers without `runbooks:manage` or
    `runbooks:publish` (`runbook_trial.visible_trial`, `runbook_catalog.summary_from_row`).
- **The Round 19 runbook-trials SPEC and critique say nothing about Start runbook.** The case was not
  considered, which is how the silent gap survived.

What follows for the questions the task asked:

| Question | Answer |
|---|---|
| May a person start a runbook that is In trial? | Its **Published** version, yes, as today, labelled with the trial. Its **trial version**, not by default: it is unapproved, and people working the case from it would bias the trial's reference standard (section 6). |
| Which version runs? | The last Published version, when there is one. When there is none, nothing runs, and the picker says why. |
| Labelling | Startable entry: "Published v2 · v3 in trial" (chip "v3 in trial"). Unstartable entry: group "In trial (not published yet)" and "Version 1 is in trial. It can be started on a case once it is published." |
| Effect on the trial's measurements | None under F1: starting the Published version is the status quo that every case already gets. |
| RBAC | Candidates stay under `runbooks:read` and `cases:read`; starting stays under `runbooks:run`. The unstartable In trial entry is shown only to `runbooks:manage` or `runbooks:publish` holders, the same rule as the library. No new grant. |
| Audit | Unchanged. Starting writes `run.attached` before it becomes visible (#2). The additive `tool_input.next_version_in_trial` records that a newer version was in trial. A refused start (`409`) writes nothing, as every `409` on this route does today. |
| Investigator guidance | Unchanged: `agents/investigator.py` picks guidance by matching `catalog.matchable` (Published only). A run attached to a case never feeds the investigator. The trial's own guidance reaches only the isolated shadow stack. |

## 5. Other pickers checked

| Surface | Today | Verdict |
|---|---|---|
| Automation rule "Attach a runbook" (`webui/src/soc/rules/RuleEditor.tsx` `AttachRunbookField`, `isAttachable` in `webui/src/soc/runbooks/shared/legacy.ts` line 102) | Lists `live_version != null && !retired`. At fire time `attach_by_automation` skips a target with no live version (`run.attach_skipped`, "The runbook is not published."). | Correct to keep Published only: a rule attaches on its own and must never attach unapproved text. Copy fix: when the named runbook's row is `trial`, say "is in trial with no published version, so the rule is skipped until a version is published", and give the server skip reason the same words. This matters after Move back to trial with No version meanwhile. |
| AI "Suggest a runbook" (`runbook_runs.py` line 3305) | Pool is `catalog.everything()` (Published), and the prompt treats runbook text as trusted. | Must stay Published only (#9: unpublished text is not trusted context). |
| Chat `list_runbooks` (`backend/app/agents/chat_tools/intel.py` line 633) | Published only, with the note "drafts, runbooks in review and retired ones are not". | Correct. Optional copy: add "or in trial" to the note. |
| Editor Duplicate (`runbook_catalog.duplicate_plan` line 1321) | Copies the live version, else the working version (the trial version), else the retired one. | Works for runbooks in trial. In Demo every library write is refused (`409 runbook_demo_readonly`), as for any runbook. No change. |
| Approvals page | Lists proposals only. Runbook review is not an Approvals item. | Not a runbook picker; out of scope. |
| A run's newer-version offer and `switch-version` | Offer Published versions only. A run on a withdrawn version is not offered the identical copy (D28). | Unchanged. |
| Investigator guidance and RAG | Published only. | Unchanged; must stay. |

## 6. Why the trial version should not run by hand by default

- **Contamination.** When members of the comparison group receive the intervention, the contrast is diluted
  (Torgerson, "Contamination in trials: is cluster randomisation the answer?", BMJ 2001;322:355). In a trial,
  people's classification is the reference both arms are graded against. If a person works a sampled case
  through the trial version's own checklist, their call shares that version's guidance. Their agreement with
  the trial arm rises for reasons that have nothing to do with the AI. The People column ("how often each AI
  path's verdict matched their call") and the decisive discordant pairs `c` both drift towards **Trial ahead**.
- **Independent reading.** Diagnostic accuracy appraisal asks whether the reference standard was interpreted
  without knowledge of the index test (QUADAS-2, Whiting et al. 2011, reference standard domain). The trial
  already blinds both arms for this reason. Working the case from the trial version re-opens the same channel
  by another route.
- **Governance.** Running a version on live cases before a publisher approved it skips the approval step,
  including the distinct-approver policy. Comparable tools test unapproved automation on test cases, not live
  alerts. Google SecOps runs a playbook under test in its Playbook Simulator on a test case ingested from an
  alert, and warns that simulating an active playbook "does impact all incoming alerts that trigger that
  playbook". Splunk SOAR lets an analyst pick from "a list of available playbooks" on the Investigation page.
  Its documentation does not say whether inactive playbooks are listed, so I cite it only as manual-run
  precedent.
- **Trust (#9).** "Draft note" sends a step's text to the model as trusted guidance ("ONE gateway call over the
  step's published text (trusted)", `runbook_runs.draft_step`). A run on an unpublished version would put
  unapproved operator text into trusted context.

## 7. The fix

### F1 (recommended): an honest picker, same contract

**Backend**

1. **Model** (`backend/app/models.py` `RunbookCandidate`, line 6807; additive and wire compatible):
   - `group` gains `"in_trial"`.
   - New `startable: bool = True` and `unavailable_reason: str | None = None`.
   - New `trial: RunbookCandidateTrial | None`, which is `{version: int}` only. No reading, no figures, no
     phase beyond the chip's needs: the picker never leaks a trial's progress to a case worker.
   - Sync `webui/src/lib/types-runbooks.ts` and regenerate `api-types.gen.ts` (`check:types`).
2. **Running trials as an engine helper.**
   - Move the core of `routes_runbook_trials.trial_summaries` (line 190) into an engine function, so
     `runbook_runs` does not import a route module. It reads `state.runbook_trials.runbook_trials_running()`,
     self-heals, and leaves out `@investigator-logs`.
   - It returns `{runbook_id: version}` plus the in-review definition's title and summary from the active
     library view.
   - Fail-soft: on any read error, return `{}` and log, so the picker lists exactly what it lists today.
3. **`candidates_for_case`** (gains `can_see_unpublished`, passed from the route with the same `_Viewer` rule
   as the library):
   - A listed Published entry whose runbook has a running trial of a later version gets
     `trial={version: N}`. Its group and its start (the Published version) are unchanged.
   - A running trial whose runbook has no live version (never published, or moved back with No version
     meanwhile) is added in group `in_trial` with `startable=False` and the sentence "Version {N} is in trial.
     It can be started on a case once it is published." Only callers with `can_see_unpublished` get it (the
     critique 14 rule). Others never learn it exists.
   - Search `q` matches these entries too. Runbooks already on the case stay left out.
4. **`attach_by_person`** (line 1267):
   - Check the id through the active library view (`runbook_library_view` when Demo is on). The Demo then
     answers like the real stack instead of `404`.
   - For a runbook in trial with no live version, answer `409 runbook_state` with the same sentence as the
     picker.
   - Keep "Only a published runbook can be started." for a draft or a plain review, and `404` for an unknown
     id.
   - Add `next_version_in_trial` to the `run.attached` `tool_input` when it applies.
5. **Demo** (`load_catalog`, `DemoRunbookLibraryView`):
   - Read the active library view when Demo Mode is on.
   - Give `RunbookCatalog` a `manual` tuple: runbooks a person may start by hand that never match. Fill it
     from the view's display-only runbooks (`brute-force-tuned`, `phishing-sender-checks`).
   - Include `manual` in `published()` and `everything()`. Keep it out of `matchable` and `replaced`, and out of
     the AI suggestion pool, so Demo pins and the Demo suggestion stay as they are.
   - Starting one writes only the Demo run store, at $0. The real library and real trials are never read for
     writing.
   - If the coordinator prefers the smallest change, D2: keep display-only runbooks out of the picker but fix
     the `404` through the view lookup. The library will still count two Published runbooks that the picker
     does not offer.

**Console**

- In `webui/src/soc/runbooks/run/StartRunbookDialog.tsx`, add the group `{ key: 'in_trial', label: 'In trial
  (not published yet)' }` last.
- Render unstartable entries **outside** the `RadioGroup` as a plain list. Each item shows the title, "Version
  N in trial · not published" and the reason, plus "Open in Runbooks" for people with `runbooks:publish` (to
  the editor's Trial view). A disabled radio would drop out of arrow-key order and read only as "dimmed".
  `initialChoice` never picks them.
- Startable entries with `trial` show a neutral chip "v3 in trial". The footer then reads "Attaches published
  version 2 to this case. Version 3 is in trial and guides only the trial's separate investigations."
- Empty state: when the only matches are in trial, the group shows and the "No published runbook matches"
  line does not.
- The preview pane for an unstartable entry shows the reason and no phases (no live definition).
- Docs:
  - `docs/analyst/case-manager.md` (Start runbook paragraph).
  - `docs/intelligence/runbooks.md` (Trials, "While a trial runs": "Start runbook on a case lists it; it starts
    the published version when there is one, and people who manage runbooks see a runbook with no published
    version under In trial").
  - `docs/USAGE.md` (runbooks paragraph).
  - Regenerate the console map and knowledge corpus.
  - Add a What's new entry with screenshots: the Round 16 process rule requires one for any change that
    reaches users.

**Non-negotiables:** no model call (#6), `decide()` untouched (#3), no new storage (KV and existing stores only,
#12), no new dependency, Demo at $0. The investigator, the AI suggestion and chat stay Published only (#9).

### F2 (optional, not recommended now): "Start the trial version"

Only if the operator wants analysts to pilot a trial version on live cases. Every guard below is needed.

- A setting `runbooks.trial.manual_runs` (off by default). The grant is `runbooks:publish`, or `runbooks:run`
  when the setting says so.
- The run carries `version_state: "in_trial"` and `trial_id`. It is labelled "Trial version, not published"
  on the Response tab, the Next step card, the Summary Response module and in the case chat observation. Audit
  `run.attached` with `trial_id` and `trial_version: true`.
- The trial leaves the case out of its figures with a new exclusion reason `people_used_trial_version`,
  written by strict CAS in `runbook_trials`. The route answers identically whether or not the case was
  sampled, so sampling is never revealed. A case not yet sampled gets a marker, so a later sample skips it.
- "Draft note" is refused on such a run, or the step text is fenced as untrusted (#9). Never in the AI
  suggestion pool.
- The Performance view and ledger keep these runs apart (`pre_publication: true`).
- After publishing, the run reads as that version (same content hash). After Stop trial and edit, it reads
  "Trial version, withdrawn". Existing runs are never rewritten.

## 8. Edge cases

1. **Published v2 with v3 in trial (Trial an edit):** listed in its match group with the chip "v3 in trial".
   Starts v2. The run is offered v3 only once v3 is published (existing newer-version offer).
2. **Never-published runbook in trial** (the Demo's `scanner-triage-tuned`): publishers and managers see the
   unstartable In trial entry. Analysts with only `runbooks:run` do not (critique 14). A direct POST answers
   `409` with the in-trial sentence, never `404`.
3. **Moved back to trial, "previous published version" meanwhile:** listed at the reinstated version with the
   chip. A run already on the withdrawn version stays on it and is not offered the identical copy (D28).
4. **Moved back to trial, "no version" meanwhile:** as case 2. A rule naming it is skipped with the in-trial
   reason.
5. **Built-in replaced by an operator copy that is in trial and never published:** `replaces` takes effect
   only when the copy is Published, so the built-in stays the best match (as the Demo shows). The copy shows as
   In trial.
6. **Trial stopped or ended:** the version returns to In review and leaves the picker (self-heal in the trial
   read).
7. **Runbooks turned off:** the picker refuses as today. **Trials turned off:** no running trials, so nothing
   changes.
8. **Row-level data scope on:** only the version chip shows, never a figure.
9. **Trial store unreadable:** the picker degrades to today's list.
10. **Reserved `@investigator-logs` comparison:** never listed (its subject is a setting).
11. **Runbook already on the case:** left out, as today.
12. **Demo:** the trial entry is shown to Admin. Display-only runbooks are startable by hand and never
    matched (D1). Writes go to the Demo run store at $0. Disabling Demo removes them. The real library and real
    trials are never written.

## 9. Tests

**Backend** (new `backend/tests/test_round21_start_runbook_trials.py`, beside
`test_runbook_runs.py::test_routes_candidates_and_progress` and `test_runbook_trial_demo.py`):

- **B1** Never-published runbook in trial: a publisher's candidates include
  `{group: "in_trial", startable: false, trial: {version: 1}}` with the sentence. With RBAC on, an analyst with
  `runbooks:read` and `runbooks:run` only does not get the entry.
- **B2** Published v2 with a trial of v3: the entry keeps its match group, `startable: true`, `version: 2`,
  `trial.version: 3`. POST attaches v2. The `run.attached` row has `version: 2` and `next_version_in_trial: 3`.
- **B3** POST on a never-published runbook in trial gives `409 runbook_state` with the sentence, and no run or
  audit row is written. A draft-only runbook keeps "Only a published runbook can be started." An unknown id
  keeps `404`.
- **B4** Move back to trial: with `meanwhile=previous` the runbook is listed at the previous version with the
  chip. With `none` it is listed In trial and is unstartable.
- **B5** `q` matches an In trial title.
- **B6** A trial store that raises gives `200` with today's list.
- **B7** Investigator guidance pin: the catalog from `load_catalog` never contains a trial version, and
  `select_runbook_guidance` is unchanged for a matching cluster.
- **B8** Demo: the seeded scanning case lists `scanner-triage-tuned` In trial for Admin, and POST answers
  `409`, not `404`. With D1, `brute-force-tuned` is listed under `all`. Starting it writes only the Demo run
  store (the real `runbook_runs` stays empty). Demo matched runs and the Demo suggestion are unchanged.
- **B9** Trial sampling: starting the Published version on a sampled case leaves its record not excluded.

**Vitest** (`webui/src/soc/runbooks/run/__tests__/StartRunbookDialog.test.tsx`):

- **V1** The "In trial (not published yet)" group renders outside the radio group with its reason. Arrow keys
  never land on it, and Start runbook stays unavailable with no startable choice.
- **V2** A startable entry with `trial` shows "v3 in trial", and the footer names both versions.
- **V3** A search that hits only In trial entries shows the group, not "No published runbook matches that
  search."
- **V4** `initialChoice` never selects an In trial entry.
- **V5** axe clean, light and dark.
- **V6** An answer without the new fields (older server) renders exactly as today.
- **V7** The rule editor copy for a named runbook in trial, if adopted (`RuleEditor` test).

## 10. Sources

- Torgerson DJ. Contamination in trials: is cluster randomisation the answer? BMJ 2001;322:355.
  https://www.bmj.com/content/322/7282/355 (PMC copy https://pmc.ncbi.nlm.nih.gov/articles/PMC1119583)
- Whiting PF et al. QUADAS-2: a revised tool for the quality assessment of diagnostic accuracy studies. Ann
  Intern Med 2011. https://pubmed.ncbi.nlm.nih.gov/22007046/ ; signalling questions as reproduced by NICE:
  https://www.nice.org.uk/process/pmg6/resources/the-guidelines-manual-appendices-bi-2549703709/chapter/appendix-f-methodology-checklist-the-quadas-2-tool-for-studies-of-diagnostic-test-accuracy
- Google SecOps, Work with the Playbook Simulator:
  https://docs.cloud.google.com/chronicle/docs/soar/respond/working-with-playbooks/working-with-playbook-simulator
- Splunk SOAR (On-premises), Start with Investigation (manual Run Playbook):
  https://help.splunk.com/en/splunk-soar/soar-on-premises/use-splunk-soar-on-premises/6.4.0/get-started-using-splunk-soar-on-premises/start-with-investigation-in-splunk-soar-on-premises
- Repository: Round 14 SPEC §4.10.5 and §4.10.11 (`docs/research/2026-10-round14/SPEC.md`); Round 19
  runbook-trials SPEC and critique (`docs/research/2026-12-round19/runbook-trials/`); CHANGELOG Round 17
  R17-TRIAL and Round 19 Move back to trial; Help Center `docs/intelligence/runbooks.md`,
  `docs/analyst/case-manager.md`; `docs/USAGE.md`.
