# HUNT part 3, step A (backend): as built

Round 20, package HUNT, SPEC section 8 part 3, the backend step: the HUNT2-R9 ruling (slot 2),
REV-08 lead triage, the Health link to the Hunts page and the backend the Console of SPEC section 6
needs. Branch `r20/hunt-3` from `f0e454d0`. Step B builds the Console on top of this note. Where
this note and the SPEC differ, this note says what exists and section 4 says why.

## 1. What changed

| Item | Files |
|---|---|
| 1, HUNT2-R9 | `engine/hunt_scoring.py` (`interleave_findings`, `cap_slot(..., interleave=)`); `engine/hunt_run.py` (`_keep` interleaves slot 2; slot 2's `rank` gains the pair's window events); `tests/test_hunt_scoring.py` (the round robin); `tests/test_hunt_demo.py` (the `S - 6` pin restored); `MEASURE.md` (before and after canary recall) |
| 2, REV-08 | `engine/hunt_triage.py` (new); `engine/hunt_run.py` (slot 7 in the item loop, `Run.callback(extra=)`, notes kept by lead key until `finalize`, slot 7 never makes a run partial); `api/routes_hunts.py` (`triage_available()` reads `hunt_triage.available()`); `engine/hunt_schedule.py` and `models_hunts.py` (`HuntScheduleState.triage_available`); `agents/chat_tools/hunt.py` (slot 7's words in `hunt_reports`); `tests/test_hunt_triage.py` (new, 24 tests); `tests/test_hunt_routes.py` (the switch now saves) |
| 3, Health link | `models_health.py` (`HealthLink` gains `"#/hunts"`), `engine/health_assess.py` (`WORKER_LINKS["daily_event_review"] = "#/hunts"`), `webui/src/lib/types-health.ts`, `webui/src/soc/health/health-view.ts` (`PAGE_NAMES.hunts = 'Hunts'`), `tests/test_health_producers.py` and `health-view.test.ts` (the failing-worker check opens `#/hunts`) |
| 4, Console needs | `engine/hunt_leads.py` (`served_row`, `suppressed_until` on a suppressed lead row and on a served report lead); `models_hunts.py` (`HuntLeadRow.suppressed_until`, `HuntLead.suppressed_until`); `tests/test_hunt_leads.py` |
| Types | `webui/src/lib/types-hunts.ts` (`triage_available`, `suppressed_until` twice); `webui/openapi.json` and `api-types.gen.ts` regenerated (`npm run check:types`: no drift) |
| Samples | `samples/schedule.json`, `report.json` and `leads.json` gain the new served keys (`triage_available: true`, `suppressed_until: null`), passed through the same models the routes serve; not re-captured from a running Demo, every other value unchanged |

`decide()`, `engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py` are untouched
(`git diff f0e454d0` over the four is empty). No new route, audit action, KV namespace, index,
table, setting or dependency: the triage settings (`slots.lead_triage`, `lead_triage_top_k`,
`spend.*`), the `hunt` ledger surface, `hunt.lead_triaged` in both audit catalogues and
`HuntAiNote` were contracted in part 2.

## 2. Slot 2 (HUNT2-R9) and the canary figures

`hunt_scoring.interleave_findings(findings, seed)` groups a slot's findings by `rank[0]` (the pair
kind's place in HUNT-D10's order: 0 sign-in pairs, 1 host pairs), orders each group by
`order_findings` and takes them in turn; `cap_slot(..., interleave=True)` caps that order. `_keep`
passes it for slot 2 only. Under the cap of four, two of each kind when both have two or more.

