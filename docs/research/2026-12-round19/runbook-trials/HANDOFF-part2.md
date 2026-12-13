# Round 19 TRIAL: part 1 (backend) hand-off to part 2 (Console and docs)

Branch `r19/trial`, from `c7088cbd` (the Round 19 specifications). This page is what part 2 builds on: what the
backend now serves, the exact wire shapes (with JSON samples captured from the seeded Demo), every error code with its
sentence, every deviation from `SPEC.md` with its reason, what is cut, and what part 2 must do. `SPEC.md` stays
binding for part 2; where this page and the spec differ, this page records what the backend actually does.

## 1. What exists

All of SPEC section 10 part 1, in must, should and could order; nothing on the backend side is cut.

| Area (SPEC) | Where | What |
|---|---|---|
| Models (4.2) | `backend/app/models.py` | Every new and changed field and class, each beside its related class. Console mirrors in `webui/src/lib/types-runbooks.ts`, pinned in `types-contract-pins.ts`; `npm run check:types` reports no drift. |
| Eligibility (4.4) | `engine/runbook_trial.py` | `trial_eligibility(..., content_hash=, live_hash=)` refuses `same_as_live`; `return_eligibility(doc, prefs=, active_trial=, meanwhile_hash=)` with `builtin`, `not_published`, `has_working_version`, `trial_running`, then the start rules on the live text as version N+1. |
| Move back to trial (4.5) | `engine/runbook_catalog.py`, `api/routes_runbook_trials.py` | `t_return_to_trial`, `t_undo_return_to_trial`, `previous_published`, `previous_invalid`; the route with pre-checks 1 to 14, library write first, then the trial, then the re-read, `ensure_indexed`, the explicit Stopped end and the audited revert. Discarding a copied draft with nothing live retires the withdrawn version (`discard_retired_version`). |
| Runs offer (D30) | `engine/runbook_runs.py` | A run on vN is not offered the newer version when its text is identical (`_same_text`). |
| Record fields and write points (4.6.2) | `engine/runbook_trial_shadow.py`, `agents/pipeline.py` | `TrialSnapshot.run_id` (one keyword in `_trial_snapshot`); severity, source id, entity kind on every new record; live calls, tokens (ledger join, D29) and tools (audit rows by `run_id`); trial tools; counters `spend_usd`, `models`, `roles`, `lookup_steps`; `reading_at`; day snapshots. |
| Reading notice (S4) | `engine/runbook_trial_shadow.py` `notify_reading`, `routes_runbook_trials._record_progress` | One Inbox notice to a starter who can open the Trial view when the stored reading moves into Trial ahead, Trial behind or No clear difference. |
| Stats and telemetry (4.6, 4.7) | `engine/runbook_trial_stats.py` | `meta_view`, `withhold_counter_costs`, `progress_of`, `distribution`, `breakdown`, `day_points`, `telemetry`, `needed_for_ahead`, `needed_for_behind`; blinding in `blind()` and the Round 17 `per_rule` and `incumbents` rows (D31). |
| Store (4.9) | `stores/runbook_trials.py` | Index `recent` hint (90 days, at most 50), `ensure_indexed`, `load_days` (eight reads at a time), `DayDoc.foreign`. |
| Routes (4.1) | `api/routes_runbook_trials.py`, `api/routes_runbooks.py` | Telemetry, records filters with the keyset cursor v2, preview `mode` and estimates, return-to-trial, `GET /runbook-trials` with its one-time backfill, Performance, publish storing the final reading, detail `return_to_trial` and the version list fields. |
| Performance (4.10, S5) | `engine/runbook_performance.py` (new) | Pure `fold` and the async `performance` reader. |
| Audit (4.8) | `backend/app/audit/event_categories.json`, `webui/src/soc/components/audit/events.ts` | Four actions beside `runbook.trial_stop_failed` (section 5 below). |
| Demo (6) | `engine/demo_runbook_trial.py`, `state.py` | Records over the 18 days, day documents with skips and snapshots, the new record fields and counters, the two display-only runbooks `brute-force-tuned` and `phishing-sender-checks` in `DemoRunbookLibraryView(display_only=...)`. |
| Could C1 | stats and telemetry | Breakdowns by severity, source, entity kind and tier, Step use and Lookups by step are all served. C2 (the Cases CSV) is Console only. |

