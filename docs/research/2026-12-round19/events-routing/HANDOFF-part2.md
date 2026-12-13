# EVR hand-off: part 1 (backend) to part 2 (Console and docs)

Branch `r19/evr`, from `c7088cbd`. Part 1 built SPEC sections 4.1 to 4.15, the volume test, section 6 and
`docs/automation/index.md`. Part 2 builds section 5 (the Console), the remaining docs and the screenshots (SPEC
section 10). Every JSON sample below was captured from the seeded Demo on this branch (ports 18561/15561) or from
the offline test app where the seeded Demo cannot produce it yet (noted per sample). Wire types are mirrored in
`webui/src/lib/types.ts` and `webui/src/lib/api-case-records.ts`; `npm run check:types` reports no drift.

## 1. What exists

| SPEC | Where | What |
|---|---|---|
| 4.1 | `backend/app/constants.py` | `CASE_MEMBER_KEYS_MAX = 1000`, `CASE_ATTACH_HOURS_MAX = 168` (beside `TERMINAL_CASE_STATUSES`); `ORIGIN_ROLES`, `EVENTS_ROUTING_MODES`, `EVENTS_SEVERITY_SIGNALS`, `ROUTING_SIGNALS`, `ROUTING_SIGNAL_RANK` (beside `IndexRole`) |
| 4.2 | `backend/app/config.py`, `backend/app/api/events_routing_settings.py` | `EventsRoutingConfig`; `BudgetConfig.events_share` (0.6); `Preferences.events_routing` directly before `enrichment`; the load migration (a stored document without the key gets `mode="signal"` and `changed_on_upgrade` true only when an explicit Events feed exists) and repair (one warning per repaired key); 422 on `PUT /api/settings`; `changed_on_upgrade` cleared when a body carries `events_routing.mode` and never settable |
| 4.3 | `backend/app/engine/events_routing.py` (new) | the six signals, `route_decision`, `routing_record`, the reasons and summaries, the Event activity predicate and its history marks, the events share (`events_share_state`, `EventsShareTracker`), `EventRoutingContext`, `undeclared_role_sources`, `simulate_routing` / `RoutingPreview` for SRC |
| 4.4 | `backend/app/engine/case_members.py` (new) | `merge_members` (newest 1,000 kept, floor = newest evicted time), `member_fields`, `append_attach_history` (one attach entry per UTC hour, 168 then a rollup), `EventAttachBuffer` (C05) |
| 4.5 | `backend/app/engine/forwarding.py`, `GET /api/cases/{id}/forwarding` in `routes.py` | nine gates, the routing keys, `recorded` |
| 4.6 | `backend/app/engine/poller.py` | `stage_ms`, `window_truncated` (inferred until SRC's flag), the role split delta, the POLL summary suffixes |
| 4.7 | `backend/app/engine/ingest.py`, `backend/app/agents/pipeline.py`, `backend/app/state.py` | the gate, `routing.forwarded` audit row before the run, routing counts, candidate summaries, the attach buffer, the routing context on the real pipeline |
| 4.8 | `backend/app/stores/noise_counters.py`, `backend/app/engine/noise_counters.py`, `routes_metrics.py` | sparse role split and routing counters, `read_routing_by_day`, `clear_source`, `role_split` / `alert_reduction` / `event_lane` / `routing_by_day`, "Records ingested" |
| 4.9 | `backend/app/models.py` | `RawEvent.role_declared`; `CaseRouting`; `Case.origin_role`, `member_count`, `member_event_millis`, `member_floor_millis`, `routing`; `CaseEventsPage.member_total` |
| 4.10 | `stores/cases.py`, `stores/sql/repositories.py`, `stores/base.py`, `routes.py` | `activity` filter and `member_count` sort pushed down; `compact`; the list echoes |
| 4.11 | `engine/metrics.py`, `engine/sla_reading.py`, `engine/shift_report.py`, `engine/analyst_outcomes.py`, `engine/case_aggregate.py`, `agents/chat_tools/stats.py`, member-count consumers | Event activity out of aging, SLA, attention and lifecycle samples; SLA starts at `left`; `origin_role` group and filter, `event_activity_open` metric |
| 4.12 | `engine/budget.py`, `api/routes_models.py` | `events_share` in `GET /api/budget/status` with `reached_at`; `PUT /api/budget` keeps the stored share when the body omits it |
| 4.13 | `engine/poller_manager.py`, stores | the two drain passes (event-born candidates second, by `routing.rank`, share checked per run) |
| 4.14 | `backend/app/api/routes_event_activity.py` (new feature router), `agents/proposer.py`, `engine/jobs.py` | the summary route and the two actions; bulk Reinvestigate refuses an Event activity case while the share is reached |
| 4.15 | `backend/app/realtime.py` | `"activity": true` on a `case.changed` frame of an Event activity case |
| 6 | `backend/app/engine/demo_event_activity.py` (new), `state.py` | the builder and `DemoRoutingContext` (wired on the Demo pipeline; the builder runs in Demo enable and reset) |
| 7.1 | `backend/tests/test_poller_volume.py` | the volume test (numbers in section 6 below) |
| docs | `docs/automation/index.md` | Admission by declared role, the events share, the Event routing section; knowledge corpus regenerated |

`connectors/elastic.py` `_tag_events` stamps `ev.role_declared = "role" in f.model_fields_set` (D41).
`decide()`, `engine/risk.py` and `engine/signatures.py` are byte-identical to `c8cf92ca` (tested in
`test_demo_event_activity.py`).

## 2. Constants and words part 2 maps

Stored `awaiting_reason` values (machine text; the Console maps them to its own words, never prints them raw):

| Constant | Value |
|---|---|
| `NO_SIGNAL_REASON` | `no routing signal: event clusters go to an investigation on a signal, not on volume` |
| `EVENTS_SHARE_REASON_DAILY` | `deferred: event investigations reached their share of the daily AI budget` |
| `EVENTS_SHARE_REASON_MONTHLY` | `deferred: event investigations reached their share of the 30-day AI budget` |
| `DEFERRED_PREFIX` | `deferred:` (every budget or cap hold; a case with it stays in Active) |

Stored summaries: no signal "Event activity: no signal sent these events to an investigation."; share "Waiting for
budget room: investigations of event clusters stopped at their share of the AI budget."

Routing gates (`RouteDecision.gate`, `CaseRouting.gate`): `alert`, `allowlist`, `signal`, `volume`, `no_signal`,
`risk_floor`. Explainer gates (`GET .../forwarding` `gate`): `ignored`, `suppressed`, `background_scan`,
`severity_floor`, `auto_correlate`, `no_signal`, `risk_floor`, `events_share`, `forwarded` (plus `unknown` when the
events are no longer readable). `forwarded_by` is the decision gate for a forward (`alert`, `allowlist`, `signal`,
`volume`), else `null`.

Signals, in this order everywhere: `allowlist`, `rule`, `severity`, `reputation`, `anomaly`, `asset`. States:
`fired`, `not_fired`, `learning`, `off`, `unavailable`, `not_read`, `not_applicable`. Ranks (the drain's order and
the routing counters' key): allowlist 7, reputation 6, severity_critical 5, anomaly 4, rule 3, severity_high 2,
asset 1. A signal's `sentence` is server text built from numbers and configuration only (render as a text node);
the full list is in `engine/events_routing.py` (`_allowlist_signal` to `_asset_signal`). In the recorded form
(`CaseRouting.signals`) the sentence is left out; `value` and `threshold` are floats or null. A learning anomaly
records `value` = observations so far and `threshold` = observations needed (for example 0 of 504).

History marks on a case: `{"event": "event_activity", "state": "entered" | "left", "ts", "reason"?}`; one `attach`
entry per UTC hour `{"event": "attach", "ts", "first_ts", "added_events", "attaches"}` (beyond 168 the oldest fold
into one entry with `"rollup": true`); `{"event": "origin_inferred", "origin_role": "event"}` for a legacy
candidate (C37).

Audit actions (both catalogs, category `agent`): `routing.forwarded` "Event cluster sent to an investigation"
(`action_type=poll`, actor `poller`, written before the run, `tool_input.routing` the record);
`routing.events_share_reached` "Event investigations stopped at their budget share" (`action_type=decision`,
surface `automated_scan`, `tool_input {share, window, utc_day}`, no amounts, once per UTC day per process). The
suppression draft writes an `action_type=proposal` row with actor the person ("drafted suppression proposal {id}
from event activity ..."); the allowlist writes `settings.updated`.

Job item sentence (bulk Reinvestigate, `engine/jobs.py`): "The day's AI spend reached the share of the budget for
event clusters, so this one was not investigated."

## 3. Wire shapes

### 3.1 `GET /api/events-routing` (`cases:read`; names need `sources:read`)

Seeded Demo (the Demo has no explicit Events feed on this branch, so the implicit source is listed and nothing is
Event activity yet):

```json
{"mode": "signal", "changed_on_upgrade": false,
 "undeclared": [{"source_id": "elasticsearch", "name": "", "implicit": true}],
 "counts": {"event_activity_open": 0}}
```

Offline test app with a declared Events feed and one Event activity case:

```json
{"mode": "signal", "changed_on_upgrade": false, "undeclared": [], "counts": {"event_activity_open": 1}}
```

`name` is `""` for the implicit source (the Console words it "This deployment's Elasticsearch connection") and for
every row when the caller lacks `sources:read`. `counts.event_activity_open` is `null` when the store read fails.

### 3.2 `GET /api/cases` additions

New query parameters: `activity=only|exclude` (any other value: `400` "unknown activity '<v>'; expected one of
['exclude', 'only']"; with `review`: `400` "activity and review are mutually exclusive; send one"),
`compact=true` (the three member lists are left out of every row), `sort_field=member_count` (missing sorts last).
Echoes, seeded Demo:

```json
{"total": 15, "window_total_exact": true, "sortable_fields": ["created_at", "updated_at", "risk_score"],
 "sort_field": "member_count", "sort_order": "desc", "limit_applied": 1, "offset_applied": 0, "max_offset": 9999,
 "status_group_applied": "active", "activity_applied": "exclude",
 "events_routing": {"mode": "signal", "changed_on_upgrade": false}, "compact_applied": true}
```

`activity_applied` and `events_routing` appear only when `activity` was sent; `compact_applied` only with
`compact=true`. A compact row still carries `member_count`, `member_floor_millis`, `origin_role` and `routing`.
The detail (`GET /api/cases/{id}`) always carries the full lists; read member data from it, never from a compact row.

### 3.3 Case fields (offline, an Event activity case from `handle_clusters`)

```json
{"origin_role": "event", "member_count": 6,
 "member_event_millis": [1797132940445, 1797132964245, 1797132988045, 1797133011845, 1797133035645, 1797133059445],
 "member_floor_millis": 0,
 "routing": {"mode": "signal", "gate": "no_signal", "forwarded_by": null, "fired": [], "rank": 0,
   "role_declared": true, "decided_at_ms": 1797133060448,
   "signals": [
     {"signal": "allowlist", "state": "not_fired", "value": null, "threshold": null},
     {"signal": "rule", "state": "not_fired", "value": 0.0, "threshold": 1.0},
     {"signal": "severity", "state": "not_fired", "value": 0.0, "threshold": null},
     {"signal": "reputation", "state": "off", "value": null, "threshold": null},
     {"signal": "anomaly", "state": "learning", "value": 0.0, "threshold": 504.0},
     {"signal": "asset", "state": "not_applicable", "value": null, "threshold": null}]},
 "awaiting_reason": "no routing signal: event clusters go to an investigation on a signal, not on volume",
 "summary": "Event activity: no signal sent these events to an investigation.",
 "history": [{"ts": "2026-12-13T03:37:40.448631+00:00", "event": "event_activity", "state": "entered"}]}
```

`member_count` covers the lists (a legacy case reads its list length). "The case keeps its newest {retained} of
{total} events." applies when `member_count > len(member_event_keys or member_event_ids)`.

### 3.4 `GET /api/cases/{id}/forwarding` additions

Seeded Demo, an alerts-role case (the Demo routing context's share is `off` by design, C38):

```json
{"case_id": "demo-00000539-0004", "gate": "forwarded", "forwarded": true, "dropped": false,
 "sentence": "Auto-investigated: background scan is on, the cluster is above its severity_floor, Auto-Correlate is on, and it is an alerts-role SIEM detection.",
 "source_id": "demo-entra-id", "is_alert": true, "notes": [], "routing_total": 31.49, "risk_floor": 70.0,
 "routing_gate_applied": false, "routing_terms": ["..."], "routing_weight_total": 0.6,
 "routing_mode": "signal", "role_declared": true, "forwarded_by": "alert", "signals": [], "origin_role": "alert",
 "events_share": {"share": 0.6, "applies": false, "reached": false, "reason": "off", "window": null,
   "limit_usd": null, "spent_usd": null, "monthly_limit_usd": null},
 "recorded": null}
```

For a declared event cluster in signal mode `signals` holds all six with `sentence`; `recorded` is
`{mode, gate, forwarded_by, fired, signals, rank, role_declared, decided_at}` (ISO) or `null` (a case routed before
0.2.1). The share amounts are `null` without `cost:view`; `reached` reaches every caller. Sentences: no signal
"Registered as a candidate: event clusters go to an investigation on a signal, and none fired: {the six sentences
joined}."; share "Registered as a deferred candidate: the day's AI spend reached {p}% of the daily budget, so
investigations of event clusters wait until there is room." (monthly: "the 30-day budget"); an undeclared cluster
adds the note "Its feed does not declare a role, so it is routed on the routing score as before version 0.2.1."

### 3.5 `GET /api/budget/status` addition (seeded Demo)

```json
{"events_share": {"share": 0.6, "applies": true, "reached": false, "reason": "applies", "window": "daily",
  "limit_usd": 6.0, "monthly_limit_usd": null, "reached_at": null}}
```

`reason`: `off` (budget off), `share_off` (share 1.0), `no_ceiling`, `warn_mode`, `applies`. `reached_at` is the
newest `routing.events_share_reached` row of the UTC day (ISO) when `reached`, else `null`. `limit_usd` and
`monthly_limit_usd` are `null` without `cost:view`. `PUT /api/budget` takes `events_share` (0 to 1; outside: 422)
and keeps the stored share when the body omits it.

### 3.6 `GET /api/metrics/noise-reduction` additions (seeded Demo)

```json
{"role_split": {"available": false, "complete": false, "from": null, "events_ingested": null,
   "other_ingested": null, "events_clustered": null},
 "alert_reduction": {"basis": "all_records", "records": 167, "cases": 38, "rate": 97.6,
   "from": "2026-12-13T03:36:54.639814+00:00"},
 "event_lane": null, "routing_by_day": []}
```

With a split (`test_noise_counters_role_split.py`): `role_split {available: true, complete, from, events_ingested,
other_ingested, events_clustered}`; `alert_reduction.basis` `alert_feeds` when the split hours hold event-feed
records (records = every record minus event-feed records, cases = windowed cases whose origin is not `event`);
`event_lane {records, clusters, event_activity_open, forwarded_on_signal, held}`; `routing_by_day [{day, by_signal,
no_signal, deferred_share, deferred_cap, undeclared_volume, event_clusters}]`. The first stage's label is now
"Records ingested" (`stages[0].label`).

### 3.7 `GET /api/cases/{id}/events` addition (seeded Demo)

```json
{"case_id": "demo-00000539-0004", "available": true, "reason": null, "returned": 1, "expected": 9,
 "member_total": 9, "truncated": true, "limit": 1, "next_cursor": "1"}
```

### 3.8 The two actions (offline test app)

`POST /api/cases/{id}/event-activity/suppression` (`cases:write`):

```json
{"ok": true, "proposal": {"id": "prop-5fae...", "kind": "suppression", "status": "pending",
  "payload": {"field": "rule.id", "value": "web-scan",
    "reason": "Proposed from event activity case case-d5a8...", "confidence": 0.95,
    "rationale": "Event activity case case-d5a8... (ip:198.51.100.30, rule web-scan): rule.id==web-scan appeared in 100% of its 5 member event(s). Suppressing this exact field==value would keep these events out of new cases. Review before approving.",
    "source_case_ids": ["case-d5a8..."], "created_by": "analyst", "expires_at": "...", "enabled": true},
  "created_by": "analyst", "...": "the rest of Proposal"}}
```

`POST /api/cases/{id}/event-activity/allowlist` (`settings:manage`):

```json
{"ok": true, "rule": "web-scan", "added": true, "auto_forward_allowlist": ["web-scan"]}
```

A second call answers `"added": false` and writes nothing.

## 4. Error codes (`detail: {code, message}`)

| Route | Status, code | Message |
|---|---|---|
| both actions | 404 `case_not_found` | "Case not found." |
| both actions | 409 `event_activity_required` | "This action needs an open Event activity case." |
| both actions | 409 `single_rule_required` | "This action needs a case whose events come from exactly one rule." |
| suppression | 422 `suppression_not_derivable` | "No safe field and value covers most of these events." |
| suppression | 503 `audit_unavailable` | "The audit log could not record the proposal, so nothing was drafted. Try again." |
| suppression | 503 `proposal_store_unavailable` | "The proposal could not be saved. Try again." |
| allowlist | 503 `audit_unavailable`, 409 `settings_conflict`, 409 `demo_mode_changed` | the audited settings write's own |
| `PUT /api/settings` | 422 (string detail) | "Invalid settings: events_routing.mode must be \"signal\" or \"volume\" (received ...)"; the same form for `severity_signal`, `mitre_rule_signal`, each whole-number bound ("must be a whole number from {lo} to {hi} (received ...)") and "budget.events_share must be a number from 0 to 1 (received ...)" |
| `GET /api/cases` | 400 (string detail) | the two `activity` sentences in 3.2 |

## 5. Deviations from the SPEC, with reasons

1. **`member_count` is not in `CASE_SORT_FIELDS`.** The contract tests require every sort field to be mapped in the
   Elasticsearch case template, and `es/*` is not EVR's to edit. It is accepted through a separate constant and
   pushed down with `unmapped_type: long` and `missing: _last`; `sortable_fields` therefore does not list it, while
   `sort_field` echoes it. INT may add the mapping and the constant together.
2. **`event_activity_excluded` keys appear only when above zero** (aging, SLA blocks, the shift report), so every
   existing output stays byte-identical on a deployment without Event activity.
3. **Posture `fetch_case_page` is unchanged.** It now serves chat only; posture reads `fetch_case_population` and the
   exclusion is applied at the metric level. Crowding of the newest 5,000 remains the stated limitation.
4. **The routing record reaches the case builders through a context variable** (`_ROUTING_RECORD` in
   `agents/pipeline.py`) rather than a keyword through every internal layer; `investigate_cluster(..., routing=)`
   and `register_candidate(..., routing=)` are the public entry points.
5. **`RouteDecision` has an extra `top` field** (the fired signal with the highest rank) so the routing counters
   count a forward once under it.
6. **Volume-mode forwards of declared feeds count under `by_signal["volume"]`** (and `["allowlist"]`) in the routing
   counters; `event_lane.forwarded_on_signal` counts the six signals only.
7. **The noise counter size bound.** Measured worst case with seven-digit counts in every key: 200 B for the two band
   maps, 247 B for `routing` (all six signals plus `volume` and four counters, which one hour holds only if the mode
   changed within it) and 31 B per source-hour, about 1.31 MB at 2,160 hours and 5 sources (the SPEC said 160 B and
   1.18 MB, counting fewer `by_signal` keys). Typical stays under 0.70 MB. Tested at those numbers.
8. **`alert_reduction` counts cases from the route's windowed case page**, not a separate
   `aggregate_cases(group_by=("origin_role",))` read; a truncated page is already flagged in `cases_meta`.
9. **Suppression on a multi-rule case answers `409 single_rule_required`** (the allowlist's code) instead of the
   proposer's silent `None`, so the Console can say why.
10. **The Demo builder only counts records from feeds declared as Events** (`role_declared`), and skips an entity a
    signal would send to an investigation (a case that claims no signal must be one). Case ids are `demo-evt-` plus a
    hash of the signature (the Demo write guard needs the `demo-` prefix), tagged `demo`.
11. **The Demo builder reads through the connector's public poll read** (`poll_scan` or `poll_feed_scan` from the
    window start), which is bounded by the connector's page limits; fine for the Demo corpus.
12. **`GET /api/events-routing` reads `execution_prefs`** (the Demo settings while Demo is on); the forwarding route
    keeps reading `state.prefs` for the gate, as before.

## 6. Volume test (`backend/tests/test_poller_volume.py`)

The real poller and pipeline over the in-memory stores, 500 entities on a declared Events feed, load average about
2 on 4 shared CPUs. Tick 1: 2.97 s, 500 saves, 2,120,287 B written, 500 frames, 501 audit rows (`stage_ms` read
19.8, correlate 1,524.9, handle 964.1). Tick 2 with no new events: 2.49 s, 0 saves. A tick 120 s later: 3.14 s, 500
saves, the largest case 4,704 B. The 1 million events an hour variant (`EVR_VOLUME_1M=1`, skipped by default): tick 1
4.43 s (833 saves), tick 2 4.07 s.

## 7. Cut, and why

- **Seeded-Demo Event activity cases on this branch.** The builder and its wiring are in; the Round 18 Demo corpus
  has no `srv-` or `ws-` hosts and no declared Events feed, so the seeded Demo shows none until EVT's corpus and feeds
  merge. INT pins the host names, counts and the `no_signal` route assertions (SPEC section 6, D41).
- **The EVR ratchet file (`EVR.json`) and the Case Manager table density** (D45) are Console work for part 2.
- **The router count records.** Adding `routes_event_activity.py` makes `test_docs_round13_records.py` expect 49
  feature routers in `AGENTS.md` and `docs/HANDOFF.md`, which only the records package edits (with the other Wave 1
  routers counted together).

## 8. What part 2 must do

1. SPEC 5.1 to 5.3 and 5.5 first, then 5.4, 5.6, 5.7 and the Event activity tools, against the shapes above
   (`getEventsRouting()`, `draftEventActivitySuppression(id)`, `allowlistEventActivityRule(id)` in
   `webui/src/lib/api-events-routing.ts`; `caseMemberCount`, `caseMembersRetained`, `memberRetentionText`,
   `isEventActivity` in `webui/src/lib/case-members.ts`, mirroring `engine/events_routing.is_event_activity`).
2. Map the reason constants (section 2) to Console words; never print a stored reason or a sentence as HTML.
3. Case Manager: `activity=exclude` on Active, `activity=only` with `sort_field=member_count` on the Event activity
   scope, `compact=true` on every queue read; react to `"activity": true` on `case.changed` frames.
4. The webui re-pins for "Records ingested" listed in SPEC 7.2 (the "Alert reduction" pins stay).
5. Settings: `advanced` `ownedKeys` adds `events_routing`, the `advanced-event-routing` anchor, then
   `npm run gen:console-map` and `backend/.venv/bin/python scripts/build_app_knowledge.py` (the automation page's
   breadcrumb **Settings → Advanced → Event routing** resolves only to `settings:advanced` until the anchor exists).
6. The remaining docs of SPEC section 9 (case manager scope, KPI glossary, explainable numbers, `docs/USAGE.md`) and
   the screenshots of SPEC section 10 (the Event activity screens need EVT's corpus; capture what this branch can and
   name the rest).

## 9. Re-pinned and new backend tests

Re-pinned: `test_round4_wave3_eventdetect.py` (nine gates, new `to_dict` keys), `test_round12_case_aggregate.py`
(`origin_role` group), `test_chat_tools_noise_coverage.py`, `test_demo_chat_e2e.py`, `test_demo_chat_planner.py`
("Records ingested" and "records ingested" in the Demo chat noise answer), `test_kpi_strip_bindings.py` (a comment).
New: `_evr_helpers.py`, `test_events_routing_gate.py`, `test_events_routing_explain.py`, `test_events_share.py`,
`test_events_routing_config.py`, `test_case_members_bound.py`, `test_attach_buffer.py`, `test_origin_role.py`,
`test_event_activity.py`, `test_case_list_activity.py`, `test_member_count_consumers.py`,
`test_reputation_counterparts.py`, `test_forwarding_route_signals.py`, `test_realtime_activity_frame.py`,
`test_poller_volume.py`, `test_noise_counters_role_split.py`, `test_event_activity_routes.py`,
`test_demo_event_activity.py`.
