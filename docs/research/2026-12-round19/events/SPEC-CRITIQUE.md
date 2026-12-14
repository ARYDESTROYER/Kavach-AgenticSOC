# Round 19 EVT specification: independent critique

Critic for package EVT (the events experience, Logs explorer). Subject:
`docs/research/2026-12-round19/events/SPEC.md` (883 lines) on branch `claude/round19` at `c8cf92ca`, with UIF on
`r19/uif` (`3aa7581b`). Read only: no repository file other than this one was written. Written 2026-12-13.

Inputs read: the orchestrator's DECISIONS (house rules, D17 to D19, D25, the EVT section and the ownership lists),
`critique.md` sections 1 to 3 and 4.3 EVT, `events.md` sections 0, 2 and 4, the screenshots
`events-logs.png` and the events set, the other Round 19 specs (`events-routing/`, `sources/`, `ui/`,
`runbook-trials/`, `hunting/PLAN.md`) for overlaps, and the code the spec cites. The seeded Demo was not started:
the claims that needed running were checked directly against `InMemoryESClient` and `DemoElasticSource` in the
backend virtual environment (commands quoted where used).

Verdict: **not buildable as written.** Three blockers (a wrong design on the fake that the Demo would show, an
audit bypass of D19, and no safe way to turn log values into query text) and eighteen majors, most of them
precise and cheap to fix. The core design (one grammar compiled to bound JSON, boundary paging with key exclusion,
one table and one sheet, coalesced audit, a static Demo corpus) is sound and well aligned with D17 to D19 and D25.

---

## 1. Claims about today's code

Held (checked by reading the cited lines, or by running):

| Claim | Result |
|---|---|
| `log_row` projects `id, ts, source_ip, user, host, rule, severity, message, _raw` (+ `index`), no role or feed | true, `backend/app/engine/log_rows.py:98-121` |
| `entity_ok_row` reads `row["_raw"]` | true, `log_rows.py:248-254` |
| `BUFFER_FILTER_SCAN = 500`; browse 1 to 200; timeout 0.5 to 30 s | true, `log_rows.py:151`, `:486-493` |
| `RawEvent.index_role` (default `"events"`) and `feed_id` | true, `backend/app/models.py:119-131` |
| `_tag_events`, `_feed_for_index` (longest pattern wins), `_aggregate_filters`, `_histogram` (calendar `1d` in a zone, `1w`), `_to_result`, `fetch_by_keys`, `field_capabilities` (600 s cache) | true, `backend/app/connectors/elastic.py:698-749`, `:661-675`, `:1648-1696`, `:1699-1717`, `:2352-2386`, `:1591-1640`, `:856-882` |
| Entity grammar helpers, `valid_field_path`, `kql_text`, `exact_value_clause`, `parse_field_caps` | true, `backend/app/connectors/entity_fields.py:40-43`, `:228`, `:98`, `:64`, `:433` |
| `LogEventView` ends at `models.py:2762`; the block goes after it | true |
| `logs.event_viewed` recorder: per viewer and source, 600 s, `ActionType.AUDIT_VIEW`, best effort | true, `backend/app/api/routes_log_event.py:62-110` |
| Signed cursor pattern and `export_cursor_signing_key` | true, `backend/app/api/routes_audit.py:538-560` |
| Saved views take any `scope` | true, `backend/app/models.py:902-918`, `backend/app/api/routes_prefs.py:135` |
| Demo native adapters: 2,000 history plus 500 recent; `search_matching(prefs, query, keep)` | true, `backend/app/engine/demo_sources.py:670-675`, `:1173-1222` |
| Demo Elasticsearch source | true; measured: **201 documents over 7 days, 37 of them `event.kind: alert` with a `rule.name`**, 8 daily indices (`DemoElasticSource(1337, now_millis=1_800_000_000_000)`) |
| Router deep-link keys for `logs` | true, `webui/src/soc/router.tsx:161-176` |
| UIF primitives | true on `r19/uif`, with one citation slip: `useTimeFormat` lives in `webui/src/soc/appearance.ts:90`, not `@/lib/time` |
| UIF entry chunk | UIF's commit `5a8117cc` measured 318,690 B to 317,879 B stamped, so the 80 B reservation is comfortable |

