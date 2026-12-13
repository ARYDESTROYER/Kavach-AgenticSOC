# Round 19 SRC: hand-off from part 1 (backend) to part 2 (Console and docs)

Branch `r19/src`, cut from `c7088cbd`. Part 1 built sources SPEC section 4, the 7.1 tests, `scripts/probe_source_test.py` and
`fixtures/`, plus the backend side of DECISIONS D40 (EVR's requests). Nothing in `webui/src/soc/**` was written except the two
audit catalog entries; the Console is yours. Every sentence below is served by the backend and the Console renders it as plain
text without rewriting it (#9): values inside a sentence are already quoted by `engine/source_test.quote` (controls and U+2028
and U+2029 removed, cut to 120 characters, single quotes).

## 1. What exists

| Area | Where | Notes |
|---|---|---|
| Connection resolver (4.1 rules 0 to 5) | `backend/app/es/source_connection.py` | `resolve_source_connection(...)` returns a `SourceConnection` (kind `demo`, `deployment` or `own`, `endpoint`, `key_origin`, `tls_ignored`, `problem`, `lost_secrets`, `sends_key`). A key is only sent to the address it was saved for. |
| Unbuildable clients (S3, S16, S21) | `backend/app/es/client.py` | `SourceConnectionError(kind, sentence)`, `UnbuildableLogClient` (every read raises it), `_tls_options` (http drops a CA; a PEM CA builds an `ssl` context; a bad PEM is `settings_unusable`). `state.es_client_for_source` never falls back to the shared client. |
| Read-only client methods (4.2) | `es/base.py`, `es/client.py`, `es/fake.py` | `info_logs`, `authenticate_logs`, `authinfo_logs`, `has_privileges_logs`, `resolve_index_logs`, `index_settings_logs`, `field_caps_logs(include_unmapped=)`. All on `_ro` (#1); `_has_privileges` proves access, nothing writes. |
| The stepped test (4.3, 4.4) | `backend/app/engine/source_test.py` | Groups `connection` (C1, C2), `identity` (C3, C4, C5), `indices` (C11, C7, C6, C12, C13), `data` (C8, C9, C10, C14, C15, C18, C22, C23), `preview` (C16, C17, C21). The classifier, the run registry, stop rules, deadlines and the stored-report trimming live here. |
| Receivers (4.5) | `engine/receiver_test.py`, `engine/receiver_status.py`, `connectors/receivers/syslog.py` | Group `receiver`: R1 endpoint, R2 authentication, R3 signed request (HTTP receivers), R4 listener (syslog), R5 consumer (queues, brokers, object stores), R6 recent deliveries. S14 fixed: the syslog listener stays bound. The UDP self-check nonce never reaches ingest. Parse preview is `receiver_test.parse_preview`. |
| Key posture and the atomic save (4.6, D9) | `engine/source_posture.py`, `api/routes_source_test.py` (`check_key_before_save`), `api/routes.py` | A too-powerful key is refused at create, update and secrets with one `source.key_refused` row; nothing is written. A refresher re-checks saved keys every 6 hours (60 s after start, single flight, never in Demo). |
| Storage (4.9) | `backend/app/stores/source_tests.py`, `constants.SOURCE_TESTS_NS` | KV namespace `source_tests`, one document per source (key `s-` plus 40 hex), 48 KiB cap with the trimming order, CAS. Cleared by the sources reset (tier 2) and the factory reset (purge). No index, no table. |
| Audit (4.10) | `audit/event_categories.json`, `webui/src/soc/components/audit/events.ts` | `source.tested` (config), `source.key_refused` (config), `source.key_checked` (system), after `source.secrets_updated`. INT adds the Round 19 `$comment` sentence. |
| Insights and health (4.11) | `engine/source_insights.py`, `engine/source_health.py`, `api/routes_source_insights.py` | Volume, polls, cases, feeds, last test, key posture, receiver state; health rows gain findings and redacted errors (S18). |
| Routes | `api/routes_source_test.py`, `api/routes_source_insights.py` | Two new feature routers (48 to 50). |
| Wire types | `webui/src/lib/types-sources.ts` (new), `webui/src/lib/types.ts` | `types.ts`: `SourceHealthRow` and `SourceCoverage` additions next to `silent`. `openapi.json` and `api-types.gen.ts` regenerated; `npm run check:types` reports no drift. |
| Probe | `scripts/probe_source_test.py` | Runs the five groups as a draft against a real cluster; nothing saved or audited; `--json`. |
| Fixtures | `docs/research/2026-12-round19/sources/fixtures/` | Section 3. |

S1 to S22 (SPEC 2.2): the backend parts of all 22 are done. S11 and S12 are Console work (yours). S8's backend half is the
receiver group; the Console must stop showing push receivers as "Connection failed".

## 2. Routes and wire shapes

All errors are FastAPI `detail: {code, message, ...}`.

### 2.1 `POST /api/sources/test` (`sources:manage`)

Request `SourceTestRequest` (extra fields refused):

```json
{
  "run_id": "dddddddddddddddddddddddddddddddd",
  "group": "identity",
  "check": null,
  "source_id": "corp",
  "source_type": null,
  "config": {},
  "secrets": {},
  "options": {"window": "24h", "sample_size": 5, "sample_view": "read", "scope_filters": true,
              "feed_id": null, "use_deployment": false, "patterns": null}
}
```

- `run_id`: 32 lowercase hex, the same for every group of one run; absent, the server makes one and returns it.
- `check`: `C1` to `C18`, `C21` to `C23`, `R1` to `R6`; re-runs one check. A check outside the group: 422.
- A saved source: `source_id` and nothing else. A draft: `source_type`, `config` and `secrets` (an edited saved source sends
  `source_id` plus the changed `config` and `secrets`; it is then a draft and is not stored).
- `options.window` `15m`, `1h`, `24h`, `7d`; `sample_size` 5, 20, 50; `sample_view` `read` or `excluded` (the Excluded view:
  samples the scope filters drop, each with `excluded_by`); `feed_id` `""` is an un-fed source's synthetic feed "All data";
  `use_deployment` is the Add flow's "This deployment's Elasticsearch connection"; `patterns` (at most 10) replaces the feed
  patterns for one C6 check (the Add flow's "Check pattern").

Response `SourceTestGroupResult`, for example the Demo identity group
(`fixtures/demo-elastic-with-dates-identity.json`):

```json
{
  "run_id": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", "group": "identity",
  "source_id": "demo-elastic", "source_name": "Elasticsearch (ECS logs)", "source_type": "elasticsearch",
  "endpoint": null, "draft": false, "demo": true,
  "started_at": "2026-12-13T03:20:50.3+00:00", "finished_at": "2026-12-13T03:20:50.3+00:00", "duration_ms": 1,
  "checks": [
    {"id": "C3", "group": "identity", "title": "Identity", "status": "pass",
     "summary": "An API key named 'agentic-soc-read', created by 'agentic-soc-reader'.",
     "remediation": null, "evidence": {"...": "..."}, "calls": [{"method": "GET", "path": "/_security/_authenticate",
     "body": null, "duration_ms": 0, "status": 200, "timed_out": false}], "fixes": [], "duration_ms": 0},
    {"id": "C4", "status": "pass", "summary": "Read only: the key can read every feed pattern and cannot write, delete or manage anything."},
    {"id": "C5", "status": "not_permitted", "summary": "The version is not visible to a read-only key. That is expected."}
  ],
  "feeds_tested": [""], "feeds_more": 0, "stop": false, "stop_reason": null, "stored": false, "suggestions": null
}
```

- `status`: `pass`, `warn`, `fail`, `not_permitted`, `skipped`, `info`.
- `calls`: the requests a check sent, at most 6, bodies at most 8 KiB, never a header or a secret. Show them under "What it ran".
- `fixes`: one-click fixes, `{kind, feed_id, field, value, label}` with `kind` one of `set_time_field`, `set_feed_role`,
  `set_mapping`, `set_severity_scale`, `set_pattern`. Apply them to the draft; never save on their own.
- `suggestions` (data group): `{time_field, roles {feed_id: alerts|events}, mappings {user_field: path...}, severity_scale_max,
  patterns}`.
- `stop: true` ends the run: the Console must not send later groups. `stop_reason` is one of the stop sentences (section 4.2).
- `stored: true` only for a saved source with no draft change, once the run's last group (`preview`, or `receiver`, or a stop)
  ran; a single-check re-run merges into the stored report when the configuration hash matches.
- `feeds_tested` lists at most 5 feed ids (`MAX_FEEDS`), `feeds_more` how many were left out.

Evidence keys worth drawing (all in the fixtures): C7 `{configured, date_fields, family, indices_total, indices_with}`; C10
`{hourly[], peak, per_minute, total_24h, total_7d, usual_24h, quiet_hours, periods_with_data, interval_s, drain_per_hour_pit,
drain_per_hour_offset}`; C11 `{by_family, conflicts, conflicts_more, mapped_conflicts, text_only_mapped, total}`; C12 `{kinds,
window_total}`; C18 `{view, feeds, samples[]}` where a sample is `{feed_id, id, index, fields[{path, family, value}], ocsf{...},
raw (16 KiB at most), excluded_by?}`; C21 `{calls, slowest, partial_run}`; C22 `{field, hosts_24h, hosts_7d, new_24h, new_count,
quiet[], quiet_count, at_least}`.

### 2.2 `GET /api/sources/{id}/test` (`sources:read`)

The stored `SourceTestReport` (`fixtures/demo-elastic-with-dates-report.json`): `schema_version` 1, `source_id`, `run_id`,
`actor`, `started_at`, `finished_at`, `source_type`, `endpoint`, `config_hash` (16 hex), `complete`, `overall` (`ready`,
`warnings`, `problems`, `incomplete`), `counts {pass, warn, fail, not_permitted, skipped, info}`, `checks[]` (the stored check:
`id, group, title, status, summary, remediation, duration_ms, metrics`, where `metrics` holds numbers and flags only), and
`last_rerun {check, at, actor}` or null. No samples, values, field names beyond the sentence, host names or calls are stored:
C22's and C23's stored summaries drop the names their live summaries list. A run the registry lost (a restart) is stored with
`complete: false`. Compare `config_hash` with the health row's `config_hash` to mark a report stale.

### 2.3 `POST /api/sources/parse-preview` (`sources:manage`)

Request `ReceiverParseRequest` `{source_id?, source_type?, config {}, payload (at most 262,144 characters), content_type?}`.
Response `ReceiverParseResult` (`fixtures/parse-preview-webhook.json`):

```json
{"format": "auto", "records": 1, "truncated": false, "error": null,
 "events": [{"ocsf": {"class_name": null, "severity_id": 4, "time": 0, "message": "login failed",
             "src_ip": "10.0.0.9", "user": "bob", "host": null, "rule": null},
             "filled": ["category_uid", "class_uid", "severity_id", "message", "src_endpoint.ip", "actor_user.name"],
             "unmapped_keys": []}],
 "suggestions": {"message_field": "message", "severity_field": "event.severity", "source_ip_field": "source.ip",
                 "user_field": "user.name"}}
```

At most 20 events. Nothing is ingested, stored or audited. A `config` mapping changes the output, so Field mapping can show the
effect before saving. Shares the per-person test limits.

### 2.4 `GET /api/sources/{id}/insights` (`sources:read`; the `cases` block also `cases:read`)

`SourceInsights` (`fixtures/demo-elastic-insights.json`): `source_id`, `generated_at`, `demo`, and

- `volume {available, reason, unit: "ingested"|"held", buckets[168] {start, count, usual_low, usual_mid, usual_high, alerts,
  events}, total_24h, total_7d, history_days, role_split {available, complete}}`. The usual band fills only the last 24 buckets
  and only with 4 or more days of the same hour; `alerts` and `events` fill once EVR's `events_ingested_total` is present.
- `polls {available, reason, ticks, success, partial, failure, at_least, last_failure_at, last_failure, hourly[24]}`; Demo
  `{available: false, reason: "demo_never_polled"}`.
- `cases {available, reason, zone, opened_7d, open_now, event_activity_open, auto_closed_7d, by_verdict {}, per_day[7] {day,
  count, auto_closed, open_now}, by_origin, exact}`. `day` is the aggregate engine's calendar label ("13 Dec 2026") in `zone`.
  Without `cases:read`: `{available: false, reason: "no_permission"}`. `by_origin` and `event_activity_open` stay null until
  EVR's `origin_role` aggregate field exists; then Open cases is `open_now - event_activity_open`. As built after the integration
  review (DEMO-10): `open_now` and `event_activity_open` are window-exempt stocks (every open case of the source, whenever it was
  opened), while `opened_7d`, `auto_closed_7d`, `by_origin` and `per_day` stay 7-day counts.
- `feeds[] {feed_id, pattern, label, role, enabled, auto_investigate, interval_s, cursor_key, cursor_millis, lag_seconds}`;
  an un-fed source lists the synthetic feed `""` "All data".
- `last_test {actor, finished_at, overall, counts, config_hash, complete, stale, hosts_24h, hosts_quiet}` or null.
- `key_posture` (`SourceKeyPosture {status: ok|too_powerful|unknown, reasons[], sentence, checked_at, via: test|check|save}`) or
  null; `receiver` (`ReceiverStatus {state, since, error, restarts, bound, auth_failures}`) or null.

A late part answers `{available: false, reason: "timeout"}` (2 s a part). Cached 30 s per stack and source.

### 2.5 Changed routes

- `GET /api/sources/health`: each row adds `poll_error_kind`, `status_reason`, `findings[] {level: error|warning, code,
  sentence}`, `secret_lost[]` (secret names whose value was lost at restart), `key_posture`, `last_test`, `config_hash`,
  `receiver`, `events_24h`, `volume_24h[24]` and `volume_unit` (`ingested`, or `held` for `demo-elastic`). `last_poll_error`
  is redacted and cut to 500 (S18). See `fixtures/demo-sources-health.json`.
- `GET /api/sources/coverage` adds `events_24h` and `cases_opened_24h` (R-UIX-1: show "Cases opened", not "Alerts triaged").
- `POST /api/sources`: request adds `secrets {name: value|null}` (saved in the same audited write, S17 safe) and
  `expected_updated_at` (409 `source_changed` with `updated_at` when someone saved since). Response adds `key_check` `{status,
  sentence}` or null (null when the connection did not change, so no key check ran).
- `POST /api/sources/{id}/secrets`: response adds `key_check`; adds 422 `source_key_too_powerful`.
- `DELETE /api/sources/{id}`: deletes the stored report and the posture and calls EVR's `clear_source(id)` when it exists
  (otherwise no counter is cleared, S19).
- `POST /api/connectors/test`: unchanged shape `{ok, message, detail?}`, now resolved like a source, audited with group
  `legacy`, and marked deprecated in OpenAPI. The Console should move to `POST /api/sources/test`.
- `POST /api/ingest/{id}`: a credential failure counts into `receiver.auth_failures` (R6 warns).

## 3. Fixtures

`fixtures/` (pretty JSON, sorted keys):

- `demo-elastic-{connection,identity,indices,data,preview}.json`, `demo-elastic-report.json`, `demo-elastic-insights.json`,
  `demo-sources-health.json`, `demo-sources-coverage.json`, `demo-receiver-demo-splunk.json`, `demo-receiver-demo-syslog.json`:
  captured from the running seeded Demo (`./scripts/run-demo.sh`, ports 18541 and 15541) as served on this branch, which does
  not yet carry EVT's date line: C7 fails ("'@timestamp' is keyword, not a date"), the data group reads "Not run" and the
  report is `problems`. This is the state SPEC section 6 predicts before integration.
- `demo-elastic-with-dates-*.json`: the same run through `TestClient` with `log_date_fields` set on the Demo client as EVT's
  R-EVT-1 line sets it: C1 info, C2 info, C3 pass, C4 pass, C5 not permitted, C11 pass, C7 pass, C6 pass, C12 pass, C13 warn,
  C8 warn, C9 info, C10 pass, C14 info, C15 info, C18 warn, C22 warn, C23 pass, C16 info, C17 pass, C21 pass; `overall`
  `warnings`. Once EVT's feeds land, C6 warns (the patterns overlap) and C14 speaks per feed.
- `fake-superuser-identity-stopped.json`: a draft on the fake as the `elastic` superuser: C3 fails "This credential is the elastic
  superuser.", C4 and C5 "Not run: fix the key first.", `stop: true`, `stop_reason` "This key has more access than Agentic SOC
  allows. Replace it, then test again."
- `fake-save-refused-superuser.json`: the 422 for saving that source:

```json
{"detail": {"code": "source_key_too_powerful", "message": "This key has more access than Agentic SOC allows.",
            "findings": ["This credential is the elastic superuser."],
            "remediation": "Set TLSOC_ES_API_KEY in the deployment's .env file to a read-only key and restart the backend."}}
```

- `parse-preview-webhook.json`: section 2.3.

Regenerate: the live set by logging in as Admin and calling the routes; the offline set with a `TestClient` over
`tests/test_source_test_route._build_app` (the Demo test in that file shows the pattern).

## 4. Error codes and fixed sentences

### 4.1 Route errors

| Status | Code | Message |
|---|---|---|
| 400 | `source_type_unknown` | This connector type is not known. |
| 404 | `source_not_found` | This source does not exist or was removed. |
| 404 | `source_test_none` | This source has not been tested. |
| 409 | `source_demo_active` | Turn Demo mode off to test a real source. |
| 409 | `source_changed` | Someone changed this source after you opened it. Reload it to see their changes. (plus `updated_at`) |
| 413 | `source_test_too_large` | This test request is too large. |
| 422 | `source_test_check_unknown` | This check is not part of that group. |
| 422 | `source_test_group_mismatch` | That group does not apply to this kind of source. |
| 422 | `source_test_feed_unknown` | This source has no feed with that id. |
| 422 | `source_not_receiver` | Parse preview applies to push sources only. |
| 422 | `source_key_too_powerful` | This key has more access than Agentic SOC allows. (plus `findings[]`, `remediation`) |
| 422 | `source_key_required` | Enter the API key (read-only) for this address. A saved key is never sent to a new address. (plus `source_id`; review fix round, S17) |
| 429 | `source_test_busy` | Too many tests at once. Try again shortly. (`Retry-After` header; 2 at once and 30 a minute per person, 4 at once per process) |
| 503 | `audit_unavailable` | The test ran but could not be recorded, so its result is not shown. |

### 4.2 Stop and not-run sentences

Stops: "Fix the connection, then test again.", "Fix the key, then test again.", "This backend cannot read this server yet.",
"This key has more access than Agentic SOC allows. Replace it, then test again.", "No index matches. Fix the patterns, then test
again." Not run: "Not run: fix the connection first.", "Not run: fix the key first.", "Not run: the test's time limit was
reached.", "This client cannot run this check.", "Field types are not visible to this key." Receivers: "Not run: fix the
authentication first."

### 4.3 The classifier (`poll_error_kind`, `detail.error_kind`, the C2 and C3 failures)

| Kind | Sentence |
|---|---|
| `dns` | The host name could not be resolved. |
| `refused` | The server refused the connection. |
| `timeout` | The server did not answer in time. |
| `tls_untrusted` | The server's certificate is not trusted by this backend. |
| `tls_hostname` | The certificate does not name this host. |
| `tls_expired` | The server's certificate has expired. |
| `tls_other` | The TLS handshake failed. |
| `unauthorized` | The key was rejected (HTTP 401). |
| `forbidden` | The key may not read these indices (HTTP 403). |
| `credential_missing` | No key is saved for this address. |
| `credential_lost` | Its key was lost when the backend restarted. Enter it again. |
| `not_elasticsearch` | The server answered, but this backend reads Elasticsearch only. It cannot read OpenSearch or the Wazuh indexer yet. |
| `address_reserved` | This address is link-local, the range cloud metadata services use, so it is not contacted. |
| `not_found` | The index or endpoint was not found (HTTP 404). |
| `settings_unusable` | The connection settings cannot be used. |
| `other` | The request failed. |

Resolver problems (C1 fails with these): `url_missing` "No <URL label> is set."; `address_changed` "Enter the <key label> for
this address. A saved key is never sent to a new address."; `credential_missing`; `credential_lost`; `address_reserved`;
`settings_unusable` "The connection settings cannot be used: <redacted reason>."

### 4.4 Health findings and key posture

Findings: error `key_too_powerful` "Its key has more access than Agentic SOC allows."; error `credential_lost` "Its key was lost
when the backend restarted. Enter it again."; error `not_elasticsearch` (the classifier sentence); error `poll_failed` (the
classifier sentence, else "The last poll failed."); error `receiver_retrying` "The listener could not start." (syslog) or "The
consumer keeps failing and retrying."; warning `window_truncated` "The last correlation read stopped at the page limit, so
thresholds saw part of the window."; warning `events_role_alerts` (C14's stored sentence, section 5 item 11). The first finding
also becomes the row's `status_reason`.

Posture sentences: "Its key is read only.", "Its key has more access than Agentic SOC allows.", "Its key's access could not be
checked.", "No key goes out, so its access was not checked."

### 4.5 Check sentences

Every check's `summary` and `remediation` come from `engine/source_test.py` (C1 to C23) and `engine/receiver_test.py` (R1 to
R6); the fixtures show the common ones. Titles: C1 URL, C2 Reach and TLS, C3 Identity, C4 Privileges, C5 Cluster and version, C6
Index resolution, C7 Time field, C8 Freshness, C9 Ingestion lag, C10 Volume, C11 Field capabilities, C12 Entity coverage, C13
Mapping coverage, C14 Alerts versus events, C15 Scope filters, C16 Poll preview, C17 Point in time and window, C18 Sample events,
C21 Latency, C22 Reporting hosts, C23 Datasets, R1 Endpoint, R2 Authentication, R3 Signed request, R4 Listener, R5 Consumer, R6
Recent deliveries. Group words for headings and the audit summary: "the connection", "identity and privileges", "indices and
fields", "data and samples", "the poll preview", "the receiver".

## 5. Deviations from the spec, each with its reason

1. C1 and C2 for the deployment's in-memory client (the offline profile) are `info` "The deployment's connection is held in
   memory, so there is no network to reach."; in Demo "Demo mode reads an in-memory copy, so there is no address to check." and
   "... no network to reach." There is no address to reach, so a pass would claim a check that did not happen.
2. A C3 stop skips C4 and C5 with "Not run: fix the key first." (the spec names the stop, not the not-run sentence).
3. C4 when `_has_privileges` answers 403: `warn` "This key may not check its own privileges, so its access is not proven." (D9:
   not permitted is a warning, and the save check reads it as `unknown`, never refused).
4. C13 is `info` when the window holds no events (a percentage of zero events is not a finding; C8 already warns).
5. C16 spends one extra count per never-polled feed to say how many older events the first poll leaves behind, beyond the
   9-call budget; it is bounded by `MAX_FEEDS`.
6. The legacy `/api/connectors/test` builds a draft's client through `state.es_client_for_source` on a resolved
   `SourceInstance`, so it gets the same resolver, TLS handling and `UnbuildableLogClient` as the new route.
7. The D9 check at save resolves a blank URL as the deployment's connection (`use_deployment=True`): that is what the saved
   source will read, so that is the key that must be proven read only.
8. Deleting a stored report blanks the document (the KV has no delete); a blank reads as "not tested".
9. `key_check` is null when a save did not change the connection: no key check ran, so none is reported.
10. The Demo push sources answer the receiver group with R1, or R4 for the syslog simulator, `info` "Demo mode simulates this
    sender; no listener is bound.", and R6 from the simulator ring. Their report is stored in the Demo stack.
11. Health adds a warning finding `events_role_alerts` (from the stored C14 when an Events feed is half or more alerts, the EVR
    wording of D40). The spec names the C14 warning; the finding lets the list show it without a test in the page session.
12. `engine/source_health.py`: an un-fed source's cursor key was built with a feed id; it is now built without one, so lag and
    the last poll read the cursor the poller writes.
13. The key-posture refresher runs only in a served backend (or with `source_posture.FORCE_REFRESH` in tests), never in Demo;
    a TestClient app does not start it.
14. Stored C22 and C23 summaries drop host and dataset names (4.9: no names beyond the sentence); the live response keeps them.
15. C18 sample `fields[].family` is null for a field the data group's field-capabilities call did not ask for (the data group
    does not re-read all field caps; C11 holds the full list).