**Deviation, a tie-break (for the orchestrator).** Interleaving alone did not restore the `S - 6`
pin: that day nine host pairs share prevalence 0 (hosts with no user in the history) and the hash
chose two of them on all seven start weekdays. Slot 2's `rank` is now `(pair kind, prevalence,
-events of the pair in the window)`, so within a kind the order is prevalence (fewest first), then
the pair's window events (most first), then the score and the hash. `r.alvarez` on `srv-dc03` has
two events against one for each of the other eight, and the pin holds on all seven weekdays. It is
a scoring change beyond the ruling's words; reverting it is the one `rank=` line in
`slot_first_seen` and the `S - 6` lines in `test_hunt_demo.py`.

Canary recall over 50 seeds (the real review on the canary `review` corpus; `MEASURE.md` has the
table): identical before and after, with and without the tie-break: watchlist 50/50, first-seen
sign-in 50/50 (all by slot 2), rare process 10/10 gated and 46/50 overall, fail then success 17/17
gated and 41/50 overall, burst 50/50; on that corpus slot 2 finds one pair of each kind a run, so
the cap never binds. `test_hunt_canaries.py` (5 seeds) passes; `test_hunt_demo.py` passes with the
pin (101 s).

## 3. Lead triage (REV-08, SPEC 5.6)

LOGS' lead mode is present (`LogAccessOptions(opening="entity_only", ...)`, `build_log_access_run`,
`AppState.tenant_log_tool_context`), so REV-08 is built, not cut. `hunt_triage.available()` is true
when the lead-mode names import; `routes_hunts.triage_available()` and the schedule view read it.

**Names** (`engine/hunt_triage.py`): `slot_lead_triage(run, slot, leads)`, `triage_lead(run, slot,
stack, lead) -> LeadTriage`, `reread_members(run, slot, lead)`, `member_source(run, lead)`,
`TriageStack.build(state, run_id, spend)`, `TriageUsage` (a `DualUsageStore` on `surface="hunt"`
counting this run's spend), `HuntSpendGuard`, `HuntBudgetGate`, `HuntGateway` (an `LLMGateway`
subclass, as the trial's), `TriageAudit`, `note_text`, `grounded_refs`, `opening_entities`,
`not_triaged`, `available`; constants `INVESTIGATOR_READS` 3, `NOTE_AUDIT_CHARS` 2,000,
`NOTE_REPORT_CHARS` 600, `NOT_TRIAGED` (the sentences), `ASSESSMENT` (the verdict words).

**The run.** Slot 7 runs after slots 1 to 6 on `_provisional_leads(run, _pending(run))` (the
`cap_run` order, best score first) and triages the first `lead_triage_top_k`. Per lead, in order:

1. `run.check_time()` (the run's own time limit, as every slot).
2. The guard's pre-flight with the estimate of one first investigator call: refused, the lead reads
   "Not triaged" with `spend_limit` or `headroom` and nothing is read.
3. Fewer than four reads left in the run's cap: `read_limit`, nothing read.
4. One member re-read on the readable source holding most of the lead's references (else the first
   source the review read): `hunt_leads.read_refs`, `read_members_native` or `read_members_ring`
   inside `read_scope(..., read_class="review")` with the review's own callback
   (`Run.callback({"lead_id", "purpose": "lead_triage"})`) writing the `ES_QUERY` row before the
   send. It counts in the run's cap, `by_slot["7"]` and `by_source` once its row is written; a read
   refused at the seam or a busy source is not counted. No events: `failed`.
5. `hunt_leads.cluster_for_lead` (the cluster Promote would build, never saved), then
   `build_log_access_run(state.tenant_log_tool_context, cluster, prefs, case_id=None, audit=
   TriageAudit(...), options=LogAccessOptions(cap=3, opening="entity_only", opening_entities=<the
   lead's entity and pair>, actor="daily_event_review", actor_type="service", on_behalf_of=<owner>,
   surface="hunt", read_class="review"), budget=CaseBudget(caps))` and
   `Investigator(gateway, ToolRegistry([]), audit, Formatter(...)).investigate(cluster, None, None,
   prefs, budget, surface="hunt", case_id=None, persona=<the lead triage persona>, logs=run)` inside
   `asyncio.wait_for` bounded by `caps.timeout_seconds` and the run's time left. The investigator's
   reads join the run's cap and the slot's reads; each one's id joins slot 7's `read_log` with the
   lead id.
6. The note: `"Assessment: {likely malicious | likely benign | needs a person to look} (confidence
   c)."`, then up to five finding lines and `"Next step: ..."` (model text after the code-built
   first line), at most 2,000 characters in the lead's `hunt.lead_triaged` row (`tool_input.note`,
   with reads, reads by source, cost, status, refs, dropped refs) and 600 in the report
   (`text_truncated`); up to three grounded refs from LOGS' grounding (`ungrounded_dropped` is
   `LogAccessRun.ungrounded`). A guard or budget refusal mid-run reads `spend_limit` or `headroom`;
   a model failure or timeout reads `failed`.

