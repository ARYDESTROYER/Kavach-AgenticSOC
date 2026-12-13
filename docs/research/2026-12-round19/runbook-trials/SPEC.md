# Round 19 TRIAL: runbook trials, Move back to trial, trial telemetry and runbook Performance

Package TRIAL of Round 19, folding into the untagged 0.2.1 candidate (update id `0.2.1.2026-12-r19`). Binding inputs:
the orchestrator's DECISIONS (house rules, D2 to D8, D26), the trials discovery report and the completeness critique
(sections 1 to 3 binding, 4.3 TRIAL acceptance). Every code claim below was re-read on `claude/round19` at `c8cf92ca`;
"verified" means read in code, "decided here" means this spec chooses it and the builder needs no further decision.
Revised on 2026-12-13 after the independent critique (`SPEC-CRITIQUE.md`, TC-01 to TC-30); section 12 records how
each finding was resolved, and section 11.2 names the two deviations from the DECISIONS wording that need sign-off.

## 1. Goal and the operator's words

The operator asked (2026-12-12): "why no button to put to trial ? And why cant we move the runbook back from published
to trial ?" and "extreme telemetry on them so that users can see a lot of detail on its effectiveness etc. Trial
runbooks i am talking about." (runbooks in general too).

This package delivers: (1) a Start trial affordance always present for a publisher, with the reason when it cannot be
used, on operator runbooks, built-ins, library rows and in Demo mode (the chooser and dialog open, the submit is held
back); (2) **Move back to trial** (D2 to D5); (3) trial telemetry for trials.md 3.2 rows 1 to 25 (row 12 phase 1 only;
the per-arm reasoning summary of row 26 deferred, D6, but the structured per-case side-by-side shipped) in the Trial
view, a library **Trials** panel and one Agent effectiveness link row (D7); (4) a **Performance** view for every
runbook with a version that was ever published (D8), and Completed and Median to complete columns in the library.
Nothing here changes a case, a verdict or `decide()`; no new model call; no new KV namespace. Section 10 orders the
work (must, should, could).

## 2. What exists (verified)

| Fact | Where |
|---|---|
| Start trial renders only in the editor header, gated on `canPublish && !demo && !builtin && !retired && publishable && !dirty` | `webui/src/soc/runbooks/editor/RunbookEditor.tsx:1478`, `:1496-1518` |
| Ineligible reason line under the governance strip; Trial segment only with a current or earlier trial; editor opens on Steps (`view` is editor state) | `RunbookEditor.tsx:1817-1822`, `:577`, `:1843`, `:334` |
| Detail sends `trial_eligibility` only with a working version and no running trial, to a publisher | `backend/app/api/routes_runbooks.py:534-539`; `backend/app/api/routes_runbook_trials.py:214-227` |
| Eligibility order and sentences; `prompt_chars` and `validate_runbook` take the version number | `backend/app/engine/runbook_trial.py:84-118`, `:156-192`; `backend/app/engine/runbook_model.py:672-679` |
| Start route: library write (`t_submit`) first, then `runbook_trials.start` | `routes_runbook_trials.py:600-700` (write at `:668-681`) |
| `store.start` writes the trial document, then the index; the sampler finds trials only through the index (`active_trials`) | `backend/app/stores/runbook_trials.py:399-419`, `:381-397`; `backend/app/engine/runbook_trial_shadow.py:741` |
| `end_on_read` ends a trial whose text is live as `published`, else `version_changed` | `runbook_trial.py:536-558` |
| No `published` to `in_review` transition; `t_restore_version` makes a new draft; no check against the live text | `backend/app/engine/runbook_catalog.py:1098-1147` |
| `t_save_draft` replaces a working version's document in place; `t_retire` needs a live version | `runbook_catalog.py:951-973`, `:1098-1104` |
| Discard is refused while a trial runs; its result summary is fixed text | `routes_runbooks.py:1186-1236` |
| Retire ends a running trial as `retired` | `routes_runbooks.py:1423-1457` |
| `StoredRunbook.live` is the newest `published` version; a built-in stops matching only while a live copy replaces it | `backend/app/stores/runbook_library.py:235-261`; `runbook_catalog.py:513-522` |
| Runs are pinned to a version; "newer version" offered whenever the live number is higher | `backend/app/engine/runbook_runs.py:1414-1417` |
| Governance strip prints "Live version: none yet" with no live version | `webui/src/soc/runbooks/editor/GovernanceStrip.tsx:265` |
| Record, counters, meta, view models; `extra="ignore"` on stored models | `backend/app/models.py:6367-6497`, `:6685-6798` |
| `build_view` copies the stored meta, counters included, into `RunbookTrialMetaView` for every reader | `routes_runbook_trials.py:371`; `models.py:6685-6699` |
| `discordance().waiting` counts exactly the blinded disagreements; Round 17 `per_rule` and `incumbents` rows count blinded records; `blind()` hides verdict, action, status and cost | `backend/app/engine/runbook_trial_stats.py:330-351`, `:450-483`, `:581-619` |
| Per-record `lookups` exist only when the normal path did not close the case | `runbook_trial_shadow.py:1064-1067` |
| Records route: labels for the page only, offset cursor | `routes_runbook_trials.py:467-528` |
| Store: keys `index`, `trial:<id>`, `rec:<trial_id>:<page>`, `day:<slot>`; 250 records and 512 KiB a page, 8 pages; 120-day ring; TrialDoc 64 KiB with 20 ended trials trimmed oldest first; `_set_index` writes `active` only | `stores/runbook_trials.py:54-75`, `:132-144`, `:348-379` |
| Day docs record population, sampled, skipped by reason, shadows, identical, cap_reached per trial; no route exposes them | `runbook_trial_shadow.py:874-892` |
| The trials' spend cap counts the UTC day; the case caps and the record `day` use the operator day | `backend/app/config.py:1431-1432`; `backend/app/engine/budget.py:141-147` |
| `UsageDoc` has `case_id`, `role`, `surface` and no `run_id`; `AuditDoc` has `run_id`; the snapshot already carries `source_surface` | `models.py:2571-2600`, `:2487`; `runbook_trial_shadow.py:98-131` |
| `records_for_case` on the usage store and the audit log (newest 500) | `backend/app/stores/usage.py:101-117`; `backend/app/audit/audit_log.py:160` |
| `metrics.percentile` is linear interpolation between closest ranks, but `engine/metrics.py` imports `case_manager` | `backend/app/engine/metrics.py:49`, `:81-97` |
| Runbook metrics compute per runbook, phase, step and cohorts; the Console shows none of `per_phase`, `per_step`, `cohorts`, `abandoned`, nor `per_runbook.completed` and median | `runbook_catalog.py:1563-1744`; `models.py:6097-6105`; `webui/src/soc/pages/Runbooks.tsx:654-770` |
| Router: `runbooks` deep-link keys are `{ id }` only; an unknown key drops the whole query; `pageHash` writes validated keys only; in-memory opts the hash never carries survive a same-page navigation | `webui/src/soc/router.tsx:181`, `:353-371`, `:259-290`, `:454-480` |
| Demo trial records are stamped at case creation plus 3 minutes; Demo runbooks reach the library through `DemoRunbookLibraryView` | `backend/app/engine/demo_runbook_trial.py:294-296`; `backend/app/state.py:980-1022` |
| Record size: typical about 1,283 B; worst case with this spec's fields measured in 4.9 | measured offline with the store's `_canonical` |

## 3. User flows

- **F1 Trial a change.** On a Published runbook with no draft, a publisher picks **Trial a change**: Trial an edit
  (edit, save a draft, start its trial), Move back to trial, or Trial an earlier version (History).
- **F2 Move back to trial.** The publisher chooses what new cases get meanwhile (the previous version or no version),
  sees the open runs that stay on the live version and the estimate, gives a reason and confirms; the live text
  becomes the next version number, in trial, and the editor opens on the Trial view.
- **F3 Start a trial** of a draft or a version in review as today, with days and cost estimates, refused when the text
  equals the live version's (D5).
- **F4 Read a trial**: the Trial view opens by default for a runbook in trial, with six sub-views, every figure
  explained; **F5** a matrix cell or breakdown row filters the Cases sub-view without revealing an open case (4.7), and
  a row opens the case's two investigations side by side.
- **F6 Compare all trials** in the library's **Trials** panel; **F7** act from a library row menu.
- **F8 Performance** of any runbook with a version that was ever published, built-ins included; the library compares
  runbooks by runs completed and median time to complete.

## 4. Backend contracts

### 4.1 Routes

All under `/api`, auto-discovered routers. "R" = `runbooks:read`, "C" = `cases:read`, "P" = `runbooks:publish`, "$" =
a cost field. Every case-derived read answers `409 runbook_scope_unsupported` "Trial figures are hidden while row-level
data scope is on." (Performance: "Runbook figures are hidden while row-level data scope is on.") while row-level scope
applies, and `404 runbook_not_found` when the viewer may not see the runbook (existing `_viewer_and_record`). Reads are
unaudited; cached per viewer 60 s and dropped by every trial write (`invalidate_trial_views`).

**Cost fields** are sent only with `cost:view`; otherwise each is `None` and the response says `cost_withheld: true`.
The complete list: `GET .../trial`: `spend_usd`, both arms' `median_cost_usd` (today), `trial.counters.spend_usd`,
`trial.counters.models[*].cost_usd`, `trial.counters.roles[*].cost_usd` (through `RunbookTrialCountersView`, 4.2);
`/trial/telemetry`: `spend.spend_usd`, `spend.per_paired_usd`, `spend.projected_to_target_usd`,
`spend.by_model[*].cost_usd`, `spend.by_role[*].cost_usd`, `limits.trials_spent_today_usd`, `limits.daily_spend_usd`,
and the `cost_usd` entry of `distributions` is left out entirely; `/trial/records`: each arm's `cost_usd`;
`/trial/preview`: `daily_spend_usd` (today), `median_case_cost_usd`, `estimated_cost_usd`; `/runbook-trials`: each
item's `spend_usd`. Performance carries no cost. A test walks every response of this package as a viewer without
`cost:view` (7).

| Method and path | File | Perm | Status |
|---|---|---|---|
| `GET /runbooks/{id}` | `routes_runbooks.py` | R | changed: `return_to_trial`, version list fields |
| `DELETE /runbooks/{id}/draft` | `routes_runbooks.py` | manage | changed: the retire-on-discard rule and its summary (4.5) |
| `POST /runbooks/{id}/trial` | `routes_runbook_trials.py` | P | changed: `same_as_live` refusal |
| `GET /runbooks/{id}/trial` | `routes_runbook_trials.py` | R, C | changed: `progress`, meta fields, counters view, Round 17 breakdown rows (4.7) |
| `GET /runbooks/{id}/trial/telemetry` | `routes_runbook_trials.py` | R, C | new |
| `GET /runbooks/{id}/trial/records` | `routes_runbook_trials.py` | R, C | changed: filters, more record fields, keyset cursor v2 |
| `GET /runbooks/{id}/trial/preview` | `routes_runbook_trials.py` | R, C | changed: `mode`, estimates |
| `POST /runbooks/{id}/return-to-trial` | `routes_runbook_trials.py` | P | new |
| `GET /runbook-trials` | `routes_runbook_trials.py` | R, C | new (distinct prefix, so no reserved runbook id is needed) |
| `GET /runbooks/{id}/performance` | `routes_runbooks.py` | R, C | new |
| `POST /runbooks/{id}/publish` | `routes_runbooks.py` | P | changed: the ended trial stores its final reading |

**`GET /runbooks/{id}/trial/telemetry?trial_id=`** (`trial_id` optional, max 32; default the current, else the newest
ended). Response `RunbookTrialTelemetry` (4.2). `503 runbook_trial_unavailable` "The trial could not be read right
now. Try again." when records, cases or the review ledger cannot be read (labels must be complete, as the view). No
trial: `200` with `trial_id: ""` and empty sections.

**`GET /runbooks/{id}/trial/records`** adds query parameters (each optional and at most once; an unknown value answers
`422 runbook_invalid`). Attribute filters: `rule` (exact, max 256), `day` (`YYYY-MM-DD`), `incumbent`
(`none|earlier_version|other_runbook`), `severity` (max 16), `source_id` (max 64), `entity_kind` (max 32), `tier` (0
to 3), `people`, `excluded` (`true|false` or an exclusion reason). `people` is `false_positive`, `true_positive`,
`waiting` (no classification and a label can still arrive: exactly `stats.blinded(label)`) or `unlabelled` (no
classification and none can arrive); it never depends on either arm. Answer filters: `disagreement` (`true|false`),
`normal_action` and `trial_action` (`close|escalate|person`), `verdict_cell` (`<normal>:<trial>` over
`FALSE_POSITIVE|TRUE_POSITIVE|NEEDS_HUMAN|none`); they consider unblinded records only. `sort`: `newest` (default),
`oldest`, `rule`, `case`; never an arm's answer. The response adds `filtered_total` (records matching every filter)
and `hidden_by_blinding`: when at least one answer filter is set, the number of blinded records that match the
attribute filters, a count independent of every answer filter's value; with no answer filter, `0`. A request with any
filter reads the labels of every record of the trial in one bulk read (the view's `_labels`); an unfiltered request
reads the page's labels only, as today. Cursor version 2 is a keyset, `{"v": 2, "t", "sub", "d", "f", "after"}`, with
`f` = `sha256(canonical filter and sort query)[:16]` and `after` the `record_id` of the page's last row. Every sort is
over immutable record fields with `record_id` as the last key (newest: `sampled_at`, `record_id` descending; oldest:
ascending; rule: `rule`, then newest; case: `case_number` or else `case_id`, then newest), so the next page starts
strictly after the last row in the full order: no row repeats, and a record whose label changes between two pages is
shown or skipped by its position (limitation 13). A version 1 cursor, one whose `f` differs, or one whose `after`
record is not in the trial answers `400 runbook_trial_cursor_invalid` "That cursor is not one this server issued.".

**`GET /runbooks/{id}/trial/preview?mode=start|return&meanwhile=previous|none`** (`mode` default `start`).
`mode=return` evaluates the live version as if moved back (404 when the viewer cannot see unpublished versions, as
today); it works in Demo mode (a read). Adds `estimated_days`, `estimated_paired_per_day`, `median_case_cost_usd` ($),
`estimated_cost_usd` ($) and, for `mode=return`, `meanwhile_options: list[RunbookReturnMeanwhileOption]` and
`live_version`, `open_runs_on_live`. Eligibility under `mode=return` is the return eligibility (4.4).

**`POST /runbooks/{id}/return-to-trial`**, body `RunbookReturnToTrialBody`, answers `200 RunbookDetail` (trial set,
`trial_eligibility` and `return_to_trial` null). Pre-checks in this order; each refusal writes no audit row:

| # | Check | Answer |
|---|---|---|
| 1 | Demo mode | `409 runbook_demo_readonly` (existing sentence) |
| 2 | Built-in id | `422 runbook_trial_ineligible`, `reason: builtin` |
| 3 | Reason blank after strip | `422 runbook_invalid` "Give a reason for moving this version back to trial." |
| 4 | No stored runbook | `404 runbook_not_found` |
| 5 | `expected_revision` stale | `409 runbook_conflict` with `latest` (existing helper) |
| 6 | No live version, or `version` is not the live number | `409 runbook_state` "Only the live version can be moved back to trial." |
| 7 | `content_hash` differs from the live hash | `409 runbook_conflict` "This version changed after you reviewed it. Reload it and review it again." |
| 8 | A draft or a version in review exists | `409 runbook_state` "This runbook has a draft or a version in review. Discard it, or publish it, before moving the live version back to trial." |
| 9 | A trial is running (after the self-healing end) | `409 runbook_trial_state` "This runbook already has a trial running." |
| 10 | `meanwhile: previous` and no earlier published version | `409 runbook_state` "There is no earlier published version to make live. Choose No version meanwhile." |
| 11 | `meanwhile: previous` and that version fails `publishable_issues` | `422 runbook_invalid` with `issues` "Version {k} has problems to fix, so it cannot be made live again. Choose No version meanwhile." |
| 12 | Return eligibility of the live text fails (4.4, includes `same_as_live` for `previous`) | `422 runbook_trial_ineligible` with `reason`, `message` |
| 13 | Active trials reached `max_active_trials` | `409 runbook_trial_limit` (existing sentence) |
| 14 | Trial store unreadable | `503 runbook_trial_unavailable` "The trial store could not be read right now." |

No distinct approver and no fresh sign-in (D3). The write, its race answers and its compensation are in 4.5.

**`GET /runbook-trials`** answers `RunbookTrialsOverview`: every running trial and every trial ended in the last 90
days, newest first (running first), at most 25 ended. A viewer without `runbooks:manage` or `runbooks:publish` sees
only trials of runbooks with a public version (existing `trial_routes_visible`). Source: the store index (`active`)
plus its new `recent` hint (4.9); each item is read from its runbook's trial document. No figure is recomputed here:
readings are the stored `last_reading`, `last_paired` and `reading_at`. When the index document has no `recent` key (a
store written before this round, or rewritten by an older build), the route backfills it once: it reads the trial
documents of the library's operator runbooks (`list_rows`, at most `MAX_OPERATOR_RUNBOOKS` = 200, eight reads at a
time), collects the trials ended in the last 90 days, and stores them in `recent` with one compare-and-set (best
effort: on failure it serves the computed list and tries again on its next uncached read). Built-ins never hold a
trial (`builtin` refusal), so none is read. `503 runbook_trial_unavailable` when the index cannot be read.