16. C14's fix on an un-fed source is `{kind: "set_feed_role", feed_id: "", value: "events", label: "Split into feeds"}`: the
    Console turns it into creating an Alerts feed and an Events feed, not a role on the synthetic feed.
17. R6 reads "under a minute ago" below one minute and counts in hours from 120 minutes. All sentences count in the singular
    for one (`plural()`).
18. Per-source clients log the pre-existing "management key" warning once per build; unchanged, harmless, noted.

## 6. Cut or left to others

- C19 and C20 are not built (D12, SPEC 11).
- OpenSearch and the Wazuh indexer: honest `not_elasticsearch` (D37); a read path is a ROADMAP item.
- `ev.role_declared` in `_tag_events` is EVR's (D41); SRC left it.
- The Demo date line (`log_date_fields` on the Demo client) is EVT's R-EVT-1; INT adds it if EVT did not. Without it the live
  Demo reads C7 fail.
- EVR's `clear_source`, `origin_role` and `event_activity_open` are read only when present (guarded with `getattr` and the
  aggregate field list), so part 1 runs before and after EVR merges.
- Queue, broker and object-store tests stop at library, receiver state and deliveries (R5, R6).

## 7. What part 2 must do

1. Console section 5: the Sources list fixes (status words from `status_reason` and `findings`, no "Connection failed" on push
   receivers, Last test from `last_test`, the key and lost-key banners, no dialog, no load shift; "Cases opened" from
   `cases_opened_24h`), the source page (`#/sources?sourceId=<id>&tab=<tab>`: Overview from insights, Test, Configuration,
   Events, then Fields, Feeds, History), the Test panel (groups in `GROUP_ORDER`, one `run_id` per run, stop on `stop: true`,
   re-run one check with `check`, the calls under "What it ran", fixes applied to the draft, Copy report), the Add flow with
   "Save without a passing test", and the wizard's one lazy import (`pages/Wizard.tsx`).