Notes live in `run.core["_ai_notes"]` (by lead key, saved with the core so a resumed run keeps
them) and reach `lead.ai_note` in `_lead_dict` (provisional and final); `finalize` drops the key.
Nothing else about a lead changes. `run.core["cost_usd"]` adds each lead's spend.

**Spend.** `TriageStack.build` reads `budget_gate.surface_spend_today("hunt")` once (the spend of
earlier runs on the budget's UTC day). Before every call `HuntSpendGuard.block_reason` applies
`runbook_trial.spend_block` twice: this run's spend (`TriageUsage.spent`) against
`spend.per_run_usd`, then that baseline plus this run's spend against `spend.daily_usd` with
`spend.budget_headroom` of the daily and monthly budget (the tenant gate's status). The gateway's
budget gate is the tenant budget gate first (triage is inside the AI budget, never exempt), then the
guard. Every usage row (investigator and formatter) is on the `hunt` surface of the real ledger.

**Slot 7's outcome** (the model has no "notes" outcome, 4.12.5b): `validated` when every chosen lead
got a note, `inconclusive` when some did not, `invalidated` with no lead to triage, `not_run` with
`spend_limit` (or `read_limit`) when that stopped every lead before its first read, `not_run` `off`
when the slot is off. `_report_state` skips slot 7, so triage never makes a run partial (4.14); the
run's own time limit still does. `hunt_reports` words slot 7 apart (`TRIAGE_SLOT_WORDS`) and still
never passes a note to chat.

**Safety.** No case is created or saved and `decide()` is never called (the investigator is called
directly, never the pipeline); no enrichment or retrieval tool is given, so a value read from a log
never leaves for a third party; every row goes to the real append-only audit stamped `surface:
"hunt"`, the run id and the lead id; log values reach the model only inside LOGS' fences, at most
five rows a read.

## 4. Deviations from the SPEC, with reasons

1. **The slot 2 tie-break** (section 2): beyond the ruling, needed for the pin.
2. **No isolated case store or bus.** SPEC 5.6 lists an `IsolatedCaseStore` and a bus on HUNT's
   stack. The investigator is called directly, never `InvestigationPipeline`, so nothing could save
   a case or publish a frame; the stack is the tagged ledger, the guard, the gateway and the audit
   wrapper. The tests assert the real case store is unchanged and `decide()` is never reached.
3. **The member re-read reads one source**, the one holding most of the lead's references, so a lead
   takes at most four reads (SPEC 9.1 item 81). A lead with references on two sources is triaged on
   the larger share; the investigator's own reads can reach the others.
4. **Slot 7's outcome** uses the existing outcome values (section 3), not a new one.
5. **Metrics.** The month documents count slot 7's outcomes and its cost (per run), but no
   `lead_triage` row joins the per-method table (triage finds no leads, so its precision row would
   always be empty).
6. **The Demo has no triage.** The Demo's seven reports run slots 1 to 6 at $0, as SPEC 4.13 says;
   no Demo lead carries an AI note.

## 5. What step B (the Console) must know

- `GET /api/hunts/schedule` carries `triage_available` (true in this version). The Schedule tab's
  lead triage switch reads "Off by default." and, when false, "Not available in this version." and
  stays off; `PUT /schedule` turning it on then answers `409 hunt_triage_unavailable` with "Lead
  triage by the investigator is not available in this version."
- `lead.ai_note` (`HuntAiNote`): `status` `written` (show "AI note" with the text fenced as plain
  text, "The full note is in the audit log." when `text_truncated`, its `event_refs` through the one
  `EventSheet`, `reads`, `cost_usd` only when present) or `not_triaged` with `not_triaged_reason`:
  the sentences are `NOT_TRIAGED` in `engine/hunt_triage.py` ("Not triaged: read limit", "Not
  triaged: the daily review's spend limit is reached", "Not triaged: the AI budget is nearly used",
  "Not triaged: the investigation did not finish"). `cost_usd` is null for a viewer without
  `cost:view` (existing `withhold_cost`).
- Slot 7's row: method "Lead triage", no hypothesis; outcome words for the Console: `validated`
  "Wrote a note on each lead it read.", `inconclusive` "Wrote notes on some leads.", `invalidated`
  "No lead to read.", `not_run` with its reason as for any slot.
- `HuntLeadRow.suppressed_until` and the served `HuntLead.suppressed_until`: the Leads tab's
  "Suppressed until {date}" (through `@lib/time`). An expired suppression is served as open (or
  graded); a row suppressed before this build has no date and reads "Suppressed".
- Health: `"#/hunts"` is a `HealthLink`; `PAGE_NAMES.hunts` is "Hunts" and `pagePerm('hunts')`
  reads the registry, so the registry's new `hunts` child (`perm: hunts:read`) makes the link check
  its grant.
- The `prompt-library.ts` line of part 3 item 1 is left for the orchestrator after CHATUI merges
  (DECISIONS).
- The HUNT2-R5 zone-change warning reads the `hunt.schedule_changed` audit row's
  `tool_input.unreviewed_from` and `unreviewed_to` (no new wire field).

## 6. Tests run

Every file listed passes (`backend/`, the sandbox's proxy and AWS variables unset):
`test_hunt_triage.py` (24), `test_hunt_scoring.py`, `test_hunt_demo.py` (the seven-weekday pins,
`S - 6` included), `test_hunt_canaries.py` (5 seeds; the 50-seed figures in `MEASURE.md`), every
other `test_hunt_*.py` and `test_probe_hunt_sampling.py`, the Health files
(`test_health_producer_contracts.py`, `test_health_producers.py`, `test_health_assess.py`,
`test_routes_health.py`, `test_health_samples.py`, `test_health_runtime.py`,
`test_runtime_health.py`, `test_health_support_summary.py`), and from `webui/` `npm run
check:types` (no drift), `npx tsc --noEmit` and `health-view.test.ts`. The ruff fatal set is clean.

## 7. Records for REL (not edited here)

- CHANGELOG: lead triage by the investigator (off by default, inside the run's caps and the AI
  budget, at most four audited reads a lead, the note on the lead); slot 2's pair kinds in turn;
  the Health page's link to Hunts; "Suppressed until" on a suppressed lead.
- Known limitations: the Demo shows no AI note (its reports run slots 1 to 6); the member re-read
  reads one source; slot 7 adds no per-method precision row.
- ROADMAP L: REV-08 is built (not cut).

## 8. Review fixes (part 3, after the reviews)

- **The note's audit row comes first (HUNT3-C3R-6).** `slot_lead_triage` writes the lead's
  `hunt.lead_triaged` row before it stores the note, trying it `LEAD_ROW_ATTEMPTS` (2) times
  (the row's event id makes the retry idempotent). A written note whose row cannot be written is
  withheld: the lead reads "Not triaged: the investigation did not finish" (`failed`) with no
  text, so "The full note is in the audit log." is never shown without the row. Tests:
  `test_a_note_whose_audit_row_cannot_be_written_is_not_shown`,
  `test_a_lead_row_that_fails_once_is_retried_and_the_note_kept`.
- **The Demo's metrics agree with its reports (HUNT3-X3X-3, part 2 code).**
  `demo_hunts._grade_sample` seeds the earlier graded sample leads as graded sample counts only
  (no run, method run, lead or per-run entry), so the Metrics tab reads the seven reports' runs,
  leads and per-run medians (7 runs, 11 reads a run in the seeded Demo) beside the 30 graded
  sample leads. `test_hunt_demo.py::test_the_metrics_month_shows_thirty_graded_sample_leads`
  pins runs, leads, the random method's runs and nonzero medians; `samples/metrics.json` is
  captured again.
- **The Health row while Demo Mode is on (HUNT3-X3X-14, part 2 code).** `hunt_health.health_row`
  reports the row enabled and gated with `paused_reason` `demo` while the Demo is on (Health
  reads "Paused, Demo mode" beside Settings' "On"), and takes the loop's tick as the last
  attempt only while the review is on. Test:
  `test_hunt_routes.py::test_the_health_row_reads_paused_for_the_demo_and_an_off_review_attempts_nothing`.
- **The slot 2 tie-break (HUNT3-C3R-7)** stays as section 2 describes, for the orchestrator's
  ruling: a reviewer's 50-seed rerun matched `MEASURE.md` exactly. Reverting it is the one
  `rank=` line in `slot_first_seen` and the `S - 6` lines in `test_hunt_demo.py`.

