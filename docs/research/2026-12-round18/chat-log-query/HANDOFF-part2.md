# LOGQ part 2 handoff (webui, Demo, docs)

Part 1 (backend) is done in this branch. This note says what exists, the exact wire shapes the
Console must render, and what part 2 must do. The contract is [SPEC.md](SPEC.md); the chat SPEC
amendment is A74 and the BLOCKS amendment is 40 (both in `docs/research/2026-10-chat-revamp/`).

## 1. What exists after part 1

- `backend/app/connectors/entity_fields.py` (pure): entity validation (`validate_entity`), kind
  inference (IP or CIDR, hash, URL), the role field lists, the typed clause rules
  (`entity_clause`), the Python matcher (`value_matches`, `event_entity_roles`) and the
  "matched as" words (`LABEL_WORDS`).
- `LogFilterQuery.entity_any` on the Elasticsearch family (OpenSearch and Wazuh inherit it),
  compiled from the source's `_field_caps` (read-only client, 10 minute cache, safe fallback).
  `aggregate()` gains the `matched_as` split, the Round 18 group fields and first and last seen.
- `GET /api/logs` accepts `entity`, `entity_kind` and `entity_role` (Round 14 filtered readers:
  native on the Elasticsearch family, Python on push rings and Demo adapters).
- Chat: `search_logs` and `log_stats` take `entity`, `entity_kind`, `entity_role`; two new
  lookups, `investigate_entity` and `log_fields` (scope `logs`, `sources:read`); entity calls read
  the last 7 days and widen once to 30; `chat_agent.max_log_reads_per_turn` (default 40, 1 to
  400) caps the source reads of one question; one `ES_QUERY` audit row per source read.
- `GET /api/logs/event` (new router `backend/app/api/routes_log_event.py`).
- New audit action `logs.event_viewed` (category access, label "Log event viewed") in
  `backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts`.
- `scripts/probe_entity_fields.py`: a read-only `_field_caps` probe an operator runs against a
  real cluster to see which role fields exist and how each would be matched.
- Webui TypeScript types only (no rendering): `webui/src/lib/types.ts`,
  `webui/src/soc/UnifiedLogs.api.ts`, `webui/src/soc/chat/blocks/schema.ts` interfaces, and the
  regenerated `webui/openapi.json` and `webui/src/lib/api-types.gen.ts` (`npm run check:types`
  reports no drift).

## 2. Wire shapes the Console must render

### 2.1 Blocks (chat answers)

`query` block, new optional keys:

```json
{"type": "query", "language": "kql", "query": "(source.ip : \"203.0.113.7\" or ...)",
 "source_name": "es-main", "hits": 42,
 "dsl": "{\"size\": 50, \"query\": {\"bool\": {...}}}",
 "source_id": "es-main"}
```

`dsl` is JSON text of the request body that ran (at most 4,000 characters; a larger body is left
out, never cut). A fan-out answer has one `query` block per source that answered; the "Open in
Logs" ref of each carries `opts.sourceId`.

`table` block, new optional key `event_refs`, aligned with `rows` like `drill`:

```json
{"type": "table", "columns": [...], "rows": [[...], [...]],
 "event_refs": [{"source_id": "es-main", "id": "AbC123", "index": "all-logs-2026.12.08"}, null]}
```

`index` is absent for a source without indices. An invalid entry is `null`.

Matching-events table column keys, in order (at most 12): `ts` (Time), `source` (Source, fan-out
only), `matched_as` (Matched as, entity calls only), `ip` (Source IP), `dest_ip` (Dest IP),
`dest_port` (Port, right aligned), `user`, `host`, `rule`, `severity` (left out of a fan-out
entity table), `action`, `outcome`, `message`. Every cell but `ts`, `matched_as` and `severity`
is untrusted source text.

`categories` block of "matched as" roles carries `overlapping: true` (one event can hold the value
in two roles): no donut, no stack, no percent of total. Labels are fixed words: Source,
Destination, Client, Server, Host, Related only, User, and so on (`LABEL_WORDS`).

`investigate_entity` answers, in order: an `entity` block (`entity.kind`, `entity.value`,
`counts` Events and Sources answered, `first_seen`, `last_seen`, a `facts` row "Window" and
"Matched as"), the Matched as `categories`, one `categories` per counterpart that has values
(Dest IP, Source IP, Port, User, Host, Domain, URL path, Process, Outcome, Action, Rule), a
`series` titled "Events over time by role" (`overlapping: true`, `rebin: false`), the "Matching
events" `table` with `event_refs`, one `query` block per source, and a `case_list` "Related cases"
(only with `cases:read`).

`log_fields` answers one `table` titled "Fields": columns `source` (fan-out only), `field`
(code), `type`, `searchable`, `aggregatable`, and `events_with_value` (number) when `exists` was
asked.

