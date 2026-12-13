# Round 19 SRC: sources, the source page and a Test connection that tests everything

Package SRC of Round 19, folding into the untagged 0.2.1 candidate (update id `0.2.1.2026-12-r19`). Binding inputs: the orchestrator's DECISIONS
(house rules, D9 to D12, D26), the sources discovery report, the completeness critique (sections 1 to 3 binding, 4.3 SRC acceptance) and this
spec's independent critique (`SPEC-CRITIQUE.md`, 39 findings, resolved in section 12). Code claims were re-read on `claude/round19` at
`c8cf92ca`, UIF primitives on `r19/uif` at `3aa7581b`. "Verified" means read in code or reproduced; "decided here" means this spec chooses it and
the builder needs no further decision. British spelling and sentence case in all copy; no em or en dashes anywhere.

## 1. Goal and the operator's words

The operator asked (2026-12-12): "in source option it should be very detailed, the UI UX needs to be smoother, better data and insights to be provided
and test connection needs to be better pls, it should test everything and also show exactly what it sees with options". And: "the logs will soon be a
part of it, event logs ... UI UX really needs to be excellent and smooth okay."

This package delivers: (1) the correctness and safety fixes S1 to S22 (2.2), first of all that a key only ever goes to the address it was saved for;
(2) a stepped, audited, read-only Test of 21 checks (C1 to C18, C21, C22 Reporting hosts, C23 Datasets) for Elasticsearch, run as five check groups
(D10), each check with a status, an evidence sentence, structured evidence, a remediation, the exact requests, a duration and fixes, every check
re-runnable, the report copyable as Markdown and the last one kept per source (D11); OpenSearch and the Wazuh indexer get an honest "this backend
cannot read it yet"; (3) honest tests for the 16 push receivers, a parse preview that never ingests, and their field mapping kept; (4) D9 on one
atomic save; (5) a source page `#/sources?sourceId=<id>&tab=<tab>` with Overview, Feeds, Fields, Events, Test, Configuration and History; (6) a
stepped Add source flow, shared with the setup wizard, that can save a source its test cannot reach yet; (7) a populated Demo source page and test
report. Nothing here calls a model, changes a case or touches `decide()`, `engine/risk.py` or `engine/signatures.py`.

## 2. What exists (verified)

### 2.1 Facts the spec builds on

| Fact | Where |
|---|---|
| `POST /api/connectors/test` (`sources:manage`, body `{source_id, source_type, config, secrets}`) is not audited, answers push types `ok: false`, and merges saved config, draft config, the saved secrets **whatever the draft's URL**, then draft secrets | `backend/app/api/routes.py:880-958` |
| `es_client_for_source` returns the shared client when the merged config has no `es_url`, `es_api_key`, `es_verify_certs` or `es_ca_cert`, and when `RealESClient(...)` raises; it builds `RealESClient(secrets.model_copy(update=overrides))`, so a source with its own URL and no key sends the deployment's `es_api_key` there | `backend/app/state.py:3352-3367`, `:4749-4762`; `es/client.py:79` |
| `test_connection` reads one `poll_query` page (`track_total_hits: false`; the fake answers a total anyway) then `ping()`, which uses `self._mgmt or self._ro`; ok on any 200; prints `n = 0` | `connectors/elastic.py:2305-2349`; `es/querybuilder.py:107-114`; `es/fake.py:540-547`; `client.py:109-117` |
| `es_ca_cert` goes to the driver as `ca_certs`: a pasted PEM raises "ca_certs parameter is not a path", and any TLS option on an http URL raises "TLS options require scheme to be https" (both reproduced) | `client.py:68-74`; `elastic_transport/_models.py:327` |
| elasticsearch 8.12.1 raises `UnsupportedProductError` on a 2xx answer without `X-Elastic-Product: Elasticsearch` and always sends the `compatible-with=8` media type; `RealESClient` authenticates only with `api_key=`; the OpenSearch manifest asks for `user:password` | `elasticsearch/_async/client/_base.py:267-337`; `client.py:79-82`; `connectors/opensearch.py:81-92` |
| The read-only client exposes `search_logs`, `field_caps_logs`, `open_log_pit`, `close_log_pit`, `log_identity` | `client.py:128-170`; `es/base.py:48-77` |
| `_drain_pages` serves the frontier and the late-arrival read; its offset fallback logs a failure at any page, `from=0` included, and returns `(hits, True)`; the frontier truncation flag is discarded | `elastic.py:1125-1278` |
| A feed read that raises is a feed failure with its cursor untouched and the tick `ok=False`; an un-fed source's cursor key is `primary` (the primary) or `{id}:primary` | `engine/poller.py:497-517`, `:831-838`; `engine/source_health.py:44-49` |
| `record_tick` keeps the raw `str(exc)`; only the audit row is redacted (`redact_text`); the health row serves the raw text | `poller.py:400-403`, `:430-435`; `source_health.py:161`; `audit/changes.py:235` |
| Console status order: disabled, `last_poll_ok === false` or `healthy === false` Error, silent, static Ready, Active; health rows carry `kind`, `can_browse`, `last_poll_*`, `last_event_millis`, `events_per_min`, `silent`; coverage "Alerts triaged" counts cases created | `webui/src/soc/pages/Sources.tsx:199-219`, `:1440`; `source_health.py:76-167`; `routes.py:1719-1770` |
| Per-source secret values live in the in-memory tier while their names persist in `configured_secrets` (after a restart the names stay, the values are gone); the Console saves in two requests, upsert then secrets; `SourceUpsert` has no secrets and no revision; `SourceInstance.updated_at` exists | `routes.py:813-848`, `:1192-1259`; `webui/src/lib/api.ts:1161-1170`; `config.py:3486` |
| `DELETE /api/sources/{id}` clears the whole noise-counter and baseline documents | `routes.py:1185-1186` |
| `TestResultCallout` maps every `ok: false` to "Connection failed"; stale Events copy; doubled secret sentence; sample suggestions apply six keys (`time_field`, `rule_name_field` dropped) and demand a saved source though `analyze-sample` does not | `SourceEditor.tsx:1300-1340`, `:110-115`, `:650-652`, `:1508-1536`; `routes.py:1273-1297` |
| Mapping precedence `field_mappings_extra[k]` over `config[k]` over global, for pull and push; receiver manifests have no mapping fields, so the Advanced accordion (shown for every connector) is the push sources' only mapping editor; the Demo push sources use `field_mappings_extra` | `elastic.py:546-571`; `connectors/receivers/common.py:36-74`; `SourceEditor.tsx:1252-1300`, `:1840-1977`; `engine/demo_sources.py:699-790` |
| `_field_caps` parse to `FieldCap(types, searchable, aggregatable)` with `family`; ECS role fields per entity kind; `field_presence` counts up to 20 fields | `connectors/entity_fields.py:144-171`, `:397-459`; `elastic.py:857-930` |
| Fake: field caps from documents or types pinned per concrete index, other strings `keyword` (never `date`); PIT tokens; integer `track_total_hits`; aggregations `terms` (no sub-aggregations, no `_index`), `cardinality`, `value_count`, `date_histogram`, `composite`, `filters` (with sub-aggregations), `min`, `max`; no security, resolve or settings answers | `fake.py:118-230`, `:507-618`, `:977-1056` |
| Webhook and HEC `handle_request` verify auth then parse without emitting; `_run_receiver` treats a return from `start()` as a stop and restarts with backoff 1 s to 60 s; `SyslogReceiver.start` binds and returns at once | `receivers/webhook.py:173-195`; `state.py:3687-3783`; `receivers/syslog.py:135-156` |
| Noise counters keep per-source hourly `ingested` bands for 90 days in one KV document, keyed by UTC epoch hours; poll ticks write one `poll` audit row with `source_id`; `GET /api/audit` filters `action` and `source_id`; case aggregates filter by `source` (no `origin_role` group) | `stores/noise_counters.py:17-24`, `:422-527`; `poller.py:806-821`; `api/routes_audit.py:448-500`; `engine/case_aggregate.py:156-200` |
| The Demo Elasticsearch source `state._demo.elastic` (`.client` in memory, `.connector`, data view `logs-demo-ecs-*`) is un-fed (`feeds() == []`, reproduced) and never polled; the Demo stack has its own KV; Demo push sources keep a bounded recent ring | `engine/demo_elastic.py:263-300`; `engine/demo_runtime.py:239`, `:356-362`; `demo_sources.py:685` |
| The router reads `#/<page>?key=value` per `DEEP_LINK_KEYS` and ships in the entry chunk; `VIEW_KEYS` only makes a view change replace history; Login and Wizard are eager; the wizard lazy-loads `SourceEditor`; `useDirtyDraft` and `useUnsavedChanges` guard drafts | `webui/src/soc/router.tsx:130-199`, `:415-430`; `App.tsx:31-35`; `pages/Wizard.tsx:58-95`; `hooks/useDirtyDraft.ts` |
| UIF: `SideSheet kind` with `SideSheetContent width` (`record` 560, `wide` 736, `xl` 896 px); `DemoNotice` prints "Demo mode:" before its children; `@/lib/time` (`formatEventTime`, `formatRelative`, `startOfDay(value, zone)`); `ListRows`, `Panel` | `r19/uif`: `ui/side-sheet.tsx`, `ui/sheet.tsx:62-72`, `soc/components/DemoNotice.tsx`, `lib/time.ts` |
| Audit catalog: prefix `source` is Configuration and data, entries `source.created` to `source.secrets_updated`; coalesced read rows: `ViewRecorder`; reset tiers clear KV namespaces by tag, factory purges KV | `audit/event_categories.json:76`, `:123-126`; `soc/components/audit/events.ts:172-175`; `routes_log_event.py:58-105`; `engine/reset.py:286-330`, `:589-700` |

### 2.2 Defects this package fixes

S1 to S10 are sources.md defects 1 to 10, S11 to S13 critique 2.2's, S14 to S16 found by this spec, S17 to S22 by its critique.

