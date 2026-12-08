# Round 18 LOGQ: chat log querying on Elasticsearch

Status: build spec for package LOGQ (part 1 backend, part 2 Console). Base `claude/round18` at
`d1533adc`. Binding inputs: the Round 18 decisions ("Package LOGQ"), the research reports
`chatlogs-code.md` section 4 and the critique sections 2 to 4. Where this spec and the research
differ, this spec and the decisions win.

## 1. Goal

"Investigate all logs from 203.0.113.7" (or a user, host, domain, hash or URL) is answered on
Elasticsearch with every event where the value appears, in what role, what it touched, when, and
the exact query per source, each event one click away. Today an IP matches the source IP field only
(one of three events in the research probe), group-by is limited to seven fields, the fan-out drops
the query and the audit row carries no source and no query.

Non-goals this round: a model-readable raw event tool (`read_log_events`), arbitrary `where`
filters on any field, paging past 200 rows, ES|QL execution, "Open investigation" from chat, a real
Elasticsearch CI lane (section 11).

## 2. The entity filter (`connectors/entity_fields.py`, pure)

`EntityMatch(kind, value, role="any")`. Kinds: `ip`, `user`, `host`, `domain`, `hash`, `url`.
Roles asked: `any`, `source`, `destination`.

Validation (`validate_entity(kind, value)`, no taint rule: this is a read inside the deployment):

| Kind | Accepted | Stored as |
|---|---|---|
| ip | an IPv4 or IPv6 address, or a CIDR network | the compressed address or network |
| hash | 32, 40 or 64 hex characters | lower case |
| domain | DNS labels, at least one dot, at most 253 characters | lower case, no trailing dot |
| url | one line, no spaces, at most 2,048 characters | as typed |
| user, host | one line, no control or format character, at most 256 characters | as typed |

The kind is inferred when omitted for an IP or CIDR, a hash and a URL (`://`); a user, host or
domain needs `entity_kind`. A role other than `any` is accepted for `ip`, `user` and `domain` only.

Role fields per kind, each `(matched-as label, path, direction)`, in this order:

| Kind | Fields |
|---|---|
| ip | source `source.ip` (source), destination `destination.ip` (destination), client `client.ip` (source), server `server.ip` (destination), host `host.ip`, related `related.ip` |
| user | user `user.name` (source), source `source.user.name` (source), destination `destination.user.name` (destination), target `user.target.name` (destination), related `related.user` |
| host | host `host.name`, host `host.hostname`, related `related.hosts` |
| domain | url `url.domain` (destination), destination `destination.domain` (destination), dns `dns.question.name` (destination), source `source.domain` (source), related `related.hosts` |
| hash | file `file.hash.sha256`, `file.hash.sha1`, `file.hash.md5`, process `process.hash.sha256`, related `related.hash` |
| url | url `url.full`, `url.original` |

Plus the source's own mapped field (`source_ip_field` as source, `user_field` as user, `host_field`
as host) and the per-source overlay `config.entity_fields.<kind>` (a path, or `{field, role}`),
then connector defaults (Wazuh: ip `data.srcip` source, `data.dstip` destination, `agent.ip` host;
user `data.srcuser` source, `data.dstuser` destination; host `agent.name`). At most 16 fields,
duplicates removed. Role `source` keeps fields with direction source, `destination` direction
destination.

### 2.1 Clause rules per field type (`entity_clause`)

With field capabilities known (section 3), one exact clause per field inside one `bool.should`
(`minimum_should_match: 1`):

| Field type in caps | ip value | CIDR | other kinds |
|---|---|---|---|
| `ip` only | `term` | `term` (a CIDR is a `term` on an ip field) | dropped: never a non-IP value on an ip field |
| `keyword`, `constant_keyword`, `wildcard` | `term` | dropped (a CIDR matches no keyword text) | `term` |
| `text` with a `.keyword` sub-field | `term` on `<path>.keyword` | dropped | `term` on `<path>.keyword` |
| `text` only | `match_phrase` (stated as analysed) | dropped | `match_phrase` |
| conflict that includes `ip` | `term` | `term` (matches the ip-typed indices) | dropped |
| conflict without `ip` | the `.keyword`-aware exact form | dropped | the `.keyword`-aware exact form |
| numeric, date, boolean, other | dropped | dropped | dropped |
| absent everywhere | dropped | dropped | dropped |

