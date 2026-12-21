# Round 19 EVT: hand-off from part 1 (backend) to part 2 (Console and docs)

Branch `r19/evt` from `c7088cbd`. Part 1 built section 10's backend list in full; nothing in part 1 was
cut. Everything below is on the branch and covered by offline tests. The binding spec is `SPEC.md` beside
this file; this note records what exists, the exact wire shapes, the error copy, every deviation and what
part 2 must do.

## 1. What exists

| Piece | File | Notes |
|---|---|---|
| The HUNT-04 filter grammar | `backend/app/connectors/filter_grammar.py` | Pure. `parse(q)`, `check_query(parsed, sources, now_ms, policy)`, `compile_dsl(ast, ctx)`, `evaluate(ast, ctx, ev)`, `grammar_family(cap)`, `condition_text`, `values_text`, `ISSUE_MESSAGES`, `VIRTUAL_HINTS`, `FieldPolicy.MODEL` with `MODEL_FIELDS` |
| The golden value-to-text table | `webui/src/lib/query-text.contract.json` | `{"$comment", "cases": [{field, value \| values, mode, text}]}`, `text: null` when refused. pytest reads it; part 2's Vitest must too |
| The explorer engine | `backend/app/engine/log_explore.py` | Targets, preparation, merged paging, signed cursor, compact rows, histogram, field statistics, catalog, values, context |
| Seven routes | `backend/app/api/routes_logs_explore.py` | A new feature router (auto-discovered), prefix `/api/logs/explore`, all `sources:read` |
| Models | `backend/app/models.py`, block after `LogEventView` | SPEC 4.8 as written, with the deviations in section 5 |
| Audit | `logs.searched` in `backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts`, directly after `case.events_viewed` | Access and identity, label "Logs searched". The `$comment` sentence is left to INT |
| Audit target type `logs` | `backend/app/models.py` `AuditTargetType`, `webui/src/lib/types-audit.ts` | Its own line in both, so other packages' additions merge cleanly |
| Log rows carry `role` and `feed_id` | `backend/app/engine/log_rows.py` `log_row` | Every caller: `GET /api/logs`, `GET /api/sources/{id}/logs`, `GET /api/cases/{id}/events`, `GET /api/logs/event` (`row`). `SourceLogRow` and `UnifiedLogRow` gain optional `role`, `feed_id` (and `index` on `UnifiedLogRow`) |
| The Demo events corpus | `backend/app/engine/demo_event_logs.py`, wired in `backend/app/engine/demo_elastic.py` | 5,059 documents for seed 1337 at the pinned clock (4,600 to 5,400 at any clock), 14 days, 42 detections in `logs-demo-ecs-alerts-*`, two feeds, `@timestamp` typed `date`, `client.log_date_fields` (D34), `count_since(ms)`, health `alerts_total` 42 |
| Operator probe | `scripts/probe_log_explore.py` | Read-only, prints no document value; tested against a stub HTTP server |
| Route samples from the seeded Demo | `docs/research/2026-12-round19/events/samples/*.json` | `{status, body}` per file; long lists trimmed (`_trimmed` says how many were kept) |
| Generated types | `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | Regenerated for the explorer models and routes only; `npm run check:types` reports no drift |

Tests (all offline): `test_filter_grammar.py`, `test_filter_grammar_text.py`, `test_filter_grammar_compile.py`
(families, virtual fields, the 500-query property test, 40-query native/Python parity on the Demo corpus),
`test_log_explore_search.py`, `test_log_explore_histogram.py`, `test_log_explore_fields.py`,
`test_routes_logs_explore.py`, `test_log_rows_role.py`, `test_demo_event_logs.py`, `test_probe_log_explore.py`,
with the shared helpers in `tests/explore_support.py`.

## 2. The routes

| Route | Body or query | Answer | Audited |
|---|---|---|---|
| `POST /parse` | `{q}` | `LogQueryParse` | no |
| `POST /search` | `{q, from, to, now_ms?, timeout_s?, lane?, sort, size, columns, cursor?, since?}` | `LogExploreResult` | yes, every call that read a source |
| `POST /histogram` | `{..., split: level \| role \| source \| matched_as, zone}` | `LogHistogramResult` | yes |
| `POST /fields` | `{..., paths (<= 40), top (<= 12)}` | `LogFieldsResult` | yes |
| `GET /catalog?lane=` | | `LogFieldCatalog` | no |
| `POST /values` | `{..., field, prefix}` | `LogValuesResult` | yes, unless `basis: "fixed"` |
| `GET /context?source_id&id&index&before&after&same&lane` | | `LogContextResult` | `logs.event_viewed` |

`from` and `to` take date math or ISO-8601; send absolute ISO from `resolveRange` and `now_ms` (the run's
clock). Later pages and Live reuse the window: the server takes `now_ms` from the cursor, so a relative
`from` resolves to the same instant on every page. `lane` matches `^[a-z][a-z0-9-]{0,23}$`; the default is
the route name. The Console's lanes: `rows`, `live`, `chart`, `chart-matched`, `fields-shown`, `fields-other`,
`fields-top`, `values`, `context`, `catalog`.

### 2.1 Compact row (`rows[]`, `anchor`, `before[]`, `after[]`)

Keys in this order, absent values left out (never `null`):

`id, index (native sources only), ts (ISO UTC, "+00:00" like log_row), ts_ms, source_id, source_name, role
("events" | "alerts"), feed_id ("" without feeds), feed_label (only when the feed has one), level (info, low,
medium, high, critical, on the source's own scale), severity (raw), rule, source_ip, dest_ip, dest_port
(number when numeric), user, host, action, outcome, message (<= 512 characters), matched_as (words, only with
one top-level entity term), fields ({path: text} for requested columns, each <= 256 characters, lists joined
with ", ")`.

From the seeded Demo (`samples/context.json`, the anchor):

```json
{"id": "demo-es-4475", "index": "logs-demo-ecs-events-2026.12.13", "ts": "2026-12-13T02:58:04.719000+00:00",
 "ts_ms": 1797130684719, "source_id": "demo-elastic", "source_name": "Elasticsearch (ECS logs)",
 "role": "events", "feed_id": "ecs-logs", "feed_label": "ECS event logs", "level": "info", "severity": 5.0,
 "rule": "dns", "source_ip": "10.40.1.55", "dest_ip": "10.41.0.53", "dest_port": 53, "host": "ws-0155",
 "action": "dns_query", "outcome": "success", "message": "DNS A query for auth.idp.example answered"}
```

(`rule` is the rule name when the event has one, else the source's rule field, which defaults to
`event.module`; see deviation 4.)

Measured on the seeded Demo, last 24 hours, no query, six sources: a 200-row first page is 95,512 bytes of
rows (mean 478 bytes a row) and 100,797 bytes with the envelope, inside the 120 KB and 600-byte budgets. A
14-day page of 200 Demo Elasticsearch rows: 102 KB. Load is indicative (a 4-CPU machine shared with three
other agents); the orchestrator re-measures.

### 2.2 Source status (`sources[]` on search, histogram and fields)

```json
{"source_id": "demo-splunk", "source_name": "Splunk Enterprise Security (HEC)", "ok": true, "error": null,
 "mode": "ring", "has_feeds": false, "skipped": false, "skipped_reason": null, "left_out_after": null,
 "returned": 40, "total": {"count": 40, "relation": "eq"}, "scale_max": 100.0, "took_ms": 297,
 "warnings": [], "kql": null, "dsl": null}
```

`error`: `timeout`, `error`, `refused` (the cluster does not allow patterns; show the sentence
`lx.REFUSED_SENTENCE`, "This source does not allow patterns, so it was not searched with this query.") or
`unavailable` (reserved). `skipped_reason` is one of the fixed sentences: "The query names other sources.",
`"{f}" is not in this source.`, "This source has no alerts feed.", `This source has no feed named "{v}".`,
"The query cannot match anything here.", and on a later page "This source was added after this search
started." `kql` is null for a ring source and for a query with a `?` pattern (no KQL form). `dsl` is the
body sent, or null past 32 KB. `warnings` are the query warnings that name this source.

### 2.3 Envelopes

- **Search**: `{rows, sources, total {count, relation}, first, last, more, cursor, position_approximate, newer,
  window {from_ms, to_ms, from_iso, to_iso, now_ms}, query (LogQueryParse with the source checks), partial}`.
  `first` and `last` are 1-based (0 and 0 with no rows). `more` is false at 2,000 rows. A later page carries
  the first page's total. With `since`: no cursor, `more: false`, `newer {count, relation}` is the matches at
  or after `since`. Samples: `search-first-page.json`, `search-second-page.json`, `search-live.json`,
  `search-entity.json`.
- **Histogram**: `{interval ("15m"), interval_ms, calendar, series [{key, label}] in stack order, buckets
  [{start_ms, counts {key: n}}] zero-filled over the window, total, first_ms, last_ms, sources, window,
  partial}`. Level series: info, low, medium, high, critical (labels "Info" ... "Critical"); role: events,
  alerts; source: one per source id with its name; matched-as: label keys (`source`, `destination`, `client`,
  `server`, `user`, `target`, `host`, `url`, `dns`, `file`, `process`, `other`, `related_only`) with the
  Round 18 words, only those with events. Samples: `histogram-level.json`, `-role`, `-source`,
  `-matched-as`.
- **Fields**: `{total, fields [{path, family, present, present_relation, top [{value, count}], other_count,
  distinct, basis (exact | sample | partial | ring), sample_size, sources}], sources, window}`. `family` is the
  grammar family (keyword, text, string, ip, number, date, boolean, conflict, other). The Console computes the
  percentages. Samples: `fields-common.json`, `fields-top-event-outcome.json`.
- **Catalog**: `{fields [{path, family, searchable, aggregatable, conflict, sources}] sorted by path (at most
  3,000), virtual [{name, hint}], truncated, common [paths]}`. Sample: `catalog.json` (189 fields on the Demo).
- **Values**: `{values [{value, count}] (<= 10), basis (exact | partial | ring | fixed)}`; fixed answers carry
  `count: 0`. Samples: `values-event-outcome.json`, `values-level-fixed.json`.
- **Context**: `{source_id, source_name, available, reason (not_found | aged_out | source_unavailable),
  anchor, before (newest first), after (oldest first), before_more, after_more, same, same_value,
  same_unavailable}`. Sample: `context.json`.
- **Parse**: `{q, ok, normalised, issues [{code, message, start, end, severity, source_ids, suggestions}],
  tokens [{start, end, kind}], entity {kind, value, role, start, end} | null, fields, top_or, conjuncts
  [{start, end, negated, field, value}]}`. Positions are UTF-16 code units, `end` exclusive. Issues are sorted
  by position. Samples: `parse-two-issues.json` (an unknown field beside an unclosed bracket, plus two
  warnings), `parse-warning.json` (`lowercase_operator`), `parse-conjuncts.json`.

## 3. Errors (detail `{code, message, ...}`)

| Status | Code | Message (exact) |
|---|---|---|
| 400 | `logs_query_invalid` (+ `issues`) | The query has a problem. See the marked part. |
| 400 | `logs_window_invalid` | The time range is not valid. |
| 400 | `logs_window_too_wide` | Logs reads at most 90 days at a time. Narrow the time range. |
| 400 | `logs_columns_invalid` | A column must be a field name. (also an invalid `paths`, `top` or `/values` field) |
| 400 | `logs_cursor_invalid`, `reason: "expired"` | This page is older than a day. Search again. |
| 400 | `logs_cursor_invalid`, `reason: "mismatch"` | This page cannot continue. Search again. |
| 400 | `logs_split_unavailable` | Matched as needs exactly one entity condition, such as @ip:10.0.0.1. |
| 400 | `log_event_bad_source`, `log_event_bad_id`, `log_event_bad_index` | the `GET /api/logs/event` messages |
| 404 | (detail `"Source not found"`) | a `/context` source not visible in the active view |
| 409 | `logs_superseded` | A newer search replaced this one. |
| 429 | `logs_busy` (header `Retry-After: 2`) | Several log searches are still running for you. Wait a moment and try again. |
| 503 | `logs_no_sources` | No source can be searched yet. Add a source in Sources. |
| 422 | (FastAPI) | a query over 8,192 characters or a malformed body; the grammar answers 2,001 to 8,192 with `too_long` |

Every issue message is in `filter_grammar.ISSUE_MESSAGES` (the Console shows the server's `message`; it
mirrors no copy). Codes: `bad_text`, `too_long`, `too_many_conditions`, `too_deep`, `list_too_long`,
`value_too_long`, `too_complex`, `unclosed_quote`, `unclosed_paren`, `unexpected_paren`, `missing_value`,
`missing_operand`, `value_list_and`, `bad_range`, `bad_field_name`, `unknown_field` (with `suggestions`),
`unknown_keyword`, `unknown_source`, `unknown_feed`, `virtual_pattern`, `virtual_range`, `bad_level`,
`bad_role`, `bad_rule`, `bad_entity`, `bad_number`, `bad_ip`, `bad_date`, `bad_boolean`,
`use_range_for_dates`, `range_not_supported`, `wildcard_not_allowed`, `wildcard_on_text`,
`wildcard_free_text`, `leading_wildcard`, `type_conflict`, `field_not_allowed`; warnings
`lowercase_operator`, `field_absent`, `types_unknown`, `python_match`. A `{f}` or `{v}` in a message is a
quoted plain value (`"event.outcom"`), never bare.

## 4. Audit

`logs.searched`: one row per viewer, sha256 of the normalised query and the sorted ids of the sources read,
per ten minutes, written after the read and before the answer (best effort, like `logs.event_viewed`), on
`state.audit` (the Demo audit in Demo Mode). `action_type=AUDIT_VIEW`, `surface="logs"`, `actor_type="human"`,
`outcome` `success` or `partial`, `source_id` when exactly one source was read, `target {type: "logs", id:
"explorer", label: "Logs"}`, `result_summary` such as `Searched the logs: "user.name:alice" in 1 source,
13 Dec 2026 02:00 to 03:00 UTC.` (or `everything` for an empty query), `tool_input {q, source_ids, from, to,
sort, via}`. None for `/parse`, `/catalog`, fixed `/values`, a query error, a superseded call or a call that
read no source (every source skipped).

## 5. Deviations from the spec, each with its reason

1. Two issue codes added: `value_too_long` ("A value is at most 1,024 characters.") because SPEC 4.2 limits a
   phrase to 1,024 characters without a code for it (a typed word over 1,024 gets it too, matching what
   `condition_text` refuses); `bad_rule` ("A rule is 1 to 256 characters on one line.") for an `@rule` value
   the Round 14 rule check refuses.
2. `bad_entity` shows `validate_entity`'s message without its engine prefix "Invalid input: ", capitalised
   and ending with a full stop ("Entity is not an IP address or CIDR network."): it is shown to a person.
3. `timeout_s` is `float | None` on the request models (the spec wrote `= 8.0`): absent means the route's own
   default (search 8, histogram 10, fields 10, values 5, context 8, catalog 8), which a fixed default would hide.
4. The compact row's `rule` is the rule name first, then the rule field's value. `log_row` keeps
   `rule or rule_name`. The default rule field is `event.module`, so a detection would otherwise show its
   module ("vpn") as its rule. Routine Demo events still show their module (the deployment's rule field);
   part 2 may show the Rule column only when it differs from the module, or leave it as the source says.
5. `matched_as` on a row holds the Round 18 words ("Source", "Related only"); the histogram's matched-as series
   use the label keys with the words as `label`.
6. The audit target type `logs` is new in the shared vocabulary (`models.py`, `types-audit.ts`;
   `test_round14_contracts.py` re-pinned).
7. Cursor positions: a source that failed on the first page keeps `{d: true, o: 0, e: kind}` so later pages
   still report its error (the spec gave it no position); a source failing later stores `e` beside `o`. A
   source added after the first page is reported skipped on later pages with "This source was added after
   this search started."
8. `/parse` checks the fields of every condition that parsed even beside a syntax error, so a person sees
   every problem at once; issues are sorted by position (global notes at 0 come first).
9. `field_absent` is reported once per field, on its first condition; `unknown_field` marks every occurrence.
10. The histogram `total` of the matched-as split is the matching events (the series overlap); the other splits
    add up their bars as specified.
11. `took_ms` is the source's preparation plus its read, measured inside one event loop: in-memory sources
    report about the same figure because they queue behind each other.
12. Distinct values across several sources are the sum of each source's distinct count (an upper estimate;
    the Explain already says "an estimate").
13. Values for entity keywords come from one field each: `@ip` the source IP field, `@user` the user field,
    `@host` the host field, `@domain` `url.domain`, `@hash` `file.hash.sha256`, `@url` `url.full`; `@rule`
    the rule field. `@level`, `@role`, `@source` and `@feed` answer from fixed lists.
14. Small syntax choices the spec left open: `too_long` marks the characters past 2,000; a `-` followed by a
    space or the end, `()`, and `AND` or `OR` with nothing before it are `missing_operand`; a condition
    starting with `:`, `<` or `>` is `bad_field_name`; a stray `[` or `]` is `bad_range`; `TO` outside a
    range is an ordinary word; lowercase `and`, `or`, `not` (any letter case but capitals) raise
    `lowercase_operator` wherever they stand; a control character inside a phrase is a value (only outside a
    phrase is it `bad_text`), while `condition_text` still refuses it.
15. The probe's "next page" uses the explorer's own paging (time below the boundary millisecond plus one,
    the shown keys left out) rather than `search_after`, because that is what the product sends.
16. The Demo overlay row's `config.data_view_pattern` is the effective view
    `logs-demo-ecs-alerts-*,logs-demo-ecs-*`, and `config.index_patterns` lists the two feeds.
17. Samples are trimmed to keep the repository light: 5 rows, 6 buckets, 25 catalog fields, long `dsl`
    bodies left out (each file's `_trimmed` says what).

## 6. Re-pinned tests (all in this branch)

- `test_demo_entity_logs.py::test_the_real_connector_finds_every_role_of_the_c2_address`: the seven-day line
  is now `plain.total == source.count_since(week)` over an absolute window (the corpus spans 14 days).
- `test_browse_and_connection.py::test_log_row_projection_shape_and_raw`: the row keys gain `role` and
  `feed_id`.
- `test_round14_contracts.py::test_audit_target_types_and_vocabularies_are_the_spec_sets`: adds `logs`.
- `test_engine_extractions.py::test_log_row_projection_is_unchanged`: the exact row gains `role` and `feed_id`.
- Additive assertions (no behaviour moved): `test_round16_wp13_case_records.py` and `test_log_event_route.py`
  check the new row keys.
- No Demo transcript and no other Round 18 pin moved: `test_demo_mode.py`, `test_demo_api_integration.py`,
  `test_demo_seeded_rule_evidence.py`, every `test_demo_chat*.py`, `test_demo_native_sources.py` and
  `test_round18_integration_records.py` pass unchanged.

## 7. What part 2 must do

Tier 1 (must ship), from SPEC section 10: `webui/src/lib/types-logs.ts` from these samples, `api-logs.ts`
(abort per run, `lane`, `now_ms`, one retry after `Retry-After` on 429, drop 409 silently),
`webui/src/lib/query-text.ts` with a Vitest that reads `query-text.contract.json` (cases with `values` use
`valuesText`); `EventTable` with the Columns menu (`logs.events`), `EventSheet`, the `LogEventSheet` re-export,
Source Browse, Case Evidence, the chat import; `LogsExplorer` with the query bar (parse 300 ms after typing,
underline the UTF-16 spans, issue list, cheat sheet), `compose.ts` on `conjuncts` and `top_or`, the source
strip (statuses and sentences in section 2.2), the status line with Explain, Load more, refinement dimming,
URL state with the legacy rewrites and the wider `navTime`, the volume chart (Level split, click to zoom);
empty, error and partial states; the deletions and path updates; the Help Center page
`docs/analyst/logs-search.md`; the measurement script and `MEASURE.md`. Then tier 2 in the spec's order.

Notes for the Console:

- Show `message` from the server for every issue and error; never rebuild copy.
- `position_approximate`, `left_out_after`, `partial`, `newer` and the status `error` values drive the
  sentences of SPEC 5.3 to 5.9.
- `python_match` appears on every query with a condition in Demo Mode (the five Demo simulators are matched
  in Python); keep it as a quiet note.
- The Demo opens on the last 24 hours: 435 events on six sources at capture time, 42 detections over 14 days.
- Storyline queries for screenshots and docs (14 days): `@ip:192.0.2.150 AND event.outcome:failure` (180),
  `host.name:ws-0142 AND dns.question.type:TXT` (360), `event.code:(4720 OR 4732) AND host.name:srv-dc03`
  (2), `destination.port:4444` (12), `@role:alerts` (42), `@ip.source:192.0.2.200 AND event.action:deny` (80).

## 8. Requests for INT and other packages

- INT: the `$comment` sentence in `event_categories.json` ("Round 19: logs.searched (a person searched the
  logs) is an exact entry in Access and identity.").
- INT: the audit target type `logs` touches the same `AuditTargetType` lines other packages may extend.
- SRC (R-EVT-1): the Demo client already sets `log_date_fields`; once SRC's fake reads it, `@timestamp` and the
  other two report `date` without the per-index pin.
- INT: point SRC's `sources/page/openEvent.tsx` at `EventSheet` and delete the `LogEventSheet.tsx` re-export
  (part 2 creates the re-export); swap part 2's local `retentionLine` for EVR's `memberRetentionText`.
- Records: the known limitations of SPEC section 11 stand; add that a row's `took_ms` includes queueing behind
  other in-memory sources, and that distinct counts across sources are an upper estimate.
