# Round 19 EVR: independent critique of the events routing SPEC

Target: `docs/research/2026-12-round19/events-routing/SPEC.md` (731 lines), at branch `claude/round19` `c8cf92ca`.
Inputs: `DECISIONS.md` (house rules, the EVR section, D13 to D16), `critique.md` sections 1 to 3 and 4.3 EVR,
`events.md` sections 1.3 to 1.7, the sibling specs (`events/`, `sources/`, `ui/`) and their critiques, and the code.
Read only: no repository file other than this one was written. The seeded Demo was run on ports 18524 and 15524
to measure the case list payload, then stopped.

Labels: **[V]** verified in code or by running it in this pass; **[I]** inference. Severity: **blocker** (wrong or
unsafe), **major** (misses something the operator asked for or a builder needs), **minor**.

## 0. Verdict

The spec is careful, well cited and mostly correct about today's code: the gate, the routing arithmetic, the attach
path, the drain, the explainer and the stores read as it says. Its core idea (signals instead of volume, a spend line
for event-born runs, bounded members, a separate queue for unworked event clusters) is the right one.

It is not buildable as written. Three blockers (C01 to C03) and one major buildability gap (C04) stop it:

1. **The upgrade silently stops investigating the operator's alerts** when they arrive through a feed whose role was
   never declared (the default role is `events`, and every un-fed source, including the default `all-logs-*`
   attachment, reads as events). The operator said "So far I only worked with the alerts being forwarded".
2. **A signal-fired event cluster that the share or the cap deferred is filed as Event activity**, so a critical event
   leaves Active and the SLA for up to a day.
3. **The compact-list acceptance (at most 40%) is false**: measured on the Demo, dropping both member lists saves 2.5%.
4. **The Demo cases cannot be built as specified**: their rules are not rules the Demo sources raise, so no rows are
   kept, the forwarding route answers `unknown`, and the section 6 test and the screenshots fail.

Beyond those, the spec under-delivers "excellent and smooth" in ways a SOC lead would notice in the first hour of an
events feed: every attach still saves, refreshes the index and nudges every open Case Manager; the event activity case
shows SLA breach clocks; posture metrics and analyst outcomes are contaminated; there is no routing telemetry and no
triage tooling (suppress, allowlist, criticality) for event activity; the asset signal re-admits volume for any host in
a critical range; and the routing decision is never recorded at decision time.

## 1. Claims checked

| Spec claim (section 2 unless noted) | Result | Evidence |
|---|---|---|
| Gate predicate | [V] true | `backend/app/engine/ingest.py:447-457` |
| Routing figures (300/1 rule 80.0, 40/2 rules 82.69, 6 events 35.7; criticality 90: 83.73 and 43.46) | [V] true, rerun with default `Preferences()` and a 119 s window | script `measure.py` (scratch); also: criticality 70 with one rule reaches 70.51 at 20 events |
| Per-tick cap shared over the fan-out | [V] true | `engine/poller_manager.py:403-404`, `ingest.py:50-73` |
| Candidate reason two decimals, re-saved when it changes | [V] true | `ingest.py:306-310`, `:534-560` |
| Attach and the four builders merge member lists with no cap | [V] true | `ingest.py:284-326`; `agents/pipeline.py:2073-2076`, `:2211-2230`, `:2289-2292`, `:2567-2570` |
| Explainer order | [V] true; the tuple is pinned exactly by an existing test the spec does not list | `engine/forwarding.py:59-67`; `backend/tests/test_round4_wave3_eventdetect.py:684` |
| Forwarding route rebuilds the cluster | [V] true; answers `unknown` when nothing can be rebuilt | `api/routes.py:9285-9328` |
| Drain picks `deferred:` candidates and bypasses the gate | [V] true; rebuilds each candidate (`cluster_for_case`, a source read) before investigating | `engine/poller_manager.py:470-560` |
| `BudgetGate.status()` reads fail open | [V] partly: a failed read becomes $0, never `None`, so the spec's `float \| None` contract cannot be fed from it | `engine/budget.py:191-231` |
| Runbook trial precedent | [V] true; its setting is named and worded as headroom ("Stop trials once the day's AI spend reaches this share") | `config.py:1470-1473`, `engine/runbook_trial.py:449-488` |
| Baseline reads are pure | [V] true; `modified_z` returns `math.inf` against a flat history | `engine/baseline.py:468-494` |
| Reputation cache key `enrich:<ip>` | [V] true; TTL 6 h and written only by an earlier enrichment | `tools/enrich.py:133-165`; `config.py:1190` |
| Asset helpers | [V] true, but both take `(entity_value, prefs)`, not `(entity)` | `engine/risk.py:30`, `:53` |
| Default catalog is `event.module` classifiers | [V] true, but it also ships five ModSec detection sub-rules (RCE, SQLi, scanner) | `config.py:5126-5161` |
| Case list ships full rows, 182,653 B for 50 Demo cases | [V] true; the member lists are 2.5% of it | measured, finding EVR-C03 |
| Queue projection, scopes, router keys | [V] true | `routes.py:7049-7057`, `:7211-7264`; `casedetail/queue.ts:14-115`; `router.tsx:240-248` |
| Not stated by the spec: the feed role defaults to `events`; an un-fed source reads every record as events; the default data view is `all-logs-*` | [V] | `config.py:3305`; `connectors/elastic.py:644-659`; `config.py:4512`; push: `ingest.py:78-100` |
| Not stated: every case save reads the case, indexes with `refresh=True` and publishes `case.changed` | [V] | `stores/cases.py:137-162`; `realtime.py:576-605` |
| Section 6: rows "kept through the source adapter's `record_case_history`" | [V] wrong for the named rules | `engine/demo_sources.py:191-197`, `:247-259`, `:909-911` |

