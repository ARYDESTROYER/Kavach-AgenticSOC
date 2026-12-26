# R21-RBT: trial runbooks in Start runbook

Package R21-RBT of Agentic SOC Round 21, version 0.2.2 Testing candidate. Specification for the
builder. Sources: the round plan (PLAN sections 2.2, 3 D9, 4 question 1, 5.2 R21-RBT, 5.3, 5.5,
5.6), the research note TRBUG (fix F1, Demo option D1, tests B1 to B9 and V1 to V7), RBOVR
sections 1.2, 5 and 7 (the fallback pre-selection and picker anchoring), the sibling UIL and RBS
specifications, and the code at `dfbcd6bf` (`origin/Testing`). Every code claim below was read
in that tree; every Demo claim was read on the seeded Demo with GET requests only.

Revised after an independent critique (22 items, 4 major); section 16 records how each item was
resolved.

Decisions are numbered RBT-D1 onwards. Words in **bold** are Console copy, exactly as shipped.

---

## 0. Summary

Start runbook lists only Published versions, so a runbook whose only working version is in trial
looks missing, and in Demo Mode the case path reads the real library instead of the Demo view
(two Published Demo runbooks are missing and a direct start answers `404`). Beside it, the picker
pre-selects the fallback whenever the best match is already on the case.

RBT makes the picker honest without changing what can start:

1. A Published runbook whose next version is in trial is listed as today, starts its Published
   version and says **v3 in trial**.
2. A runbook in trial with no Published version is listed, to people who manage or publish
   runbooks only, under **In trial (not published yet)** with why it cannot start. It is not a
   choice. A direct start answers them `409 runbook_state` with the same sentence; everyone else
   keeps today's `409` sentence, so the trial is never disclosed to them.
3. The Demo reads its library view: its two display-only runbooks start by hand and never match;
   its runbook in trial answers `409`, never `404`.
4. Once a runbook is on the case, the picker selects nothing for you, and it never selects the
   fallback beside an AI suggestion. **Best match** still names only the case's best match: when
   that runbook is already on the case, the other matches lead the list.
5. Search matches rules and techniques, as its placeholder already promises.

No model call, no new storage, no new setting, no new grant, no entry bytes. Starting the trial
version itself stays refused by default (PLAN question 1); section 14 specifies it in full for the
case where the user answers yes.

---

## 1. Scope and non-scope

**User ask served:** item 2, "trial runbooks not in Start runbook option". Plan decision D9 (Start
runbook follows TRBUG F1; question 1 may add F2; the picker stops pre-selecting the fallback when
the best match is already on the case). Plan section 2.2 items 1 to 3 (the RBAC consequence, the
`first_specific` observation, `manual` kept out of every selector input). D8: nothing from the
overrides research is built here beyond the pre-selection, which is a picker defect.

**In scope**

* Backend: `RunbookCandidate` additions; one engine reader of running trials; `RunbookCatalog`
  gains a `manual` tuple, `published_docs` and `startable()`; `load_catalog` reads the active
  library view; `candidates_for_case` (in-trial entries, the trial mark, the best-slot rule made
  explicit, search on rules and techniques); `attach_by_person` (active view, in-trial `409`,
  `next_version_in_trial`); `attach_by_automation` (reads the active view; its reasons unchanged);
  the candidates and attach routes pass whether the caller may see unpublished runbooks;
  `routes_runbook_trials.trial_summaries` moves onto the engine reader with identical behaviour;
  `DemoRunbookLibraryView.manual_catalog`.
* Console: `StartRunbookDialog.tsx` (In trial group outside the radio group, trial mark, footer,
  pre-selection rule, loading state under the loading rules, focus after **Open the trial**), a
  new pure `run/picker.ts`, the rule editor's Attach a runbook sentence for a runbook in trial and
  its loading state, `types-runbooks.ts`, `types-contract-pins.ts`, the generated API types, one
  additive `bundle-first-paint` case.
* Help Center paragraphs, API reference rows, console map and knowledge corpus regenerated.

**Out of scope (and where it goes)**

* Starting the trial version itself (TRBUG F2): section 14, built only if the user answers yes to
  question 1; otherwise a ROADMAP item.
* Selection methods and Best match by method (R21-RBS parts 2 and 4, which rebase on RBT).
* Override telemetry, Replace runbook, coded reasons (RBOVR, D8: research only).
* Chat `list_runbooks` note: unchanged (its "runbooks in review are not listed" already covers a
  version in trial, and chat is not touched by this package).
* The newer-version offer on an existing run and `switch-version`: unchanged (Published only).
* Showing **v3 in trial** in the seeded Demo: the Demo holds no Published runbook with a later
  version in trial, and the Demo trial seed is not changed (known limitation, section 12).

---

## 2. Corrections to the research

| Note | Claim | What the code says | Consequence here |
|---|---|---|---|
| PLAN section 1, row "Picker pre-selects the fallback", and section 2.2 item 2 | The cause is the `first_specific` flag cleared by a left-out entry; fix the flag | Half of it. On the seeded Demo every case whose matched runbook is attached (for example a compromised account case with `compromised-account` on it) lists only `fallback` outside the All group, because no second specific match exists; `initialChoice` (`StartRunbookDialog.tsx` line 60) then picks the fallback because there is no `best` entry. `first_specific` (`runbook_runs.py` line 2931) only matters when a second specific match exists: that match then lands in Other matches instead of Best match | The pre-selection is fixed where it happens, in the Console (RBT-D8). The flag's effect is kept on purpose and made explicit (RBT-D7): relabelling the second match **Best match** would anchor people on a weaker runbook than the one already on the case (critique 1; RBOVR section 5 "Picker anchoring" and section 7 "Other matches first") |
| TRBUG section 4, "Investigator guidance" row | `agents/investigator.py` picks guidance by matching `catalog.matchable` | Guidance is chosen in `agents/pipeline.py` `Pipeline._select_runbook` (line 949) from `AppState._runbook_catalog` (`state.py` line 2129), which calls `load_catalog` on a `SimpleNamespace` holding only the real library. The Demo pipeline reads `DemoStack.runbook_catalog` (`engine/demo_runtime.py` lines 508 to 519), which calls the same `AppState._runbook_catalog` (wired at `state.py` line 1980, held at `demo_runtime.py` line 335) and adds the Demo overlay; `demo_builtin_catalog` (line 151) is only its fallback when no provider is given | Same conclusion (no trial version and no Demo-only runbook reaches either investigator). Test B7 pins `AppState._runbook_catalog` and `Pipeline._select_runbook`; the Demo file pins `DemoStack.runbook_catalog()` |
| TRBUG section 8, edge 7 | Trials turned off: no running trials | `runbooks.trial.enabled = false` pauses sampling and keeps every trial (`config.RunbookTrialConfig` docstring: "Off pauses every trial"); the library still reads In trial | A paused trial still reads in trial in the picker (test B11) |
| TRBUG F1 point 5 | Include `manual` in `published()` and `everything()` | `everything()` is the AI suggestion pool's input (`runbook_runs.py` line 3323); adding `manual` there changes the Demo suggestion, which TRBUG says must stay | `everything()` is unchanged; a new `startable()` adds `manual` (RBT-D9) |
| TRBUG F1 Console | "Open in Runbooks" for `runbooks:publish` holders only | The entry is sent only to holders of `runbooks:manage` or `runbooks:publish`, and both may open the trial view (`runbook_trial.trial_routes_visible`) | The link shows with every In trial entry (RBT-D3) |
| TRBUG F1 Console | The preview pane of an unstartable entry shows the reason | The entry sits outside the radio group and never becomes the selection | No preview change; the reason shows inline |
| TRBUG F1 point 2 | Move the core of `trial_summaries`, which self-heals | The route's self-heal writes the trial store (`_self_heal`, `routes_runbook_trials.py` line 154) | The engine reader returns what a heal would end; the library route keeps writing; the picker never writes a trial (RBT-D5) |
| TRBUG section 8, edge 2 | A direct POST of a never-published runbook in trial answers `409` with the in-trial sentence | Callers without `runbooks:manage` or `runbooks:publish` must not learn the trial exists (critique 14 of the research round) | Such callers keep today's `409` "Only a published runbook can be started." (RBT-D4) |
| Not in any note | The search placeholder says "Search runbooks by name, rule or technique" | `candidates_for_case` filters on title, summary and id only (`runbook_runs.py` lines 2943 to 2947) | Search also reads each runbook's rule ids and techniques, value by value (RBT-D10) |
| TRBUG F1 point 2 (cost) | Read each running trial's runbook from the library | `published_catalog()` (`stores/runbook_library.py` lines 784 to 822) already holds every Published runbook's whole document, cached per index revision; a library `get` decodes one whole document (up to `RUNBOOK_DOC_MAX_BYTES`, 20 MiB, line 107), and the dialog refetches on every debounced search keystroke (`StartRunbookDialog.tsx` lines 141 and 153) | The reader takes Published documents from the catalog and reads the library only for a runbook in trial with no Published version, and only for a caller who may see it (RBT-D6, critique 3) |

Verified as stated: `load_catalog` (line 340) reads `state.runbook_library` only; `published_catalog`
(`stores/runbook_library.py` line 784) keeps live versions only; `attach_by_person` (line 1267)
answers `409` when `_library_has` finds the id, else `404`; `state.runbook_library` (line 697) is
always the real store; only `routes_runbooks._library` (line 444) and `routes_runbook_trials._library`
(line 216) read `runbook_library_view`; `DemoRunbookLibraryView.published_catalog` leaves out the
display-only runbooks; `runbook_trials_running()` already leaves out the `@investigator-logs`
comparison (subject filter, `stores/runbook_trials.py` line 471); `matchable_catalog` already leaves
replaced built-ins out of `matchable`, so a ranked candidate is left out of the picker only because
it is on the case. Seeded Demo: the library lists `scanner-triage-tuned` (state trial, no live
version, v1 in review, trial collecting), `brute-force-tuned` (Published v2) and
`phishing-sender-checks` (Published v1, draft v2); the scanning case CASE-000045 lists 12 built-ins
and no operator runbook.

---

## 3. Decisions