| Id | Defect | Fix |
|---|---|---|
| S1 | A first-page poll failure is swallowed; a broken source reads Active | 4.1 |
| S2 | Test with a blank URL tests the shared deployment client | 4.1 |
| S3 | A per-source client that cannot be built silently becomes the shared client (poller, browse and test) | 4.1 |
| S4 | Zero matching events is a pass | C6, C8 |
| S5 | The test count is 0 on a real cluster | 4.1, C6 |
| S6 | "logs are ingesting successfully" is printed with 0 events | 4.1 |
| S7 | "Full access" and `cluster_monitor` come from the management key | 4.1, C5 |
| S8 | Push receivers always show a red "Connection failed" | 4.5 |
| S9 | A missing key reads as "network/TLS" and names `ES_API_KEY` | 4.3, C3 |
| S10 | No identity or privilege check (#1) | C3, C4, 4.6 |
| S11 | No source page, no per-source data | 4.11, 5.2 |
| S12 | 3,400 px editor dialog; duplicate mappings with a hidden winner; dropped suggestions; doubled help; stale Events copy; feeds and poll controls on push receivers; no ingest URL | 5.5 |
| S13 | Test unusable in Demo mode; the route tests the shared client for `demo-elastic` | 6 |
| S14 | The syslog listener is closed right after it binds (the supervisor stops and rebinds it with backoff up to 60 s; reproduced) | 4.5 |
| S15 | Connection tests are not audited | 4.10 |
| S16 | A pasted PEM CA breaks the per-source client, which then polls the shared cluster (S3) | 4.1 |
| S17 | A saved key, or the deployment's read key, is sent to any URL a draft names, and a saved source with its own URL and no key sends the deployment key there: anyone with `sources:manage` can read a write-only secret | 4.1 |
| S18 | The raw poll error, which can hold `user:password@` or a header, is served to every `sources:read` viewer | 4.11 |
| S19 | Deleting one source wipes every source's volume history | 4.7 |
| S20 | A key lost at restart reads "not saved" and silently becomes the deployment key | 4.1 |
| S21 | An http URL with a CA certificate cannot build a client | 4.1 |
| S22 | OpenSearch and the Wazuh indexer cannot be read through the bundled driver, and it reads as a key or network failure | 4.3 |

## 3. User flows

- **F1 Add a pull source.** Sources, Add source: Choose a connector, Connect, Test (runs by itself), Choose data, Map fields, Review and save. A
  failure other than D9 offers "Save without a passing test" (saved turned off). After save the page opens on Overview and a stored test runs.
- **F2 Add a push source.** Choose, Configure, Field mapping (optional), Review and save (the address is shown), then Check delivery: the receiver
  checks, Send a test event, Listen for the next event, and a parse preview of a pasted payload with "Use these mappings".
- **F3 Read a source.** A source name opens its page, Overview first. Every figure has an Explain.
- **F4 Test a saved source.** Test now or the Test tab: five groups land one by one; a failed check scrolls into view and opens; Run again,
  re-run one check, change options (each re-runs only what it affects), Copy report.
- **F5 Fix from a check.** A fix ("Use 'event.created' as the time field") opens Configuration with the change applied and unsaved, or changes the
  draft in the Add flow.
- **F6 Change a source.** Configuration: page sections with a sticky bar Discard changes, Test changes, Save; one atomic save; a key with too much
  access is refused (D9); a change someone else saved first answers 409.
- **F7 Setup wizard.** The Data sources step embeds the same flow; "Skip for now" stays. **F8 Demo.** The Demo Elasticsearch source opens a
  populated page and a real test report over the in-memory client.

## 4. Backend contracts

### 4.1 Connections and correctness fixes

**Connection resolution (S2, S3, S17, S20, S21; decided here).** New pure module `backend/app/es/source_connection.py`:
`resolve_source_connection(*, deployment, config, draft_secrets, saved, saved_secrets, use_deployment) -> SourceConnection` with `kind` (`demo`,
`deployment`, `own`), `overrides` (for `Secrets.model_copy`), `endpoint` (`scheme://host:port`), `key_origin` (`draft`, `saved`, `deployment`,
`none`), `tls_ignored`, and `problem: (kind, sentence) | None`. `endpoint_of(url)` lower-cases the host, drops userinfo and defaults the port to
443 or 80; a blank URL's endpoint is the deployment's `secrets.es_url`. The effective config is the saved config overlaid by the draft. One table,
used by the test (`source_test.client_for`), the poller and browse (`state.es_client_for_source`), the legacy route and `key_posture`:

| # | Effective connection | Client |
|---|---|---|
| 0 | `demo-elastic` while Demo mode is on | the Demo in-memory client (section 6) |
| 1 | a name in the saved `configured_secrets` has no value in the secret tier, endpoint unchanged | none: `credential_lost` (never the deployment key instead) |
| 2 | URL blank, no key or TLS setting of its own: a saved source with a stored blank URL, or a draft with `options.use_deployment` | the shared client's read side (`deployment`); C1 info |
| 3 | URL blank, a draft without `use_deployment` | none: C1 fails "No <URL label> is set." with no network call |
| 4 | URL blank with its own key or TLS settings | the deployment URL with the source's key (else the deployment key: the same address) and TLS settings |
| 5 | URL set | a new client with the source's own key; the deployment key only when `endpoint_of(url) == endpoint_of(secrets.es_url)`; else `credential_missing` |

Saved secrets merge into a draft only when the draft's endpoint equals the saved one. A draft that changes scheme, host or port and carries no key
gets C3 fail and stop: "Enter the <key label> for this address. A saved key is never sent to a new address." No request carries a key then. Every
non-deployment client gets `es_mgmt_api_key=None`. For an `http` URL, `es_ca_cert` and `es_verify_certs` are dropped (`tls_ignored` when a CA was
set; C1 warns). `state.es_client_for_source` (narrow edit) calls the resolver for the saved source: `deployment` returns `(self.es, False)` as
today; a problem or a build error returns `(UnbuildableLogClient(kind, sentence), True)` (new in `es/client.py`: it implements `BaseESClient`,
every method raises `SourceConnectionError(kind, sentence)`, a `RuntimeError` subclass the classifier reads, `ping()` is false, `close()` does
nothing). The poller then records Error; browse, chat log tools, rule summary and case events answer `source_unavailable`.

**S16** For an https URL whose `es_ca_cert` contains `-----BEGIN CERTIFICATE-----`, `RealESClient` builds `ssl.create_default_context(cadata=)`;
when `es_verify_certs` is false it sets `check_hostname = False` before `verify_mode = CERT_NONE` (the other order raises); it passes
`ssl_context=` alone. A PEM that does not load raises `ValueError("The CA certificate could not be loaded: <reason>")`. A path is passed as today.

**S1** `_drain_pages(..., raise_on_first_page: bool = False)`, `True` only for the frontier read in `_collect_poll_hits`: a failure of the offset
fallback at `frm == 0` (PIT already failed) then propagates, the feed failure is recorded, the cursor is not advanced and the source reads Error.
After progress the truncation stays (the audit #6 intent); the late-arrival read keeps `late_complete=False`. `ElasticConnector.
last_poll_window_truncated: bool | None` (EVR's request) is set from the frontier's truncation flag after every read.

**Legacy route (S5, S6, S7, S9, S15).** `POST /api/connectors/test` and `test_connection` stay (OpenAPI deprecated, response shape unchanged)
with: the resolver (a blank URL fails, no build fallback); `track_total_hits: 10000`; "Read access verified: N events readable in '<pattern>'."
("at least 10,000" above the bound) or "Read access verified, but '<pattern>' holds no events." (still `ok: true`); `cluster_monitor` from
`info_logs()`, never `ping()`; the classifier (4.3); one `source.tested` row with group `legacy` before the answer, the empty-body branch included.

**Upgrade notes for the records**: a saved source with its own URL that relied on the deployment key reads Error with the rule 5 sentence until it
gets a key; a source whose settings could not be used was silently reading the deployment's cluster and now reads Error with the reason.

### 4.2 Read-only client methods (`es/base.py`, `es/client.py`, `es/fake.py`)

Every method runs on `_ro` only (#1); the base default returns `None`, which a check reports as `skipped` "This client cannot run this check."

| Method | Real call (elasticsearch-py 8.12) | Privilege |
|---|---|---|
| `info_logs() -> dict` | `_ro.info()` | cluster `monitor` |
| `authenticate_logs() -> dict` | `_ro.security.authenticate()` | authenticated |
| `authinfo_logs() -> dict` | `_ro.perform_request("GET", "/_plugins/_security/authinfo")` | authenticated (OpenSearch) |
| `has_privileges_logs(cluster, index) -> dict` | `_ro.security.has_privileges(cluster=..., index=...)` | own privileges |
| `resolve_index_logs(pattern) -> dict` | `_ro.indices.resolve_index(name=pattern, expand_wildcards="all")` | `view_index_metadata` |
| `index_settings_logs(pattern, names) -> dict` | `_ro.indices.get_settings(index=pattern, name=",".join(names), include_defaults=True, ignore_unavailable=True, allow_no_indices=True)` | `view_index_metadata` |
| `field_caps_logs(index, fields=None, include_unmapped=False)` | as today plus `include_unmapped` | `read` |

`InMemoryESClient` gains plain attributes whose defaults keep every existing test unchanged: `log_flavour = "elasticsearch"` (`"opensearch"`:
`authenticate_logs` raises a 404-status error, `authinfo_logs` answers); `log_security_identity` default `{"username": "agentic-soc-reader",
"roles": [], "authentication_type": "api_key", "api_key": {"id": "fake-key", "name": "agentic-soc-read"}, "authentication_realm": {"name":
"_es_api_key", "type": "_es_api_key"}}` (OpenSearch form `{"user_name", "roles", "backend_roles"}`); `log_privileges` (`read` and
`view_index_metadata` true on any pattern, all else false, in the real `_has_privileges` shape); `log_unknown_privileges: set[str]` (naming one
answers 400 "unknown index privilege [x]" or "unknown cluster privilege [x]"); `log_cluster_monitor = False` (`info_logs` then raises a 403-status
error, else answers `{"cluster_name": "fake", "version": {"number": "8.19.12"}}`); `log_date_fields: set[str] = set()` (a listed path whose string
values parse as ISO-8601 reports `date`); `closed_log_indices`; `log_settings`; `log_errors: dict[str, Exception]` keyed by `info`,
`authenticate`, `authinfo`, `has_privileges`, `resolve`, `settings`, `field_caps`, `search`, `pit`; `FakeHTTPError(status_code, message)` for 400,
401, 403, 404, 406. `resolve_index_logs` answers `indices` (open, closed, `hidden` for a leading dot, `data_stream` for `.ds-`), `aliases`,
`data_streams` (`timestamp_field` `@timestamp`). `_aggregate` gains `terms` on `_index` and sub-aggregations inside `terms` buckets; a body's
`timeout` is accepted and ignored. `field_caps_logs(include_unmapped=True)` adds an `unmapped` type and per-type `indices` lists. EVT reads
aggregations only through `search_logs`, so its helper module keeps working. Every check has fake support.

### 4.3 The test engine (`backend/app/engine/source_test.py`, new)

- **Groups** (D10), in order: `connection` (C1, C2), `identity` (C3, C4, C5), `indices` (C11, C7, then C6, C12, C13), `data` (C8, C9, C10, C14, C15,
  C18, C22, C23), `preview` (C16, C17, C21); push sources one group `receiver` (4.5). One `POST /api/sources/test` per group; `check` re-runs one
  check alone, its prerequisites read again.
- **Feeds tested**: the enabled non-ignore feeds in order, at most `MAX_FEEDS` 5 ("Only the first 5 feeds were tested. Choose a feed in Options to
  test another."), or `options.feed_id`. An un-fed source is one synthetic feed: id `""`, pattern `data_view_pattern`, label "All data", role
  `legacy`, cursor key as `cursor_millis` derives it (`primary` for the primary, else `{id}:primary`).
- **Calls**. `indices`: C11, C7, then per feed one `resolve_index_logs` and one combined search (C6 and C13), and C12 (2): at most 14. `data`: one
  prerequisite `field_caps_logs(<patterns>, [tf, "event.ingested", <mapped host, rule, severity fields>])`, then per feed one profile search, one C9
  and one C18 search: at most 16. `preview`: the same prerequisite, one C16 count per feed and C17 (3): at most 9. Every search carries `"timeout":
  "3s"` and `"track_total_hits": false` unless stated; totals come from exact `filters` bucket counts.
- **Profile search** per feed (C8, C10, C14, C15, C22, C23): `{"size": 0, "track_total_hits": false, "timeout": "3s", "query": <feed query>,
  "aggs": {"newest": {"max": tf}, "oldest": {"min": tf}, "d7": {"filters": {"filters": {"d7": <tf in the last 7 days>}}, "aggs": {"hourly":
  {"date_histogram": {"field": tf, "fixed_interval": "1h", "min_doc_count": 0}}, "hosts": {"terms": {"field": <host field>, "size": 500}, "aggs":
  {"first": {"min": tf}, "last": {"max": tf}}}}}, "win": {"filters": {"filters": {"win": <tf in the window>}}, "aggs": {"kinds": terms
  event.kind 10, "rules": {"filters": <exists per rule field>}, "rule_card": {"cardinality": <rule field>}, "scope": {"filters": {"filters":
  {"pass": <scope filters>}}}, "dataset", "module", "category", "product": terms 10 on event.dataset, event.module, event.category,
  observer.product}}}}`; absolute time bounds in the form `poll_query` writes.
- **Deadlines** per group: `connection` 5 s, `identity` 4 s, `indices` 6 s, `data` 6 s, `preview` 4 s (a run at most 25 s); each call `min(4 s,
  remaining)` through `asyncio.wait_for`; DNS 2 s, TCP and TLS 3 s; at most 4 calls at once. A check still running at the deadline is `skipped`
  "Not run: the test's time limit was reached."
- **Dependencies** (decided here; a skipped check names its cause, never "The request failed."):

| When | Then |
|---|---|
| C1 or C2 fails | stop; later checks "Not run: fix the connection first." |
| C3 fails (401, no key, key lost, changed address, not Elasticsearch) or D9 positive evidence (C3, C4) | stop |
| C11 not permitted | C7, C12, C13 `not_permitted` "Field types are not visible to this key."; C6 runs |
| The time field is missing or not a date in every matched index (C7, or a prerequisite read) | C6 and C13 count without the window and time aggregations; C8, C9, C10, C14, C15, C16, C18, C22, C23 `skipped` "Not run: '<f>' is not a date in these indices. Fix the time field first."; C17 runs |
| C6 finds no index for a feed | that feed's entries in later checks read "Not run: no index matches '<p>'."; statuses come from the other feeds; no feed matches: stop |
| A prerequisite read fails | that group's checks `skipped` with the classified sentence |

- **Stop rules**: the group result carries `stop: true` and the Console calls no further group; `stop_reason` is one of "Fix the connection, then
  test again.", "Fix the key, then test again.", "This backend cannot read this server yet.", "This key has more access than Agentic SOC allows.
  Replace it, then test again.", "No index matches. Fix the patterns, then test again."
- **Run registry**: process-local, `run_id -> {actor, source_id, draft, config_hash, endpoint, groups: {group: [SourceTestCheckStored]}, calls}`,
  at most 64 runs, dropped 10 minutes after the last group. The report of a saved source tested without draft changes is stored when its last group
  (`preview`, or one with `stop`) completes, from every group the registry holds (`complete` only with all five). A re-run of one check on such a
  source merges into the stored report when `config_hash` matches (that check replaced, `counts` and `overall` recomputed, `last_rerun {check, at,
  actor}`). C21 reads the registry; an unknown run (restart) uses the current group's calls with `partial_run: true`.
- **Error classifier** `classify_error(exc_or_text, *, source_type) -> (kind, sentence)`, shared with the health rows; sentences never interpolate
  the raw error. `dns` "The host name could not be resolved."; `refused` "The server refused the connection."; `timeout` "The server did not answer
  in time."; `tls_untrusted` "The server's certificate is not trusted by this backend."; `tls_hostname` "The certificate does not name this host.";
  `tls_expired` "The server's certificate has expired."; `tls_other` "The TLS handshake failed."; `unauthorized` "The key was rejected (HTTP 401).";
  `forbidden` "The key may not read these indices (HTTP 403)."; `credential_missing` "No key is saved for this address."; `credential_lost` "Its key
  was lost when the backend restarted. Enter it again."; `not_elasticsearch` "The server answered, but this backend reads Elasticsearch only. It
  cannot read OpenSearch or the Wazuh indexer yet."; `address_reserved` "This address is link-local, the range cloud metadata services use, so it is
  not contacted."; `not_found` "The index or endpoint was not found (HTTP 404)."; `settings_unusable` "The connection settings cannot be used.";
  `other` "The request failed." Rules, first match wins: a `SourceConnectionError` gives its kind; `UnsupportedProductError`, or a 406 naming
  `compatible-with`, is `not_elasticsearch`, and so is a 401 for `opensearch` and `wazuh` (the driver sends an Elasticsearch API key header, so the
  401 says nothing about the credential); "is not configured" `credential_missing`; "ConnectionTimeout" or "timed out" `timeout`; "Name or service
  not known", "nodename nor servname" `dns`; "Connection refused" `refused`; "CERTIFICATE_VERIFY_FAILED" with "Hostname mismatch" `tls_hostname`,
  with "expired" `tls_expired`, else `tls_untrusted`; 401 or "AuthenticationException" `unauthorized`; 403, "AuthorizationException" or
  "security_exception" `forbidden`; 404 `not_found`; "cannot be used" `settings_unusable`.
- **Untrusted values** (#9): `quote(value)` removes every Unicode category C character and U+2028 and U+2029 (the router's `\p{C}` rule), cuts to
  120 characters and wraps the result in single quotes; index names, field names, values, identities and server messages enter fixed-template
  sentences only this way; the Console renders text only.
- **Statuses**: `pass`, `warn`, `fail`, `not_permitted`, `skipped`, `info`. Overall: `problems` (any fail), else `incomplete` (a group missing),
  else `warnings`, else `ready`.

### 4.4 The checks (Elasticsearch; OpenSearch and Wazuh stop at C3, S22)

`<p>` is a feed pattern, `<f>` a field, `N` a number with thousands separators. Labels come from the manifest: the URL label ("Elasticsearch URL",
"OpenSearch URL", "Wazuh indexer URL") and the key label ("API key (read-only)", "Credential (read-only)", "API key / token (read-only)"). For the
deployment's key (rules 2 and 4) a key remediation names the deployment setting: "Set TLSOC_ES_API_KEY in the deployment's .env file to a
read-only key and restart the backend."

| Check | Group | Calls on the read-only client | Privilege | Fake support |
|---|---|---|---|---|
| C1 URL | connection | none (parse, DNS) | none | `source_test.RESOLVE` patched |
| C2 Reach and TLS | connection | TCP and TLS handshake, no credential | none | `source_test.OPEN_CONNECTION` patched |
| C3 Identity | identity | `authenticate_logs` or `authinfo_logs` | authenticated | `log_security_identity`, `log_flavour`, `log_errors` |
| C4 Privileges | identity | `has_privileges_logs`, up to 3 retries | own privileges | `log_privileges`, `log_unknown_privileges` |
| C5 Cluster and version | identity | `info_logs` | cluster `monitor` | `log_cluster_monitor` |
| C11 Field capabilities | indices | `field_caps_logs(<patterns>)` | `read` | documents, pinned types, `log_date_fields` |
| C7 Time field | indices | `field_caps_logs(<patterns>, [tf], include_unmapped)` | `read` | `include_unmapped` |
| C6 Index resolution, C13 Mapping coverage | indices | per feed `resolve_index_logs` and the combined search | `view_index_metadata`, `read` | resolve, `_index` terms with sub-aggregations, `filters`, `max` |
| C12 Entity coverage | indices | two `field_presence` searches | `read` | `filters` with `exists` |
| C8, C10, C14, C15, C22, C23 | data | the profile search | `read` | `filters` with sub-aggregations, `date_histogram`, `terms`, `cardinality` |
| C9 Ingestion lag, C18 Sample events | data | one search each per feed | `read` | sort, `_source` list, `must_not` |
| C16 Poll preview | preview | one count per feed, cursor read | `read` | integer `track_total_hits` |
| C17 Point in time | preview | `open_log_pit`, `close_log_pit`, `index_settings_logs` | `read`, `view_index_metadata` | PIT tokens, `log_settings` |
| C21 Latency | preview | none (the run registry) | none | run registry |

**C1 URL** (connection). `urllib.parse`, then `loop.getaddrinfo`. Pass: "'<host>' resolves to <addresses>; port <port>." Info: rule 2 "This source
has no URL of its own, so it uses the deployment's Elasticsearch connection."; Demo "Demo mode reads an in-memory copy, so there is no address to
check." Warn: http on a host that is not loopback "The address uses http, so logs and the key cross the network unencrypted." (remediation "Use
https if the cluster supports it."); https without a port "No port given, so 443 is used. Elasticsearch usually listens on 9200."; `tls_ignored`
"A CA certificate is set, but the address uses http, so it is not used." Fail with stop: rule 3 "No <URL label> is set." (remediation "Enter the
<URL label>, for example https://elasticsearch:9200." plus "Or choose Use this deployment's connection." when the deployment has a read key); "The
URL cannot be used: it must start with https:// or http://." (or "it has no host name", "an http address needs a port, for example
http://elasticsearch:9200"); "The host name '<host>' could not be resolved from this backend." ("Check the name, or use the container name on the
deploy network."); a literal or resolved address in `169.254.0.0/16` or `fd00:ec2::254`: `address_reserved`, no connection made; a client build
error (S3, S16) "The connection settings cannot be used: <redacted reason>." ("Check the URL and the CA certificate."). Evidence `{scheme, host,
port, port_defaulted, addresses[<=4], inherited, tls_ignored, endpoint}`.

**C2 Reach and TLS** (connection). `asyncio.open_connection(host, port, ssl=ctx, server_hostname=host)`, `ctx` built like the client, no
credential sent. Pass: "Connected in N ms. TLS <version>, certificate for '<subject CN>' issued by '<issuer CN>', valid until <date>." (http
"Connected in N ms."; Demo info "Demo mode reads an in-memory copy, so there is no network to reach.") Warn: verification off "Connected, but
certificate verification is off, so the server's identity is not checked." ("Turn on
Verify TLS certificates and paste the cluster's CA certificate."; no certificate details); expiry within 30 days "The certificate expires in N days,
on <date>." Fail: "The server at '<host>':<port> refused the connection." ("Check the port and that the cluster is running and reachable from this
backend."); "No answer from '<host>':<port> within 3 seconds." ("Check firewalls and the network path from this backend to the cluster."); "The
server's certificate is signed by a CA this backend does not trust." ("Paste the cluster's CA certificate in CA certificate."); "The certificate does
not name '<host>'." ("Use the host name the certificate names, or reissue it."); "The server's certificate expired on <date>."; "The TLS handshake
failed." ("Check https or http and the port: an http port answers https this way."); "The CA certificate could not be loaded." ("Paste the whole
PEM, from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----."). Evidence `{connect_ms, tls: {version, cipher, subject, issuer, san[<=10],
not_after, days_left, verified, verified_by}|null}`.

**C3 Identity** (identity). Elasticsearch `authenticate_logs()`; OpenSearch and Wazuh `authinfo_logs()` (today they classify `not_elasticsearch`;
the OpenSearch sentences apply once a read path exists). Pass: "An API key named '<name>', created by '<username>'."; OpenSearch "Signed in as
'<user>' with roles <roles>." Warn: an Elasticsearch credential that is not an API key "The credential signs in as user '<username>', not as an API
key." ("Create an API key with only read access to the log indices."). Fail with stop: 401 "The key was rejected (HTTP 401)." ("The key may be
revoked, expired or copied incompletely. Create a new one."); "No <key label> is saved for this source." ("Enter a key in <key label>.");
`credential_lost` ("Enter the key in <key label> again."); the changed-address sentence (4.1); `not_elasticsearch` ("Save the source turned off for
now, or forward these logs to Elasticsearch and add that cluster as a source."); D9 identity, only for a credential that is not an API key (an API
key's owner name says nothing about the key's own access, which C4 measures; through `RealESClient` every request carries an API key header, so
this branch is defensive, reached by the fake and future sign-in modes): `elastic` "This credential is the elastic superuser."; `kibana_system` "This
credential is kibana_system, Kibana's own service account."; role `superuser` "This credential's user has the superuser role."; `authentication_type`
`token` with a username starting `elastic/` "This credential is a service account token."; OpenSearch role `all_access` or `security_manager`, or
user `admin` or `kibanaserver` "This credential has the OpenSearch role '<role>'." (D9 remediation "Create a read-only API key with the snippet under
<key label>, then test again."). `not_permitted` (403) "This key may not read its own identity, so its owner is not shown." Evidence
`{authentication_type, username, roles[<=20], api_key_name, realm, flavour}`.

**C4 Privileges, proving read-only** (identity, #1). `has_privileges_logs(cluster=["monitor", *D9_CLUSTER], index=[{"names": <tested patterns>,
"privileges": ["read", "view_index_metadata", *D9_INDEX]}])`; `D9_INDEX` = `all`, `write`, `index`, `create`, `create_doc`, `create_index`,
`delete`, `delete_index`, `manage`, `manage_ilm`, `manage_follow_index`, `manage_leader_index`, `manage_data_stream_lifecycle`, `auto_configure`;
`D9_CLUSTER` = `all`, `manage`, `manage_security`, `manage_api_key`, `manage_own_api_key`, `grant_api_key`, `manage_ingest_pipelines`,
`manage_index_templates`, `manage_ilm`, `manage_transform`, `manage_watcher`. Never a write probe. A 400 matching `unknown (cluster|index) privilege
\[([a-z_]+)\]` drops that name and retries (at most 3) with an info line "The cluster does not know the privilege '<name>', so it was not checked."
Pass: "Read only: the key can read every feed pattern and cannot write, delete or manage anything." Warn: "The key cannot read index metadata on
'<p>', so the index and field checks are limited." ("Add view_index_metadata to the key's index privileges."); cluster `monitor` alone "The key also
has cluster monitor. Agentic SOC does not need it; it is harmless." Fail: "The key cannot read '<p>'." ("Grant read on '<p>' to the key."). Fail
with stop (D9): "This key can <write to|delete from|manage> '<p>' ('<privilege>')." (write to: `write`, `index`, `create`, `create_doc`,
`create_index`, `auto_configure`; delete from: `delete`, `delete_index`; manage: the rest); "This key can administer the cluster ('<privilege>')."
("Replace it with a key that has only read and view_index_metadata on the log indices."). OpenSearch: `info` "OpenSearch cannot report a key's own
privileges. Roles: <roles>." Evidence `{cluster: {priv: bool}, index: {pattern: {priv: bool}}, unknown[<=10]}`.

**C5 Cluster and version** (identity). `info_logs()`. Pass: "Elasticsearch <version>, cluster '<name>'." `not_permitted` (403) "The version is not
visible to a read-only key. That is expected." Warn below 8.0: "<product> <version> is older than the versions Agentic SOC is tested against."
("Reads may behave differently; plan an upgrade."). Evidence `{distribution, version, cluster_name}`.

**C11 Field capabilities** (indices; C7, C12 and C13 reuse it within the request). `field_caps_logs(<patterns>)`, `parse_field_caps`. Pass: "N
fields: N keyword, N text, N ip, N number, N date, N other. No conflicts on mapped fields." Warn: "'<f>' has conflicting types: <types>." ("Searches
on '<f>' skip the indices where it has another type. Fix the index template, then roll the index over."); "'<f>' is text only, so exact matching is
approximate." ("Map it as keyword, or add a .keyword subfield."). Info: other conflicts counted. `not_permitted` "Field types are not visible to this
key." ("Add view_index_metadata."). Evidence `{total, by_family, conflicts[<=50], conflicts_more, mapped_conflicts, text_only_mapped}`.

**C7 Time field** (indices). `field_caps_logs(<patterns>, [tf], include_unmapped=True)` plus C11's date fields. Pass: "'<f>' is a date in all N
matched indices." Warn: "'<f>' is a date in N of M matched indices." ("The others are not read in time order. Choose a time field every index has,
or narrow the pattern."); "Data stream '<ds>' keeps its time in '<f2>'." Fail: "'<f>' is not in any matched index." or "'<f>' is <type>, not a
date." ("Choose a time field. Date fields here: '<a>' (N of M), '<b>' (N of M)."). Fixes `set_time_field` for up to 3 date fields with the widest
coverage. Evidence `{configured, family, indices_with, indices_total, date_fields[<=20]: {path, types, indices_with}}`.

**C6 Index resolution** (indices). Per feed `resolve_index_logs(<p>)` and the combined search `{"size": 0, "track_total_hits": false, "timeout":
"3s", "query": <feed query and window>, "aggs": {"all": {"filters": {"filters": {"all": {"match_all": {}}}}}, "idx": {"terms": {"field": "_index",
"size": 100}, "aggs": {"oldest": {"min": tf}, "newest": {"max": tf}}}, <C13's aggregations>}}` (no window or time aggregations when the time field
is not a date). Pass: "'<p>' matches N open indices (N data streams); N events in the last <window>." Warn: "N matched indices are closed and are
not read."; "'<p>' matches only hidden indices, which the poller does not read."; "Feeds '<a>' and '<b>' both match '<index>'. The more specific
feed reads it."; "'<p>' matches N indices, but none has an event in the last <window>." Fail (S4): "No index matches '<p>'." ("Check the pattern. A
data stream may be created by its first event. Indices this key can see: '<i1>', '<i2>' ..." from `resolve_index_logs("*")`, open, not hidden, up
to 5). Fixes `set_pattern` for up to 3 suggestions (a trailing `-YYYY.MM.DD`, `-YYYY.MM` or `-000001` replaced by `*`; on the synthetic feed it
writes `data_view_pattern`). `not_permitted` on resolve: the search decides, with "Index details need view_index_metadata." Evidence per feed
`{pattern, indices[<=100]: {name, state, data_stream, events, oldest, newest}, more, data_streams, aliases}`. Option `patterns` replaces the feed
patterns for this check only (the Add flow's "Check pattern").

**C12 Entity coverage** (indices). For `ip`, `user`, `host`, `domain`, `hash`, `url`: `entity_fields_for` (ECS role fields plus the mapped field),
`entity_clause(fields, <probe>, caps)` with probes `192.0.2.1`, `probe-user`, `probe-host`, `example.org`, 64 zeros, `https://example.org/`, then
`field_presence` over the window (two calls). Pass: "Chat can search IP, user and host values in this source." Warn: "No ip-typed field, so a
network such as 10.0.0.0/8 cannot be searched."; "related.ip is absent, so an address held only in a related field is not found."; "Chat cannot
search <kind> values in this source." ("Map a <kind> field under Field mapping, or add it to the index template."). Evidence `{kinds: {kind:
[{label, path, family, searchable, skip_reason, populated_pct}]}}`.

**C13 Mapping coverage** (indices, the combined search). Per feed and mapping (time, source IP, user, host, rule, rule name, severity, message; the
feed override first): exists, family, populated percent (`filters` with `exists` against `all`), top 5 values (`terms` on the field or its
`.keyword`; none for text only), severity `max`. Pass: set on 80% or more. Warn: "'<f>' is set on N% of events in '<feed>'." with the consequence
(user "Events without it correlate by host."; source IP "Events without it are not searched by address."; host "Events without it correlate by user
or rule."; rule "Events without it share one rule bucket."; severity "Events without it read as Informational."); under 5% "'<f>' is almost never
set (N%) in '<feed>'."; "'<f>' holds values up to N. Declare a severity ladder maximum of M." (M the smallest of 10, 15, 16, 100, 1000, 10000 at
least N; fix `set_severity_scale`). Fail (warn for message): "'<f>' is not in this data." ("Choose the field that holds the <meaning>. Candidates:
'<a>', '<b>'."; fixes `set_mapping`, up to 3 fields of the right family). Evidence `{feeds: [{feed_id, fields: [{mapping, path, exists, family,
populated_pct, top[<=5], max}]}]}`; `top` is never stored.

**C8 Freshness** (data, profile `newest`, `oldest`, no window). Pass: newest within `max(2 x poll interval, 5 minutes)` "Newest event N seconds ago
in '<p>'." Info within 1 hour: "Newest event N minutes ago. Quiet sources are normal; check the shipper if '<p>' is usually busy." Warn: "The newest
event in '<p>' is N hours old." ("Check that the shipper is running and writing to '<p>'."); "The newest event in '<p>' is N minutes in the
future." ("Check the shipper's clock and time zone: local times labelled UTC look like this."); no events "'<p>' holds no events yet." ("Check that
the shipper writes to '<p>'."). Evidence per feed `{newest, oldest, age_seconds}`.

**C9 Ingestion lag** (data; only with `event.ingested`). The newest 200 events of the last 15 minutes, `_source` `[tf, "event.ingested"]`; lag per
event in Python; p50, p95 (nearest rank), max. Pass: p95 at most the poll interval "Events reach the index N s after they happen (p95)." (Info, same
sentence, up to 5 minutes.) Warn above 5 minutes: "Events reach the index N minutes after they happen (p95). An event more than 5 minutes late falls
behind the poll cursor and is not read." ("Speed up the shipper or its pipeline."). Info: "Lag cannot be measured: this data has no event.ingested
field."; "Too few recent events to measure lag (N)." (under 20). Evidence `{samples, p50_s, p95_s, max_s, overlap_s: 300}`.

**C10 Volume** (data, profile `d7.hourly`: 168 hourly buckets zero-filled server-side). The last 24 hours from the last 24 buckets; the usual 24
hours is the median of the previous six rolling 24-hour periods holding data (rolling, so no time zone), at least 4 needed. Drain per hour per feed:
`poll_batch_size x 64 pages x 3600 / interval` (PIT) and `10,000 x 3600 / interval` (offset). Pass: "About N events per hour in the last 24 hours
(N in all; the busiest hour held N)." Warn: "The busiest hour (N events) is more than one feed drains at a N second interval (N an hour)." ("Lower
the poll interval, or split the feed."); "The last 24 hours hold N% of a usual 24 hours (N)." under 30% ("Check the shipper and the source's own
ingestion."). Info at zero. Evidence `{total_24h, total_7d, per_minute, peak: {start, count}, quiet_hours, hourly[168], usual_24h,
periods_with_data, drain_per_hour_pit, drain_per_hour_offset, interval_s}`; the Console sums `hourly` per day in the viewer's zone.

**C14 Alerts versus events** (data, profile `win`). Alert share = (`alert` + `signal`) / window total. Pass: an Alerts feed at 80% or more, or an
Events feed at 20% or less: "'<p>' is N% event.kind: <kind>, which suits an <Alerts|Events> feed." Warn: an Events feed at 50% or more "'<p>' is N%
event.kind: alert. It may be an Alerts feed." (fix `set_feed_role` alerts); an Alerts feed at 20% or less where `event.kind` exists "'<p>' is
mostly event.kind: event. An Alerts feed investigates every record." (fix events). Info: the synthetic feed "'<p>' is N% event.kind: alert. Without
feeds every cluster is triaged; split the source into an Alerts feed and an Events feed to treat events differently." (fix `set_feed_role` on feed
`""`, shown as "Split into feeds"); rule field `event.module` on an Events feed "The rule field is event.module (N values): a module name, not a
detection rule."; "'<p>' has no event.kind, so its role cannot be checked." Evidence `{feeds: [{feed_id, role, total, kinds, rule_fields,
rule_cardinality, suggested_role}]}`.

**C15 Scope filters** (data, profile `win.scope`: `scope_filters` and `scope_must_not`, `querybuilder.py:24-48`). Info: "No scope filters are set;
every event is read." Pass: "N of N events in the last <window> pass your scope filters (N%)." Warn: "Your scope filters remove every event in
'<p>'." ("Check the severity threshold (N) and the excluded rules in Settings."). Evidence `{feeds: [{feed_id, total, passing, filters: [{kind,
detail}]}]}`.

**C18 Sample events** (data). Per feed the newest `min(sample_size, 50 // feeds)` events in the window. `options.sample_view` `read` (feed query
and scope filters) or `excluded` (feed query with the scope filters negated; each sample's `excluded_by` is the first filter in C15's order its
mapped values fail, evaluated in Python, else "unknown"). Each sample: `raw_json` (canonical, cut at 16 KiB, `raw_truncated`), `fields[<=200]`
`{path, family, value}` (values cut at 512 characters), `ocsf` from `connector.to_ocsf(hit, feed_prefs)`: `class_name`, `severity`,
`filled[<=100]` (excluding `unmapped` and `raw_data`), `unmapped_keys[<=100]`. Pass: the mapped user, source IP and host are present in 80% or more:
"N samples from N feeds. Normalisation filled N OCSF fields on average." Warn: "N of N samples have no <user|source IP|host>. They correlate by
<host|user|rule>." Info: "No events in the last <window> to sample. Widen the window." (excluded: "No events in the last <window> are excluded by
your scope filters."). Never stored, never sent to a model; rendered as text.

**C22 Reporting hosts** (data, profile `d7.hosts` on the mapped host field or its `.keyword`). Pass: "N hosts reported in the last 24 hours (N in 7
days; N new)." Warn (at least 3 hosts, at least 20% silent): "N hosts that reported in the last 7 days have sent nothing for 24 hours: '<h1>',
'<h2>' ..." (up to 5; "Check the shipper or agent on those hosts."). Info: "No host field is mapped, so reporting hosts cannot be counted." (fix
`set_mapping` host from C13's candidates). "At least" when the 500-term list was cut. Evidence `{field, hosts_24h, hosts_7d, new_24h[<=20], quiet[<=20],
at_least}`; host names are never stored (metrics keep counts).

**C23 Datasets** (data, profile `win` terms). Pass: "'<p>' holds N datasets in the last <window>; the largest is '<d>' (N%)." Info: "'<p>' has no
event.dataset, event.module, event.category or observer.product, so its contents cannot be broken down." Evidence `{feeds: [{feed_id, total,
dataset[<=10], module[<=10], category[<=10], product[<=10]}]}`; values never stored.

**C16 Poll preview** (preview). Per feed the durable cursor (the synthetic feed's key for an un-fed source; a draft has none), the body the next tick
sends (`poll_query(feed_prefs, cursor, cold_from)` plus `_apply_feed_query`; scope filters per option) and its count (`size: 0`,
`track_total_hits: 10001`). Pass: "The next poll of '<p>' reads N events newer than <cursor time>." or "'<p>' has not been polled. The first poll
reads events from the last N minutes: N events." ("at least 10,000" above the bound, plus "It takes N polls to catch up." above 32,000). Info: "Demo
mode never polls this source into cases."; "This source is turned off, so it is not polled. Once on, the next poll reads N events." Warn: never
polled with older events "The first poll starts N minutes back; older events in '<p>' are not read into cases." ("This is by design. Older events
stay searchable in chat and Logs."). Evidence `{feeds: [{feed_id, cursor_key, cursor_millis, cold_start, from_millis, count, at_least, body}]}`
(`body` at most 8 KiB, shown with Copy).

**C17 Point in time and window** (preview). `open_log_pit(<tested patterns>, "30s")`, `close_log_pit`, `index_settings_logs(<patterns>,
["index.max_result_window"])`. Pass: "Point in time works, so busy feeds drain consistently." Warn: "The cluster refused a point in time. Busy feeds
are read in slices of at most 10,000 events a poll." ("Point in time needs read on the pattern; older engines lack it."). Evidence `{pit,
error_kind, max_result_window}`.

**C21 Latency** (preview, the run's calls). Pass: "Every call answered within 2 seconds (slowest: <call>, N ms)." Warn: "<call> took N s." ("Narrow
the pattern, or test outside busy hours."). Fail: "<call> did not answer within its 4 second limit." ("The cluster is busy or the pattern is too
wide. Narrow the pattern."). `<call>` is a fixed label ("search on '<p>'", "field capabilities", "identity", "privileges", "index resolution",
"settings", "point in time", "cluster info"). Evidence `{calls[<=40]: {label, ms, timed_out}, slowest, partial_run}`.

Every check also returns `calls[<=6]` `{method, path, body, duration_ms, status, timed_out}` (no secrets, body at most 8 KiB) and `duration_ms`.

### 4.5 Push receivers

Group `receiver`: HTTP (`webhook`, `hec`) R1, R2, R3, R6; listeners (`syslog`) R4, R6; consumers (9 queues, S3, GCS, Azure Blob, file) R5, R6. No
result says "Connection failed" for "nothing received".

- **R1 Endpoint.** Pass (saved, on) "Senders POST to /api/ingest/<id> on this Console's address."; info (draft) "The address works once you save the
  source."; fail (saved, off) "The source is turned off, so its address answers 404." ("Turn the source on.").
- **R2 Authentication.** `none` warn "Anyone who can reach this address can send events." ("Choose Bearer token or HMAC signature."); `bearer`
  pass "Senders send Authorization: Bearer and the saved token." (HEC "Authorization: Splunk and the saved token"); `hmac` pass "Senders sign the
  body with HMAC SHA-256 in the '<header>' header."; a mode without its secret fail "<Bearer|HMAC> is chosen but no <token|shared secret> is
  saved."; a name with no value: the `credential_lost` sentence.
- **R3 Signed request.** `{"message": "Agentic SOC test event", "event": {"kind": "alert", "severity": 50}}` (HEC wrapped in `{"event": ...}`)
  with the auth header from the saved secret through `handle_request` without `ingest`. Pass "A request signed with the saved credential is accepted
  and parses into 1 event."; fail "... is refused."; skipped when R2 failed.
- **R4 Listener** (`engine/receiver_status.py`). `listening` pass "Listening on <UDP|TCP|TLS> <host>:<port> since <time>." then a self-check within
  2 s: TCP and TLS by a plain TCP connect to the bound address (`127.0.0.1` for `0.0.0.0`; no handshake, so client-certificate listeners pass);
  UDP by one datagram with the per-process nonce `agentic-soc-listener-check <nonce>`, which the receiver drops (never emitted) and marks received
  (1 s). Self-check fail "The listener did not answer a test from this backend." `retrying` fail "The listener could not start." with the redacted
  error; remediation by error: "Another process uses port N. Choose another port."; "Ports below 1024 need extra privileges. Use a port such as
  5514."; "Check the certificate and key paths." Not started: info "The listener starts once the source is saved and turned on."
- **R5 Consumer.** Each `requires_pip` module through `importlib.util.find_spec`: fail "The '<pkg>' package is not installed in this backend
  image." ("Use the full image, or install '<pkg>'."); `running` pass "The consumer started at <time> and has not failed since. Deliveries are
  below."; `retrying` fail "The consumer keeps failing and retrying." ("Check the connection settings and credentials; the error is shown
  below."); file receiver: path readable, matching files (at most 10,000 scanned), newest time, else fail "The path '<path>' does not exist or is
  not readable by this backend." No broker connect, topic, lag or peek (section 11).
- **R6 Recent deliveries** (health `events_24h` and `last_event_millis`). Info "Listening, nothing received yet."; pass "N events received in the
  last 24 hours; the last N minutes ago."; warn on HTTP auth failures "N requests were refused for bad credentials since the backend started."

**S14**: `SyslogReceiver.start` creates an `asyncio.Event` per call after binding and awaits it; `stop()` sets it. **Status**: new
`engine/receiver_status.py`, process-local `{source_id: {state, since, error, restarts, bound, auth_failures}}`; `_run_receiver` marks `running`
before `await receiver.start(...)`, `retrying` with the redacted error on an exception (restarts plus 1), `stopped` on return; syslog marks
`listening` with `bound`; HTTP receivers read `route`; the `/api/ingest/{id}` handler calls `note_auth_failure(id)` in its `PermissionError` branch.

**Parse preview** `POST /api/sources/parse-preview`: `{source_id?, source_type?, config?, payload (<= 262,144 characters), content_type?}`; the
receiver is built from the saved config plus the draft (no secrets); HTTP receivers run `_preprocess`, `_records_with_hint` and `_normalise` without
`verify_auth`; the others `parse(payload, prefs)`, so the draft's Field mapping applies. Never `ingest`, the ring, a counter or the audit. Answers
`{format, records, events[<=20]: {ocsf, filled, unmapped_keys}, suggestions, truncated, error}`, `suggestions` being `sample_analysis.
suggest_mappings` of the first decoded record (the eight keys, no model); a parse error "This payload could not be parsed as <format>."

### 4.6 Key posture (D9) and the atomic save

- `key_posture(conn, connector) -> SourceKeyPosture` runs C3 and C4 (6 s) on the resolved connection: `too_powerful` only on positive evidence;
  `unknown` when either could not run or no key goes out; `ok` otherwise.
- **Atomic save.** `SourceUpsert` gains `secrets: dict[str, str | None] | None` (write-only, never echoed) and `expected_updated_at: str | None`,
  next to `severity_scale_max`. `POST /api/sources`, in order: the Demo refusal; validation; `409 source_changed` when `expected_updated_at`
  differs from the stored `updated_at`; the connection resolved from the body (saved secrets only under 4.1's endpoint rule); when it is new or
  changed (a new source, another endpoint, CA or verification setting, or a non-empty key in `secrets`) and a key would be sent (the
  deployment's key too, when the source would use it; its remediation then names TLSOC_ES_API_KEY), `key_posture` before any write. `too_powerful`: one `source.key_refused` row and `422 source_key_too_powerful`; nothing saved, neither source nor secret.
  Otherwise one `audited_prefs_write` (`source.created` or `source.updated`, changed secret names in `changes`, never values, `configured_secrets`
  set), then the values go to the in-memory tier; the response adds `key_check {status, sentence}`. The Console saves only this way.
  `POST /api/sources/{id}/secrets` stays for rotation with the same check against the saved endpoint.
- **A saved source with such a key** keeps polling. Its posture lives in a process-local `POSTURE_CACHE` seeded from `source_tests` and updated on
  every write. Missing or older than 6 hours, it is refreshed by a single-flight task started from `GET /api/sources/health`, once 60 s after startup
  and after every `rebuild_log_source` (real stack; at most once per source per 6 hours, failures included), which writes a `source.key_checked` row
  first and then stores. Health rows carry `key_posture` and the Error finding "Its key has more access than Agentic SOC allows."

### 4.7 Routes

| Method, path | Permission | Request | Response | Errors |
|---|---|---|---|---|
| `POST /api/sources/test` (new, `routes_source_test.py`) | `sources:manage` | `SourceTestRequest` | `SourceTestGroupResult` | 400 `source_type_unknown`; 404 `source_not_found`; 409 `source_demo_active`; 413 `source_test_too_large` (config over 64 KiB); 422 `source_test_check_unknown`, `source_test_group_mismatch`, `source_test_feed_unknown`; 429 `source_test_busy` with `Retry-After` (per person 2 at once and 30 a minute, process 4 at once); 503 `audit_unavailable` |
| `GET /api/sources/{id}/test` (new) | `sources:read` | none | `SourceTestReport` | 404 `source_test_none` |
| `POST /api/sources/parse-preview` (new) | `sources:manage` | `ReceiverParseRequest` | `ReceiverParseResult` | 400, 413, 422 `source_not_receiver`, 429 (shares the per-person limits) |
| `GET /api/sources/{id}/insights` (new, `routes_source_insights.py`) | `sources:read`; `cases` also `cases:read` | none | `SourceInsights` | 404 `source_not_found` |
| `POST /api/connectors/test` | unchanged | unchanged | unchanged shape, fixed and audited | OpenAPI deprecated |
| `GET /api/sources/health`, `/coverage` | unchanged | unchanged | additive (4.11) | unchanged |
| `POST /api/sources` | unchanged | adds `secrets`, `expected_updated_at` | adds `key_check` | adds 409 `source_changed`, 422 `source_key_too_powerful` |
| `POST /api/sources/{id}/secrets` | unchanged | unchanged | adds `key_check` | adds 422 `source_key_too_powerful` |
| `DELETE /api/sources/{id}` | unchanged | unchanged | unchanged | after the audited delete: deletes the `source_tests` document; calls `noise_counters.clear_source(id)` when present (EVR), else clears no counter; `baseline_store.clear()` unchanged |

Errors use FastAPI's `detail: {code, message, ...}` (the `source_demo_readonly` pattern, `routes.py:1018-1027`): `source_type_unknown` "This
connector type is not known."; `source_not_found` "This source does not exist or was removed."; `source_test_none` "This source has not been
tested."; `source_demo_active` "Turn Demo mode off to test a real source."; `source_changed` "Someone changed this source after you opened it.
Reload it to see their changes." (plus `updated_at`); `source_test_too_large` "This test request is too large."; `source_test_check_unknown` "This
check is not part of that group."; `source_test_group_mismatch` "That group does not apply to this kind of source."; `source_test_feed_unknown`
"This source has no feed with that id."; `source_not_receiver` "Parse preview applies to push sources only."; `source_key_too_powerful` "This key
has more access than Agentic SOC allows." (plus `findings`); `source_test_busy` "Too many tests at once. Try again shortly."; `audit_unavailable`
"The test ran but could not be recorded, so its result is not shown." A turned-off pull source can be tested. SRC does not edit `GET
/api/sources/{id}/logs` (EVT's). `run_id`: 32 lowercase hex sent with every group of a run (absent, the server creates one). Only a saved source
with no draft change (`config` and `secrets` empty, no `use_deployment`, no `patterns`) has its report stored (`stored: true`).

### 4.8 Models (new module `backend/app/models_sources.py`; `SourceUpsert` stays in `routes.py`)

```python
SourceTestStatus = Literal["pass", "warn", "fail", "not_permitted", "skipped", "info"]
SourceTestGroup = Literal["connection", "identity", "indices", "data", "preview", "receiver"]
class SourceTestOptions(BaseModel):          # extra="forbid"
    window: Literal["15m", "1h", "24h", "7d"] = "24h"
    sample_size: Literal[5, 20, 50] = 5
    sample_view: Literal["read", "excluded"] = "read"
    scope_filters: bool = True
    feed_id: str | None = Field(None, max_length=128)   # "" is an un-fed source's feed; unknown: 422
    use_deployment: bool = False                        # rule 2 for a draft with a blank URL
    patterns: list[Annotated[str, Field(pattern=r'^[^\s"\\/?<>|#]{1,256}$')]] | None = Field(None, max_length=10)