## 2. Wire shapes and samples

Every sample below was captured from the seeded Demo signed in as `Admin` (a Super admin, so every cost field is
present). They live in `samples/` beside this page.

As built (integration review DEMO-3 and BE-SEAM-7): the samples predate two fixes and were not captured again, since no
script in the repository produces them. The Demo trial's daily cap is now its capped day's separate investigations (28
on the seeded Demo, where `trial-scanner-triage-tuned.json` and `trial-telemetry-scanner-triage-tuned.json` read
`max_cases_per_day` 60), its records sit on the days their cases were created (never before), and its skips and cap
day fall on days with records, so the day fields and per-day counts in those two samples and in
`trial-records-*.json` differ from today's Demo. The Start trial and Move back previews leave open Event activity out
of their read, population, pace and median cost, so the two `trial-preview-*.json` figures can differ too. The shapes
are unchanged.

| Request | Sample | Console type |
|---|---|---|
| `GET /api/runbooks/scanner-triage-tuned/trial` | `samples/trial-scanner-triage-tuned.json` | `RunbookTrialView` |
| `GET /api/runbooks/scanner-triage-tuned/trial/telemetry` | `samples/trial-telemetry-scanner-triage-tuned.json` | `RunbookTrialTelemetry` |
| `GET /api/runbooks/scanner-triage-tuned/trial/records` | `samples/trial-records-scanner-triage-tuned.json` | `RunbookTrialRecordsPage` |
| `GET /api/runbooks/scanner-triage-tuned/trial/records?disagreement=true` | `samples/trial-records-disagreement-scanner-triage-tuned.json` | `RunbookTrialRecordsPage` |
| `GET /api/runbooks/brute-force-tuned/trial/preview?mode=return` | `samples/trial-preview-return-brute-force-tuned.json` | `RunbookTrialPreview` |
| `GET /api/runbooks/phishing-sender-checks/trial/preview` | `samples/trial-preview-start-phishing-sender-checks.json` | `RunbookTrialPreview` |
| `GET /api/runbook-trials` | `samples/runbook-trials.json` | `RunbookTrialsOverview` |
| `GET /api/runbooks/brute-force-password-spray/performance` | `samples/performance-brute-force-password-spray.json` | `RunbookPerformance` |
| `GET /api/runbooks/brute-force-tuned` | `samples/runbook-detail-brute-force-tuned.json` | `RunbookDetail` |

### 2.1 `GET /runbooks/{id}/trial` (changed)

- `trial.counters` is now `RunbookTrialCountersView` (the Round 17 counters plus `spend_usd`, `lookup_steps` (step id
  to `{ok, empty, partial, error, not_applicable}`, at most 12 steps then `other`), `models` and `roles` (name to
  `{calls, tokens, cost_usd}`, at most 8 models then `other`)). Each `cost_usd` and `spend_usd` is `null` without
  `cost:view`. `RunbookTrialCounters` stays as a type alias of the view.
- `trial` adds `reading_at`, `origin` (`start` or `returned`), `returned_from_version`, `meanwhile`
  (`previous` or `none`), `restored_version`, `published_from_trial` (the trial id whose publish made the returned
  version live, for the banner link).
- `progress` (`RunbookTrialProgress`): from the Demo, `paired 31`, `per_day 1.7143` over `window_days 7`,
  `remaining_pairs 69`, `projection "on_track"`, `projected_target_day "2027-01-23"`, `min_days_day`,
  `sampling_ends_day`, `classified 1` of `classified_needed 10`, `smallest_one_sided 8`, `needed_c_for_ahead 11`,
  `needed_b_for_behind 8`, `alpha 0.01`, `interim true`, `disagreement_rate` (a share). `projection` is one of
  `ended`, `sampling_stopped` (with `sampling_stopped_reason` `record_bound` or `max_days`), `reached`,
  `no_recent_pairs`, `after_max_days` (with `projected_paired_at_end`) or `on_track`. `needed_*` is `null` when not
  found within b + 2,000.
- `per_rule` and `incumbents` rows (D31): `trial_right`, `normal_right`, `discordant`, `unlabelled` and the close
  counts are over cases that can be shown; the row adds `blinded` (the hidden ones); incumbent `waiting` is always 0
  for this release. The Console column becomes Hidden and reads `blinded`.