## 2. Findings

### Blockers

**EVR-C01 (blocker, unsafe upgrade). Alerts in feeds with an undeclared role stop being investigated after the upgrade.**
- Evidence [V]: `IndexPattern.role` defaults to `events` (`config.py:3305`); an un-fed pull source stamps every record
  `events` (`connectors/elastic.py:644-659`); a push source without `config.role` is `events` (`ingest.py:78-100`);
  the default data view is `all-logs-*` (`config.py:4512`), the legacy ELK attachment's alerts index. The migration
  flips every persisted document to `signal` (SPEC.md:138-144) and flow 1 (SPEC.md:68-70) notes the legacy case in
  passing. Under Round 10 these clusters were investigated at a routing score of 70 or more; under `signal` only
  allowlisted, high or critical, anomalous, known-bad or critical-asset clusters are.
- Operator: "So far I only worked with the alerts being forwarded to our solution". That flow is exactly the one this
  default breaks.
- Fix:
  1. The migration reads the stored `sources`: when any enabled source would read records as events only because no
     role was declared (an un-fed pull source, a bare string pattern, a dict pattern without `role`, a push source
     without `config.role` and without feeds), migrate to `mode="volume"`, `changed_on_upgrade=false`, and set a new
     load-only flag `role_review_needed=true`. Migrate to `signal` only when every enabled source declares its roles.
  2. `role_review_needed` drives a non-dismissible Callout on Settings, Event routing and on Sources (SRC renders it;
     wording in the request): "These sources do not say which records are alerts: {names}. Until they do, event
     routing stays on the routing score. Set each feed's role, then choose On a signal."
  3. Tests: a stored document with the implicit `all-logs-*` source migrates to `volume`; one with an explicit alerts
     feed and an explicit events feed migrates to `signal`; a fresh install is `signal`.
  4. Request SRC: make the role a required choice for a new feed (no silent default) and pre-select Alerts when the
     sample shows `event.kind: alert` (SRC's test already detects it).

**EVR-C02 (blocker, unsafe visibility). A signal-fired event cluster deferred by the share or the cap is hidden from Active and the SLA.**
- Evidence [V]: `is_event_activity` is open, `origin_role == "event"`, no verdict, no decider, no assignee
  (SPEC.md:279-280); it does not look at the reason. A share-deferred cluster keeps `EVENTS_SHARE_REASON` and waits
  "until 00:00 UTC" (SPEC.md:80-82, 519); Active is `activity=exclude` (SPEC.md:489); SLA and attention leave event
  activity out (SPEC.md:461-464). So a critical-severity event the router judged worth investigating leaves the
  analyst's queue and every SLA figure for up to 24 hours. A cap-deferred one does the same for a few ticks.
- Fix: `is_event_activity` additionally requires the no-signal reason (`awaiting_reason == NO_SIGNAL_REASON`, or in
  volume mode the routing-floor text). Share or cap deferred event candidates stay in Active with the row words
  "Waiting for budget room" and count toward SLA. Push-down: add `{"term": {"awaiting_reason.keyword":
  NO_SIGNAL_REASON}}` (the keyword sub-field is mapped, `es/indices.py:116-119`; the reason is under its 256 limit)
  and the SQL equivalent; add `awaiting_reason` to `CASE_QUEUE_SCAN_FIELDS`. Test: a high-severity event cluster
  deferred by the share is in Active, in `sla_metrics` and in the attention queue.

**EVR-C03 (blocker, wrong acceptance). "Compact list at most 40% of full" cannot pass.**
- Evidence [V]: seeded Demo, `GET /api/cases?limit=50`: 182,653 B. Re-serialised 196,038 B; without both member
  lists 191,192 B, that is 97.5%. Per-field bytes over the 50 rows: `risk_breakdown` 36,152, `feedback` 13,014,
  `history` 12,701, `status_history` 9,937, `trigger_reason` 9,275, `summary` 7,687, `evidence` 5,801,
  `member_event_ids` 2,496 (2.74 ids per case). SPEC.md:625 and :645 gate on 40%.
- Fix, one of:
  1. Make `compact` a documented row projection: drop the member lists, `risk_breakdown.inputs`, `status_history`,
     `verdict_history`, `feedback`, `evidence`, `comments` and `trigger_reason` (keep what the queue and Cases rows
     read; `history` is read by `isAgentClosedCase`, `casedetail/queue.ts:311-327`, so either keep it or send a
     server-computed `first_decision_agent_close`). A Vitest renders the queue row and the Cases row from a compact
     and a full row and asserts identical output. Re-measure and gate on the measured figure.
  2. Keep compact as specified and change the acceptance to a worst case: a case with 1,000 keys of 80 characters
     and 1,000 ids of 40 characters shrinks by at least 120,000 B; report the Demo ratio without gating it.

### Major

**EVR-C04 (major, buildability). The three Demo event activity cases get no rows.**
- Evidence [V]: `record_case_history` returns 0 when `describe_seeded_rule` does not know the rule
  (`engine/demo_sources.py:909-911`, `:247-259`). `dns_query`, `auth_success` and `process_start` (SPEC.md:589-593)
  are not raised by `demo-syslog` (`SSHD-SESSION`) or `demo-wazuh` (`osquery_process_event`)
  (`demo_sources.py:191-197`). Even a known rule keeps at most 20 rows (`demo_sources.py:675`). So Evidence and
  Scope are empty, `GET /api/cases/{id}/forwarding` answers `unknown` (`routes.py:9305-9322`), "Why is this
  waiting?" says the events can no longer be read, the section 6 test fails through the route, and the screenshots
  in section 10 show a broken state. The seeded Demo today has no candidate case at all (77 cases, every one has a
  verdict, measured), so this is the first time the Demo shows one.
- Fix: build the three cases over EVT's D25 corpus on `demo-elastic` (EVT spec section 6 already has `srv-dns02`
  10.41.0.53 with DNS at 30% of traffic, `ws-` workstations and quiet hosts), members being the corpus documents of
  the case window, so the real connector re-reads them. Agree with EVT one exported deterministic helper (for example
  `demo_event_logs.window_members(entity, start_ms, end_ms)`) that INT wires. If that cannot be ready, use each
  source's routine rule and say "The case keeps its newest 20 of 300 events" honestly.