class SourceTestRequest(BaseModel):          # extra="forbid"
    run_id: str | None = Field(None, pattern=r"^[0-9a-f]{32}$")
    group: SourceTestGroup
    check: str | None = Field(None, pattern=r"^(C(1[0-8]|[1-9]|2[123])|R[1-6])$")
    source_id: str | None = Field(None, max_length=128); source_type: str | None = None
    config: dict[str, Any] = {}; secrets: dict[str, str | None] = {}; options: SourceTestOptions = SourceTestOptions()
class SourceTestCall(BaseModel): method: str; path: str; body: Any = None; duration_ms: int; status: int | None = None; timed_out: bool = False
class SourceTestFix(BaseModel):
    kind: Literal["set_time_field", "set_feed_role", "set_mapping", "set_severity_scale", "set_pattern"]
    feed_id: str | None = None; field: str | None = None; value: str | float; label: str
class SourceTestCheck(BaseModel):
    id: str; group: SourceTestGroup; title: str; status: SourceTestStatus; summary: str      # <= 400 chars
    remediation: str | None = None; evidence: dict[str, Any] = {}; calls: list[SourceTestCall] = []
    fixes: list[SourceTestFix] = []; duration_ms: int = 0
class SourceTestSuggestions(BaseModel):
    time_field: str | None = None; roles: dict[str, Literal["alerts", "events"]] = {}
    mappings: dict[str, str] = {}; severity_scale_max: float | None = None; patterns: list[str] = []