| Id | Decision | Why |
|---|---|---|
| RBT-D1 | Start runbook starts Published versions only. A version in trial is never started by hand unless the user answers yes to question 1 (section 14) | Plan D9 and question 1 default: an In trial version is unapproved, and people working the case from its checklist would bias the trial's reference standard |
| RBT-D2 | **Blinding rule.** The picker carries one trial fact: the version in trial (`trial.version`). Never the trial id, phase, reading, paired count, start, starter, settings, nor whether this case was or will be sampled. The response for a sampled case equals the response for an unsampled case with the same facts. `run.attached` records the version only | Round 17 blinding: nobody working the case may learn why it was picked or either arm's answer |
| RBT-D3 | A runbook in trial with no Published version is listed to holders of `runbooks:manage` or `runbooks:publish` only (unrestricted callers included), every running trial alike whether or not it would match the case, last, under **In trial (not published yet)**, not startable, outside the radio group, with **Open the trial** | Visibility as the library already applies it; listing regardless of match reveals nothing about the trial's population; publishers look for it by name |
| RBT-D4 | A direct start of a runbook in trial with no Published version answers `409 runbook_state` with **Version N is in trial. It can be started on a case once it is published.** to callers who may see unpublished runbooks, and today's "Only a published runbook can be started." to everyone else. `404 runbook_not_found` stays for an id the active library does not hold | No new disclosure; never `404` for a runbook that exists |
| RBT-D5 | The picker and the attach path never write a trial: they never call `RunbookTrialStore.end` or `update_current`. A trial whose version changed reads as not running there; the library route keeps its self-healing end. Two store repairs stay exactly as today and are not trial writes: the trial store's index-hint repair in `active_trials` (a stale entry dropped from the active index) and the library's row repair in `RunbookLibraryStore.get` and `published_catalog` (a stale index row re-projected, skipped while the store is read only, which it is in Demo Mode) | A GET from a case page must not end trials; one writer of the self-heal |
| RBT-D6 | One engine reader of running trials, `engine/runbook_trial_running.py`, used by the picker, the attach path and `routes_runbook_trials.trial_summaries`. Fail-soft: an unreadable trial store gives no trials, so the picker lists exactly today's entries. It takes a Published runbook's document from the catalog the caller already loaded (the cached published catalog) and reads the library only for a runbook in trial with no Published version, and only for a caller who may see unpublished runbooks | `runbook_runs` must not import a route module; one rule for "running"; no whole-document reads per keystroke for runbooks the catalog already holds (critique 3) |
| RBT-D7 | **Best slot.** Best match names the case's top-ranked specific match (tier 1 to 3) only. When that runbook is already on the case, no entry is labelled Best match and the other specific matches stay under Other matches, which then lead the list. When it is the AI's remembered suggestion, it is listed once, as the suggestion, and no other runbook is labelled Best match. This is today's grouping, written as one explicit rule in `_ranked_groups` and pinned by tests (B14, B15) | Best match never names a weaker runbook than one already on the case (critique 1; RBOVR "Other matches first"). The fallback pre-selection is a Console defect, fixed by RBT-D8 (section 2, row 1) |
| RBT-D8 | **Pre-selection.** One rule, stated identically in `initialChoice`, section 7, the Help Center, the CHANGELOG and the tests: with any run on the case (active, completed or abandoned), nothing is selected; otherwise the Best match; otherwise the fallback, only when no AI suggestion is listed; otherwise nothing. An entry that cannot start is never selected | Plan D9 and 5.2 ("never pre-selecting the fallback while a specific run exists"); RBOVR section 5: no pre-selection before override data, so a person adding or replacing a runbook chooses without an anchor |
| RBT-D9 | Demo D1: `RunbookCatalog.manual` holds the Demo view's display-only runbooks with a live version. `published()` and the new `startable()` include them; `everything()`, `matchable` and `replaced` do not. So they start by hand, appear under All published runbooks, are offered by `switch-version` and automation by id, and never match, guide, replace a built-in, enter the AI suggestion pool or (later) any RBS selection method | TRBUG D1 plus plan 2.2 item 3; deviation from TRBUG on `everything()` (section 2) |
| RBT-D10 | Search also matches each listed runbook's `applies_when.rule_ids` and `applies_when.mitre`, for every group including In trial. Each value is matched on its own (case-insensitive substring, stopping at the first hit), never a join of values, so a query never matches across two values | The placeholder already says so; a join would match "spray brute" across two adjacent rule ids and copy every value per keystroke (critique 11) |
| RBT-D11 | Automation stays Published only. A rule naming a runbook in trial with no Published version is skipped with today's case-scoped reason, "The runbook is not published.", so the case trace (`cases:read`) never names the trial. The rule editor, whose viewer already sees the library row, says why (C9) | A rule attaches on its own and must never attach unapproved text; the `run.attach_skipped` row is on the case and `GET /api/cases/{case_id}/trace` shows it to every case reader (critique 12) |
| RBT-D12 | The trial mark is a state fact drawn as glyph and words in the entry's meta line (flask glyph, **v3 in trial**), not a new chip | Plan D11 grammar (state facts as glyph and words); the library's existing words "v3 in trial" |
| RBT-D13 | RBT applies the loading rules L1 to L12 to its two Console files, so R21-UIL's guard needs no RBT allow entry. The dialog's first load is the shared `DelayedLoadingState` (label **Loading runbooks**) in place of the text-only line. The rule editor's runbook select, while the library loads, shows the shared ring followed by its words (`LoadingGlyph`, then **Loading runbooks**) with `aria-busy` on its trigger, in place of today's string literal after `?` (`RuleEditor.tsx` line 575), which UIL's `text-only-loading` rule (b) flags; a glyph followed by words is what rule (a) sanctions. The existing dialog test that reads the loading line is updated (section 11.3) | Plan 5.3: UIL excludes these files and lists `RuleEditor.tsx` line 575 as RBT's (UIL SPEC 6.10 and 7.4; critique 2) |
| RBT-D14 | Old clients and old servers keep working: every new field is optional with a default, In trial entries come last and use a group an old Console drops, and a new Console treats a missing `startable` as startable | Additive contract (AGENTS section 8) |
| RBT-D15 | Only if the user answers yes to question 1: a publisher may start the version in trial by hand, behind an off-by-default setting, the case left out of the trial's figures (section 14). RBT recommends limiting this to runbooks with **no** Published version; that narrowing is not in the question as asked, so the orchestrator confirms it with the user's answer, and section 14 also specifies the wider yes | Where a Published version exists, people already have approved text to work from; the narrowing keeps the Published-plus-trial case free of contamination (critique 19) |

---

## 4. Files

### 4.1 Owned (edited or created)

| File | Change |
|---|---|
| `backend/app/engine/runbook_trial_running.py` (new) | The running-trials reader (5.2) |
| `backend/app/engine/runbook_runs.py` | `RunbookCatalog.manual`, `published_docs`, `startable()`, `published()`; `load_catalog`; `_library_record` replacing `_library_has`; `in_trial_message`; `_ranked_groups`; `candidates_for_case`; `attach_by_person`; `attach_by_automation` (active view only) |
| `backend/app/engine/demo_runbook_trial.py` | `DemoRunbookLibraryView.manual_catalog()` (async) |
| `backend/app/api/routes_case_runbooks.py` | `can_see_unpublished` passed to the candidates and attach engine calls |
| `backend/app/api/routes_runbook_trials.py` | `_hashes` moves to the engine as `trial_hashes` (alias kept); `trial_summaries` on `read_running_trials`, same behaviour |
| `backend/app/models.py` (shared, additive) | `RunbookCandidateTrial`; `RunbookCandidate` fields |
| `webui/src/lib/types-runbooks.ts` | `RunbookCandidateTrial`; `RunbookCandidate` fields |
| `webui/src/lib/types-contract-pins.ts` | `Expect<SameFields<RunbookCandidateTrial, 'RunbookCandidateTrial'>>` (the `round14-client.test.ts` mirror rule); the existing `RunbookCandidate` group pin follows the regenerated schema |
| `webui/src/lib/api-types.gen.ts`, `webui/openapi.json` | Regenerated (`npm run gen:types`) |
| `webui/src/soc/runbooks/run/picker.ts` (new) | Pure helpers (5.10) |
| `webui/src/soc/runbooks/run/StartRunbookDialog.tsx` | 5.11 |
| `webui/src/soc/rules/RuleEditor.tsx` | `AttachRunbookField` only: the sentence and the loading state (5.12) |
| `webui/src/soc/__tests__/bundle-first-paint.test.ts` | One additive case (section 10); RBT joins the PLAN 5.3 row for this file, first in merge order (section 16, orchestrator items) |
| Tests | `backend/tests/test_round21_start_runbook_trials.py`, `backend/tests/test_round21_start_runbook_demo.py` (new); `webui/src/soc/runbooks/run/__tests__/picker.test.ts` (new); additions to and one update in `StartRunbookDialog.test.tsx`; additions to `webui/src/soc/rules/__tests__/RuleEditor.attach-runbook.test.tsx` |
| Docs | `docs/analyst/case-manager.md`, `docs/intelligence/runbooks.md`, `docs/USAGE.md`, `docs/automation/rules.md`, `docs/reference/api.md`; regenerated console map and knowledge corpus |

### 4.2 Read only

`engine/runbook_match.py`, `engine/runbook_trial.py` (`end_on_read`, `trial_routes_visible`,
`visible_trial`), `engine/runbook_catalog.py` (`stored_hash`), `engine/runbook_model.py`
(`content_hash`), `engine/demo_runtime.py` (`DemoStack.runbook_catalog`),
`stores/runbook_trials.py`, `stores/runbook_library.py`, `state.py` (`runbook_library_view`,
`runbook_trials`, `_runbook_catalog`), `agents/pipeline.py`, `api/routes_runbooks.py`,
`api/routes.py` (`case_trace`), `api/deps.py`, `webui/src/soc/pages/casedetail/RunbookPanel.tsx`,
`webui/src/soc/runbooks/shared/*`, `webui/src/soc/runbooks/library/TrialsPanel.tsx`
(`RunbookLink`), `webui/src/soc/router.tsx`, `webui/src/soc/route-link.ts`,
`webui/src/soc/AppShell.tsx` (the `#socMain` focus hand-off), `webui/src/design-system/loading.tsx`,
`webui/src/soc/components/DelayedLoadingState.tsx`.

### 4.3 Merge position and seams

Wave 1, merged second (after R21-FIX, before RBS part 1 and before UIL). RBS parts 2 to 4 rebase
on RBT's merged tree and keep RBT's tests green. RBS part 2 edits four RBT-owned files and RBS part
4 two more; each keeps the invariant named here (PLAN 5.3 lists only the first two today; section
16 asks the orchestrator to add the others):