**EVR-C05 (major, smooth). At event volume every attach saves, refreshes the index and nudges every open Case Manager.**
- Evidence [V]: a case save is a read (`get_doc_strict`), an `index_doc(..., refresh=True)` and a `case.changed`
  frame (`stores/cases.py:137-162`, `realtime.py:576-605`). The Console fetches each changed id with `getCase`
  whenever a 600 ms batch holds 25 or fewer (`CaseManager.tsx:226`, `:1620-1640`), whatever the scope, so an Active
  view fetches full event activity cases it never shows. The spec's own volume test allows 500 saves a tick
  (SPEC.md:632-634), and a case near the cap is about 120 KB: about 60 MB written and 500 forced refreshes every 30 s
  per busy feed.
- Fix:
  1. Attach throttle for event activity: merge pending member keys in process per case and save at most once per
     `events_routing.attach_save_seconds` (default 120, repaired 30 to 3,600), sooner on a reason band change or when
     the member count doubles; flush pending merges on shutdown; a restart loses only references (state it).
  2. The `case.changed` payload gains `activity: true` for an event activity case (ids and enums only, #7 and #9);
     Active, Mine and Review ignore such frames for ids they have not loaded; `flushLive` never fetches an id that is
     not in the loaded rows (recount only).
  3. The volume test reports saves, bytes written, refreshes and frames per tick with bounds.

**EVR-C06 (major, test gap). The volume test does not exercise the expensive path.**
- Evidence: SPEC.md:631-634 runs "real `handle_clusters` with a recording pipeline": no correlation (events.md 1.6
  item 2 names it the CPU risk), no candidate registration (signature lock, `find_open`, case number allocation,
  `compute_risk`, `explain_risk`, save, audit row), no noise or baseline flush.
- Fix: run `Poller.poll_once` with a fake pull connector (833 new, 5,000 window, 500 entities) and the real
  `InvestigationPipeline` on the in-memory stores and a mock gateway; report per-stage time (window read, correlate,
  handle, saves, audit, noise, baseline); gate the whole tick (state the bound, for example 10 s on this 4-CPU box)
  and the second tick; record the 1,000,000 an hour figure without gating it.

**EVR-C07 (major, wrong signal). The asset signal re-admits volume for every host in a critical range.**
- Evidence [V]: criticality comes from `asset_networks` CIDRs as well as exact values (`risk.py:30-50`); measured with
  criticality 70 and one rule, 20 events in 119 s reach 70.51. A server range set to 70 therefore forwards every busy
  server, and after each automatic close a new case on the same signature forwards again on the next tick. "Volume
  alone never starts one" (SPEC.md:17, :543) is false for those hosts.
- Fix: the asset signal needs criticality at or above the minimum and one non-volume indicator (a medium or higher
  member, three or more distinct rules, or a warm anomaly), and a per-signature cooldown
  (`events_routing.asset_cooldown_hours`, default 24) unless another signal fires. Test: a criticality 90 domain
  controller at 40 events a tick for 10 ticks with automatic false positive closes gets at most one investigation.
  Copy: "a critical asset with a non-volume sign".

**EVR-C08 (major, recorded explanations). The routing decision is never recorded; the explainer re-derives it with today's readings.**
- Evidence: the route builds readings at read time (SPEC.md:375-378); the baseline has folded more ticks since, the
  cache entry may have expired (6 h, `config.py:1190`) or appeared. Round 16's rule (AGENTS.md section 5, record
  provenance: risk inputs and the decision gate are recorded, a re-derivation says so) is not followed, and the
  waiting case can show "With today's settings, these events would go to an investigation" while it still waits.