class SourceTestGroupResult(BaseModel):
    run_id: str; group: SourceTestGroup; source_id: str | None; source_name: str; source_type: str; endpoint: str | None
    draft: bool; demo: bool; started_at: str; finished_at: str; duration_ms: int; checks: list[SourceTestCheck]
    feeds_tested: list[str] = []; feeds_more: int = 0; stop: bool = False; stop_reason: str | None = None; stored: bool = False
    suggestions: SourceTestSuggestions | None = None
class SourceTestCheckStored(BaseModel):    # registry and KV: no samples, values, names or calls
    id: str; group: SourceTestGroup; title: str; status: SourceTestStatus; summary: str
    remediation: str | None = None; duration_ms: int = 0; metrics: dict[str, int | float | bool | None] = {}
class SourceTestReport(BaseModel):
    schema_version: int = 1; source_id: str; run_id: str; actor: str; started_at: str; finished_at: str
    source_type: str; endpoint: str | None; config_hash: str; complete: bool
    overall: Literal["ready", "warnings", "problems", "incomplete"]; counts: dict[SourceTestStatus, int]
    checks: list[SourceTestCheckStored]; last_rerun: dict[str, str] | None = None   # {check, at, actor}
class SourceKeyPosture(BaseModel):
    status: Literal["ok", "too_powerful", "unknown"]; reasons: list[str] = []; sentence: str = ""
    checked_at: str | None = None; via: Literal["test", "check", "save"] = "check"