| File | RBS part | Invariant that must survive the rebase |
|---|---|---|
| `engine/runbook_runs.py` | 2, 3 | `candidates_for_case` keeps the in-trial entries, the trial mark, `manual`, the per-value search and the fail-soft reader outside `_ranked_groups(result, on_case, suggested_id)`, the one helper RBS feeds from the selector's ranking; Best match is never a runbook on the case nor the suggestion |
| `api/routes_runbook_trials.py` | 2 | `trial_summaries` stays on `read_running_trials`; `_hashes` stays an alias of `trial_hashes` |
| `engine/demo_runbook_trial.py` | 2 | `manual_catalog` stays async and read only, and its runbooks never enter `published_catalog` |
| `models.py` (`RunbookCandidate`) | 2 | the `in_trial` group, `startable`, `unavailable_reason` and `trial` keep their meaning |
| `webui/src/lib/types-runbooks.ts` | 4 | the same fields, and their `types-contract-pins.ts` pins |
| `webui/src/soc/runbooks/run/StartRunbookDialog.tsx` | 4 | the In trial group outside the radio group; `initialChoice` in `picker.ts` stays the one place that picks, and the run-on-case rule of RBT-D8 holds before "Best match by the method in force" |

RBS's new route module beside `routes_case_runbooks.py` does not touch RBT's routes. TOUR adds its
own `data-tour` anchor; RBT exposes `data-start-in-trial` for tests only.

---

## 5. Contracts

### 5.1 Models (`backend/app/models.py`, after `RunbookCandidate`'s current position)

```python
class RunbookCandidateTrial(BaseModel):
    """Round 21 (RBT): the only trial fact the Start runbook picker carries, the version
    in trial. Never the trial's id, phase, reading or figures, and never whether this
    case was sampled (the blinding rule, RBT-D2)."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=1)


class RunbookCandidate(BaseModel):
    """One entry of the Start runbook picker (``GET .../runbooks/candidates``).
    Round 21: ``in_trial`` entries (a runbook in trial with no published version, shown
    to people who manage or publish runbooks) come last and cannot start;
    ``trial`` marks a published entry whose later version is in trial."""

    id: str
    title: str = ""
    summary: str = ""
    version: int
    origin: RunbookOrigin
    group: Literal["best", "other", "fallback", "all", "suggested", "in_trial"]
    phases: list[PhaseId] = Field(default_factory=list)
    explanation: MatchExplanation | None = None
    reason: str | None = None
    startable: bool = True
    unavailable_reason: str | None = None
    trial: RunbookCandidateTrial | None = None
```

For an `in_trial` entry: `version` is the version in trial, `title`, `summary`, `phases` and
`origin` are the in-review definition's and document's, `explanation` and `reason` are `None`,
`startable` is `False`, `unavailable_reason` is `in_trial_message(version)`, `trial.version`
equals `version`. No other model changes. `RunbookCandidates`, `RunbookAttachBody`,
`RunbookAttachResult` and `RunbookSuggestion` are unchanged.

Console (`webui/src/lib/types-runbooks.ts`):

```ts
export interface RunbookCandidateTrial {
  /** The version in trial; the only trial fact the picker carries. */
  version: number;
}

export interface RunbookCandidate {
  // ...existing fields...
  /** Best match, Other matches, Fallback, All published runbooks, Suggested by the AI, In trial. */
  group: 'best' | 'other' | 'fallback' | 'all' | 'suggested' | 'in_trial';
  /** Absent from an older server: read as true. */
  startable?: boolean;
  /** Why the entry cannot start (plain text), when `startable` is false. */
  unavailable_reason?: string | null;
  /** A later version of this runbook is in trial. */
  trial?: RunbookCandidateTrial | null;
}
```