### 2.2 `GET /runbooks/{id}/trial/telemetry?trial_id=` (new)

`trial_id` is optional (the current trial, else the newest ended). With no trial: `200` with `trial_id: ""` and empty
sections. Sections, in the order the Trial sub-views read them:

- `paired`, `blinded`; `funnel`: steps `matched`, `sampled`, `identical`, `recorded`, `not_recorded`, `left_out`,
  `running`, `not_consulted`, `paired`, `disagreed`, `classified`, each `{key, count, of, reasons}` (`of` is the
  step's denominator, `null` for `matched`; `reasons` is a name to count map: skip reasons on `sampled`, exclusion
  reasons on `left_out`, `waiting` and `unlabelled` on `classified`).
- `normal_outcomes`, `trial_outcomes` (`RunbookTrialOutcomeArm`, the 2x2 over classified paired with
  `missed_threat_rate` and `extra_work_rate` as shares), `paired_difference` (`b`, `c`, `classified`, `difference`).
- `verdict_decision` (four cells) with `verdict_decision_hidden`; `action_matrix` (3x3) and `verdict_matrix` (4x4)
  as cell lists with `matrix_n` and `matrix_hidden`.
- `distributions`: one per `metric` in `seconds`, `cost_usd`, `confidence`, `risk_score`, `calls`, `tokens`,
  `tool_steps`, each `{metric, n_normal, n_trial, missing_normal, missing_trial, p50_normal, p90_normal, p50_trial,
  p90_trial, bins}`. `p50` is given from 3 values, `p90` from 10 (else `null`). Bin edges are lower inclusive, upper
  exclusive, the last bin open (confidence and risk score close at the top of their scale). Without `cost:view` the
  `cost_usd` entry is left out entirely.
- `calibration` (per confidence bin over classified paired), `risk_differs` (unblinded paired with a difference over
  0.5).
- `tools` (per tool kind `es_query`, `enrich`, `rag_retrieve`, `other`: `normal_cases` and `trial_cases` shares and
  the call sums), `step_use` (each Lookup step: `lookup_tool`, `investigator_tool` or `null`, `used` share or `null`),
  `lookups` (per Lookup step: the dry-run status counts, titles from the version).
- `breakdowns`: keys `rule`, `severity`, `source`, `entity_kind`, `tier`, `incumbent`; each row `{key, label,
  paired, blinded, shown, discordant, trial_right, normal_right, unlabelled, normal_close, trial_close}`. A record
  without the value is under `not_recorded`. `label` is the key except `source`, where it is the source's display name
  for a viewer with `sources:read` (the Demo sources are named too). Rule rows sorted by paired then rule, at most 500
  (`rules_total`, `rules_truncated`).
- `days` (`RunbookTrialDayPoint` per operator day, newest 90, `days_truncated`): ring fields (`population`, `sampled`,
  `shadows`, `identical`, `skipped`, `cap_reached`, `in_ring`), record fields (`recorded`, `paired`, `excluded`,
  `blinded`, `discordant`) and the stored snapshot (`reading`, `reading_paired`, `b`, `c`; `null` on a day with no
  computation). `day_zone` (fix round) names the operator zone the days are in (`SlaPolicy.timezone`, "UTC" when unset);
  the Over time caption prints it.
- `spend` (`spend_usd`, `per_paired_usd`, `projected_to_target_usd`, `by_model`, `by_role`), `limits`
  (`trials_spent_today_usd`, `daily_spend_usd`, `budget_headroom`, `max_cases_per_day`, `max_shadow_runs_per_day`,
  `cap_days`, `skips`), `reviews` (`requested`, `pending`, `completed`, `expired`, `classifications`, `trial_right`,
  `normal_right`), `people_resolve` (a distribution of resolve seconds), `test` (the Round 17 `RunbookTrialTest`).
- `cost_withheld` is `true` and every cost figure is `null` (or left out, for the `cost_usd` distribution) without
  `cost:view`.

A share (`RunbookTrialShare`) always carries `count`, `of` and `minimum` (30); `rate` and `interval` are `null` below
the minimum. The Console shows "{count} of {of}" there, never a rate.

### 2.3 `GET /runbooks/{id}/trial/records` (changed)