class ReceiverStatus(BaseModel):
    state: Literal["not_started", "running", "listening", "retrying", "stopped", "route"]
    since: str | None = None; error: str | None = None; restarts: int = 0; bound: str | None = None; auth_failures: int = 0
class ReceiverParseRequest(BaseModel): source_id: str | None = None; source_type: str | None = None; config: dict[str, Any] = {}; payload: str = Field(max_length=262_144); content_type: str | None = None
class ReceiverParseResult(BaseModel): format: str; records: int; events: list[dict[str, Any]]; suggestions: dict[str, str] = {}; truncated: bool; error: str | None = None
class SourceVolumeBucket(BaseModel): start: str; count: int; usual_low: int | None = None; usual_mid: int | None = None; usual_high: int | None = None; alerts: int | None = None; events: int | None = None
class SourceFinding(BaseModel): level: Literal["error", "warning"]; code: str; sentence: str
class SourceInsights(BaseModel):
    source_id: str; generated_at: str; demo: bool
    volume: dict[str, Any]   # {available, reason, unit: "ingested"|"held", buckets: list[SourceVolumeBucket] (168 hourly, oldest first), total_24h, total_7d, history_days, role_split}
    polls: dict[str, Any]    # {available, reason, ticks, success, partial, failure, at_least, last_failure_at, last_failure, hourly[24]}
    cases: dict[str, Any]    # {available, reason, zone, opened_7d, open_now, event_activity_open, auto_closed_7d, by_verdict, per_day[7], by_origin}
    feeds: list[dict[str, Any]]   # {feed_id, pattern, label, role, enabled, auto_investigate, interval_s, cursor_key, cursor_millis, lag_seconds}
    last_test: dict[str, Any] | None  # {finished_at, overall, counts, config_hash, stale, hosts_24h, hosts_quiet}
    key_posture: SourceKeyPosture | None; receiver: ReceiverStatus | None