2. Use the new save fields: send `expected_updated_at` and handle 409 `source_changed`; send `secrets` with the save; show
   `key_check` and the 422 `source_key_too_powerful` findings and remediation in place.
3. Render every server sentence as text. Never compose a sentence from evidence; use evidence for drawings (C10's hourly bars,
   C22's host lists, C18's samples) and Explain panels (every figure: volume, usual band, lag, counts).
4. Calls in `webui/src/lib/api-sources.ts` (new), types from `lib/types-sources.ts`; keep `types.ts` additions where they are.
5. D40 UI items: the feed role a required choice, the "Role not declared" badge, mode-aware Events help.
6. The 7.2 tests, the docs (`docs/sources/**`, the Test connection paragraphs, `TROUBLESHOOTING.md`), `npm run
   gen:console-map` and the knowledge corpus check, `measure-sources.mjs` and `MEASURE.md`, screenshots under `shots/SRC/`, the
   router keys (`DEEP_LINK_KEYS.sources`, `VIEW_KEYS.sources`), within the 64 B entry allocation.
7. Records (for INT): CHANGELOG with the upgrade notes of D38 (a key goes only to its own address; a source that relied on the
   deployment key with its own URL now reads Error until it gets one; a source whose settings could not be used read the
   deployment's cluster and now reads Error; a CA on an http address is ignored; a key lost at restart shows as lost), AGENTS.md
   (routers 48 to 50, KV `source_tests`, the new modules), ROADMAP (OpenSearch read path, C19, C20, broker tests, source-health
   notifications, AI spend per source), known limitations (SPEC 11), the probe results once a maintainer runs
   `scripts/probe_source_test.py` against 8.19 and OpenSearch.

## 8. Review fix round (2026-12-13)

Two independent reviews (contract and experience) reported 29 findings; what changed, for INT and the records:

- **S17 on save (#1).** `POST /api/sources` refuses an address change (scheme, host or port; a blank URL is the deployment's
  address) of a source with a saved key unless the same save carries a new key or clears it (`422 source_key_required`,
  nothing written); `PUT /api/settings` refuses the same move (a settings write cannot carry a key). The Console asks for
  the key on Configuration before it sends anything, and choosing the deployment's connection clears the saved key in the
  save (`secrets: {es_api_key: null}`). Helpers in `routes_source_test.py` (`key_left_at_old_address`).
- **A source save never re-points the deployment (X1).** `sources/save.ts` no longer calls `POST /api/setup/secrets` for a
  primary source: each source with its own URL has its own client (D38), and wiring the deployment from a source save
  could move the deployment's own state store to another cluster (the reviewer's live lockout).