Without capabilities (the read failed): the Round 14 `.keyword`-aware exact form
(`exact_value_clause`) on every field, which is safe on ip, keyword and text fields for an IP or
CIDR; for other kinds every path ending `.ip` or named `related.ip` is dropped. When every field is
dropped the clause matches nothing and the source reports `fields_searched: []` with the reason
"this source has none of the fields a <kind> is searched in", so "no data" never reads as "no
hits". The KQL rendering escapes every value (`_kql_text`) and names each searched field.

### 2.2 Compilation

`LogFilterQuery.entity_any` is compiled in `_log_filter_clauses` beside `rule_any`, so `search`,
`aggregate`, `aggregate_composite` and `aggregate_level_series` read one population. OpenSearch and
Wazuh inherit it. `LogFilterQuery.track_total_hits` (default `True`, Round 14) may be a bound: the
chat entity table search uses `10000`; exact totals come from the aggregate. `StructuredQuery`
gains `timeout_ms` (default none); the Elastic family writes it as the body `timeout`, so a
partial answer is a lower bound (`response_is_complete`), never an exact figure.

Every other source matches in Python (`engine/log_rows.LogFilter.entity`, the same field list over
the event document plus its identity fields): push rings, Demo adapters, third-party connectors.
`LogFilter` carries the entity, so `GET /api/logs?entity=&entity_kind=&entity_role=` and the chat
fan-out use the Round 14 filtered readers and their exactness rules unchanged.

## 3. Field capabilities (read-only client)

`BaseESClient.field_caps_logs(index, fields)` (default `None`), `RealESClient` on `_ro` only
(`_field_caps`, `ignore_unavailable`, `allow_no_indices`), the in-memory fake from its documents or
a test mapping. `ElasticConnector.field_capabilities(prefs, fields=None)` caches per source, data
view and field list for 10 minutes (at most 256 entries, process local); a failure returns `None`
and is not cached. Read privilege only (`read` or `view_index_metadata`, already in the documented
read-only role).

## 4. Group-by fields

Fixed logical names, each a fixed ECS path or the source's overlay (`config.aggregate_fields`),
never a model-chosen path: `dest_ip` (`destination.ip`), `src_ip_any` (`source.ip`), `dest_port`
(`destination.port`), `domain` (`url.domain`), `dns` (`dns.question.name`), `url_path`
(`url.path`), `process` (`process.name`), `parent_process` (`process.parent.name`), `hash`
(`file.hash.sha256`), `outcome` (`event.outcome`), `category` (`event.category`), `country`
(`source.geo.country_iso_code`), `user_agent` (`user_agent.original`), and `matched_as` (entity
calls only: a `filters` aggregation, one bucket per matched-as label plus `related only`,
overlapping, stated so). Wazuh overlay: `dest_ip` `data.dstip`, `dest_port` `data.dstport`,
`src_ip_any` `data.srcip`. A field the source lacks (absent in caps, or no value in any matching
event when caps are unknown) reads "not available in this source", never an empty exact list.
`aggregate()` can also return first and last seen (`min` and `max` on the time field).

## 5. Chat tools

All in scope `logs`, all `requires=(("sources","read"),)`, all audited as `ES_QUERY`.

* `search_logs(entity?, entity_kind?, entity_role?, ...existing)`: rows matched on the entity;
  table columns Time, Source (fan-out), Matched as (entity), Source IP, Dest IP, Port, User, Host,
  Rule, Severity (dropped for a fan-out entity table, 12-column bound), Action, Outcome, Message
  (untrusted, invisible characters shown, 300 characters); a hidden per-row `event_refs` entry
  `{source_id, index, id}`.