`types-contract-pins.ts` gains `Expect<SameFields<RunbookCandidateTrial, 'RunbookCandidateTrial'>>`
beside the existing `RunbookCandidate` pins, so `round14-client.test.ts` ("pins every mirror that has
a schema of the same name") stays green.

### 5.2 Engine: running trials (`backend/app/engine/runbook_trial_running.py`, new)

Module docstring states: read only (it never ends or updates a trial and never writes the library;
the two store repairs of RBT-D5 are the stores' own and run as today); fail-soft; imports nothing
from `engine/case_manager.py`, `api/*` or any agent; no model call (#6).

```python
def active_library(state: Any) -> Any | None:
    """``state.runbook_library_view`` when the state has one (the Demo view while Demo
    Mode is on, the real library otherwise), else ``state.runbook_library``, else None.
    A ``SimpleNamespace`` holding only ``runbook_library`` (``AppState._runbook_catalog``)
    therefore reads the real library."""

def trial_hashes(doc: Any) -> tuple[int | None, str | None, int | None, str | None]:
    """Moved verbatim from ``routes_runbook_trials._hashes``: in-review version and
    hash, live version and hash (``runbook_catalog.stored_hash``)."""

def ended_on_read(meta: RunbookTrialMeta, doc: Any) -> RunbookTrialMeta | None:
    """What the self-healing end would end ``meta`` as, or None while it runs (pure):
        in_review_version, in_review_hash, live_version, live_hash = trial_hashes(doc)
        return runbook_trial.end_on_read(
            meta, in_review_version=in_review_version, in_review_hash=in_review_hash,
            live_version=live_version, live_hash=live_hash, at=iso_now())
    (``end_on_read`` takes these keywords only, as ``routes_runbook_trials._self_heal``
    calls it.)"""

@dataclass(frozen=True)
class TrialRead:
    meta: RunbookTrialMeta          # a running runbook trial (subject ``runbook``)
    record: Any | None              # the runbook from the active library; None when unreadable or absent
    ended: RunbookTrialMeta | None  # ``ended_on_read(meta, record.runbook)``; None while it runs or when record is None

@dataclass(frozen=True)
class RunningTrial:
    runbook_id: str
    version: int                    # the version in trial (the runbook's in-review version)
    live_version: int | None        # the runbook's live version, None when it has none
    title: str                      # the in-review definition's title (plain text)
    summary: str
    phases: tuple[str, ...]
    origin: str                     # the document's origin: operator or imported
    definition: RunbookDefinition   # the in-review definition (search reads its rules and techniques)

async def read_running_trials(state: Any) -> list[TrialRead]:
    """For the library route's trial chips only (today's reads): one
    ``state.runbook_trials.runbook_trials_running()`` (the active real or Demo store;
    the ``@investigator-logs`` comparison is never in it) and one ``get`` per trial from
    ``active_library(state)``. Order: by runbook id. A store failure is logged at
    warning ("runbook trials not read: %s") and gives ``[]``; a library failure for one
    runbook gives that entry ``record=None``. Never ends or updates a trial."""

async def running_trials(
    state: Any, *, docs: Mapping[str, Any], include_unpublished: bool,
) -> dict[str, RunningTrial]:
    """The trials that are running now, by runbook id, for the picker. One
    ``runbook_trials_running()`` read. For each trial, the runbook's document is
    ``docs[runbook_id]`` (the Published documents the caller's catalog already holds,
    ``RunbookCatalog.published_docs``); when absent and ``include_unpublished``, one
    ``get`` from ``active_library(state)`` (a failure skips that trial); when absent
    otherwise, the trial is skipped without any read (a viewer who may not see
    unpublished runbooks never needs it). A trial is kept when its document has an
    in-review version and ``ended_on_read`` gives None. Never raises: any failure is
    logged at info and gives ``{}`` for the store, or skips the one trial."""

async def running_trial_for(state: Any, runbook_id: str, doc: Any | None) -> RunningTrial | None:
    """The one runbook's running trial: one ``state.runbook_trials.current(runbook_id)``
    read (subject ``runbook`` and phase not ``ended``, else None) checked against
    ``doc``, the document the caller already holds (never a library read here). None
    for ``doc is None``, an ended trial, a changed version or any failure."""
```

`routes_runbook_trials.py`: `from ..engine.runbook_trial_running import read_running_trials,
trial_hashes`; keep `_hashes = trial_hashes` for the route's own callers. `trial_summaries(state)`
becomes: for each `TrialRead`, `record is None` adds `RT.summary_of(_with_phase(meta, None))`
(today's behaviour); `ended is not None` calls the route's existing heal write
(`state.runbook_trials.end`, `invalidate_trial_views()`, `_note_changed(state)`, a failure logged
at info) and adds nothing; otherwise adds the summary. The existing trial API tests pin this (B22).

### 5.3 Engine: the catalog (`runbook_runs.py`)

```python
@dataclass(frozen=True)
class RunbookCatalog:
    builtins: tuple[MatchableRunbook, ...]
    operator: tuple[MatchableRunbook, ...]
    replaced: frozenset[str]
    matchable: tuple[MatchableRunbook, ...]
    #: Round 21 (RBT-D9): runbooks a person may start by hand that never match, guide,
    #: replace a built-in or enter the AI suggestion pool (the Demo's display-only runbooks).
    manual: tuple[MatchableRunbook, ...] = ()
    #: Round 21 (RBT-D6): the stored document of every operator and manual runbook with a
    #: live version, from the published catalog this load already read (cached per index
    #: revision), so the running-trials reader never re-reads them.
    published_docs: Mapping[str, Any] = field(default_factory=dict, compare=False, repr=False)

    def published(self, runbook_id): ...   # builtins, then operator, then manual (first hit)
    def everything(self): ...              # unchanged: builtins then operator, each id once
    def startable(self): ...               # everything(), then manual ids not already listed
```

Every existing construction (tests build it with the four keywords) keeps working.

`load_catalog(state)`:

* `library = active_library(state)`; `published = await library.published_catalog()` when a library
  exists (unchanged failure rule: `RunbookStoreUnavailable` propagates).
* `reader = getattr(library, "manual_catalog", None)` (the real store has none; the Demo view's
  `__getattr__` forwards to the real store, so it reads `None` there too); when it is not None,
  `items = await reader()` with no catch: it is an in-memory read, and any exception propagates as
  `published_catalog`'s do, so a wrong signature fails the Demo tests rather than silently listing
  nothing. Each item becomes `MatchableRunbook(id, version=item.live.version,
  definition=item.live.definition, origin=..., published_at=item.live.published_at)`, skipping an id
  already in `builtins` or `operator`.
* `operator`, `replaced` and `matchable` are built exactly as today from `published` only.
* `published_docs = {item.runbook.id: item.runbook for item in (*published, *items)}`.

Effects, all intended: on the real stack and in `AppState._runbook_catalog` nothing changes
(`runbook_library_view` returns the real library when Demo is off, and the `SimpleNamespace` has no
view); in Demo Mode `operator` is unchanged (the view leaves the display-only and unpublished Demo
runbooks out of `published_catalog`), so `matchable`, Demo pins, Demo attachments, replay's
`_frozen_runbook_catalog`, the Demo pipeline's `DemoStack.runbook_catalog` and the deprecated
coverage route are unchanged.

`DemoRunbookLibraryView.manual_catalog` (new): `async def manual_catalog(self) ->
tuple[PublishedRunbook, ...]`, the records of `self._display_only` that have a live version, sorted
by id, as `PublishedRunbook(runbook, live, revision)`. Docstring: Round 21, started by hand on Demo
cases only; read only.

`_library_record(state, runbook_id) -> StoredRunbookRecord | None` replaces `_library_has`: reads
`active_library(state).get(runbook_id)`; `None` for no library, an empty id or any exception
(logged at info), as `_library_has` read `False` today.

`in_trial_message(version: int) -> str` returns
`f"Version {version} is in trial. It can be started on a case once it is published."`.

### 5.4 Engine: `candidates_for_case`

Signature: `async def candidates_for_case(state, case, q=None, *, actor=None,
can_see_unpublished=False) -> list[RunbookCandidate]`. Normative algorithm:

1. Load the catalog and the case's runs as today (store errors map as today).
2. `trials = await running_trials(state, docs=catalog.published_docs,
   include_unpublished=can_see_unpublished)`.
3. `on_case = {run.runbook_id for run in runs}`; `left_out = on_case | catalog.replaced`.
4. `result = match(case_facts(case, prefs), catalog.matchable, fallback=True)` (unchanged).
5. `add(entry, group, explanation=None, reason=None) -> bool`: as today (skip `left_out` and already
   listed ids), plus `trial=RunbookCandidateTrial(version=t.version)` when `t := trials.get(entry.id)`
   and `t.version > entry.version`; records `definitions[entry.id] = entry.definition`; returns
   whether it added.
6. The remembered suggestion is added first as today; `suggested_id` is its id when added.
7. `_ranked_groups(result, on_case, suggested_id)` yields `(entry, group, explanation)` by the
   best-slot rule (RBT-D7):

   ```
   best_slot_open = True
   for ranked in result.candidates:
       if ranked.tier == 0:
           yield (ranked.runbook, "fallback", ranked.explanation); continue
       if best_slot_open:
           best_slot_open = False
           # The case's best match: Best match only when it is neither on the case nor the
           # suggestion (listed once, as the suggestion); otherwise nobody takes the slot.
           if ranked.runbook.id not in on_case and ranked.runbook.id != suggested_id:
               yield (ranked.runbook, "best", ranked.explanation)
           continue
       if ranked.runbook.id in on_case:
           continue
       yield (ranked.runbook, "other", ranked.explanation)
   ```

   The output equals today's grouping; the rule is now explicit and is the seam RBS part 2 feeds.
8. Then every `catalog.startable()` entry sorted by title (casefolded, as today) is added as
   `fallback` when its `applies_when.always`, else `all`.
9. When `can_see_unpublished`: for each `t` in `trials.values()` sorted by (title casefolded, id),
   with `t.live_version is None`, `catalog.published(t.runbook_id) is None`, and the id neither in
   `on_case` nor listed: append the `in_trial` entry of 5.1; `definitions[t.runbook_id] = t.definition`.
10. Search: `needle = (q or "").strip().casefold()`; when non-empty keep an entry when
    `any(needle in v.casefold() for v in values)`, where `values` is, in order, its title, summary,
    id, then each of its definition's `applies_when.rule_ids` and `applies_when.mitre` (a generator,
    so the first hit stops the scan; values are never joined).

Docstring updated to say all of this. No other behaviour changes.

### 5.5 Engine: `attach_by_person`

Signature gains `can_see_unpublished: bool = False`. After the existing "turned off" check:

1. `entry = catalog.published(runbook_id)`.
2. When `entry is None`: `record = await _library_record(state, runbook_id)` (the one library read
   today's `_library_has` already makes); no record gives `404 runbook_not_found` "That runbook does
   not exist." (unchanged). With a record: when `can_see_unpublished` and `t := await
   running_trial_for(state, runbook_id, record.runbook)` with `t.live_version is None`, raise `409
   runbook_state` with `in_trial_message(t.version)`; otherwise raise `409 runbook_state` "Only a
   published runbook can be started." Nothing is written and no audit row is added (unchanged for
   every `409`).
3. When `entry` exists and `entry.origin != "builtin"`: `t = await running_trial_for(state,
   entry.id, catalog.published_docs.get(entry.id))`; when `t` and `t.version > entry.version`,
   `_attach(..., tool_input={"next_version_in_trial": t.version})`. A failure of that read omits
   the key. No library read is added.
4. The rest is unchanged: suggestion acceptance, the attach lock, idempotency (`201` new, `200`
   `already_attached`), the ledger row, the on-attach lookups.

### 5.6 Engine: `attach_by_automation`

Only the library read changes: `_library_has` becomes `_library_record` through the active library,
so in Demo Mode a Demo runbook in trial reads "The runbook is not published." instead of "The
runbook does not exist.". The reasons ("The runbook does not exist.", "The runbook is not
published.") and the `run.attach_skipped` row's shape and `result_summary` format ("No runbook
attached: {reason}") are unchanged (RBT-D11).

### 5.7 Routes (`routes_case_runbooks.py`)

No new route, no new grant, no new error code.

| Route | Grants (unchanged) | Change |
|---|---|---|
| `GET /api/cases/{case_id}/runbooks/candidates` | `runbooks:read`, `cases:read` | `view = await _view(request)`; passes `can_see_unpublished=_sees_unpublished(view)` |
| `POST /api/cases/{case_id}/runbooks` | `runbooks:run` | passes the same flag to `attach_by_person` |

`_sees_unpublished(view) -> bool` returns `view.allows("runbooks", "manage") or
view.allows("runbooks", "publish")` (the `routes_runbooks._Viewer.can_see_unpublished` rule; an
unrestricted view, auth off or RBAC off, gives `True`). It writes no audit row.

Error codes on the attach route after RBT: `404 case_not_found`; `404 runbook_not_found`; `409
runbook_state` ("Runbooks are turned off in Settings.", the in-trial sentence, "Only a published
runbook can be started."); `409 run_limit`; `503 runbook_store_unavailable`; `403` from the grant
dependency.

### 5.8 Audit, realtime, storage, config

* Audit: `run.attached` (written before the run is visible, unchanged) gains the optional
  `tool_input.next_version_in_trial: int` (a version only, the fact the library already shows on a
  runbook with a public version, `runbook_trial.visible_trial`). `run.attach_skipped` is unchanged
  in shape and reason text. No new action; the Console's audit labels are unchanged.
* Realtime: unchanged (`case.runbook` frames on attach, as today).
* Storage: no KV namespace, field, index, table or mapping change. No Elasticsearch bootstrap
  change. No rollback lane change is needed.
* Config: none.

### 5.9 RBAC visibility table

| Caller | Published runbook with a later version in trial | Runbook in trial with no Published version | Start of the former | Start of the latter |
|---|---|---|---|---|
| Auth off, or auth on with RBAC off (unrestricted) | listed in its group, `trial.version` | listed under In trial, not startable, link shown | `201`, Published version, `next_version_in_trial` recorded | `409`, in-trial sentence |
| Super admin; SOC manager (`runbooks` all) | same | same | same | same |
| Custom role with `runbooks:read`, `cases:read` and `runbooks:manage` or `runbooks:publish`, without `runbooks:run` | same | same | `403` | `403` |
| Custom role with `runbooks:manage` or `runbooks:publish` and `runbooks:run`, without `runbooks:read` or `cases:read` | `403` on candidates (unchanged) | `403` on candidates | `201` | `409`, in-trial sentence |
| Analyst tier 1 and 2, responder (`read`, `run`) | listed, `trial.version` | absent | `201` | `409` "Only a published runbook can be started." |
| Auditor (`read`) | listed, `trial.version` | absent | `403` | `403` |
| Without `runbooks:read` or `cases:read`, and without manage or publish | `403` on candidates (unchanged) | | as `runbooks:run` allows | as `runbooks:run` allows, old sentence |
| Row-level data scope applies | as the role (the mark is a version, no case figure) | as the role | as the role | as the role |

A viewer without `runbooks:manage` or `runbooks:publish` can never learn from the picker, the
attach route or the case trace that a never-published runbook exists in trial. The trial mark on a
Published entry matches what the library already shows that viewer (`runbook_trial.visible_trial`).

### 5.10 Console: `webui/src/soc/runbooks/run/picker.ts` (new, pure)

```ts
export const IN_TRIAL_GROUP_LABEL = 'In trial (not published yet)';
/** A missing `startable` (an older server) reads as true. */
export function isStartable(c: RunbookCandidate): boolean;            // c.startable !== false
export function inTrialSentence(version: number): string;            // the server sentence, built client-side as a fallback
export function trialMark(c: RunbookCandidate): string | null;        // "v3 in trial" when c.trial && c.trial.version > c.version
/**
 * RBT-D8, the one pre-selection rule: '' when any runbook is on the case
 * (`attachedIds` non-empty, whatever the run's status); else the startable Best match;
 * else the startable fallback, only when no AI suggestion is listed; else ''.
 * Never an entry that cannot start.
 */
export function initialChoice(list: readonly RunbookCandidate[], attachedIds: readonly string[]): string;
/** The footer sentence for the selected entry (section 8, C6 and C7). */
export function footerSentence(selected: RunbookCandidate | null): string;
```

Numbers in sentences use `toLocaleString()`.

### 5.11 Console: `StartRunbookDialog.tsx`

* `startable = candidates.filter(isStartable)`, `waiting = candidates.filter((c) => !isStartable(c))`.
  The five existing groups render from `startable` only, in today's order and markup.
* After the radio group, inside the same scroll region, when `waiting.length`: a `div role="group"`
  `aria-labelledby` a visible `p` with **In trial (not published yet)** (not `aria-hidden`), then a
  `ul` of `li` items. Each item: a decorative `FlaskConical` (`size-4`, where a radio sits), the
  title (`text-sm font-medium`, `[overflow-wrap:anywhere]`), the reason (`unavailable_reason ??
  inTrialSentence(version)`, `text-xs text-muted-foreground`), and the link **Open the trial** with
  a screen-reader suffix " of {title}". The link's `href` is `safeRouteHref(pageHash('runbooks',
  { id }))`. A plain left click sets `navigatingRef.current = true`, calls `onOpenChange(false)`,
  calls `navigate('runbooks', { id, runbookView: 'trial' })` (the `TrialsPanel` `RunbookLink`
  pattern, `useRouteLinkClick` fallback without a navigator), then in the next animation frame
  focuses `#socMain` when present (the `AppShell` hand-off after a navigation). Classes give at
  least a 24 px target (`inline-flex min-h-6 items-center`) and the focus ring. Attribute
  `data-start-in-trial=""` on the group, `data-in-trial-id` on items.
* `onCloseAutoFocus`: when `navigatingRef.current`, call `event.preventDefault()`, reset the ref and
  focus nothing (the link handler hands focus to `#socMain`); otherwise today's behaviour (the opener, else
  `returnFocusTo`). The ref resets when the dialog opens.
* Empty states, one rule for both (critique 20): whenever no startable entry is listed, the line
  shows above the In trial group (when there is one): "No published runbook matches that search."
  with a query, "No published runbook can be started on this case." without one. Reason: the line
  says why nothing can be selected and why **Start runbook** is unavailable; the In trial group
  below it says which runbooks are waiting and is not a choice.
* Choice: the fetch effect keeps a touched choice only when it is still listed and startable, else
  `initialChoice(list, attachedRef.current)`. `attachedIds` is read through a ref updated on every
  render and is not an effect dependency (the parent passes a new array on every render).
  `selected` is the listed startable entry with id `choice`, else `null`.
* Startable entry with a trial mark: the meta line ends ` · ` plus a decorative `FlaskConical`
  (`size-3`) and `trialMark(item)`; the radio's `aria-label` gains `, version {n} is in trial`.
* Footer: `footerSentence(selected)`.
* Suggest: the suggestion keeps the replaced listing's `trial` when the server sent none
  (`{ ...candidate, group: 'suggested', trial: candidate.trial ?? previous?.trial ?? null }`).
* Loading (RBT-D13): the text-only `p` becomes `<DelayedLoadingState label="Loading runbooks"
  layout="table" shape="rows" shapeRows={5} />` (a `role="status"` region named "Loading runbooks",
  `aria-busy`). `DelayedLoadingState` stays an export after UIL (UIL SPEC 6.9 keeps it for its
  callers); tests read it by role and name, never by `data-loading-delayed`, which UIL retires.
  Nothing else in the file is a loader; "Asking the AI" on the Suggest button is a waiting button's
  own label and stays.
* Header comment updated (In trial group, pre-selection rule, blinding).

### 5.12 Console: the rule editor (`RuleEditor.tsx`, `AttachRunbookField` only)

* Sentence: when `target.status === 'needs_runbook'` and `target.runbook?.state === 'trial'` (the
  row the viewer may see: a runbook in trial with no live version), the status text reads **The
  runbook this rule names, {title}, is in trial with no published version, so the rule is skipped
  until a version is published or you choose another runbook.** (`title` is `target.runbook.title`, else the stored id).
  Otherwise today's sentence. A viewer who cannot see the row (no `runbooks:manage` or
  `runbooks:publish`) gets today's sentence (no disclosure).
* Loading (RBT-D13): while `library === null` the `SelectValue` placeholder is `<span
  className="inline-flex items-center gap-1.5"><LoadingGlyph size="sm" className="size-3.5"
  />Loading runbooks</span>` and the `SelectTrigger` carries `aria-busy="true"` (it stays disabled,
  as today); once the library is read the placeholder is "Choose a published runbook" as today.
  `size="sm"` with `size-3.5` is the pre-UIL spelling of UIL-D11's inline slot (UIL adds `xs`
  after RBT merges; `cn` merges the size class). No string literal starting with `Loading` follows
  `?` in the file.

---

## 6. The 12 non-negotiables

| # | How RBT holds it | Test |
|---|---|---|
| 1 Read-only log key | No log read added; on-attach lookups unchanged | existing lookup tests |
| 2 Audit before visible, append-only | `run.attached` still written before the run is visible, now with `next_version_in_trial`; every refusal writes nothing | B2b, B3a |
| 3 `decide()` by code only | No verdict, status or decision input changes; neither investigator's catalog changes; the new module imports nothing from `engine/case_manager.py` | B7, the Demo catalog test, B18, `test_round16_spine_guards.py`, `test_wave6_decide_guard.py`, the verdict-stability lane |
| 4 No skip, no duplicate | Attach stays idempotent per case and runbook | B2b (second POST answers `200 already_attached`) |
| 5 One chat engine | Chat untouched | none |
| 6 One gateway | No model call added | B21 |
| 7 Aggregate first | Nothing new reaches a model | none |
| 8 Enrichment cached | Unchanged | none |
| 9 Untrusted fenced | In-trial titles and summaries are operator text shown as plain text to manage or publish holders only and never sent to a model; the suggestion pool and both investigators stay Published only and never hold `manual`; the automation row never names a trial | B7, B16, B17 |
| 10 Sane defaults | No setting added; F2 (section 14) defaults off | none |
| 11 Spine tested | Every existing runbook, trial and Demo suite stays green | section 11 |
| 12 Read-only consumer, no new storage | No KV, index, table or mapping change | none |

---

## 7. Demo at $0

What the user sees in the seeded Demo after RBT (signed in with the seeded Demo account, a super
admin):

1. CASE-000045 (scanning, no runbook) → Response tab → **Start runbook**: Best match **Scanning and
   reconnaissance** selected; Fallback **Generic incident (NIST 800-61)**; All published runbooks
   now includes **Brute force with lockout checks** and **Phishing with sender checks** (Yours);
   last, **In trial (not published yet)** with **Scanner triage with the approved scanner list**,
   **Version 1 is in trial. It can be started on a case once it is published.** and **Open the
   trial**, which closes the dialog and opens its Trial view with focus in the page.
2. Searching "approved scanner" shows "No published runbook matches that search." and, below it,
   the In trial group with **Scanner triage with the approved scanner list**; **Start runbook** is
   unavailable. Searching "lockout" finds **Brute force with lockout checks**.
3. A case whose matched runbook is already attached (for example the compromised account cases):
   nothing is selected, whatever else matches; a second specific match, when the case has one, is
   listed under Other matches, first; the preview reads "Pick a runbook to see its phases.", and
   **Start runbook** is unavailable until a choice is made.
4. Starting **Brute force with lockout checks** attaches version 2 to the Demo case; its lookups run
   on Demo data; nothing is spent; the run is in the Demo run store and disappears when Demo Mode
   ends. A direct start of `scanner-triage-tuned` answers `409` with the in-trial sentence.
5. Demo pins, Demo attachments, the Demo investigator's guidance (`DemoStack.runbook_catalog`), the
   Demo trial's records and the Demo suggestion ("the first published runbook in the library that
   is not attached yet") are unchanged.

The real library, real trials and the real run store are never written while Demo Mode is on.
Builders check this on their own local seeded Demo, never on a shared one.

---

## 8. Copy

British spelling, sentence case, no dashes, no retired word, product name Agentic SOC only.

| Id | Where | Text |
|---|---|---|
| S1 | `unavailable_reason`; `409` message for callers who may see unpublished runbooks | Version {n} is in trial. It can be started on a case once it is published. |
| S2 | `409` otherwise (unchanged) | Only a published runbook can be started. |
| S3 | `404` (unchanged) | That runbook does not exist. |
| S4 | `run.attach_skipped` reason for a runbook in trial with no published version (unchanged, RBT-D11) | The runbook is not published. |
| C1 | Group heading | In trial (not published yet) |
| C2 | Item reason | S1 (from the server, else built client-side) |
| C3 | Link; accessible name | Open the trial; Open the trial of {title} |
| C4 | Meta line mark | v{n} in trial |
| C5 | Radio accessible name suffix | , version {n} is in trial |
| C6 | Footer, selected entry with a trial mark | Attaches published version {v} to this case. Its lookups run now and attach their results as evidence. Version {n} is in trial; once it is published, you can switch this run to it. A runbook never closes a case. |
| C7 | Footer otherwise (unchanged) | Attaches the published version to this case. Its lookups run now and attach their results as evidence. A runbook never closes a case. |
| C8 | Dialog loading label (same words) | Loading runbooks |
| C9 | Rule editor | The runbook this rule names, {title}, is in trial with no published version, so the rule is skipped until a version is published or you choose another runbook. |
| C10 | Rule editor runbook select while the library loads (glyph, then the same words) | Loading runbooks |

C6 matches what happens next: once version {n} is published, the run offers **Switch to version
{n}** (`newer_versions`, `switch-version`), not a second start.

Unchanged strings: "No published runbook matches that search.", "No published runbook can be
started on this case.", "Pick a runbook to see its phases.", "Runbooks you can start", "Choose a
published runbook". The loading rules L1 to L12 apply: one wait, one mark (the shared ring only);
nothing for 200 ms; a held height (`layout="table"`); no `Loader2`, `animate-spin` or page-local
pulse; a control's own wait is a glyph followed by words.

---

## 9. Accessibility

* Keyboard: the radio group stays one tab stop with arrow keys among startable entries only; In
  trial items are not focusable except their link, which is one tab stop each, after the radio
  group and before the Suggest button. Enter on the link follows it.
* Focus return: unchanged on Cancel, Escape and a start (`onCloseAutoFocus` to the opener, else
  `returnFocusTo`). Following **Open the trial** closes the dialog without returning focus to the
  opener (the navigating flag makes `onCloseAutoFocus` prevent its default) and hands focus to the
  routed main landmark `#socMain` in the next animation frame, as the navigation rail does.
* Screen readers: the In trial group is announced by its visible heading; each item reads title,
  reason and link; a startable entry with a trial mark reads "{title}, {group}, version {n} is in
  trial". Glyphs are `aria-hidden`. The dialog's first load is one status region named "Loading
  runbooks"; the rule editor's select announces busy while the library loads.
* Colour: no new colour; the reason and heading use `text-muted-foreground` on the card (AA in both
  themes); forced colours lose nothing because every fact is text.
* Reduced motion: no motion added; the loading ring follows the shared rule (a static arc).
* Zoom and phone: the group wraps inside the existing scroll region at 390 px and at 400% zoom; long
  titles wrap; the link keeps its 24 px target.
* axe: zero violations in Vitest (jest-axe) with the In trial group, and in the seeded Demo with
  Playwright on the open dialog in light and dark, desktop and 390 px.

---

## 10. Performance

* Entry chunk: 0 B (ledger allowance for every package but UIL, UIG2 and TOUR). `picker.ts` and the
  dialog live in the case page's lazy chunk. PLAN 5.5 asks for a first-paint case per new module:
  one additive case in `bundle-first-paint.test.ts`, "Start runbook's picker stays off first paint
  (Round 21, RBT)": the entry chunk never contains "In trial (not published yet)", and no module
  under `src/soc/runbooks/run/` is on the first-paint graph (the Round 17 trial-package pattern).
  The as-built note records the stamped entry and the case chunk size before and after.
* Backend reads per candidates call, with N running runbook trials (N is at most 20,
  `max_active_trials` bounds it): one active-index read and N trial documents (small: a trial's
  meta, not its records); zero library documents for a viewer without `runbooks:manage` or
  `runbooks:publish`; for one with either, at most one library document per running trial whose
  runbook has no Published version (a Published runbook's document comes from the catalog this call
  already loads, cached per index revision). The attach route adds at most one trial document and no
  library document (the never-published branch reuses the read `_library_has` already makes). No new
  cache.
* Search cost: each value is scanned at most once per call and the scan stops at the first hit; the
  values are the same `applies_when` lists the matcher already walks on every candidates call, so
  search adds at most the order of work the call already does.
* A test counts the reads (B20). The as-built note records the candidates route's median over 20
  calls in the seeded Demo before and after, and on the fake store with a 5 MiB runbook in trial,
  once as a publisher and once as an analyst; no timing assertion in CI.
* No CLS change on any page (the dialog is an overlay with a held list height).

---

## 11. Tests

### 11.1 Backend, `backend/tests/test_round21_start_runbook_trials.py` (new; real stores on the fake Elasticsearch, the route test client; RBAC on where named)

| Id | Test |
|---|---|
| B1a | `test_a_publisher_sees_a_never_published_runbook_in_trial_that_cannot_start`: group `in_trial`, `startable` false, `unavailable_reason` S1, `trial == {"version": 1}`, last in the list |
| B1b | `test_an_analyst_never_sees_a_never_published_runbook_in_trial` (RBAC on, `analyst_tier1`) |
| B2a | `test_a_published_runbook_with_a_later_version_in_trial_carries_only_that_version`: keeps its group, `version` 2, `trial` keys exactly `{"version"}` with 3 |
| B2b | `test_starting_it_attaches_the_published_version_and_records_the_version_in_trial`: `201`, run version 2, `run.attached.tool_input.next_version_in_trial == 3`; a second POST answers `200 already_attached` |
| B3a | `test_a_direct_start_of_a_runbook_in_trial_answers_409_with_the_sentence_and_writes_nothing`: no run, no audit row |
| B3b | `test_a_direct_start_by_a_caller_who_cannot_see_unpublished_runbooks_keeps_the_old_sentence` (RBAC on, analyst) |
| B3c | `test_a_draft_only_runbook_keeps_its_sentence_and_an_unknown_id_keeps_404` |
| B4a | `test_move_back_to_trial_with_the_previous_version_lists_that_version_with_the_mark` |
| B4b | `test_move_back_to_trial_with_no_version_lists_it_in_trial_and_unstartable` |
| B5 | `test_search_matches_an_in_trial_title_a_rule_id_and_a_technique_and_never_across_two_values`: a needle spanning the end of one rule id and the start of the next does not match |
| B6 | `test_an_unreadable_trial_store_gives_todays_list` (store raising) |
| B6b | `test_an_unreadable_trial_store_never_breaks_a_start`: with the trial store raising, a Published start answers `201` without `next_version_in_trial`, and a never-published start by a publisher answers `409` "Only a published runbook can be started.", never `500` |
| B6c | `test_an_unreadable_library_keeps_404_for_an_id_outside_the_catalog`: with the library `get` raising, an id not in the catalog answers `404 runbook_not_found`, as today |
| B7 | `test_the_investigator_catalog_never_holds_a_trial_version_or_a_manual_runbook`: `AppState._runbook_catalog()` and `Pipeline._select_runbook` for a matching cluster are unchanged with a trial running |
| B8 | covered by the Demo file (11.2) |
| B9 | `test_starting_the_published_version_on_a_sampled_case_leaves_its_record_counted`: the record stays `excluded == False` |
| B10 | `test_the_candidates_are_the_same_for_a_sampled_and_an_unsampled_case` (blinding, RBT-D2) |
| B11 | `test_a_paused_trial_still_reads_in_trial` (`runbooks.trial.enabled = false`) |
| B12 | `test_the_investigator_logs_comparison_is_never_listed` |
| B13 | `test_the_picker_never_ends_a_trial`: a trial whose version changed is not listed, and the candidates and attach routes never call `RunbookTrialStore.end` or `update_current`; the library list still ends it |
| B14 | `test_best_match_stays_empty_when_the_case_best_match_is_on_the_case`: the second specific match stays under `other`, and no entry is `best` |
| B15 | `test_the_remembered_suggestion_keeps_the_best_slot`: listed once as `suggested`, no `best` entry |
| B16 | `test_an_automation_rule_naming_a_runbook_in_trial_is_skipped_without_naming_the_trial`: `run.attach_skipped` reason "The runbook is not published.", and neither the row's `result_summary` nor its `tool_input` names the trial or its version |
| B17 | `test_the_suggestion_pool_never_holds_a_trial_version_or_a_manual_runbook` |
| B18 | `test_the_running_trial_module_never_imports_the_decision_core` (AST, the Round 16 guard pattern) |
| B19 | `test_an_older_candidate_payload_validates_and_in_trial_entries_come_last` |
| B20 | `test_reads_are_bounded_by_the_running_trials`: counting wrappers on the trial store and the library, a 5 MiB in-review document in trial; an analyst's candidates call makes one `runbook_trials_running` read and zero library `get` calls; a publisher's makes one `get` per running trial without a Published version; a Published start makes one `current` read and no `get` beyond today's |
| B21 | `test_no_model_call_is_made` (no usage row from candidates or attach) |
| B22 | `test_the_library_list_keeps_its_trial_chips_after_the_reader_moved` (the `trial_summaries` refactor) |

### 11.2 Backend, `backend/tests/test_round21_start_runbook_demo.py` (new; the `test_runbook_trial_demo.py` app pattern, seed 1337)

* `test_the_seeded_scanning_case_lists_the_demo_trial_runbook_in_trial`
* `test_starting_the_demo_trial_runbook_answers_409_not_404`
* `test_the_two_display_only_runbooks_are_listed_under_all_and_start_by_hand` (through the async
  `manual_catalog`)
* `test_starting_one_writes_only_the_demo_run_store` (the real run store and real audit hold nothing
  new; no usage row)
* `test_demo_matching_and_the_demo_suggestion_are_unchanged` (`matchable` equals the real library's
  with the overlay; the suggestion pool holds no display-only id)
* `test_the_demo_pipeline_catalog_never_holds_the_demo_runbooks`: with Demo on and the Demo trial
  seeded, `DemoStack.runbook_catalog()` holds none of `scanner-triage-tuned`, `brute-force-tuned`
  and `phishing-sender-checks`
* `test_disabling_demo_removes_them`
* `test_the_demo_candidates_are_deterministic_for_a_seed`

### 11.3 Existing suites that must stay green

`test_runbook_runs.py` (including `test_routes_candidates_and_progress`), `test_runbook_trial_api.py`,
`test_runbook_trial_demo.py`, every `test_round19_trial_*.py`, `test_round16_spine_guards.py`,
`test_wave6_decide_guard.py`, `test_verdict_stability_gate.py`, `round14-client.test.ts`. A test is
updated only where RBT-D8, RBT-D10 or RBT-D13 changes the behaviour, named in the as-built note.
Known now: `StartRunbookDialog.test.tsx` "says it is loading until the runbooks are listed" (RBT-D13)
asserts `getByRole('status', { name: 'Loading runbooks' })` with `aria-busy="true"` in place of the
text node, and keeps its `aria-disabled` and "gone after the answer" checks. RBT-D7 changes no
server output, so no backend test of the groups changes.

### 11.4 Vitest

`webui/src/soc/runbooks/run/__tests__/picker.test.ts` (new), `initialChoice` with explicit fixtures:

| Fixture | Result |
|---|---|
| best listed, a run on the case | `''` |
| best listed, nothing on the case | the best |
| best and a suggestion listed, nothing on the case | the best |
| no best, a suggestion listed, nothing on the case | `''` |
| no best, no suggestion, nothing on the case | the fallback |
| no best, no suggestion, an abandoned run on the case | `''` |
| only an entry that cannot start, nothing on the case (V4) | `''` |

Also `trialMark` and `footerSentence` with and without a mark; `isStartable` reads a missing field as
true.

`StartRunbookDialog.test.tsx` additions:

* V1 `renders the In trial group outside the radio group with its reason and link`
* V1b `keeps the arrow keys among the runbooks that can start`
* V1c `leaves Start runbook unavailable when nothing can be started`
* V2 `marks a runbook whose next version is in trial and names both versions in the footer`
* V3 `shows the no-match line above the In trial group when a search finds only runbooks in trial`
* V5 `has no axe violations with the In trial group`
* V6 `renders an older server's answer exactly as before` (no `startable`, `trial` or `in_trial`)
* V8 `keeps the mark when the AI suggests a runbook whose next version is in trial`
* V9 `does not refetch when the parent re-renders with the same runs`
* V10 `follows Open the trial to the runbook's Trial view, closes the dialog and leaves focus off the opener` (with a `#socMain` element present, it holds focus)

`RuleEditor.attach-runbook.test.tsx` additions: V7 `says a runbook in trial with no published version
is skipped until it is published or replaced`; V11 `shows the ring and Loading runbooks on the runbook select while
the library loads` (the trigger has `aria-busy="true"` and holds `data-testid="console-loading-glyph"`;
"Choose a published runbook" once read).

`bundle-first-paint.test.ts`: the case of section 10.

---

## 12. Docs and records handed to R21-REC

**Help Center (RBT edits them):**

* `docs/intelligence/runbooks.md`, "While a trial runs", new bullet: "**Start runbook** on a case
  lists the runbook as before and starts its published version, marked "v3 in trial". To people who
  manage or publish runbooks, a runbook in trial with no published version is listed last, under
  **In trial (not published yet)**, with "Version 1 is in trial. It can be started on a case once it
  is published." and **Open the trial**. It cannot be started by hand, and an automation rule that
  names it is skipped, until a version is published."
* `docs/analyst/case-manager.md`, Start runbook paragraph, after "...and every other Published
  runbook,": "When no runbook is on the case yet, the best match is selected for you, or the fallback
  when there is no best match and the AI has not suggested a runbook. Once a runbook is on the case,
  nothing is selected for you, so choose one; when the best match is the runbook already on the case,
  the other matches are listed first. Search reads names, rules and techniques. People who manage or
  publish runbooks also see runbooks in trial with no published version, under **In trial (not
  published yet)**; those cannot be started until they are published."
* `docs/USAGE.md`, after the Start runbook sentence: "A runbook whose next version is in trial starts
  its published version. Starting a runbook in trial that has no published version answers `409
  runbook_state`: "Version 1 is in trial. It can be started on a case once it is published." to
  people who manage or publish runbooks, and "Only a published runbook can be started." to everyone
  else."
* `docs/automation/rules.md`: "(it is only a draft, retired or unknown)" becomes "(it is only a
  draft, in trial with no published version, retired or unknown)".
