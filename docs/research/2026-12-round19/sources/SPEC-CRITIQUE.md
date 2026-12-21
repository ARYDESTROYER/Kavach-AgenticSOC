# Round 19 SRC: independent critique of the sources spec

Critic for package SRC, Round 19. Read only: the spec (`docs/research/2026-12-round19/sources/SPEC.md`) and every other
repository file were left unchanged; this file is the only one written. Base `claude/round19` at `c8cf92ca`, plus the
UIF branch `r19/uif` at `3aa7581b` (read for the primitives the spec names) and the sibling specs EVT
(`events/SPEC.md`), EVR (`events-routing/SPEC.md`) and UIX (`ui/SPEC.md`) for cross-package contracts.

Method: every row of the spec's section 2.1 "Facts" table was re-read at its cited lines; the driver behaviour the
spec relies on was reproduced with the installed `elasticsearch` 8.12.1 and `elastic_transport` 8.19.1 in
`backend/.venv`; the Demo claims were reproduced by constructing `DemoElasticSource(1337)` directly and reading its
in-memory client (no Demo server was needed, so ports 18522 and 15522 were not used). Labels: **[V]** verified by
reading or reproducing; **[I]** inference.

## 0. Verdict

The spec is detailed, mostly accurate on today's code, conformant with D9 to D12, and close to buildable. Its section
2.1 citations hold (a few lines of drift at most). But four things are wrong or unsafe and must change before the
build starts:

1. The test (old and new) sends a source's saved key, or the deployment's read key, to whatever URL the draft names;
   the spec builds on that merge and makes the test run by itself in the Add flow.
2. Removing the Advanced mapping inputs and hiding Field mapping for push receivers deletes the only mapping editor
   push sources have.
3. The promised Demo report cannot come out as written: the fake reports `@timestamp` as `keyword` (C7 fails), the Demo
   source has no feeds, and EVT's corpus changes its feeds.
4. OpenSearch and Wazuh cannot pass any authenticated check through `elasticsearch` 8.12.1 (product check, `ApiKey`
   header only), and the new Add flow would block saving them.

Twenty-two further findings are major (a builder would have to decide them, or the operator would see less than asked),
and thirteen are minor. With the fixes below, the spec meets the operator's words; without the under-delivery fixes
(SRC-CR-24), "very detailed", "better data and insights" and "show exactly what it sees" are met only partly.

## 1. Findings

Severity: **blocker** wrong or unsafe; **major** missing something the operator asked for or a builder needs;
**minor**. Every finding has a concrete fix.

### Blockers

