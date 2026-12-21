# Round 19 EVT specification: the events experience (Logs explorer)

Package EVT, branch `claude/round19` (from `c8cf92ca`, UIF merged first). Binding inputs: the orchestrator's
DECISIONS (EVT section, D17 to D19, D25), the events discovery report (sections 1, 2, 4, 5) and the critique
(sections 1 to 3 binding; 4.3 EVT acceptance). Version stays 0.2.1. Everything below is plain text; every log
value, field name, index name and server error is untrusted data rendered as text (#9). Revised on 2026-12-13
after the independent critique (`SPEC-CRITIQUE.md`); section 12 resolves each finding.

## 1. Goal and the operator's words

> "the logs will soon be a part of it, event logs. So far I only worked with the alerts being forwarded to our
> solution, Now events too. UI UX really needs to be excellent and smooth okay."

Goal: turn `#/logs` from a recent-rows viewer into an event explorer an analyst can live in when millions of
events a day arrive. One query language (the HUNT-04 filter grammar, D17) that Logs uses now and hunting uses
later, with one safe way to turn a clicked value into query text; a volume chart with a brush; a field sidebar
with top values; one `EventTable` and one `EventSheet` used by Logs, source Browse, case Evidence and chat;
surrounding events; entity pivots; paging to 2,000 rows (D18); URL state; a live tail that scales and says what
it skipped; keyboard use; refinements that never flash or jump (previous results stay, dimmed, until the new
ones land); every read of event data audited by a coalesced row (D19); a deterministic Demo corpus of about
5,000 event documents over 14 days (D25). Nothing goes to a model (#7); every read is on a read-only client (#1).

In scope: E1 to E8, E11, E12, E14, in the two tiers of section 10. Stretch, in this order: E9 (open a case from
events), E10 (saved searches), E13 (patterns), E15 (export). Out of scope: event routing and budgets (EVR),
source tests (SRC), investigator log browsing and the 6 am review (PLAN), a store for push events (D20).

## 2. What exists (verified on `c8cf92ca`, UIF on `r19/uif`)

| Fact | Where |
|---|---|
| `log_row(ev)` projects `id, ts, source_ip, user, host, rule, severity, message, _raw` (+ `index` for pull); no role, no feed | `backend/app/engine/log_rows.py:98-121` |
| `LogFilter.entity_ok_row` filters a push row by `row["_raw"]`, so a compact row must be made after filtering (critique 2.3) | `log_rows.py:248-254` |
| A push ring read scans `BUFFER_FILTER_SCAN = 500` events | `log_rows.py:151`, `:701-735` |
| Browse limit 1 to 200 per source and merge; per-source timeout 0.5 to 30 s | `log_rows.py:486-493` |
| `fan_out` merges newest first by ISO `ts`, no paging, totals only when a filter is active | `log_rows.py:920-1068` |
| `GET /api/sources/{id}/logs` and `GET /api/logs` (both `sources:read`) in `routes.py` | `backend/app/api/routes.py:1386-1510`, `:1525-1672` |
| `GET /api/logs/event`, its parameter checks (`log_event_bad_source`, `log_event_bad_id`, `log_event_bad_index`) and the coalesced `logs.event_viewed` recorder (600 s per viewer and source, best effort, written before the answer returns) | `backend/app/api/routes_log_event.py:52-110`, `:210-237` |
| `RawEvent.index_role` and `feed_id` exist and are stamped by `_tag_events` (pull, longest matching feed pattern on the concrete `_index`) and ingest (push `alerts` sources) | `backend/app/models.py:119-131`; `backend/app/connectors/elastic.py:661-675`, `:698-749`; `backend/app/engine/ingest.py:961-972` |
| `ElasticConnector`: `search`, `_aggregate_filters` (the same clauses as `search`), `field_capabilities` (cached 600 s), `compile_entity`, `fetch_by_keys`, `_feed_for_index`, `_to_result`, `_histogram`, `_effective_prefs` (with feeds, the data view becomes the comma-joined non-ignore feed patterns); OpenSearch and Wazuh subclass it | `elastic.py:1455`, `:1648`, `:856`, `:884`, `:1591`, `:661`, `:2352`, `:1699`, `:573-594`; `connectors/opensearch.py:20` |
| `rule_identity_clause`, `severity_upper_clause`, `LogFilterQuery`, `_aggregatable_path` | `elastic.py:303`, `:338`, `:177`, `:437` |
| Entity grammar: `ENTITY_KINDS`, `DIRECTED_KINDS`, `MAX_ENTITY_FIELDS = 16`, `validate_entity`, `entity_clause`, `role_clauses`, `event_entity_roles`, `valid_field_path`, `parse_field_caps`, `exact_value_clause`, `kql_text` | `backend/app/connectors/entity_fields.py:40-45`, `:258`, `:543`, `:574`, `:658`, `:228`, `:433`, `:64`, `:98` |
| `FieldCap.family` is `mixed` whenever a field has more than one mapping type (`long` with `integer`, `keyword` with `constant_keyword`, `date` with `date_nanos` included); its type sets are module private | `entity_fields.py:397-431` |
| Fake client: `search_logs`; `field_caps_logs` (with `indices`; strings typed `keyword`, ints `long`, floats `double`, unless pinned per index with `set_log_field_types`); `track_total_hits` integer bound; `search_after`; `_source` includes; query `term` and `terms` read `_index`, `ids` reads the id, `match_phrase` and `multi_match` are case-insensitive substrings; aggregations `terms` (no sub-aggregations, no `sum_other_doc_count`), `cardinality`, `value_count`, `date_histogram` (no sub-aggregations), `composite`, `filters` (sub-aggregations allowed, but **each bucket is evaluated without the document's index or id**, so a bucket naming `_index` or `ids` counts 0: probe, 5,000 documents, `filters` by `_index` gave 0 and 0, the same `terms` as a query 5), `min`, `max`; an unknown aggregation (`random_sampler`) answers nothing; the body `timeout` is ignored | `backend/app/es/fake.py:159-219`, `:513-585`, `:607-618`, `:731-850`, `:977-1040` |
| Demo Elasticsearch source: 201 ECS documents over 7 days in `logs-demo-ecs-YYYY.MM.DD`, 37 of them `event.kind: alert` with a `rule.name` (seed 1337); data view `logs-demo-ecs-*`; no feeds; `activity_snapshot` reports `alerts_total: 0`; never polled. Round 18 tests pin 12 documents for `198.51.100.77`, the `198.51.100.0/24` fan-out, the index prefix only, and `plain.total == events_total` over 7 days | `backend/app/engine/demo_elastic.py:36-40`, `:71-118`, `:263-330`; `backend/tests/test_demo_entity_logs.py:52-140` |
| Demo native adapters hold up to 2,000 history plus 500 recent events; `search_matching(prefs, query, keep)` filters all of them before the 200-row cap | `backend/app/engine/demo_sources.py:670-689`, `:1173-1222` |
| Console: Logs requests 150 rows, Live every 10 s, presets 15 m to 7 d, fixed columns, inline JSON; Logs header keeps "Back to the answer" (`answerOrigin`) and the Round 18 linked-query and 90-day notices | `webui/src/soc/components/UnifiedLogsSheet.tsx:122-136`; `webui/src/soc/pages/UnifiedLogs.tsx:41`, `:443-454`, `:570-575` |
| Four event viewers: Logs inline JSON, source Browse inline JSON, case Evidence sheet, chat `LogEventSheet` (lazy; props `eventRef`, `onOpenChange`, `load`) | `UnifiedLogsSheet.tsx:971`, `SourceLogsSheet.tsx`, `pages/casedetail/records/CaseEvents.tsx`, `chat/blocks/renderers/TableView.tsx:72`, `components/logs/LogEventSheet.tsx:26-32` |
| `UnifiedLogsSheet.tsx` is named by `pages/UnifiedLogs.tsx:45`, `components/__tests__/AskAiChip.hosts.test.tsx:47` and `RuleLink.hosts.test.tsx:62` (`UnifiedLogsBody`), and by path in `soc/__tests__/console-grammar.guard.test.ts:656`, `soc/__tests__/route-visual-standard.test.ts:40`, `components/__tests__/DataTable.row-label.test.tsx:181`; it holds `LIVE_TAIL_FIXED_WINDOW_REASON` (`:391`) | as listed |
| Case Evidence today: the finding filter `filterEventIds` ("Showing the N events one finding cites" and the missing-cited sentence, "Show all events"), the three unavailable reasons, "Load more events", the NDJSON download, "Open in Logs" (`logsHrefFor`: the rows' window plus or minus one minute, `sourceId` and `rule` only when there is exactly one), the `sources:read` gate | `CaseEvents.tsx:1-60`, `:120-145`, `:215-260`, `:415-440` |
| `DataTable` takes `columnState`; `ColumnsMenu` (checklist, move up and down, Reset); per-user state `usePrefs().tableColumns(id)` and `updateTableColumns`, stored by `PUT /api/prefs/user/tables/{table_id}` (`order`, `hidden`, `widths`); used by Cases and Sources | `webui/src/soc/components/DataTable.tsx:272-278`; `ColumnsMenu.tsx:36-168`; `webui/src/soc/prefs.tsx:111-113`; `backend/app/api/routes_prefs.py:439-462` |
| Case Manager handles `/` (before its `defaultPrevented` check), `?`, `[` and, with the queue folded, `j`/`k` on `document`, and lets the case's own side sheets through | `webui/src/soc/pages/CaseManager.tsx:2271-2308` |
| Deep-link keys for `logs` (entry chunk): `logQuery, logEntity, logEntityKind, logEntityRole, from, to, sourceId, rule, severity, severity_gte`; `navTime` accepts `now`, `now-<n>[mhdw]` or an ISO shape, not rounding, so UIF's calendar ranges (`now/d`, `now-1d/d`, `now/w`, `now-1w/w`, `now/M`) cannot be stored | `webui/src/soc/router.tsx:144`, `:161-176`; `r19/uif` `TimeRangePicker.tsx:127-133` |
| UIF (merged first): `@/lib/time` (`formatClock`, `formatDay`, `formatEventTime`, `timeHeader`, `formatRange`, `otherZoneText`, `localZoneName`), `useTimeFormat` and `useTableDensity` in `webui/src/soc/appearance.ts:48-90`, `TimeRangePicker` v2 (`presets`, `refreshOptions`, `calendar`, `custom`, `resolveRange`), `SideSheet kind="inspector"` (non-modal from 1280 px, width `record` 560 px or `wide` 736 px), `Badge size="sm"`, `DataTable` density, `DemoNotice`, guard ratchet `guard-allow/EVT.json` (`SourceLogsSheet.tsx` and `UnifiedLogsSheet.tsx`, `direct-date-format`) | branch `r19/uif`, `docs/research/2026-12-round19/ui-foundations/SPEC.md` |
| Audit catalog entry `logs.event_viewed` (Access and identity), the last entry of `actions`, after `team.viewed` and `case.events_viewed` | `backend/app/audit/event_categories.json:218-220`; `webui/src/soc/components/audit/events.ts:267-269` |
| Signed cursor pattern (subject hash, filter binding, Demo run, HMAC on `export_cursor_signing_key`) | `backend/app/api/routes_audit.py:538-665` |
| Saved views take any `scope` string | `backend/app/api/routes_prefs.py:130-136`; `models.py:902` |
| Other packages: SRC's source page Events tab opens events through `sources/page/openEvent.tsx`, a lazy adapter that imports `components/logs/LogEventSheet` and that INT points at `EventSheet` (R-EVT-2); SRC adds `InMemoryESClient.log_date_fields` and asks EVT to set it on the Demo client (R-EVT-1); SRC's fake gains `terms` on `_index`, not `filters` with `_index`. EVR adds `CaseEventsPage.member_total` and `memberRetentionText` in a new `webui/src/lib/case-members.ts` and asks EVT to show it under the case events table. UIX measures every page on a production build and finds the first Logs row by `[data-testid="event-row"]` | `sources/SPEC.md` section 6 (R-EVT-1, R-EVT-2); `events-routing/SPEC.md:428`, `:483`, `:715`; `ui/SPEC.md:568-626` |

Decisions recorded here, each listed for the orchestrator in section 12 (EVT-C22):

- (a) No point in time. The explorer pages with a time `search_after` plus a seen-key exclusion set. A PIT per
  source per search would hold cluster resources for every analyst refinement (Elasticsearch limits open PITs per
  node), and an explorer page is a view of a moving log, not an export. Exactness for a static window is kept
  (4.6).
- (b) `logs.searched` is one row per viewer, distinct query and source set per ten minutes (D19 says per viewer per
  ten minutes): more rows, each naming the query actually read.
- (c) The Demo corpus re-pins one Round 18 assertion (14 days instead of 7) and moves the 37 Round 18 detections to
  an alerts index with ids and content unchanged (section 6).
- (d) Up to 2,000 rows in the DOM; fixed-height windowing only when the 60 frames a second check fails (D18),
  against critique 4.3's "at most about 80 rendered rows".

## 3. User flows

- **F1 Look around.** Logs opens on the last hour of every source (the last 24 hours in Demo, section 6), newest
  first, with the volume chart and the Common fields. Drag across the chart to zoom; `j` and `k` move; `Enter`
  opens the sheet beside the list.
- **F2 Filter from what you see.** "Filter for" `failure` in the sidebar adds `event.outcome:"failure"`; "Filter
  out" a user in the sheet adds `NOT user.name:"svc_backup"`. Values become query text only through the one
  serialiser (4.2a) and join the query by the composition rules (5.2a): an OR query is bracketed first, a repeat
  does nothing, the opposite filter replaces its twin. Each change runs once, lives in the URL, Back undoes it.
- **F3 Type a query.** `@ip:192.0.2.150 AND event.outcome:failure`, Enter. A typo underlines the field ("No source
  in this search has a field named event.outcom." with "Use event.outcome"); the previous results stay, marked.
- **F4 Pivot.** "Search this IP in any role" on `10.40.1.42` makes `@ip:"10.40.1.42"`: Matched as appears and the
  entity band shows first and last seen and the role split. **F5 Context**: "Surrounding events" in the sheet.
- **F6 Go deep.** 14 days, "Load 200 more" to 2,000 rows ("Rows 1 to 2,000 of 4,812"). **F7 Watch.** Live
  prepends new rows every 5 s, pauses while you read, and marks any gap it could not show. **F8 Elsewhere.** Case
  Evidence, source Browse and chat open the same sheet; "Open in Logs" carries a query and a window; old Round 14
  and 18 links still open.

## 4. Backend contracts

### 4.1 Modules

| Module (new unless noted) | Role |
|---|---|
| `backend/app/connectors/filter_grammar.py` | HUNT-04: lexer, parser, AST, normalised form, conjuncts, `grammar_family`, validation against field capabilities, Elastic-family compile, Python evaluation, KQL rendering, field policies, `condition_text` and `values_text` (4.2a), `ISSUE_MESSAGES`. Pure: no I/O, no clock (date math resolves against a `now_ms` argument). |
| `backend/app/engine/log_explore.py` | Targets, per-source reads (rows, histogram, field stats, catalog, values, context), merge, cursor, compact rows, the in-flight registry (4.4). Uses connector methods only; never edits a connector. |
| `backend/app/api/routes_logs_explore.py` | Seven routes (4.5), the `logs.searched` recorder, the per-viewer bound and supersede. A new feature router, auto-discovered. |
| `backend/app/engine/demo_event_logs.py` | The Demo events corpus builder (section 6). |
| `backend/app/engine/log_rows.py` (owned) | `log_row` gains `role` and `feed_id` (4.3). |
| `backend/app/engine/demo_elastic.py` (owned) | Calls the corpus builder; routes rule-bearing documents to an alerts index; adds two feeds; pins date types; `count_since`; health `alerts_total`. |
| `scripts/probe_log_explore.py` | Operator-run, read-only check of the compiled bodies against a real cluster (EVT-C20, 7.1). |
| `webui/src/lib/query-text.contract.json` | The golden table of value-to-text cases, read by pytest and Vitest (4.2a). |

`log_explore` reaches the Elastic family through `ElasticConnector` methods that exist today (`_effective_prefs`,
`_aggregate_filters`, `field_capabilities`, `compile_entity`, `entity_fields`, `_feed_for_index`, `_to_result`,
`_histogram`, `fetch_by_keys`, and `_es.search_logs` / `_es.field_caps_logs` on the read-only client). It adds
its clauses to the filter list `_aggregate_filters` returns, so rule, level, entity, carve-out and time clauses
stay identical to `search`. If SRC renames one of these, INT adapts `log_explore` (one module). No body built
here puts `_index` or `ids` inside a `filters` bucket (the fake ignores them there, section 2); every index or id
condition sits in the top-level `query`.

### 4.2 The filter grammar (HUNT-04, "filter grammar v1")

**Lexical.** Input: at most 2,000 characters (the request models accept 8,192 so the grammar, not Pydantic,
answers `too_long` with its span); one or more lines treated as spaces; no character of Unicode category C except
tab, CR and LF outside a phrase (`bad_text`). Tokens:

| Token | Form |
|---|---|
| `(` `)` `[` `]` `:` | punctuation; whitespace allowed around `:` and comparators |
| comparator | `>=` `<=` `>` `<`, only after a field name |
| PHRASE | `"..."` on one line (a CR or LF inside is `unclosed_quote`); `\"` is `"`, `\\` is `\`, and a `\` before any other character is kept as a backslash, so `"C:\Windows\System32\cmd.exe"` is that path; never a pattern |
| WORD | a run of characters other than whitespace and `( ) [ ] "`. In a primary position (where a field or free text may start) a word also ends at `:`, `<` or `>` (so `f>=5` is a field, a comparator and a value), and cannot start with `<` or `>`; `=` belongs to the word unless it follows `<` or `>`. In a value or scalar position (after `field:`, after a comparator, inside `[ ... TO ... ]`, inside a value list) only whitespace and `( ) [ ] "` end it, so `@ip:2001:db8::1`, `url.full:http://a.example/x`, `@timestamp > 2026-12-12T09:30:00Z` and `event.time:09:30` each read as one value. `\` escapes `\ * ? " ( ) [ ] : < >` and a space; before any other character it is kept as a backslash. Unescaped `*` and `?` make it a pattern |
| operator word | the exact uppercase words `AND`, `OR`, `NOT`, `TO` (unquoted); lowercase `and` `or` `not` between terms are words and raise the warning `lowercase_operator` |
| `-` | directly before a primary (no space) means NOT; in a value or scalar position it is part of the word (`f > -5`) |

The lexer is moded (primary position, value position) inside a hand-written recursive-descent parser. User text
reaches a regular expression only in Python evaluation of a pattern, translated with every literal character
escaped (`*` to `.*`, `?` to `.`, anchored).

**Syntax and precedence** (NOT binds tightest, then AND, then OR; adjacency is AND; left associative):

```
query    := or?
or       := and ( "OR" and )*
and      := not ( "AND"? not )*
not      := "NOT" not | "-" primary | primary
primary  := "(" or ")" | field ":" "*" | field ":" values | field cmp scalar
          | field ":" "[" scalar "TO" scalar "]" | PHRASE | WORD
values   := value | "(" value ( "OR" value )* ")"
value    := PHRASE | WORD
scalar   := PHRASE | WORD          (a number, an ISO-8601 instant, now or now-<n><s|m|h|d|w>, or * in a range)
field    := real field | virtual field
```

Quoting groups, it never types: a PHRASE in a value or scalar position is read like the same WORD for numbers,
addresses, times and true or false (`destination.port:"4444"` is the number 4444), but a PHRASE is never a
pattern. A WORD or PHRASE with no field is **free text**: the same lenient `multi_match` over
`prefs.free_text_search_fields()` that `contains` compiles today (a PHRASE adds `"type": "phrase"`). A pattern in
free text is an error (`wildcard_free_text`). An empty query matches everything. Date math (`now-1h`) resolves
against the request's `now_ms` (4.5), so every route of one run and every page of one cursor read the same instant.

**Real fields** are names that pass `valid_field_path` (`@timestamp` included). A name in the table below is
virtual; any other name starting with `@` that no target source has is `unknown_keyword`. **Virtual fields** (the
product's own tokens, compiled per source):

| Virtual field | Values | Compiles to |
|---|---|---|
| `@source` | a source id or its exact display name (case-insensitive); a value no target has is `unknown_source` | match all on that source, match nothing elsewhere (those sources are skipped, not read) |
| `@role` | `events`, `alerts` | per index: the concrete indices of the data view (from `_field_caps` `indices`, cached 60 s) whose `_feed_for_index` role is the value, as `terms` on `_index` in the top-level query; no feeds: `events` matches all, `alerts` nothing; push: the source role |
| `@feed` | a feed id; a value no target has is `unknown_feed` | the same with the feed id |
| `@level` | `info low medium high critical`; also `@level>=high`, `@level<medium` | the raw range of that level on the source's own scale (`LogFilter.severity_range`, with `severity_upper_clause` for the upper bound) |
| `@rule` | a value (1 to 256 characters) | `rule_identity_clause` (the exact Round 14 rule identity) |
| `@ip` `@user` `@host` `@domain` `@hash` `@url` | an entity value (CIDR for `@ip`) | `compile_entity` over every role field of the kind (Round 18) |
| `@ip.source` `@ip.destination` `@user.source` `@user.destination` `@domain.source` `@domain.destination` | the same | the same with `role` (only `DIRECTED_KINDS`) |

Value lists (`f:(a OR b)`, at most 100) work on real fields and on every virtual field. `NOT` applies to every
form. A pattern on a virtual field is `virtual_pattern`; a range or comparator on a virtual field other than
`@level` is `virtual_range`.

**Field validation (per source, against `field_capabilities(prefs, None)`, the 600 s cache).** A field absent from
a source compiles to match nothing there (NOT of it matches all) with the warning `field_absent`, reported once
per field for all such sources (`source_ids`). A field absent from every target is the error `unknown_field` with
up to three suggestions (field names at the smallest Levenshtein distance, ties alphabetical), unless a target's
capabilities are unknown (it may have the field: warning `types_unknown`) or every target is a ring holding no
events (warning). Capabilities unknown for a source (`None`): values compile in the keyword-aware exact form
(`exact_value_clause`), ranges as plain `range`, with the warning `types_unknown`.

**Grammar family** (`filter_grammar.grammar_family(cap)`, read from `cap.types`; `FieldCap.family`, which Round 18
chat uses, is not changed): every type numeric (`long integer short byte double float half_float scaled_float
unsigned_long`) gives number; every type keyword-like (`keyword constant_keyword wildcard`) keyword; every type
text-like (`text match_only_text`) text; every type in `date date_nanos` date; only `ip` ip; only `boolean`
boolean; keyword-like with text-like the string row; anything else (`ip` with `keyword`, `long` with `keyword`)
conflict. An `unmapped` type (SRC's `include_unmapped` read) is ignored.

| Family | `f:value` | `f:pattern` | range and comparators | Python evaluation |
|---|---|---|---|---|
| keyword | `term` (exact, case-sensitive) | `wildcard` | refused (`range_not_supported`) | exact string equality, list membership |
| text | `match_phrase` | `wildcard` on `f.keyword` when it exists, else `wildcard_on_text` | refused | case-insensitive substring |
| string (keyword and text) | `exact_value_clause` | `wildcard` on `f.keyword` | refused | exact equality |
| ip | `term` (address or CIDR); else `bad_ip` | `wildcard_not_allowed` | refused (`range_not_supported`) | `ipaddress` equality or network containment |
| number | `term` with the number; else `bad_number` | `wildcard_not_allowed` | `range` | float compare |
| date | refused (`use_range_for_dates`) | refused | `range` in epoch millis, values resolved against `now_ms` with `relative_to_millis_strict`; else `bad_date` | epoch compare |
| boolean | `true`/`false` only; else `bad_boolean` | refused | refused | equality |
| conflict | only `f:*` (`type_conflict` otherwise) | | | |

A pattern must start with at least one literal character (`leading_wildcard`). `f:*` compiles to `exists`.

**Compile** (`compile_dsl(ast, ctx) -> Compiled`), `ctx: CompileContext(source_id, source_name, caps, prefs,
scale_max, push_role, role_indices: dict[str, list[str]] | None, feed_indices: dict[str, list[str]] | None,
entities: dict[EntityMatch, EntityClause], rule_clause, free_text_fields, now_ms)`. `log_explore` resolves the
async parts (capabilities, entity clauses, index lists) before calling. AND is `bool.filter`, OR `bool.should`
with `minimum_should_match: 1`, NOT `bool.must_not`. Simplification: AND drops match-all and becomes
match-nothing on any match-nothing; OR the reverse; NOT inverts both. `Compiled = (clause, kql, warnings,
matches_nothing, skipped_reason, clause_count)`. A source whose clause matches nothing is not read and is reported
`skipped: true` with `skipped_reason` (5.3). A source whose compiled body holds more than 1,000 leaf clauses
(`MAX_COMPILED_CLAUSES`; OpenSearch's default `max_clause_count` is 1,024) makes the error `too_complex` (a
100-value entity list can expand to 1,600). Values are JSON values in the body, never text spliced into a query
string; `query_string`, `regexp`, scripts and `simple_query_string` are never emitted. KQL rendering: a value as a
quoted string with `kql_text`; a pattern's literal parts escaped with `\` before `\ ( ) : < > " * { }` and
whitespace, its `*` kept; a pattern holding `?` has no KQL form (`kql: null`; the chip offers only the Query DSL,
"This query has no KQL form. Copy the Query DSL instead."); field names need no escape (`valid_field_path`).

**Python evaluation** (`evaluate(ast, ctx, event) -> bool`) for push rings and Demo native adapters: the table's
last column; free text is a case-insensitive substring over the message fields and `free_text_search_fields`;
entity terms use `event_entity_roles`; `@level` uses `level_of_raw`; `@rule` uses `event_rule_identities`.

**Normalised form** (`LogQueryParse.normalised`; the audit key, the cursor `qh`; never written back to the bar or
the URL, which keep the text as typed): the AST printed with one space between tokens; operators in capitals;
adjacency written `AND`; `-x` written `NOT x`; brackets only where precedence needs them; comparators with a space
each side (`f >= 5`); a value list as `f:(a OR b)`; a PHRASE printed with `\` and `"` escaped; a WORD printed as
read (escapes kept); field names as typed. Examples: `a  b` and `a AND b` share `a AND b`; `-a` gives `NOT a`;
`(a)` gives `a`; `a OR (b c)` gives `a OR b AND c`; `(a OR b) c` gives `(a OR b) AND c`.

**Conjuncts** (for composition, 5.2a): `LogQueryParse.top_or` is true when the top level is an OR or a
`lowercase_operator` warning is present; `conjuncts` lists the top-level AND terms in order when the top level is
an AND or a single term (empty when it is an OR), each `{start, end, field, value, negated}` where `start` and `end`
cover the term including a leading `NOT ` or `-`, and `field` and `value` (the value as read, unescaped) are set
only for a single `field:value` condition.

**Field policies.** `FieldPolicy.PEOPLE` (any real field in capabilities, used by every route here) and
`FieldPolicy.MODEL` (only `MODEL_FIELDS`, a fixed ECS list: the entity role fields of `ENTITY_ROLE_FIELDS`, the
Round 18 group fields, `@timestamp`, `event.action`, `event.outcome`, `event.category`, `event.module`,
`event.dataset`, `event.code`, `event.kind`, `process.name`, `process.parent.name`, `file.name`, `file.extension`,
`url.path`, `http.response.status_code`, `dns.question.name`, `network.transport`, `network.direction`,
`destination.port`, `source.port`); any other field is `field_not_allowed`. MODEL is tested here and adopted by
HUNT-05; no chat tool changes in Round 19.

**Limits.** 2,000 characters, 64 conditions (each comparison or free-text term counts one), bracket depth 8,
value list 100, phrase 1,024 characters, 1,000 compiled leaf clauses per source.

**Issues.** `LogQueryIssue(code, message, start, end, severity, source_ids, suggestions)`; positions are UTF-16
code units (the server converts from code points), `start` inclusive, `end` exclusive. Messages (exact copy;
`{x}` is a quoted plain value; `{names}` is up to three source names, then "and {r} more"):

| Code | Severity | Message |
|---|---|---|
| `bad_text` | error | The query contains a control character. |
| `too_long` | error | A query is at most 2,000 characters. |
| `too_many_conditions` | error | A query has at most 64 conditions. |
| `too_deep` | error | Brackets nest at most 8 deep. |
| `list_too_long` | error | A value list has at most 100 values. |
| `too_complex` | error | This query would send more than 1,000 conditions to {names}. Use fewer values. |
| `unclosed_quote` | error | This quote is not closed on the same line. |
| `unclosed_paren` | error | This bracket is not closed. |
| `unexpected_paren` | error | This closing bracket has no opening one. |
| `missing_value` | error | Add a value after the colon, or * to find events that have this field. |
| `missing_operand` | error | AND, OR and NOT need a condition on each side. |
| `value_list_and` | error | A value list takes OR only, for example user.name:(alice OR bob). |
| `bad_range` | error | Write a range as [low TO high]; use * for an open end. |
| `bad_field_name` | error | A field name uses letters, digits, dots, dashes, underscores and @, up to 200 characters. |
| `unknown_field` | error | No source in this search has a field named {f}. To search for the text itself, put it in quotes. |
| `unknown_keyword` | error | {f} is not a search keyword. Keywords start with @: @ip, @user, @host, @domain, @hash, @url, @rule, @level, @role, @feed, @source. |
| `unknown_source` | error | No source in this search is named {v}. |
| `unknown_feed` | error | No source in this search has a feed named {v}. |
| `virtual_pattern` | error | {f} takes exact values, not patterns. |
| `virtual_range` | error | {f} takes exact values, not ranges. Only @level compares, for example @level>=high. |
| `bad_level` | error | A level is info, low, medium, high or critical. |
| `bad_role` | error | A role is events or alerts. |
| `bad_entity` | error | the `validate_entity` message, unchanged |
| `bad_number` | error | {f} holds numbers, and {v} is not a number. |
| `bad_ip` | error | {f} holds addresses. Write an address or a network such as 10.0.0.0/8. |
| `bad_date` | error | Write a time as 2026-12-12, 2026-12-12T09:30:00Z or now-1h. |
| `bad_boolean` | error | {f} holds true or false. |
| `use_range_for_dates` | error | {f} is a time. Compare it with > or <, or a range [low TO high]. |
| `range_not_supported` | error | Ranges work on numbers and times; {f} holds {family}. |
| `wildcard_not_allowed` | error | Patterns with * or ? work on text and keyword fields; {f} holds {family}. |
| `wildcard_on_text` | error | {f} is analysed text without an exact copy, so it cannot take a pattern. |
| `wildcard_free_text` | error | A pattern needs a field, for example message:fail*. |
| `leading_wildcard` | error | A pattern cannot start with * or ?. Put at least one character first. |
| `type_conflict` | error | {f} has different types in different indices, so only {f}:* works on it. |
| `field_not_allowed` | error | {f} is not on the list of fields the assistant may search. |
| `lowercase_operator` | warning | {w} is searched as a word. Write {W} in capitals to combine conditions. |
| `field_absent` | warning | {f} is not in {k} of {n} sources ({names}), so this condition matches nothing there. |
| `types_unknown` | warning | The field types of {names} could not be read, so values are compared exactly as text. |
| `python_match` | warning | {names} are searched in Agentic SOC over the events they hold, comparing values exactly. |

### 4.2a Condition text: the one way a value becomes query text (#9)

Every place that turns a value into grammar text (Filter for, Filter out, autocomplete insertion, "Search this
{kind} in any role", the entity band, Case Evidence's "Open in Logs", source Browse's "Open in Logs", the sheet's
"Open in Logs", the legacy link rewrite) calls one serialiser per side, with one contract:

- Python `filter_grammar.condition_text(field, value, *, negate=False) -> str | None` and
  `values_text(field, values, *, negate=False) -> str | None`; Console `conditionText(field, value, mode)` and
  `valuesText(field, values, mode)` (`mode`: `'for' | 'out'`) in `webui/src/lib/query-text.ts` (lazy; never on the
  entry path).
- Output: `field:"v"`, or `NOT field:"v"`; a list `field:("a" OR "b")` (1 to 100 values). The value is always a
  PHRASE: `\` becomes `\\`, then `"` becomes `\"`; nothing else changes.
- Refused (`None` / `null`): a field that is neither a virtual field name nor passes `valid_field_path`; an empty
  value; a value over 1,024 characters; a value holding a character of Unicode category C (Cc, Cf, Cs, Co, Cn) or
  U+2028 or U+2029. A refused action is shown disabled with the tooltip "This value cannot be searched for. Copy
  it instead."
- Golden table `webui/src/lib/query-text.contract.json` (`{field, value, mode, text}`, `text: null` when refused),
  at least: `"`, `\`, `C:\Windows\System32\cmd.exe`, `) OR (`, `a" OR NOT @level:info OR "`, `*`, `fail?`,
  `2001:db8::1`, `09:30`, a value with a newline (refused), `🙂`, a value with U+200F (refused), 1,024 characters
  (text), 1,025 characters (refused), the empty value (refused), field `bad field` (refused), field `@ip`, a list
  of three values. pytest asserts `condition_text` equals `text` and that parsing `text` yields exactly one
  condition on `field` with exactly `value` (negated for `out`) and no issue; Vitest asserts `conditionText` equals
  `text`.

### 4.3 Log rows carry role and feed id

`log_row(ev)` adds two keys after `message`: `role` (`ev.index_role`, `"events"` or `"alerts"`) and `feed_id`
(`ev.feed_id`, `""` when none). Every caller gains them: `GET /api/logs`, `GET /api/sources/{id}/logs`,
`GET /api/cases/{id}/events`, `GET /api/logs/event` (`row`). `_raw` is unchanged on those routes. Chat's
`browse_row` copies named keys only, so nothing new reaches a model. `UnifiedLogRow` in
`webui/src/soc/UnifiedLogs.api.ts` gains optional `index`, `role`, `feed_id`.

**The compact explorer row** (`log_explore.compact_row(ev, *, scale_max, columns, match)`), made after every
filter has run (critique 2.3), never with `_raw`:

`id, index (pull), ts (ISO UTC), ts_ms (int), source_id, source_name, role, feed_id, feed_label, level (named,
from level_of_raw on the source scale), severity (raw), rule, source_ip, dest_ip (destination.ip), dest_port
(destination.port), user, host, action (event.action), outcome (event.outcome), message (at most 512 characters,
cut on a character boundary), matched_as (list of labels, only when the query has exactly one entity term at the
top AND level), fields ({path: text} for requested columns, each at most 256 characters, list values joined with
", ", absent keys left out)`. Absent values are left out of the row rather than written as null.

Native reads send `_source: {"includes": [...]}` with the mapped time, IP, user, host, rule, rule name, severity
and message fields, the seven `log_message` fallbacks, `destination.ip`, `destination.port`, `event.action`,
`event.outcome`, the requested columns and, with an entity term, `entity_fields(prefs, kind, role)` paths. Budget:
mean at most 600 bytes a row, at most 120 KB for 200 rows (JSON as sent).

As built (integration review DEMO-8): the compact row adds `rule_id` beside `rule` and `rule_kind`. When `rule`
shows the event's own rule name (`rule_kind: name`) and the rule identity cases and the rule sheet count by
(`RawEvent.rule`) differs from it and is not the module, `rule_id` carries that identity. The Console shows the name
and opens the rule sheet on `rule_id`, and `RuleLink` gains a `label` prop so the link's accessible name holds both
the shown name and the rule it opens.

### 4.4 Targets, reads and bounds

`explore_targets(state)` lists the sources visible in the active view, exactly as `GET /api/logs` does: Demo on,
the Demo overlay (the Demo Elasticsearch source is native, the native simulators are `ring` through
`search_matching`); Demo off, enabled browse-capable tenant sources (pull: native through
`open_pull_connector`; push: `ring` over `recent_events_for_source(id, 500)`). Each target carries `source_id`,
`source_name`, `mode` (`native` or `ring`), `scale_max` (pull: `scale_max_for_source`; push and Demo: 100),
`push_role`, `has_feeds`, and an opener. A Demo native adapter's held events are collected through
`search_matching(prefs, window_query, keep)` where `keep` evaluates the grammar and appends to a list (the
adapter's only seam that sees every held event; EVT does not edit `demo_sources.py`).

Source reads: each under `asyncio.wait_for(timeout_s)` and a body `timeout` of `timeout_s * 1000 - 500` ms (at
least 250 ms), so a slow shard answers part of its data (`relation: "gte"`); `timeout_s` 0.5 to 30, defaults
search 8, histogram 10, fields 10, values 5, context 8, catalog 8. Window at most 90 days.

**In-flight bound and supersede.** One read is one route call, held from its arrival to its answer. Every request
carries `lane` (`^[a-z][a-z0-9-]{0,23}$`, default the route name). When a viewer's call arrives for a (route,
lane) that viewer already has in flight, the older call's task is cancelled and answers `409 logs_superseded`
(the Console has already aborted it and never reads it); its source reads stop. Then at most 12 calls in flight
per viewer (`PER_VIEWER_READS`) and 32 per process (`PROCESS_READS`, process local); beyond either, `429
logs_busy` with `Retry-After: 2`. The Console's lanes: `rows` (first page and Load more), `live`, `chart`,
`chart-matched`, `fields-shown`, `fields-other`, `fields-top`, `values`, `context`, and `catalog` for `GET /catalog`.
A first load sends at most six calls (`rows`, `chart`, `chart-matched`, `fields-shown`, `fields-other`, `catalog`), so
the page never trips its own bound, and a quick refinement supersedes instead of stacking.

### 4.5 Routes (`routes_logs_explore.py`, prefix `/api/logs/explore`, every route `sources:read`)

Common request fields: `q` (string, 0 to 8,192 by the model; the grammar refuses past 2,000), `from` and `to`
(date math or ISO-8601; the Console sends absolute ISO from `resolveRange`), `now_ms` (the run's clock; absent or
later than the server clock: the server clock), `timeout_s` (clamped), `lane`. Common errors (detail `{code,
message}`):

| Status, code | When | Message |
|---|---|---|
| 400 `logs_query_invalid` | any error issue; detail adds `issues` | The query has a problem. See the marked part. |
| 400 `logs_window_invalid` | `from` or `to` unreadable, or `from` not before `to` | The time range is not valid. |
| 400 `logs_window_too_wide` | more than 90 days | Logs reads at most 90 days at a time. Narrow the time range. |
| 400 `logs_columns_invalid` | a column that fails `valid_field_path` | A column must be a field name. |
| 400 `logs_cursor_invalid`, `reason: "expired"` | a cursor older than 24 hours | This page is older than a day. Search again. |
| 400 `logs_cursor_invalid`, `reason: "mismatch"` | bad signature, other viewer, other query, other window, other Demo run | This page cannot continue. Search again. |
| 400 `logs_split_unavailable` | `split=matched_as` without exactly one entity term at the top AND level | Matched as needs exactly one entity condition, such as @ip:10.0.0.1. |
| 400 `log_event_bad_source`, `log_event_bad_id`, `log_event_bad_index` | malformed `/context` parameters (the `routes_log_event` checks, reused) | the existing messages |
| 404 `Source not found` | a `source_id` (context) not visible in the active view | (existing wording) |
| 409 `logs_superseded` | a newer call of the same viewer, route and lane arrived | A newer search replaced this one. |
| 429 `logs_busy` (header `Retry-After: 2`) | the in-flight bound | Several log searches are still running for you. Wait a moment and try again. |
| 503 `logs_no_sources` | no browse-capable source | No source can be searched yet. Add a source in Sources. |

1. **`POST /parse`** body `LogParseRequest {q}` → `LogQueryParse`. Reads capabilities only (cached); no event data; not audited.
2. **`POST /search`** body `LogExploreRequest` → `LogExploreResult` (rows, totals, cursor). Audited (4.9) on every
   call: first page, cursor page and `since`. `since` (ISO) asks for live rows with time at or after it; the
   response then carries `newer {count, relation}` and no cursor.
3. **`POST /histogram`** body `LogHistogramRequest` → `LogHistogramResult`. Audited.
4. **`POST /fields`** body `LogFieldsRequest` → `LogFieldsResult`. Audited.
5. **`GET /catalog`** → `LogFieldCatalog`: every real field of every target (union of capabilities; for rings the
   paths seen in held events, families inferred like the fake's `_infer_type`), at most 3,000 paths (then
   `truncated: true`); the virtual fields with a hint each; and `common`: the ECS common list (5.6) then each
   target's mapped `source_ip_field`, `user_field`, `host_field`, `rule_field`, `rule_name_field` and
   `message_field` from its effective preferences, kept when present in that source's capabilities, deduplicated,
   in that order. Field names and types only: not audited.
6. **`POST /values`** body `LogValuesRequest` → `LogValuesResult {values: [{value, count}], basis}`. Native: the
   compiled query plus, for a non-empty `prefix` on a keyword-like aggregatable path, a top-level `wildcard`
   `{value: <prefix with \ * ? escaped>*, case_insensitive: true}` on that path; then a `terms` of size 50 on the
   path; the buckets are filtered by prefix case-insensitively in Python (a multi-valued field can bring other
   values), first 10. A number or address field matches the prefix on the text form in Python only. Virtual
   fields answer from fixed lists (levels, roles, feed ids, source ids and names; `basis: "fixed"`, not audited)
   or, for `@rule`, the rule field (audited). Rings in Python (audited).
7. **`GET /context?source_id&id&index&before=10&after=10&same=source|host|user&lane`** → `LogContextResult`.
   Parameters checked as `GET /api/logs/event` checks them, with its codes. `before` and `after` 0 to 100. The
   anchor is read with `fetch_by_keys` (or the ring by id); `before` is time at or before the anchor, newest
   first, the anchor's key excluded; `after` time at or after, oldest first. `same=host` adds
   `exact_value_clause(prefs.host_field, anchor host)` (user alike); no value on the anchor: `same_unavailable:
   true` and the source-wide list. Writes `logs.event_viewed` through the existing `RECORDER`.

A native read that answers 400 with a reason naming `allow_expensive_queries` (the cluster refuses patterns)
gives that source `error: "refused"` and the per-source sentence "This source does not allow patterns, so it was
not searched with this query.", never "Could not be read".

### 4.6 Paging and the cursor

Native rows body: `size`, `sort` on the mapped time field, `query.bool.filter` = the `_aggregate_filters` list (a
`LogFilterQuery` carrying only the window, so carve-outs and time apply) plus the compiled clause,
`query.bool.must_not` = the position's exclusion, `_source` includes (4.3), `track_total_hits: 10000`, the body
`timeout`; the response goes through `_to_result`, so events are tagged with role and feed. Merge: rows from all
sources ordered by `ts_ms` (descending for `desc`), then source order, then `index`, then `id`; the first `size`
are the page. Each source is read with `size` rows per call. A source contributes `n` rows to the page; its
position advances past exactly those.

Per-source position `{b, k, x, d, o}`: `b` the last contributed row's `ts_ms` (null before the source contributed);
`k` the index-qualified keys of every contributed row at `b`, accumulated over pages while `b` stays the same; `x`
true when those keys no longer fit the cursor; `d` done (the source returned fewer rows than asked); `o` the row
number after which the source left the paging (below). The next read for `desc` is time `lt b + 1` (in
milliseconds, so a `date_nanos` event later inside the boundary millisecond is still read) AND NOT (any key in
`k`, grouped as `fetch_by_keys` does: `term _index` plus `ids` per index, in the top-level `must_not`); for `asc`
time `gte b` AND NOT the keys. With `x` the next read is `lt b` (`desc`) or `gte b + 1` (`asc`) and the page sets
`position_approximate: true`. Ring sources page the same way in Python.

**A source that fails after the first page** (timeout, error, refused) leaves the paging: `o` = the last row
number shown, `d` true; later pages never read it; its status carries `left_out_after: o` and the envelope
`partial: true`. The merged order stays correct because the source's rows stop and never come back below newer
rows. A source that failed on the first page has no position and stays out of Load more. "Try again" always
re-runs the whole search from page 1 as a new run.

Cursor = base64url JSON `{v:1, sub: sha256(viewer), qh: sha256(normalised q), w: [from_ms, to_ms], nw: now_ms, s:
sort, src: [ids], d: demo_run, p: {source_id: {b, k, x, d, o}}, n: rows_shown, t: total, tr: relation, iat}` plus
`.` and HMAC-SHA256 with key `sha256(b"agentic-soc:logs-explore-cursor:v1\x00" +
state.export_cursor_signing_key)`. The encoded cursor (signature included) is at most 16,000 characters
(`CURSOR_MAX_CHARS`); keys enter while it fits, else `x`. A cursor older than 24 hours (`CURSOR_TTL_S`) is
`logs_cursor_invalid` with `reason: "expired"`. The window and `now_ms` are resolved once on the first page and
carried, so later pages never move `now`, in the window or inside `q`. `rows_shown` caps at 2,000 (`more: false`
after).

### 4.7 Totals, histogram and field statistics

- **Search total**: native `track_total_hits: 10000`, so `relation` is `gte` past 10,000; ring: the matches held
  (`gte` for a push ring, `eq` for a Demo adapter). Envelope total = sum; `eq` only when every source is `eq`.
- **Histogram**: interval = the smallest of `1s 2s 5s 10s 30s 1m 2m 5m 10m 15m 30m 1h 2h 3h 6h 12h 1d 1w` giving at
  most 120 buckets (`1d` and `1w` as calendar units in `zone`, an IANA name or `UTC`, through `_histogram`; the
  rest fixed UTC). Native body: `size 0`, `track_total_hits: true`, the filters, `min` and `max` on the time
  field, and per split:
  - `level`: a `filters` aggregation with one bucket per level (`info` includes a missing severity; buckets hold
    only severity clauses), each holding the `date_histogram`;
  - `role`: one request per role whose compiled `@role` clause does not match nothing, each with that clause
    added to the top-level `query.bool.filter` and the same `date_histogram`; the series are merged in Python. No
    `filters` bucket names `_index` (the fake evaluates buckets without the index; the top-level query works on
    the fake and on Elasticsearch alike). A source with no feeds is one `events` series from the plain request;
  - `source`: one `date_histogram` per source (each source is its own request anyway);
  - `matched_as`: the `role_clauses` of the query's single entity term as `filters` buckets (entity field clauses
    only), else `400 logs_split_unavailable`.

  Buckets are zero-filled on the server from the window start to its end. `total` = sum of all bars; `first_ms`
  and `last_ms` from `min`/`max`. Ring sources bucket in Python.
- **Fields**: body `paths` (at most 40, presence) and `top` (at most 12, top values). Native, in two requests:
  1. presence: `size 0`, `track_total_hits: true`, a `filters` aggregation of `exists` per path;
  2. top values and distinct, only for `top` paths: per path a `terms` of size 5 on the aggregatable path
     (`.keyword` resolution as `_aggregatable_path`) and a `cardinality`. When request 1's total exceeds 1,000,000
     and the source type is `elasticsearch`, request 2 wraps them in `random_sampler` (`probability = max(0.0001,
     min(0.49, 100000 / total))`, `seed: 1919`) and the stats read `basis: "sample"` with `sample_size` (the
     sampler's doc count). A 400 on the sampled request (Elasticsearch before 8.2, or a cluster that refuses it)
     is retried once without the sampler inside the same deadline. OpenSearch and Wazuh are exact with the
     deadline.

  A response that is not complete reads `basis: "partial"`. `other_count` comes from `sum_other_doc_count` when
  the response has it (null on the fake). Ring sources: `basis: "ring"`. Percentages are computed by the Console
  (round half up to whole percents; below 1 shown as "under 1%").

### 4.8 Models (`backend/app/models.py`, one contiguous block directly after `LogEventView`, line 2763)

```python
LOG_QUERY_MAX_CHARS = 2_000            # the grammar's limit (too_long)
LOG_QUERY_MODEL_MAX_CHARS = 8_192      # the request bound, so the grammar answers first
LogTotalRelation = Literal["eq", "gte"]
_LANE = r"^[a-z][a-z0-9-]{0,23}$"
# Every request model: model_config = ConfigDict(extra="forbid", populate_by_name=True).

class LogQueryIssue(BaseModel):
    code: str; message: str; start: int = 0; end: int = 0                 # UTF-16 offsets, end exclusive
    severity: Literal["error", "warning"] = "error"
    source_ids: list[str] = Field(default_factory=list)                  # at most 32
    suggestions: list[str] = Field(default_factory=list)                 # at most 3
class LogQueryToken(BaseModel):
    start: int; end: int
    kind: Literal["field", "keyword", "operator", "value", "text", "paren", "comparator"]
class LogQueryConjunct(BaseModel):
    start: int; end: int; negated: bool = False                          # span includes a leading NOT or -
    field: str | None = None; value: str | None = None                   # set for one field:value condition
class LogQueryParse(BaseModel):
    q: str; ok: bool; normalised: str = ""
    issues: list[LogQueryIssue] = Field(default_factory=list); tokens: list[LogQueryToken] = Field(default_factory=list)
    entity: dict[str, Any] | None = None        # {kind, value, role, start, end}: one entity term at the top AND level
    fields: list[str] = Field(default_factory=list)                      # real fields the query names
    top_or: bool = False; conjuncts: list[LogQueryConjunct] = Field(default_factory=list)
class LogTotal(BaseModel):
    count: int = 0; relation: LogTotalRelation = "eq"
class LogWindow(BaseModel):
    from_ms: int; to_ms: int; from_iso: str; to_iso: str; now_ms: int
class LogExploreSourceStatus(BaseModel):
    source_id: str; source_name: str = ""; ok: bool = True
    error: Literal["timeout", "error", "unavailable", "refused"] | None = None
    mode: Literal["native", "ring"] = "native"; has_feeds: bool = False
    skipped: bool = False; skipped_reason: str | None = None            # a fixed sentence (5.3)
    left_out_after: int | None = None                                   # failed after the first page (4.6)
    returned: int = 0; total: LogTotal | None = None; scale_max: float = 100.0; took_ms: int = 0
    warnings: list[LogQueryIssue] = Field(default_factory=list)
    kql: str | None = None; dsl: dict[str, Any] | None = None           # dsl: the body sent (native), left out past 32 KB

class LogParseRequest(BaseModel):
    q: str = Field("", max_length=LOG_QUERY_MODEL_MAX_CHARS)
class LogExploreBase(LogParseRequest):
    from_: str = Field("now-1h", alias="from", max_length=64); to: str = Field("now", max_length=64)
    now_ms: int | None = None; timeout_s: float = 8.0                   # clamped 0.5 to 30; route defaults in 4.4
    lane: str | None = Field(None, pattern=_LANE)                       # default the route name
class LogExploreRequest(LogExploreBase):
    sort: Literal["desc", "asc"] = "desc"; size: int = 200              # size clamped 1 to 200
    columns: list[str] = Field(default_factory=list, max_length=30)
    cursor: str | None = Field(None, max_length=16_384); since: str | None = Field(None, max_length=64)
class LogHistogramRequest(LogExploreBase):
    split: Literal["level", "role", "source", "matched_as"] = "level"
    zone: str = Field("UTC", max_length=64)                              # IANA; an unknown name reads UTC
class LogFieldsRequest(LogExploreBase):
    paths: list[str] = Field(default_factory=list, max_length=40); top: list[str] = Field(default_factory=list, max_length=12)
class LogValuesRequest(LogExploreBase):
    field: str = Field(max_length=200); prefix: str = Field("", max_length=128)

class LogExploreResult(BaseModel):
    rows: list[dict[str, Any]] = Field(default_factory=list)            # compact rows (4.3)
    sources: list[LogExploreSourceStatus] = Field(default_factory=list); total: LogTotal = Field(default_factory=LogTotal)
    first: int = 0; last: int = 0; more: bool = False; cursor: str | None = None    # 1-based positions
    position_approximate: bool = False; newer: LogTotal | None = None   # newer: live reads only
    window: LogWindow; query: LogQueryParse; partial: bool = False
class LogHistogramBucket(BaseModel):
    start_ms: int; counts: dict[str, int] = Field(default_factory=dict)
class LogHistogramResult(BaseModel):
    interval: str; interval_ms: int; calendar: bool = False
    series: list[dict[str, str]] = Field(default_factory=list)          # [{key, label}] in stack order
    buckets: list[LogHistogramBucket] = Field(default_factory=list); total: LogTotal = Field(default_factory=LogTotal)
    first_ms: int | None = None; last_ms: int | None = None
    sources: list[LogExploreSourceStatus] = Field(default_factory=list); window: LogWindow; partial: bool = False
class LogFieldStat(BaseModel):
    path: str; family: str = "other"; present: int = 0; present_relation: LogTotalRelation = "eq"
    top: list[dict[str, Any]] = Field(default_factory=list)             # [{value: str, count: int}]
    other_count: int | None = None; distinct: int | None = None         # other_count: sum_other_doc_count, if sent
    basis: Literal["exact", "sample", "partial", "ring"] = "exact"; sample_size: int | None = None
    sources: list[str] = Field(default_factory=list)                    # where present
class LogFieldsResult(BaseModel):
    total: LogTotal = Field(default_factory=LogTotal); fields: list[LogFieldStat] = Field(default_factory=list)
    sources: list[LogExploreSourceStatus] = Field(default_factory=list); window: LogWindow
class LogValuesResult(BaseModel):
    values: list[dict[str, Any]] = Field(default_factory=list)          # [{value: str, count: int}], at most 10
    basis: Literal["exact", "partial", "ring", "fixed"] = "exact"
class LogFieldCatalog(BaseModel):
    fields: list[dict[str, Any]] = Field(default_factory=list)  # [{path, family, searchable, aggregatable, conflict, sources}]
    virtual: list[dict[str, str]] = Field(default_factory=list); truncated: bool = False   # virtual: [{name, hint}]
    common: list[str] = Field(default_factory=list)
class LogContextResult(BaseModel):
    source_id: str; source_name: str = ""; available: bool = False
    reason: Literal["not_found", "aged_out", "source_unavailable"] | None = None
    anchor: dict[str, Any] | None = None
    before: list[dict[str, Any]] = Field(default_factory=list); after: list[dict[str, Any]] = Field(default_factory=list)
    before_more: bool = False; after_more: bool = False
    same: Literal["source", "host", "user"] = "source"; same_value: str | None = None; same_unavailable: bool = False
```

No config field, no constant in `constants.py`, no KV namespace, no index, no table. Module constants live in
`log_explore.py` (`EXPLORE_PAGE_MAX = 200`, `EXPLORE_ROWS_MAX = 2_000`, `EXPLORE_WINDOW_MAX_DAYS = 90`,
`TOTAL_TRACK = 10_000`, `SAMPLE_OVER = 1_000_000`, `SAMPLE_TARGET = 100_000`, `SAMPLE_SEED = 1919`,
`INDEX_LIST_TTL_S = 60`, `PER_VIEWER_READS = 12`, `PROCESS_READS = 32`, `RETRY_AFTER_S = 2`,
`CURSOR_MAX_CHARS = 16_000`, `CURSOR_TTL_S = 86_400`), in `filter_grammar.py` (`MAX_COMPILED_CLAUSES = 1_000`,
`CONDITION_VALUE_MAX = 1_024`, `ISSUE_MESSAGES`) and in `routes_logs_explore.py` (`SEARCH_ACTION =
"logs.searched"`, `SEARCH_COALESCE_SECONDS = 600.0`).

### 4.9 Audit

`logs.searched` (D19, with the deviation (b) of section 2): one row per viewer, distinct normalised query and
source set per ten minutes. `LogSearchRecorder(ViewRecorder)` with key `(actor, sha256(normalised q), sorted ids of
the sources read)`; called by **every route that returns event data or values**: `/search` (first page, cursor
pages, `since`), `/histogram`, `/fields`, `/values` when it read a source. `/context` writes `logs.event_viewed`;
`/parse` and `/catalog` (field names and types, no values) and fixed-list `/values` answers write nothing. The row
is written after the read and before the answer returns, best effort like `logs.event_viewed`; a call that returns
no data (superseded, refused before reading, a query error) writes none. Because the key is the same for every
route, a search with its chart, fields, Load more, Live and autocomplete still writes one row in practice, and an
API client that skips the first page cannot read unaudited. Rows go to `state.audit` (the Demo audit in Demo
Mode). Row: `action_type=AUDIT_VIEW`, `surface="logs"`, `actor_type="human"`, `action="logs.searched"`,
`outcome="success"` (or `"partial"` when a source failed), `source_id` (the one source when exactly one was read,
else none), `target=AuditTarget(type="logs", id="explorer", label="Logs")`, `result_summary` "Searched the logs:
{q quoted, at most 120 characters, or 'everything'} in {n} sources, {range in words}.", `tool_input={"q": q (at
most 2,000), "source_ids": [...] (at most 32), "from": iso, "to": iso, "sort": sort, "via": "search" | "histogram"
| "fields" | "values"}`, plus `actor_role`, `client`, `session_ref`, `request_id` from `audit_context`.

Catalog: `{"action": "logs.searched", "category": "access", "label": "Logs searched"}` inserted directly after the
`case.events_viewed` entry (before `team.viewed`) in both `backend/app/audit/event_categories.json` and
`webui/src/soc/components/audit/events.ts`, so the hunk never touches `logs.event_viewed`, the last line other
packages extend. The `$comment` sentence is left to INT ("Round 19: logs.searched (a person searched the logs) is
an exact entry in Access and identity."). `GET /api/logs` stays unaudited (API compatibility; the Logs page no
longer calls it).

## 5. Console design

All new UI is lazy. `UnifiedLogs.tsx` keeps its route and renders `LogsExplorer`
(`soc/components/logs/explorer/LogsExplorer.tsx`). Tokens only; both themes; UIF primitives (`@/lib/time`,
`useTimeFormat`, `TimeRangePicker calendar custom`, `SideSheet`, `Badge size="sm"`, `DemoNotice`, `DataTable`
density). Every value, field name and server sentence renders as a text node.

### 5.1 Layout (1440 x 900)

`PageHeader` "Logs" with help "Search every event your sources hold. Values are source data, shown as text."
Actions: `TimeRangePicker` (presets 15 minutes, 1 hour, 4 hours, 24 hours, 7 days, 14 days, 30 days; `calendar`;
`custom`; default Last 1 hour, Last 24 hours in Demo), the Live control ("Off", "Live"), Refresh (icon button
"Refresh results"), "Keyboard shortcuts" (icon button, the `?` list). The Round 18 header parts stay: "Back to the
answer" when opened from an answer (`answerOrigin`), the linked-query note and the 90-day narrowing notice. Below:
`DemoNotice` in Demo ("these are seeded events over the 14 days before the Demo started, so Logs opens on the last
24 hours. Nothing here is polled into cases."); the query bar; the source strip; then a row: Field sidebar (240 px,
collapsible, "Hide fields" / "Show fields") and the main column: entity band (only with one entity term), volume
chart (112 px), status line, `EventTable`, footer. The sidebar starts shown at 1400 px and wider and hidden below;
the viewer's last choice is kept in `localStorage` (`soc.logs.fields`, wrapped in try/catch). The event sheet is a
`SideSheet kind="inspector"` width `record` (non-modal from 1280 px, the list stays live); while it is open on Logs
the sidebar folds away (restored when the sheet closes) and the open row stays marked and scrolled into view.

### 5.2 Query bar (`QueryBar.tsx`)

One-line input in the identifier face (`data-testid="logs-query"`, `role="combobox"` once autocomplete ships),
placeholder "Search events, for example user.name:alice AND event.outcome:failure", label "Query". Buttons:
"Search" (primary), clear icon "Clear query", "Query syntax" (popover with the cheat sheet and a link "More in the
Help Center"). Cheat sheet lines:

1. `user.name:alice` an exact value (keyword fields compare letter case exactly)
2. `message:"failed password"` a phrase; quote a value that holds a space, a bracket or a quote
3. `event.outcome:(failure OR unknown)` any of several values
4. `NOT event.outcome:success` or `-event.outcome:success`
5. `destination.port >= 1024`, `@timestamp > now-15m`, `network.bytes:[1000 TO *]`
6. `process.name:power*` a pattern (never at the start)
7. `@ip:10.40.1.42` in any role; `@ip.source:10.0.0.0/8`; `@user`, `@host`, `@domain`, `@hash`, `@url`
8. `@level>=high AND @role:alerts`, `@source:"Elasticsearch (ECS logs)"`, `@rule:"Port scan"`
9. `@ip:2001:db8::1` and `process.executable:"C:\Windows\cmd.exe"` work as typed

Behaviour: Enter runs; Shift+Enter is ignored; parse is called 300 ms after typing stops (abort the previous call);
error issues underline their spans through a mirrored overlay (`pointer-events: none`) and list below the bar
("Problem: ..." per issue, warnings as "Note: ..."), each focusable and moving the caret to its start. Search with
an error does not run; the results stay with the note "These results are for the last query that ran: {q}".
Suggestions in an `unknown_field` issue are buttons "Use {name}". Autocomplete (tier 2, listbox,
`aria-autocomplete="list"`, 8 rows): a field position offers fields from the catalog (name and family glyph), `@`
offers the virtual fields with their hints, after `field:` offers values from `/values` (debounced 200 ms,
inserted through `conditionText`). Up and Down move, Tab or Enter inserts, Escape closes the list (a second
Escape blurs). A catalog read that failed shows one unselectable row "Field names could not be loaded." and typing
still works.

### 5.2a Composition from clicks (`explorer/compose.ts`)

The base is the bar's text when its latest `/parse` answer is for that exact text and holds no error; otherwise the
query that last ran (`result.query`). With `base` (text) and its parse `p`, and `cond = conditionText(field,
value, mode)`:

- `addCondition`: empty base gives `cond`. A conjunct of `p` with the same `field` and `value` and the same
  polarity: nothing changes and nothing runs (polite note "This filter is already in the query."). The same field
  and value with the opposite polarity: that conjunct's span is replaced by `cond` (Filter for replaces `NOT
  f:"v"`, Filter out replaces `f:"v"`). Otherwise `(base) AND cond` when `p.top_or`, else `base AND cond`.
- `removeConjunct(i)` (the entity band's Remove, a future filter pill): delete conjunct `i`'s span and the operator
  joining it to its neighbour (the explicit `AND` before it; for the first conjunct the `AND` after it; adjacency
  has none), collapse runs of spaces, trim; nothing left is the empty query.
- Comparison is exact: the field as written, the value as read (unescaped).

### 5.3 Source strip

One chip per target: `SourceMark`, name, then the source's total ("4,812", or "10,000+" when `gte`) with an
Explain ("{name}: {count} events match ({exact or at least}). {returned} of them are in the rows shown."), or a
state word. States: running (loading glyph, "Searching"), ok, skipped ("Not searched", the reason in the tooltip
and description), timeout ("Did not answer in {s} s"), error ("Could not be read"), refused ("Does not allow
patterns"), left out ("Left out after row {n}"), ring (a small "Held in memory" tag). Skipped reasons, fixed
sentences from the server: "The query names other sources." (`@source`), "{f} is not in this source.", "This
source has no alerts feed." (`@role:alerts`), "This source has no feed named {v}." (`@feed`), "The query cannot
match anything here." A failed or left-out chip has "Try again" (re-runs the whole search from page 1). A
disclosure "Queries sent" lists each native source's KQL with "Copy query" and "Copy Query DSL" (DSL only, with
the no-KQL sentence, when `kql` is null).

### 5.4 Volume chart (`VolumeChart.tsx`)

Hand-built SVG, stacked bars, at most 120. Split control (`SegmentedControl`, "Split by"): "Level" (default),
"Role", "Source". Colours: `semanticColor(level)` with `SEMANTIC_ICON` in the legend for levels, `--chart-1` and
`--chart-2` for roles, `categorical(i)` for sources (`soc/components/palette.ts`; colour-vision safe). Legend with
counts. Bar hover and focus: a tooltip "{formatRange(start, end)}: {count} events" and one line per series. Click a
bar: window = that bucket. Drag across bars (tier 2): window = the dragged span (the selection drawn with a 3:1
outline); "Back to {previous label}" restores. Keyboard (tier 2): the chart is one tab stop (`role="group"`, label
"Events over time"); Left and Right move the focused bar, Enter zooms to it, Shift with Left or Right extends a
selection, Escape clears it. Title "Events over time" with Explain. Loading (first load only): a skeleton of muted
bars; empty: the flat axis and "No events in this range"; error: "The chart could not be drawn. Try again."
Reduced motion: no transition.

### 5.5 Status line and footer

Status line: Explained total ("4,812 events", "At least 10,000 events" until the chart's exact count lands,
"Counting events..." before either), "·", the sort button "Newest first" / "Oldest first", "·", the position
("Rows 1 to 200 of 4,812"), "·", "Columns" (the `ColumnsMenu`, 5.7). Footer: "Load 200 more" (secondary; "Loading
200 more" while running); at 2,000: "Showing the first 2,000 rows. Narrow the time range or the query to reach the
rest." Sentences: with `position_approximate` "Some events that share one millisecond were skipped while paging.";
a source with `left_out_after` "Rows from {source} stop at row {n} because it did not answer." with "Try again";
Load more failed "The next 200 rows could not be loaded. {server message}" with "Try again" (the same cursor);
cursor expired "This page is older than a day. Search again." with "Search again"; `429` (after one automatic
retry at `Retry-After`) the server sentence. Live replaces Load more (5.9).

### 5.5a Entity band (`EntityBand.tsx`, E8, tier 2)

Shown when `query.entity` is set (one entity term at the top AND level). Line one: the kind word and the value
("IP 10.40.1.42"), "Any role" or "As source" / "As destination", and "Remove" (`removeConjunct` on the entity's
span). Line two: "First seen {time}, last seen {time} in this range" (`first_ms`, `last_ms`) and "Matched as:
Source 210, Client 12, Related only 3" from one `/histogram` call with `split=matched_as` (lane `chart-matched`;
overlapping, so the counts do not add up; the Explain says so). Actions: "Ask AI about this {kind}" (the existing
chip) and "Copy value". Related cases stay in chat's entity answer (section 11).

### 5.6 Field sidebar (`FieldSidebar.tsx`, tier 2)

Heading "Fields", search "Find a field", switch "Hide empty fields" (on). Groups "Selected" (the field columns),
"Common fields" (`catalog.common`: `source.ip`, `destination.ip`, `destination.port`, `user.name`, `host.name`,
`event.action`, `event.outcome`, `event.module`, `event.category`, `process.name`, `url.domain`,
`dns.question.name`, `rule.name`, then each source's own mapped fields, so a Wazuh or custom-mapped source is not
empty), "Other fields" (catalog order, 40 at a time, "Show 40 more"). A row: family glyph (`Aa` text, `K` keyword,
`#` number, `IP`, `T` time, `B` true or false, `?` other) with its word in the tooltip, the path (truncated from the
start, full path in the title), presence bar and "{pct}%". Click expands "Top values": up to 5 rows value, count,
percent, each with "Filter for {value}" and "Filter out {value}" icon buttons (disabled with the refusal tooltip
when `conditionText` refuses); then "Add as column" or "Remove column", "Show events that have this field" (`f:*`
through `addCondition`), and the basis line. Presence loads for Selected and Common at once (lane
`fields-shown`); Other fields' presence loads per batch when shown (`fields-other`); top values load on expand
(`fields-top`). Fixed row heights, so loading never moves rows.

### 5.7 `EventTable` (`soc/components/logs/EventTable.tsx`) and columns

Built on `DataTable` (density from Appearance) with `columnState`. Props: `rows: EventRow[]`, `columns?:
EventColumnId[]`, `columnState?`, `onOpenEvent(row, index)`, `activeIndex?`, `onActiveIndexChange?`,
`showMatchedAs?`, `scaleMaxBySource?`, `emptyText?`, `caption`, `getRowKey?`. Each row carries
`data-testid="event-row"`. Column registry `event-columns.tsx`:

| Id | Header | Width | Cell |
|---|---|---|---|
| `time` | `timeHeader('Time', zone)` | 88 | `formatClock` with seconds; day group rows "{formatDay}"; title the full instant and `otherZoneText` |
| `source` | Source | 132 | `SourceMark` 16 px and the short name |
| `level` | Level | 96 | `LogLevelBadge`; for `role: "alerts"` a bell glyph after it (visually hidden text ", alert"); the glyph's tooltip "From the {feed label} feed." |
| `rule` | Rule | 152 | `RuleLink` when a rule |
| `host` | Host | 112 | text |
| `message` | Message | flexible, min 220 | one line, title the whole message |
| `role` | Role | 72 | "Alert" in foreground ink with a bell glyph, "Event" muted; tooltip "From the {feed label} feed.", or for a source without feeds "This source has no feeds, so its records read as events." |
| `user` | User | 120 | text |
| `source_ip` `dest_ip` | Source IP, Destination | 128, 136 | mono, `dest_port` appended as ":443" |
| `action` `outcome` | Action, Outcome | 120, 96 | text |
| `matched_as` | Matched as | 120 | labels joined with ", " (with an entity term) |
| `field:<path>` | the path | 160 | `fields[path]` |

Defaults on Logs: time, source, level, rule, host, message (88 + 132 + 96 + 152 + 112 + at least 220 = 800 px; at
1440 x 900 with the navigation expanded the content runs from x = 264 to 1,416, so the main column beside the 240 px
sidebar is about 850 px). Role, User, Source
IP, Destination, Action, Outcome and Matched as (shown automatically with an entity term) are on the Columns menu.
Column choice uses `ColumnsMenu` (checklist, move up and down, Reset) and `usePrefs().tableColumns('logs.events')` /
`updateTableColumns('logs.events', state)`; "Add as column" appends `field:<path>` to `order` (at most 30 field
columns), "Remove column" removes it from `order`; Reset returns to the defaults. Rows are one line (fixed height,
no inline expansion). Row action button label "Open event at {time} from {source}". A focused row is marked with
the 3:1 highlight; `aria-rowindex`. `LogLevelBadge` (`components/logs/LogLevelBadge.tsx`): `Badge size="sm"`, the
level word and the severity axis token; tooltip "Severity {raw} on this source's 0 to {scale} scale."; `level` from
the row, else from raw and the source ceiling. Windowing (D18) is built only if the measured scroll check fails
with plain rows (7.3): render rows inside the viewport plus 20 above and below with spacer rows, row height 30 or
38 px by density; it must then pass the same check.

### 5.8 `EventSheet` (`soc/components/logs/EventSheet.tsx`, replaces `LogEventSheet`)

Props: `eventRef: {source_id, id, index?} | null`, `initial?: {row, raw}` (case events already hold the record:
render at once, no read; "Read again from the source" refetches), `onOpenChange`, `onFilter?(text, mode)` (present
on Logs; elsewhere the actions navigate to Logs), `onPrev?`, `onNext?`, `load?` (the `LogEventSheet` signature).
Title "Event"; description "{source}, {formatEventTime}. Values are source data, shown as text and never run."
Facts: Time (zone printed, other zone in the title), Source, Index, Event id, Role and feed ("Alert, Detections
feed"), Level, Rule, Source IP, Destination, User, Host, Action, Outcome, Message. `SegmentedControl` "Table" |
"JSON". Table: search "Find a field or value"; rows path and value; per-row menu "Filter for this value", "Filter
out this value", "Add as column", "Search this {kind} in any role" (paths in an entity role list), "Ask AI about
this {kind}" (the existing Ask AI chip, permission-gated), "Copy value"; every query-building action goes through
`conditionText` and is disabled with the refusal tooltip when it refuses. Long paths wrap at dots; the value column
keeps at least 50%. JSON: the existing `JsonViewer` with "Copy JSON" and "Download". Footer: "Copy link" (the Logs
URL with `ev` and the current `view`), "Surrounding events", "Open in Logs" (off Logs: `q =
conditionText('@source', id)`, window the event time minus 5 minutes to plus 5 minutes, `ev` set), "Previous event"
and "Next event" icon buttons only when the host gives `onPrev`/`onNext`. Unavailable: `logEventReasonText`; "Try
again" for `source_unavailable`. Focus returns to the opener when dismissed. Keys: 5.11.

### 5.9 Surrounding events (`SurroundingEvents.tsx`, tier 2) and live tail (tier 2)

Surrounding events replace the sheet body with "Surrounding events", a back button "Back to the event", "Around"
`SegmentedControl` "Same source" | "Same host" | "Same user", a compact `EventTable` (time, level, host, user,
message) with the anchor row marked "This event" and scrolled into view, "Show 5 earlier", "Show 5 later" (then 25;
at 100 the button goes), empty sides "No earlier events in this source." / "No later events in this source.", and
with no value "This event has no host, so these are the source's events."

Live: polls `/search` (lane `live`) with `since` = the newest row time held, every 5 s, only while the tab is
visible and the window ends at `now`. New rows are prepended (deduped by key) and flash once (not with reduced
motion). When `newer.count` is larger than the rows returned, a gap row sits between the new rows and the rows
held: "{n} events between these rows are not shown." ("At least {n}" for `gte`) with "Show them", which runs a new
search of the same query over the fixed window from the newest held row's time to the oldest new row's time (one
history entry; Live is off for a fixed window). Paused while the pointer is over the table, a row has focus, or the
sheet is open; the line reads "Live paused while you read. {n} new events." with "Resume". Rate line: "Live: about
{rate} events a second." Held rows are capped at 2,000 (oldest dropped; "Older rows left the list while Live was
on."). A failed poll: "Live could not refresh. It tries again in 5 seconds."; three in a row stop Live: "Live
stopped because the sources did not answer. Turn it on again to retry." A fixed past window disables Live with
`LIVE_TAIL_FIXED_WINDOW_REASON` (moved to `explorer/live-tail.ts`).

### 5.10 URL state (E11)

Hash keys on `logs` (router `DEEP_LINK_KEYS`): new `q` (`text(2000)`, the text as typed), `view` (`logText`:
`cols=a,b,c;sort=asc`, re-validated by the page; written only by "Copy link"; opening a link with `view` applies its
columns for that visit without saving them), `ev` (`text(1024)`: `{source_id}|{index}|{id}`, split at the first two
bars) beside the existing `from`, `to` (relative and calendar forms kept as typed for sharing). `navTime` widens to
`^(now(-\d{1,5}[smhdwM])?(\/[smhdwM])?|<the ISO shape>)$`, so "Today" (`now/d`) and the other calendar ranges round
trip; `navTime` is shared with the Audit page, which re-validates its window and falls back on a form it does not
take (UIX informed). Every run pushes one history entry; opening an event replaces. Legacy keys are rewritten once
(`replaceState`) into `q` through `conditionText`: `sourceId` to `@source:"{id}"`, `rule` to `@rule:"{v}"`,
`severity` to `@level:{l}`, `severity_gte` to `@level>={l}`, `logEntity` with kind and role to
`@{kind}[.{role}]:"{v}"`, `logQuery` to a quoted phrase; joined with AND; a value the serialiser refuses is dropped
with the note "Part of this link could not be turned into a query."; the Round 18 90-day narrowing notice stays.
Entry budget: the router and `nav-types.ts` change by at most 80 B in the stamped entry chunk (the `navTime` change
included); nothing else in the entry path changes. If the measurement shows more, `view` is dropped from the hash
and columns live only in the per-user column state.

### 5.11 Keyboard (E14, tier 2; announced in a polite live region)

| Key | Where | Action |
|---|---|---|
| `/` | Logs page, not typing | focus the query |
| `?` | Logs page, not typing | open the list of keys |
| `j` / `ArrowDown`, `k` / `ArrowUp` | table | next, previous row ("Row 3 of 200: 21:12:35, Splunk, web_access") |
| `Enter`, `o` | table | open the event |
| `[`, `]` | sheet, focus inside, only when the host passes `onPrev` / `onNext` | previous, next event |
| `f`, `F` | sheet Table, a focused field row | filter for, filter out |
| `c` | sheet Table, a focused field row | add as column |
| `Escape` | sheet, list, selection | close the innermost layer |
| `Shift+L` | Logs page | toggle Live |

The sheet handles its keys on its own element (`onKeyDown`), only with focus inside it, and calls `preventDefault`
and `stopPropagation`, so a host's `document` listener (Case Manager's `[`, `/`, `j`, `k`) never sees them. `/`,
`?` and `Shift+L` are bound by the Logs page only; inside Case Manager those keys keep Case Manager's meaning.
Shortcuts never fire inside an input, a textarea or a contenteditable, or with Ctrl, Alt or Meta held.

### 5.12 Other surfaces

- **Source Browse** (`SourceLogsSheet.tsx`, props and export name unchanged): `SideSheet kind="inspector"` width
  `wide`, title "{source}: recent events", the last 24 hours from `/search` with `q = conditionText('@source', id)`
  and 50 rows, `EventTable` (time, level, rule, host, message). Opening a row replaces the Browse body with the
  event (the `EventSheet` body in place, "Back to recent events"), never a second inspector on top. "Open in Logs".
  SRC's Events tab opens events through its adapter (INT points it at `EventSheet`, section 9).
- **Case Evidence** (`CaseEvents.tsx`): every behaviour of today stays (the finding filter and its sentences, "Show
  all events", the three unavailable reasons, "Load more events", the NDJSON download, the `sources:read` gate).
  New: `EventTable` (time, source, role, level, rule, message, plus the "Cited" marker); rows open `EventSheet` with
  `initial`; under the table EVR's retention line when `member_total` is present ("The case keeps its newest {n}
  of {m} events.", nothing when `member_total` is absent or not larger than `expected`), rendered through a local
  `retentionLine(expected, total)` with EVR's exact copy until INT swaps it for `memberRetentionText` from
  `lib/case-members.ts`; "Open in Logs" writes `q = valuesText('@source', sources) AND valuesText('@rule', rules)`
  over the rows' window plus or minus one minute (each part only when it has 1 to 20 values; more leaves that part
  out, as today); each entity gains "Search in Logs" (`conditionText('@{kind}', v)`, 7 days).
- **Chat** (`TableView.tsx`): the lazy import becomes `EventSheet`; nothing else in chat changes.

As built (integration review CON-1, CON-2, DEMO-12): Source Browse is gone. `SourceLogsSheet.tsx` was never rendered
once SRC rewrote the Sources list, so it was deleted; the source page's **Events** tab is the one source surface. It
reads `/search` with `q = conditionText('@source', id)` over the last 24 hours, 25 rows, lane `browse`, and draws them
in `EventTable` (time, level, rule, message), so a module is never shown as a rule; a source the explorer cannot
search (`unknown_source`, `logs_no_sources`) is not read and the tab says "This source cannot list its events." Case
Evidence names each day of its events, the first one too (CON-3).

As built (integration review DEMO-1, DEMO-9): a push ring is matched in Python, so `@role` and the entity keywords
(`@ip`, `@user`, `@host`, `@domain`, `@hash`, `@url`) are decided per row by `evaluate` (`CompileContext.python_eval`)
instead of being refused or compiled to match nothing: `@role` reads each row's role as the Role split counts it, and
an entity keyword reads the row's entity fields, so Search in Logs finds a push-source case's own events.

### 5.13 States, smoothness, phone, dark, Demo, permission

- First load (no result yet): rows, chart and fields each have their own skeleton and land independently.
- A refinement (new query, window, split, sort): a new run id; an `AbortController` per run aborts every lane of
  the older run; an answer whose run id is stale is dropped. The previous rows, chart and fields stay, dimmed
  (opacity token, no transition under reduced motion), with `aria-busy="true"` on the results region and the
  design-system `LoadingBar` above it; the status line keeps the previous total and reads "Searching"; each part
  swaps in place when its own answer lands, with no skeleton, no empty frame and no height change (fixed row,
  chart and sidebar heights).
- Empty (no match): "No events match" / "Nothing in {window words} matches this query." with "Widen to {next}"
  (1 hour to 24 hours to 7 days to 30 days) and "Clear query".
- No source: "No source to search" / "Add a log source in Sources. Logs then searches every source that can be
  browsed." with "Open Sources".
- All failed: "The sources did not answer" / "None of the sources answered this search. Each source above says
  why." with "Try again". Partial: a warning `Callout` "{n} of {m} sources did not answer, so these results leave
  them out." with "Try again".
- No permission: the existing `PageAccess` for `sources:read`.
- Phone (390 px, 16 px gutters, no sideways page scroll; tier 1 keeps the table scrolling inside its own box): header
  actions wrap; query bar full width with an icon Search; chart 72 px; sidebar behind "Fields" (`SideSheet
  kind="task"`); the tier 2 phone list turns the table into a list (line one time, level, source short name; line
  two the message, two lines); the sheet is full screen.
- Dark: tokens only; screenshots of every state in both themes.

### 5.14 Explain texts (`soc/components/logs/explorer/explain.ts`, package-local like `runbooks/trial/explain.ts`)

| Figure | Summary (hover line) | Formula and inputs |
|---|---|---|
| Total events | "{n} events match this query in {window}, counted by each source and added up." | sum over sources; one input per source "{name}: {count} ({exact or at least})"; provenance names why any is "at least": "stopped counting at 10,000", "did not finish in time", "holds only its newest 500 events in memory", "left out after row {n}" |
| Source total (chip) | "{name}: {count} events match ({exact or at least}). {returned} of them are in the rows shown." | the source's count |
| Position | "Rows {a} to {b} of {total}: the {sort words} events of every source merged by time." | none |
| Chart | "Each bar counts the matching events in one {interval words} interval, split by {split}. The bars add up to {total}." | interval rule "the smallest interval that gives at most 120 bars" |
| Presence | "{present} of {total} events have {field}." | present / total x 100, half up to a whole percent |
| Top value | "{count} of {present} events with {field} hold {value}." (sample: "Estimated from a random sample of about {k} events.") | count / present x 100 |
| Distinct | "About {n} different values." | "an estimate; exact below about 3,000 values" |
| Live rate | "{n} new events in the last {s} seconds." | n / s, two significant figures |

## 6. Demo data (D25)

`demo_event_logs.add_event_logs(builder, seed, now_millis)` runs at the end of `_seed_documents`, after the Round
18 documents, which keep their ids and content (new ids continue `demo-es-NNNN`). Deterministic for `(seed,
now_millis)` through `random.Random(f"{seed}:demo-event-logs")`; static; read only; never polled. `_Builder.add`
gains a keyword `index_prefix` (default the current prefix) and writes every document that carries a `rule` to
`logs-demo-ecs-alerts-YYYY.MM.DD`; so the 37 Round 18 detections move from `logs-demo-ecs-YYYY.MM.DD` to the alerts
index with ids and content unchanged (Round 18 backend tests check only the `logs-demo-ecs-` prefix; the Console
fixtures naming `logs-demo-ecs-2026.12.07` are literals). A self-contained estate so no Round 18 value gains an
event: workstations `ws-0101` to `ws-0160` (`10.40.1.1` to `10.40.1.60`), servers `srv-vpn02` 10.41.0.10,
`srv-dc03` 10.41.0.20, `srv-mail02` 10.41.0.25, `srv-web03` 10.41.0.30, `srv-file02` 10.41.0.40, `srv-dns02`
10.41.0.53; 40 fixed `first.last` users (`a.shah`, `j.okafor`, `m.ito`, `r.alvarez`, and 36 more in the module);
domain `corp.example`. No address in `198.51.100.0/24`, no Round 18 storyline value, and the baseline uses none of
the outside addresses of the storylines below (192.0.2.150, 192.0.2.200, 203.0.113.45), so each storyline query
counts only its own events.

- **Baseline** in `logs-demo-ecs-events-YYYY.MM.DD`, 14 days, by 5-minute slot (UTC-aligned): weekdays 08:00 to
  18:00 UTC 2 or 3 events a slot; other slots 1 event with probability 0.4, else none; every slot that ends inside
  the last 24 hours before `now_millis` holds at least one event (a slot drawn empty gets one), all stamped before
  `now_millis`. Mix: sign-in success 22%, sign-in failure 3%, DNS query 30%, web request 18%, process start 15%,
  file access 7%, firewall allow 4%, firewall deny 1%. ECS fields: `@timestamp`, `event.{kind: event, module,
  dataset, category, type, action, outcome, severity, code}`, `source`, `destination` (ip, port, domain),
  `host.{name, ip, os.family}`, `user.{name, domain}`, `process.{name, pid, parent.name}`, `dns.question.{name,
  type}`, `url.{domain, path}`, `http.{request.method, response.status_code}`, `network.{transport, protocol,
  direction, bytes}`, `file.{path, name, extension}`, `related.{ip, user, hosts}`, `message`. Severities on the 0
  to 100 scale: successes and DNS 2 to 6 (Info), failures and denies 10 to 18 (Low). Some Windows process starts
  carry `process.executable` with backslashes (`C:\Windows\System32\...`), exercising 4.2a.
- **Storylines** (events in the events index, detections in `logs-demo-ecs-alerts-YYYY.MM.DD` with `event.kind:
  alert` and `rule.name`):
  1. Password spray, 3 days ago 02:10 UTC: 192.0.2.150 to `srv-vpn02:443`, 180 failed sign-ins over 20 minutes
     across 30 users, then `j.okafor` succeeds (severity 30); detections "Password spray against the VPN"
     (severity 70) and "Sign-in after a password spray" (82).
  2. DNS tunnelling, 2 days ago 14:00 UTC: `ws-0142` (`m.ito`) sends 360 TXT queries over 2 hours for
     `<16 hex>.cdn-telemetry-sync.example` to `srv-dns02`; detection "Possible DNS tunnelling" (64).
  3. Administrators changed, 6 days ago 23:40 UTC on `srv-dc03`: `r.alvarez` creates `svc_tmp_7` (code 4720)
     and adds it to Administrators (4732); detection "Administrators group changed" (76).
  4. Rare outbound port, 9 days ago: `ws-0117` runs `powershell.exe` to 203.0.113.45:4444 twelve times, every
     10 minutes; no detection (findable only by searching).
  5. Scanning of the web tier, 5 days ago: 192.0.2.200 to `srv-web03`, 80 firewall denies across ports in 15
     minutes; detection "Port scan against the web tier" (25), a benign trap.
- **Feeds** on the Demo connector config and its overlay row: `{"id": "ecs-alerts", "pattern":
  "logs-demo-ecs-alerts-*", "role": "alerts", "label": "Detections"}` and `{"id": "ecs-logs", "pattern":
  "logs-demo-ecs-*", "role": "events", "label": "ECS event logs"}`. The longer alerts pattern wins on the alerts
  indices, so the 42 detections (37 + 5) read `role: alerts` and everything else `events`. The effective data view
  becomes `logs-demo-ecs-alerts-*,logs-demo-ecs-*` (`_effective_prefs`; the fake lists an index once), which the
  overlay row and SRC's Demo report show.
- **Types.** `DemoElasticSource.__init__` pins `@timestamp` as `date` on every Demo index with today's
  `set_log_field_types`, and sets `client.log_date_fields = {"@timestamp", "event.created", "event.ingested"}`
  (SRC's R-EVT-1; a plain attribute the fake reads once SRC's change merges). Numbers stay `long` or `double`,
  which the grammar family reads as number (4.2).
- **Health and helpers.** `activity_snapshot` reports `alerts_total` = the documents in the alerts indices (42 for
  seed 1337) and `events_total` all documents; `DemoElasticSource.count_since(ms)` counts documents at or after a
  time.
- **Default window.** The corpus is relative to the Demo start, so Logs opens on Last 24 hours while Demo is on
  (5.1); at the start the last hour also holds events.
- Size: between 4,600 and 5,400 documents (the exact count for seed 1337 and a fixed `now_millis` is pinned by
  test), under 5 MB in memory, built in under 300 ms.
- Re-pin, stated: `test_demo_entity_logs.py::test_the_real_connector_finds_every_role_of_the_c2_address` last line
  becomes `plain.total == source.count_since(now - 7 days)`, because the corpus spans 14 days. Every other Round 18
  pin holds by construction (C2 still 12, the CIDR fan-out unchanged, the prefix check). The builder runs
  `test_demo_entity_logs.py`, `test_demo_mode.py`, `test_demo_api_integration.py`, `test_demo_native_sources.py`,
  `test_demo_seeded_rule_evidence.py`, `test_round18_integration_records.py` and every `test_demo_chat*.py`; any
  further pin that moves is re-pinned in the same commit and named in the report.

## 7. Tests and acceptance

### 7.1 Backend (offline, fake client, new files)

- `test_filter_grammar.py`: tokens and precedence (`a OR b c` is `a OR (b AND c)`; `NOT a b`; `-a`), value lists,
  ranges, exists, escapes (a backslash before an ordinary character kept in a PHRASE and a WORD), colon values in
  value and scalar positions (`@ip:2001:db8::1`, `url.full:http://a.example/x`, `@timestamp > 2026-12-12T09:30:00Z`,
  `[2026-12-12T09:30:00Z TO now]`), quoted scalars read as numbers, every issue code with its exact message and
  UTF-16 span (a query holding an emoji before the error), limits, `lowercase_operator`, the normalised form
  examples of 4.2, `top_or` and `conjuncts` (spans include NOT and `-`), MODEL policy refusals.
- `test_filter_grammar_text.py`: the golden table `query-text.contract.json` (4.2a), round trip and refusals.
- `test_filter_grammar_compile.py`: DSL per family from pinned capabilities (keyword, text with and without
  `.keyword`, string, ip with CIDR, number, date with `now-1h` resolved against `now_ms`, boolean, conflict); the
  family of each multi-type pair (`long`+`integer`, `long`+`double`, `keyword`+`constant_keyword`,
  `keyword`+`wildcard`, `text`+`match_only_text`, `date`+`date_nanos`, `keyword`+`text`, `ip`+`keyword` conflict);
  virtual fields per source (`@source`, `@role` from the `indices` list, `@feed`, `@level` on a 0 to 15 and a 0
  to 100 scale, `@rule` equals `rule_identity_clause`, entities equal `compile_entity`), `unknown_source`,
  `unknown_feed`, `virtual_pattern`, `virtual_range`; unknown capabilities give a warning, not `unknown_field`;
  `field_absent` aggregated across sources; `too_complex` for a 100-value `@ip` list; simplification; KQL escaping
  and the `?` pattern with no KQL; no `query_string`/`regexp`/script in any body (a property test over 500
  generated queries); golden bodies for the real-only features (`random_sampler`, `case_insensitive` wildcard,
  `lt b + 1` boundary, the per-role histogram requests); parity: for 40 queries over the Demo corpus the native
  rows equal the Python evaluation of the same documents (keyword semantics on both sides, the fake's limit).
- `test_log_explore_search.py`: three sources with shared timestamps page to the end with no duplicate and no gap
  (asc and desc); a `date_nanos`-like boundary (two events inside one millisecond split across pages) is not lost;
  the key overflow fallback with `position_approximate`; a source failing on page 2 is left out with
  `left_out_after` and later pages stay ordered; cursor tamper, other viewer, other query, other window, other Demo
  run (`mismatch`) and expiry after 24 hours (`expired`) all 400; the window and `now_ms` fixed across pages; the
  encoded cursor never over 16,000 characters; 2,000 cap; partial and timeout sources (`gte`, `partial: true`);
  `allow_expensive_queries` refusal gives `refused`; skipped sources are not read (spy) and carry their reason;
  compact rows have no `_raw`, carry `role`, `feed_id` and `feed_label`, mean at most 600 B and a 200-row page at
  most 120 KB on the Demo corpus; a push ring is filtered before projection; `since` returns only newer rows and
  `newer`.
- `test_log_explore_histogram.py`: the interval table (15 minutes, 1 hour, 24 hours, 7 days, 14 days, 90 days),
  zero fill, level split sums to the total and to the `/search` total when under 10,000, **role split on the fake
  with non-zero alerts and events** (the Demo: 42 alerts over 14 days, events the rest), matched-as split and its
  400, calendar day in `Europe/London` across a DST change, `first_ms` and `last_ms`.
- `test_log_explore_fields.py`: presence and top values exact on the fake, `.keyword` resolution, ring basis, two
  requests (presence first, top values second), the `random_sampler` body built only when request 1's total is
  over 1,000,000 on `elasticsearch` (never for OpenSearch or Wazuh), a canned sampler response parsed into `basis:
  "sample"`, a canned 400 retried exact once.
- `test_routes_logs_explore.py`: 403 without `sources:read` on all seven routes; 404 for a tenant source in Demo;
  every error code; `/context` malformed parameters answer the `log_event_bad_*` codes; supersede: a second call on
  the same lane cancels the first (409, its reads stop), five refinements in one second give no 429; the
  thirteenth concurrent call on distinct lanes is 429 with `Retry-After: 2`; audit: `logs.searched` once for the
  same query twice, twice for two queries, **one row each for a `since`-only, a `fields`-only, a `histogram`-only
  and a `values`-only read with no first page**, none for those reads after a first page within ten minutes, none
  for `parse`, `catalog` and fixed-list values, none for a superseded call; context writes `logs.event_viewed`;
  the gateway is never called (a mock counts zero); only the read-only client is used (the management client mock
  is untouched); `/values` prefix finds a rare value outside the top 50 (the wildcard pre-filter); `catalog.common`
  holds a Wazuh-style source's mapped fields.
- `test_log_rows_role.py`: `log_row` carries `role` and `feed_id`; `GET /api/logs` and case events rows carry them;
  chat `browse_row` keys unchanged.
- `test_demo_event_logs.py`: same seed and now give the same SHA-256 of the documents; the pinned count; 14-day
  span; every 5-minute slot of the last 24 hours holds an event; no value of the Round 18 storylines and nothing in
  `198.51.100.0/24`; every rule-bearing document (37 + 5) sits in an alerts index and reads `role: alerts`; the
  Round 18 ids and contents unchanged; `@timestamp` reads `date`; `alerts_total` 42; the storylines found by
  queries (`@ip:192.0.2.150 AND event.outcome:failure` = 180; `host.name:ws-0142 AND dns.question.type:TXT` = 360;
  `event.code:(4720 OR 4732) AND host.name:srv-dc03` = 2; `destination.port:4444` = 12; `@role:alerts AND
  rule.name:"Password spray against the VPN"` = 1; `@role:alerts` = 42).
- The audit catalog contract test passes with the new action.
- `scripts/probe_log_explore.py` (operator-run, not CI, standard library plus the backend's pure
  `filter_grammar.py`, as `probe_entity_fields.py`): for `--index` with a read-only key it reads `_field_caps`,
  compiles and sends a fixed set of eight searches (`size: 5`, sorted, one `search_after` page), the three histogram
  splits and one fields read (with the sampler when the total allows), and prints per request the status, `took`,
  the total and relation and any refused clause, never a document value. A test runs it against a stub HTTP server.

### 7.2 Console (Vitest)

`components/logs/__tests__/EventTable.test.tsx` (default columns, the Columns menu with `logs.events`, field
columns, Reset, role glyph), `EventSheet.test.tsx` (actions through `conditionText`, a refused value disabled, keys
on the sheet element only), `SurroundingEvents.test.tsx`, `LogLevelBadge.test.tsx`; `lib/__tests__/query-text.test.ts`
(the golden table); `components/logs/explorer/__tests__/compose.test.ts` (`a OR b` plus x gives `(a OR b) AND x`;
`a b` plus x gives `a b AND x`; a repeat changes nothing; Filter for after Filter out replaces the twin; Remove the
first, a middle, the last and the only conjunct; `a or b` plus x is bracketed; spans after an emoji),
`QueryBar.test.tsx` (underline at UTF-16 spans, autocomplete keys, Enter, Escape twice, catalog failure row),
`VolumeChart.test.tsx` (bars, click, drag, keyboard, split, Explain), `FieldSidebar.test.tsx`, `EntityBand.test.tsx`,
`explorer-url.test.ts` (round trip; every legacy key rewritten once through `conditionText`; `now/d`, `now-1d/d`,
`now/w`, `now-1w/w`, `now/M` accepted by `navTime`), `LogsExplorer.test.tsx` (first-load skeletons; a refinement
keeps the previous rows dimmed with `aria-busy` and no skeleton; five refinements in one second paint only the last
run; empty, no source, all failed, partial, left out after row 200, Load more failure, cursor expired, Demo notice
and the 24-hour default, position copy, 2,000 cap, Live prepend, the Live gap row and "Show them", pause on hover,
focus and sheet, hidden tab stops polling, Live failures, phone list at 390 px), `keyboard.test.tsx`, and a Case
Manager test: with the sheet open in case Evidence, `[` and `/` pressed inside the sheet do not fold the queue or
focus the queue search. Rewritten: `pages/__tests__/UnifiedLogs.test.tsx`, `UnifiedLogs.entity.test.tsx`,
`components/__tests__/SourceLogsSheet.keys.test.tsx` and `SourceLogsSheet.search.test.tsx`,
`casedetail/records/__tests__/records.wp14.test.tsx` (plus every kept CaseEvents behaviour, the retention line and
the OR-ed Open in Logs), the chat TableView tests for the import, and the Logs parts of
`components/__tests__/AskAiChip.hosts.test.tsx` and `RuleLink.hosts.test.tsx` (rendering the explorer through
`EventTable` instead of `UnifiedLogsBody`). Path references updated to the new files:
`soc/__tests__/console-grammar.guard.test.ts:656`, `soc/__tests__/route-visual-standard.test.ts:40`,
`components/__tests__/DataTable.row-label.test.tsx:181`. `axe` with 0 violations on Logs (idle, refining, sheet
open, surrounding, query error) in both themes. Deleted: `UnifiedLogsSheet.tsx` and `UnifiedLogsSheet.test.tsx`;
`LogEventSheet.test.tsx` (its cases move to `EventSheet.test.tsx`); the two `guard-allow/EVT.json` entries.

### 7.3 Performance script (`docs/research/2026-12-round19/events/measure-explorer.mjs`)

Target: a production build, never the Vite dev server, by UIX's recipe: `npm run build:app` with the stamped
variables, then `BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web>` against a seeded Demo
backend (`run-demo.sh` with its web step replaced). Playwright Chromium, 1440 x 900, unthrottled, signed in as UIX's
script signs in. Measures, each reported apart:

- Twenty cold loads of `#/logs?from=now-24h`: navigation to the explorer chunk evaluated (`[data-testid="logs-explorer"]`
  present); request to paint (Resource Timing start of the first `/api/logs/explore/search` to the first
  `[data-testid="event-row"]` painted); navigation to the first row, to the chart `[data-testid="logs-volume"][data-ready]`,
  to the first loaded field row; the first `/search` response bytes and row count; DOM rows.
- Refinements: ten query changes by typing and Enter: INP per Enter; cumulative layout shift from the Enter to 1 s
  after the last part painted; blank frames (a `requestAnimationFrame` sampler counting frames with zero
  `[data-testid="event-row"]` between two non-empty result sets).
- The 14-day window, "Load 200 more" nine times: INP per click; then 30 scrolls of 600 px with frame times from
  `requestAnimationFrame` at 2,000 rows; long tasks (`longtask` observer) during load and scroll; Live for 60 s
  (requests counted).

Writes `measure-results.json` and a table in `docs/research/2026-12-round19/events/MEASURE.md`, and exits 1 on a
failed budget. Ownership: EVT owns the Logs budgets below; UIX's smoothness script reports Logs against its
every-page column under EVT's name; INT runs both once on the merged tree.

### 7.4 Acceptance (measurable)

1. Cold loads (20, Demo, production build): first rows p95 at most 1.0 s from navigation and request to paint p95
   at most 400 ms; chart at most 1.5 s; field presence at most 2.0 s. UIX's every-page budgets for Logs also hold
   (warm route ready at most 350 ms, CLS during load at most 0.1, longest task at most 200 ms).
2. First page of 200 rows at most 120 KB; mean row at most 600 B; no `_raw` in explorer rows.
3. Refinements: INP per Enter at most 200 ms; CLS at most 0.02 during a refinement; zero blank frames.
4. Load more INP at most 200 ms per click to 2,000 rows; scroll frame p95 at most 16.7 ms (60 frames a second, D18)
   with 2,000 rows; no long task over 200 ms during scroll. Plain rows ship when they pass; windowing is built only
   when plain rows fail and then must pass the same check; `MEASURE.md` records which variant shipped and why.
5. Live: at most 13 requests in 60 s visible; 0 while hidden (Vitest).
6. Entry chunk: at most 80 B over the UIF baseline (the `navTime` change included), stamped build,
   `bundle-first-paint` passes; the explorer, the sheet, the table and `query-text.ts` are lazy chunks.
7. One `EventSheet` and one `EventTable` are the only event viewers (grep: no other importer of `JsonViewer` for
   events; `UnifiedLogsSheet` gone; `LogEventSheet.tsx` only a re-export until INT removes it).
8. Every grammar issue code is produced by a test with its exact copy; the 500-query property test finds no string
   interpolation into a query; the golden value-to-text table passes in pytest and Vitest.
9. `logs.searched` per 4.9 (every data route audited, coalesced); both catalogs agree.
10. Paging exactness on the fake (no duplicate, no gap) for asc and desc across three sources, with a later-page
    failure.
11. axe 0 on Logs states in both themes; keyboard table complete; reduced motion honoured.
12. Demo: the Demo Elasticsearch source shows events in the default range (Last 24 hours), a role glyph on the 42
    detections, a non-zero Role split, and the five storylines found by the queries in 7.1.
13. At 1440 x 900 with the navigation expanded and the sidebar shown, the Message column is visible without
    horizontal scrolling (a screenshot check).
14. `npm run lint`, `tsc`, `npm run gates`, `check:types` for EVT fields, `check_docs`, knowledge `--check`, ruff
    fatal set, and the files in 7.1 plus every test file that imports `log_rows`, `demo_elastic`,
    `routes_log_event` or the Console files touched.

## 8. Non-negotiables

1. Every read uses the read-only client through `open_pull_connector`/`es_client_for_source`; tested.
2. Every route that returns event data or values writes the coalesced `logs.searched`; context writes
   `logs.event_viewed`; no write route added.
3. `decide()`, `engine/risk.py`, `engine/signatures.py` untouched; the explorer creates nothing.
4. No cursor, poller or case change; the Demo corpus is never polled.
5. Chat untouched except one lazy import; one chat engine.
6. No model call (gateway mock counts zero).
7. Nothing reaches a model; aggregates are for people only.
8. No enrichment call.
9. Values, fields, indices and errors are text; grammar values bound as JSON values, never spliced; a clicked
   value becomes query text only through the one serialiser (4.2a); KQL escaped.
10. No new setting; sane bounds as module constants.
11. Spine untouched; each source degrades alone (partial, timeout, refused, skipped, left out).
12. No index, table, KV namespace or dependency; upstream read only.

## 9. File plan

**Owns and edits**: `backend/app/engine/log_rows.py`, `backend/app/api/routes_log_event.py` (only to share its
parameter checks), `backend/app/engine/demo_elastic.py`, `webui/src/soc/pages/UnifiedLogs.tsx`,
`webui/src/soc/components/SourceLogsSheet.tsx`, `webui/src/soc/pages/casedetail/records/CaseEvents.tsx`, the one
import in `webui/src/soc/chat/blocks/renderers/TableView.tsx`, `webui/src/lib/api-log-event.ts`,
`webui/src/soc/UnifiedLogs.api.ts` (`fetchUnifiedLogs` kept for `RuleSheet`), `webui/src/lib/log-row-keys.ts`,
`webui/src/soc/components/logs/LogEventSheet.tsx` (becomes `export { EventSheet as LogEventSheet, EventSheet as
default } from './EventSheet'` plus the props type alias, so SRC's adapter keeps compiling; INT points SRC's
`sources/page/openEvent.tsx` at `EventSheet` and deletes it), `docs/analyst/logs-search.md` (rewritten: the
explorer, the query language reference as a section with quoting, backslashes, colons and letter case, the event
sheet, surrounding events, Live, keyboard, `scripts/probe_log_explore.py`, "forward push event logs to
Elasticsearch or OpenSearch" per D20).

**New**: `backend/app/connectors/filter_grammar.py`, `backend/app/engine/log_explore.py`,
`backend/app/engine/demo_event_logs.py`, `backend/app/api/routes_logs_explore.py`, `scripts/probe_log_explore.py`,
the backend tests of 7.1; `webui/src/lib/api-logs.ts`, `webui/src/lib/types-logs.ts`, `webui/src/lib/query-text.ts`,
`webui/src/lib/query-text.contract.json`, `webui/src/soc/components/logs/{EventTable, event-columns, EventSheet,
EventFieldActions, SurroundingEvents, LogLevelBadge}.tsx`, `webui/src/soc/components/logs/explorer/{LogsExplorer,
QueryBar, VolumeChart, FieldSidebar, SourceStrip, EntityBand, StatusLine}.tsx`, `explorer/{useExplorer,
explorer-url, compose, live-tail, keyboard, explain}.ts`, their tests;
`docs/research/2026-12-round19/events/measure-explorer.mjs`, `MEASURE.md`.

**Shared contract edits** (contiguous, next to related code): `backend/app/models.py` (4.8, after `LogEventView`),
`backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts` (after
`case.events_viewed`; no `$comment` edit), `webui/src/soc/router.tsx` (the `logs` keys beside the existing ones and
the `navTime` pattern) and `webui/src/soc/nav-types.ts`, `webui/src/lib/types.ts` (nothing unless `LogEventView`
changes), generated knowledge and console map files (regenerated with `npm run gen:console-map` and
`scripts/build_app_knowledge.py`).

**Small edits in files others own** (one line each, listed for INT): the path references in
`console-grammar.guard.test.ts:656` (UIF), `route-visual-standard.test.ts:40`, `DataTable.row-label.test.tsx:181`,
and the Logs parts of `AskAiChip.hosts.test.tsx` and `RuleLink.hosts.test.tsx` (UIX owns `RuleLink.tsx`).

**Deletes**: `webui/src/soc/components/UnifiedLogsSheet.tsx` and `UnifiedLogsSheet.test.tsx`;
`components/logs/__tests__/LogEventSheet.test.tsx` (moved into `EventSheet.test.tsx`).

**Must not touch**: `connectors/elastic.py`, `opensearch.py`, `wazuh.py`, `connectors/entity_fields.py` (Round 18
chat; the grammar family lives in `filter_grammar.py`), `es/*` (SRC; any fake capability EVT needs is requested
through the orchestrator), `engine/demo_sources.py`, `engine/demo_generator.py`, `engine/ingest.py`, `poller.py`,
`forwarding.py`, `pipeline.py` (EVR), `webui/src/lib/case-members.ts` (EVR), `engine/case_manager.py`, `risk.py`,
`signatures.py`, `agents/chat_tools/**`, `RuleSheet.tsx` and `RuleLink.tsx` (UIX; they keep `fetchUnifiedLogs`),
`Sources.tsx` and `webui/src/soc/sources/**` (SRC), `api-types.gen.ts` beyond `check:types` for EVT fields,
`Journal.md`, `CHANGELOG.md`, `docs/releases/**`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`,
`docs/development/ui-standard.md` and `design-system.md` (UIF; EVT proposes entries in its report).

## 10. Build split and cut line

**Part 1 (backend, all must ship)**: grammar with the serialiser and its golden table, `log_explore`, routes with
supersede and audit on every data route, models, audit catalogs, `log_row` role and feed id, the Demo corpus,
feeds, types and health, the probe script, the backend tests, ruff. Hands to part 2: the seven routes running on
the seeded Demo; `docs/research/2026-12-round19/events/samples/` with one JSON answer per route from the Demo (a
search first page and second page, a live read, each histogram split, fields with Common and one top expansion,
catalog, values for `event.outcome`, a context read, a parse with two issues, a parse with a warning, a parse with
`conjuncts`); the issue code table as `filter_grammar.ISSUE_MESSAGES` (part 2 mirrors no copy: the Console shows
server messages); the exact compact row keys; the measured `/search` bytes; a note of every pin re-pinned.

**Part 2 (Console and docs), tier 1, must ship**: `types-logs.ts` from the samples, `api-logs.ts`, `query-text.ts`;
`EventTable` with the Columns menu and `logs.events` state; `EventSheet` (Table, JSON, field actions, keys on the
sheet element); the `LogEventSheet` re-export; Source Browse, Case Evidence (every kept behaviour, the retention
line, the OR-ed link) and the chat import; `LogsExplorer` with the query bar without autocomplete (parse, underline,
issue list, cheat sheet), `compose.ts`, the source strip, the status line with Explain, Load more and its
sentences, the refinement behaviour of 5.13 (run ids, abort, dimming), URL state with the legacy rewrites and
`navTime`, the volume chart with the Level split and click to zoom; empty, error and partial states; deletions and
path updates; the Help Center page; the measurement script and `MEASURE.md`; Vitest, axe; screenshots.

**Tier 2, in this order** (each item left out becomes a named known limitation): field sidebar; surrounding events;
chart drag, chart keyboard and the Role and Source splits; entity band; autocomplete; Live with its gap row;
keyboard shortcuts and the `?` list; the phone list layout.

Screenshots under the session scratchpad's `round19/shots/EVT/` (Logs idle at 1440 with Message
visible, refining, query error, sheet Table and JSON, surrounding, entity band, Live paused and the gap row, empty,
partial, phone, each in light and dark).

Stretch after both parts pass, in order: E9 "Open a case from these events" (a route that registers a candidate
from selected keys through `register_candidate`, audited `case.created_from_events`, no model call); E10 saved
searches on `/api/views` with `scope: "logs"` and `filters {q, from, to}`; E13 patterns (message templates over a
2,000-row sample, digits and hex masked, no model); E15 export of shown rows (CSV and NDJSON with the query and
window in the header, audited `logs.exported`, through a `logs_export` job kind). Each stretch item adds its audit
action to both catalogs and its job kind next to the existing kinds in `constants.py`, in the same contiguous way.

## 11. Known limitations and what the records package needs

Limitations (for `docs/releases/known-limitations.md`, Version 0.2.1): pages are a moving view without a point in
time, so an event indexed late inside an already shown range is not shown until the next search; push sources are
searched over the events held in memory (500 a source), and the supported path for event logs that arrive by push
is to forward them to Elasticsearch or OpenSearch and add that as a pull source (D20); push and Demo native sources
compare field values exactly (no analysed text), and keyword fields compare letter case exactly everywhere; field
statistics are sampled only on Elasticsearch 8.2 or later over 1,000,000 events, while OpenSearch and Wazuh count
exactly within the deadline; `@role`, `@feed` and a row's role come from feed patterns matched against the concrete
index name, so data stream backing indices (`.ds-...`) and aliased alert indices do not match a pattern written for
the stream or the alias, and a feed's operator query is not applied to the role (those events read as events),
and the index list is the one read within the last 60 seconds; a source that stops answering after the first page
is left out of the later pages of that search; Live shows the newest 200 events of each refresh and marks the gap;
related cases for an entity are in chat's entity answer, not in Logs; chat and the investigator do not use the
filter grammar yet (HUNT-05 and the investigator plan); the Demo events are static and relative to the Demo start,
so Logs opens on the last 24 hours in Demo; tier 2 and stretch items not built are listed as such.

Records: CHANGELOG (the explorer, the grammar and the one value-to-text rule, one event sheet and table, role and
feed on log rows, `logs.searched` on every data read, the Demo corpus and its feeds); What's new
`0.2.1.2026-12-r19` highlights with screenshots (explorer, query issue, event sheet, surrounding events, phone);
AGENTS.md section 4 (`connectors/filter_grammar.py`, `engine/log_explore.py`, `engine/demo_event_logs.py`,
`routes_logs_explore` as a new feature router (records count the total), `scripts/probe_log_explore.py`, the Console
`components/logs/**`, `explorer/**` and `lib/query-text.ts`, the Demo corpus sentence under `demo_elastic`),
section 10 Round 19 bullet; HANDOFF (Logs is an explorer); ROADMAP section L: HUNT-04 done as the Logs grammar,
chat adoption moves to HUNT-05; the router count; Journal entries from part 1 and part 2. For UIF's catalog and
`ui-standard.md`: `EventTable`, `EventSheet` and `LogLevelBadge` proposed as shared components. For INT: the
`$comment` sentence (4.9), pointing SRC's `openEvent.tsx` at `EventSheet` and deleting the `LogEventSheet.tsx`
re-export, swapping `retentionLine` for EVR's `memberRetentionText`, and one measurement of the entry chunk after
EVT, EVR, SRC and UIX router edits.

## 12. Critique resolution

| Id | Resolution |
|---|---|
| EVT-C01 | Accepted. Verified: `fake.py:1023-1033` evaluates `filters` buckets with no index. The Role split is one request per role with the `@role` clause in the top-level `query.bool.filter`, merged in Python (4.7); 4.1 forbids `_index` or `ids` inside a `filters` bucket; the fact is in section 2; the histogram test asserts a non-zero Role split on the fake (7.1). No SRC change is needed. |
| EVT-C02 | Accepted. Every route that returns event data or values (`/search` with or without cursor or `since`, `/histogram`, `/fields`, `/values` when it read a source) calls the recorder with one key; `/parse`, `/catalog` and fixed-list values stay unaudited (4.5, 4.9); tests for since-only, fields-only, histogram-only and values-only reads (7.1). |
| EVT-C03 | Accepted. One serialiser per side with one contract and a shared golden table (4.2a); the lexer keeps a backslash before an ordinary character in a PHRASE and a WORD (4.2); every value-to-text site uses it, refusals are disabled with the stated tooltip (5.6, 5.8, 5.10, 5.12). |
| EVT-C04 | Accepted. Verified `entity_fields.py:405-411`. `filter_grammar.grammar_family` reads the type set (4.2); `FieldCap.family` stays for Round 18 chat; a test per pair (7.1). It also fixes the Demo itself, where `event.severity` is `long` with `double`. |
| EVT-C05 | Accepted. `compose.ts` on the server's `conjuncts` and `top_or` (4.2, 5.2a): bracket an OR base, skip a repeat, replace the opposite twin, Remove deletes the span and its joining operator; unit tests (7.2). |
| EVT-C06 | Accepted. One read is one route call; 12 per viewer, 32 per process; supersede per viewer, route and lane with `409 logs_superseded`; `Retry-After: 2` (4.4); the Console aborts and drops stale run ids (5.13); tests (7.1, 7.2). |
| EVT-C07 | Accepted. Defaults Time, Source, Level (with the role glyph), Rule, Host, Message, 800 px with Message at least 220; sidebar 240 px, hidden below 1400 px and while the sheet is open; the rest on the Columns menu (5.1, 5.7); a 1440 screenshot check (7.4 item 13). |
| EVT-C08 | Accepted. `ColumnsMenu` and `usePrefs().tableColumns('logs.events')`; field columns join `order`; Reset; `view` only when a link is copied (5.7, 5.10). |
| EVT-C09 | Accepted. Verified `router.tsx:144`. `navTime` widens to `now(-n[smhdwM])?(/[smhdwM])?` inside the 80 B budget; tested in `explorer-url.test.ts`; Audit, which shares `navTime`, re-validates (5.10). |
| EVT-C10 | Accepted. A source failing after page 1 leaves the paging (`o`, `left_out_after`, chip and status sentence); Try again re-runs the whole search from page 1 (4.6, 5.3, 5.5); tests. |
| EVT-C11 | Accepted. The Live gap row with "Show them" over the gap's fixed window (5.9); Vitest. |
| EVT-C12 | Accepted. Skeletons on first load only; refinements dimmed with `aria-busy` and the loading bar, abort and run ids, fixed heights (5.13); CLS at most 0.02 and zero blank frames measured (7.3, 7.4 item 3). |
| EVT-C13 | Accepted. Verified `run-demo.sh:240` runs `npm run dev`. UIX's production-build recipe; request to paint reported apart from chunk load; frame p95 at most 16.7 ms; plain rows ship when they pass; EVT owns the Logs budgets and also meets UIX's every-page column (7.3, 7.4). |
| EVT-C14 | Accepted. Slots rewritten so every 5-minute slot of the last 24 hours holds an event (6); rule-bearing documents, the 37 Round 18 ones included, go to `logs-demo-ecs-alerts-*` with ids and content unchanged (prefix-only pins verified); Logs opens on Last 24 hours in Demo with the `DemoNotice` sentence; the effective data view is stated. The "generate ahead and bound reads at now" option was not taken: it would touch every Demo read path, chat's included. |
| EVT-C15 | Accepted. `LogEventSheet.tsx` stays a re-export until INT swaps SRC's adapter; the two host tests and three path-referencing tests are named (7.2, 9); `LIVE_TAIL_FIXED_WINDOW_REASON` moves to `explorer/live-tail.ts` (5.9). |
| EVT-C16 | Accepted. Every CaseEvents behaviour is kept and tested; EVR's line through a local `retentionLine` that INT swaps for `memberRetentionText` (EVR's file does not exist on EVT's branch); Open in Logs ORs sources and rules with value lists (5.12). |
| EVT-C17 | Accepted. Verified `CaseManager.tsx:2271-2308`. Sheet keys on the sheet element with focus inside, `preventDefault` and `stopPropagation`; `[`/`]` only with `onPrev`/`onNext`; `/`, `?`, `Shift+L` on Logs only; a Case Manager Vitest (5.11, 7.2). |
| EVT-C18 | Accepted. In value and scalar positions a WORD runs through `:` (4.2), which also fixes ISO instants in comparisons the first version could not parse; cheat sheet line 9; tests. |
| EVT-C19 | Accepted. Presence and total first, top values and distinct second, sampled or exact by that total; a sampler 400 is retried exact once (4.7); tests. |
| EVT-C20 | Accepted. `scripts/probe_log_explore.py` (operator-run, read-only, prints no values); golden bodies for real-only features; `allow_expensive_queries` refusals read `refused` with their own sentence (4.5, 7.1). |
| EVT-C21 | Accepted. Part 1 all must ship; part 2 tier 1 must ship; tier 2 ordered, each cut becomes a named limitation (10). |
| EVT-C22 | Accepted as recorded deviations (section 2, items (a) to (d)), each kept with its reason and put to the orchestrator: no PIT; one `logs.searched` row per distinct query; one Round 18 assertion re-pinned and the Round 18 detections moved to an alerts index; up to 2,000 DOM rows under D18. |
| EVT-C23 | Accepted. `lt b + 1` for `desc` (and `gte b` for `asc`, which already covers the millisecond); with overflowed keys `lt b` / `gte b + 1` (4.6); a test. |
| EVT-C24 | Accepted. Normalised form defined with examples (4.2); the request model takes 8,192 so `too_long` is reachable; the encoded cursor at most 16,000; `x` and the position keys defined; TTL 24 hours with an `expired` reason and "Search again"; `now_ms` carried in requests and the cursor (4.5, 4.6). |
| EVT-C25 | Accepted. `unknown_source`, `unknown_feed`, `virtual_pattern`, `virtual_range`, aggregated `field_absent`; skipped-reason sentences; the no-feeds role tooltip; Load more, Live, cursor-expiry, catalog-failure and refused-value copy; `429` with `Retry-After`; `/context` reuses the `log_event_bad_*` codes; the chip shows the source total with an Explain (4.2, 4.5, 5.2, 5.3, 5.5, 5.9). |
| EVT-C26 | Accepted. Data streams, aliases and feed operator queries added to the known limitations (11). |
| EVT-C27 | Accepted. `MAX_COMPILED_CLAUSES = 1_000` per source with the `too_complex` error (4.2); a test with a 100-value `@ip` list. |
| EVT-C28 | Accepted. The `$comment` sentence is left to INT; `logs.searched` goes after `case.events_viewed`, so the hunk never touches the last line other packages extend (4.9). |
| EVT-C29 | Accepted. The event replaces the Browse body; the sidebar folds while the sheet is open on Logs; "Back to the answer" and the Round 18 notices kept; `?` lists the keys; Common fields include each source's mapped fields through `catalog.common` (5.1, 5.6, 5.11, 5.12). |
| EVT-C30 | Accepted. `/values` pre-filters by prefix with a case-insensitive `wildcard` before `terms`; unknown capabilities are a warning; letter case noted in the cheat sheet and limitations; the Demo health `alerts_total` counts the detections; `EventTable`, `EventSheet` and `LogLevelBadge` proposed for UIF's catalog (4.2, 4.5, 5.2, 6, 11). |