Each record adds `day` (operator day), `tier`, `severity`, `source_id`, `source_label`, `entity_kind`, `lookups`
(`null` while hidden); each arm adds `confidence`, `risk_score`, `seconds`, `calls`, `tokens`, `tool_steps`, `tools`.
A hidden record (`hidden: "until_closed"`, while the case is open or its review is pending) has every arm figure
`null`, and `people` and `review_requested` are `null` too. Records sampled before
this round have `null` for every new field.

Query parameters (each optional, at most once):

| Parameter | Values |
|---|---|
| `rule` | exact rule identity, at most 256 characters |
| `day` | `YYYY-MM-DD` |
| `incumbent` | `none`, `earlier_version`, `other_runbook` |
| `severity`, `source_id`, `entity_kind` | at most 16, 64 and 32 characters; `not_recorded` matches records without the value |
| `tier` | `0` to `3` |
| `people` | `false_positive`, `true_positive`, `waiting`, `unlabelled` |
| `excluded` | `true`, `false`, or an exclusion reason |
| `disagreement` | `true`, `false` |
| `normal_action`, `trial_action` | `close`, `escalate`, `person` |
| `verdict_cell` | `<normal>:<trial>` over `FALSE_POSITIVE`, `TRUE_POSITIVE`, `NEEDS_HUMAN`, `none` |
| `sort` | `newest` (default), `oldest`, `rule`, `case` |
| `cursor` | the previous page's `next_cursor`, with the same filters and sort |

The page adds `filtered_total` and `hidden_by_blinding`. `RunbookTrialRecordsQuery` in `types-runbooks.ts` mirrors the
parameters. The cursor is bound to the trial, the viewer, the Demo run and the filter and sort hash: changing any
filter or the sort must drop the cursor, or the next read answers `400 runbook_trial_cursor_invalid`. In the Demo
sample, `disagreement=true` returns 2 records with `filtered_total 2` and `hidden_by_blinding 1` (the funnel's
`disagreed 3` counts the hidden one).

### 2.4 `GET /runbooks/{id}/trial/preview?mode=start|return&meanwhile=previous|none` (changed)

Adds `estimated_paired_per_day`, `estimated_days`, `median_case_cost_usd` and `estimated_cost_usd` (both `null`
without `cost:view`), and for `mode=return`: `live_version`, `open_runs_on_live` (`null` for a viewer who cannot read
case figures) and `meanwhile_options` (two `RunbookReturnMeanwhileOption`: `previous` and `none`, each with
`available`, `version`, `published_at`, `published_by`, `over_guidance_budget`, `invalid`, `same_as_live`,
`builtin_matches_again`, `builtin_title` and a plain `message`). `version` is the trial version's number (N+1 for a
return). `eligibility` under `mode=return` is the return eligibility for the chosen `meanwhile`.

The estimates use the settings' default target and minimum days (`settings.target_pairs`, `settings.min_days`) and
the daily cap; the Console recomputes `estimated_days` and `estimated_cost_usd` when the dialog changes the target or
the minimum: `days = max(min_days, ceil(target / estimated_paired_per_day))`, `cost = median_case_cost_usd x target`.
`estimated_days` is `null` when `estimated_paired_per_day` is 0.

In the Demo both previews read `matched 0` (so the estimates are `null`): the two display-only copies keep the
built-ins' rule ids, which no seeded Demo case carries (the Demo cases use the storyline's `demo_*` and `LP-*` rules).
That is the honest result, and the dialog's "no case of the last 30 days" state is what the screenshot shows. The
scanner trial's preview reads `matched 36` and `estimated_days 84` if part 2 needs a filled example.

### 2.5 `POST /runbooks/{id}/return-to-trial` (new)

Body `RunbookReturnToTrialBody`:

```json
{"expected_revision": 3, "version": 2, "content_hash": "<the live version's content_hash>",
 "meanwhile": "previous", "reason": "Lockout checks miss service accounts", "target_pairs": 100, "min_days": 14}
```