**SRC-CR-01 (blocker, security, #1 and #10). Saved secrets and the deployment key follow a changed URL.**
- Evidence [V]: the test merges `saved.config`, the draft config, the **saved secrets**, then the draft secrets
  (`backend/app/api/routes.py:922-927`, line 924 `**(state.secrets.source_secrets(saved.id) if saved else {})`), so a
  draft that changes only `es_url` sends the saved key to the new host.
- `_source_es_overrides` adds only the keys present (`backend/app/state.py:4749-4762`), and
  `RealESClient(self.secrets.model_copy(update=overrides))` (`state.py:3364`) keeps `secrets.es_api_key`, which
  `client.py:79` sends as `api_key`. So a source or draft with its own URL and no key of its own sends the
  **deployment's** `ES_API_KEY` to that URL.
- The spec keeps both: section 2.1 lists the merge as a fact to build on; C3 says "no key and nothing inherited";
  the 4.6 posture runs "when a key is available (saved or env-inherited)"; and the Add flow step 3 runs the test by
  itself.
- Effect: a person with `sources:manage` can read any write-only secret by pointing a draft at a host they control and
  pressing Test (or, in the new flow, by typing a URL). Secrets are meant to be shown only as "configured".
- Fix: bind credentials to their address.
  - Saved secrets merge only when the effective `es_url` equals the saved `es_url` (normalised scheme, host and port).
  - The deployment key is inherited only when the effective URL is blank or equals `secrets.es_url`.
  - Otherwise C3 fails with "Enter the API key for this address; a saved key is never sent to a new address." and no
    request carries a key.
  - Apply the rule in `client_for`, `es_client_for_source` (the poller and browse), the legacy route and `key_posture`.
  - Add `endpoint` (scheme, host and port, no userinfo) to `source.tested` (see SRC-CR-17).
  - Tests: a draft with a changed URL and a saved key makes no request carrying that key (assert on the client
    factory); same for the deployment key.

**SRC-CR-02 (blocker, regression). Push receivers lose their only field-mapping editor.**
- Evidence [V]: push receivers read mappings from `config["field_mappings_extra"]`, then top-level `config[k]`
  (`backend/app/connectors/receivers/common.py:36-74`). Their manifests have no Field mapping fields (grep of
  `receivers/*.py`). The only Console editor for them is the Advanced accordion, rendered for every connector
  (`webui/src/soc/components/SourceEditor.tsx:1840-1846`, `FIELD_MAPPING_DEFS` at `:1252-1294`). The Demo push
  sources depend on it (`backend/app/engine/demo_sources.py:699-790`).
- Spec 5.5 removes "the Advanced accordion's six inputs" and hides "Field mapping ... for push receivers". The push
  Add flow (5.4) has no mapping step either.
- Fix:
  - Keep a Field mapping section for push receivers. It writes top-level `config[k]` for the seven keys
    (`source_ip_field`, `user_field`, `host_field`, `message_field`, `severity_field`, `rule_field`,
    `rule_name_field`) plus `time_field`; receivers already honour these (`common.py:62-66`).
  - Apply the same migration note and move as for pull.
  - The push Check delivery step's parse preview offers "Use these mappings" from `analyze-sample` on the pasted
    payload.
  - Hide only Feeds, Feed query and Poll schedule for push.
  - Test: a webhook source's mapping edits round-trip and change the parse preview's OCSF output.

**SRC-CR-03 (blocker, wrong claim, Demo). The Demo test report in section 6 cannot come out as written.**
- Evidence [V], reproduced with `DemoElasticSource(1337)`:
  - `field_caps_logs("logs-demo-ecs-*")` reports `@timestamp: ['keyword']`, because the fake infers every string as
    `keyword` (`backend/app/es/fake.py:607-618`). So C7 fails ("'@timestamp' is keyword, not a date") and C11 counts
    0 date fields. Section 6 says "C6, C7, C11 pass".
  - `connector.feeds()` is `[]`. The Demo source is un-fed (`demo_elastic.py:279-282`), so every "per feed" check has
    no feed (see SRC-CR-06).
  - EVT adds two Demo feeds, `ecs-alerts` on `logs-demo-ecs-alerts-*` and `ecs-logs` on `logs-demo-ecs-*`
    (`events/SPEC.md`, section 6, "Feeds"). They overlap, so C6 warns. SRC's "tests pin statuses, not counts" breaks at
    INT because the statuses change.
- `demo_elastic.py` is EVT's file, so SRC cannot pin the type there, and the spec names no owner for the fix.
- Fix (through the orchestrator):
  - EVT pins `@timestamp` (and `event.created` and `event.ingested` where present) as `date` with
    `client.set_log_field_types` in `DemoElasticSource.__init__`, re-pinning its tests. Alternatively, SRC adds an
    opt-in `infer_dates` attribute to the fake (default off, so Round 18 pins hold) and EVT turns it on for the Demo
    client.
  - SRC's Demo tests pin only C1, C2, C3, C4, C5, C16 and C21 exactly, and assert set membership for the rest.
  - The spec states the expected Demo statuses for EVT's two feeds (C6 warn for the overlap).

**SRC-CR-04 (blocker, wrong claim). OpenSearch and Wazuh cannot pass an authenticated check through this driver.**
- Evidence [V], driver code:
  - `elasticsearch` 8.12.1 raises `UnsupportedProductError` on any 2xx answer without
    `X-Elastic-Product: Elasticsearch` (`backend/.venv/.../elasticsearch/_async/client/_base.py:324-337`). OpenSearch
    does not send that header.
  - `RealESClient` authenticates only with `api_key=` (`backend/app/es/client.py:79-82`), which the driver sends as
    `Authorization: ApiKey`. The OpenSearch manifest asks for "HTTP basic auth (user:password)"
    (`backend/app/connectors/opensearch.py:81-92`), and nothing in `app/` uses `basic_auth`.
  - No real OpenSearch cluster was available, so this is not reproduced end to end. The driver code is unambiguous.
- Consequences:
  - C3 `authinfo_logs`, C5 `version.distribution`, C6, C11 and every later OpenSearch or Wazuh check fail (as
    `other`, or 401).
  - With 5.4 "Continue (disabled while C1 to C3 fail)", OpenSearch and Wazuh sources can no longer be added, which
    they can today.
  - Also: through this client the C3 D9 identity branch (`elastic`, `kibana_system`, `authentication_type` other than
    `api_key`) is unreachable for Elasticsearch, because every request carries an `ApiKey` header.
- Fix (pick one, state it):
  - (a) For `source_type` `opensearch` or `wazuh`, `RealESClient` takes `user:password` as `basic_auth` and marks the
    product check verified after the first answer, which needs a narrow, version-pinned seam in `es/client.py` and a
    unit test with a stub transport.
  - (b) The classifier gains `not_elasticsearch`: "The server answered, but it is not Elasticsearch. This backend
    cannot read OpenSearch answers yet." C3 then reports it, the Add flow allows saving (SRC-CR-07), and the known
    limitations, `docs/sources/support-matrix.md` and `COMPATIBILITY.md` say so.
  - Either way, `scripts/probe_source_test.py` takes `--flavour opensearch`, and the records name the result.

### Major

**SRC-CR-05 (major, ambiguity). `client_for` rule (b) contradicts acceptance 7.3 #2 and the poller.**
- Evidence: 4.1 (b) inherits the shared client when "`saved` has no `es_url`". That is true for every new draft, so a
  new draft with a blank URL on a deployment with `ES_URL` and `ES_API_KEY` uses the shared client (C1 `info`).
  Acceptance 7.3 #2, however, requires "fails C1 with 'No <label> is set.' and makes no network call".
- (b) also ignores a source that has its own key or TLS settings but no URL. Today `es_client_for_source` builds a
  client for the deployment URL with the source's key (`state.py:3356-3364`), so the test would check the deployment
  key while the poller uses the source key.
- Fix: one resolution table shared by test, poller and browse.
  - (1) Demo source: the Demo client.
  - (2) Blank URL, no own key or TLS, and the deployment configured: the deployment's read side, C1 `info`. Allowed
    for the saved primary and for a draft only when the person ticks "Use this deployment's Elasticsearch
    connection".
  - (3) Blank URL with its own key: the deployment URL with the source key, per SRC-CR-01.
  - (4) Otherwise: blank fails C1.
  - Amend 7.3 #2 to name the case it covers.

**SRC-CR-06 (major, ambiguity). Un-fed (legacy) sources are not defined.**
- Evidence [V]: a source without feeds polls one union pattern, and its cursor key is `primary` (primary) or
  `{id}:primary` (`backend/app/engine/source_health.py:44-49`; `poller.py:269-277`). The ELK attachment's primary and
  the Demo source are un-fed (`feeds: []`, reproduced).
- The spec's checks loop over "the first 10 enabled, non-ignore feeds". C16 reads `load_keyed(f"{id}:{feed.id}")`,
  which for an un-fed source always reads "has not been polled" (wrong). C14 needs a role. The Feeds tab is "one card
  per feed". The `set_pattern` fix needs a target.
- Fix: define a synthetic feed for an un-fed source:
  - id `""`, pattern `data_view_pattern`, cursor key as `cursor_millis` derives it;
  - role "Legacy (every cluster triaged)", compared against both thresholds in C14 with an info sentence;
  - the Feeds tab shows one card "All data (no feeds configured)" with "Split into feeds";
  - `set_pattern` writes `data_view_pattern`;
  - tests for both cursor keys.

**SRC-CR-07 (major, regression and UX). The Add flow cannot save a source the test cannot reach yet.**
- Evidence: 5.4 step 3 "Continue (disabled while C1 to C3 fail or a D9 stop)". Today the editor saves without a test
  (`SourceEditor.tsx:1623-1665`).
- Effects: a cluster whose firewall is not open yet, a key being issued, or OpenSearch (SRC-CR-04) can no longer be
  added, in the Sources page and in the eager first-run wizard.
- Fix:
  - Keep Continue disabled only for D9 positive evidence.
  - Otherwise offer "Save without a passing test" with the sentence "The source is saved turned off. Test it again when
    the cluster is reachable." The source is saved with `enabled: false`.
  - The wizard's Data sources step keeps "Skip for now".
  - Vitest for both paths.

**SRC-CR-08 (major, ambiguity, D9). The two-request save leaves a half-saved source and checks the wrong key.**
- Evidence [V]: the Console upserts first and then sets secrets ("The source must already exist (upsert first, the
  endpoint 404s otherwise)", `webui/src/lib/api.ts:1161-1170`).
- Under 4.6:
  - the upsert of a new pull source runs the posture with the **deployment** key against the new URL (also
    SRC-CR-01);
  - the following `POST /sources/{id}/secrets` with the real key can answer `422 source_key_too_powerful` after the
    source already exists, keyless and enabled;
  - 5.4 "returns to step 2" leaves that row behind.
- Fix: one atomic save.
  - `SourceUpsert` gains an optional `secrets` map, applied in the same `audited_prefs_write` after one posture check
    of the effective connection (draft config plus draft secrets, per SRC-CR-01).
  - The secrets route stays for rotation, with its own posture check.
  - A refusal saves nothing. Test: no source row exists after a 422 on create.

**SRC-CR-09 (major, missing state). Per-source secrets are lost on restart, yet the page says "Saved".**
- Evidence: per-source secrets live in the in-memory tier (AGENTS.md section 6b; `ROADMAP.md` section K item 4), while
  `configured_secrets` names persist (`routes.py:1192-1259`). After a restart every pull source raises "Read-only ES
  API key (ES_API_KEY) is not configured" (`client.py:96`).
- The spec classifies that as `credential_missing` "No API key is saved." and 5.5 shows "Saved" for a configured
  field. Both are false after a restart, and it is the most common real failure.
- Fix:
  - New status reason and classifier kind `credential_lost`, used when a name is in `configured_secrets` but absent
    from `state.secrets.source_secrets(id)`. Sentence: "Its key was lost when the backend restarted. Enter it again."
  - The field shows "Enter again (lost at restart)", and the list banner counts such sources.
  - C3 uses the same sentence.
  - Test: names present and values absent give `credential_lost`.

**SRC-CR-10 (major, missing states). Dependencies between checks are not defined.**
- Evidence: C8, C9, C10, C16 and C18 aggregate or sort on the time field. When C7 finds it missing or not a date, real
  Elasticsearch rejects `max` or `date_histogram` on a `keyword` field. Each such check then fails as `other` "The
  request failed.", a cascade of misleading failures.
- The same happens for a feed whose C6 fails (no index): its data checks run and fail.
- Fix: a dependency table in 4.3.
  - C7 fail: C8, C9, C10, C16, C17 and C18 are `skipped` with "Not run: '<f>' is not a date in these indices. Fix the
    time field first."
  - C6 fail for a feed: that feed's data and preview evidence reads "Not run: no index matches '<p>'."
  - Tests for both.

**SRC-CR-11 (major, buildability and real-world behaviour). Call budgets do not scale with feeds.**
- Evidence:
  - The `data` group is up to 8 calls per feed times 10 feeds (80 calls) at "at most 4 at once" inside 5 s. The
    `indices` group is about 45 calls inside 5 s. On a real cluster, most checks of a multi-feed source end `skipped`
    by the deadline.
  - The `connection` deadline (4 s) is below C1 (2 s) plus C2 (3 s), which run in sequence.
  - C10's `track_total_hits: true` over 7 days on a busy pattern is a heavy query run on every "Test now".
- Fix:
  - One combined profile search per feed in `data`: `size: 0` with aggs newest and oldest, `event.kind` terms,
    rule-field `filters`, the scope-filter `filters` bucket and the hourly histogram. C8, C14 and C15 read it, and
    C10's 24-hour part too.
  - Totals from the histogram sums (no unbounded `track_total_hits`), with `timeout: "3s"` in every body.
  - `MAX_FEEDS` 5 for `data` and `preview`, with "and N more" and a feed selector.
  - The `connection` deadline is 5 s.
  - Test: a 10-feed fake run completes every check.

**SRC-CR-12 (major, ambiguity). The run registry cannot build the stored report.**
- Evidence: 4.3 keeps `{actor, source_id, calls, statuses}` per run. But `SourceTestReport.checks` needs title,
  summary, remediation and metrics for every group, and it is "stored when its last group completes". After a restart
  only the last group is known.
- A single-check re-run (`check=C7`) on a saved source has no stated effect on the stored report.
- Fix:
  - The registry keeps `SourceTestCheckStored` per check.
  - The report is stored at the last group, with `complete: false` and only the groups present when the registry lost
    the earlier ones.
  - A single-check re-run merges into the stored report, recomputes `overall`, and records `rerun_of: <check>`.
  - Tests for the restart and the merge.

**SRC-CR-13 (major, #4). The S1 fix also changes the late-arrival read.**
- Evidence [V]: `_drain_pages` serves both the frontier read and the late-arrival read (`elastic.py:1258-1277`).
- Today a late-window failure only sets `late_complete=False` and the frontier hits are processed. Raising at
  `frm == 0` inside `_drain_pages` makes a transient late-window error fail the whole feed tick and drop the frontier
  hits already read.
- Fix: a keyword `raise_on_first_page`, true only for the frontier call. Tests: a frontier page-0 failure raises with
  the cursor unchanged; a late page-0 failure keeps today's `late_complete=False` path.

**SRC-CR-14 (major, upgrade behaviour). An `http` URL with a CA, and the S3 change for existing sources.**
- Evidence [V], reproduced: the driver refuses any TLS option on an `http` URL, both `ca_certs` and `ssl_context`
  ("TLS options require scheme to be 'https'", `elastic_transport/_models.py:327`). Today such a source silently reads
  the shared cluster (S3). After S3 it reads Error. S16 covers only a pasted PEM.
- `ssl.create_default_context(cadata=...)` with verification off needs `check_hostname = False` before
  `verify_mode = CERT_NONE`, or it raises.
- Fix:
  - For `http`, ignore `es_ca_cert` and `es_verify_certs`. C1 warns: "A CA certificate is set, but the address uses
    http, so it is not used."
  - Order the context settings.
  - List in the records: "a source whose connection settings could not be used was silently reading the deployment's
    cluster; it now reads Error with the reason".
  - Tests for the `http` with CA case and for the ordering.

**SRC-CR-15 (major, #1, D9). The privilege list misses destructive privileges.**
- Evidence: C4 asks index `read, view_index_metadata, write, index, create_doc, delete, manage, all` and cluster
  `all, manage, manage_security, manage_api_key, monitor`.
- A key holding only `delete_index` (deletes whole indices) passes as "Read only", as do `create_index`, `create`,
  `manage_ilm`, `manage_follow_index`, cluster `manage_ingest_pipelines`, `manage_index_templates`, `manage_ilm`,
  `manage_transform`, `manage_watcher`, `manage_own_api_key` and `grant_api_key`.
- Fix:
  - Add these to the request, each true on a feed pattern or cluster-wide counting as D9 positive evidence.
  - The probe script confirms the names on 8.19; a privilege name the cluster rejects is dropped with an info line.
  - Refuse an `authentication_type` of `token` whose username starts with `elastic/` (a service account).
  - Tests per privilege.

**SRC-CR-16 (major, #9). Copied reports and sentences can be forged by untrusted text.**
- Evidence: sentences quote untrusted values "cut to 120 characters" (4.3), and Copy report escapes only `\`, a
  backtick, `*`, `_`, `[` and `]` (5.3).
- An API key name, a role, an index name or a server message with a newline and "- Pass, Privileges: Read only ..."
  forges a line in a report that people paste into tickets. `<`, `>`, `#`, `|` and `!` render as markup in common
  Markdown viewers.
- Fix:
  - The server's quote helper removes C0 and C1 controls, bidi and zero-width characters (the router's `\p{C}` rule,
    `webui/src/soc/router.tsx:139`) before cutting.
  - Copy report also escapes `<`, `>`, `#`, `|`, `!`, `(` and `)`, and maps newlines to spaces.
  - Tests with a newline-bearing key name.

**SRC-CR-17 (major, #2). The legacy route stays unaudited, and the test row lacks the address.**
- Evidence: 4.7 keeps `POST /api/connectors/test` "unchanged" (S15 is fixed only for the new route), and
  `source.tested` `tool_input` carries `config_hash` and patterns but not the host that was contacted.
- Fix:
  - The legacy route writes `source.tested` with `group: "legacy"`.
  - Every `source.tested` and `source.key_checked` row carries `endpoint` (scheme, host and port, no userinfo, the
    Round 14 source-URL rule) and `target {type: "source"}`, so History's `target=<id>` finds key checks too.
  - Test.

**SRC-CR-18 (major, security). The raw poll error shown on Overview is not redacted.**
- Evidence [V]: the poller redacts the error only for the audit row (`poller.py:430-435`, `redact_text`).
  `record_tick` keeps the raw `str(exc)` (`poller.py:836`, `:400-403`), and the health row serves it
  (`source_health.py:161`).
- 5.2 adds "Show the error" with "the raw poll error in a mono block" for every `sources:read` viewer. A connection
  error can carry `https://user:pass@host` or a header.
- Fix: `redact_text` in `source_health.py` before the row leaves the server (SRC owns the file; `poller.py` stays
  EVR's). Test with a userinfo URL.

**SRC-CR-19 (major, insights correctness). Deleting one source wipes every source's volume history.**
- Evidence [V]: `DELETE /api/sources/{id}` calls `state.noise_counters.clear()` and `state.baseline_store.clear()`
  (`routes.py:1185-1186`), which empty the whole document.
- The new Overview volume panel and its "usual band" (which needs 4 days) reset for all sources whenever any one is
  removed. The route is in SRC's region; the store is EVR's.
- Fix: request from EVR a `NoiseCounters.clear_source(source_id)` that drops only that `by_source` sub-block. The
  delete route calls it; the pooled totals keep history. Test.

**SRC-CR-20 (major, entry budget, 296 B margin). Two entry-path files are edited.**
- Evidence [V]:
  - `router.tsx` "ships in the entry chunk" (`webui/src/soc/router.tsx:135`).
  - `Wizard.tsx` is eager (`webui/src/soc/App.tsx:31-35`, "Login + the first-run Wizard stay EAGER").
- The spec adds a `DEEP_LINK_KEYS.sources` regex of about 70 characters plus `VIEW_KEYS.sources`, and changes the
  wizard's source step. Yet it claims "Entry chunk unchanged" (7.3 #9) and "nothing is imported from the entry path".
- EVT also claims up to 80 B of router bytes (`events/SPEC.md`, section 5.10).
- Fix:
  - `sources: { sourceId: navId, tab: navId }`, with the tab word validated inside the lazy `SourcePage`.
  - No `VIEW_KEYS` change unless measured.
  - The wizard diff is a one-string lazy import swap, with `SourcesStep`'s new logic moved into the lazy flow chunk.
  - The orchestrator allocates SRC a byte ceiling (for example 40 B).
  - Acceptance measured stamped, per DECISIONS.

**SRC-CR-21 (major, merge conflict). Contracts drift from EVT and EVR.**
- (a) EVT deletes `webui/src/soc/components/logs/LogEventSheet.tsx` (`events/SPEC.md`, section 9 "Deletes"), while
  SRC's Events tab opens "the Round 18 `LogEventSheet` (lazy)" (5.2). INT breaks.
- (b) EVR answers open question 2 with `events_ingested_total`, an int and not bands
  (`events-routing/SPEC.md:709-714`), while SRC models `by_role` bands and per-bucket `alerts` and `events`.
- (c) EVR asks SRC for four things:
  - `ElasticConnector.last_poll_window_truncated`;
  - a Warning finding "The last correlation read stopped at the page limit, so thresholds saw part of the window.";
  - exact Events role and feeds-intro copy;
  - relabelling "Alerts triaged" to "Cases opened".
  SRC's spec has none of these and labels its KPI "Cases created".
- (d) EVR's D14 keeps event-activity candidates out of Active and the SLA tiles, but SRC's "Open cases" and "Cases
  created" count them.
- Fix:
  - The Events tab opens EVT's `SourceLogsSheet` (props unchanged per `events/SPEC.md` 5.12) or the event sheet
    through one local adapter that INT points at `EventSheet`.
  - Adopt EVR's `events_ingested_total`, per hour, for the split.
  - Implement EVR's four requests.
  - The cases block splits by `origin_role` (alert-born against event activity) and excludes event activity from
    "Open cases".

**SRC-CR-22 (major, "smooth"). Smoothness is not measured, and Sources has the worst CLS in the product.**
- Evidence: UIX measured Sources at CLS 0.106 during load, above even the every-page budget of 0.1, and assigned it to
  SRC (`ui/SPEC.md:84`, `:620-627`). The SRC acceptance (7.3) has no CLS, INP, route-ready or long-task budget for the
  list, the source page, the Add flow or the Test panel.
- Fix:
  - Acceptance on UIX's script and budgets (UIX-page column):
    - CLS at most 0.02 on Sources and the source page;
    - route ready at most 200 ms warm;
    - INP at most 120 ms for tab switches, "Run test", opening a check row and the sample viewer.
  - Reserve heights for the KPI strip, the Last test column and the banner, so nothing shifts.
  - Add the routes to `MEASURE.md`.

**SRC-CR-23 (major, critique 4.3 SRC #6). The Demo source page is empty.**
- Evidence: `demo-elastic` is "never polled" (`demo_runtime.py:356-362`), so its noise counters, poll rows and cases
  are empty. Overview then shows "No events ingested yet.", "No polls in the last 24 hours." and "No cases from this
  source in 7 days." in the Demo and in the What's new screenshots.
- Critique 4.3 SRC #6 requires "a populated source page".
- Fix: in Demo Mode, the insights for `demo-elastic` draw volume from the in-memory corpus.
  - A `date_histogram` on the Demo client, labelled "Events held in this source (Demo)", with its own Explain.
  - Polls say "Demo Mode never polls this source.".
  - Cases come from the Demo case store by `source`, if any.
  - The five Demo push sources read volume from their simulator rings.
  - Test.

**SRC-CR-24 (major, operator's words). What a demanding SOC lead would still miss.**
- The operator asked for "very detailed", "better data and insights" and "show exactly what it sees with options". The
  spec has no:
  - (a) **Reporting hosts.** Distinct hosts or agents in 24 hours, new hosts, and hosts that reported in the previous
    7 days but not in the last 24 hours. This is the first question a SOC asks of a log source. A `terms` on the host
    field with a `max` time sub-aggregation, which the spec's fake change already supports.
  - (b) **Datasets.** Per feed, `event.dataset`, `event.module`, `event.category` and `observer.product` with counts
    (sources.md section 4 table, "Top event types or datasets"). With event logs arriving, this is "what it sees".
  - (c) **What it does not see.** Samples of events the scope filters exclude, with the filter that excluded them;
    C15 gives counts only.
  - (d) **Options that act.** Changing the sample size, window or feed re-runs only the affected checks (C18, or the
    `data` group) instead of waiting for "Run again" (Splunk's lesson in sources.md 3.4).
  - (e) **Poll runs.** The last 50 POLL rows with their summaries under `audit:view` (critique 4.3 SRC #5 "History:
    POLL audit rows"); the spec shows a 24-hour count only.
  - (f) **A stale-report marker.** "The configuration changed since this test" when the stored `config_hash` differs
    from today's.
  - (g) **A per-row sparkline** of 24-hour volume on the Sources list.
- Fix: add (a) and (b) as checks C22 "Reporting hosts" and C23 "Datasets" in the `data` group, with Fields and
  Overview panels, Explains and tests. Add (c) to C18 as a segmented "Read | Excluded". Build (d) to (g) as listed.
  Record source-health notifications (Silent, Error, key) and cost per source as ROADMAP items for REC.

**SRC-CR-25 (major, conformance). Two deviations from the binding critique need sign-off.**
- Zero events: critique 4.3 SRC says "Zero matched events is a warning". The spec makes C8 "'<p>' holds no events."
  a **fail** (and 7.3 #3 says "C6 fail or C8 fail"), so a correct configuration whose shipper has not started reads
  "Not ready: problems".
- Audit granularity: critique 2.2 says "one row per run". The spec writes one per request.
- Fix:
  - C8 at zero events warns ("'<p>' holds no events yet. Check that the shipper writes to it."). C6 "No index
    matches" stays a fail, its remediation adding "A data stream may be created by its first event."
  - Keep one row per request (the only shape that is audited before it is visible under D10), recorded as an amended
    decision for INT, with the pattern-resolution re-runs coalesced (SRC-CR-34).

**SRC-CR-26 (major, buildability). There is no cut order for one build pass.**
- Evidence: part 1 is 4.1 to 4.12 (19 checks, 6 receiver checks, parse preview, insights, posture, store, audit, the
  fake, receiver status, S1 to S16). Part 2 is a list redesign, a seven-tab page, the Test panel and sample viewer, a
  six-step pull flow and a four-step push flow, the wizard embed, and the editor turned into page sections with a
  migration.
- Without an order a builder cuts arbitrarily.
- Fix: state the priority.
  - Part 1 must ship S1 to S16, C1 to C8, C11, C16 and C18, `source_tests`, the audit rows and D9 (with SRC-CR-01 and
    SRC-CR-08).
  - Part 2 must ship the list fixes, the page's Overview, Test and Configuration tabs, and the pull Add flow.
  - Fields, Feeds, History and push Check delivery are the first to slip, and are recorded in known limitations if
    cut.

### Minor

**SRC-CR-27 (minor, copy).** C3 and the classifier name "API key (read-only)", but OpenSearch's field is "Credential
(read-only)" and Wazuh's "API key / token (read-only)" (`opensearch.py:84`; `wazuh.py`, the `es_api_key` field).
- For an inherited deployment key, the remediation must name the deployment setting (`TLSOC_ES_API_KEY` in `.env`),
  since no Console field exists; S9 forbids naming it only for a source's own key.
- Fix: take the label from the manifest; add an inherited-key sentence.

**SRC-CR-28 (minor, UIF primitives).** UIF ships `SideSheet kind="task"` (`webui/src/ui/side-sheet.tsx` on
`r19/uif`), not `Sheet kind="task"`. Its widths are `record` 560 px, `wide` 736 px and `xl` 896 px. A step rail plus
the Test panel does not fit in `wide`.
- `DemoNotice` prints "Demo mode:" before the page's sentence, and the interface spelling is "Demo mode"
  (`DEMO_MODE_LABEL`). The spec's 11 "Demo Mode" strings (for example "Demo Mode manages these sources.") would read
  "Demo mode: Demo Mode manages ...".
- Fix: `SideSheet kind="task"` with `size="xl"`; Demo strings in "Demo mode" spelling, and DemoNotice children
  without the prefix ("These sources are managed for you.").

**SRC-CR-29 (minor, house rule: every computed figure has an Explain).** 5.7 omits the list KPIs ("Need attention",
"Sources enabled", "Cases created"), the Last test overall, C10 per hour, peak and drain, C8 age, C9 p50 and max, C16
counts, the Feeds tab lag, the receiver's auth failures and R6 counts.
- Fix: add one Explain sentence each.

**SRC-CR-30 (minor, time).** Noise-counter hours are UTC epoch hours, and C10's daily `calendar_interval` has no
`time_zone`, so the 7-day bars are UTC days while UIF's default viewer zone is local. "Peak N at <hour>" names no zone.
- Fix: the server returns 168 hourly buckets. The Console sums them per viewer-zone day with `@/lib/time` and prints
  the zone in the axis caption.

**SRC-CR-31 (minor, security and performance).**
- Insights are "cached 30 s per source and window", but the `cases` block depends on the viewer's `cases:read`.
- Health rows now read the noise document and a `source_tests` KV document per source on every call (Sources,
  `chat_starters`).
- Fix: apply the permission mask after the cache read, with the Demo flag in the key. Keep the posture in a
  process-local map refreshed on write, and cache `events_24h` for 30 s. Tests.

**SRC-CR-32 (minor, error contract).** No message text is given for `source_not_found`, `source_type_unknown`,
`source_test_too_large`, `source_test_check_unknown` or `source_test_group_mismatch`, and no code for an unknown
`options.feed_id` or a turned-off pull source.
- The 422 shape should be FastAPI's `detail: {code, message, findings}`, like `source_demo_readonly`
  (`routes.py:1018-1027`).
- Parse preview (256 KiB bodies) has no rate limit.
- Fix: list each code with its sentence; add `422 source_test_feed_unknown`; test a turned-off pull source (allowed,
  C16 info "This source is turned off."); put parse preview under the per-person limits.

**SRC-CR-33 (minor, missing states).**
- What Stop does: the Console stops calling, and the in-flight group finishes server-side and is audited. Leaving the
  page mid-run: further groups are abandoned.
- An unsaved Configuration needs a navigation guard: "Leave without saving?".
- Concurrent edits: the upsert has no revision, so the last writer wins silently. Fix: send the stored `updated_at`
  and answer `409 source_changed`.
- The usual band with fewer than 4 days: "Not enough history for a usual range yet (N of 4 days)."
- Copy for "Stopped by you."

**SRC-CR-34 (minor, audit volume).** In step 4, the pattern resolves "on blur or 1 s idle via a C6 re-run". Each pause
writes a `source.tested` row, makes two cluster calls, and counts toward 30 a minute.
- Fix: resolve on blur or an explicit "Check pattern". Coalesce these rows like `ViewRecorder`, with one per person,
  source and 10 minutes for `check=C6` with `options.patterns`.

**SRC-CR-35 (minor, receivers).**
- R5 "The consumer has run since <time> with no errors" over-claims: `running` is marked before `start()` connects.
- R6 "N events received" does not say whether N is the ring (at most 500) or the counters.
- The S14 `asyncio.Event` must be created per `start()`, or a restart finds it already set.
- A TLS self-check against a listener that requires client certificates fails the handshake. A plain TCP connect
  proves the bind.
- Fix: R5 reads "The consumer started at <time> and has not failed since. Deliveries are below."; R6 uses
  `events_24h`; the Event is created per start; use a TCP-only self-check for TLS; tests.

**SRC-CR-36 (minor, tests).**
- RBAC per new route (`sources:read` against `sources:manage`, the `cases:read` mask, a custom-role deny) is not
  listed.
- The "stalled fake ends by 20 s" test should patch the deadlines down, not wait 20 s.
- The S5 test must assert the request body (`track_total_hits: 10000`), because the fake returns a total even when
  `track_total_hits` is false (`fake.py:540-547`).
- `UnbuildableLogClient` must be exercised through chat log tools, rule summary and case events (27 call sites of
  `es_client_for_source`).
- Acceptance 7.3 #11 (a real 8.19 cluster) cannot run in this sandbox. Mark it as a maintainer action for REC.

**SRC-CR-37 (minor, ownership and docs).**
- `GET /api/sources/{id}/logs` (`routes.py:1386`) is inside SRC's "`/sources*` region" and EVT's logs region; say SRC
  does not edit it.
- The Add flow's Connect, Choose data and Map fields steps should render the same section components as Configuration,
  so mappings stay in one place.
- Docs that describe Test connection and are not in the file plan: `docs/getting-started/first-run.md`,
  `docs/TROUBLESHOOTING.md` and `docs/sources/support-matrix.md`. Name them, or hand them to REC.

**SRC-CR-38 (minor, network hygiene).** C1 and C2 resolve and handshake any host and port and return certificate
subjects, a richer internal-network probe than today's test.
- Fix: refuse link-local metadata addresses (169.254.169.254, `fd00:ec2::254`) in C1 with "This address is reserved
  for the host's metadata service." Rely on SRC-CR-17's `endpoint` in the audit for the rest.

**SRC-CR-39 (minor, D9 coverage).** The key check of a saved source runs only "while someone opens Sources" (4.6), so a
deployment nobody looks at never shows the D9 Error finding, and Overview and coverage miss it.
- Fix: the same single-flight refresher also starts once after startup and after `rebuild_log_source`, within the 6
  hour TTL.

## 2. Checks requested by the task

- **(a) Code claims.** The section 2.1 table holds at its cited lines, verified for all 33 rows, some within a few
  lines. Wrong or missing claims: SRC-CR-03 (Demo C7 and feeds), SRC-CR-04 (OpenSearch transport), SRC-CR-06
  (un-fed cursor key), SRC-CR-13 (the S1 scope), SRC-CR-14 (`http` with TLS options), SRC-CR-02 (push mappings).
- **(b) Conformance.**
  - D9: positive evidence only, existing sources keep polling, cluster `monitor` warns. Conformant, but see
    SRC-CR-15.
  - D10: groups as POSTs. Conformant.
  - D11: bounded, secret-free KV, cleared by the sources and factory resets. Conformant.
  - D12: C1 to C18 and C21. Conformant.
  - D26 British spelling: conformant (grep found no `-ize`, `color`, `behavior` or `center` outside proper names). No
    em or en dashes.
  - Critique 2.2 and 4.3 deviations: SRC-CR-25.
  - Critique 4.3 SRC #5 and #6: SRC-CR-24 (e) and SRC-CR-23.
- **(c) The operator's words.** Covered: the stepped test, evidence, remediation, re-run, Copy report, the page and its
  tabs, smooth-interaction rules. Missing: SRC-CR-22 (measured smoothness) and SRC-CR-24 (hosts, datasets, excluded
  samples, acting options, poll runs, stale marker).
- **(d) Non-negotiables.**
  - #1: SRC-CR-01, SRC-CR-15.
  - #2: SRC-CR-17.
  - #3: no change; `decide()`, `risk.py` and `signatures.py` are not touched.
  - #4: SRC-CR-13.
  - #6 and #7: no model call; samples go to the Console only.
  - #9: SRC-CR-16, SRC-CR-18.
  - #12: one KV namespace, no index, table or dependency.
- **(e) Buildability.** SRC-CR-05, -06, -07, -08, -10, -11, -12, -26; states and copy in -32, -33; UIF names in -28.
- **(f) Tests and acceptance.** SRC-CR-36, plus the tests named in each fix.
- **(g) Merge and entry budget.** SRC-CR-20, -21, -19; the `routes.py` region in SRC-CR-37; `es/fake.py` changes to
  `_aggregate` must keep EVT's helper-module reads working (EVT reads aggregations through `search_logs` only).
- **(h) Security and privacy.** SRC-CR-01, -15, -16, -17, -18, -31, -38.

## 3. What the spec gets right (keep)

- The S1 to S16 list, including the syslog listener closing after bind (S14, verified at
  `backend/app/connectors/receivers/syslog.py:135-156` and `state.py:3740-3767`) and the pasted PEM (S16, the
  `ValueError` reproduced).
- The read-only client methods on `_ro` only. The driver signatures were verified for 8.12.1:
  `security.authenticate`, `security.has_privileges(cluster, index)`, `indices.resolve_index(name, expand_wildcards)`,
  `indices.get_settings(... include_defaults)`, `field_caps(include_unmapped)` and `perform_request`.
- `_has_privileges` instead of a write probe, and the D9 split between a new or changed connection and an existing
  source.
- One `source.tested` row per request, written before the result is shown, with `503 audit_unavailable`.
- The stored report holds no samples, values or secrets.
- The interaction design of the Test panel (Waiting and Checking rows, the first failure scrolled into view without
  moving focus, a polite live region), the phone layout and the keyboard order.
- The parse preview that never ingests.

## 4. Journal entry (for the orchestrator to append)

```
### 2026-12-12 23:55Z, Round 19 SRC critic: independent critique of the sources spec
- Context: adversarial review of docs/research/2026-12-round19/sources/SPEC.md against the code at c8cf92ca, DECISIONS (D9 to D12, house rules), critique.md sections 1 to 3 and 4.3 SRC, and the sibling EVT, EVR and UIX specs and the UIF branch r19/uif.
- Did: re-read the 33 cited facts; reproduced the driver's PEM and http TLS refusals and read its product check; constructed DemoElasticSource(1337) to read the fake's field types and feeds. Wrote docs/research/2026-12-round19/sources/SPEC-CRITIQUE.md with 39 findings (4 blockers, 22 major, 13 minor). No other file changed.
- Found: saved secrets and the deployment key follow a changed URL (blocker); push receivers lose their only mapping editor (blocker); the Demo report's C7 fails on the fake (@timestamp is keyword) and the Demo source has no feeds (blocker); OpenSearch and Wazuh cannot authenticate through elasticsearch 8.12.1 (blocker); plus un-fed sources, the half-saved D9 path, secrets lost at restart, check dependencies, call budgets, the entry-path edits to router.tsx and the eager Wizard, drift from EVT (LogEventSheet deleted) and EVR (events_ingested_total, Cases opened), Sources CLS 0.106, and missing hosts and datasets insights.
- Tests: none run (read only), except the driver and Demo reproductions above.
- Status: done.
- Next: the SRC spec writer applies the fixes (blockers first), the orchestrator settles SRC-CR-03 with EVT, SRC-CR-19 and SRC-CR-21 with EVR, and SRC-CR-20 with a byte allocation, then the build starts.
```