Wrong or incomplete (each is a finding below):

- The fake's capability row omits that the **`filters` aggregation never sees `_index` or `_id`** (it calls
  `_matches(query, "", src)` with no index, `backend/app/es/fake.py:1023-1033`), and that `terms` returns no
  `sum_other_doc_count`. Verified:

  ```
  filters agg by _index: {'alerts': {'doc_count': 0}, 'events': {'doc_count': 0}} total {'value': 5000, ...}
  query by _index: {'value': 5, ...}
  terms agg on _index: {'ix': {'buckets': []}}
  ```
  (5,000 documents in two indices, five of them in the alerts index; the same `terms` on `_index` works as a query
  and returns nothing as an aggregation bucket.) See EVT-C01.
- `FieldCap.family` returns `"mixed"` for **any** field with more than one mapping type, not only keyword with
  text (`entity_fields.py:405-421`). See EVT-C04.
- The time presets the spec reuses write date math the router rejects (see EVT-C09).

Fake timings on 5,000 documents (same probe): a 200-row sorted search with a key exclusion 20 ms, a 40-path
presence plus 12 top-value aggregation 151 ms, `_field_caps` 33 ms. The Demo budgets are reachable on the fake;
they say nothing about a real cluster (EVT-C20).

---

## 2. Findings

Severity: **blocker** (wrong or unsafe as written), **major** (missing something the operator asked for, or a
builder would have to guess), **minor**.

### Blockers

**EVT-C01. The Role split cannot work on the fake, so the Demo chart would show zero alerts and zero events.**
Section 4.7 compiles `split=role` as "two `filters` buckets compiled like `@role`", and `@role` compiles to `terms`
on `_index` (4.2). The in-memory client evaluates `filters` buckets without the index (EVT-C01 evidence above), and
EVT may not edit `es/fake.py` (spec 9 "Must not touch"; DECISIONS SRC section). Every Demo read is the fake, so the
Role chart reads 0 and 0 under a total of about 4,800, and `test_log_explore_histogram.py` "role split" cannot pass.
Fix: compile the Role split as one counted request per role, each with the `@role` clause in the top-level
`query.bool.filter` (where `_index` is honoured by the fake and by Elasticsearch) and the same `date_histogram`;
merge in Python. Alternatively request, through the orchestrator, that SRC's planned `_aggregate` change (rows as
`(index, source)`, `sources/SPEC.md:146-150`) also passes the index and id into `filters` buckets, and state that
the Role split test runs after INT. Add the fact to the section 2 table.