- **Audit.** A rotated secret through the atomic save records its name in `changes` and the summary
  (`audited_prefs_write(extra_changes=...)`, a new optional parameter in `audit/prefs_write.py`); "Check pattern" rows
  coalesce per person, source, endpoint and configuration hash; the legacy `POST /api/connectors/test` answers `409
  source_demo_active` while Demo is on, before any read.
- **Demo.** Parse preview works for all five Demo push sources (the receiver the simulator stands for); their insights,
  health `events_24h`/`volume_24h` and R6 count the simulator's held events by event time, so the three agree; their
  Configuration is a read-only summary (`page/DemoSourceSummary.tsx`); the Overview's Demo notice says which kind it is.
- **Figures.** The source Cases panel counts one aligned window of seven whole days (per day, total, open and verdicts add
  up), verdicts in words with an Explain on the verdicts and the per-day bars; the classifier reads the bundled driver's
  refused connection as `refused`; C23 names the field it counted ("5 modules (event.module)"); the sample viewer's
  Normalised view shows the class and the severity (`ocsf.class_uid`, `severity_id`, `severity` word); R3 says "An unsigned
  test request" for authentication none and the Check delivery `curl` sends the header the receiver expects.
- **Test panel.** A check re-run from the stored report is laid over it (the other rows stay, the reading is the merged
  set's); the Add flow tests the draft as it is now (a fix in the Test step reaches "Test again"); a run dropped by a remount
  (React StrictMode on the dev server) runs again; a stopped run is not stored (the server checks the request was dropped);
  the Waiting row is no longer dimmed below AA; the 120 ms row fade is generated (`[animation-duration:120ms]`).
- **Process cache.** The key check cache is cleared by the sources and factory resets and on every new source.
- **Acceptance 13 is not met on this branch** (route from What's new to Sources 209 to 253 ms against 200 ms, RouteMotion);
  see `MEASURE.md`. INT re-runs `measure-sources.mjs` on the merged tree; otherwise the records list it.