**`GET /runbooks/{id}/performance?window=now-30d`** (window grammar of `/runbooks/metrics`,
`engine/time_windows.resolve_window` in `SlaPolicy.timezone`; `400 runbook_window_invalid` with the existing
sentence). Served for built-ins and for any operator runbook with at least one version whose `published_at` is set
(live, retired or superseded), so a runbook moved back to trial with No version meanwhile keeps its record; a runbook
never published answers `404 runbook_not_found`. Visibility follows `_viewer_and_record` (limitation 7). Response
`RunbookPerformance` (4.10). `503 runbook_store_unavailable` when the ledger or the cases cannot be read.

### 4.2 Models (all in `backend/app/models.py`, next to the named class; each block contiguous)

Literal additions, in place:
- `RunbookTrialIneligibleReason` (`:5838`): add `"same_as_live"`, `"has_working_version"`, `"trial_running"`,
  `"not_published"`.
- New `RunbookTrialOrigin = Literal["start", "returned"]` and `RunbookReturnMeanwhile = Literal["previous", "none"]`
  after `RunbookTrialReading` (`:5835`).

Changed classes (fields added after the last existing field unless stated):
- `RunbookTrialSummary`: `target_pairs: int | None = None`, `min_days: int | None = None`, `origin: RunbookTrialOrigin
  = "start"`, `reading_at: str | None = None`. Hidden like `paired` for a viewer without `cases:read`.
- `RunbookVersionDoc`, after `retired_at`: `withdrawn_by: str | None = None`, `withdrawn_at: str | None = None`,
  `withdrawn_reason: str | None = Field(default=None, max_length=RUNBOOK_TRIAL_NOTE_MAX_CHARS)`, `reinstated_by: str |
  None = None`, `reinstated_at: str | None = None`, `copied_from: int | None = None`. `RunbookVersionListItem`: the same.
- `RunbookDetail`, after `trial_eligibility`: `return_to_trial: RunbookTrialEligibility | None = None`.
- `RunbookTrialCounters`, after `cap_days`: `spend_usd: float = 0.0`, `lookup_steps: dict[str, dict[str, int]] = {}`,
  `models: dict[str, RunbookTrialSpendCell] = {}`, `roles: dict[str, RunbookTrialSpendCell] = {}`
  (`RunbookTrialSpendCell` just above `RunbookTrialCounters`: `calls: int = 0`, `tokens: int = 0`, `cost_usd: float =
  0.0`, `extra="ignore"`).
- `RunbookTrialMeta`, after `last_paired`: `reading_at: str | None = None`, `origin: RunbookTrialOrigin = "start"`,
  `returned_from_version: int | None = None`, `meanwhile: RunbookReturnMeanwhile | None = None`, `restored_version:
  int | None = None`, `published_from_trial: str | None = None` (the trial vN was published from, for the banner
  link); after `notified_missed_threat`: `notified_reading: RunbookTrialReading | None = None`.
- `RunbookTrialMetaView`: the same six fields (not `notified_reading`), and `counters` becomes
  `RunbookTrialCountersView`. New, just above it: `RunbookTrialSpendCellView` (`calls`, `tokens`, `cost_usd: float |
  None`) and `RunbookTrialCountersView(RunbookTrialCounters)` with `spend_usd: float | None` and `models`, `roles` as
  `dict[str, RunbookTrialSpendCellView]`. `build_view` nulls every cost of the counters when `include_cost` is false
  (one helper, `withhold_counter_costs`, also used by the telemetry).
- `RunbookTrialLiveArm`, after `consultation_path`: `calls: int | None = None`, `tokens: int | None = None`, `tools:
  dict[str, int] | None = None`. `RunbookTrialShadowArm`, after `retrieval_observation_status`: `tools: dict[str, int]
  | None = None`. Tool steps are not stored: an arm's tool steps are the sum of its `tools` (every tool call is counted
  into one of the four keys).
- `RunbookTrialRecord`, after `tier`: `severity: str | None = None`, `source_id: str | None = None`, `entity_kind: str |
  None = None`.