- Fix: write the decision at decision time: `tool_input.routing = {mode, gate, fired, signals:[{signal, state,
  value, threshold}], decided_at_ms}` on the candidate registration row and on the forwarded run's first audit row
  (append-only, #2; numbers and fixed words only, #9), and return it from the route as `recorded` beside today's
  walk. The Console shows "At the time" first and "With today's settings" second, labelled.

**EVR-C09 (major, honesty). The share is total-spend headroom but the copy says events "may use" it.**
- Evidence: the predicate compares the day's whole AI spend (alerts included) with 60% of the budget
  (SPEC.md:262-268), so alert runs alone can stop event runs that spent nothing. The copy says "Event investigations
  may use {p}% of the AI budget" (SPEC.md:525, :558) and the audit row says events "reached their share"
  (SPEC.md:395-396). The trial precedent words the same rule as headroom (`config.py:1470-1473`).
- Fix: every string says what the code does: Budget card label "Stop event investigations at", help "Investigations
  of event clusters stop once the day's AI spend, chat excluded, reaches this share of the daily budget, so alerts
  keep the rest."; the audit summary "the day's AI spend reached 60% of the daily budget; event clusters wait as
  deferred candidates". Keep the field name (D15).

**EVR-C10 (major, missing copy). Window and state copy is wrong or missing.**
- Evidence: "after 00:00 UTC" (SPEC.md:519, :562) is false when the monthly window reached (it is a rolling 30 days,
  `budget.py:191-231`); "Set a daily ceiling for the event share to apply" (SPEC.md:562-563) is wrong when the budget
  is off or the share is 100%; no copy for `on_exceed="warn"` (does the share still stop events when the tenant gate
  only warns?); the Events intro and `NO_SIGNAL_REASON` wording are wrong in volume mode, where below-floor event
  clusters are event activity too; the SRC role sentence says "never on volume alone" in either mode.
- Fix: one sentence per state (daily reached, monthly reached, budget off, share 100%, no ceiling, warn mode); a
  volume-mode intro ("Correlated event clusters whose routing score is below the floor"); the SRC sentence made
  mode-aware. State whether the share applies in warn mode (recommend yes, said in the help).

**EVR-C11 (major, consistency). An event activity case shows SLA clocks, and is breached the moment it is picked up.**
- Evidence [V]: the triage read serves `sla` for every case (`api/routes_triage.py:217`), drawn by the Summary
  SituationBand and the case header; the exclusions in SPEC.md:461-464 cover only the aggregate functions. When an
  analyst assigns an event activity case it joins Active with a response clock started at `created_at`, possibly days
  earlier, so it counts as an instant breach.
- Fix: `case_sla_reading` returns `{"state": "not_tracked", "reason": "event_activity"}` for `is_event_activity`
  (Console: "No SLA: event activity", with an Explain); record `event_activity_left_at` in history when a case first
  leaves event activity, and start its SLA clocks there (`metrics._sla_clock`). Tests for both.

**EVR-C12 (major, metrics). Posture metrics, the funnel's case stages and chat counts include event activity.**
- Evidence [V]: the shared metrics page reads the newest 5,000 cases (`api/metrics_shared.py:109-130`), which event
  activity crowds (the spec ships it as a limitation, SPEC.md:704); the funnel's "Cases opened" stage counts every
  case; "Record reduction" over millions of events reads 99.99% whatever happens (critique 2.3 asked whether the
  headline counts events at all; the spec renames instead of answering); chat `case_stats` counts them as open cases.
- Fix: pass `activity="exclude"` (the parameter this spec adds to `list`) in the metrics page read; split the funnel:
  keep "Alert reduction" over alerts-role records and alert-born cases on split hours, and add a separate "Event
  activity" lane (records, clusters, event activity cases, investigated on a signal) with its own Explain; give
  `case_stats` an `origin` group.

**EVR-C13 (major, ground truth). Closing event activity in bulk becomes analyst-confirmed outcomes.**
- Evidence [V]: a close with a declared disposition is independent ground truth (`engine/analyst_outcomes.py:178-192`),
  read by the threshold tuner, Agent effectiveness, the auto-close review comparison and Team activity counts. Clearing
  2,000 event activity cases as benign would teach the tuner that the `dns_query` rule is noise and inflate a
  person's close count.
- Fix: a close of an event activity case writes `event_activity: true` on its history entry; analyst-confirmed
  outcomes, MTTR and the tuner leave such closes out; Team activity counts them in their own column. Or decide they
  count and say so in the Help Center. Either way, test it.

**EVR-C14 (major, alert starvation by one click). Bulk Reinvestigate in the Events scope ignores the share.**
- Evidence [V]: "Select all matching" takes up to 5,000 ids (`casedetail/queue.ts:36`) and bulk Reinvestigate is a job
  (`CaseManager.tsx:2153-2154`); forced runs are never share-limited (SPEC.md:271). One action can spend the day.
- Fix: in the Events scope, Reinvestigate on more than 25 cases is refused with "Investigate up to 25 event clusters
  at a time" or the job applies the share to event-born ids (skipped ids reported as failures with the share reason);
  the confirm dialog shows the case count and the share line.

**EVR-C15 (major, silent cap). Member count consumers still count the list, so they stop at 1,000.**
- Evidence [V]: `runbook_match.case_event_count` (`engine/runbook_match.py:141-155`) feeds the `min_event_count`
  Applies-when (`:442-447`), so a runbook needing more than 1,000 events never matches a stored busy case while the
  cluster-time match (`:242`) does; `threshold_tuner._observed_count` (`engine/threshold_tuner.py:864-875`);
  `routes_triage.py:1419` stage narration; chat `cases.py:878`, `:1169` "Member events"; the reinvestigate rebuild's
  count (`engine/case_cluster.py:349-351`).
- Fix: put `case_member_count` in `engine/case_members.py` and adopt it in each (`runbook_match.py` through a TRIAL
  request, the rest as one-line edits next to the code); test each at 1,500 members retained 1,000.

**EVR-C16 (major, Summary regression). Coalescing attach entries erases the arrival timeline the Round 18 Summary draws.**
- Evidence [V]: the Summary's case clock places arriving events at their real times and folds consecutive attach rows
  itself (`casedetail/summary/model.ts:440-462`, `activity-model.ts:1-16`); `CaseHistory.tsx:174-185` lists each
  attach. Updating one entry in place (SPEC.md:313-315) leaves a single marker at the newest time.
- Fix: coalesce per UTC hour (one attach entry per hour with `added_events`, `first_ts`, `ts`, `attaches`), keep at
  most 168 such entries plus one rolled-up "earlier" entry; update `CaseHistory.tsx` and the Summary model to read
  `first_ts` and `attaches`; test the history size at 100,000 events over 30 days.

**EVR-C17 (major, under-delivered signal). The reputation signal looks only at the entity and is nearly inert.**
- Evidence [V]: it fires only when the entity itself is a public IP with a cached score (SPEC.md:225); event clusters
  are mostly keyed on internal hosts and users, so an internal workstation talking to a known-bad address never fires;
  the cache is written only by an earlier enrichment and lives 6 h (`tools/enrich.py:133-165`, `config.py:1190`).
- Fix: read the cache (never a provider) for up to 20 distinct public addresses among the members' `source.ip`,
  `destination.ip` and `related.ip` (the Round 18 role fields); the sentence gives counts only ("2 of 14 addresses in
  these events have a cached reputation of 50 or more"); the help says the signal starts empty and fills as
  investigations enrich addresses.

**EVR-C18 (major, under-delivered signal). Operator detection rules are not a signal.**
- Evidence [V]: the spec drops the whole catalog because the seeded rules classify `event.module` (SPEC.md:228-231),
  which also drops the ModSec detection sub-rules (`config.py:5126-5129`) and every rule an operator writes in
  Detection and rules. The only route is the allowlist, in Settings, Advanced.
- Fix: a `rule` signal: a member matched a catalog rule with a non-empty `mitre` mapping (an operator's statement that
  it is a detection), on by default, switchable (`events_routing.mitre_rule_signal`); the sentence names the count, not
  the rule value. From an event activity case, "Send this rule's event clusters to an investigation" adds it to the
  allowlist (`settings:manage`, audited).

**EVR-C19 (major, excellent). Event activity has no triage tooling.**
- Evidence: the case offers Investigate, assign and close (SPEC.md:76-79). Tuning noise is the main event workflow.
  The default sort Latest reorders every tick because attaches bump `updated_at`.
- Fix: on an event activity case and in bulk: "Suppress similar" (opens the existing suppression proposal, HITL),
  "Allowlist this rule" (C18), "Set asset criticality" (opens the asset editor at the entity); Events scope default
  sort "Most events" (`member_count`, mapped as a long) with Latest still offered; live updates never move a row under
  the pointer (the existing "N new cases · Show" pattern).

**EVR-C20 (major, telemetry). Nothing shows how routing behaves over time.**
- Evidence: the new counters (`forwarded_on_signal`, `no_signal`, `deferred_events_share`) live only in the POLL audit
  summary (SPEC.md:309-310).
- Fix: per-hour durable routing counters in the noise counters document (`routing: {by_signal: {...}, no_signal,
  deferred_share, deferred_cap}`), served by `GET /api/metrics/noise-reduction`, and an "Event routing" panel on
  Metrics, Operational: forwarded by signal per day, held as event activity, share stops, baseline warm share, each
  with an Explain. The Budget card adds the time the share was reached today.

**EVR-C21 (major, priority). Inside the share, the first cluster wins.**
- Evidence: share-deferred event candidates drain oldest first (`poller_manager.py:470-560`), so a backlog of
  high-severity noise from yesterday spends today's share before today's critical event.
- Fix: drain share-deferred event candidates by signal strength (reputation, then critical severity, then anomaly,
  then rule, then high severity, then asset), newest first; one older than 24 h is no longer drained automatically and
  reads "The budget stopped this yesterday. Investigate to run it."

**EVR-C22 (major, alerts delayed). The drain walks share-deferred event candidates to skip them.**
- Evidence [V]: the drain reads up to 4 pages (`poller_manager.py:93-97`) and rebuilds each candidate before
  investigating; the spec skips event-born ones "before `investigate_cluster`" (SPEC.md:338-342), after the rebuild
  read, so thousands of share-deferred event candidates ahead of an alert-born one cost source reads and ticks.
- Fix: when the share is reached, push the filter down (`list_deferred_candidates(..., exclude_origin="event")`, ES
  `must_not` term and SQL predicate) and skip before `cluster_for_case`; test that an alert-born deferred candidate
  behind 500 event-born ones drains on the first tick.

**EVR-C23 (major, cross-package). SRC's C19 and C20 need EVR's gate, and the spec offers no contract.**
- Evidence: D12 ties the correlation preview and the cost estimate to EVR's gate; the sources operator ask is "test
  everything and also show exactly what it sees with options". The spec's requests to SRC (SPEC.md:709-714) are copy
  and a flag only.
- Fix: export a pure `simulate_routing(events, prefs) -> RoutingPreview` (correlate, then `route_decision` with
  readings `not_read`: clusters, forwarded by signal, held, the routing mode) and name it in the SRC request with its
  return shape.

**EVR-C24 (major, RBAC). Spend reaches people without `cost:view`.**
- Evidence [V]: the new audit row's `tool_input` holds `limit_usd` and `spent_usd` (SPEC.md:394-395); the audit reads
  withhold only `result_summary` (`api/routes_audit.py:1250-1263`, `api/cost_text.py:90-104`), so an `audit:view`
  holder sees today's spend, and the audit export carries it. `events_share.reached` is returned to every
  `cases:read` caller by the forwarding route (SPEC.md:377) but nulled in budget status (SPEC.md:469).
- Fix: keep only `share`, `window` and `utc_day` in `tool_input` (the amounts stay in the ledger), or extend
  `_withhold_cost` and the export to drop them for this action; make `reached` follow one rule in both routes (the
  stored reason already tells a `cases:read` reader, so return it in both and say so).

**EVR-C25 (major, regressions not planned). Existing tests break on the default flip and the label rename.**
- Evidence [V]: `test_round4_wave3_eventdetect.py:684` pins `GATES` exactly; 16 backend test files reference the
  routing gate and 11 call `handle_clusters`; "Alerts ingested" is pinned by `test_demo_chat_planner.py`,
  `test_demo_chat_round12.py`, `test_demo_chat_e2e.py`, `test_chat_tools_noise_coverage.py`,
  `test_kpi_strip_bindings.py`, 17 webui test files and `backend/app/knowledge/app_docs.json`.
- Fix: list them in section 7 with a decision per file (a Round 10 semantics test pins `events_routing.mode="volume"`;
  a copy test is re-pinned), and name the Demo chat transcripts the rename changes (house rule on Demo pins).

**EVR-C26 (major, ownership and merge). The file plan exceeds DECISIONS and collides with three packages.**
- Evidence: DECISIONS gives EVR ingest, forwarding, poller, the pipeline's candidate region, the noise counter store,
  the `/cases` region, the Case Manager scope and three copy files. The spec also edits `state.py` (SRC edits two
  functions), `stores/base.py`, `stores/cases.py`, `stores/sql/repositories.py`, `engine/metrics.py`,
  `engine/shift_report.py`, `engine/budget.py`, `routes_models.py`, `routes_case_events.py`, `soc/router.tsx` (EVT
  and SRC too), `settings-sections-meta.ts` (TRIAL's Trials group, UIF's Appearance), `lib/api-case-records.ts`
  (EVT's CaseEvents reads it), `casedetail/summary/ScopeModule.tsx`, `docs/analyst/dashboards.md` and
  `kpi-glossary.md` (UIX), and the audit `$comment` (EVT-C28). SRC's critique asks EVR for
  `NoiseCounters.clear_source` (SRC-CR-19) and finds the per-source split shapes disagree (SRC-CR-21: SRC reads
  `by_role` bands, EVR writes an int).
- Fix: section 9 lists each non-owned file as "contract addition next to the related code" with the exact region, for
  the orchestrator to confirm; add `clear_source(source_id)` to the store with a test; settle the split as per-source
  `events_ingested` bands (the same shape as the pooled split, about 70 B a source-hour) and tell SRC.

**EVR-C27 (major, entry budget). The router edit is in the entry chunk.**
- Evidence [V]: `soc/App.tsx:25` imports `./router` statically; the spec adds a key there (SPEC.md:495-496, :674) and
  says nothing new reaches the entry (SPEC.md:478). The margin is 296 B, shared with EVT, SRC and UIX router edits.
- Fix: validate `activity` with an existing validator shape (no new regex literal) or read it inside the lazy Case
  Manager; measure stamped and record the bytes; ask INT for an allocation.

### Minor

**EVR-C28. The noise counter size bound is unachievable.** Two dense five-band maps are 142 B compact with zeros and
196 B with seven-digit counts (measured with `json.dumps`), over the 120 B a pooled hour the spec allows
(SPEC.md:404-405). Fix: write sparse maps (omit zero bands) or bound at 220 B; state the document growth at 2,160
hours and 5 sources.

**EVR-C29. Share and cap reasons can be confused.** `capped = eligible and not forwarded` (`ingest.py:468`) is true for
a share-blocked cluster, so the "capped first" order (SPEC.md:304-305) writes the cap text and counts `deferred`
twice. Fix: `capped = eligible and not share_blocked and not forwarded`; a share block counts only in
`deferred_events_share`.

**EVR-C30. The anomaly signal fires on a one-event deviation against a flat history.** `modified_z` returns
`math.inf` when the spread is zero (`baseline.py:490-494`) and the sentence would print "inf". Fix: also require the
value to exceed the median by at least `max(3, 0.25 x median)`; print "far above the usual count" for infinity; test.

**EVR-C31. The share read contract.** `status()` never returns `None` (`budget.py:191-231`). Fix: the tracker wraps
the call, treats an exception as `None`, and the "read failure fails open" test injects a raising gate.

**EVR-C32. Signatures and vocabularies.** `_has_asset_context` and `_asset_criticality` take `(entity_value, prefs)`
(`risk.py:30`, `:53`); `RouteDecision.gate` (`alert`, `allowlist`, `signal`, `volume`, `no_signal`, `risk_floor`) and
the explainer's `GATES` need a mapping table; with `routing_gate_applied` false in signal mode, the existing line
prints "(the floor does not apply to these events)" (`AwaitingReason.tsx:75-80`) even beside the asset signal. Fix:
state the signatures, the mapping, and show the routing line only inside the asset signal row in signal mode.

**EVR-C33. Machine text becomes the case summary.** The candidate summary is "Candidate awaiting analysis:
{reason}." (`pipeline.py:2238-2241`), shown as the Summary's system summary (`AiSummaryModule.tsx:128`, `:184`), and
an attach never refreshes it. Fix: a human sentence per reason ("Event activity: no signal sent these events to an
investigation."), refreshed when the reason changes.

**EVR-C34. "Changed on upgrade" never clears.** The Settings Callout is not dismissible and the flag is unwritable
(SPEC.md:131-132, :538-539). Fix: clear it when an admin saves `events_routing.mode` explicitly (audited), or make the
Callout dismissible per person.

**EVR-C35. The phone fit is untestable in Vitest.** jsdom has no layout (SPEC.md:510-511, :638-640). Fix: a Playwright
check at 390 and 360 px that the band row's `scrollWidth <= clientWidth` in both themes. Today's four segments already
use most of the 390 px row (shot `sweep-case-manager-390-light.png`).

**EVR-C36. Naming.** The scope is "Events" while its heading, rows and Callout say "Event activity", and Logs also shows
"events". Fix: one name, "Event activity" (or "Activity" if the width check fails), everywhere.

**EVR-C37. Legacy event candidates stay in Active forever.** `origin_role` is never inferred (SPEC.md:274-277, :706-707).
Fix: on attach, an open legacy candidate with no verdict, no decider and a cluster whose members are all events-role
takes `origin_role="event"` (derived from the members' role, not a build fact), audited in history; or an admin bulk
action "Move legacy event candidates to Event activity".

**EVR-C38. Demo signals read "not read here".** The Demo has no routing context (SPEC.md:351, :601-602), so the
What's new screenshot shows two "not read" rows. Fix: a Demo routing context with deterministic readings (baseline
learning "120 of 504", no reputation cached), still $0 and no share.

**EVR-C39. Placement drift.** `lib/types.ts` puts `Preferences.events_routing` after `background_scan_enabled`
(SPEC.md:680) while `config.py` puts it after `auto_investigate_risk_floor` (SPEC.md:135-136); `CaseEventsPage.member_total`
sits next to EVT's insert (`events/SPEC-CRITIQUE.md:378`). Fix: one placement; coordinate the `models.py` lines with EVT.

**EVR-C40. Smaller gaps.** The release note must state the full-list deprecation (D16); the reset time should print in
the viewer's zone with UTC (D24: "until 05:30 IST (00:00 UTC)"); the Batch funnel's own event model calls are not
share-limited (state it); truncation needs a named field in `/api/sources/health` for SRC; push-source event activity
cases cannot show events after the 500-row ring (D20) and need that sentence; the autopilot profile and the
`AutomationNudge` card do not mention event routing; per-feed routing overrides are a known limitation; the anomaly
signal is inert for about four weeks (504 observations per hour-of-week bucket) and the help should say so.

**EVR-C41. Late arrivals after an eviction are neither attached nor counted.** The floor is the newest time among the
incoming entries (SPEC.md:330) because stored keys carry no times, so a skewed or delayed event older than that is
dropped from the case. Fix: keep `member_event_millis` beside the retained keys (1,000 integers) so the floor is the
newest evicted event's time; test with a late event after an eviction.

## 3. What a demanding SOC lead would still miss

Against "the logs will soon be a part of it, event logs ... UI UX really needs to be excellent and smooth":

- Turning on the upgrade does not break the alerts they already run (C01) and the console tells them which sources need
  a role.
- A critical event never disappears from Active because the budget paused (C02), and inside the event budget the
  strongest signals go first (C21, C22).
- The queue stays calm under event volume: no refresh storm, no rows jumping (C05, C19), measured end to end (C06).
- The numbers stay right: SLA, posture, reduction and analyst outcomes are not polluted by event activity (C11, C12,
  C13), and "Alert reduction" keeps its meaning.
- They can see routing at work over a day (C20), see why a cluster was sent at the time it was sent (C08), and the
  copy says what the code does (C09, C10).
- They can tune noise from the case: suppress, allowlist, criticality, sort by volume (C19), and their own detection
  rules count (C18); a known-bad destination counts (C17); a critical server range is not a volume loophole (C07).
- The Demo shows a real event activity case with events, Scope and a meaningful "Why is this waiting?" (C04, C38).

## 4. Non-negotiables

| # | Holds as specified? | Note |
|---|---|---|
| 1 | Yes | No new log read at the gate; the forwarding route's rebuild is today's read-only path. |
| 2 | Partly | The share row is audited, but the per-cluster routing decision is not recorded (C08). |
| 3 | Yes | `decide()`, `risk.py`, `signatures.py` untouched; byte-identity test present. |
| 4 | Partly | No case is dropped, but late arrivals after an eviction are silently not attached (C41), and the upgrade changes which alerts reach a run (C01). |
| 5 | Yes | Chat changes are copy and explainer keys. |
| 6 | Yes | Pre-flight over the one ledger; but the copy misstates what is measured (C09). |
| 7 | Yes | Nothing new reaches a model. |
| 8 | Yes | Cache read only (C17 keeps it cache only). |
| 9 | Yes | Sentences are numbers and fixed words; keep it so for C17 and C18 (counts, never values). |
| 10 | No as written | "Smart and safe defaults" fails for un-declared alert feeds (C01) and for critical events deferred out of view (C02). |
| 11 | Partly | The spine test (C06) does not cover the spine at volume. |
| 12 | Yes | No index, table, namespace or dependency; three dynamically mapped case fields, none date-like. |

## 5. Merge risk and the entry budget

- Highest conflict risk: `state.py` (SRC, EVT), `router.tsx` (EVT, SRC, UIX budget), `settings-sections-meta.ts` (TRIAL,
  UIF), `models.py` near `CaseEventsPage` (EVT), `event_categories.json` `$comment` (EVT), `lib/api-case-records.ts`
  (EVT), the dashboard widget files UIX already agreed to leave (`ui/SPEC.md:440-445`), `BudgetCard.tsx` (handed to EVR
  by UIX, `ui/SPEC.md:564`). Fix per C26.
- Entry: only `router.tsx` reaches the entry (C27); every other new Console file is lazy. Measure stamped per DECISIONS.

## 6. Tests and acceptance to add

- Upgrade: un-declared roles migrate to volume with the review flag; declared roles migrate to signal (C01).
- A share-deferred high-severity event cluster is in Active and in SLA; a no-signal one is not (C02).
- Compact: the measured acceptance of C03.
- Demo: the three cases have rows, the forwarding route answers `no_signal`, Scope and Evidence render (C04).
- Volume: the real poller and pipeline, per-stage times, saves, bytes, refreshes and frames per tick (C05, C06).
- Asset cooldown (C07); recorded routing on the audit row and in the route (C08).
- SLA not tracked for event activity; the clock starts when it leaves (C11); metrics page excludes it (C12); event
  activity closes left out of analyst-confirmed outcomes (C13); bulk Reinvestigate bounded (C14).
- Member counts at 1,500 retained 1,000 for runbook match, tuner, triage and chat (C15); history size bound (C16).
- Reputation over member counterparts (C17); rule signal (C18); drain push-down (C22); `tool_input` without amounts
  for a viewer without `cost:view` (C24); the re-pin list (C25); Playwright phone fit (C35); late arrival (C41).

## 7. Journal entry (for the orchestrator to append)

### 2026-12-13 00:45Z, Round 19 EVR spec critic: independent critique of the events routing SPEC
- Context: adversarial review of docs/research/2026-12-round19/events-routing/SPEC.md against the code at c8cf92ca,
  DECISIONS (D13 to D16, house rules), critique.md sections 1 to 3 and 4.3 EVR, and the sibling EVT, SRC and UIX specs
  and critiques.
- Did: verified the spec's 26 code claims (routing figures rerun; Demo case list measured on ports 18524 and 15524,
  then stopped); wrote docs/research/2026-12-round19/events-routing/SPEC-CRITIQUE.md with 41 findings: 3 blockers
  (undeclared alert feeds lose investigation on upgrade; share or cap deferred signal clusters hidden from Active and
  SLA; the compact 40% acceptance is false, measured 97.5%), plus the Demo cases having no rows, the attach save and
  SSE flood, the volume test missing correlate and the real pipeline, the asset signal's volume loophole, unrecorded
  routing decisions, headroom copy, SLA clocks on event activity, metric and ground-truth contamination, bulk
  Reinvestigate bypassing the share, capped member counts in runbook match and the tuner, the Summary timeline lost to
  coalescing, inert reputation and rule signals, missing triage and routing telemetry, spend in audit tool_input,
  unlisted test re-pins, ownership collisions and the entry-path router edit.
- Tests: none run beyond the measurements above (read-only critique).
- Status: done.
- Next: the EVR spec writer applies the blockers first (C01 to C03), then C04 to C27; the orchestrator settles C26
  (ownership, SRC-CR-19 and SRC-CR-21) and C27 (router bytes) before the build starts.