* `log_stats(group_by, entity?, entity_kind?, entity_role?, ...existing)`: new group fields of
  section 4; `matched_as` needs `entity`.
* `investigate_entity(value, kind?, role?=any, window?, source_id?, all_sources?, top_n?=5 (<=10),
  size?=50 (<=200))`: the entity profile in one call. Per source one aggregate (total, first and
  last seen, matched as, a role timeline, counterparts: dest_ip, src_ip_any, dest_port, user, host,
  domain, url_path, process, outcome, action, rule) and one table search, plus related cases from
  the case store (`list_window(entity_value=...)`, at most 5). Artifacts: an `entity` card, "Matched
  as", one categories artifact per counterpart that has values, "Events over time by role", the
  table, one query artifact per source, the related cases. Every artifact is `provenance: source`
  (a log value never becomes code evidence for the taint ledger).
* `log_fields(source_id?, all_sources?, contains?, type?, exists?=false, window?)`: field names,
  type family, searchable and aggregatable per source from the cached caps (at most 200 names);
  `exists` adds per-field event counts in the window for at most 20 fields (one `size: 0`
  request). Non-Elastic sources answer from the newest 200 events, basis `sample`. Field names are
  untrusted (fenced, table cells untrusted).

Defaults: an entity call without a window (and no request chip or screen window) reads the last 7
days, stated in the window label; when it matched nothing it widens once to 30 days and says so
(`observation.widened`, the summary). The `ip`, `user` and `host` filters keep their one-field
meaning; an entity observation lists `fields_searched` per source.

Per-turn cap: `chat_agent.max_log_reads_per_turn` (default 40, 1 to 400, repaired and clamped on
load). One source read is one tool call's access to one source for one window. A call that does not
fit the rest of the turn's budget is not run: status `skipped`, "Not read: this question reached
its limit of N log source reads" (a stated notice, not an error). The auto-widen claims again.

Hit tracking and timeouts: search bodies carry `timeout` (the per-source budget less one second),
aggregates the long budget less the margin; the entity table search tracks hits to 10,000; a
partial response is a lower bound ("at least").

## 6. What the model sees and what the analyst sees

The model receives the fenced observation (#7, #9): window label, filters, entity (kind, role asked,
value), total and lower-bound flag, first and last seen, matched-as counts, top values (bounded,
fenced; attacker-chosen strings such as user agents stay data), `not_available` fields, per-source
status with `fields_searched`, at most 5 sample rows of at most 9 keys. For an entity call
`matched_as` and `counterpart` replace `source` and `rule_name` in the 9 keys (chat-revamp SPEC
amendment A74). The model never receives the table, the message column, the Query DSL or a raw
event.

The analyst sees the blocks: the tables with the new columns and "View event", per-source query
blocks (KQL plus the native Query DSL body, Copy query, Open in Logs with the same entity filter),
the entity card, the role timeline. Query blocks gain `dsl` and `source_id`; table blocks gain
`event_refs` (BLOCKS amendment 40). "Open in Logs" opts gain `entity`, `entityKind`, `entityRole`.

## 7. Audit (#2)

`registry._record_execution` writes one `ES_QUERY` row per source read on every path (single
source included), from `ToolOutcome.reads`: `source_id`, `query_text` (the KQL, bounded 4,000),
`tool_input` (the display parameters plus `read_window`, `read_from` and `read_to`, the window
that read covered), `outcome` (that read's own: a timed-out source is a failure in an answered
call), and `result_summary` `turn=<id> step=<n> tK tool status ms: ... [read i of n: <source>,
<window>[ (widened)]: <hits, or how it ended>]` (bounded). A read is recorded **before it is
sent** (`logs.source_read`, a `sent` record on `ToolCall.sent_reads`), and the Elastic connector
notes the query it is about to send into it (`connectors.base.note_sent_query`), so a source
that times out or fails is still one row with its query, and a lookup whose own time runs out
(or that fails inside) writes a row for every read it sent ("sent, timed out before it
answered"). A widened call writes a row for each window. Up to 400 rows per call (the most
`chat_agent.max_log_reads_per_turn` allows in one question); past that, the last row names
the further source ids in `tool_input.more_source_ids`. A call that read nothing (refused
input, the cap) writes one row as before, with the request's source when there is one.