* `docs/reference/api.md`, candidates row: "The Start runbook list with the match explanation for
  each runbook. `group` is `best`, `other`, `fallback`, `suggested`, `all` or `in_trial`; `in_trial`
  entries go only to holders of `runbooks:manage` or `runbooks:publish` and have `startable: false`
  and `unavailable_reason`; `trial.version` marks a published runbook whose later version is in
  trial. Needs `runbooks:read` and `cases:read`".
* `docs/reference/api.md`, attach row, appended: "`404 runbook_not_found` for an unknown id; `409
  runbook_state` for a runbook with no Published version: "Version N is in trial. It can be started
  on a case once it is published." when it is in trial and the caller holds `runbooks:manage` or
  `runbooks:publish`, else "Only a published runbook can be started.". Needs `runbooks:run`".
* Console map and knowledge corpus regenerated (`npm run gen:console-map`, then
  `scripts/build_app_knowledge.py`).

**CHANGELOG `[Unreleased]` lines (user facing first):**

* Start runbook shows runbooks in trial: a runbook whose next version is in trial starts its
  published version and says which version is in trial, and people who manage or publish runbooks
  also see a runbook in trial with no published version, with why it cannot start yet.
* Start runbook no longer selects a runbook for you once one is on the case, and never selects the
  fallback beside an AI suggestion.
* Start runbook search also matches each runbook's rules and techniques.
* Demo Mode: the two published Demo operator runbooks start by hand on Demo cases, and starting
  the Demo runbook in trial says why instead of "That runbook does not exist."
* The rule editor says when a rule's runbook is in trial with no published version, so the rule is
  skipped until a version is published or another runbook is chosen.
* Contracts: `RunbookCandidate` gains `group: in_trial`, `startable`, `unavailable_reason` and
  `trial {version}`; `POST /api/cases/{case_id}/runbooks` answers `409 runbook_state` with the
  in-trial sentence for a runbook in trial with no published version (to callers who may see
  unpublished runbooks); `run.attached` records `next_version_in_trial`.

**What's new highlight (0.2.2):** title "Start runbook shows runbooks in trial"; body "Start runbook
marks a runbook whose next version is in trial and starts its published version. People who manage
or publish runbooks also see the runbooks not published yet. Once a runbook is on the case, nothing
is selected for you." Screenshot `start-runbook-in-trial`, light and dark, from the seeded Demo's
scanning case with the In trial group visible.

**Known limitations (0.2.2):** the trial version itself cannot be started by hand (unless section 14
ships); a person without `runbooks:manage` or `runbooks:publish` does not see a never-published
runbook in trial in Start runbook, by design; the seeded Demo has no published runbook with a later
version in trial, so "v3 in trial" is not visible there.

**ROADMAP:** "Start a runbook's trial version by hand (off by default, publishers only, the case
left out of the trial's figures)", unless section 14 ships.

**AGENTS.md layout line:** `engine/runbook_trial_running.py` (the one reader of running runbook
trials, read only and fail-soft, shared by the picker, the attach path and the library's trial
chips; it reads Published documents from the catalog); `RunbookCatalog.manual` (started by hand
only, never matched) and `published_docs`.

**Journal entry:** each build part ends with one, in the AGENTS format, returned in its report.

---

## 13. Build parts and gates

**Part 1, backend (wave 1).** 5.1 to 5.9; `npm run gen:types`, the `types-runbooks.ts` fields and the
`types-contract-pins.ts` pin so the Console compiles and `round14-client.test.ts` stays green; 11.1 to
11.3 (backend); `docs/reference/api.md` and `docs/USAGE.md`. Hand-off note
`docs/research/2026-12-round21/rbt/HANDOFF-part2.md` with a sample candidates answer from a local
seeded Demo.

**Part 2, Console (wave 1, after part 1).** 5.10 to 5.12; 11.3 (the named dialog test) and 11.4,
the first-paint case included; the other Help Center edits; console map and knowledge; Playwright
pass in a local seeded Demo (section 7 walk, axe, light and dark, desktop and 390 px, screenshots
for review kept out of the repository); as-built note `docs/research/2026-12-round21/rbt/AS-BUILT.md`
with the entry and chunk measurements, the route timings of section 10, every test renamed or
updated, and the records text of section 12.

**Gates at the end of each part:** `pytest -q` green with the count recorded (proxy and AWS
variables unset); ruff fatal clean at the CI-pinned version over `backend/app`, `backend/tests`,
`updater/agentic_soc_updater` and `scripts`; the verdict-stability lane
(`tests/test_verdict_stability_gate.py`); `npm run build` clean with the stamped entry recorded;
`npm run test:strict` with zero stderr; `npm run lint` 0 errors and 0 warnings; the design gates;
`npm run check:types` without drift; `npm run docs:check`; `scripts/check_docs.py`;
`scripts/build_app_knowledge.py --check`; `scripts/check_version.py`;
`scripts/build_release_notes.py --check`; the CI contract check. No PostgreSQL, rollback lane or
hunt evaluation change is needed for parts 1 and 2 (no SQL, storage or config change).

---

## 14. If the user answers yes to question 1 (start the trial version by hand)

Built as **Part 3** after parts 1 and 2, only on a yes. Everything in sections 0 to 13 still holds
unless changed here.

**Scope of the yes.** PLAN question 1 asks whether people may start the unpublished trial version
on a live case, without limiting it to runbooks that lack a Published version. RBT recommends that
limit (RBT-D15): where a Published version exists, people use it and the trial keeps measuring the
AI against people's work on approved text. The orchestrator confirms the scope with the user's
answer. 14.1 is the recommended scope; 14.2 adds what the wider yes needs.

### 14.1 Runbooks in trial with no Published version (recommended)

**Contracts**

* Config `runbooks.trial.manual_runs: bool = False` in `RunbookTrialConfig`, description "People
  who can publish runbooks may start a runbook's version in trial on a case when it has no published
  version.", added to `_SWITCHES` (repair on load: a non-boolean reads `False`) and to the strict
  boolean names in `routes._reject_out_of_range_runbook_trial` (`422` on a non-boolean write).
  Console: one switch in the Trials group of `webui/src/soc/pages/settings/runbooks.tsx`
  (`TRIAL_SWITCH_KEYS`, defaults), label **Let publishers start a version in trial**, help **That
  case is left out of the trial's figures.**
* `RunbookAttachBody.trial_version: bool = False`. With `true` the route enforces
  `runbooks:publish` (audited `403`) besides `runbooks:run`. Without it a runbook in trial keeps
  answering `409` (an older client never starts a trial version).
* `RunbookRun.trial_version: RunbookRunTrialVersion | None = None` with `trial_id: str`, `version:
  int`, `content_hash: str`; informational only (the audit context and the as-attached record),
  never read to decide trust, because an older build that rewrites the run drops it (`RunbookRun`
  ignores unknown fields). `types-contract-pins.ts` gains `Expect<SameFields<RunbookRunTrialVersion,
  'RunbookRunTrialVersion'>>`.
* **Trust rule** (critique 4), one pure helper `run_text_published(run, doc) -> bool` in
  `runbook_runs.py`, decided from the library, never from the stored flag: `True` for a built-in id
  (bundled release text); otherwise `True` only when `doc` holds a version numbered `run.version`
  whose `published_at` is set (live, superseded, withdrawn or retired after publication) and whose
  definition is the run's snapshot (`_same_text`, the canonical content hash of both); `False` for no
  document, a version never published, or different text. It fails closed.
* `CaseRunbooks.trial_versions: dict[str, Literal["in_trial", "withdrawn"]]` keyed by run id,
  computed on read in `case_runbooks_view` for each run whose text is not published
  (`run_text_published` false): `in_trial` while a running trial of that runbook pins the snapshot's
  content hash, else `withdrawn`. A run absent from the map is published text and carries no label. A
  library read failure leaves the map empty for that read (labels are advisory; Draft note fails
  closed on its own read). Stored runs are never rewritten. At most `MAX_RUNS_PER_CASE` (5) library
  reads beyond the catalog.
* `RunbookTrialMeta.people_case_ids: list[str] = []`, at most 2,000; `RunbookTrialExclusion` gains
  `people_used_trial_version`; `runbook_trial.sample_decision` gains `people_used_trial_version:
  bool`, checked right after `already_recorded`, reason `people_used_trial_version`.
* `attach_by_person(..., trial_version=True)`: setting off gives `409 runbook_state` **Starting a
  version in trial is turned off in Settings.**; no running trial without a live version gives `409
  runbook_state` **Only a runbook in trial with no published version can start its trial
  version.**; `people_case_ids` full gives `409 runbook_state` **No more cases can start this trial
  version by hand.** Order: first a strict-CAS write in `runbook_trials` adding the case id to
  `people_case_ids`, then marking any record for the case `excluded` with
  `people_used_trial_version` (pending or finished), then the audited run write (`run.attached` with
  `tool_input.trial_id` and `tool_input.trial_version: true`). The answer is identical whether or
  not the case was sampled.
* **Race with sampling** (critique 18). The shadow writes a case's pending record before its
  separate investigation runs (`runbook_trial_shadow._write_pending`), so a case already sampled
  normally has a record the start above marks. One window remains: a sampling decision made just
  before the person's start, with its pending record appended just after the start scanned the
  records. The shadow's finish (`_finish`) re-reads the trial (`store.current`, as `_run_one`
  already does before the run) and marks its record `excluded` with `people_used_trial_version` when
  the case id is in `people_case_ids`; its `update_record` change applies to the record read under
  strict CAS, so an exclusion the start wrote in between is kept. Because the start writes
  `people_case_ids` before it scans the records, every ordering ends with the record excluded, and
  the start's path counts the exclusion in the trial's counters as `_count_excluded` does.
* Candidates: with the setting on and a publisher caller, the in-trial entry has `startable: true`
  and `unavailable_reason: null`; the Console lists it in the radio group under the same heading,
  with meta **Version {n} · in trial, not published**, posts `trial_version: true`, and the footer
  reads **Starts version {n}, which is in trial and not published. This case is left out of the
  trial's figures. A runbook never closes a case.** The pre-selection rule of RBT-D8 never selects it.
* Run labels: **Trial version, not published** (`in_trial`) and **Trial version, withdrawn**
  (`withdrawn`) on the Response tab run header (`run/RunbookStrip.tsx`), the Next step card, the
  Summary Response module and Why attached; none for a run of published text.
* `draft_step` reads the run's runbook document (a library read failure answers `503
  runbook_store_unavailable`) and, when `run_text_published` is false, answers `409 step_state`
  **Draft note is not offered on a trial version that is not published.** (#9: unpublished text never
  enters trusted context, whatever an older build did to the stored flag). `run_summary(runs,
  labels)` adds `"trial_version": "in_trial" | "withdrawn"` from the same map (fenced by its caller as
  today). `_ledger_row` adds `pre_publication: true`, and `engine/runbook_performance.py` leaves such
  rows out.
* Demo: the Demo prefs default the switch off; turned on in the Demo's Settings, the seeded account
  may start `scanner-triage-tuned` v1 on a Demo case; only the Demo run and trial stores change; $0.

**Tests** (`backend/tests/test_round21_trial_version_runs.py`): T1 switch off `409`; T2 no
`runbooks:publish` `403` audited; T3 a publisher starts it, run and audit fields; T4 a sampled case's
record (pending and finished) is excluded, an unsampled case is skipped later with
`people_used_trial_version`, and both answers are identical; T4b a sampling decision whose pending
record lands after the start's record scan is excluded at the shadow's finish; T5 Draft note refused;
T6 the read state after publish (same hash) and after stop and edit, the stored run unchanged; T7
ledger and Performance; T8 `run_summary`; T9 repair and `422` of the switch; T10 Demo; T11 a run whose
`trial_version` field was stripped (as an older build's rewrite leaves it) is still labelled and still
refused by Draft note, and a run of a published version is never refused. Vitest: the startable In
trial entry, its footer, the run labels.

**Rollback lane.** The lane is pinned to v0.2.0 (`scripts/rollback_previous_release.json`), which
predates runbook trials (they arrived in 0.2.1). Its scenario gains one case run whose snapshot is a
trial version, with `trial_version` set; v0.2.0 must start and read the case's runs (the field
ignored). `people_case_ids` cannot be exercised there; that half waits for the lane's move to a
v0.2.1 pin (ROADMAP item). Known limitations: during a rollback to an older build, Draft note is not
refused on a run of a trial version (the older build has no trust rule); after the forward upgrade it
is refused again whatever the older build rewrote, because the rule reads the library. A rollback to
v0.2.1 that rewrites a trial drops its `people_case_ids`, so a case started by hand on the trial
version and sampled while the older build runs is counted.

### 14.2 If the yes also covers runbooks that have a Published version

Everything in 14.1 holds, and:

* The setting's description and help drop "when it has no published version".
* Candidates: for a publisher with the setting on, a Published runbook whose next version is in
  trial keeps its entry (starting the Published version, with the mark) and gains a second entry in
  the In trial group: `group: in_trial`, `startable: true`, `version` the version in trial. The
  Console keys that entry's radio value as `{id}#trial`, distinct from the Published entry's `{id}`,
  and posts `{runbook_id: id, trial_version: true}`.