**EVT-C02. `logs.searched` can be bypassed; most data-returning reads are never audited (D19, #2).**
4.5 and 4.9 write the row only on a first `/search` page "no `cursor`, no `since`". So:
`POST /search` with `since` set to the window start returns the newest 200 rows with no row; `/fields` returns the
top values of any field (real log values); `/values` returns the top 10 values; `/histogram` returns counts per
query; cursor pages read deeper. An API client (or a tampered Console) reads event data with no audit trail, which
is the privacy concern D19 exists for (critique 2.3 "Explorer read audit").
Fix: call the coalescing recorder from every route that returns event data or values (`/search` with or without
`cursor` or `since`, `/histogram`, `/fields`, `/values`, `/context` already writes `logs.event_viewed`), always
with the same key (viewer, sha256 of the normalised query, sorted source ids). Coalescing keeps the row count at
one per distinct search per ten minutes, so Load more, Live and the sidebar still add nothing in practice.
`/parse` and `/catalog` stay unaudited. Tests: a `since`-only read, a `fields`-only read and a `values`-only read
each write one `logs.searched` row; the same reads after a first page write none.

**EVT-C03. No defined, safe way to turn a log value into query text (#9).**
Filter for, Filter out, autocomplete value insertion, "Search this {kind} in any role", Case Evidence's
`@rule:"{rule}"`, and the legacy link rewrite all build grammar text from source-controlled values, but the spec
defines no serialiser on either side. Two concrete failures follow from 4.2 as written:
1. A PHRASE drops every backslash that does not precede `"` or `\` ("`\` before any other character is that
   character"), so Filter for on `process.executable` = `C:\Windows\System32\cmd.exe` searches
   `C:WindowsSystem32cmd.exe`, silently matching nothing. Windows event logs are the most common events an
   events tier will hold.
2. An attacker who controls a value (a user name, a URL path, a DNS label) can embed `"`, `)`, ` OR ` or
   `NOT @level:info`. Inserted without escaping, Filter out on that value changes the query's meaning, for example
   excluding far more than the clicked value and hiding the attacker's other events from the analyst.

Fix: one serialiser per side with one contract, `conditionText(field, value, mode)` in
`explorer/explorer-url.ts` (or a new `query-text.ts`) and `filter_grammar.condition_text` in Python: always a
PHRASE; escape `\` as `\\` and `"` as `\"`; field names only when `valid_field_path` holds, else the action is not
offered; a value with a character of category C, or longer than 1,024 characters, disables the action with the
tooltip "This value cannot be searched for. Copy it instead." Change the lexer so a backslash before any other
character is kept as a backslash. A shared golden table of adversarial values (quote, backslash, `) OR (`, `*`,
`?`, colon, newline, emoji, a right-to-left mark, 1,025 characters) is tested in pytest and Vitest:
`parse(conditionText(f, v))` is exactly one condition `f = v` (or the action is refused).

### Majors

**EVT-C04. Multi-type fields are refused although their types agree.** `FieldCap.family` is `"mixed"` whenever
`len(types) != 1` (`entity_fields.py:405-411`): `long` with `integer` (`destination.port` across Beats and Elastic
Agent indices), `keyword` with `constant_keyword` or `wildcard`, `text` with `match_only_text`, `date` with
`date_nanos`. The family table maps "other conflict" to `type_conflict`, so `destination.port:4444` fails on a
common mixed estate. Fix: define the grammar family from the set of types: all numeric types give number, all
keyword-like give keyword, all text-like give text, `date` and `date_nanos` give date, keyword-like plus text-like
give the mixed string row (`exact_value_clause`), anything else is a conflict. Test with pinned capabilities for
each pair.

**EVT-C05. Building a query from clicks is unspecified and the obvious implementation is wrong.** F2 says Filter for
"makes" and Filter out "appends". Appending `AND x` to `a OR b` yields `a OR (b AND x)` (NOT, then AND, then OR,
4.2). Nothing says what happens on a second Filter for of the same value, on Filter for after Filter out of the
same value, or how the entity band's "Remove" deletes its term. Fix: an `addCondition(q, condition)` defined on the
`/parse` tokens: bracket the existing query when its top level holds OR (or a `lowercase_operator` warning); skip an
identical condition; Filter for replaces `NOT f:"v"` with `f:"v"` and Filter out the reverse; Remove deletes the
term's token span and a dangling operator. Unit tests for each case.

**EVT-C06. The per-viewer bound trips on the page's own load.** "At most 4 explore reads in flight per viewer"
(4.4) and the test "429 at the fifth concurrent read" (7.1) count route calls. A first load sends `/search`,
`/histogram`, `/fields` and `/catalog` together (5.6 "Presence loads for Selected and Common at once"), a fifth
with an entity term (`/histogram?split=matched_as`, 5.5a), more with Other fields batches and Live. Quick
refinements stack further, because an aborted browser request does not stop the server's source read. The page
would show `logs_busy` in normal use. Fix: say what one read is (one route call); set the bound to 12 per viewer;
when a viewer's newer call of the same route arrives, cancel that viewer's older in-flight call of it (supersede);
the Console aborts on a new run and drops any response whose run id is stale. Test: five refinements in one
second produce no 429 and paint only the last run.

**EVT-C07. The default columns do not fit at 1440 x 900.** The ten defaults declare
104 + 148 + 72 + 92 + 180 + 120 + 120 + 132 + 132 + 240 = 1,340 px (5.7). In `events-logs.png` the content area
runs from x = 264 to 1,416 with the navigation expanded (1,152 px); less the 264 px field sidebar and the panel
inset that leaves about 830 px, and about 1,110 px with the sidebar hidden. The Message column is off screen by
default in every layout, the friction `events.md` recorded for chat's table. Fix: defaults Time, Source, Level,
Rule, Host, Message (about 860 px); Role as the bell glyph inside the Level cell; User, Source IP and Destination
offered on the Columns menu (EVT-C08); a 1440 screenshot check that Message is visible without scrolling.

**EVT-C08. No column chooser, although the product has one.** Critique 4.3 EVT item 1 asks for "a column chooser".
The spec offers only "Add as column" and "Remove column", no reorder and no reset, and leaves persistence to "the
per-user column preference" without naming it. `DataTable` already has `columnState` with the keyboard
`<ColumnsMenu>` (checklist and move controls, `webui/src/soc/components/DataTable.tsx:26-30`, `:272-278`) and
per-user table state (`usePrefs().tableColumns`, `webui/src/soc/prefs.tsx:111-113`,
`PUT /api/prefs/user/tables/{table_id}`, `backend/app/api/routes_prefs.py:448`), used by Cases and Sources. Fix:
use them with table id `logs.events`; field columns `field:<path>` join the same state; "Reset columns"; the hash
`view` key only when a link is copied.

**EVT-C09. Calendar ranges cannot live in the URL.** UIF's `CALENDAR_PRESETS` are `now/d`, `now-1d/d`, `now/w`,
`now-1w/w`, `now/M` (`TimeRangePicker.tsx:127-133` on `r19/uif`); the router's `navTime` accepts only
`now(-\d{1,5}[mhdw])?` or an ISO shape (`router.tsx:144`). Choosing "Today" (5.1 enables `calendar`) cannot be
written to `from`, so Back and refresh lose it (5.10 "relative kept as typed"). Fix: extend `navTime` to
`^now(-\d{1,5}[smhdwM])?(\/[smhdwM])?$` or the ISO shape inside the 80 B budget (it is shared with the Audit page,
which then gains calendar ranges too), or write calendar ranges as absolute ISO and say so. Add the case to
`explorer-url.test.ts`.

**EVT-C10. Paging after a source fails on a later page is undefined.** A source that times out on page 2 keeps its
position (4.6); on page 3 it answers from that position, so rows newer than page 2's last row appear below it, out
of order. "Try again" on one chip (5.3) has no merge rule once rows are shown. Fix: a source that fails on a page
after the first leaves the paging (chip "Left out after row 200", status line "Rows from {source} stop at row 200
because it did not answer."); "Try again" re-runs the whole search from page 1. Test both.

**EVT-C11. Live hides a gap.** With more than 200 new events between polls, the newest 200 are prepended and the
events between them and the held rows are never shown, while the list reads as continuous (5.9 only adds a rate
line). At event volume (the operator's "Now events too") this is the normal case. Fix: insert a gap row "{n}
events between these rows are not shown." with "Show them" (opens the gap's window as a new search); test.

**EVT-C12. Refinements are not specified to be smooth.** "Rows, chart and fields each have their own skeleton and
land independently" (5.13) reads as skeletons on every refinement, a flash and a layout shift each time, against
the operator's "excellent and smooth". Nothing says requests are aborted or stale answers dropped. Fix: skeletons
on the first load only; a refinement keeps the previous rows, chart and fields dimmed with `aria-busy` and the
loading bar; abort and run ids as in EVT-C06; add "cumulative layout shift at most 0.02 during a refinement" and
"no blank frame between two result sets" to 7.3 and 7.4.

**EVT-C13. The performance script would measure the Vite dev server.** 7.3 measures cold loads "on the seeded
Demo", which `scripts/run-demo.sh` serves with `npm run dev` (line 240). UIX measures on a production build
(`npm run build:app` then `vite preview`, `ui/SPEC.md:31`, `:573-574`). Also the scroll budget (p95 frame at most
25 ms, 7.4 item 3) is 40 frames a second, looser than the 60 frames a second D18 names. Fix: use UIX's recipe;
report network time (request start to rows painted) apart from chunk load; set the frame budget at 16.7 ms at the
95th percentile (or record why not) and say which variant ships when both plain and windowed rows pass. Also say
who owns the Logs page budget: UIX's smoothness script measures Logs too, and EVT replaces the page.

**EVT-C14. The Demo corpus as specified contradicts itself and the explorer's role story.**
1. "6 [an hour] otherwise ... weekends 6; at least one event in every 5-minute slot of the last 24 hours" (6) is
   impossible: six events cannot cover twelve slots an hour, so the pinned slot test fails as written.
2. The 37 Round 18 documents with a rule (`event.kind: alert`, measured above) stay in `logs-demo-ecs-YYYY.MM.DD`,
   so with the new feeds they read "Event" in the Role column beside 5 "Alert" detections. Screenshots would show a
   "C2 beacon (regular interval)" detection tagged Event.
3. The corpus is relative to the Demo start: once the Demo has run an hour, the default last hour of the Demo
   Elasticsearch source is empty again, the first-impression defect `events.md` section 4 recorded.

Fix: (1) one to three baseline events per 5-minute slot, or test 10-minute slots; (2) write the Round 18
rule-bearing documents to `logs-demo-ecs-alerts-YYYY.MM.DD` with ids and content unchanged (backend pins check
only the `logs-demo-ecs-` prefix; the Console fixtures that name `logs-demo-ecs-2026.12.07` are literals, not
computed); (3) either open Logs in Demo on "Last 24 hours" and say so in the `DemoNotice`, or generate the
baseline up to 12 hours past the start and bound every Demo Elasticsearch read at `now`, including
`last_event_millis` in `activity_snapshot`. Also the effective data view becomes
`logs-demo-ecs-alerts-*,logs-demo-ecs-*` once feeds exist (`_effective_prefs`, `elastic.py:573-594`); state it,
since renderings and SRC's Demo report show it.

**EVT-C15. Deleting two files breaks other packages.** SRC's Events tab "row opens the Round 18 `LogEventSheet`
(lazy)" (`sources/SPEC.md:620-621`); EVT deletes `LogEventSheet.tsx`, so INT inherits a broken import.
`webui/src/soc/components/__tests__/AskAiChip.hosts.test.tsx:47` and `RuleLink.hosts.test.tsx:62` import
`UnifiedLogsBody` from the file EVT deletes; the spec's deletion list ("and their tests") does not name them, and
`RuleLink` belongs to UIX. `LIVE_TAIL_FIXED_WINDOW_REASON`, which 5.9 reuses, lives in the deleted file
(`UnifiedLogsSheet.tsx:391`). Fix: keep `components/logs/LogEventSheet.tsx` as a two-line re-export of
`EventSheet` (default and named) until INT swaps SRC's tab, and let INT delete it; name both host tests in 7.2 as
EVT rewrites (rendering through `EventTable`); move the constant to `explorer/live-tail.ts`.

**EVT-C16. Case Evidence loses behaviour, and nobody shows "N of M retained".** 5.12 describes only the new table,
the sheet and two links. Today's `CaseEvents.tsx` also has the finding filter `filterEventIds` ("Cites N
events"), the three unavailable reasons, "Load more events", the NDJSON download, the missing-cited sentence and
the `sources:read` gate (`CaseEvents.tsx:1-60`, `:253-256`, `:421-427`). EVR adds `CaseEventsPage.member_total`
and the sentence "The case keeps its newest {n} of {m} events." but must not touch `CaseEvents.tsx`
(`events-routing/SPEC.md:473`, `:483`, `:685`), so the critique 2.3 requirement falls between the two packages.
Fix: state that every existing CaseEvents behaviour stays; show EVR's `memberRetentionText(expected,
member_total)` above the table when the field is present (absent: nothing); "Open in Logs" ORs the case's sources
(`(@source:"a" OR @source:"b") AND @rule:"r"`). Test each.

**EVT-C17. The shared sheet's keys collide with Case Manager.** 5.11 binds `[`, `]`, `f`, `F`, `c` "sheet open" and
`/` on the page, and the same `EventSheet` opens in case Evidence. Case Manager handles `/`, `[`, `j` and `k` on
`document`, lets the case's own side sheets through, and handles `/` before its `defaultPrevented` check
(`webui/src/soc/pages/CaseManager.tsx:2271-2308`). With the sheet open in a case, `[` folds the queue and `/` jumps
to the queue search. Fix: the sheet handles its keys on its own element, only with focus inside, with
`preventDefault` and `stopPropagation`; `[` and `]` only when the host passes `onPrev` and `onNext`; `/` and
`Shift+L` only on the Logs page. A Vitest inside Case Manager.

**EVT-C18. Values that hold a colon need quotes and nothing says so.** WORD excludes `:` (4.2), so
`@ip:2001:db8::1`, a MAC address, `url.full:http://...`, `process.executable:C:\...` and a time `09:30` parse as a
field and a stray colon, with a generic error. IPv6 and Windows paths are routine in event logs, and the spec's own
examples teach unquoted addresses. Fix: in value position (after `field:` or `@kind:`), let a WORD run through `:`
until whitespace or a bracket; or add an issue `quote_value` "Put a value that holds a colon in quotes, for example
@ip:"2001:db8::1"." with a "Quote it" quick fix, and one cheat sheet line.

**EVT-C19. Field statistics run the expensive aggregation before deciding to sample.** 4.7: the first request holds
presence, `terms` and `cardinality`; only "when the total exceeds 1,000,000 ... a second request wraps" them in
`random_sampler`. On a large window the exact top values already ran, which is what sampling was meant to avoid.
Also `random_sampler` needs Elasticsearch 8.2 or later and a 400 is not handled. Fix: first request presence and
total only; top values and distinct counts in a second request, sampled or exact by that total; on a 400 for the
sampler, fall back to the exact request with the deadline and `basis: "partial"` when cut.

**EVT-C20. Nothing checks the compiled bodies against a real cluster.** The fake answers `match_phrase` and
`multi_match` as substrings, maps every Demo string as keyword, has no `random_sampler`, no
`sum_other_doc_count`, no `search.allow_expensive_queries`, no `max_clause_count`, and ignores `_index` in
`filters`. The parity test (7.1) therefore never exercises text semantics. Round 18 shipped
`scripts/probe_entity_fields.py` for the same reason. Fix: `scripts/probe_log_explore.py` (read-only key,
operator-run): for a named source, compile and send a fixed set of searches, the three histogram splits and a
fields read (with the sampler), and print status, timings and any refused clause; golden-body tests for each
real-only feature; a source that refuses a pattern (`allow_expensive_queries` false) gets the warning "This
source does not allow patterns." instead of "Could not be read".

**EVT-C21. One build pass with no cut line.** Part 2 is about 25 new Console files, six rewritten test files, three
other surfaces, deletions, a measurement script, the Help Center page and 20 screenshots. If the pass runs short a
builder has no order to cut in. Fix: a must-ship core (`EventTable`, `EventSheet`, the three surfaces, the explorer
with the query bar without autocomplete, status line, paging, URL state, chart with click to zoom) and then, in
order: field sidebar, surrounding events, brush, entity band, autocomplete, Live, keyboard, phone list; each tier
cut becomes a named known limitation.

### Minors

**EVT-C22. Deviations that need the orchestrator's word.** (a) No point in time (section 2) against critique 4.3
"search_after and PIT"; the reasoning holds and is recorded, but it is a decision. (b) D19 says one row "per viewer
per 10 minutes"; 4.9 writes one per distinct query and source set (more rows, better evidence). (c) D25 says
"existing Demo pins unchanged"; 6 re-pins one Round 18 assertion. (d) Critique 4.3 says "at most about 80 rendered
rows"; D18 allows 2,000 with conditional windowing. Record each as accepted, or change.

**EVT-C23. Boundary paging on `date_nanos`.** Reading `time <= b_ts` in milliseconds on a `date_nanos` field drops
events later inside the boundary millisecond that the previous page did not show. Fix: read `lt b_ts + 1` (and the
mirror for `asc`); the key exclusion already prevents duplicates.

**EVT-C24. Undefined or unreachable details.** `normalised` is used for the audit key, the cursor `qh` and the URL
but never defined (whitespace, operator case, adjacency, phrase escaping): define it and test it. `q` has
`max_length=2_000` in the request models (4.8), so a longer query is a Pydantic 422 and the `too_long` issue is
unreachable over HTTP: raise the model limit to 8,192 and let the grammar answer. The cursor limit is 16,384
characters in the request model while keys "enter the cursor until it would pass 16,384 characters" before base64
and the signature: bound the encoded cursor at 16,000. The cursor key `x` is never defined. A 30-minute cursor TTL
makes Load more fail after a break: use the session lifetime or re-run silently. `now` inside `q`
(`@timestamp > now-5m`) is re-resolved on every page while the window is not: carry `now_ms` in the cursor.

**EVT-C25. Missing copy and codes.** A value list or name that matches no source (`@source:"nope"`, `@feed:x`)
silently skips every source: add `unknown_source` and `unknown_feed`. Patterns and ranges on virtual fields have no
issue code. Per-source warnings need one line per field ("event.outcom is not in 3 of 6 sources: A, B, C.") rather
than one per source under the bar. The `skipped` reasons, the role tooltip for a source with no feeds ("This source
has no feeds, so its records read as events."), Load more failure, a Live poll failure, cursor expiry (with a
"Search again" button), catalog failure (autocomplete), a value too long to filter, `429` with `Retry-After`, and
malformed `/context` parameters (reuse `log_event_bad_source`, `log_event_bad_id`, `log_event_bad_index`) have no
words. The source chip count is unspecified (rows returned or the source's total); show the total with an
Explain, since it is a computed figure.

**EVT-C26. Role is index based.** `@role`, `@feed` and the row's role come from feed patterns matched against the
concrete index. Data stream backing indices (`.ds-...`, no handling anywhere in `backend/app`) and aliased alert
indices never match a pattern written for the stream or alias, and a feed's operator `query` (Wave 6) is ignored.
Add both to the known limitations.

**EVT-C27. Clause explosion.** A 100-value list of an entity kind compiles to up to 1,600 clauses (16 fields each,
`MAX_ENTITY_FIELDS`), over OpenSearch's default `max_clause_count` of 1,024. Cap the compiled clause count (1,000)
with an issue `too_complex`.

**EVT-C28. Audit catalog edit collides with EVR.** EVT and EVR both add a sentence to the one-line `$comment` of
`event_categories.json` (`events-routing/SPEC.md:393`); SRC leaves it to INT (`sources/SPEC.md:535`). Leave the
sentence to INT. `logs.event_viewed` is the last entry of its list, so state the exact neighbour to avoid a
same-line insert with another package.

**EVT-C29. Surfaces and layout.** Source Browse is an inspector whose rows open another inspector over it: say
whether the event replaces the Browse body (as Surrounding events does) or stacks. With the field sidebar open at
1440 px, the non-modal 560 px sheet covers most of the table: hide the sidebar while the sheet is open, or pad the
table. Keep the Logs header's "Back to the answer" (answer origin, `UnifiedLogs.tsx`), which 5.1 does not mention.
Add `?` to list the keys, as Case Manager does. "Common fields" are ECS names, empty on a Wazuh or custom-mapped
source: add each source's mapped ip, user, host, rule and message fields.

**EVT-C30. Smaller gaps.** `/values` takes the top 50 by count and then filters by prefix, so a rare matching value
is never offered: add a `prefix` filter on the keyword path to the values read. A source with unknown capabilities
should count as "may have the field" (a warning, not `unknown_field`). Keyword `term` is case sensitive
(`user.name:Alice` misses `alice`); note it in the cheat sheet and consider `case_insensitive` (supported since
Elasticsearch 7.10 and by the fake) later. The Demo health row keeps `alerts_total: 0` while the corpus holds
detections. Propose `EventTable`, `EventSheet` and `LogLevelBadge` for UIF's catalog and `ui-standard.md` in the
report.

---

## 3. Against the operator's words

The operator: "the logs will soon be a part of it, event logs ... Now events too. UI UX really needs to be
excellent and smooth okay." The spec answers the volume half well (bounded reads, honest totals, sampling, a
deterministic corpus) and leaves the "smooth" half under-specified (EVT-C06, C07, C11, C12, C13). Once C01 to C21
are fixed, a demanding SOC lead would still miss, in order of how often they would reach for it:

1. **Saved and recent searches** (E10 is stretch). A per-viewer "Recent searches" list in the query bar is cheap
   and needs no server change; saved searches reuse `/api/views` with `scope: "logs"`.
2. **Export of the shown rows** (E15 is stretch). CSV is table stakes for a hand-off.
3. **Act on what you found**: "Add to case" or "Open a case" from selected events (E9 is stretch). Without it the
   explorer is a dead end for the spray storyline the Demo itself seeds.
4. **Split the chart by any field** (top 5 values plus Other), not only Level, Role and Source.
5. **Highlight matches** of the query's values in rows and in the sheet.
6. **Related cases in the entity band** (deferred to chat).
7. **Per-source match totals** on the source chips and **sort by another column**.

None of these needs to block Round 19; items 1 and 2 are the cheapest wins if the pass has room.

---

## 4. The 12 non-negotiables

| # | Assessment |
|---|---|
| 1 | Held: every read on `open_pull_connector` / `es_client_for_source`, `_field_caps` on the read-only client, a test that the management mock is untouched. |
| 2 | **Gap**: EVT-C02 (D19 bypass). |
| 3 | Held: nothing creates or decides; `decide()`, `risk.py`, `signatures.py` untouched. |
| 4 | Held: no cursor, poller or case change; the corpus is never polled. |
| 5 | Held: chat changes one lazy import (compatible props: `eventRef`, `onOpenChange`). |
| 6, 7, 8 | Held: no model call, nothing to a model (`browse_row` copies named keys only, `agents/chat_tools/logs.py:648-680`), no enrichment. |
| 9 | **Gap**: EVT-C03 (values into query text). Rendering as text and bound JSON values are otherwise specified well. |
| 10 | Held: no setting; bounds as module constants. |
| 11 | Held, with EVT-C10 for later-page failures. |
| 12 | Held: no index, table, KV namespace or dependency. |

## 5. Merge and entry chunk

- `router.tsx` is edited by EVT (`logs`), EVR (`case_manager`, two lines) and SRC (`sources`, `VIEW_KEYS`):
  separate object entries, clean if each stays inside its own entry. UIF lowered the stamped entry to 317,879 B
  (commit `5a8117cc`), so EVT's 80 B, UIX's 150 B and EVR's and SRC's router lines fit; INT should still measure
  once after all three.
- `models.py`: EVR edits `CaseEventsPage` (about lines 2718 to 2740) and EVT inserts after line 2762; separate
  hunks, clean.
- Conflicts to resolve by the fixes: EVT-C15 (deleted files used by SRC and by host tests), EVT-C16 (Case Evidence
  between EVT and EVR), EVT-C28 (`$comment`), EVT-C14 (SRC's Demo report reads EVT's feeds).

## 6. Journal entry (for the orchestrator to append)

### 2026-12-13 00:30Z, Round 19 EVT critic: critique of the events experience specification
- Context: independent adversarial critique of `docs/research/2026-12-round19/events/SPEC.md` against the code,
  DECISIONS, the binding critique sections and the other Round 19 specs.
- Did: wrote `docs/research/2026-12-round19/events/SPEC-CRITIQUE.md`: 3 blockers (the Role split reads zero on the
  fake because its `filters` aggregation ignores `_index`, verified; `logs.searched` bypassed by `since`, fields,
  values and histogram reads; no safe serialiser from log values to query text, with backslashes dropped from
  phrases), 18 majors (multi-type families, click composition, a per-viewer bound the page trips, default columns
  1,340 px against about 830 px, no column chooser despite `ColumnsMenu`, calendar ranges the router rejects,
  later-page failures, Live gaps, refinement smoothness, dev-server measurement, Demo corpus contradictions,
  deletions that break SRC and host tests, Case Evidence regressions and the retention line, key collisions in
  Case Manager, colon values, sampling order, no real-cluster probe, no cut line) and 9 minors.
- Tests: none run beyond direct probes of `InMemoryESClient` (filters by `_index` 0 and 0, query by `_index` 5) and
  `DemoElasticSource` (201 documents, 37 with a rule).
- Status: done.
- Next: the EVT spec writer folds C01 to C21 into the spec before the build; the orchestrator decides the four
  deviations in C22 and routes C01 (fake) and C15, C16, C28 (cross-package) to SRC, EVR and INT.