```

Health rows (additive): `status_reason`, `poll_error_kind`, `findings: list[SourceFinding]`, `secret_lost: list[str]`, `key_posture`, `last_test`,
`config_hash`, `receiver`, `events_24h`, `volume_24h: list[int] | None` (24 hourly counts, oldest first). Coverage (additive): `events_24h`,
`cases_opened_24h` (the value of `alerts_triaged_24h`, which stays). No `Preferences` field is added.

### 4.9 Storage (D11): KV namespace `source_tests`

`SOURCE_TESTS_NS = "source_tests"` in `constants.py`, after `AUTO_CLOSE_REVIEW_NS` (`:394`). One document per source: key `s-` plus 40 hex of
`sha256(source_id)`; fields `{"schema": 1, "source_test_store": "source_tests", "source_test_json": "<canonical JSON>", "_rev": n}`, the JSON
`{"source_id", "report": SourceTestReport | null, "key_posture": SourceKeyPosture | null}`. At most 48 KiB: over it, drop `metrics` from `info` and
`pass` checks, then cut summaries and remediations to 200 characters, then drop `skipped` and `info` checks. Never an event, a sample, a value, a
host or dataset name, a secret, a call body or a URL with credentials. Strict compare-and-set (`put_if_strict`, 4 retries), per-key lock,
`source_test_store_for(kv)` (`stores/source_tests.py`, the `chat_starters.py` pattern), a per-process read cache invalidated on write. Cleared:
`DELETE /api/sources/{id}`; the sources reset tier (`_clear_source_tests` in `engine/reset.py`, the `runbook_trials` pattern); factory reset by the
purge. In Demo the Demo stack's KV holds it. No new index or table (#12).

### 4.10 Audit

New actions after `source.secrets_updated` in `event_categories.json` and `events.ts` (INT adds the Round 19 `$comment` sentence): `source.tested`
(config, "Source tested"), `source.key_refused` (config, "Source key refused"), `source.key_checked` (system, "Source key access checked").

- `source.tested`: one row per test request, a run's rows sharing `run_id` (amended decision, 11.1). `action_type` `es_query` (pull) or `status`
  (receiver), `surface` `sources`, `actor` the person, `actor_type` `human`, `outcome` `success`, `partial` (a check skipped by the deadline) or
  `failure` (the group could not start), `source_id` (null for an unsaved draft), `target {type: "source", id: <saved or draft id>, label}`,
  `tool_input {group, check, draft, demo, source_type, endpoint, config_hash (16 hex of sha256 over the canonical non-secret effective config),
  patterns[<=10], options, statuses}`, `result_summary` "Tested <group word> of '<name>' at <endpoint>: N passed, N warnings, N failed." Written with
  `record_strict` after the reads and before the response; a failed write answers 503. The legacy route writes it with group `legacy`. A C6 single
  check with `options.patterns` is coalesced like `ViewRecorder`: one row per person, source id and 10 minutes, `tool_input.coalesced: true`. In
  Demo mode rows go to the Demo audit.
- `source.key_refused`: `action_type` `status`, `outcome` `denied`, target the source, `tool_input {findings, identity (<= 128), endpoint}`, summary
  "Refused a key for source '<id>': <first finding>."
- `source.key_checked`: `actor` `source_posture`, `actor_type` `system`, `action_type` `es_query`, `outcome` `success` or `failure`, target
  `{type: "source", id}`, `tool_input {posture, reasons, endpoint}`.
- Parse preview and insights are not audited (no read of a customer system, no write).

### 4.11 Insights and health (`engine/source_insights.py`, new; `source_health.py`)

- **Volume**: the noise-counter document's last 192 hours (`noise_counters._norm_bucket`), this source's `by_source` `ingested` bands per hour; 168
  buckets returned, the usual band on the last 24 from the same hour on the previous 7 days with data (at least 4; p25, median, p75, nearest rank);
  `history_days` counts days with data in the last 8. An hour carrying EVR's per-source `events_ingested_total` fills `events` (it) and `alerts`
  (ingested minus it); `role_split {available, complete}`. Demo `demo-elastic`: one `date_histogram` (1 h, 7 days) on the Demo client, `unit:
  "held"`; Demo push sources: the Demo stack's counters when they hold the source, else the simulator ring by event time (`held`).
- **Polls**: `audit.records(action_type="poll", source_id=id, ts_from=now-24h, limit=3000)`: counts by outcome, 24 hourly triples, `at_least` at
  3,000, the newest failure's time and summary (`redact_text`, cut to 300). Demo: `{available: false, reason: "demo_never_polled"}`.
- **Cases**: `aggregate_cases`, filter `source=id`, 7 days in the SLA policy zone (`zone`): per day `count`, `auto_closed`, `open_now`; and
  `group_by=("verdict",)`. When the aggregate accepts `origin_role` and `event_activity_open` (R-EVR-2), `by_origin` fills and Open cases is
  `open_now - event_activity_open`; until then `event_activity_open: null`. Without `cases:read`: `{available: false, reason: "no_permission"}`.
  As built (integration review DEMO-10): Open cases is a stock, not the sum of the 7 days. `open_now` is the aggregate's window-exempt
  `totals.open_now` (every case of the source open now, whenever it was opened) and `event_activity_open` is read over every open case of the
  source (window all, active status group), so both sides of the subtraction are the same stock; the per-day `open_now` counts stay for the bars,
  which sum to at most Open cases. `by_origin` stays a 7-day count.
- **Feeds**: as `GET /api/sources/{id}/feeds` plus `cursor_key`, `cursor_millis`, `lag_seconds`; an un-fed source lists the synthetic feed.
  As built (integration review DEMO-4): the Demo Elasticsearch source lists its two declared feeds (Detections, alerts; ECS event logs, events)
  from its Demo row's `index_patterns`, as its Configuration and its Logs rows read them, with no cursor or interval; "All data" is only for a
  source with no feed declared.
- **Held 24 hours** (as built, integration review DEMO-14): a held Demo source's `volume.total_24h`, its health row's `events_24h` (and so the
  Sources coverage figure) and R6 count the held events with an event time in the rolling last 24 hours, the window Logs' Last 24 hours reads;
  the hourly bars stay hourly. A Demo push source counts the events its simulator holds even when the Demo stack's counters hold it too. Real
  sources keep their hourly ingest counters.
- **Bounds**: 3 s in all (2 s a part; late parts `{available: false, reason: "timeout"}`); cached 30 s per (stack, source id); the `cases` block is
  removed after the cache read for a viewer without `cases:read`.
- **Health rows**: `last_poll_error` passes through `redact_text` and is cut to 500 (S18); `poll_error_kind` and `status_reason` come from the
  classifier on the raw text. `findings`: errors `key_too_powerful`, `credential_lost` (also for a secret name with no value), `poll_failed`,
  `not_elasticsearch`, `receiver_retrying`; warning `window_truncated` (the last tick's `stats.window_truncated`: "The last correlation read
  stopped at the page limit, so thresholds saw part of the window."). `events_24h` and `volume_24h` from one noise-document read per stack cached 30
  s, posture from `POSTURE_CACHE`, `last_test` and `config_hash` from the cached `source_tests` read: no KV read per call after the first. In
  Demo, `demo-elastic`'s `events_24h` and `volume_24h` come from the held-corpus histogram (cached 30 s), and its Explain says held.

### 4.12 Constants (in `engine/source_test.py` unless named)

`GROUP_DEADLINE_S = {"connection": 5, "identity": 4, "indices": 6, "data": 6, "preview": 4, "receiver": 5}`, `CALL_TIMEOUT_S = 4`, `BODY_TIMEOUT =
"3s"`, `SLOW_CALL_S = 2`, `MAX_FEEDS = 5`, `MAX_INDICES = 100`, `MAX_SAMPLES = 50`, `MAX_HOST_TERMS = 500`, `RAW_SAMPLE_BYTES = 16384`,
`RUN_REGISTRY_MAX = 64`, `RUN_TTL_S = 600`, `PER_USER_CONCURRENT = 2`, `PER_USER_PER_MINUTE = 30`, `PROCESS_CONCURRENT = 4`, `POSTURE_TTL_S =
21600`, `POSTURE_STARTUP_DELAY_S = 60`, `REPORT_MAX_BYTES = 49152`, `INSIGHTS_CACHE_S = 30`, `PATTERN_AUDIT_COALESCE_S = 600`, `RESERVED_NETWORKS =
("169.254.0.0/16", "fd00:ec2::254/128")`, `D9_INDEX_PRIVILEGES`, `D9_CLUSTER_PRIVILEGES`, `GROUP_ORDER`; `SOURCE_TESTS_NS` in `constants.py`.

## 5. Console

All new UI lives under `webui/src/soc/sources/**` as lazy chunks (`SourcePage`, `AddSourceFlow`, `WizardSourceFlow`, `TestPanel`, `SampleViewer`);
nothing new is imported from the entry path. Types in `webui/src/lib/types-sources.ts`, calls in `lib/api-sources.ts`. UIF primitives:
`SideSheet kind="task"` with `SideSheetContent width="xl"`, `Badge size="sm"`, `DemoNotice` (children without the "Demo mode" prefix), `@/lib/time`
(the zone always printed), `TimeRangePicker`; `SourceMark`, `Panel`, `ListRows`, `LoadingState`, `Explain*` from the design system. Tokens only,
both themes. The sections (`sources/sections/{Connection,Feeds,FieldMapping,Correlation,Display,Severity}Section.tsx`) serve the Add flow and
Configuration alike.

### 5.1 Sources list (`pages/Sources.tsx`)

- Header: "Sources", the count, Refresh, primary "Add source" (`sources:manage`); Demo: `DemoNotice` "These sources are managed for you."
- Banners (critical): "N sources use a key with more access than Agentic SOC allows. They keep polling; replace the key." and "N sources lost their
  keys when the backend restarted. Enter them again.", each with "Open <name>" links.
- KPI strip: "Sources enabled" (N of M; "all enabled" or "N turned off"); "Events in 24 hours" (sum of `events_24h`; "N a minute now"); "Cases
  opened" (`cases_opened_24h`; "last 24 hours"); "Need attention" ("all reporting" or "N with errors, N silent").
- Table: Name (a link to the page for every `sources:read` viewer, Demo rows included), Type (`SourceMark` and name), Status (dot, word, and under
  Error, Silent or a warning finding the reason in muted text), Enabled, Last event, **Last 24 hours** (a 64 by 16 inline SVG sparkline of
  `volume_24h`, named "Events per hour, last 24 hours: N in all"), **Last test** (glyph and "Ready", "N warnings", "N problems", "Incomplete" or "Not
  tested", the relative time, "Changed since" when the stored `config_hash` differs from the row's), Protocol, Actions: "Open", "Test now", "Open in
  Logs", "Make primary", "Edit configuration", "Remove". The editor dialog is gone.
- Status words: Disabled, Error (key too powerful, key lost, poll failed, not Elasticsearch, receiver retrying), Silent, Ready, Active, Idle,
  "Listening" (a push source with no delivery yet, neutral).
- No load shift: one fixed-height skeleton until both `sources` and `health` answer, so banners, KPI values, status words, sparklines and Last test
  land in one frame; the KPI strip and banner slot keep their heights; the Last test column has a fixed width.
- Phone (below 768 px): `ListRows`: line 1 `SourceMark`, name, status; line 2 type, last event, last test; the row opens the page; actions at the row
  end. No sideways table.

### 5.2 The source page (`sources/SourcePage.tsx`, hash `#/sources?sourceId=<id>&tab=<tab>`)

`DEEP_LINK_KEYS.sources = { sourceId: navId, tab: navId }`; the page accepts only its seven tab words (another opens Overview). `VIEW_KEYS.sources =
['tab']` only within SRC's entry allocation (9.3); without it a tab switch adds a history step. An unknown id: "This source does not exist or was
removed." with "Back to sources".

- **Header**: "All sources"; `SourceMark` 24 px, name (h1), "Primary" badge; meta: connector, "Pull every N s" or the ingest word, status and reason,
  "Last event <relative>", "Last test <relative>: <overall>". Actions: "Test now" (primary, `sources:manage`), "Open in Logs" (`can_browse`), "More":
  "Make primary", "Turn off" or "Turn on", "Remove source".
- **Tabs**: pull Overview, Feeds, Fields, Events, Test, Configuration, History; push Overview, Events, Test, Configuration, History. Below 640 px the
  list scrolls sideways with the active tab in view. Panels keep their state while the page is open.
- **Overview**: Status panel (word, reason, since, every finding, the D9 callout, "Show the error" with the redacted poll error as plain text).
  KPIs: "Events in 24 hours", "Events a minute now", "Newest event", "Reporting hosts" (C22 "as of the last test"), "Cases opened, 7 days", "Open
  cases" (with "Event activity waiting" when present). Volume panel "Ingested events" (Demo: "Events held in this source (Demo)"): bars per hour
  (24 hours) or per day in the viewer's zone (7 days, summed from the 168 hours with `startOfDay`), "24 hours | 7 days", the zone under the axis, the
  usual band (fewer than 4 days: "Not enough history for a usual range yet (N of 4 days)."), alerts and events stacked for hours with EVR's split,
  else "Alerts and events are counted together for this period." Polls panel "Polls, last 24 hours": "N succeeded, N partial, N failed" and 24 bars
  (Demo "Demo mode never polls this source."). Cases panel "Cases from this source, 7 days": bars per day, a verdict `BarList`; without EVR's split
  "Open cases includes event activity waiting in Case Manager." Push: Receiver panel (state, address, since, restarts, auth failures). Last test
  panel (overall, counts, time, "The configuration changed since this test." when stale, "Open Test").
- **Feeds**: one card per feed: pattern (mono), label, role, enabled, auto-investigate ("On: <reason>"), interval, cursor and lag ("Read up to
  21:02:11 UTC, 40 s behind"), the last test's C6, C8 and C14 lines, "Preview next poll" (C16 for the feed, the body with Copy). An un-fed source:
  one card "All data (no feeds configured)" with "Split into feeds" (opens Configuration's Feeds with one feed prefilled from the pattern and C14's
  suggested role).
- **Fields**: from the groups run in this page session (values are never stored): "Field types" (C11 `BarList`, conflicts), "Entity search
  coverage" (C12 matrix; a skipped cell shows its reason on hover and focus), "Mapping coverage" (C13 per feed: mapping, field, type, populated
  bar, top values), "Datasets" (C23), "Reporting hosts" (C22 counts, new and quiet hosts). "Check fields" runs `indices`, "Check data" runs `data`.
  Before any: "Fields have not been checked in this session." with both buttons.
- **Events**: newest 25 events of the last 24 hours (`GET /api/sources/{id}/logs?limit=25&from=now-24h`): Time, Severity, Rule, Message; a row
  opens the event sheet through `sources/page/openEvent.tsx`, one lazy adapter importing today's `LogEventSheet` that INT points at EVT's
  `EventSheet`; INT may swap the list for `EventTable`. "Open in Logs" navigates `logs` with `sourceId`.
- **Test**: the Test panel (5.3).
- **Configuration**: the sections (5.5), a sticky bar "Discard changes", "Test changes" (a draft test, never stored), "Save". `useDirtyDraft` and
  `useUnsavedChanges`: leaving asks "Leave without saving? Your changes to this source will be lost." ("Leave", "Keep editing"); switching tabs keeps
  the draft. Save sends `expected_updated_at`; a 409 shows "Someone changed this source after you opened it." with "Reload", the draft kept until
  then. Demo: a read-only summary, `DemoNotice` "This source is managed for you. Its settings cannot be changed."
- **History**: "Changes and tests" (`GET /api/audit?target=<id>&scope=all&limit=50`: configuration changes, tests, key checks) and "Polls" (`GET
  /api/audit?action=poll&source_id=<id>&scope=all&limit=50`: outcome and summary per tick), newest first with "Load more", under the polls summary.
  Without `audit:view`: "History needs the View audit log permission." and the summary only.

### 5.3 The Test panel (`sources/test/TestPanel.tsx`)

- **Summary bar** (sticky): overall word and sentence ("Ready", "Works, with N warnings", "Not ready: N problems to fix", "Incomplete: the test
  stopped early"), counts as small badges, "Tested <time with zone> by <person>, took N s", the stale line; "Run test" (or "Run again"), "Copy
  report", "Options". While running: "Testing, N s" and "Stop".
- **Options**: "Window" (15 minutes, 1 hour, 24 hours, 7 days), "Sample size" (5, 20, 50), "Include scope filters" (C16), "Feed". Changes apply
  when the popover closes and re-run only what they affect: Window the `data` group; Sample size C18; Feed `data` and `preview` for that feed; scope
  filters C16. Each is a normal audited request.
- **Groups**: "Connection", "Identity and privileges", "Indices and fields", "Data and samples", "Poll preview" (push "Receiver"), rows at a
  reserved height. Before a run each row reads "Waiting"; a running group's rows show the loading glyph and "Checking"; rows fill as the group lands
  (opacity fade 120 ms, none with reduced motion); a stopped run marks the rest "Not run" with the stop reason under the group header.
- **Stop and leaving**: Stop sends no further group and drops the in-flight answer (the server finishes that group and writes its row); the panel
  reads "Stopped by you." and the run is not stored. Leaving the page or closing the flow mid-run does the same silently.
- **Check row**: status glyph and word (Pass, Warning, Failed, Not permitted, Skipped, Info; never colour alone), title, summary, duration. The
  disclosure: evidence tables (values as text), "What to do", fix buttons, "Requests" (method, path, body in mono with "Copy request"), "Re-run this
  check".
- **Failure in view**: the first `fail` of a run scrolls into view (`block: "nearest"`, instant with reduced motion) and opens, unless the person
  scrolled since the run started; focus never moves. A polite live region: "<title> failed: <summary>" for the first failure and "Test finished: N
  passed, N warnings, N failed." at the end.
- **Sample viewer** (C18, lazy): feed select, "Read | Excluded" (Excluded re-runs C18 with `sample_view: "excluded"`, each sample "Excluded by:
  <filter>"), "Sample N of M", "Fields | Raw | Normalised" (a path, type, value table with a filter; raw JSON in its own scrolling mono block; the
  OCSF class, filled paths and "Not mapped" keys).
- **Copy report**: Markdown built in the Console: "# Agentic SOC source test", name, type, endpoint, time with zone, overall, then per group "- Pass,
  Reach and TLS: <summary>" with remediations as sub-items. Server strings have `\`, `` ` ``, `*`, `_`, `[`, `]`, `<`, `>`, `#`, `|`, `!`, `(`, `)`
  escaped with a backslash and newlines and tabs turned into spaces; no samples or request bodies. Toast "Report copied".
- **Keyboard**: summary actions (Run test, Copy report, Options, Stop), then each row's disclosure in order, and inside an open row: Re-run this
  check, fixes, Copy request, the sample controls. Enter and Space toggle a row; Escape closes Options. An `h3` per group.

### 5.4 Add source flow (`sources/add/AddSourceFlow.tsx`) and the wizard

- `SideSheet kind="task"` with `SideSheetContent width="xl"`, "Add a source"; a steps rail from 1024 px, "Step N of M: <name>" with Back on phones;
  Back and the primary action in a sticky footer. Closing with a draft asks "Discard this source? Nothing has been saved." ("Discard", "Keep editing").
- **1 Choose a connector**: "Search connectors", groups "SIEM and log stores", "EDR and XDR", "Network transports", "Message queues", "Object
  stores", "Files", cards with `SourceMark`, full name (two lines), ingest word ("Pull", "HTTP push", "Syslog listener", "Socket listener", "Queue
  consumer", "Object store", "Stream"), a one-line description. Arrow keys move, Enter chooses.
- **2 Connect** (pull): "Display name", "Source ID" ("Used in links and the API. It cannot be changed later."), "Where is the data?" with "Its own
  address" and, when the deployment has a read key, "This deployment's Elasticsearch connection" (sends `use_deployment`, hides URL and key), the
  Connection section, "How to create a read-only key" (key names `agentic-soc-read` and `agentic_soc_read`). Primary "Test connection".
- **3 Test**: the compact Test panel, all groups run by themselves. All pass "Continue"; warnings "Continue with warnings"; D9 "Replace the key before
  continuing." with no way forward; any other failure: primary "Test again" and "Save without a passing test" (to Review with what was entered;
  saved turned off; "The source is saved turned off. Test it again when the cluster is reachable.").
- **4 Choose data**: feeds prefilled; per feed: pattern (on blur or "Check pattern": a C6 single check with `options.patterns`, "Matches N indices, N
  events in 24 hours" or the failure), role (Alerts, Events, Ignore) with "Suggested: Alerts, because N% of documents are event.kind: alert",
  label, "Add feed". Intro: "Alerts (every cluster is investigated) and Events (correlated, investigated on a signal)"; Events help: EVR's sentence.
- **5 Map fields**: "Time field" (C7 date fields, "N of M indices"); Source IP, User, Host, Rule, Rule name, Severity, Message as comboboxes of C11
  fields by family, with C13's populated percent and the first sample's value (plain text); "Severity ladder maximum" with C13's suggestion. "Test
  again" re-runs `indices` and `data`.
- **6 Review and save**: the choices, the overall, "Save source": one atomic `POST /api/sources` with `secrets`. Success: the sheet closes, the page
  opens on Overview and the stored test starts (Test tab badge "Testing"). A 422 returns to step 2 with the findings; nothing was saved.
- **Push**: 1 Choose; 2 Configure (name, ID, the receiver's manifest fields); 3 Field mapping (optional); 4 Review and save (HTTP: `<origin>/api/
  ingest/<id>` with Copy and a `curl` with placeholders, never a secret; syslog "Senders send to <host>:<port> over <protocol>."); 5 Check delivery:
  the receiver checks, "Send a test event" (R3), "Listen for the next event" (health every 5 s for 60 s: "Waiting for the next event, N s", then the
  event or "Nothing arrived in 60 seconds."), "Preview parse" with "Paste a sample payload", the parsed events and "Use these mappings" (fills Field
  mapping from `suggestions`; "Save mappings").
- **Wizard**: `pages/Wizard.tsx` changes only its lazy import, to `@/soc/sources/add/WizardSourceFlow` with the same `SourceEditorProps`
  (`connectors`, `existing`, `defaultPrimary`, `onSaved`, `onCancel`); "Edit" opens step 2 with saved values (secrets "Saved" or "Enter again (lost
  at restart)"); `onEditorStateChange` and "Skip for now" as today.

### 5.5 Configuration (sections; `SourceEditor.tsx` is retired into them)

Sections with anchors: Connection, Feeds, Feed query and Poll schedule (pull), Field mapping (pull and push), Correlation, Display, Severity. One
place for mappings: the Advanced accordion's inputs are removed; a `field_mappings_extra` value shows as the effective value with "Moved from
Advanced settings", and Save writes it to `config[k]` and removes it from `field_mappings_extra` (pull and push; precedence unchanged). Push Field
mapping writes the seven keys and `time_field` to `config[k]`, which receivers read (`common.py:62-66`). Suggestions apply all eight keys and work
before saving. Secret fields show manifest help only, plus "Saved" or "Enter again (lost at restart)" (`secret_lost`). The per-feed Test is the C6
single check; HTTP receivers show the address with Copy. The Events role help is EVR's sentence: "Raw logs. Correlated into clusters; a cluster goes
to an investigation only when a signal fires (an allowlisted rule, a high or critical event, a baseline anomaly, a known bad address or a critical
asset), never on volume alone. The rest wait in Case Manager under Events."

### 5.6 States

| State | Behaviour and copy |
|---|---|
| Loading | `LoadingState` "Loading source"; KPI skeletons at the final height; "Loading insights" in panels; never a zero |
| Empty | "No events ingested yet."; "No polls in the last 24 hours."; "No cases from this source in 7 days."; Test: "This source has not been tested yet." with "Run test" |
| Error, partial | "Could not load <part>. Try again." with "Try again", other panels kept; a timed-out part "This figure took too long to compute." |
| Short history, key lost, stopped | "Not enough history for a usual range yet (N of 4 days)."; "Its key was lost when the backend restarted. Enter it again."; "Stopped by you." |
| Unsaved, concurrent | the leave guard and the 409 (5.2) |
| Demo | `DemoNotice`; Test over the in-memory copy; Configuration read-only; Remove and Make primary hidden |
| No permission | without `sources:manage` no Test now, Run test, Add or fixes, Configuration read-only; without `cases:read` "Case figures need the View cases permission."; without `audit:view` (5.2 History) |
| Phone 390 px | one column; strips two by two; tabs scroll; test rows stack; raw JSON scrolls in its box; no page scroll sideways |
| Dark theme | tokens only; glyph colours `success-text`, `warning-text`, `critical-text`, `info-text`, muted; usual band at 16% of `--chart-1` |

### 5.7 Explain (every computed figure)

- Sources enabled: "Sources turned on, of all configured sources." Need attention: "Sources in Error or Silent, or with a key finding."
- Events in 24 hours: "Events Agentic SOC ingested from this source in the last 24 hours, counted when read (durable hourly counters). Events outside
  your scope filters are not ingested, so the source may hold more." Demo held: "Events in the Demo copy of this source, by event time. Demo mode
  never polls it, so nothing is ingested." Sparkline: "Ingested events per hour over the last 24 hours, from the same counters."
- Cases opened: "Cases created from this source's events in the window, exact. Event activity counts too; Case Manager shows it under Events."
- Open cases: "Cases from this source not closed now, without event activity waiting in Case Manager." (without the split: "..., including event
  activity waiting in Case Manager.")
- Last test overall: "The worst result of the last stored test: a failure is a problem, a warning a warning, a group not run makes it incomplete."
- Events a minute now: "The average over the last few polls (pull) or deliveries (push). A bursty source can read 0 between bursts."
- Newest event: "The newest event time Agentic SOC has read from this source, or the arrival time for a push source."
- Usual band: "The middle half of the same hour on the previous 7 days. Shown when at least 4 of those days have data."
- Polls: "One row per poll in the audit log over the last 24 hours. Partial means a feed failed while others were read." ("At least" at 3,000.)
- Reporting hosts (C22): "Distinct host field values in the last 24 hours and 7 days; new means first seen in the last 24 hours within the 7 days;
  quiet means seen in the 7 days but not the last 24 hours. At least when more than 500 hosts exist."
- Populated percent (C12, C13): "Events in the window with a value in this field, divided by all events in the window."
- Age (C8): "Now minus the newest event time in the pattern." Feed lag: "Now minus the feed's cursor time: how far the poller has read."
- Lag p50, p95, max (C9): "Event ingested time minus event time for the newest 200 events of the last 15 minutes; half were faster than p50, 95 in
  100 faster than p95."
- Per hour and busiest hour (C10): "Events in each hour of the last 24 from an hourly histogram; per hour is the total divided by 24." Drain per hour:
  "Batch size times 64 pages a poll, times polls an hour at this interval. Without a point in time it is 10,000 events a poll."
- Alert share (C14): "Documents with event.kind alert or signal, divided by all documents in the window."
- Scope filter share (C15): "Events that pass the severity threshold, the rule lists and the live suppressions, divided by all events in the window."
- Next poll count (C16): "Events the next poll's query matches now, counted up to 10,000."
- Auth failures and deliveries (R6): "Requests refused for bad credentials since the backend started; events received in the last 24 hours from the
  counters."

## 6. Demo

- In Demo mode `client_for` returns `state._demo.elastic.client` and `.connector` for `demo-elastic` with the fake's default read-only identity.
- **Date types**: SRC adds `InMemoryESClient.log_date_fields` (4.2, default empty); EVT sets `{"@timestamp", "event.created", "event.ingested"}` on
  the Demo client in `DemoElasticSource.__init__` (R-EVT-1; INT adds the one line at merge if EVT's build did not). Without it C7 fails ("'@timestamp'
  is keyword, not a date") and the data group is skipped.
- **Expected report** with EVT's feeds (`ecs-alerts` on `logs-demo-ecs-alerts-*`, Alerts; `ecs-logs` on `logs-demo-ecs-*`, Events). Pinned exactly:
  C1 info, C2 info, C3 pass "An API key named 'agentic-soc-read', created by 'agentic-soc-reader'.", C4 pass, C5 not permitted, C16 info "Demo mode
  never polls this source into cases.", C21 pass. Set membership: C6 warn (the patterns overlap on the detection indices; pass while un-fed), C7
  pass, C11, C12, C13, C14, C15, C18, C22, C23 in {pass, warn, info}, C8 and C10 in {pass, info, warn}, C9 info (no `event.ingested`), C17 pass. The
  report and its audit rows go to the Demo stack.
- **Insights**: held volume, "Demo mode never polls this source.", cases from the Demo store by source (zero is honest), feeds, the last test.
- The five Demo push sources answer `receiver`: R1 or R4 info "Demo mode simulates this sender; no listener is bound.", R6 from the simulator ring;
  parse preview works. A real source test while Demo is on: 409 `source_demo_active`. No change to `demo_generator.py`; `demo_elastic.py` changes
  only by EVT.

## 7. Tests and acceptance

### 7.1 Backend (new files, offline, fake ES)

- `test_elastic_first_page_failure.py`: frontier page 0 raises, cursor unchanged, health Error; a late page-0 failure keeps `late_complete=False`
  and the frontier hits; truncation after progress; `last_poll_window_truncated`.
- `test_source_connection.py`: each rule of 4.1; no saved or deployment key reaches a changed or foreign endpoint (client factory and every request
  header); `credential_lost`; http with a CA; endpoint normalisation. `test_source_client_resolution.py`: `UnbuildableLogClient` through the poller,
  browse, chat log tools, rule summary and case events (`source_unavailable`); the PEM context and its setting order.
- `test_connectors_test_legacy.py`: S5 to S7, S9; the body carries `track_total_hits: 10000` (the fake answers a total either way); the `legacy`
  row. `test_es_log_methods.py`: `_ro` only. `test_fake_es_security.py`: identity, privileges, unknown names, resolve, settings, `_index` terms with
  sub-aggregations, `include_unmapped`, `log_date_fields`.
- `test_source_test_checks.py`: C1 to C18 and C21 to C23, one pass, one warn and one fail or not-permitted each; the six critique cases (read-only
  key, superuser credential, write-capable key, no index, missing time field, mapping conflict); one test per D9 privilege; an `elastic`-owned
  read-only API key passes; the dependency table; both un-fed cursor keys; a 10-feed source tests 5; `not_elasticsearch` for
  `UnsupportedProductError`, a 406 and an OpenSearch 401; a newline in a key name stays on one quoted line.
- `test_source_test_route.py`: contract, every error code and message, run id, stop rules, a stalled fake with deadlines patched to 0.2 s, rate
  limits, storage only for a clean saved run, a restart giving `complete: false`, a single-check merge with `last_rerun`, the row shape with
  `endpoint` and no secret anywhere in row or response, coalesced C6 rows, 503 on audit failure, Demo 409 and Demo report, RBAC (`sources:read`
  cannot test, a custom role denying `sources:manage`, the `cases` mask).
- `test_source_key_posture.py` (422 at create, update and secrets, one `source.key_refused` row, no source row or secret left; unknown saves; the
  saved source's finding; the refresher's single flight, TTL, startup and rebuild starts); `test_source_upsert_atomic.py` (`secrets`,
  `configured_secrets`, 409); `test_source_tests_store.py` (48 KiB trimming order, CAS retry, delete, both resets, nothing secret or valued stored).
- `test_receiver_checks.py`: R1 to R6; the listener bound 2 s after start and after a restart; the UDP nonce dropped; the TLS self-check by TCP;
  parse preview writes no ring entry, case, counter or row, gives suggestions, and a top-level webhook mapping changes its OCSF output.
- `test_source_insights.py` (168 buckets, usual band needs 4 days, role split, polls `at_least`, the mask after the cache, Demo held volume, 3 s);
  `test_source_health_reason.py` (classifier table, findings incl. `window_truncated`, a userinfo URL redacted, `secret_lost`, coverage fields, no KV
  read after the first call). Plus the catalog agreement test, the ruff fatal set and the byte-identical guards for `decide()`, `risk.py` and
  `signatures.py`.

### 7.2 Console (Vitest)

`TestPanel.test.tsx` (order, stop rules, Stop and leaving, row states, first failure scrolled once, live region, re-run, option re-runs);
`copyReport.test.ts` (every escaped character, newlines, no samples); `AddSourceFlow.test.tsx` (pull and push paths, Continue rules, "Save without a
passing test" saves turned off, D9 blocks, 422 to step 2, use deployment, discard prompt, push mapping and "Use these mappings");
`WizardSourceFlow.test.tsx` (embedded, Skip for now, Edit at step 2); `SourcePage.test.tsx` (tabs per kind, deep link, unknown tab word and id, Demo
read-only, permissions, leave guard, 409, the synthetic feed card); `SourcesList.test.tsx` (status order with key, key lost and Listening, reasons,
Last test with Changed since, sparkline, banners, one-frame load, `ListRows` at 390 px); section tests (one mappings place, migration note for
pull and push, eight suggestions, no doubled sentence, push hides feeds, address, "Enter again (lost at restart)"); the router keys; axe on the
page, the flow and the panel in both themes.

### 7.3 Acceptance (measurable)

1. A frontier first-page failure reads Error within one poll with the cursor unchanged; a late-window failure does not fail the tick.
2. A draft with a blank URL and no "This deployment's Elasticsearch connection" fails C1 "No Elasticsearch URL is set." with no network call (the
   client factory unused); a saved source with a blank URL tests the deployment's read side with C1 info.
3. No request carrying a saved key goes to a changed endpoint and none carrying the deployment key to a foreign one (factory and header
   assertions); C3 reads "Enter the API key (read-only) for this address. A saved key is never sent to a new address."
4. No index is a C6 fail; indices without events a C8 warning; zero is never a pass; counts above 10,000 read "at least".
5. On the fake: a superuser credential and a key holding any one D9 privilege each stop the run at identity, block create, update and secrets with
   422 leaving no source row and no secret, and write one `source.key_refused` row; a read-only key passes C3 and C4; a saved source with such a key
   keeps polling and reads Error with the banner.
6. Every check returns status, summary, evidence, duration and calls; a 5-feed run on the fake takes under 3 s; a stalled fake with patched
   deadlines ends with skipped checks and a C21 fail; a keyword time field produces no "The request failed." row.
7. One `source.tested` row per request (legacy included) with `run_id`, statuses, `config_hash` and `endpoint`, and no secret in the row or response.
8. A source whose key names persist and values are gone reads "Its key was lost when the backend restarted. Enter it again." and sends no other key.
9. Push: no "Connection failed" wording; the parse preview never ingests; the syslog listener stays bound; a webhook mapping round-trips and changes
   the parse preview.
10. The page opens from every Sources row (Demo included) and from `#/sources?sourceId=demo-elastic&tab=test` with the pinned Demo statuses; the
    Demo volume panel has bars; 390 px has no sideways scroll on Sources, the page, the flow and the panel.
11. The entry chunk stays within the 318,986 B budget and SRC's allocation (stamped build); `SourcePage`, `AddSourceFlow`, `WizardSourceFlow`,
    `TestPanel` and `SampleViewer` are separate lazy chunks.
12. axe 0 violations on Sources, each page tab, the Add flow and the Test panel, light and dark.
13. Smoothness on a production build over the seeded Demo, by `docs/research/2026-12-round19/sources/measure-sources.mjs` (UIX's method: the same
    observers, unthrottled, 1440x900, median of 5; results in `sources/MEASURE.md`): CLS at most 0.02 during load on `#/sources` and the source page;
    route ready at most 200 ms warm (p50); INP at most 120 ms for a tab switch, Run test (to the first "Checking" row), opening a check row, opening
    the sample viewer and switching its views.
14. Maintainer action for REC (no cluster in this sandbox): `scripts/probe_source_test.py --url ... --key-file ... [--flavour opensearch]` against a
    real 8.19 cluster (API key `_has_privileges`, the D9 names, hidden indices) and an OpenSearch cluster (`not_elasticsearch`); results in the records.

## 8. Non-negotiables

1. Every new log call is on the source's read-only client; a key only goes to the endpoint it was saved for; the management key is never used;
   privileges are proven by `_has_privileges`, never a write; too-powerful keys are refused at save (D9).
2. Every test request writes a `source.tested` row before its result is shown (pattern checks coalesced); refusals and key checks are audited.
3. No verdict, no case write; `decide()`, `risk.py`, `signatures.py` untouched. 4. The cursor is not advanced on a frontier first-page failure
   (S1); nothing else changes polling. 5. No chat change. 6. No model call. 7. Samples and values go to the Console only; the stored report holds no
   event content. 8. No enrichment. 9. Untrusted text is plain, quoted from fixed templates with controls removed. 10. No new setting; defaults keep
   today's behaviour except the fixes. 11. Backend first with offline tests (part 1), Console second. 12. One new KV namespace `source_tests`
   (D11); no index, table or dependency; upstream untouched.

## 9. File plan

### 9.1 Owns and edits

`backend/app/connectors/elastic.py` (S1, `last_poll_window_truncated`, legacy test fixes, snippet key names), `opensearch.py`, `wazuh.py` (manifest
help), `backend/app/es/base.py`, `es/client.py` (methods, S16, http TLS, `UnbuildableLogClient`, `SourceConnectionError`), `es/fake.py`,
`engine/source_health.py`, `engine/sample_analysis.py` (only if needed), the `/connectors/test`, `/sources*` (not `/sources/{id}/logs`) and
`/ingest/{id}` regions of `routes.py` (`SourceUpsert` fields next to `severity_scale_max`), `connectors/receivers/syslog.py` (S14, nonce),
`webui/src/soc/pages/Sources.tsx`, `components/SourceEditor.tsx` (retired into the sections), `components/ConnectorPicker.tsx` (step 1).

### 9.2 Narrow edits in unowned shared files (contiguous, next to related code)

`backend/app/state.py` (`es_client_for_source`, `_run_receiver` marks, the posture refresher's start), `engine/reset.py` (`_clear_source_tests`),
`constants.py` (`SOURCE_TESTS_NS`), the two audit catalogs, `webui/src/soc/router.tsx` (`DEEP_LINK_KEYS.sources`, `VIEW_KEYS.sources` within the
allocation), `pages/Wizard.tsx` (the one lazy import), `webui/src/lib/types.ts` (health and coverage fields next to `silent`).

### 9.3 New

`backend/app/models_sources.py`, `es/source_connection.py`, `engine/source_test.py`, `engine/source_insights.py`, `engine/receiver_status.py`,
`stores/source_tests.py`, `api/routes_source_test.py`, `api/routes_source_insights.py`, the 7.1 tests, `scripts/probe_source_test.py`;
`webui/src/lib/types-sources.ts`, `lib/api-sources.ts`, `webui/src/soc/sources/**` (`SourcePage.tsx`, `page/*Tab.tsx`, `page/openEvent.tsx`,
`Sparkline.tsx`, `sections/*Section.tsx`, `test/{TestPanel,CheckRow,SampleViewer}.tsx`, `test/copyReport.ts`, `test/useSourceTestRun.ts`,
`add/AddSourceFlow.tsx`, `add/WizardSourceFlow.tsx`, `add/steps/*`, `status.ts`), the 7.2 tests; `docs/research/2026-12-round19/sources/
{measure-sources.mjs, MEASURE.md, fixtures/}`. Docs: `docs/sources/{index, pull, http-syslog, queues-object-stores, feeds-mapping,
support-matrix}.md` (OpenSearch and Wazuh not readable yet; EVR's Events row) and the Test connection paragraphs of
`docs/getting-started/{first-run, quickstart}.md` and `docs/TROUBLESHOOTING.md`. Entry allocation requested: 64 B (the router entry, `VIEW_KEYS`,
the wizard's import string), measured stamped.

### 9.4 Must not touch

`engine/case_manager.py`, `risk.py`, `signatures.py`, `poller.py`, `stores/noise_counters.py` (EVR; SRC imports `_norm_bucket` and calls
`clear_source` when present), `engine/case_aggregate.py`, `engine/demo_elastic.py`, `components/SourceLogsSheet.tsx` and `components/logs/**`
(EVT), `GET /api/sources/{id}/logs`, `models.py`, `config.py`, `api-types.gen.ts` beyond `check:types` for SRC's fields, UIF's primitives, UIX's
`ui/MEASURE.md` and script.

### 9.5 Requests to other packages (through the orchestrator)

R-EVR-1 `NoiseCounters.clear_source(source_id)` (only that source's `by_source` sub-blocks). R-EVR-2 `origin_role` as a case aggregate group and
filter field (absent reads `unknown`) and a metric `event_activity_open` (EVR's `is_event_activity`). R-EVR-3 per-source `events_ingested_total`
per hour as EVR's spec defines it. R-EVT-1 the Demo date line (section 6). R-EVT-2 `EventSheet` replaces `LogEventSheet`; INT points
`openEvent.tsx` at it. R-UIX-1 Overview's "Alerts triaged" becomes "Cases opened" (EVR's ask; SRC renames it on Sources). SRC delivers to EVR:
`last_poll_window_truncated`, the `window_truncated` finding, the Events copy and feeds intro, the relabel on Sources.

## 10. Build split and cut order

- **Part 1 (backend)**: section 4, the 7.1 tests, the probe script, and `sources/fixtures/` (one JSON answer per group of the Demo run, a stopped run
  with a superuser on the fake, a receiver run, an insights answer). Must ship: S1 to S22, the resolver, C1 to C8, C11, C16, C18, the classifier,
  `source_tests`, the audit rows, D9 with the atomic save, receiver status and S14. Then C9, C10, C12 to C15, C17, C21, R1 to R6, parse preview,
  insights. Slips first: C22, C23, the Excluded view.
- **Part 2 (Console, docs)**: section 5, the 7.2 tests, the docs, `npm run gen:console-map` and the knowledge corpus check, the smoothness
  measurement, screenshots under `shots/SRC/` (list, Overview, Test with a failure open, Add flow steps 3 and 5, phone 390 px, dark, Demo report). Must
  ship: the list fixes (status words, reasons, Last test, banners, no dialog, no load shift), Overview, Test and Configuration (push Field mapping
  included), the pull Add flow with "Save without a passing test", the wizard. Then Events. Slips first: Fields, Feeds, History, push Check delivery,
  the sparkline.
- What is cut goes into known limitations in the builder's report. Part 1 hands over the routes, models, fixtures, error codes and messages, the
  classifier words and every server-authored sentence (the Console never rewrites them).

## 11. Known limitations and records

Known limitations: OpenSearch and the Wazuh indexer cannot be read through the bundled driver (S22): they save, read Error "this backend reads
Elasticsearch only", and their tests stop at identity; C19 and C20 are not built (D12); queue, broker and object-store tests stop at library,
receiver state and deliveries; certificate details are not read with verification off; a draft test is never stored; one audit row per request
(pattern checks coalesced), not per run; per-source keys are still lost at restart (ROADMAP K4), now shown as such; field, host and dataset names
show only what a test in the current page session read; reporting hosts read "at least" beyond 500 a feed; an excluded sample's filter can read
"unknown"; no AI spend per source; the Cases panel cannot open Case Manager filtered by source; the link-local refusal is the only address rule
(other internal addresses stay reachable, audited with the endpoint); `_has_privileges` for API keys, the privilege names and hidden-index matching
need the probe on 8.19.

Records need: CHANGELOG (the page, the 21-check Test, push tests and parse preview, the key rule and atomic save, S1 to S22 in plain words) with
upgrade notes (a key goes only to its own address, so a source with its own URL that relied on the deployment key reads Error until it gets one; a
source whose settings could not be used was silently reading the deployment's cluster and now reads Error; a CA on an http address is ignored; a key
lost at restart shows as lost). What's new highlights with screenshots (page, Test with options, Add flow). The limitations above. AGENTS.md (two
feature routers, 48 to 50; KV `source_tests` cleared by the sources and factory resets; `models_sources.py`, `es/source_connection.py`,
`engine/source_test.py`, `source_insights.py`, `receiver_status.py`; the read-only methods; S14, S16, S17). HANDOFF. ROADMAP: an OpenSearch read
path (basic auth, the product check, the media type), C19, C20, broker tests, source-health notifications (Silent, Error, key findings), AI spend per
source. `COMPATIBILITY.md` (OpenSearch, Wazuh), `docs/USAGE.md` and `docs/INGESTION.md` (Test connection), generated Help Center files, the
`$comment` sentence, the probe results (7.3 #14).

### 11.1 Open questions (each with the answer this spec builds on)

1. Audit granularity (amended decision): one `source.tested` row per request sharing `run_id`, C6 pattern checks coalesced per person, source and 10
   minutes; critique 2.2's one row per run could only be written after results were shown under D10.
2. Zero events (amended decision): C8 warns on indices without events, per critique 4.3; no index stays a C6 fail.
3. Demo date types (R-EVT-1): EVT sets `log_date_fields` on the Demo client and re-pins what moves; INT adds the line at merge otherwise.
4. R-EVR-1 and R-EVR-2: EVR builds them; until then SRC's delete clears no counter and Open cases carries the "includes event activity" note.
5. Entry allocation: 64 B for SRC; without it `VIEW_KEYS.sources` is dropped.
6. OpenSearch and Wazuh: honest classification this round (critique option b); the read path is a ROADMAP item.
7. SRC owns its narrow edits this round (9.2).

## 12. Critique resolution

| Id | Resolution |
|---|---|
| SRC-CR-01 | Accepted. 4.1's resolver binds keys to their endpoint (saved secrets on an equal endpoint only, the deployment key for a blank or the deployment's endpoint), used by test, poller, browse, legacy route and posture; `endpoint` in rows; tests and 7.3 #3. |
| SRC-CR-02 | Accepted. Push keeps Field mapping (top-level `config[k]`, seven keys plus `time_field`, same migration), gains a flow step and "Use these mappings" from parse preview `suggestions`; only Feeds, Feed query and Poll schedule hide for push; round-trip test. |
| SRC-CR-03 | Accepted. The fake's `log_date_fields`, set on the Demo client by EVT (R-EVT-1); section 6 pins C1 to C5, C16, C21 and asserts membership for the rest, with EVT's overlapping feeds. |
| SRC-CR-04 | Accepted, option (b): `not_elasticsearch` (product error, 406, OpenSearch 401), C3 stops honestly, saving stays possible, support matrix, limitations, ROADMAP, probe `--flavour opensearch`. Option (a) also needs the media type, unverifiable without a cluster. D9 identity branch marked defensive. |
| SRC-CR-05 | Accepted. One table (4.1) for test, poller and browse, with "This deployment's Elasticsearch connection" (`use_deployment`); 7.3 #2 names both cases. |
| SRC-CR-06 | Accepted. The synthetic feed (id `""`, `data_view_pattern`, role `legacy`, the derived cursor key) in 4.3, C14, C16, `set_pattern`, and the Feeds card with "Split into feeds"; tests read both keys. |
| SRC-CR-07 | Accepted. Only D9 blocks; other failures offer "Save without a passing test" (saved turned off); the wizard keeps "Skip for now"; Vitest. |
| SRC-CR-08 | Accepted. One atomic save (4.6) with `SourceUpsert.secrets`, one posture check, one audited write, nothing saved on 422; the secrets route stays for rotation; test. |
| SRC-CR-09 | Accepted. Resolver rule 1, `credential_lost` kind and finding, `secret_lost`, "Enter again (lost at restart)", a banner, C3 and R2 sentences; tests. |
| SRC-CR-10 | Accepted. The 4.3 dependency table with the stated sentences; C6 and C13 drop time aggregations when the time field is not a date; tests. |
| SRC-CR-11 | Accepted. One profile search per feed, exact `filters` totals, `timeout: "3s"`, `MAX_FEEDS` 5 with a feed selector, C6 and C13 combined, connection 5 s; a 10-feed test. |
| SRC-CR-12 | Accepted. The registry keeps `SourceTestCheckStored`; partial reports store `complete: false`; a single-check re-run merges with `last_rerun`; tests. |
| SRC-CR-13 | Accepted. `raise_on_first_page` for the frontier read only; tests for both reads. |
| SRC-CR-14 | Accepted. http drops CA and verification with a C1 warning; `check_hostname` before `verify_mode`; upgrade note; tests. |
| SRC-CR-15 | Accepted. `D9_INDEX` and `D9_CLUSTER` hold the critique's names plus `manage_leader_index`, `manage_data_stream_lifecycle`, `auto_configure`; unknown names dropped with an info line; service account tokens refused; per-privilege tests; the probe confirms names. |
| SRC-CR-16 | Accepted. `quote()` strips Unicode category C and U+2028/2029 before cutting; Copy report escapes the full set and maps newlines and tabs to spaces; tests. |
| SRC-CR-17 | Accepted. The legacy route writes `source.tested` (group `legacy`); all three actions carry `endpoint` and a source target; test. |
| SRC-CR-18 | Accepted. `source_health.py` redacts `last_poll_error` before serving; the classifier reads the raw text server-side; userinfo test. |
| SRC-CR-19 | Accepted. R-EVR-1 `clear_source`, called when present, otherwise no counter is cleared; `baseline_store.clear()` left alone (its sketches are per signature, not per source). |
| SRC-CR-20 | Accepted. `sources: { sourceId: navId, tab: navId }`, the tab validated in the lazy page, `VIEW_KEYS` only within a requested 64 B, the wizard's one lazy import to `WizardSourceFlow`; measured stamped. |
| SRC-CR-21 | Accepted. Events open through one adapter INT points at `EventSheet`; `events_ingested_total` fills the split; SRC delivers EVR's four asks; the Cases panel excludes event activity through R-EVR-2, with an honest note until then. |
| SRC-CR-22 | Accepted. 7.3 #13 budgets, reserved heights and a one-frame list load; SRC's own script with UIX's method and `sources/MEASURE.md`, since UIX owns `ui/MEASURE.md` and its script. |
| SRC-CR-23 | Accepted. Demo volume from the held corpus and the simulators, honest polls and cases (4.11, section 6); test. |
| SRC-CR-24 | Accepted. C22 and C23, the Excluded sample view, option re-runs, poll rows in History, the stale marker, the sparkline; notifications and cost per source to ROADMAP via REC. |
| SRC-CR-25 | Accepted. C8 warns at zero; C6 adds the data stream sentence; one row per request kept as an amended decision with coalescing (11.1). |
| SRC-CR-26 | Accepted. Section 10 states each part's must-ship set and what slips first. |
| SRC-CR-27 | Accepted. Labels from the manifest; the deployment key's remediation names TLSOC_ES_API_KEY in `.env`. |
| SRC-CR-28 | Accepted with the branch's real API: `SideSheet kind="task"` plus `SideSheetContent width="xl"` (no `size` prop); "Demo mode" spelling; `DemoNotice` children without the prefix. |
| SRC-CR-29 | Accepted. 5.7 covers every listed figure and the new ones. |
| SRC-CR-30 | Accepted. 168 hourly buckets; the Console sums per viewer-zone day and prints the zone; C10's server sentences use rolling 24-hour periods. |
| SRC-CR-31 | Accepted. The `cases` mask after the cache read, the stack in the key, posture and counter and report reads cached; tests. |
| SRC-CR-32 | Accepted. 4.7 lists every code and message in the `detail` shape, adds `source_test_feed_unknown`, allows testing a turned-off source, rate-limits parse preview. |
| SRC-CR-33 | Accepted. Stop and leaving (5.3), the leave guard (5.2), `expected_updated_at` with 409 (4.6), the short-history sentence. |
| SRC-CR-34 | Accepted. Pattern checks on blur or "Check pattern", their rows coalesced per person, source and 10 minutes. |
| SRC-CR-35 | Accepted. R5 wording, R6 from `events_24h`, an Event per start, a TCP-only self-check for TLS; tests. |
| SRC-CR-36 | Accepted. RBAC and custom-role tests, patched deadlines, the S5 body assertion, `UnbuildableLogClient` through chat, rule summary and case events; 7.3 #14 a maintainer action. |
| SRC-CR-37 | Accepted. SRC leaves `/sources/{id}/logs` alone; shared sections; first-run, quickstart, troubleshooting and support matrix in SRC's docs; USAGE and INGESTION to REC. |
| SRC-CR-38 | Accepted, slightly wider: C1 refuses any literal or resolved address in `169.254.0.0/16` and `fd00:ec2::254`; the endpoint is audited. |
| SRC-CR-39 | Accepted. The refresher also starts 60 s after startup and after every `rebuild_log_source`, within the TTL; tested. |