* The second refusal reads **Only a runbook with a version in trial can start its trial version.**
* One run per case and runbook (#4) holds: both entries are left out once the runbook is on the case,
  and a direct `trial_version` start on a case that already holds the runbook answers `200
  already_attached` with the existing run, as every repeated start does today.
* The contamination guard is the same: the case joins `people_case_ids` and any record for it is
  excluded, so the comparison stays the AI's live run against the separate investigation on cases
  people worked from approved text.
* Labels and the trust rule are the same; a run of version 3 while version 2 is live reads **Trial
  version, not published** until version 3 is published with the same text.
* Extra test T12: a publisher starts the trial version of a Published runbook; the Published entry
  and the trial entry are both offered before, neither after; the record is excluded.

**Records (either scope):** the known-limitation and ROADMAP lines of section 12 for F2 are replaced by
a What's new sentence ("Publishers can start a runbook's version in trial on a case when it has no
published version, if Settings allows it; that case is left out of the trial's figures.", without "when
it has no published version" under 14.2) and the setting's Help Center row in
`docs/intelligence/runbooks.md` and the configuration reference. The known limitations gain the two
rollback lines above.

**If the user answers no (the default):** Part 3 is not built; sections 0 to 13 stand as written.

Questions 2, 3 and 4 of the plan do not affect this package.

---

## 15. Risks

| Risk | Mitigation |
|---|---|
| A Demo display-only runbook leaks into matching or the suggestion | `everything()` and `matchable` unchanged; tests B7, B17, the Demo matching and Demo pipeline catalog tests |
| The picker reveals a sampled case | Version only; B10 compares sampled and unsampled answers |
| A never-published runbook is disclosed to analysts | Flag passed from the route; the automation row keeps the generic reason; B1b, B3b, B16 |
| Whole-document reads on every search keystroke | Published documents from the cached catalog; library reads only for never-published trials and only for publishers; B20 and the as-built timing |
| RBS rebases over the best slot and loses the In trial entries | Seams and invariants in 4.3; RBT tests stay green as RBS's gate |
| UIL's guard fails on RBT's files | Both files follow L1 to L12 (RBT-D13); V11 and the updated dialog test pin the loading states |
| Refetch loop from `attachedIds` | Ref, not a dependency; V9 |
| The library's trial chips change after the reader moved | B22 and the existing trial API tests |

---

## 16. Critique resolutions

1. Accepted. One pre-selection rule (RBT-D8): nothing with any run on the case, else Best match, else
   the fallback only when no suggestion is listed. RBT-D7 now keeps Best match on the case's top
   match only (today's grouping, made explicit), so a weaker runbook is never relabelled Best match;
   section 0, 2 (row 1), 5.4 step 7, 5.10, section 7 item 3, the Help Center text, the CHANGELOG and
   the What's new body say the same; 11.4 lists explicit fixtures; B14 renamed.
2. Accepted. `RuleEditor.tsx` line 575 becomes a glyph followed by words with `aria-busy` on the
   trigger (5.12, C10), which UIL's rule (a) sanctions and rule (b) no longer sees; RBT-D13 corrected;
   V11 added. `StartRunbookDialog.tsx` has no other `Loading` literal ("Asking the AI" stays).
3. Accepted. `RunbookCatalog.published_docs` keeps the cached published catalog's documents;
   `running_trials` reads the library only for runbooks without a Published version and only when
   `include_unpublished`; the attach path adds no library read (5.2, 5.3, 5.5, RBT-D6, section 10);
   B20 asserts zero `get` calls for an analyst with a 5 MiB runbook in trial; the as-built records
   the timing.
4. Accepted (Part 3). Trust is decided by `run_text_published` from the library, failing closed;
   `trial_version` is informational; the rollback text now says v0.2.0 predates trials and covers the
   run only; the two rollback limitations are stated; T11 added (14.1).
5. Accepted. `manual_catalog` is `async def`; `load_catalog` awaits it with no catch, so a wrong
   signature fails the Demo tests (5.3).
6. Accepted. `ended_on_read` calls `end_on_read` with the keywords only, as `_self_heal` does (5.2).
7. Accepted. RBT-D5 and the module docstring name both store repairs (the trial index hint and the
   library row); B13 is scoped to never calling `RunbookTrialStore.end` or `update_current`.
8. Accepted. `types-contract-pins.ts` is owned and pinned in Part 1 (4.1, 5.1, 13); Part 3 pins
   `RunbookRunTrialVersion` (14.1).
9. Accepted. RBT-D13 is in the 11.3 list; the test "says it is loading until the runbooks are listed"
   is named and asserts the status region by role and name, never `data-loading-delayed`.
10. Accepted. Correction row 2 now names `DemoStack.runbook_catalog` over `AppState._runbook_catalog`
    with the overlay, `demo_builtin_catalog` as its no-provider fallback; the Demo file gains
    `test_the_demo_pipeline_catalog_never_holds_the_demo_runbooks`.
11. Accepted. Search reads each value on its own with early exit (5.4 step 10, RBT-D10); B5 includes
    a needle spanning two rule ids. No precomputed cache: the scan covers the same lists the matcher
    already walks per call (section 10).
12. Accepted, second option. The case-scoped `run.attach_skipped` row keeps "The runbook is not
    published." (S4 now names that unchanged reason); only the rule editor, whose viewer already sees
    the library row, names the trial (C9); RBT-D11, 5.6, 5.9, section 6 (#9) and B16 updated.
13. Accepted. USAGE and api.md carry the visibility qualifier; the api.md attach row gains the `404`
    and `409` sentences; the What's new title is "Start runbook shows runbooks in trial" and its body
    names who sees the runbooks not published yet (section 12).
14. Accepted, reworded. C6 now matches C7's sentences and says what happens next: "Version {n} is in
    trial; once it is published, you can switch this run to it." (the run's **Switch to version
    {n}**).
15. Accepted. A navigating flag makes `onCloseAutoFocus` prevent its default, and focus goes to
    `#socMain` in the next frame, the `AppShell` pattern, because the router does not move focus by
    itself (5.11, section 9); V10 asserts focus is off the opener.
16. Accepted. One additive first-paint case for `runbooks/run` (section 10, 4.1, 11.4); RBT merges
    before UIL, so its case comes first and the orchestrator adds RBT to the PLAN 5.3 row.
17. Accepted. 4.3 lists every RBT-owned file RBS parts 2 and 4 edit, each with the invariant that
    must survive; the orchestrator adds the PLAN 5.3 rows.
18. Accepted with a correction. The premise is not quite right: the shadow writes a pending record
    before its separate investigation runs (`runbook_trial_shadow._write_pending`), so a sampled case
    normally has a record the start excludes. A narrower window remains (a decision whose record lands
    after the start's record scan); the start now writes `people_case_ids` before scanning, and the
    shadow's `_finish` re-reads the trial and excludes a listed case; T4b added (14.1).
19. Accepted. RBT-D15 and section 14 state the narrowing as a recommendation the orchestrator confirms
    with the user's answer; 14.2 specifies the wider yes (second entry, radio key, #4, guard, labels,
    T12).
20. Accepted, first option. One rule: the empty line shows whenever no startable entry is listed,
    above the In trial group, in both cases, with the reason stated (5.11); section 7 item 2 and V3
    updated.
21. Accepted. The custom-role row names `runbooks:read` and `cases:read`, and a row covers manage or
    publish without the read grants (`403` on candidates) (5.9).
22. Accepted. B6b (trial store raising: Published start `201` without the key, never-published start
    `409` with the old sentence, never `500`) and B6c (library `get` raising: `404`) added (11.1).

**For the orchestrator (cross-package):**

* Add RBT to the PLAN 5.3 row for `bundle-first-paint.test.ts`, first in merge order (RBT merges
  before UIL).
* Add PLAN 5.3 rows for `api/routes_runbook_trials.py`, `engine/demo_runbook_trial.py` and
  `models.py` (`RunbookCandidate`) as RBT then RBS part 2, and `lib/types-runbooks.ts` as RBT then
  RBS part 4, with the invariants of 4.3.
* PLAN 5.2 lists "the `first_specific` fix": RBT reads it as the pre-selection fix and keeps the best
  slot on the case's top match (RBT-D7). Confirm, or say so before Part 1 if the slot should move.
* Confirm the scope of a yes to question 1 (14.1 recommended, 14.2 otherwise).
* UIL's `RBT.json` allow file is not needed once RBT merges (RBT-D13).