- `RunbookTrialRuleRow` and `RunbookTrialIncumbentRow`: `blinded: int = 0`; their `discordant` (and the incumbent
  row's `waiting`, now always 0 and kept for one release) follow the unblinded rule of 4.7.
- `RunbookTrialRecordArmView`, after `cost_usd`: `confidence: float | None = None`, `risk_score: float | None = None`,
  `seconds: float | None = None`, `calls: int | None = None`, `tokens: int | None = None`, `tool_steps: int | None =
  None`, `tools: dict[str, int] | None = None` (all `None` while `hidden`; `cost_usd` only with `cost:view`).
- `RunbookTrialRecordView`, after `exclusion_reason`: `day: str = ""`, `tier: int | None = None`, `severity: str |
  None = None`, `source_id: str | None = None`, `source_label: str | None = None` (the source's display name, only for a
  viewer with `sources:read`, else `None`), `entity_kind: str | None = None`, `lookups: RunbookTrialLookupCounts | None
  = None` (`None` while blinded: a dry run happens only when the normal path did not close the case).
- `RunbookTrialView`, after `spend_usd`: `progress: RunbookTrialProgress | None = None`.
- `RunbookTrialRecordsPage`: `filtered_total: int = 0`, `hidden_by_blinding: int = 0`.
- `RunbookTrialPreview`: `estimated_paired_per_day: float | None = None`, `estimated_days: int | None = None`,
  `median_case_cost_usd: float | None = None`, `estimated_cost_usd: float | None = None`, `live_version: int | None =
  None`, `open_runs_on_live: int | None = None`, `meanwhile_options: list[RunbookReturnMeanwhileOption] = []`.

New classes, placed after `RunbookTrialRecordsPage` (`:6792`) in this order:
- `RunbookReturnMeanwhileOption`: `meanwhile: RunbookReturnMeanwhile`, `available: bool`, `version: int | None`,
  `published_at: str | None`, `published_by: str | None`, `over_guidance_budget: bool = False`, `invalid: bool =
  False`, `same_as_live: bool = False`, `builtin_matches_again: str | None` (built-in id), `builtin_title: str = ""`,
  `message: str = ""` (the option's sentence, 5.4).
- `RunbookTrialProgress`: `paired`, `target_pairs`, `days_running`, `min_days`, `max_days`, `classified`,
  `classified_needed` (10 before the target, 0 from it), `discordant`, `disagreement_rate: RunbookTrialShare`,
  `paired_last_7_days: int`, `window_days: int`, `per_day: float | None`, `remaining_pairs: int`,
  `projected_target_day: str | None`, `projection: Literal["ended", "sampling_stopped", "reached", "no_recent_pairs",
  "after_max_days", "on_track"]`, `sampling_stopped_reason: Literal["record_bound", "max_days"] | None`,
  `projected_paired_at_end: int | None`, `min_days_day: str`, `sampling_ends_day: str`, `smallest_one_sided: int`,
  `needed_c_for_ahead: int | None`, `needed_b_for_behind: int | None`, `alpha: float`, `interim: bool`.
- `RunbookTrialFunnelStep`: `key: str`, `count: int`, `of: int | None`, `reasons: dict[str, int] = {}`.
- `RunbookTrialOutcomeArm`: `arm: Literal["normal","trial"]`, `classified`, `false_positive`, `threat`,
  `closed_false_positive`, `not_closed_false_positive`, `closed_threat`, `not_closed_threat` (ints), `right_calls`,
  `agreed`, `missed_threat_rate`, `extra_work_rate` (`RunbookTrialShare`).
- `RunbookTrialMatrixCell`: `normal: str`, `trial: str`, `count: int`.
- `RunbookTrialPairedDifference`: `classified`, `b`, `c`, `difference` (`c - b`).
- `RunbookTrialBin`: `low: float`, `high: float | None` (None: open end), `normal: int`, `trial: int`.
- `RunbookTrialDistribution`: `metric: Literal["seconds","cost_usd","confidence","risk_score","calls",
  "tokens","tool_steps","resolve_seconds"]`, `n_normal`, `n_trial`, `missing_normal`, `missing_trial`, `p50_normal`,
  `p90_normal`, `p50_trial`, `p90_trial` (`float | None`), `bins: list[RunbookTrialBin]`.
- `RunbookTrialCalibrationBin`: `low`, `high`, `normal_classified`, `trial_classified`, `normal_right:
  RunbookTrialShare`, `trial_right: RunbookTrialShare`.
- `RunbookTrialToolRow`: `tool: str`, `normal_cases: RunbookTrialShare | None`, `trial_cases: RunbookTrialShare`,
  `normal_calls: int | None`, `trial_calls: int`.
- `RunbookTrialStepUse`: `step_id`, `title` (plain), `lookup_tool: str`, `investigator_tool: str | None`, `used:
  RunbookTrialShare | None`.
- `RunbookTrialLookupStepRow`: `step_id`, `title`, `ok`, `empty`, `partial`, `error`, `not_applicable`.
- `RunbookTrialBreakdownRow`: `key: str`, `label: str` (plain; a source's display name only for `sources:read`),
  `paired: int`, `blinded: int`, and the answer fields over unblinded paired only: `shown`, `discordant`,
  `trial_right`, `normal_right`, `unlabelled`, `normal_close`, `trial_close` (ints).
- `RunbookTrialDayPoint`: `day: str`, `in_ring: bool`, `population`, `sampled`, `shadows`, `identical` (`int | None`,
  `None` when not `in_ring`), `skipped: dict[str,int] | None`, `cap_reached: bool | None`, `recorded: int`, `paired:
  int`, `excluded: int`, `blinded: int` (paired records of that day still hidden), `discordant: int` (unblinded only),
  `reading: RunbookTrialReading | None`, `reading_paired: int | None`, `b: int | None`, `c: int | None`. No spend
  (4.7).
- `RunbookTrialSpend`: `spend_usd`, `per_paired_usd`, `projected_to_target_usd` (`float | None`), `by_model:
  list[RunbookTrialSpendRow]`, `by_role: list[RunbookTrialSpendRow]` (`RunbookTrialSpendRow`: `name`, `calls`,
  `tokens`, `cost_usd: float | None`).
- `RunbookTrialLimits`: `trials_spent_today_usd: float | None` (all trials, since 00:00 UTC), `daily_spend_usd: float |
  None`, `budget_headroom: float`, `max_cases_per_day: int`, `max_shadow_runs_per_day: int`, `cap_days: int`, `skips:
  dict[str, int]`.
- `RunbookTrialReviews`: `requested`, `pending`, `completed`, `expired`, `classifications: dict[str,int]`
  (`false_positive`, `true_positive`, `benign`, `unsure`), `trial_right`, `normal_right` (of completed).
- `RunbookTrialTelemetry`: `runbook_id`, `trial_id`, `version: int | None`, `generated_at`, `cost_withheld`, `paired`,
  `blinded` (paired records hidden now), `funnel: list[RunbookTrialFunnelStep]`, `normal_outcomes`, `trial_outcomes`,
  `paired_difference`, `verdict_decision: dict[str, int]` (keys `same_verdict_same_decision`,
  `same_verdict_different_decision`, `different_verdict_same_decision`, `different_verdict_different_decision`, over
  unblinded paired), `verdict_decision_hidden: int`, `action_matrix`, `verdict_matrix`
  (`list[RunbookTrialMatrixCell]`), `matrix_n`, `matrix_hidden`, `distributions`, `calibration`, `risk_differs: int`,
  `tools: list[RunbookTrialToolRow]`, `step_use`, `lookups`, `breakdowns: dict[str, list[RunbookTrialBreakdownRow]]`
  (keys `rule`, `severity`, `source`, `entity_kind`, `tier`, `incumbent`), `rules_total: int`, `rules_truncated: bool`,
  `days: list[RunbookTrialDayPoint]`, `days_truncated: bool`, `spend: RunbookTrialSpend`, `limits: RunbookTrialLimits`,
  `reviews: RunbookTrialReviews`, `people_resolve: RunbookTrialDistribution | None`, `test: RunbookTrialTest | None`.
- `RunbookTrialListItem` and `RunbookTrialsOverview` (for `GET /runbook-trials`): item fields `runbook_id`, `title`,
  `origin` (runbook origin), `trial_id`, `version`, `trial_origin`, `phase`, `started_at`, `started_by`, `ended_at`,
  `ended_by`, `end_reason`, `reading`, `paired`, `reading_at`, `target_pairs`, `min_days`, `days_running`, `spend_usd`
  ($), `live_version`; overview fields `trials`, `running: int`, `max_active_trials: int`, `cost_withheld`,
  `generated_at`.

New request body after `RunbookTrialStopBody` (`:6900`): `RunbookReturnToTrialBody(_RunbookRequest)`:
`expected_revision: int = Field(ge=0)`, `version: int = Field(ge=1)`, `content_hash: str =
Field(pattern=RUNBOOK_CONTENT_HASH_PATTERN)`, `meanwhile: RunbookReturnMeanwhile = "previous"`, `reason: str =
Field(min_length=1, max_length=RUNBOOK_TRIAL_NOTE_MAX_CHARS)`, `target_pairs` and `min_days` as in
`RunbookTrialStartBody`.

Performance models after `RunbookMetrics` (`:6171`): `RunbookPerformanceVersionRow` (`version`, `started`,
`completed`, `abandoned`, `active`, `median_minutes`, `p90_minutes`, `guided_cases`, `auto_closed`, `escalated`,
`left_for_person`), `RunbookPerformancePhaseRow` (`phase`, `median_minutes`, `runs`), `RunbookPerformanceStepRow`
(`step_id`, `title`, `phase`, `position`, `median_minutes`, `done`, `skipped`), `RunbookPerformanceGuided` (`cases`,
`verdicts: dict[str,int]`, `auto_closed`, `escalated`, `left_for_person`, `classified`, `people_false_positive`,
`people_threat`, `agreed: RunbookTrialShare`, `auto_closed_threats`, `mttr_p50_minutes`, `mttr_cases`),
`RunbookPerformance` (`runbook_id`, `window_label`, `partial`, `generated_at`, `runs: RunbookPerformanceVersionRow`
totals with `version: 0`, `by_version`, `attached_by: dict[str,int]`, `phases`, `steps`, `guided`, `cohorts:
RunbookMetricsCohorts`).

Config: none. No field of `Preferences` changes, so no repair rule and no Settings field is added.

### 4.3 Constants (in the owned engine modules, never `constants.py`)

`engine/runbook_trial.py`: `TRIAL_TOOL_KINDS = ("es_query", "enrich", "rag_retrieve")`, `TRIAL_TOOL_OTHER = "other"`,
`TRIAL_LOOKUP_STEPS_MAX = 12`, `TRIAL_SPEND_NAMES_MAX = 8` (models; the rest under `other`),
`TRIAL_SPEND_NAME_MAX_CHARS = 64`, `TRIAL_RECENT_DAYS = 90`, `TRIAL_RECENT_MAX = 25`, `TRIAL_RECENT_INDEX_MAX = 50`,
the record clamps applied at write (`TRIAL_COUNT_MAX = 9_999` for calls and each tool count, `TRIAL_TOKENS_MAX =
99_999_999`, `TRIAL_CASE_NUMBER_MAX_CHARS = 48`, `TRIAL_STATUS_MAX_CHARS = 24`, `TRIAL_PATH_MAX_CHARS = 32` for both
arms' `consultation_path`, `TRIAL_SEVERITY_MAX_CHARS = 16`, `TRIAL_SOURCE_ID_MAX_CHARS = 64`,
`TRIAL_ENTITY_KIND_MAX_CHARS = 32`), `TRIAL_NOT_STARTED_CODE = "runbook_trial_not_started"`,
`TRIAL_NOT_INDEXED_NOTE = "The trial could not be added to the running trials, so it was stopped before it sampled a
case."`, `LOOKUP_TO_INVESTIGATOR_TOOL = {"log_search": "es_query", "log_stats": "es_query", "enrich": "enrich"}` (others
map to `None`), and the four new `INELIGIBLE_MESSAGES`:

| Reason | Sentence |
|---|---|
| `same_as_live` | "This version's text is the live version's, so both investigations would get the same guidance." |
| `has_working_version` | "This runbook has a draft or a version in review. Discard it, or publish it, before moving the live version back to trial." |
| `trial_running` | "A trial is already running on this runbook. Stop it first." |
| `not_published` | "Only a published version can be moved back to trial." |

`engine/runbook_trial_stats.py`: `TRIAL_DAY_POINTS_MAX = 90`, `TRIAL_RULE_ROWS_MAX = 500`, `TRIAL_PROJECTION_DAYS = 7`,
`TRIAL_RISK_DIFF = 0.5`, `NEEDED_SEARCH_MAX = 2_000`, `P50_MIN_N = 3` and `P90_MIN_N = 10` (a percentile is `None`
below them), and the bin edges (lower bound inclusive, upper exclusive, last bin open):

| Metric | Edges |
|---|---|
| seconds | 0, 30, 60, 120, 300 |
| cost_usd | 0, 0.01, 0.05, 0.10, 0.50 |
| confidence | 0, 0.5, 0.6, 0.7, 0.8, 0.9 (last bin 0.9 to 1.0 inclusive) |
| risk_score | 0, 20, 40, 60, 80 (last bin 80 to 100 inclusive) |
| calls | 0, 2, 4, 8, 16 |
| tokens | 0, 2,000, 5,000, 10,000, 20,000 |
| tool_steps | 0, 1, 3, 6, 10 |
| resolve_seconds (people) | 0, 900, 3,600, 14,400, 86,400 |

### 4.4 Eligibility

- `trial_eligibility` gains keyword arguments `content_hash: str | None = None` and `live_hash: str | None = None`.
  After the state check (`:183`) and before `pre_verdict_blocker`: when both are set and equal, reason `same_as_live`.
  `start_trial`, `eligibility_for` and the preview pass the working version's stored hash and the live version's
  stored hash (none when no live version).
- New `return_eligibility(doc, *, prefs, active_trial: bool, meanwhile_hash: str | None)` in `runbook_trial.py`:
  built-in, `builtin`; no live version, `not_published`; a working version, `has_working_version`; `active_trial`,
  `trial_running`; else `trial_eligibility(live.definition, version=doc.next_version_number(), state="in_review",
  content_hash=stored_hash(live), live_hash=meanwhile_hash, ...)`. The version passed is the trial version's number
  (N+1), because `prompt_chars` and `validate_runbook` render the version label.
- `RunbookDetail.return_to_trial` is set for a viewer with `runbooks:publish` on an operator runbook with a live
  version, computed with `meanwhile_hash=None` (the meanwhile choice is checked by the preview and the POST).
  `trial_eligibility` stays as today (now with `same_as_live`).

### 4.5 Move back to trial: transitions, write order and compensation

The live version is never edited in place (deviation D-a, 11.2, for sign-off). Published versions never change
(`t_save_draft` replaces a working version's document in place, `runbook_catalog.py:951-973`, and "published history
is never deleted", `docs/intelligence/runbooks.md:286`), so the live text is copied to the next version number, which
goes into review and trial. The operator still sees "the runbook moved back to trial"; History shows both versions
(5.5), and runs on vN are never offered the identical copy (below).

Pure transitions in `engine/runbook_catalog.py` (beside `t_restore_version`):
- `previous_published(doc, number) -> RunbookVersionDoc | None`: the highest-numbered version below `number` in state
  `superseded` whose `published_at` is set.
- `t_return_to_trial(doc, number, *, meanwhile, reason, actor, now) -> doc`: requires `doc.live.version == number` and
  no working version (else `state_error` with the sentences of 4.1 rows 6 and 8). Version N gets `state: superseded`,
  `superseded_at: now`, `withdrawn_by/at/reason`. A new version N+1 = `new_version(vN.definition, number=next,
  state="in_review", author=vN.author, now=now)` with `submitted_by=actor`, `submitted_at=now`, `copied_from=N`,
  `review_notes=[]`; its hash equals vN's. With `previous`: version K = `previous_published(doc, N)` is re-validated
  with `publishable_issues` (failure: `issues_error`) and gets `state: published`, `reinstated_by/at`. The writers of
  N+1 are `version_editors(doc, N)` (`with_editors`), so the later re-publish keeps the distinct-approver rule against
  the text's writers (D3); the withdrawer is not added. Review dates are not changed.
- `t_undo_return_to_trial(doc, *, copied, number, restored, actor, now) -> doc`: requires version `copied` in review
  with `copied_from == number`; removes it; version `number` back to `published` with the withdrawn fields cleared;
  `restored` (if any) back to `superseded` with the reinstated fields cleared; `with_editors(doc, copied, ())`.

The route (`return_to_trial` in `routes_runbook_trials.py`), after the 4.1 pre-checks:

1. Plan: `planned = t_return_to_trial(copy)`; `meta = RunbookTrialMeta(trial_id=new_trial_id(), version=N+1,
   content_hash=stored_hash(vN), origin="returned", returned_from_version=N, meanwhile, restored_version=K|None,
   published_from_trial=<the newest history trial with end_reason published and version N, else None>,
   settings=settings_snapshot(config, target_pairs, min_days), started_*)`.
2. `audited_write(sink="control", action="runbook.returned_to_trial", failure="runbook.return_to_trial_failed", ...)`
   whose `write()` does, in order (D4, library first):
   - (a) `state.runbook_library.update(id, t_return_to_trial, expected_revision=record.revision)`. A stale revision
     answers `409 runbook_conflict` with `latest` through the existing `_raise` (nothing else is written).
   - (b) `state.runbook_trials.start(meta, max_active=...)`.
   - (c) When (b) raises, the route re-reads the trial document (`load_trial_doc`) before deciding, because `start`
     writes the trial document before the index and either write can fail after it landed:

     | Re-read finds | Then | Outcome |
     |---|---|---|
     | `current.trial_id == meta.trial_id` | new `store.ensure_indexed(runbook_id, trial_id)` (adds the index entry while that trial is current and not ended) | succeeds: the start succeeded, `200` as step 4 |
     | the same, and `ensure_indexed` fails | `store.end(runbook_id, RT.ended(meta, reason="stopped", by=actor, at=now, note=TRIAL_NOT_INDEXED_NOTE))`, then compensate (only the trial-document write of `end` matters; the entry is already absent from the index) | `trial: "not_started"`; when `end` fails and the revert lands, the copy self-heals as `version_changed` (`not_started`); when both fail, `trial: "unknown"` |
     | no current trial with that id | compensate | `trial: "not_started"` |
     | the re-read fails | compensate | revert lands: `trial: "not_started"` (a stored copy can only self-heal as `version_changed`, `runbook_trial.py:536-558`, never `published`); revert fails: `trial: "unknown"` |

     Compensation is a nested `audited_write(sink="control", action="runbook.return_to_trial_reverted",
     failure="runbook.return_to_trial_revert_failed")` whose write is `library.update(id, t_undo_return_to_trial,
     expected_revision=<revision after a>)`. An `AuditUnavailableError` from the nested call is caught and counts as a
     failed revert (nothing was written). The route then raises with `{"code", "message", "reverted": bool, "trial":
     "not_started" | "unknown", "cause"}`: for cause `trial_limit` the status and code are `409 runbook_trial_limit`,
     for `trial_state` `409 runbook_trial_state` (the pre-checks' codes, for the same race), for `trial_store` `503
     runbook_trial_not_started`. Messages: reverted: "The trial could not start, so nothing changed: version {N} is
     still live. Try again."; not reverted, `not_started`: "The trial could not start. Version {N+1} is in review and
     version {N} is no longer live; {Version K is live | no version of this runbook is live}. Start its trial from this
     page, or publish it."; not reverted, `unknown`: "The trial store could not be read, so this page cannot tell whether
     the trial started. Version {N+1} is in review and version {N} is no longer live. Reload this runbook to see its
     state." The outer `audited_write` then appends `runbook.return_to_trial_failed`. `end_on_read` is never relied on
     to correct a state (D4).
3. `after_write` (success): the store's published catalog is re-read after every library change, so the next
   investigation gets K or no version of this runbook; reproject `{id, replaces}` (`_reproject_ids`),
   `invalidate_trial_views()`, `_note_changed`. On any answer of (c) the route spawns the same reprojection before
   raising (the live version may have changed twice).
4. Return `_detail(...)`.

Later transitions:
- **Publish v(N+1)** supersedes K (or makes N+1 live); the self-healing end reads `published`.
- **Stop** leaves N+1 in review and K (or nothing) live. **Send back** makes N+1 a draft (editing it never touches vN).
- **Retire** with `previous`: allowed (K is live); it ends the trial as `retired` (existing route) and leaves N+1 in
  review. With `none`: refused by the existing "Only a published runbook can be retired."; the Console's Retire item is
  disabled with that sentence.
- **Discard after a stop** removes N+1. One change to `t_discard_draft`: when the removed version has `copied_from = M`
  and the runbook is left with no live, retired or working version (the `none` case), version M becomes `retired`
  (`retired_by`, `retired_at`), so the runbook reads Retired and can be restored instead of vanishing from every list.
  The discard route's `result_summary` then appends "The withdrawn version v{M} is now retired, so the runbook can be
  restored." and `tool_input` gains `retired_version: M`; with `previous`, K stays live and vN superseded with its note.
- **History**: the live version's "Restore as draft" item stays available with the note "{same_as_live sentence} Edit
  the draft before starting its trial." (the restored draft's trial is refused, D5).
- **Runs** pinned to vN keep running. The "newer version" offer (`runbook_runs.case_runbooks_view`) is suppressed when
  the live version's content hash equals the hash of the run's snapshot
  (`content_hash(normalise_definition(run.snapshot))`), so a v(N+1) re-published from vN's text is never offered to
  runs on vN (one condition at `engine/runbook_runs.py:1414-1417`).
- With `none` and a `replaces` built-in, the built-in matches again (`_replaced_by`), and the trial arm's catalog
  removes it as today (`as_published_catalog`).

### 4.6 Telemetry: what each figure computes

Population words: **paired** = `kind_of(record) == "paired"` (`runbook_trial_stats.py:213-227`); **classified** = a
paired record whose label is FP or TP (never blinded); **blinded** = `stats.blinded(label)`; **unblinded** = paired and
not blinded; **decision** = `close` against not `close`. A share (`RunbookTrialShare`) shows a rate and its Wilson 95%
interval only from 30 in its denominator (existing `share`). Percentiles use a private `_percentile` in
`runbook_trial_stats.py`, linear interpolation between closest ranks (same method as `metrics.percentile`, pinned by
the contract vector 4, 9, 31, 62 to p50 20.0 and p90 52.7; `metrics` is not imported, it imports `case_manager`). All
figures are pure functions in `runbook_trial_stats.py` over the trial, its records, the labels (`read_labels`, now
also returning the review entry's `classification`) and the day docs.

| Row | Figure | Formula and population | Blinded records (4.7) |
|---|---|---|---|
| 1 | Right calls, agreed with people, per arm | existing `_arm` | classified only |
| 2 | Outcomes 2x2 per arm | over classified paired: (FP, TP) x (close, not close); `missed_threat_rate = closed_threat / threat`; `extra_work_rate = not_closed_false_positive / false_positive` | classified only |
| 2b | Paired difference | `classified = b + c`, `difference = c - b` | classified only |
| 3 | Agreement matrices | action 3x3 (`close`, `escalate`, `person`), verdict 4x4 (`FALSE_POSITIVE`, `TRUE_POSITIVE`, `NEEDS_HUMAN`, `none`; any other string is `none`); `matrix_n` = unblinded paired; `matrix_hidden` = blinded paired | excluded, counted |
| 4 | Verdict against decision | over unblinded paired: same or different verdict (case-insensitive) x same or different decision; `verdict_decision_hidden` = blinded paired | excluded, counted |
| 5 | Confidence distribution and calibration | distribution over unblinded paired; calibration over classified paired per confidence bin | excluded; classified only |
| 6 | Risk score | distribution as 5; `risk_differs` = unblinded paired with `abs(normal - trial) > 0.5` | excluded |
| 7 | Time to verdict | `seconds` per arm, p50, p90, bins | excluded |
| 8 | Cost | per-arm `cost_usd` distribution ($) over unblinded; `spend_usd` = sum of every record's trial cost (as today); `per_paired_usd = spend_usd / paired` (paired > 0); `projected_to_target_usd = per_paired_usd x remaining_pairs` | distribution excludes; whole-trial totals include |
| 9 | Calls, tokens, tool steps | per-arm distributions; live arm from the new record fields; tool steps = sum of `tools`; `missing_*` = records without the field | excluded |
| 10 | Spend by model and role | `counters.models` and `counters.roles`, sorted by cost then name | whole-trial total |
| 11 | Tool use | per tool kind: `cases` share = unblinded paired with that tool count > 0 over unblinded paired with tools recorded; `calls` = sum | excluded |
| 12 (phase 1) | Step use | for each Lookup step of the trial version, in step order: `investigator_tool = LOOKUP_TO_INVESTIGATOR_TOOL[lookup.tool]`; `used` = unblinded paired whose trial `tools[investigator_tool] > 0` over unblinded paired with trial tools recorded; `None` when no tool maps | excluded |
| 13 | Lookups per step | `counters.lookup_steps` in step order, titles from the version | whole-trial total |
| 14 to 17 | Breakdowns by rule, severity, source, entity kind, tier, incumbent | one row per key (`not_recorded` when the record lacks it); `paired` and `blinded` over all paired; `shown`, `discordant`, `trial_right` (c), `normal_right` (b), `unlabelled`, `normal_close`, `trial_close` over unblinded paired; rule rows sorted by paired then rule, at most 500 (`rules_truncated`). The Round 17 `per_rule` and `incumbents` rows on `GET .../trial` follow the same rule | answers exclude |
| 18 | Day series | operator days (`auto_close_review.operator_day` in `SlaPolicy.timezone`, the day the case caps use) from the trial's first day to its end or today, newest 90 (`days_truncated`); ring fields from `day:<slot>` (`in_ring` false when the slot holds another day); `recorded`, `paired`, `excluded`, `blinded` from records whose `day` matches; `discordant` over unblinded only; `reading`, `reading_paired`, `b`, `c` from the day's stored snapshot | discordant excludes; no spend |
| 19 | Progress and projection | `progress` (below) | whole-trial counts |
| 20, 27 | Funnel | steps in 4.6.1 | whole-trial counts |
| 21 | Limits | `trials_spent_today_usd = budget_gate.surface_spend_today("runbook_trial")` (all trials, since 00:00 UTC, $), `daily_spend_usd` ($), skips `spend_cap`, `headroom`, `cap_trial`, `cap_global`, `queue_full`, `cap_days` from the counters | deployment total |
| 22 | Blind reviews | records with `review_id`: `requested`; review state now: `pending`, `completed`, `expired`; completed classifications; of completed classified ones the b and c split | whole-trial counts |
| 23 | People resolve time | distribution of `resolve_seconds` over the People cases (normal arm not `close`, terminal) | not an arm answer |
| 24 | Paired test | existing `RunbookTrialTest` | classified only |
| 25 | Cases with filters | records route (4.1) and the record fields (4.2) | 4.7 |

**Progress** (`progress`, on the main view; pure `progress_of(trial, records, labels, disc, test, now, today,
records_full)`): `window_days = min(7, days_running + 1)`; `paired_last_7_days` = paired records whose `day` is in the
last `window_days` operator days including today; `per_day = paired_last_7_days / window_days`; `remaining_pairs =
max(0, target - paired)`. `projection`, first match: `ended` when the phase is `ended`; `sampling_stopped` when the
phase is `complete` (`sampling_stopped_reason` `record_bound` when `records_full`, else `max_days`); `reached` when
remaining is 0; `no_recent_pairs` when `per_day == 0`; else `days = ceil(remaining / per_day)`,
`projected_target_day = today + days`, `after_max_days` when that is after `sampling_ends_day` (start day +
`max_days`) with `projected_paired_at_end = paired + floor(per_day x days to sampling end)`, else `on_track`.
`min_days_day` = start day + `min_days`. `smallest_one_sided` = the smallest k with `stats.mcnemar_exact(0, k) < alpha`
in force (8 at 0.01, 6 at 0.05). `needed_c_for_ahead`: while `paired < target`, `max(smallest c > b with
mcnemar_exact(b, c) < 0.01, MIN_CLASSIFIED_DISAGREEMENTS - b)`; from the target, the smallest c > b with p < 0.05;
searched to b + 2,000, else `None`. `needed_b_for_behind` = the smallest b > c with p below the alpha in force (no
minimum applies to Trial behind). Pinned: `needed_c` before the target 10, 11, 13 for b = 0, 1, 2; from the target 6,
8, 10. The reading's other conditions (minimum days, 30 paired, at most a fifth of disagreements waiting) are not
folded into these numbers and are named beside them (5.2). `disagreement_rate = share(discordant, paired)`.

#### 4.6.1 Funnel steps (keys and counts)

`matched` = `counters.population`; `sampled` (of matched) with `reasons` = `counters.skipped` for the not-sampled;
`identical` = `separate.identical_by_construction`; `recorded` = `counters.recorded`; `not_recorded` = max(0, sampled
minus identical minus recorded) (record bound or a write that did not land); `left_out` = sum of `separate.excluded`
with `reasons`; `running` = `separate.pending`; `not_consulted`; `paired`; `disagreed` (of paired) = discordant;
`classified` (of disagreed) = b + c with `reasons` `{"waiting": n, "unlabelled": n}`.

#### 4.6.2 Snapshot, record write points and the reading notice (`engine/runbook_trial_shadow.py`)

- `_write_pending`: `severity=snapshot.severity[:16]`, `source_id=(live_case.source_id or "")[:64] or None`,
  `entity_kind=live_case.entity.type.value[:32]`, `case_number[:48]`; every arm `status[:24]` and
  `consultation_path[:32]` (4.3 clamps); counts clamped to `TRIAL_COUNT_MAX`, tokens to `TRIAL_TOKENS_MAX`.
- `TrialSnapshot` gains `run_id: str | None = None`; `agents/pipeline.py` `_trial_snapshot` passes
  `run_id=current_investigation_run_id()` (one keyword; the only pipeline edit of this package).
- `_finish` (after the separate investigation, so the ledger has settled): live `calls` and `tokens` = rows of
  `usage.records_for_case(case_id, 500)` with `surface == snapshot.source_surface`, `role` in
  `CASE_PIPELINE_USAGE_ROLES` and `ts` in `[snapshot.started_at, snapshot.started_at + snapshot.seconds + 5 s]`
  (`tokens` = sum of `total_tokens`). The ledger has no run id, so the surface, the roles and the run's window stand in
  for `run_id` (deviation D-b, 11.2). Reconciled: when `abs(sum(cost) - snapshot.cost_usd) > max(1e-6, 1e-4 x
  snapshot.cost_usd)` or the read fails, both stay `None` ("not recorded"). Live `tools` = audit
  `records_for_case(case_id)` rows with `run_id == snapshot.run_id` and action type `tool_call`, counted by `tool_name`
  into `TRIAL_TOOL_KINDS` or `other`; `None` when `run_id` is missing or no row is read.
- Trial arm `tools` from `ShadowObservation` (count every `tool_call`, also beyond the 64 durable rows) into the same
  allowlist.
- Meta counters in the same `update_current` as `_count_excluded`: `spend_usd += cost`; `models` and `roles` from the
  run's mirror rows (`mirror.records(limit=1000)`), names cut to 64 characters, at most 8 models then `other`;
  `lookup_steps` from `_lookup_dry_run`, which now returns per step id statuses too (first 12 Lookup steps of the
  version in step order; later ones fold into `other`).
- `_refresh_reading` and `routes_runbook_trials._record_progress`, when labels are complete: set `reading_at` and
  upsert today's day entry `snap = {"at", "paired", "b", "c", "reading"}` only when it differs from the stored one
  (last write of the day wins).
- **Reading notice** (`_record_progress`): when the stored reading moves into `trial_ahead`, `trial_behind` or
  `no_clear_difference` and differs from `meta.notified_reading`, the starter gets one Inbox notice through the
  existing `_notify` (event `reading`) with the recipient check of `notify_missed_threat`: sent only to a starter who
  can open the Trial view (title "Trial of {runbook_id} v{n} now reads {Reading}", body "Open the runbook to read
  why."), never to a scoped or no-access starter; `notified_reading` is then stored. When the same pass sends the
  missed-threat notice, the reading notice is not sent and `notified_reading` becomes `trial_behind`. No audit row
  (as the Round 17 notices).

### 4.7 Blinding rules (acceptance matrix)

Blinded = `stats.blinded(label)` (open, or closed with a review pending or unknown, and unclassified). **Whole-trial
totals** are the only figures that may count a blinded record's answer: on `GET .../trial` the Round 17 reading, both
arms, disagreements, test, People column and spend; on the telemetry the funnel (`disagreed`, the `classified`
reasons), `progress` (`discordant`, `disagreement_rate`), `reviews`, `spend` (total, per paired, projected, by model,
by role), `limits.trials_spent_today_usd` (all trials) and the stored day snapshots (`reading`, `b`, `c`, the reading
as computed that day). Nothing narrower than the whole trial (a rule, source, severity, entity kind, tier, guidance
kind, day, matrix cell or bin) counts a blinded record's answer.

| Surface | Rule |
|---|---|
| Per-record fields: both arms' verdict, action, status, cost, confidence, risk score, seconds, calls, tokens, tool steps, tools; the record's `lookups`; `review_requested` | hidden while blinded (`hidden: until_closed`), every viewer |
| Whole-trial totals (above) | may include blinded records |
| Row 4, matrices, distributions, calibration, tools, step use, paired difference | unblinded or classified only; the hidden count is sent (`verdict_decision_hidden`, `matrix_hidden`, `blinded`) |
| Breakdown rows, new and the Round 17 `per_rule` and `incumbents` | `paired` and `blinded` count all; every answer field over unblinded paired only |
| Day points | attribute counts (`recorded`, `paired`, `excluded`, `blinded`) count all; `discordant` over unblinded only; no spend figure |
| Records answer filters (`disagreement`, `*_action`, `verdict_cell`) | unblinded only; `hidden_by_blinding` does not depend on their values |
| Records attribute filters (`rule`, `day`, `incumbent`, `severity`, `source_id`, `entity_kind`, `tier`, `people`, `excluded`) | may return blinded records, answers hidden; `people=waiting` is `blinded(label)`, never an arm |
| Sorts | immutable record fields only |

The Console says "Disagreements on open cases are not shown by day." under the day series and "Answers count only cases
that are classified, or closed with no review pending." under each breakdown.

### 4.8 Audit (catalog entries in `backend/app/audit/event_categories.json` beside `runbook.trial_stop_failed`, and in `webui/src/soc/components/audit/events.ts` beside the same)

| Action | Category | Label |
|---|---|---|
| `runbook.returned_to_trial` | config | Runbook moved back to trial |
| `runbook.return_to_trial_failed` | config | Runbook move back to trial failed |
| `runbook.return_to_trial_reverted` | config | Runbook move back to trial reverted |
| `runbook.return_to_trial_revert_failed` | config | Runbook move back to trial not reverted |

`runbook.returned_to_trial`: control sink, `ActionType.RUNBOOK`, actor human, surface `runbooks`, target the runbook
(`_target`); `changes` = `catalog.state_changes(before, planned)` plus `live content_hash` and `withdrawn_reason`;
`result_summary` "Moved version {N} back to trial as version {N+1}; version {K} is live meanwhile." or "...; no
version of this runbook is live meanwhile."; `tool_input`: `runbook_id`, `trial_id`, `version` (N+1), `copied_from`
(N), `content_hash`, `meanwhile`, `restored_version`, `reason`, `settings`, `published_from_trial`. Reverted row:
inverse `changes`, `result_summary` "The trial of version {N+1} could not start, so version {N} is live again.",
`tool_input` `{runbook_id, trial_id, version, copied_from, restored_version, cause}`. Failure rows as `audited_write`
writes them. The explicit `stopped` end of 4.5 (c) is written by the store inside the audited write and named in the
failure row's `tool_input` (`trial_ended: true`). `runbook.draft_discarded` keeps its action; its summary and
`tool_input` gain the retire sentence and `retired_version` (4.5). Reads write nothing.

### 4.9 Storage shapes and bounds (namespace `runbook_trials`; no new top-level KV field, no new key prefix, no new namespace)

- Record JSON gains `severity`, `source_id`, `entity_kind`, live `calls`, `tokens`, `tools`, trial `tools`. `tools`
  keys only from `TRIAL_TOOL_KINDS` plus `other` (at most 4). Bound (test, inputs stated): with `case_id` and
  `shadow_case_id` of 64 characters (the product mints 37, `new_id("case-")`), a 48-character case number, a
  256-character rule, a 64-character incumbent id, `review_id` of 36, every clamp of 4.3 at its maximum, every count at
  9,999, tokens at 99,999,999, all four tool keys, lookups set and an exclusion reason, a record measures 2,049 B in
  `RecordsPage.to_json`, under the 2,097 B a record that keeps 250 to a page; the test asserts at most 2,097 B. With
  128-character ids the same record measures 2,113 B, and `fits()` moves to the next page as for long multi-byte rules
  (fewer than 250 on that page; `records_full` still ends sampling at the eighth page, unchanged). A typical record
  stays under 1,600 B.
- Meta: `counters.spend_usd`, `lookup_steps` (12 keys plus `other`, each 5 counts), `models` (8 plus `other`), `roles`
  (at most 6); `reading_at`, `origin`, `returned_from_version`, `meanwhile`, `restored_version`,
  `published_from_trial`, `notified_reading`. Bound (test, inputs stated): with every map at its maximum (64-character
  model names and step ids, 128-character user names) a meta measures about 5,030 B; a `TrialDoc` then keeps the
  current trial and at least 10 ended ones inside 64 KiB with 500-character end notes, and at least 6 with
  5,000-character notes (the maximum); at the typical size (2 models, 3 roles, 3 Lookup steps, a short note, about 1,470
  B) all 20 ended ones fit. Trimming stays oldest first.
- Day doc per trial entry gains `snap` (about 120 bytes).
- The `index` document's JSON gains `"recent": {runbook_id: ended_at}`, set by `end()`, pruned to 90 days and 50
  entries on every index write; `_set_index` keeps `recent` when it rewrites `active`, and decodes a missing `recent`
  as absent (the overview's backfill trigger, 4.1); an older build that rewrites the index drops only the hint. New
  `store.load_days(days)` reads day docs with `asyncio.Semaphore(8)`; new `store.ensure_indexed` (4.5).
- Old records, metas and day docs load unchanged (`extra="ignore"`, defaults `None`).

### 4.10 Performance (D8): `engine/runbook_performance.py` (new, pure fold plus one async reader)

Reads: the run ledger months of the window (`catalog._ledger_months`), the runbook's versions (definition per version
for titles and step order), and `cases_in_window` (cap 20,000, `partial` when capped or the ledger was capped, as
`metrics`). `lifecycle_intervals` and `human_handled` are imported inside the function (as `catalog.metrics` does).
Figures, each for runs **started** in the window with `runbook_id == id`: `by_version` started, completed, abandoned,
active; `median_minutes`, `p90_minutes` over completed runs (`started_at` to `completed_at`, linear percentile; p90
from 10 runs); `attached_by` counts; per phase the median of each completed run's phase sum; per step the median of
`step_durations`, `done` = completed runs with a duration, `skipped` = `skipped_step_ids` occurrences, in the version's
step order (newest version first, at most 100). `guided` over cases **created** in the window with `case.runbook_id ==
id`: verdict mix, `auto_closed` (status closed and `decision_by == agent`), escalated, left for a person, people's
labels (`analyst_confirmed_outcome`), `agreed` share of AI verdict with people (from 30), `auto_closed_threats`
(auto-closed and confirmed threat), `mttr_p50_minutes` of human-handled guided cases. `cohorts`: human-handled guided
cases with a completed run of this runbook against without, `note: "comparison, not cause"`. `by_version` guided
counts use `case.runbook_version`. Performance has no blinding concern (live cases only, no trial arm).

## 5. Console design

All new code lives in the lazy chunks named in section 9; nothing new is imported from the entry path, and
`webui/src/soc/router.tsx` is not edited. All times through UIF's `@/lib/time` (`formatDay`, `formatDayTime`, zone
printed). Untrusted values (rule names, titles, reasons, model names, source ids and labels) render as text nodes.
British spelling. Every figure below has an Explain (`ExplainTrigger` with a builder in `trial/explain.ts` or
`performance/explain.ts`); every builder sets `provenance: "server_computed"` and lists its inputs with source "This
trial" (or "Run ledger" and "Cases"). Charts use the Recharts kit inside the lazy chunks: `MultiSeriesTrend` and
`TrendArea` (`charts-soc.tsx`, `charts.tsx`), `BarList`, and `TrialHistogram`, a grouped `BarChart` of two `Bar`
series built on Recharts in the trial chunk with the kit's rules (token colours through `palette.ts`, both themes,
animation off under reduced motion). Normal arm `categorical(0)`, trial arm `categorical(1)`, with legend text; every
chart Panel has a **Show as table** toggle (a button, `aria-pressed`) that swaps the chart for a table of the same
numbers. Tables use the shared `DataTable`, which honours UIF's table density. Demo lines use UIF's `DemoNotice`
(`soc/components/DemoNotice.tsx`) with the sentence "Runbooks can be read, not changed."

**Navigation (no router change, no entry bytes).** Views and actions travel as in-memory `navigate` opts only, typed in
`NavOpts` (`webui/src/soc/nav-types.ts`, type-only fields next to `id`): `runbookView`
(`edit|preview|source|trial|performance`), `trialTab` (the six sub-views), `runbookAction`
(`start-trial|return-to-trial|stop-trial`) and `runbookPanel` (`trials`). Every href carries `id` only (`pageHash`
drops the rest), so a new tab, a refresh or a typed link opens the runbook on its default view (Trial while a trial is
running and the viewer has `cases:read`, else Steps) and the library at its top, where the Trials panel is the first
panel. The editor applies `runbookAction` once after load (opens its dialog if allowed, else focuses the reason line),
then calls `navigate('runbooks', { id, runbookView })` without it: the hash is unchanged, so no history entry is added
and Back never reopens the dialog. Switching views and sub-views is editor state; the hash does not change.

### 5.1 Editor: the always-present affordance

| Runbook and viewer | Header shows | Reason line under the governance strip |
|---|---|---|
| Demo mode, any runbook, viewer could publish | the control the row below would show (**Start trial** or **Trial a change**), enabled for reading: the chooser opens; Move back to trial opens its dialog with the live preview, meanwhile options and estimates; every submit (Start trial, Move back to trial, Stop trial) is soft-disabled with `aria-describedby` on the `DemoNotice` | `DemoNotice` |
| Built-in, publisher | **Start trial** soft-disabled | the `builtin` sentence, then a link-button "Duplicate to customise" (manage only) |
| Retired, publisher | **Start trial** soft-disabled | "This runbook is retired. Restore it, or restore a version as a draft, to run a trial." |
| Published, no working version, no trial, publisher | **Trial a change** (outline, `FlaskConical`) opening the chooser | none |
| Working version eligible, saved | **Start trial** primary (today) | none |
| Working version ineligible (now incl. `same_as_live`) | **Start trial** soft-disabled | "Start trial is not available: {message}" (today) |
| Unsaved edits | **Start trial** soft-disabled | "Save or discard your changes to start a trial." |
| Write in flight | soft-disabled (today) | none |
| Trial running | **Publish v{n}** primary; Stop trial in More (today) | none |
| Manage without publish, working version | nothing | muted line "A publisher can start a trial of this version." |
| New runbook, or neither manage nor publish | nothing | none |

The chooser (`DropdownMenu`, label "Trial a change") has three items, each a title and a one-line description:
1. **Trial an edit**: "Edit the steps, save a draft, then start its trial." Switches to Edit, focuses the first step
   title field, and shows the inline note "Save your change as a draft, then start its trial." Disabled without
   `runbooks:manage`: "Needs permission to manage runbooks." In Demo mode it switches to Edit (read only).
2. **Move back to trial**: "Take v{N} out of use and trial it against what new cases get meanwhile." Opens the dialog
   (5.4). Disabled with `detail.return_to_trial.message` when not eligible.
3. **Trial an earlier version**: "Restore an earlier version as a draft, then start its trial." Opens History.
   Disabled when no superseded version exists: "There is no earlier version."

More menu adds **Move back to trial** for the same condition (and disabled with its reason); Retire is disabled with
"Only a published runbook can be retired." while no version is live.

Views: the segmented control always lists **Trial** for operator runbooks and **Performance** for any runbook with a
version that was ever published. In the Trial and Performance views the Applies when block collapses to one line
("Applies when: {n} conditions", with a "Show conditions" disclosure) and the view control and the Trial sub-view
control sit in one sticky band under the page header (Panel surface, above the content), so at 1440x900 the reading
line is above the fold. The governance strip's "In trial" chip becomes a button that switches to the Trial view.

Start trial dialog additions (from the preview): "At about {per_day} matched cases a day, and at most
{max_cases_per_day} sampled a day, the target of {target} paired cases takes about {estimated_days} days (at least the
minimum of {min_days})." With `cost:view`: "A normal investigation of these cases cost a median of
{median_case_cost_usd}; at that rate the target costs about {estimated_cost_usd}." Estimates: `per_paired =
min(per_day, max_cases_per_day)`; `estimated_days = max(min_days, ceil(target / per_paired))`, `None` when `per_paired
== 0` ("No case in the last 30 days to test against yet." stays); `estimated_cost = target x median_case_cost` (median
of `token_cost` over the matched preview cases).

### 5.2 The Trial view

Sub-view control (a `SegmentedControl`, opt `trialTab`, default `overview`): **Overview**, **Outcomes**,
**Breakdowns**, **Over time**, **Sample and spend**, **Cases**. Overview uses `GET .../trial`; the next four share one
lazy `GET .../trial/telemetry` (read once on first open, refreshed with the view's 60 s cadence while visible); Cases
uses the records route. Phone (390 px): the control becomes a `Select` labelled "Section".

Empty Trial view (no trial ever): Panel "Trial", "This runbook has not been in a trial." then "A trial runs a
version's guidance in a separate investigation beside the normal one, on a sample of new cases, and compares what
Agentic SOC would do with each. It never changes a case." then the same affordance as the header (button or reason).

**Overview**: the Round 17 reading, comparison, disagreements, People, incumbents (its Waiting column becomes
**Hidden**, from `blinded`) and earlier trials, plus:
- A returned trial's banner (`origin == "returned"`): "Moved back to trial from Published on {date} by {name}: v{N+1}
  is v{N}'s text. {Version K is live meanwhile. | No version of this runbook is live meanwhile.}" and, when
  `published_from_trial` is set, a link "v{N} was published from the trial of {date}: {its final reading}" that opens
  that trial in Earlier trials.
- **Progress** card under the reading: three meters (paired of target, days of minimum, classified disagreements of
  `classified_needed`, hidden from the target) and the projection sentence: `ended` "The trial ended on {date};
  nothing more is sampled."; `sampling_stopped` "Sampling has stopped ({the trial holds 2,000 cases, its limit | it
  reached its last day of sampling}) with {paired} of the target of {target} paired cases."; `reached` "The target of
  {target} paired cases is reached."; `no_recent_pairs` "No paired case in the last {window_days} days, so no date can
  be projected."; `after_max_days` "At this pace sampling stops on {sampling_ends_day} with about
  {projected_paired_at_end} paired cases, before the target."; `on_track` "At the last {window_days} days' pace
  ({per_day} paired a day), the target is reached about {date}." Then, while the reading is not decided: "For Trial
  ahead the trial must be right on at least {needed_c_for_ahead} classified disagreements while the normal
  investigation is right on {b}; the reading's other conditions still apply: {the unmet ones from the reading's
  reasons}." and "For Trial behind the normal investigation must be right on at least {needed_b_for_behind} while the
  trial is right on {c}; one confirmed threat that only the trial would close reads Trial behind at once."
- Under the comparison table: "Rates and their intervals appear from 30 cases." and, above the records link,
  "{recorded} sampled cases: {paired} paired, {other} not in the comparison."
- A line "Same verdict, different decision on {n} of the cases that can be shown." beside "Same verdict on ..." (row 4).

**Outcomes**: (1) Accuracy: for each of Right calls and Agreed with people, two horizontal interval bars (normal,
trial): a 0 to 100% track, a dot at the rate, a bar from low to high; below 30 the counts only and "Rate from 30
classified cases". Under the bars the paired difference line "Of {classified} classified disagreements, the trial was
right on {c} and the normal investigation on {b}." (2) Outcomes 2x2 per arm, side by side, cells "Would close / Would
not close" by "False positive / Threat", with Missed threats and Extra work for people as shares. (3) Verdict against
decision 2x2 with "{verdict_decision_hidden} hidden while open or in review." (4) Agreement matrices (action 3x3,
verdict 4x4) as grids of buttons: each cell prints its count in the default text colour on the card surface, with a
bottom bar in the solid `info` token whose width is the count over the largest cell (`aria-hidden`, redundant with the
number, so no new contrast pair); header "From {matrix_n} paired cases. {matrix_hidden} hidden while open or in
review."; Enter or click opens Cases with that filter and moves focus to the Cases heading. (5) Distributions: one
Panel per metric (seconds, cost with `cost:view`, confidence, risk, calls, tokens, tool steps) with `TrialHistogram`
(`role="img"`, `aria-label` naming p50 and p90 of both arms) and a facts line "Normal p50 {x}, p90 {y} · Trial p50
{x}, p90 {y}"; "Not recorded on {missing} older cases." when missing > 0. (6) Calibration table per confidence bin.
(7) "Risk scores differ on {risk_differs} cases."

**Breakdowns**: stacked Panels: Rules (all, 25 a page client side with "Show 25 more", plus "{rules_total} rules;
showing the {n} with the most paired cases" when truncated), Severity, Source (`label` from the server: the display
name for a viewer with `sources:read`, else the id; the Console never reads `/api/sources` for it), Entity kind, Match
tier ("Rule match", "Technique match", "Other conditions"), Guidance the normal investigation had. Each row: label,
paired, hidden, disagreed, trial right, normal right, would close (normal, trial), with a solid UIF `BarList` bar on
paired; the Panel caption "Answers count only cases that are classified, or closed with no review pending." Rows are
buttons that open Cases filtered by that attribute. Then **Step use** (table: step, tool it names, "Used on {used}" or
"No investigator tool does this; people run it.") and **Lookups by step** (stacked bar per step: returned data, empty,
partial, failed, did not apply).

**Over time**: (1) "Cases per day" `MultiSeriesTrend` with Matched, Sampled and Paired (null where `in_ring` is false or
no record). (2) "Paired test over time" `MultiSeriesTrend` with cumulative b (normal right) and c (trial right) from
snapshots, gaps where none. (3) "Reading by day" list of changes only: "{day}: {reading} ({reading_paired} paired)".
Captions: "Days in {zone}, the day the case caps use; the spend cap counts the UTC day.", when `days_truncated` "Showing
the last 90 days.", and "Disagreements on open cases are not shown by day." No spend chart (4.7).

**Sample and spend**: Funnel (UIF `BarList`, one row per 4.6.1 step with its count and "of {of}", skip and left-out
reasons as a nested list with the labels of 5.6), Limits card ("Spent today (UTC)", the caps, the skip counts), Spend
card (total, per paired, projected to target, by model and by role tables), Blind reviews card, People resolve time
histogram.

**Cases**: a `DataTable` of the Round 17 columns plus Day and Match tier, a filter bar (the shared `FilterBar` chips, `soc/components/FilterBar.tsx`: Rule,
Day, Severity, Source, Entity kind, Match tier, Guidance, People, Disagreement, Normal action, Trial action, Excluded);
"{filtered_total} cases match." and, when > 0, "{hidden_by_blinding} cases matching the other filters are hidden while
open or in review, so this filter cannot consider them."; Sort select (Newest, Oldest, Rule, Case). Cost cells use the
shared money format ("$0" for zero, "< $0.01" below a cent, two decimals otherwise). A legend under the header:
"Hidden: both answers stay hidden until the case is classified, or closed with no review pending. Review: Asked, Not
asked, or Hidden." A row opens a UIF `SideSheet kind="inspector"` titled "Case {case_number}": a two-column grid,
Normal investigation and Trial, with rows Verdict, Would (the offline action), Status, Confidence, Risk score, Time,
Calls, Tokens, Tool steps, Tools by kind, Cost (`cost:view` only), then the record's Day, Match tier, Severity, Source,
Entity kind, Guidance the normal investigation had, People, Lookups dry run and the exclusion reason, and "Open case"
(a link to Case Manager). While the record is hidden both columns read "Hidden until the case is classified, or closed
with no review pending." and no arm row renders. Each computed row has its Explain (5.3). Phone: rows become stacked
cards and the inspector is modal. **Download CSV** (could, 10) builds the filtered table in the browser from the
records pages (at most 2,000 rows, 40 reads, a progress line), with "Hidden" in every arm cell of a hidden row, formula
leads defused through `lib/csv.ts`, `exportFileName('runbook-trial', ...)`; no audit row (built from unaudited reads,
as Team activity's CSV).

Empty and insufficient states (each a muted sentence inside the Panel; the Panel title stays):

| Figure | No data | Too few |
|---|---|---|
| Accuracy, 2x2, paired difference, calibration | "No paired case has a classification yet." | counts only below 30, with "Rate from 30 classified cases." |
| Matrices, distributions, tools, step use, verdict against decision | "No paired case can be shown yet: {n} are still open or in review." | p50 below 3 and p90 below 10 values read "Needs {k} cases" |
| Breakdowns | "No paired case yet." | a row with `shown` 0 reads "All {paired} hidden while open or in review." |
| Over time | "No day recorded yet." | one day: points only, no line |
| Funnel | "No new case has matched this version yet." | none |
| Spend | "Nothing spent yet." | per paired and projected need 1 paired case |
| Blind reviews | "No blind review was asked." | none |
| Lookups by step | "No lookup dry run yet." ("This version has no Lookup step." when it has none) | none |
| Cases | "No sampled case matches these filters." | none |

### 5.3 Explain text (summary line; formula; caveats). `{}` are the server's numbers.

| Figure | Summary | Formula | Caveats |
|---|---|---|---|
| Paired meter | "{paired} of the target of {target} paired cases." | paired records | "Paired: both investigations answered and the case is not left out." |
| Days meter | "Day {days} of at least {min_days}." | whole days since the start | "The reading waits for the minimum days." |
| Classified meter | "{classified} of the {needed} classified disagreements a reading needs before the target." | b + c | "From the target no minimum applies." |
| Projection | 5.2 sentence | days = ceil((target - paired) / (paired in the last {window_days} days / {window_days})) | "A projection from recent pace, not a promise." |
| Needed for Trial ahead | "Trial ahead needs the trial right on at least {needed_c} while the normal investigation is right on {b}." | before the target max(smallest c with exact p < 0.01, 10 - b); from it smallest c with p < 0.05 | "The minimum days, 30 paired cases and at most a fifth of disagreements waiting still apply." |
| Needed for Trial behind | "Trial behind needs the normal investigation right on at least {needed_b} while the trial is right on {c}." | smallest b with exact p below {alpha} | "No minimum applies; one trial-only confirmed threat is enough." |
| Sampled line | "{recorded} sampled cases: {paired} paired, {other} not in the comparison." | recorded minus paired | "Not in the comparison: running, left out, or the runbook not consulted." |
| Interval bar | "{measure}, {arm}: {count} of {of} = {rate}, 95% interval {low} to {high}." | existing `explainTrialShare` | below 30: existing sentence; "The two arms ran on the same cases, so compare them with the paired test, not by whether these bars overlap." |
| Paired difference | "Of {classified} classified disagreements, the trial was right on {c} and the normal investigation on {b}: {c - b} in the trial's favour." | c minus b | "The reading tests this difference; see the Overview." |
| 2x2 cell | "{arm} would {close or not close} {n} of the {total} {false positives or threats} people confirmed." | count of classified paired | "Only classified cases count." |
| Missed threats | "{arm} would have closed {closed_threat} of {threat} confirmed threats automatically." | closed_threat / threat | Wilson from 30 |
| Extra work for people | "{arm} would have left {n} of {fp} confirmed false positives for a person." | not_closed_fp / fp | Wilson from 30 |
| Verdict against decision cell | "{n} cases: verdicts {the same or different}, decisions {the same or different}." | count over unblinded paired | "{hidden} still open or in review are not counted. A close also depends on confidence and risk against the auto-close policy." |
| Matrix cell | "{n} cases: the normal investigation would {a}, the trial would {b}." | count of unblinded paired | "{matrix_hidden} cases still open or in review are not shown." |
| Distribution p50 or p90 | "{arm} {metric} p{50 or 90}: {value} over {n} cases." | linear interpolation between closest ranks | hidden count; missing count |
| Distribution bin | "{arm}: {n} cases from {low} to {high} {unit}." | count per bin, lower bound inclusive | hidden and missing counts |
| Calibration bin | "Confidence {low} to {high}: {arm} right on {right} of {classified}." | right / classified | Wilson from 30 |
| Risk scores differ | "Risk scores differ by more than 0.5 on {n} of {m} cases that can be shown." | count | "Both arms score the same cluster, so they should agree; a difference points at data, not at the runbook." |
| Tool use | "The {arm} used {tool} on {k} of {n} cases, {calls} calls in all." | k / n | "Tool kinds only; never queries." |
| Step use | "The trial used {tool}, the kind this step names, on {k} of {n} cases." | k / n | "Counts the tool kind, not the step's exact query." |
| Lookup step | "{step}: {ok} returned data, {empty} empty, {partial} partial, {error} failed." | counts | "Counts only; never results." |
| Breakdown row | "{label}: {paired} paired, {blinded} hidden; of the {shown} that can be shown, {disagreed} disagreed, trial right {c}, normal right {b}; would close: normal {x}, trial {y}." | per row over unblinded paired | "Hidden cases' answers are not counted here." |
| Day point | "{day}: {matched} matched, {sampled} sampled, {paired} paired, {blinded} hidden." | per day counts | "Not recorded" when out of the 120-day ring |
| Test over time | "By {day}: normal right {b}, trial right {c}, reading {reading}." | stored snapshot | "As computed that day with the labels then known." |
| Reading by day | "On {day} the reading became {reading} with {paired} paired cases." | stored snapshot | "Days with no computation are gaps." |
| Funnel step | "{count} {step words}, of {of}." | counts | per step (5.6) |
| Spent today (UTC) | "All trials spent {x} since 00:00 UTC, against a cap of {cap}." | ledger spend on the `runbook_trial` surface today | "The spend cap counts the UTC day; the case caps count the operator day." |
| Cap and headroom figures | "{name}: {value}." | this trial's settings snapshot (cases per day) or today's settings (the others) | "A running trial keeps its own snapshot." |
| Skip count | "{n} matched cases were not sampled: {reason}." | `counters.skipped` | "Each case is counted once." |
| Spend total | "This trial spent {spend} on {recorded} separate investigations." | sum of the trial arm's cost | "Includes cases left out and cases still open." |
| Spend per paired | "{spend} over {paired} paired cases = {per_paired}." | spend / paired | "Spend includes cases left out." |
| Projected to target | "{per_paired} x {remaining} remaining = {projected}." | per_paired x remaining | estimate |
| Model or role row | "{name}: {calls} calls, {tokens} tokens, {cost}." | counters from the run's ledger rows | "More than eight models fold into Other." |
| Reviews | "{requested} blind reviews asked; {completed} completed, {pending} waiting, {expired} expired." | counts | "Counted apart from the random sample." |
| People resolve p50 or p90 | "People resolved {half or nine in ten} of the cases sent to them within {value} ({n} cases)." | linear interpolation | "A comparison, not a cause; open cases are not counted." |
| Hidden by blinding line | 5.2 sentence | count of hidden records matching the other filters | "The count does not depend on the answer filter's value." |
| Inspector Would | "{arm} would {close, escalate or leave it for a person}: decide() run offline on its verdict {v}, confidence {c} and risk {r}." | offline decision | "The same policy for both arms." |
| Estimated days | "{target} paired cases at about {per_paired} a day: about {days} days, at least the minimum of {min_days}." | max(min_days, ceil(target / min(per_day, max_cases_per_day))) | "An estimate from the last 30 days; benign shortcuts cost nothing and are not counted." |
| Estimated cost | "{target} x the median normal investigation cost {median} = {cost}." | target x median | same |
| Trials panel reading | "Stored {formatDayTime(reading_at)}, when a result or a label last changed the figures." | stored reading | none |
| Library Completed | "{n} runs of {title} completed in {window}." | run ledger | partial sentence |
| Library and Performance median to complete | "Median time to complete v{n}: {m} minutes over {k} completed runs." (p90 "nine in ten within {p}") | linear percentile; p90 from 10 runs | partial sentence |
| Performance run counts | "{n} runs of v{version} {started, completed, were abandoned or are still active} in {window}." | runs started in the window | "Runs started before the window are not counted." |
| How runs were attached | "{n} runs were attached by {a rule match, the fallback, a person or a suggestion}." | counts | none |
| Phase median | "Phase {phase}: median {m} minutes over {k} completed runs." | median of each run's phase sum | "Not applicable steps take no time." |
| Step median | "{step}: median {m} minutes over {done} runs; not applicable {skipped} times." | median of step durations | "Steps are matched by id across versions." |
| Guided cases and verdict mix | "{n} cases created in {window} were guided by this runbook: {fp} false positive, {tp} threat, {nh} for a person." | cases with this `runbook_id` | "Guided: the case's runbook." |
| Auto-closed, escalated, left for a person | "{n} of {cases} guided cases were {closed by the AI agent, escalated or left for a person}." | counts | none |
| Confirmed outcomes | "People classified {fp} as false positive and {tp} as a threat, of {classified} classified." | `analyst_confirmed_outcome` | "Model-made dispositions are not counted." |
| Auto-closed, then a threat | "{n} cases the AI agent closed were later confirmed a threat." | count | "A classification can arrive later, so this can rise." |
| Guided agreed | "The AI's verdict matched people's on {k} of {n} classified guided cases." | k / n | Wilson from 30 |
| MTTR p50 | "People resolved half the guided cases they handled within {m} minutes ({n} cases)." | median of lifecycle intervals | "Only cases people handled." |
| With and without a completed run | "With a completed run: {a} over {n1} cases; without: {b} over {n2}." | cohort medians | "Comparison, not cause." |

### 5.4 Move back to trial dialog (`trial/MoveBackDialog.tsx`)

Title "Move v{N} back to trial". Description: "Version {N} stops guiding the investigator. Its text becomes version
{N+1}, in trial, and is compared case by case with what new cases get meanwhile. Existing cases do not change." Radio
group "What new cases get meanwhile" (from `meanwhile_options`):
- "Version {K}, the previous published version" with "It becomes live again. Published {date} by {name}." plus, when
  over the limit, "It is over the investigator guidance limit, so people can follow it but the investigator is not
  given it."; disabled with "Version {K} has problems to fix, so it cannot be made live again." or with the
  `same_as_live` sentence. Default when available.
- "No version of this runbook" with "The built-in runbook {title} matches these cases again." when it replaces one,
  else "Another runbook, the fallback, or no runbook applies, as for any case this runbook does not match." and
  "People without permission to manage runbooks do not see this runbook until a version is published again."
Then "{n} open cases stay on v{N}." (or nothing), the preview figures and estimates (5.1), Target paired cases and
Minimum days (`NumberField`, bounds 30 to 2,000 and 1 to 90), and "Why are you moving this version back to trial?"
(`Textarea`, required, 5,000 characters, counter). Buttons "Cancel" and "Move back to trial" (`aria-busy` while
sending, label "Moving back to trial"). In Demo mode the dialog opens with the live preview; `DemoNotice` sits above
the buttons and "Move back to trial" is soft-disabled (`aria-describedby` on the notice). Errors render in a `Callout`
with the server message; `runbook_conflict` reloads the detail with "Someone else changed this runbook. Reload it to
see their changes."; any answer carrying `reverted` (`runbook_trial_not_started`, or `runbook_trial_limit` and
`runbook_trial_state` from the race) shows its message and reloads the detail. Success: toast "v{N+1} is in trial.
{Version K is live meanwhile. | No version of this runbook is live meanwhile.}", the editor switches to the Trial view,
focus moves to the Trial heading. Focus returns to the opener on cancel.

### 5.5 History and governance strip

History rows add: on a withdrawn version "Moved back to trial {date} by {name}: {reason}" (reason clamped to three
lines with "Show all"); on a reinstated version "Live again {date}, by {name}, while v{N+1} was in trial"; on a copied
version "Copy of v{N}'s text"; on the live version's restore item the `same_as_live` note of 4.5. The strip, with K
live and N+1 in trial, reads "Published v{K} · v{N+1} in trial since {date}"; with none live "In trial v{N+1}" and its
Live version fact reads "none, v{N} moved back to trial on {date}" (never "none yet" once a version was withdrawn); after
the retire-on-discard of 4.5 it reads Retired as today.

### 5.6 Library

- **Trials panel** (`library/TrialsPanel.tsx`, lazy) above the Library panel, for viewers with `cases:read` (without
  it nothing is fetched): title "Trials", count = running. `DataTable` columns: Runbook (link, href `#/runbooks?id=`,
  click navigates with `runbookView: 'trial'`), Version ("v6", second line "Moved back from Published" when returned),
  Reading (dot and label; ended: "Ended {date}: {Published | Stopped | Sent back | Retired | Version changed}"),
  Progress ("{paired} of {target} paired" with a meter), Days ("{days} of at least {min_days}"), Spend (`cost:view`
  only), Started ("{date} by {name}"). States: loading 3 skeleton rows; error "Trials could not be read right now."
  with Retry; empty, publisher: "No runbook is in trial. Open a published runbook and choose Trial a change, or start a
  trial from a draft."; empty, others: panel hidden; scope: the scope sentence only; phone: stacked cards.
- **State cell** for a running trial: second line "{reading} · {paired} of {target} paired · day {days} of at least
  {min_days}".
- **Columns** Completed and Median to complete beside Runs (30 days), sortable, from the `per_runbook` rows of the
  metrics response the page already reads (`completed`, `median_minutes_to_complete`); hidden like Runs without
  `cases:read`; no backend change.
- **Row menu** (last column, `aria-label` "Actions for {title}"): Open trial (a trial exists), Start trial (working
  version), Move back to trial (published operator row, no working version), Stop trial (running), each navigating to
  the editor with `runbookAction`. Shown by `runbooks:publish` (Open trial by `cases:read`); in Demo mode the items
  open the editor and its dialogs as in 5.1, with the submits held back.
- `runbookPanel: 'trials'` (from the Agent effectiveness link) scrolls to and focuses the Trials heading.

Skip and left-out reason labels (`trial/text.ts`): `trials_off` "Trials were turned off", `not_collecting` "The trial
had stopped sampling", `max_days` "The trial reached its last day of sampling", `record_bound` "The trial holds 2,000
cases, its limit", `reinvestigation` "A re-investigation, not a first one", `ineligible_live` "The normal
investigation did not reach its verdict normally", `already_recorded` "Already in this trial", `another_trial`
"Another trial took the case", `above_rate` "Not picked at the day's sample rate", `cap_trial` "This trial's daily
limit was reached", `cap_global` "The daily limit for all trials was reached", `spend_cap` "The trials' daily spend
cap was reached", `headroom` "The AI budget headroom was reached", `queue_full` "Too many separate investigations were
waiting". Left-out reasons keep Round 17's `EXCLUSION_LABEL`.

### 5.7 Performance view (`performance/PerformancePanel.tsx`, lazy)

Window control: UIF `TimeRangePicker` restricted to Last 7 days, Last 30 days (default), Last 90 days, This month,
Last month (a `SegmentedControl` of the first three if the picker cannot restrict). Panels: **Runs** (KPI strip:
started, completed, abandoned, median and p90 to complete), **By version** (`DataTable` with guided cases,
auto-closed, escalated, left for a person), **Steps** (BarList of median minutes per step in step order, "Not
applicable {n}" per row) and **Phases**, **How runs were attached** (BarList: Rule, Fallback, Person, Suggestion),
**Cases it guided** (verdict mix, auto-closed, confirmed false positives and threats, "Auto-closed, then confirmed a
threat: {n}", agreed share, MTTR p50), **With and without a completed run** (two figures with n and the note
"Comparison, not cause"). A runbook whose live version was moved back to trial shows a line "No version is live; these
figures are the runs and cases of its earlier versions." `partial`: "Some figures are lower bounds: the read reached its
limit." Empty: "No run of this runbook started in this window." and "No case was guided by this runbook in this
window." Scope: the scope sentence. Without `cases:read`: "You need permission to read cases to see this runbook's
performance."

### 5.8 Shared states

Loading: `LoadingState` panel per sub-view. Error: the server message in a `Callout` with Retry, last data kept. Demo:
every figure reads the Demo stores; writes held back (5.1). No `cases:read`: Trial view says "You need permission to
read cases to see this trial's figures." `cost:view` absent: cost panels and columns are not rendered (the server sent
`None`), and the Spend card reads "Spend is hidden: it needs permission to view costs.". Dark theme: tokens only; no new
colour pair (the matrix bar uses a measured token). Keyboard: segmented controls (arrow keys), matrix cells, breakdown
rows and table rows are buttons in reading order, `Show as table` toggles, dialogs trap focus and return it, the
inspector returns focus to its row. Reduced motion: no animation is added. Agent effectiveness gets
`runbooks/shared/TrialsLinkRow.tsx` after the auto-close review module: "Runbook trials compare a version's guidance
with the normal investigation on the same cases." with the link "Open runbook trials" (href `#/runbooks`, click
navigates with `runbookPanel: 'trials'`; `runbooks:read` only; no figure). Settings, Runbooks, Trials: the fields are
grouped under two subheadings, "Each trial" (target and minimum defaults, sample, cases per trial per day, lookup dry
run, disagreement review) and "All trials" (separate investigations per day, daily spend cap counted on the UTC day,
budget headroom, trials running at once, require a trial before publishing); no field changes.

## 6. Demo data (`engine/demo_runbook_trial.py`, deterministic for a seed; `demo_generator.py` untouched)

1. **Records over the trial's days.** `demo_trial_records` orders the population by `(created_at, rank)` and assigns
   record `i` the day `started_day + floor(i x DEMO_TRIAL_DAYS / n)` with a time of day from `_rank(seed, "t",
   case_id)` within 08:00 to 20:00 UTC, clamped to at most one minute before now. Records then span at least 12
   distinct days of the 18. The linked cases keep their own creation times (limitation 11).
   As built (integration review DEMO-3): a record is never sampled before its case was created. Its moment is moved to
   at least three minutes after the case's creation and to at most one minute before now, and never before the creation,
   so a case created when Demo mode started (the tuning cases among them) is sampled at its creation. The records sit on
   their cases' days: most on the Demo's last day, about 5 distinct days in the seeded Demo, not 12.
2. **Day docs.** For each day of the trial, seed `day:<slot>` entries with `population`, `sampled`, `shadows`,
   `identical` from the records of that day, two `above_rate` skips on every third day, one `cap_trial` skip with
   `cap_reached` on day 9, and a `snap` computed by `stats.figures` over the records up to that day with today's seeded
   labels (limitation 11).
   As built (integration review DEMO-3): the skips fall only on days that have records, so no day matches a case before
   the Demo's cases existed: two `above_rate` skips on every third such day from the first, and the `cap_trial` skip
   with `cap_reached` on the day with the most separate investigations (the latest of a tie). The seed sets the Demo
   trial's `max_cases_per_day` to that day's separate investigations, so that day holds exactly the cap.
3. **New record fields** on every Demo record: severity from the case, source id from the case, entity kind from the
   case entity; live calls 4, tokens 7,200 to 9,800 (rank), tools `{"es_query": 2, "enrich": 1}`; trial calls 4,
   tokens 7,800, tools `{"es_query": 3, "enrich": 1}` (one rank-chosen fifth with `{"es_query": 1}`); meta `models
   {"demo-model": ...}`, `roles {"router", "investigator"}`, `lookup_steps` for the trial version's Lookup steps,
   `spend_usd 0.0`.
4. **Two display-only operator runbooks**, held in the Demo view only: `DemoRunbookLibraryView` gains `display_only:
   frozenset[str]`, excluded from `published_catalog`, so neither guides or matches a Demo case and no Demo pin
   changes.
   - `brute-force-tuned` ("Brute force with lockout checks", a copy of the built-in `brute-force-password-spray` with
     one extra check): v1 superseded (published 40 days before Demo start by `meera.pillai`), v2 published 12 days
     before by `asha.iyer`, no draft, `replaces` unset. It shows the **Trial a change** chooser and the Move back dialog
     (submit held back), History with two versions, an empty Trial view, and Performance ("No run of this runbook
     started in this window.").
   - `phishing-sender-checks` ("Phishing with sender checks", a copy of the built-in `phishing-suspicious-email` with
     one added step): v1 published 20 days before Demo start by `meera.pillai`, a draft v2 by `asha.iyer` whose
     Applies when keeps the built-in's rules (eligible: a test asserts `trial_eligibility` is eligible). It shows the
     draft's primary **Start trial** held back and its Start trial dialog with the preview.
5. `state.py` `_seed_demo_runbook_trial` sets `demo_stack.demo_runbooks = demo_runbooks(now)` (one line; the new
   helper returns all three records) and passes `display_only`.

## 7. Tests and acceptance

Backend (new files under `backend/tests/`; run with the house command):
- `test_round19_trial_return.py`: every refusal of 4.1 rows 1 to 14 with code and no audit row; `previous` and `none`
  happy paths (vN superseded with withdrawn fields, N+1 in review with `copied_from`, K published with reinstated
  fields, meta `origin returned` and `published_from_trial`, editors of N+1 equal those of N, History fields on the
  detail); the built-in matches again under `none`; runs on vN unchanged, `open_runs_by_version[N]` kept, the "newer
  version" offer suppressed after v(N+1) is published and still made for a real change; fault injection for every row
  of the 4.5 (c) table (`start` raising before any write; `_set_index` failing after the trial write, with
  `ensure_indexed` then succeeding and then failing; `_put_if` raising after its write landed; the re-read failing with
  the revert landing and failing; `end` failing), each asserting the answer, `reverted`, `trial`, the audit rows
  (`returned_to_trial`, `return_to_trial_reverted` or `_revert_failed`, `return_to_trial_failed`) and that no ended
  trial is ever recorded `published`; an audit sink failing only on the revert row (`reverted: false`, never
  `audit_unavailable`); the `TrialLimitError` and `TrialStateError` races (`409` with the pre-checks' codes and
  `reverted`); a stale revision in (a) (`409 runbook_conflict`); an outer audit append failure (`503
  audit_unavailable`, library unchanged); reprojection spawned with the replaced built-in id; Publish v(N+1) afterwards
  ends the trial `published` with evidence; Retire with `previous` (trial ended `retired`) and with `none` (refused);
  Stop then Discard (with `previous` K stays live; with `none` vN becomes retired, the runbook stays listed, the summary
  carries the retire sentence and `retired_version`).
- `test_round19_trial_eligibility.py`: `same_as_live` on Start (restore the live version as draft: detail reason and
  POST 422), on return with an identical previous version; `return_to_trial` reasons on the detail for each case; the
  guidance limit measured with the version number N+1 (a text exactly at the limit with v9 to v10).
- `test_round19_trial_telemetry.py`: every formula of 4.6 on a hand-built fixture with expected numbers (2x2, paired
  difference, matrices, verdict against decision, distributions and bins, `_percentile` contract vector, calibration,
  tools, step use, breakdowns, day points with an overwritten ring slot, funnel arithmetic incl. `not_recorded`,
  limits, spend by model and role, reviews, people resolve p90); progress: `ended`, `sampling_stopped` (both reasons),
  `reached`, `no_recent_pairs`, `on_track` (exact date), `after_max_days`; `smallest_one_sided` 8 and 6;
  `needed_c_for_ahead` 10, 11, 13 for b = 0, 1, 2 before the target and 6, 8, 10 from it; `needed_b_for_behind`.
- `test_round19_trial_blinding.py` (acceptance): for a fixture with open, review-pending, closed-unlabelled and
  classified records, assert each row of the 4.7 table; no response of `/trial/telemetry`, `/trial/records` (every
  answer filter, every `verdict_cell`) or `GET .../trial` contains an arm answer or `lookups` of a blinded record;
  changing only a blinded record's verdict, action, cost, confidence, risk, seconds, calls, tokens or tools changes no
  field of those responses except the whole-trial totals listed in 4.7; differencing: for every breakdown key (new
  rows and the Round 17 `per_rule` and `incumbents`), each row's answer fields equal the sums of the visible answers
  over `/trial/records?<attribute filter>`; `hidden_by_blinding` is identical for every value of every answer filter,
  and the `people=waiting` set does not change when an arm's answer changes.
- `test_round19_trial_cost_withheld.py`: every response of this package for a viewer without `cost:view` (main view,
  telemetry, records, preview both modes, overview, performance) walked recursively: no non-null key ending in `_usd`,
  no `cost_usd` distribution, `cost_withheld: true`; with `cost:view` the same fields are set.
- `test_round19_trial_records_filters.py`: each filter, `filtered_total`, `hidden_by_blinding`, sorts, keyset cursor v2
  bound to the filters (no row repeats when a label arrives between two pages), v1 cursor 400, unknown `after` 400,
  scope 409, unknown value 422; a filtered request makes one bulk label read, an unfiltered one reads the page's labels
  only.
- `test_round19_trial_record_fields.py`: shadow service writes severity, source and entity kind with the 4.3 clamps;
  the live calls and tokens join excludes a case-chat row, a `runbook_trial`-surface row with the live case id inside
  the window, a runbook AI row and a re-investigation row after the window; a cost mismatch leaves `None`; tool
  allowlist and `other`; byte bounds of 4.9 with the stated inputs (record at most 2,097 B; TrialDoc keeps at least 10
  ended at 500-character notes and 6 at 5,000, all 20 typical); a Round 17 record and meta load unchanged; `reading_at`
  and `snap` written only when changed; the reading notice sent once per new reading, not to a scoped starter, and not
  beside a missed-threat notice.
- `test_round19_trial_overview.py`: `/runbook-trials` running and ended items, `recent` hint pruning and survival
  through `_set_index`, the one-time backfill from trial documents (and its retry after a failed store), visibility
  for a viewer without manage or publish, `cost_withheld`, scope 409, Demo store used in Demo.
- `test_round19_runbook_performance.py`: by version, medians and p90, attach mix, steps in order, guided outcomes,
  cohorts, `partial`, a built-in id, served after Move back to trial with `none`, 404 for a never-published runbook,
  400 window, scope 409.
- `test_round19_demo_trials.py`: records on at least 12 distinct days, day docs and snapshots seeded,
  `brute-force-tuned` and `phishing-sender-checks` listed and absent from `published_catalog`, the draft eligible,
  `demo_generator` output and the existing Demo pins unchanged.
- Read counts (acceptance 5): for a 2,000-record trial over the in-memory stores, `GET .../trial/telemetry` makes one
  `records` call (at most 8 page reads), one bulk label read (one case read and one review-ledger read), at most 90
  day-doc reads and no per-record read; a second read within 60 s makes no store read. The wall-clock time is printed
  as a measured note, never asserted.
- Existing `test_runbook_trial_api.py` (cursor v2, `per_rule` and `incumbents` re-pinned to the unblinded rule) and
  `test_runbook_trial_contracts.py` updated; the audit catalog agreement test passes with the four actions.

Console (Vitest, next to the code): `editor/__tests__/TrialAffordance.test.tsx` (each row of 5.1 incl. the Demo row:
chooser opens, dialog opens, submits disabled; chooser items and disabled reasons; `runbookView` and `runbookAction`
opts applied once and cleared; every href the package emits carries `id` only, and a reload of each lands on the
intended default view); `trial/__tests__/MoveBackDialog.test.tsx` (options, defaults, validation, each error code incl.
the `reverted` answers, success focus, Demo); `trial/__tests__/telemetry.test.tsx` (each sub-view: loading, empty,
insufficient below 30, hidden counts, `cost_withheld`, Show as table, phone select, sticky band);
`trial/__tests__/CaseInspector.test.tsx` (two columns, hidden record, Explain rows, focus return);
`trial/__tests__/explain-telemetry.test.ts` and `performance/__tests__/explain.test.ts` (every builder's summary text
from 5.3); `library/__tests__/TrialsPanel.test.tsx` (nothing fetched without `cases:read`);
`pages/__tests__/Runbooks.trials.test.tsx` (state cell, row menu, Completed and Median columns, Demo items,
`runbookPanel`); `performance/__tests__/PerformancePanel.test.tsx`; `editor/__tests__/HistorySheet.withdrawn.test.tsx`
(and the strip's "none, v{N} moved back" fact); CSV builder test (Hidden cells, formula leads) if C2 ships.

Acceptance (measurable):
1. In the seeded Demo as Admin, every operator runbook and every built-in shows a Start trial or Trial a change
   control; the chooser and the Move back dialog open with the submit held back behind `DemoNotice`; a runbook in
   trial opens on the Trial view.
2. Each refusal code of 4.1 and each race answer of 4.5 is covered by a test; no fault-injection path leaves an ended
   trial recorded as `published` or answers "could not start" while the trial is running and indexed.
3. Every figure of 4.6 and 4.10 renders with an Explain whose summary matches 5.3 (a test per builder).
4. The blinding test (with differencing) and the cost-withholding walk pass.
5. The telemetry read counts of section 7 hold; the view cache serves a second read from memory.
6. Record and TrialDoc byte bounds of 4.9 hold with the stated inputs (tests).
7. axe 0 violations on the library, the editor in each view, each Trial sub-view, the inspector, the Move back dialog
   (also in Demo) and Performance, in both themes; `npm run gates` passes; the entry chunk stays within 318,986 B on a
   stamped build and `bundle-first-paint` passes with `REQUIRE_DIST_BUILD=1`.
8. `decide()`, `engine/risk.py`, `engine/signatures.py` byte-identical (existing guards); the trial stats and
   performance modules do not import `engine/case_manager.py` at module level (import-graph test).
9. Screenshots at 1440x900 from the seeded Demo, light and dark, under the round's screenshot folder: library with the
   Trials panel, editor chooser, Move back dialog (Demo, submit held back), the draft Start trial dialog, each Trial
   sub-view with the reading line above the fold in Overview, the case inspector, Performance; and 390 px of the Trial
   view and the library.

## 8. Non-negotiables check

1. No new log read on a source; telemetry reads KV, the case store, the usage ledger and the audit log only.
2. Move back to trial, its compensation and the explicit stop are audited first (`audited_write`), four catalog
   entries; reads unaudited as today; a failed revert row never becomes a false success.
3. Nothing feeds `decide()`; `case_manager.py`, `risk.py`, `signatures.py` untouched; offline actions stay
   `replay.scoring.offline_decision`.
4. No poller, cursor or signature change.
5. Chat untouched.
6. No model call added; ledger rows only read.
7. No raw log value reaches a model or the trial records (tool kinds and counts only).
8. Enrichment untouched.
9. Rule names, titles, reasons, model names, source ids and labels render as text; reasons never enter a prompt, RAG
   or memory; published text stays the only trusted guidance (the copy is in review, not trusted).
10. No default changes; no config field added.
11. Backend first and tested (part 1), Console degrades per section 5.8.
12. KV only in the existing `runbook_trials` and runbook library documents; no index, table or namespace; no new
    top-level KV field.

## 9. File plan

Owned and edited: `backend/app/engine/runbook_trial.py`, `runbook_trial_stats.py`, `runbook_trial_shadow.py`,
`runbook_catalog.py`, `demo_runbook_trial.py`; `backend/app/stores/runbook_trials.py`;
`backend/app/api/routes_runbook_trials.py`, `routes_runbooks.py`; `webui/src/soc/runbooks/**`;
`webui/src/soc/pages/Runbooks.tsx`; `webui/src/soc/pages/settings/runbooks.tsx`; `webui/src/lib/api-runbooks.ts`,
`webui/src/lib/types-runbooks.ts`; `docs/intelligence/runbooks.md`.

Shared contract files, additions next to related code only: `backend/app/models.py` (4.2),
`backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts` (4.8).

Small edits in files owned elsewhere or by no package (named to the orchestrator, 11.4 question 3):
`backend/app/agents/pipeline.py` (`_trial_snapshot`: the `run_id=` keyword, the TRIAL snapshot region, not EVR's
routing regions); `backend/app/state.py` (`_seed_demo_runbook_trial`, 6.5); `webui/src/soc/pages/AgentEffectiveness.tsx`
(the link row and its lazy import, after `AutoCloseReviewModule`); `webui/src/soc/nav-types.ts` (four optional
type-only `NavOpts` fields next to `id`, no runtime bytes); `backend/app/engine/runbook_runs.py` (one condition in
`case_runbooks_view`, 4.5).

New: `backend/app/engine/runbook_performance.py`; `webui/src/soc/runbooks/trial/{TrialOverview,
TrialOutcomes,TrialBreakdownsView,TrialOverTime,TrialSample,TrialCases,CaseInspector,TrialHistogram,TrialMatrix,
IntervalBar,MoveBackDialog,TrialChooser,useTrialTelemetry,csv}.tsx|ts`, `webui/src/soc/runbooks/library/TrialsPanel.tsx`,
`webui/src/soc/runbooks/performance/{PerformancePanel,usePerformance,explain}.tsx|ts`,
`webui/src/soc/runbooks/shared/TrialsLinkRow.tsx`; the tests of section 7.

Must not touch: `webui/src/soc/router.tsx` (no new hash keys this round), `engine/case_manager.py`, `engine/risk.py`,
`engine/signatures.py`, `engine/metrics.py`, `engine/stats.py`, `engine/case_aggregate.py` (the optional `runbook`
group of D8 is not built), `engine/demo_generator.py`, `config.py`, `constants.py`, `llm/gateway.py`,
`webui/src/lib/api-types.gen.ts` beyond what `npm run check:types` needs for these fields, UIF-owned primitives,
`Journal.md`, `CHANGELOG.md`, `docs/releases/**`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`.

## 10. Build split and priority order

**Part 1 (backend).** Models (4.2), eligibility (4.4), transitions and the return route with compensation (4.5),
shadow write points, the pipeline keyword and the reading notice (4.6.2), stats and telemetry (4.6, 4.7), store index,
`ensure_indexed` and day reads (4.9), overview with backfill, records filters and keyset cursor, preview estimates,
performance (4.10), audit catalogs, the runs offer condition, Demo (section 6), backend tests (section 7), `ruff`
fatal set. Hands to part 2: the merged models with `npm run check:types` passing for these fields; JSON samples
captured from the seeded Demo of `GET /runbooks/scanner-triage-tuned/trial`, `/trial/telemetry`, `/trial/records`,
`/trial/preview?mode=return` (for `brute-force-tuned`), `/trial/preview` (for `phishing-sender-checks`),
`/runbook-trials` and `/runbooks/brute-force-password-spray/performance`, saved as
`docs/research/2026-12-round19/runbook-trials/samples/*.json`; a list of every error code with its sentence; a note of
any deviation from this spec.

**Part 2 (Console and docs).** Types and API functions; editor affordances, chooser, navigation opts, dialogs (5.1,
5.4, 5.5); the Trial sub-views, inspector and Explain builders (5.2, 5.3); library panel, state cell, columns, row menu
(5.6); Performance (5.7); link row and Settings grouping (5.8); Console tests; `docs/intelligence/runbooks.md`:
"Review and publishing" lists five states (Draft, In review, In trial, Published, Retired) and the line "Draft, then In
review, then In trial, then Published; Move back to trial takes a published version's text back into trial"; the
Trials chapter replaces "A version goes from In trial to Published" with that path (there is no lifecycle diagram in
that page today, verified; this line is the lifecycle), adds "Moving a published version back to trial", "Reading the
telemetry" (each sub-view, the blinding rules in plain words), "All trials" (the library panel) and a Performance
section; then `python scripts/check_docs.py`, `npm run gen:console-map`, `scripts/build_app_knowledge.py --check`,
Demo screenshots, axe, gates and the stamped entry measurement.

**Priority order** (each part builds its share in this order; a later item never blocks an earlier one):
- **Must**: M1 entry points and reasons (5.1, incl. the Demo chooser and dialog); M2 Move back to trial with its
  transitions, compensation, audit, History and strip (4.4, 4.5, 5.4, 5.5); M3 cost withholding and the blinding rules,
  including the Round 17 `per_rule` and `incumbents` rows (4.1, 4.7); M4 the record fields and write points (4.6.2,
  4.9), which every later figure reads; M5 Overview additions (progress, banner, lines); M6 Cases filters, keyset
  cursor and the side-by-side inspector; M7 Trials panel, state cell, row menu and the Agent effectiveness link.
- **Should**: S1 Outcomes; S2 Sample and spend; S3 Over time with day series and snapshots; S4 the reading notice; S5
  Performance (D8 decided to build it); S6 library Completed and Median columns. Cutting a should item needs the
  orchestrator's agreement.
- **Could**: C1 Breakdowns beyond rule and guidance (severity, source, entity kind, tier) with Step use and Lookups by
  step; C2 the Cases CSV. A cut could item ships as a known limitation: C1 "Trial breakdowns by severity, source,
  entity kind and match tier, and step use, are not shown yet; the rule and guidance breakdowns are."; C2 "The trial's
  Cases table cannot be downloaded yet." The models of a cut item stay (the server may still send them).

## 11. Known limitations, deviations and what the records package needs

### 11.1 Limitations (for `docs/releases/known-limitations.md`, Version 0.2.1)

1. "Keep measuring after publish" (a holdback) is not built (D2).
2. No per-arm reasoning summary is stored (D6); the side-by-side shows each arm's figures, and the reasoning is read
   through the live case.
3. Step adherence is the tool kind a Lookup step names, not the step itself (row 12 phase 1; phase 2 needs an
   investigator output change and its own evaluation).
4. Live-arm calls and tokens are joined by case, surface, role and the run's time window and reconciled with the run's
   cost (the ledger has no run id); unreconciled ones read "not recorded". Records sampled before this round have no
   live calls, tokens, tools, severity, source or entity kind.
5. The reading over time shows only days on which a result or a view computed it; days with no computation are gaps,
   and days older than the 120-day ring lose their counts.
6. Every breakdown, day count, matrix and distribution leaves out the answers of cases still open or in review; trial
   spend is not shown by day for the same reason.
7. With No version meanwhile, the runbook (its Trial and Performance views included) is hidden from people without
   manage or publish permission until a version is published again.
8. A failed trial start after the library write is reverted in the same request; if the revert also fails, the live
   version stays withdrawn and the copy waits in review (the response says so); when the trial store cannot be read the
   response says it cannot tell whether the trial started, and a trial that could not be indexed is ended as Stopped.
9. Moving back to trial copies the live text to a new version number, since published versions never change.
10. Performance does not show the reason a run was abandoned or auto-close review grades per runbook, and
    matched-but-not-given counts are not shown.
11. Demo trial records are spread over the trial's 18 days for the charts; the seeded cases they link to were created
    at Demo start, and the Demo's daily snapshots use today's seeded labels, not the labels known on each day.
    As built (integration review DEMO-3): the records sit on the days their cases were created, most on the Demo's last
    day, and are never sampled before their case existed; the daily snapshots still use today's seeded labels.
12. Whole-trial totals (Round 17's spend, disagreements and reviews, and all trials' spend today) can be compared with
    the visible records to learn the summed cost or count of the hidden cases; never a single hidden case's answer
    while more than one case is hidden.
13. A filtered Cases list pages by a fixed order; a case whose classification arrives between two pages can be skipped
    on that pass (no case repeats).
14. A link typed or opened in a new tab opens the runbook on its default view, not on a named view or sub-view.
15. Trials ended before this round appear in the Trials panel once backfilled from their runbooks' trial history; a
    trial already trimmed from that history (more than 20 ended, or over 64 KiB) is not listed.

### 11.2 Deviations for the orchestrator's sign-off

- **D-a (D4 wording, TC-13).** D4 says "vN to in review"; this spec supersedes vN and copies its text to v(N+1), which
  goes into review and trial. Reason: published versions are immutable, and a Send back then edit on vN would rewrite
  published text in place (`runbook_catalog.py:951-973`). Side effects handled: runs on vN are not offered the identical
  copy (4.5), the strip never says "none yet" (5.5), History shows both versions (5.5). D4's write order and
  compensation are kept.
- **D-b (TRIAL ledger join, TC-05).** DECISIONS asks for the live investigation's surface and `run_id`; `UsageDoc` has
  no `run_id`, and stamping one needs `llm/gateway.py` and `UsageDoc` changes no package owns this round. The join uses
  the surface, the pipeline roles and the run's time window, then reconciles with the run's recorded cost (4.6.2,
  limitation 4). The audit-side tool counts do use `run_id`.

### 11.3 Records package needs

CHANGELOG entries (Start trial always present with reasons; Move back to trial; trial telemetry sub-views and the case
side-by-side; Trials panel; library Completed and Median columns; Performance view; Agent effectiveness link; the
reading notice; the Round 17 breakdowns now counting only cases that can be shown); a What's new highlight with
screenshots (chooser, Move back dialog, Outcomes, Over time, the case inspector, Trials panel, Performance); the
limitations above; AGENTS.md: section 4 (`routes_runbook_trials` new routes, `GET /api/runbook-trials`, `GET
/api/runbooks/{id}/performance`, `engine/runbook_performance.py`, the new audit actions, the `recent` index hint, the
`runbooks.md` lifecycle wording), the Round 19 bullet; HANDOFF and ROADMAP backlog (holdback, step adherence phase 2,
per-arm summary, a `run_id` on `UsageDoc` to replace the time-window join, typed deep links for runbook views); the
generated Help Center and knowledge files; the Journal entry returned with this spec.

### 11.4 Open questions for the orchestrator (each with the recommended answer)

1. Sign off deviation D-a (copy the live text to v(N+1) instead of moving vN to in review). Recommended: accept.
2. Sign off deviation D-b (the live arm's ledger join by surface, roles and the run's window, no `run_id`).
   Recommended: accept for this round; put a gateway-stamped `run_id` on `UsageDoc` in the backlog.
3. File permissions outside TRIAL's list: `webui/src/soc/nav-types.ts` (four type-only `NavOpts` fields next to `id`)
   and `backend/app/engine/runbook_runs.py` (one condition in `case_runbooks_view`), beside the already named
   `agents/pipeline.py`, `state.py` and `AgentEffectiveness.tsx` edits. Recommended: grant; `router.tsx` stays
   untouched, so TRIAL needs no entry-byte allocation.
4. The Round 17 `per_rule` and `incumbents` rows change meaning (answers over cases that can be shown; incumbent
   `waiting` always 0, the Console column becomes Hidden). Recommended: accept, since the new attribute filters would
   otherwise make them an exact leak of open cases' answers.

## 12. Critique resolution

| Id | Resolution |
|---|---|
| TC-01 | Accepted. Breakdown answer fields (`discordant`, `trial_right`, `normal_right`, `unlabelled`, `normal_close`, `trial_close`) are over unblinded paired only, with `paired`, `blinded` and `shown`; `withheld` and `waiting` dropped from the new row; the Round 17 `per_rule` and `incumbents` rows moved to the same rule (incumbent `waiting` always 0 for one release, Console column Hidden); row 4 unblinded with `verdict_decision_hidden`; day spend dropped; 4.7 rewritten with an explicit whole-trial-totals list; differencing test added (4.6, 4.7, 7; limitation 12). |
| TC-02 | Accepted. `RunbookTrialCountersView` with nullable costs, `withhold_counter_costs` in `build_view`; every cost field listed in 4.1; a recursive cost-withholding test (7). |
| TC-03 | Accepted, preferred option: in-memory `NavOpts` (`runbookView`, `trialTab`, `runbookAction`, `runbookPanel`), hrefs with `id` only, `router.tsx` untouched, `nav-types.ts` type-only (11.4 question 3); action cleared after use; reload tests (5, 7; limitation 14). |
| TC-04 | Accepted. Re-read of the trial document after (b) fails, `ensure_indexed`, an explicit `stopped` end with a note, `trial: not_started|unknown`, `AuditUnavailableError` on the revert caught as a failed revert, stale revision in (a) mapped to `409 runbook_conflict`; fault-injection tests (4.5, 7). |
| TC-05 | Accepted. Surface filter `surface == snapshot.source_surface` added; the time window recorded as deviation D-b and limitation 4; a test with a case-chat row and a `runbook_trial` row inside the window (4.6.2, 11.2, 7). |
| TC-06 | Accepted. `needed_c_for_ahead` = max(p rule, 10 - b) before the target; Trial behind has its own sentence and `needed_b_for_behind`; values pinned before and after the target (verified offline: 10, 11, 13 and 6, 8, 10) (4.6, 5.2, 5.3, 7). |
| TC-07 | Accepted. Arm view gains confidence, risk, seconds, calls, tokens, tool steps and tools; record view gains day, tier, severity, source, entity kind and lookups (hidden while blinded, since a dry run implies the normal path did not close); a UIF inspector sheet with two columns (4.2, 5.2). |
| TC-08 | Accepted. `hidden_by_blinding` = blinded records matching the attribute filters, independent of answer filters; `people=waiting` = `blinded(label)`; tests for both (4.1, 7). |
| TC-09 | Accepted. In Demo the chooser and the dialog open with the preview; submits held back behind `DemoNotice`; 5.1 row, 5.4, test and axe on the dialog in Demo (5.1, 5.4, 7). |
| TC-10 | Accepted. Performance and its segment for any runbook with a version that has `published_at`; a line for a runbook with no live version; test after Move back with `none` (4.1, 5.1, 5.7, 7). |
| TC-11 | Accepted. 5.3 rows added for the meters, needed counts, paired difference, bins, risk differs, limits, skips, spend rows, people resolve, the inspector, the estimates, the library columns and every Performance figure; `performance/__tests__/explain.test.ts`; acceptance 3 covers 4.10. |
| TC-12 | Accepted. Section 10 has a must, should, could order with the limitation sentence for each could item; Performance kept as should because D8 decided to build it. |
| TC-13 | Accepted. Flagged as deviation D-a; the newer-version offer suppressed when the live hash equals the run's snapshot hash (one condition in `engine/runbook_runs.py`, 11.4 question 3); the strip reads "none, v{N} moved back to trial on {date}" (4.5, 5.5, 11.2). |
| TC-14 | Accepted. Over time caption and "Spent today (UTC)"; Settings caption names the UTC day (5.2, 5.3, 5.8). |
| TC-15 | Accepted. A filtered request does one bulk label read; the cursor is a keyset on immutable sort keys bound to the filter hash (no repeats, a skipped case possible: limitation 13); read counts in acceptance 5 (4.1, 7). |
| TC-16 | Accepted. `return_eligibility` passes `version=doc.next_version_number()`; boundary test (4.4, 7). |
| TC-17 | Accepted. One-time backfill of `recent` from the library's operator runbooks' trial documents when the key is absent; `_set_index` keeps `recent` (4.1, 4.9; limitation 15). |
| TC-18 | Accepted. `TrialHistogram` is a Recharts grouped `BarChart` in the trial chunk following the kit's rules; no deviation (5). |
| TC-19 | Accepted. Caveat on the interval bars and the paired difference line and figure (4.2, 5.2, 5.3). |
| TC-20 | Accepted. Completed and Median to complete columns from the existing metrics response, sortable (5.6). |
| TC-21 | Accepted. Applies when collapsed to one line in Trial and Performance, one sticky control band; reading above the fold at 1440x900 in acceptance 9 (5.1). |
| TC-22 | Accepted, re-measured. Write-time clamps for case number, status, path and counts; tool steps derived, not stored; inputs stated: 2,049 B with 64-character ids (2,113 B with 128, which spills to the next page as long rules do); TrialDoc at least 10 ended with 500-character notes, 6 with 5,000 (the earlier "12" did not hold at maximal maps), all 20 typical (4.3, 4.9). |
| TC-23 | Accepted. `ended` and `sampling_stopped` projections with `sampling_stopped_reason` and sentences (4.2, 4.6, 5.2). |
| TC-24 | Accepted. The `trial_limit` and `trial_state` races answer `409` with the pre-checks' codes and `reverted`; `503 runbook_trial_not_started` only for the store cause (4.5). |
| TC-25 | Accepted. Read-count assertions; wall clock printed as a note (7). |
| TC-26 | Accepted. The server sends `label` and `source_label`, display names only for `sources:read`, else the id; the Console never reads `/api/sources` here (4.2, 5.2). |
| TC-27 | Accepted. `DemoNotice`, shared `DataTable` (density), and the matrix count on the card surface with a solid-token bar instead of opacity shading, so no unmeasured colour pair (5, 5.2). |
| TC-28 | Accepted. Reading-change Inbox notice (4.6.2, should); banner link to the trial vN was published from (`published_from_trial`, must); client-side CSV of the filtered Cases table with Hidden cells (could). |
| TC-29 | Accepted. A second display-only runbook with an eligible draft shows the draft path; the snapshot caveat added to limitation 11 (6). |
| TC-30 | Accepted. Retire listed for both meanwhile states; the discard summary carries the retire sentence and `retired_version`; the live version's Restore item carries the `same_as_live` note (4.5, 4.8, 5.5). |