## 8. `GET /api/logs/event` (the analyst's event view)

`GET /api/logs/event?source_id=&id=&index=` in `api/routes_log_event.py`, `sources:read`.
Resolves the source in the active view (Demo adapters only while Demo is on; a tenant id is then
404), reads with `fetch_by_keys` (index and id together) on the read-only client (#1), or
`fetch_by_ids`, or the push ring by id. Answers `LogEventView`: `available`, `reason`
(`not_found`, `source_unavailable`, `aged_out`), `source_id`, `source_name`, `index`, `id`, `ts`,
`row` (the `/api/logs` row projection without `_raw`) and `raw` (the document, untrusted, rendered
as text). One coalesced `logs.event_viewed` audit row per viewer and source per 10 minutes. Never
sent to a model.

## 9. Demo

A Demo "Elasticsearch" source over the in-memory client behind the real `ElasticConnector`,
seeded from the Demo storylines with ECS roles (the C2 address as `destination.ip` for appsrv02's
beacons, `related.ip` filled), so the Demo shows Query DSL. `engine/demo_chat.py` routes
"investigate all logs from / everything about / show raw events for <value>" and back references
("this IP") to `investigate_entity`. Pinned Demo transcripts are re-pinned in the same change.

### 9.1 As built (part 2)

* `engine/demo_elastic.py`: `DemoElasticSource` (id `demo-elastic`, "Elasticsearch (ECS
  logs)", data view `logs-demo-ecs-*`, daily indices) seeds about 200 ECS documents once per
  Demo stack, relative to its start: the storylines in their roles (appsrv02's six beacons
  to 198.51.100.77 as `destination.ip`, the same address as `source.ip` of three blocked
  inbound connections and as `source.ip` and `client.ip` of two web requests, and only in
  `related.ip` of the DNS answer for the C2 domain; the phishing, RDP, SQL injection,
  impossible travel and insider events) and a week of routine traffic. `DemoStack.elastic`
  holds it; `state.demo_sources_overlay()` lists it first, `demo_source_connector()` returns
  its `ElasticConnector`, health reads it as a `pull` source (`static` outside live mode),
  and `GET /api/logs/event` reads it by index and id. It is never polled into cases, and
  `engine/demo_generator.py` output is unchanged.
* `engine/demo_chat.py`: intents `entity_logs` ("investigate all/every logs or events
  from/about <value>", "everything about <bare value>", "show the raw events for <value>",
  "all logs from <value>", and back references "this IP", "that host", "it" resolved from the
  transcript's newest entity of that kind) and `entity_touch` ("which hosts and users did it
  touch", "who did it talk to") planned as `investigate_entity` and as `log_stats` with the
  entity. "Everything about" a value named with its kind word ("host dc01") or an IPv4
  address keeps the in-depth plan the golden set pins.
* Console: the block validator keeps `dsl`, `source_id`, `event_refs` and the `logEntity*`
  opts; the query block switches between the readable query and the indented Query DSL;
  a table with `event_refs` pins a **View event** action (and the row's click) that opens
  `soc/components/logs/LogEventSheet` (lazy) over `GET /api/logs/event`; the router keeps
  `logEntity`, `logEntityKind` and `logEntityRole` in the Logs hash and the Logs page shows
  the filter as a removable chip; the Logs Message column reads on two lines with Source at
  10rem; Settings > General > Chat assistant > **Log reads** edits
  `chat_agent.max_log_reads_per_turn`.
* Fixes found in the live check: an entity answer's "Open in Logs" now opens the window the
  call counted (7 days, or 30 when widened), not the 24 hour default; an aggregate whose
  cardinality shows every value listed reports no "other" (a backend that omits
  `sum_other_doc_count`, such as the offline fake, no longer counts events without the
  field as "more exist").

## 10. Non-negotiables check

| # | How it holds |
|---|---|
| 1 | Every read (entity search, aggregates, `_field_caps`, exists counts, `fetch_by_keys`) uses the read-only log client; per-source clients keep the management key dropped. |
| 2 | One `ES_QUERY` row per source read with `source_id` and `query_text`; a coalesced row per event view. |
| 3 | `decide()`, `engine/risk.py`, `engine/signatures.py` untouched; chat stays read-only. |
| 4 | No cursor moves. |
| 5 | Same toolbox and engine; Case Manager chat gets the same tools under its case scope. |
| 6 | No model call in any tool. |
| 7 | Aggregates and at most 5 rows of 9 keys to the model; tables, messages, DSL and raw events are artifacts or analyst routes. |
| 9 | Values bound as query values, KQL escaped, observations fenced, new top values fenced, table cells untrusted, log values stay `source` provenance. |
| 10 | 7-day entity default with one widen, a per-turn read cap, caps cache on. |
| 12 | No new index, table, KV namespace or dependency. |

### 9.2 Review fixes (part 3)

* Audit: as section 7 (every sent read is a row; window, widened and outcome per row; no
  16-row cut; `log_fields` records `GET <data view>/_field_caps` and, with `exists`, the
  counted fields and window).
* A source whose native clause searched no field for the value (every field absent, a type
  that cannot hold it, or a network on `keyword`/`text` address fields) has status
  `not_searchable` with the reason, is left out of the counts (never an exact zero) and is
  not widened; when no source could search the value the lookup answers `Not searched:
  <reason>`. `entity_sources` lists each skipped field with its reason. The operator probe
  prints a network sample.
* `search_logs` recounts a capped total (10,000 or more) inside the time its own lookup has
  left (`ToolCall.deadline`, less 3 s), with a matching server `timeout`; when the count does
  not finish the total stays "at least" and a note points to `investigate_entity` or
  `log_stats`.
* First seen is reported only when every answering source counted every matching event;
  otherwise it is `null` with `first_seen_note`, and the entity card says "not known".
* A group field reads "not available in this source" or "no value in the matching events,
  although the field exists", as the connector reported.
* A domain or a hash is matched with `case_insensitive: true` on keyword fields (the Python
  match already folds case).
* The aggregate's server deadline is the per-source aggregate wait less the per-source search
  timeout and a second, so a partial answer arrives before the source is abandoned.
* Demo: the in-depth plan and the hunt read an IP with the entity filter, and the in-depth
  plan starts with `investigate_entity`, so "Investigate everything about 198.51.100.77"
  counts appsrv02's beacons; the Demo adapters match an entity over their whole in-memory
  window (`search_matching`), so their counts stay exact.

## 11. Known limitation

CI has no Elasticsearch service and the in-memory fake treats every `.ip` field as an IP field, so
the typing rules of section 2.1 are proven by golden DSL bodies, not by a real cluster. Operators
probe their own mapping with `scripts/probe_entity_fields.py` (read-only `_field_caps`), documented
in DEPLOY.md and TROUBLESHOOTING.md.

## 12. Acceptance

* An IP that is the source in one event, the destination in another and only in `related.ip` in a
  third is found in all three, with the right matched-as label, on the real `ElasticConnector`.
* Golden bodies: ip-typed (`term`), keyword (`term`), text plus keyword (`.keyword` term), absent
  (dropped), CIDR (ip fields only), a user value never sent to an ip field.
* `log_stats group_by=[dest_ip, matched_as]` with an entity: exact counts; a missing field reads
  "not available in this source"; a user agent top value carrying an instruction stays inside the
  one fence.
* One audit row per source read with `source_id`, `query_text` and the window, single source and
  fan-out, answered or not, both windows of a widened call.
* The 41st source read of a turn is a `skipped` notice; a zero-hit 7-day entity call widens to 30
  days once.
* `GET /api/logs/event`: permission, Demo isolation, coalesced audit, `not_found`.
* `webui/src/lib/types.ts` in sync (`npm run check:types` without drift).