`target_pairs` and `min_days` are optional (the settings' values when absent). Answers `200 RunbookDetail` with
`trial` set and `trial_eligibility` and `return_to_trial` `null`. In Demo Mode it answers `409 runbook_demo_readonly`
(the dialog's submit is held back there).

### 2.6 `GET /runbook-trials` (new)

`{trials, running, max_active_trials, cost_withheld, generated_at}`; each `RunbookTrialListItem` has `runbook_id`,
`title`, `origin`, `trial_id`, `version`, `trial_origin` (`start` or `returned`), `returned_from_version` (fix round:
the published version a moved-back trial copied, `null` otherwise), `phase`, `started_at`,
`started_by`, `ended_at`, `ended_by`, `end_reason`, `reading`, `paired`, `reading_at`, `target_pairs`, `min_days`,
`days_running`, `spend_usd` (`null` without `cost:view`; 0 for a trial started before this round) and `live_version`.
Running first, then ended in the last 90 days newest first, at most 25 ended.

### 2.7 `GET /runbooks/{id}/performance?window=now-30d` (new)

`{runbook_id, window_label, partial, generated_at, runs, by_version, attached_by, phases, steps, guided, cohorts}`.
`runs` and each `by_version` row: `version` (0 for the whole), `started`, `completed`, `abandoned`, `active`,
`median_minutes`, `p90_minutes` (`null` below 10 completed runs), `guided_cases`, `auto_closed`, `escalated`,
`left_for_person`. `attached_by`: `rule`, `fallback`, `person`, `suggestion`. `phases`: per phase `median_minutes`
and `runs`. `steps`: per step `median_minutes`, `done`, `skipped`. `guided`: `cases`, `verdicts`, `auto_closed`,
`escalated`, `left_for_person`, `classified`, `people_false_positive`, `people_threat`, `agreed` (a share),
`auto_closed_threats`, `mttr_p50_minutes`, `mttr_cases`. `cohorts`: `with_completed_run` and `without` (`cases`,
`mttr_p50_minutes`) and `note: "comparison, not cause"`. No cost field. The Demo's `brute-force-tuned` reads
`runs.started 0` (the "No run of this runbook started in this window." state).

### 2.8 `GET /runbooks/{id}` (changed) and `DELETE /runbooks/{id}/draft`

- `return_to_trial` (`RunbookTrialEligibility`) is set for a holder of `runbooks:publish` on an operator runbook with a
  live version while no trial runs (while one runs, `trial` is set and both eligibilities are `null`, as for
  `trial_eligibility` since Round 17). It is computed without the meanwhile choice.
- Each version in `versions` adds `withdrawn_by`, `withdrawn_at`, `withdrawn_reason`, `reinstated_by`,
  `reinstated_at`, `copied_from` (History and the governance strip read them).
- `summary.trial` (`RunbookTrialSummary`) adds `target_pairs`, `min_days`, `origin`, `reading_at`.
- Discarding the draft of a copied version when nothing is live, retired or in progress also retires the withdrawn
  version; the audit summary then adds "The withdrawn version v{n} is now retired, so the runbook can be restored." and
  `tool_input.retired_version`.

## 3. Error codes and their sentences

Reads (`/trial`, `/trial/telemetry`, `/trial/records`, `/trial/preview`, `/runbook-trials`, `/performance`):

| Status and code | When | Sentence |
|---|---|---|
| `409 runbook_scope_unsupported` | row-level data scope (trial reads) | "Trial figures are hidden while row-level data scope is on." |
| `409 runbook_scope_unsupported` | row-level data scope (Performance) | "Runbook figures are hidden while row-level data scope is on." |
| `404 runbook_not_found` | the viewer may not see the runbook (trial reads; the preview without `runbooks:manage` or `runbooks:publish`) | "This runbook does not exist, or you cannot see it." |
| `404 runbook_not_found` | Performance of a runbook never published | "This runbook does not exist or you cannot see it." |
| `503 runbook_trial_unavailable` | records, cases, review ledger or index unreadable | "The trial could not be read right now. Try again." |
| `422 runbook_invalid` | a records filter given twice | "Give {name} at most once." |
| `422 runbook_invalid` | a records filter value not understood | "{name} is not a value this list understands." |
| `400 runbook_trial_cursor_invalid` | a version 1 cursor, another filter hash, another viewer or Demo run, or an unknown `after` | "That cursor is not one this server issued." |
| `400 runbook_window_invalid` | Performance window not understood | "window is not a time window this endpoint understands; use all, a relative window such as now-30d, a calendar period such as this_month, or a range such as 2026-10-01..2026-10-26" (the existing `/runbooks/metrics` sentence) |
| `503 runbook_store_unavailable` | Performance: the ledger or the cases unreadable | "The runbook library could not be read or saved right now. Try again." |

`POST /runbooks/{id}/return-to-trial`, in check order; a refusal before the write writes no audit row:

| # | Status and code | Sentence |
|---|---|---|
| 1 | `409 runbook_demo_readonly` | "Runbooks cannot be edited in Demo Mode." |
| 2 | `422 runbook_trial_ineligible`, `reason: builtin` | "Built-in runbooks cannot be trialled directly. Duplicate it to customise, then trial your copy." |
| 3 | `422 runbook_invalid` | "Give a reason for moving this version back to trial." |
| 4 | `404 runbook_not_found` | "This runbook does not exist or you cannot see it." |
| 5 | `409 runbook_conflict` with `latest` | "Someone else changed this runbook. Reload it to see their changes." |
| 6 | `409 runbook_state` | "Only the live version can be moved back to trial." |
| 7 | `409 runbook_conflict` | "This version changed after you reviewed it. Reload it and review it again." |
| 8 | `409 runbook_state` | "This runbook has a draft or a version in review. Discard it, or publish it, before moving the live version back to trial." |
| 9 | `409 runbook_trial_state` | "This runbook already has a trial running." |
| 10 | `409 runbook_state` | "There is no earlier published version to make live. Choose No version meanwhile." |
| 11 | `422 runbook_invalid` with `issues` | "Version {k} has problems to fix, so it cannot be made live again. Choose No version meanwhile." |
| 12 | `422 runbook_trial_ineligible` with `reason`, `message` | the reason's sentence (below) |
| 13 | `409 runbook_trial_limit` | "{n} trials are already running, the most Settings allows. Stop one first." |
| 14 | `503 runbook_trial_unavailable` | "The trial store could not be read right now." |

After the library write, when the trial cannot start, the answer is `409 runbook_trial_limit`, `409
runbook_trial_state` or `503 runbook_trial_not_started` (by the cause), and its `detail` is `{code, message,
reverted, trial, cause, trial_ended}` (`trial` is `not_started` or `unknown`; `cause` is `trial_limit`,
`trial_state` or `trial_store`). The message is one of:

- reverted: "The trial could not start, so nothing changed: version {N} is still live. Try again."
- not reverted, trial store unreadable: "The trial store could not be read, so this page cannot tell whether the trial
  started. Version {N+1} is in review and version {N} is no longer live. Reload this runbook to see its state."
- not reverted: "The trial could not start. Version {N+1} is in review and version {N} is no longer live; version {k}
  is live." (or "no version of this runbook is live") "Start its trial from this page, or publish it."

A trial that started but could not be indexed is ended as Stopped with the note "The trial could not be added to the
running trials, so it was stopped before it sampled a case."

Eligibility reasons new this round (in `trial_eligibility`, `return_to_trial`, the preview and both POSTs):

| Reason | Sentence |
|---|---|
| `same_as_live` | "This version's text is the live version's, so both investigations would get the same guidance." |
| `has_working_version` | "This runbook has a draft or a version in review. Discard it, or publish it, before moving the live version back to trial." |
| `trial_running` | "A trial is already running on this runbook. Stop it first." |
| `not_published` | "Only a published version can be moved back to trial." |

`POST /runbooks/{id}/trial` (Start trial) now also refuses `422 runbook_trial_ineligible` with `same_as_live`.

Meanwhile option messages (`meanwhile_options[*].message`):

| Option | When | Message |
|---|---|---|
| `previous` | available | "It becomes live again." (over the guidance limit, it adds " It is over the investigator guidance limit, so people can follow it but the investigator is not given it.") |
| `previous` | no earlier published version (`available: false`) | "There is no earlier published version to make live." |
| `previous` | that version has problems (`invalid`, `available: false`) | "Version {k} has problems to fix, so it cannot be made live again." |
| `previous` | its text is the live text (`same_as_live`, `available: false`) | the `same_as_live` sentence above |
| `none` | the runbook replaces a built-in | "The built-in runbook {title} matches these cases again." |
| `none` | otherwise | "Another runbook, the fallback, or no runbook applies, as for any case this runbook does not match." |

`none` is available whenever a version is live. The option carries the facts (`version`, `published_at`, `published_by`, `invalid`, `over_guidance_budget`, `same_as_live`,
`builtin_matches_again`, `builtin_title`); the dialog composes "Published {date} by {name}" and the warnings from
them, so the server sentences carry no formatted date.

The reading notice (Inbox, event `reading`): title "Trial of {runbook_id} v{n} now reads {Reading}" with {Reading} one
of "Trial ahead", "Trial behind", "No clear difference"; body "Open the runbook to read why."

## 4. Audit

Catalog entries in both catalogs, category `config`, beside `runbook.trial_stop_failed`:

| Action | Label | Row |
|---|---|---|
| `runbook.returned_to_trial` | Runbook moved back to trial | `tool_input`: `runbook_id`, `trial_id`, `version` (N+1), `copied_from` (N), `content_hash`, `meanwhile`, `restored_version`, `reason`, `settings`, `published_from_trial`; `changes` with the state moves, the live content hash and `withdrawn_reason`. |
| `runbook.return_to_trial_failed` | Runbook move back to trial failed | the outer failure row (no `tool_input`, see deviation 3). |
| `runbook.return_to_trial_reverted` | Runbook move back to trial reverted | `tool_input`: `runbook_id`, `trial_id`, `version`, `copied_from`, `restored_version`, `cause`, `trial_ended`. |
| `runbook.return_to_trial_revert_failed` | Runbook move back to trial not reverted | the revert's failure row. |

`backend/tests/test_round14_runbook_event_labels.py` now maps the two explicit failure actions (`failure=`) to their
action's category, so its undeclared-action check holds.

## 5. Deviations from the spec, with reasons

1. **D-a and D-b** are accepted by D28 and D29 as written in SPEC 11.2; nothing further.
2. **D31** is built as decided. No Round 17 test pinned the changed meanings, so none needed a re-pin;
   `test_round19_trial_blinding.py` pins the new ones.
3. **The outer failure row carries no `tool_input`.** `audited_write` writes its failure row without `tool_input` (a
   shared helper this package does not own), so `trial_ended` is recorded on the revert row's `tool_input` and in the
   response `detail` rather than on `runbook.return_to_trial_failed`.
4. **Answer filters and `hidden_by_blinding` consider paired records only.** A record that is not paired (identical by
   construction, left out or still running) has no pair of answers to compare, so an answer filter never matches it
   and it is never counted as hidden.
5. **`not_recorded` is a breakdown key and a filter value** for records without severity, source or entity kind (all
   records sampled before this round). The incumbent breakdown's key is the incumbent kind (`none`,
   `earlier_version`, `other_runbook`).
6. **`return_to_trial` is `null` while a trial runs**, like `trial_eligibility` since Round 17 (the Console reads
   `trial`). The `trial_running` reason therefore reaches the Console only through the preview and the POST.
7. **Preview estimates use the settings' defaults**; the dialog recomputes them for a changed target or minimum
   (section 2.4).
8. **Option messages carry no formatted date**; the Console formats `published_at` with the operator time zone.
9. **TrialDoc bound.** With every skip reason and every exclusion reason counted (14 and 12 names) and 5,000-character
   end notes, the 64 KiB trial document keeps 5 ended trials in its history, not the 6 the spec estimated; with
   500-character notes it keeps 10, and with half the reasons it keeps 6. `test_round19_trial_record_fields.py` pins
   the three cases. The older entries are trimmed as before (limitation 15 covers the Trials panel).
10. **Record size.** The measured worst-case record is 1,997 bytes (2,125 with 128-character ids), inside the 2,097
    bytes the page bound assumes; the spec's 2,049 estimate was a little high.
11. **Trials overview self-heal.** `GET /runbook-trials` ends an expired running trial on read through the existing
    `trial_summaries` path, so a trial past its maximum days is listed as ended.
12. **Overview spend** is `counters.spend_usd`, 0 for a trial started before this round (its spend was never counted
    per trial).
13. **Demo live tools** are derived from the Demo record (`{"es_query": 2, "enrich": 1}`), not from audit rows (the
    Demo writes none for its seeded runs); the Demo's `limits.trials_spent_today_usd` is 0.
14. **Demo source names.** In Demo Mode the source label comes from the seeded Demo sources' names
    (`DEMO_SOURCE_NAMES`), since the Demo sources are not in the stored `sources` list.
15. **Preview visibility.** A viewer who cannot see unpublished versions (no `runbooks:manage` or `runbooks:publish`)
    gets 404 for `mode=return` as for `mode=start`, since both describe text that is not published.

## 6. Cut, and why

Nothing on the backend side. Every must, should and could item of part 1 is built. C2 (the Cases CSV) has no backend
part. The spec's own exclusions stand: no holdback (D2), no per-arm reasoning summary (D6), step adherence phase 1
only, no `run_id` on `UsageDoc` (D29), no `runbook` group in `case_aggregate` (D8).

## 7. What part 2 must do

1. **API functions** in `webui/src/lib/api-runbooks.ts` (the types already exist in `types-runbooks.ts`):
   `getRunbookTrialTelemetry(runbookId, trialId?)`, extend `getRunbookTrialRecords(runbookId, query:
   RunbookTrialRecordsQuery)`, extend `getRunbookTrialPreview(runbookId, {mode, meanwhile})`,
   `returnRunbookToTrial(runbookId, body: RunbookReturnToTrialBody)`, `getRunbookTrials()`,
   `getRunbookPerformance(runbookId, window)`. Keep the existing callers working (the records and preview functions
   gain optional arguments).
2. **Section 10 part 2 of the spec, in its priority order**: the editor affordances, chooser, navigation opts and
   dialogs (5.1, 5.4, 5.5, with D30's four type-only `NavOpts` fields); the Trial sub-views, the case inspector and the
   Explain builders (5.2, 5.3); the library Trials panel, state cell, columns and row menu (5.6); Performance (5.7);
   the link row on Agent effectiveness and the Settings grouping (5.8); the Console tests.
3. **Read the hidden states, never infer them.** A hidden record has `hidden` set and every arm figure `null`; a
   breakdown row's `blinded` is the Hidden column; matrices carry `matrix_hidden`, verdict against decision
   `verdict_decision_hidden`, the records page `hidden_by_blinding`. Shares below 30 have `rate: null`.
4. **Cost.** Every cost figure can be `null` with `cost_withheld: true`; the telemetry leaves the `cost_usd`
   distribution out entirely. Show the existing withheld wording; never show "$0" for a withheld figure.
5. **Cursor.** Drop `cursor` whenever a filter or the sort changes; on `400 runbook_trial_cursor_invalid` reload from
   the first page.
6. **Move back to trial dialog.** Load `GET .../trial/preview?mode=return&meanwhile=<choice>` for each choice (or
   both once and read `meanwhile_options`); send the live version's `content_hash` and the detail's `revision`;
   on the post-write failure show `detail.message` and reload the runbook (its state is in the message; `reverted`
   and `trial` say which case it is).
7. **Docs and records of part 2** (SPEC section 10 part 2): `docs/intelligence/runbooks.md` (five states, the
   lifecycle line, "Moving a published version back to trial", "Reading the telemetry", "All trials", Performance),
   then `python scripts/check_docs.py`, `npm run gen:console-map`, `scripts/build_app_knowledge.py --check`, Demo
   screenshots (the chooser on `brute-force-tuned`, the Move back dialog, Outcomes, Over time, the case inspector, the
   Trials panel, Performance), axe, the gates and the stamped entry measurement (TRIAL's allocation is 40 B, D36).
8. **Records package needs** (SPEC 11.3) plus: limitation 15's wording may add the TrialDoc note of deviation 9 ("at
   most 5 ended trials are kept when every skip and exclusion reason was counted and the end notes are long").

## 8. Tests of part 1

New: `round19_trial_helpers.py` (shared builders), `test_round19_trial_return.py`, `test_round19_demo_trials.py`,
`test_round19_trial_blinding.py`, `test_round19_trial_records_filters.py`, `test_round19_trial_telemetry.py`,
`test_round19_trial_cost_withheld.py`, `test_round19_trial_eligibility.py`, `test_round19_trial_record_fields.py`,
`test_round19_trial_overview.py`, `test_round19_runbook_performance.py`. Changed: `test_round14_runbook_event_labels.py`
(the explicit failure actions). The Round 17 trial tests (`test_runbook_trial_*.py`) and the runbook, Demo runbook and
chat runbook tests pass unchanged.