### 2.2 Navigation refs

InternalRef `opts` gain `logEntity` (plain single-line text, at most the `logQuery` length),
`logEntityKind` (`ip`, `user`, `host`, `domain`, `hash`, `url`) and `logEntityRole` (`source` or
`destination`; absent means any). They are named like `logQuery` because the Console's in-memory
`entity` nav opt is an Ask AI subject. The backend sets them on the "Open in Logs" ref of every
entity answer (`chat_tools/common.py` `logs_console_view`).

### 2.3 `GET /api/logs`

New query parameters `entity` (at most 2048 characters), `entity_kind`, `entity_role`. A bad
entity answers 400 with a plain sentence in `detail` (for example "give entity_kind (user, host
or domain)", or "entity_kind and entity_role need an entity"). When applied, the response
`filters` echo gains `entity`, `entity_kind`, `entity_role`. Rows of a pull source gain an
additive `index` key.

### 2.4 `GET /api/logs/event?source_id=&id=&index=`

`sources:read`. Answers `LogEventView`:

```json
{"source_id": "es-main", "source_name": "es-main", "id": "AbC123",
 "index": "all-logs-2026.12.08", "available": true, "reason": null,
 "ts": "2026-12-08T10:00:00+00:00", "row": {"id": "AbC123", "ts": "...", "source_ip": "..."},
 "raw": {"@timestamp": "...", "source": {"ip": "203.0.113.7"}}}
```

`available: false` comes with `reason` `not_found`, `aged_out` (a push ring no longer holds it)
or `source_unavailable` (failed or timed out after 8 seconds). 400 codes:
`log_event_bad_source`, `log_event_bad_id`, `log_event_bad_index`; 404 "Source not found" for an
unknown or disabled source (and for a tenant source while Demo Mode is on). Every value in `row`
and `raw` is untrusted: render as text, never as markup. The route never sends it to a model.

### 2.5 Settings

`chat_agent.max_log_reads_per_turn` (integer, default 40, 1 to 400; repaired on load). Reaching it
is a `skipped` step notice "Not read: this question reached its limit of N log source reads".

## 3. What part 2 must do

1. **Block runtime validator** (`webui/src/soc/chat/blocks/schema.ts`). Today the interfaces
   carry the new keys but the parsers drop them, and `parseInternalRef` rejects a ref with an
   unknown opt key, so an entity answer's "Open in Logs" ref is dropped until this lands. Add
   `logEntity`, `logEntityKind` and `logEntityRole` to `NAV_OPT_KEYS` with their grammars, keep
   `dsl` and `source_id` in the query parser, and keep `event_refs` in `parseTable` (aligned,
   invalid entries `null`). Add fixtures to `blocks/__fixtures__/gallery.ts`.
2. **Query block**: a "Query DSL" view beside the KQL with Copy, the source name, and one block
   per source in a fan-out.
3. **View event**: a row action on a table with `event_refs` opening a side sheet that calls
   `GET /api/logs/event`, shows `JsonTree` of `raw` with the untrusted notice, and states each
   unavailable reason in words.
4. **Logs page**: the entity filter (value, kind, role), the router deep-link keys and nav types
   for `logEntity*`, the `filters` echo, and the Message column width (UI/UX item 15).
5. **Settings**: the Chat assistant editor (`settings/.../chat-agent.tsx`) field for
   `max_log_reads_per_turn`.
6. **Demo** (DECISIONS item 14): a Demo Elasticsearch source and the `demo_chat` planner routing
   for "investigate", "everything about" and "all logs from <value>" to `investigate_entity`,
   then re-pin the Demo transcripts.
7. **Docs** (DECISIONS item 15): `docs/analyst/chat.md`, `docs/USAGE.md`,
   `docs/reference/api.md` (the event route and the entity parameters), the settings key, the
   probe script in `DEPLOY.md` (beside the read-only key) and `docs/TROUBLESHOOTING.md` (an
   entity search that finds nothing), then the knowledge corpus check
   (`scripts/build_app_knowledge.py --check`).
8. **Records package** (not part 2, listed so it is not lost): `AGENTS.md` and `docs/HANDOFF.md`
   must count 48 feature routers and name Round 18 as newest;
   `backend/tests/test_docs_round13_records.py` fails three tests until they do.

## 4. Known limitations carried

- No real Elasticsearch in CI: the typed clauses are proven on golden DSL and the fake's inferred
  field capabilities. `scripts/probe_entity_fields.py` is the operator's check on a live cluster.
- The field capabilities cache is process local (10 minutes, 256 entries) and keyed by source,
  data view, client identity and field list; a mapping change is seen within ten minutes.
