# TROUBLESHOOTING.md — Agentic SOC

A consolidated symptom → likely cause → fix → confirm guide spanning deploy,
runtime, and usage of the **vendor-agnostic** suite. Each entry tells you how to
**confirm** the fix.

- How everything is supposed to behave: `docs/USAGE.md`.
- Day-2 operations: `docs/RUNBOOK.md`.
- Security posture: `SECURITY.md`.
- Archived Kibana-plugin build deep dive: [`archive/kibana-plugin/BUILD.md`](../archive/kibana-plugin/BUILD.md).

Quick triage:

```bash
# Backend health (the agnostic stack publishes :8088; or exec into the container)
curl -s localhost:8088/api/health ; echo
#   -> {"status":"ok","version":"0.2.2","es_connected":...,"store_type":"...","setup_complete":...}

# Same health THROUGH the web UI's nginx proxy (proves the SPA → backend path)
curl -fsS http://localhost:8080/api/health ; echo

# Backend logs (errors, schema bootstrap, poll lines, receiver start)
docker logs tlsoc-backend --tail=100

# Web UI (nginx) logs
docker logs tlsoc-webui --tail=50
```

> **Reading `store_type` and `es_connected`.** Both describe the suite's own state store,
> not a log source. `store_type` is `PostgresStateStore` with `STATE_BACKEND=postgres`,
> `SQLiteStateStore` with `sqlite`, and with `elasticsearch` (the default when
> `STATE_BACKEND` is not set) the Elasticsearch client's class: `RealESClient`, or
> `InMemoryESClient` when no Elasticsearch key was configured or the client could not be
> built, so data is not durable (see §C). `es_connected` is a compatibility alias for
> `state_store_connected`: whether the selected state backend passed its write probe, so
> `false` is never expected on a healthy stack, with or without a log source.
> `GET /api/setup/status` has a field of the same name that pings the deployment's own
> Elasticsearch connection, never a saved source. With no Elasticsearch key it answers
> `true` from the in-memory stand-in, whose ping always succeeds, so it proves nothing on
> its own: read `es_connection_role` and `es_required_for_state` on the same response for
> what that connection is for, and use **Test connection** (§D) for a real check of a log
> source.

---

## A. State backend won't come up

### A1. Postgres unreachable / wrong `STATE_DB_URL`

**Symptom.** Backend exits or logs `connection refused` / `could not translate
host name` / `password authentication failed`; `GET /api/health` never responds.

**Likely cause.** `STATE_BACKEND=postgres` but `STATE_DB_URL` points at the wrong
host/port/db, the password is wrong, or Postgres isn't up yet.

**Fix.**
- The URL must be a **SQLAlchemy async** URL:
  `postgresql+asyncpg://<user>:<pass>@<host>:5432/<db>` (the `+asyncpg` driver is
  mandatory — a bare `postgresql://` URL won't load the async driver).
- In the agnostic compose the host is the service name `tlsoc-postgres`; the
  password comes from `TLSOC_PG_PASSWORD` in `.env` (compose fails fast if unset).
- The backend `depends_on: tlsoc-postgres: condition: service_healthy`, so a slow
  Postgres delays — not breaks — startup; check `docker logs tlsoc-postgres`.

**How to confirm.** `docker exec tlsoc-postgres pg_isready` → `accepting
connections`; backend logs `Built async SQL engine` + `SQL state schema ensured` +
`OWN-state backend: SQL (postgres)`; `GET /api/health` returns `"status":"ok"` with
`"store_type":"PostgresStateStore"`: `store_type` names the state store, and `status` `ok`
(with `state_store_connected` `true`) says PostgreSQL passed the write probe (see the note
above).

### A2. pgvector extension missing

**Symptom.** Backend logs `Could not ensure pgvector extension (...); RAG uses
JSON cosine`. Knowledge search still works.

**Likely cause.** The Postgres image lacks the `vector` extension or the role
can't `CREATE EXTENSION`.

**What it means since 0.2.0.** The store ranks knowledge chunks in the backend process
with a cached in-memory matrix (single-threaded numpy, then an exact re-score), on SQLite
and PostgreSQL alike, so most corpora never use pgvector. pgvector ranks only a corpus too
large for that matrix, or a process without numpy. Without it, such a corpus is ranked in
Python: slower, with the same results.

**Fix.** Use the **`pgvector/pgvector:pg16`** image (the agnostic compose already
does) or install the extension package and grant create privilege. This is a performance
note for very large corpora, not an outage. `GET /api/diagnostics/health` shows
`event_loop` (the worst and 99th-percentile loop lag over the last minute) if you suspect
slow searches.

**How to confirm.** Backend logs `pgvector extension ensured`;
`docker exec tlsoc-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\\dx"'` lists `vector`.

### A3. Chose the wrong `STATE_BACKEND`

**Symptom.** "Where did my cases go?" after a redeploy; data that was there is
gone, or the backend insists on ES it doesn't have.

**Likely cause.** `STATE_BACKEND` changed between runs. The three backends are
**separate stores** — switching does **not** migrate data.

- `elasticsearch` (default) — own-state in `tlsoc-agent-*` indices (needs the mgmt
  key; see C).
- `postgres` — own-state in Postgres + pgvector (`STATE_DB_URL` required).
- `sqlite` — own-state in a local file (`./tlsoc.db` by default; zero services).

**Fix.** Pick one and keep it. `postgres` **requires** `STATE_DB_URL` (the suite
never guesses production credentials — it raises
`state_backend='postgres' requires state_db_url`). `sqlite` is fine for a
single-node demo but the file must be on a persistent volume to survive restarts.

**How to confirm.** Backend logs show the state backend you intended (`OWN-state
backend: SQL (postgres|sqlite)`, or the ES-backend bootstrap in §C), and so does
`GET /api/health`: `state_backend` is the `STATE_BACKEND` in force and `store_type` names
its store, `PostgresStateStore` for `postgres` and `SQLiteStateStore` for `sqlite`. With
`STATE_BACKEND` not set the backend is `elasticsearch`, and `store_type` reads
`RealESClient`, or `InMemoryESClient` when no Elasticsearch key is set (see the note at the
top of this file). The data you expect is listed by `GET /api/cases`.

---

## B. Web UI build / serve issues

**Symptom.** `npm run build` fails; the SPA shows a blank page or 502s on `/api`.

**Likely cause / fix.**
- **Help Center build errors** — `npm run build` generates the version-matched
  MkDocs bundle before the SPA. Run `npm run docs:bundle` for the focused failure.
  The wrapper reuses `TLSOC_DOCS_PYTHON` when explicitly set, then a compatible
  `backend/.venv` or current Python; otherwise it creates and reuses the ignored
  root `.docs-venv` from `docs/requirements.txt`. If an explicit
  `TLSOC_DOCS_PYTHON` lacks MkDocs Material, unset it or point it at the compatible
  interpreter named in the error.
- **Type errors at build** — after the documentation bundle, `npm run build` runs
  `tsc --noEmit`. Run `npm run typecheck` to see the errors; fix and rebuild.
- **Blank page in production** — the nginx image serves `dist/`; confirm the build
  stage ran (`docker logs tlsoc-webui` shows nginx, not a build error) and that
  `dist/index.html` exists.
- **`/api` 502 from the SPA** — nginx proxies `/api/` to `http://tlsoc-backend:8088`
  (`webui/nginx.conf`). Confirm the backend container is named **`tlsoc-backend`**
  and healthy; LLM calls can be slow, so the proxy uses 300s read/send timeouts.
- **Dev `/api` not reaching the backend** — `npm run dev` proxies `/api` → `:8088`;
  point it elsewhere with `BACKEND_URL=http://my-backend:8088 npm run dev`.

**How to confirm.** `curl -fsS http://localhost:8080/api/health` returns
`{"status":"ok",...}`; the SPA loads and the wizard/console renders.

### B1. Setup shows "Can't verify setup state"

**Symptom.** First run shows a recovery screen with **Retry** instead of either the
setup workspace or the operational console.

**Likely cause.** `GET /api/setup/status` could not be read through the SPA's
`/api` proxy. This fail-closed screen is intentional: the console does not assume
setup is complete when the authoritative state is unavailable.

**Fix.** Confirm the backend is healthy, then test the setup endpoint through the
same web-UI proxy. Repair the proxy/backend path, authentication session, or backend
error shown in the response; then choose **Retry**.

```bash
curl -fsS http://localhost:8080/api/health ; echo
curl -fsS http://localhost:8080/api/setup/status ; echo
# -> {"setup_complete":false|true,"configured":{...}}
```

**How to confirm.** Retry opens **Workspace** when `setup_complete:false`, or the
console when `setup_complete:true`; it never briefly exposes the wrong surface.

### B2. Setup will not leave AI runtime

**Symptom.** Back, Continue, a progress-stage link, Launch, or Close on a setup
re-run leaves you on **AI runtime** with a key-save error.

**Likely cause.** A newly typed Anthropic/OpenAI/embedding key could not be written
to the runtime secret tier through `POST /api/setup/secrets`. Navigation is guarded
so it does not silently discard or pretend to save that credential.

**Fix.** Restore the backend connection and retry the same navigation action. Do
not blank an existing configured field to clear it: blank means unchanged; explicit
secret removal belongs in the security/settings workflow.

**How to confirm.** The stage reports the provider as configured, clears the typed
draft, and the requested navigation completes. No secret value is returned in the
status response.

### B3. "Discard this source draft?" appears during setup

**Symptom.** Back, a progress-stage link, or Close on a setup re-run asks whether to
discard a source draft.

**Likely cause.** The Add a source flow is still open with an unsaved source. This is
a data-loss guard, not a setup error.

**Fix.** Choose **Cancel** to keep editing, save the source, or choose **Discard and
continue** when abandoning the draft is intentional.

**How to confirm.** Cancel keeps the flow and its current values; discard closes the
flow and completes the requested navigation.

---

## C. Backend can't reach / own its Elasticsearch state (ES backend only)

> Skip this whole section if `STATE_BACKEND` is `postgres`/`sqlite`.

**Symptom.** With `STATE_BACKEND=elasticsearch`, `health` returns
`es_connected:false`, or `tlsoc-agent-*` indices never appear.

**Likely cause / fix.**
- **Read-only key** `ES_API_KEY` (or `TLSOC_ES_API_KEY`) present + scoped to the
  log indices (`read`, `view_index_metadata`).
- **Management key** `ES_MGMT_API_KEY` present + scoped to `tlsoc-agent-*`
  (`read`, `write`, `create_index`, `view_index_metadata`, `manage`) — an
  under-scoped mgmt key means indices never get created. Storage-lifecycle
  preview/apply additionally needs cluster `manage_ilm`, `manage_index_templates`,
  and `monitor`; without
  those, ordinary owned-state writes can still work while lifecycle reports Blocked.
- **CA cert** mounted and `ES_CA_CERT`/`ES_VERIFY_CERTS` set; **ES URL** correct
  (container-name DNS on the shared network).

**How to confirm.** `GET /api/health` → `es_connected:true`,
`store_type:RealESClient`; `_cat/indices/tlsoc-agent-*` lists the five indices.

> With no Elasticsearch key (or `es_store_enabled` off, or a client the backend cannot
> build), the backend uses an **in-memory** store so the spine still runs: `store_type`
> reads `InMemoryESClient`, `es_connected` reads `true`, and data is not durable until
> fixed. A configured cluster that cannot be reached does not fall back: the backend keeps
> `RealESClient` and `es_connected` reads `false`.

---

## D. Connector "Test connection" fails

**Symptom.** **Test connection** in the Add a source flow, the setup wizard, a source's
**Test** tab or **Test changes** on its **Configuration** tab shows **Problems found**, or
stops early with a sentence such as "Fix the connection, then test again."

The test runs in five groups, one request each (`POST /api/sources/test`): **Connection**
(URL, Reach and TLS), **Identity and privileges** (Identity, Privileges, Cluster and
version), **Indices and fields** (Field capabilities, Time field, Index resolution, Entity
coverage, Mapping coverage), **Data and samples** (Freshness, Future-dated events, Ingestion
lag, Volume, Alerts versus events, Scope filters, Sample events, Reporting hosts, Datasets) and **Poll
preview** (Poll preview, Point in time and window, Latency). A push receiver has one group,
**Receiver checks** (Endpoint, Authentication, Signed request, Listener, Consumer, Recent
deliveries). Open a failed check to see what it found, **What to do**, the requests it sent
and **Re-run this check**. A read-only key that lacks the cluster `monitor` privilege is
expected: **Cluster and version** reads **Not permitted**, which is not a failure.

**Likely cause and fix, by the sentence the test shows:**
- **"The host name could not be resolved."** or **"The server refused the connection."**:
  the URL is wrong or not routable from the backend container. Use the in-cluster
  container name, not `localhost`.
- **"The key was rejected (HTTP 401)."** or **"The key may not read these indices (HTTP
  403)."**: the read-only API key is wrong, revoked or scoped to other indices. Create it
  again with `read` and `view_index_metadata` on the log pattern; **How to create a
  read-only key** on the connection fields shows the request.
- **"Its key was lost when the backend restarted. Enter it again."**: the key was held in
  memory only. Enter it again on **Configuration**, or set it in the deployment's `.env`
  file.
- **"The server's certificate is not trusted by this backend."**: supply the CA PEM in
  **CA certificate** (paste the text or give a path mounted into the backend container),
  or, for a self-signed lab only, turn **Verify TLS certificates** off on the source. The
  backend builds a client per source from that source's own URL, key and TLS settings, so
  the same fix applies to polling and to the **Events** tab.
- **"This key has more access than Agentic SOC allows. Replace it, then test again."**:
  the key is an `elastic` or `kibana_system` credential, a superuser, or can write, delete
  or manage the log indices. Agentic SOC refuses to save such a key (`422
  source_key_too_powerful`). Create a read-only key and enter it.
- **"The server answered, but this backend reads Elasticsearch only."**: OpenSearch and the
  Wazuh indexer are not read yet; their test stops at Identity. See the
  [support matrix](sources/support-matrix.md).
- **Time field: "'@timestamp' is 'keyword', not a date"** or **Index resolution: no index
  matches**: fix the time field or the feed pattern; the later data checks are not run
  until then. **Check pattern** on a feed counts what a pattern matches.
- **Connection passes but no cases appear.** Read **Mapping coverage** and **Entity
  coverage**: they report how often each mapped field (time, source IP, user, host, rule,
  severity) is set in the data. A field set in no document means the mapping is wrong; the
  **Field mapping** section lists the fields the test saw, with how often each is set.

**How to confirm.** The test reads **Ready** or **Warnings**; the source's **Overview**
shows polls succeeding and events in the last 24 hours, and `GET /api/cases` fills.
**Copy report** copies the whole result as Markdown for a ticket.

### D2. A source's Events tab is empty or errors

**Symptom.** The **Events** tab on a source page shows no rows, or an error. The tab
reads the newest 25 events of the last 24 hours through the Logs explorer's search
(`POST /api/logs/explore/search` with `@source:"<id>"`, audited as `logs.searched`), so a
turned-off source is still read.

**Likely cause and fix.**
- **"This source cannot list its events."**: the connector does not advertise the `browse`
  capability, so the tab does not read it and offers nothing to try again, and no **Open in
  Logs**. Push receivers and the Elasticsearch connector list events. The OpenSearch and Wazuh
  indexer connectors advertise `browse` too, but this backend cannot read them yet, so their
  tab lists no events either.
- **"Demo mode is on, and the Demo view reads only the Demo sources, so this source's
  events are not listed here."**: a real source read while Demo mode is on. Turn Demo mode
  off to see its events.
- **"The source could not be read."** or **"The source did not answer in time."** on a
  pull source: the same causes as section D (URL, key scope or TLS). Run **Test now** and
  open the failed check.
- **An error with Try again**: the search itself failed (for example the backend was
  busy); **Try again** sends it once more.
- **Empty without an error**: for a pull source, nothing in the last 24 hours matched the
  feed patterns; check **Freshness** in the test. For a push source, the in-memory buffer
  (at most 500 events per source) is empty until events arrive, and a backend restart
  empties it.

**How to confirm.** A pull source lists rows matching a known document; a push source
lists a test event after **Send a test event** on its **Test** tab.

### D3. Chat finds nothing for an IP, user or host that is in your logs

**Symptom.** "Investigate all logs from 203.0.113.7" answers "No log event holds the IP
…", or finds fewer events than Kibana or Discover show for the same value.

**Likely cause / fix.**
- **The window.** An entity question reads the last 7 days unless asked, and widens once
  to 30 days when nothing matched; ask for a longer window ("… in the last 90 days").
- **The field is not one chat searches.** For an IP, chat searches `source.ip`,
  `destination.ip`, `client.ip`, `server.ip`, `host.ip`, `related.ip` and the source's
  mapped source IP field; similar lists hold for users, hosts, domains, hashes and URLs.
  A value only in another field (`observer.ip`, a vendor field) is not found. Fill the ECS
  `related.*` fields in your ingest pipeline (`related.ip`, `related.user`,
  `related.hosts`, `related.hash`; Elastic's integrations fill them, a custom Logstash
  pipeline may not), or name the field on the source with `config.entity_fields`.
- **The mapping.** Run the read-only probe against the source's data view:
  `ES_URL=… ES_API_KEY=<read-only key> python3 scripts/probe_entity_fields.py --index
  'all-logs-*'`. It lists, per kind, each field's type and the exact clause sent. A field
  shown as absent is left out of the query; a field mapped as `text` without a
  `.keyword` sub-field is matched as an analysed phrase; a network (CIDR) matches only
  `ip`-typed fields. A field mapped `ip` in some indices and `keyword` in others still
  matches on both. The answer's **Query** block shows the fields each source searched.
  The probe's last line shows a network: when every address field is `keyword` or
  `text` (a Logstash or dynamic mapping without an `ip` template, Wazuh's `data.srcip`),
  chat answers "Not searched: a network (CIDR) matches ip-typed fields only" for that
  source. Ask about single addresses, or add an index template that maps the address
  fields as `ip` (new indices pick it up).
- **The source cannot compile it.** A push source matches the value on its newest
  buffered events only (the answer says "matched in the newest events read").

**How to confirm.** Open the answer's **Query DSL**, copy it into Kibana Dev Tools against
the same data view and time range, and compare the hit count.

---

## E. Webhook / HEC push returns 401

**Symptom.** A source POSTing to `POST /api/ingest/{source_id}` gets `401`
(`{"detail":"webhook authentication failed"}`).

**Likely cause.** The receiver's `auth_mode` and the presented credential don't
match.

**Fix.**
- **`auth_mode: bearer`** — the sender must send
  `Authorization: Bearer <token>` (a `Splunk <token>` or bare token are also
  accepted), and the source's `token` secret (set via
  `POST /api/sources/{id}/secrets`) must match. If `token` is unset, bearer mode
  rejects everything.
- **`auth_mode: hmac`** — the sender must send the hex HMAC-SHA256 of the **exact
  body** in `signature_header` (default `X-Signature`; a `sha256=` prefix is
  tolerated), keyed by the source's `shared_secret`. A different body, encoding, or
  secret fails the constant-time compare.
- **`auth_mode: none`** — accepts anything; use **only** behind a trusted proxy.

Remember per-source secrets live in the **in-memory** tier — after a backend
restart re-set them (`POST /api/sources/{id}/secrets`) or supply them via env.

**How to confirm.** A correctly-signed/bearered POST returns `{"ok":true,...}`
with a non-zero ingest count; the 401s stop.

---

## F. A queue receiver raises `ConnectionError: pip install <lib>`

**Symptom.** A configured Kafka/SQS/Kinesis/Event Hub/Pub-Sub/RabbitMQ/NATS/
MQTT/Redis-Streams/object-store receiver fails to start; logs show
`<module> is required for this connector. Install it with: pip install <lib>`.

**Likely cause.** That receiver's optional client library isn't installed. The
suite imports broker/cloud clients **lazily** (only when the receiver starts), so
the base image ships **without** them — a deployment that uses none of these stays
slim and importable.

**Fix.** Install the library named in the error (it's also in the manifest's
`requires_pip`), then restart the backend:

| Source type | `requires_pip` |
|---|---|
| `kafka` | `confluent-kafka` |
| `aws_sqs`, `aws_kinesis`, `s3` | `boto3` |
| `azure_event_hub` | `azure-eventhub` |
| `gcp_pubsub` | `google-cloud-pubsub` |
| `rabbitmq` | `aio-pika` |
| `nats` | `nats-py` |
| `mqtt` | `paho-mqtt` |
| `redis_streams` | `redis` |
| `gcs` | `google-cloud-storage` |
| `azure_blob` | `azure-storage-blob` |

Add it to a derived backend image (recommended) or `pip install` into the running
container for a quick test. `webhook`, `hec`, `syslog`, and `file` are stdlib-only
(`requires_pip: []`).

**How to confirm.** Backend logs `Started push receiver <id> (<type>)` with no
`Could not start receiver` error.

---

## G. A push / syslog receiver isn't receiving

**Symptom.** A configured syslog/Kafka/queue source shows no events; webhook posts
work but socket/syslog forwarding doesn't.

**Likely cause / fix.**
- **Port not published.** Socket receivers (syslog) bind a port **inside** the
  container (default `514`, configurable `bind_host`/`port`/`protocol`). Docker
  must **publish** that port for external forwarders to reach it — the agnostic
  compose leaves push ports commented; add e.g. `- "1514:1514/udp"` (and/or
  `/tcp`) and recreate the backend. Privileged ports (<1024) need
  `CAP_NET_BIND_SERVICE` or a high host port.
- **Receiver didn't start.** Background receivers start on app startup and on
  source save; a missing optional dep (section F) or a config error stops them —
  check `docker logs tlsoc-backend` for `Started push receiver` vs `Could not
  start receiver`.
- **Webhook/HEC are route-driven, not background tasks** — they only receive via
  `POST /api/ingest/{id}`; there is no port to publish for them.

**How to confirm.** Send a test datagram/message; `GET /api/cases` (or the poll
stats) shows new activity; logs show the receiver emitting batches.

---

## H. No cases appear

**Symptom.** Cases / Scans are empty after deploy.

**Likely cause / fix.**
- **Nothing in scope.** Lower `severity_threshold` (a high value filters
  everything); check `in_scope_rules` (empty = all) and `excluded_rules`; confirm
  `suppression_rules` aren't dropping the events.
- **Correlation threshold not met.** The default correlation is `threshold`, `n=5`
  in a 120s window — a handful of stray events won't form a cluster. Lower `n`,
  widen `window_seconds`, or use `every` for rare/high-sev rules.
- **Source field-mapping wrong** (pull) — see D: rows arrive but the entity/rule
  fields don't resolve, so nothing correlates. Verify the mapping.
- **No poll / no push yet.** For pull sources run `POST /api/poll`; for push
  sources confirm the receiver is up (F/G) and the source is sending.

**How to confirm.** `POST /api/poll` returns non-zero counts; `GET /api/cases`
lists cases.

---

## I. Duplicate cases (this should not happen)

Cases are keyed by an **entity-centric cluster signature** (one open case per
`(entity_type, entity_value)`). Re-polling **attaches** new events to the existing
open case instead of creating a duplicate; the durable cursor uses an inclusive
lower bound + boundary-id dedup. **With multiple enabled pull sources**, the poller
also holds a per-cluster-signature in-flight lock during a fan-out tick, so two
sources polled in the same tick can never both create a case for the same signature.
If you genuinely see two *open* cases for the same entity, confirm the entity values
are byte-identical (a closed historical case does not block a new open case for
later activity).

---

## J. Enrichment / RAG / Standup "degraded"

**Symptom.** Thin enrichment, weak RAG, or the deterministic standup fallback.

**Likely cause (by design these degrade gracefully).**
- **Enrichment** (38 registered providers behind the `EnrichmentProvider` SPI;
  e.g. AbuseIPDB/VirusTotal are two of the keyed ones): without a given provider's
  key, that provider's context is unavailable, but the six keyless ones on by default
  (Shodan InternetDB, IPinfo Lite, RDAP, CIRCL hashlookup, SANS ISC DShield and
  Onionoo) still run, and GeoIP already in the source is still read. The other four
  keyless ones (Spamhaus, Team Cymru MHR, Robtex and crt.sh) are off until you turn them
  on. The abuse.ch trio (URLhaus, ThreatFox, MalwareBazaar) is on by default but
  needs the free abuse.ch Auth-Key (`ABUSECH_AUTH_KEY`): without it the three show
  **Needs key** in **Settings → Integrations → Enrichment** and send nothing.
- **abuse.ch lookups read `no_answer`** (the `query_status` in the details under the
  provider's result in **Try a lookup**): abuse.ch did not answer the lookup, most
  often because the Auth-Key is wrong or has been revoked (an abuse.ch outage reads
  the same). Create a new key and save it again. The `no_answer` result is cached
  like any other, so indicators already looked up show answers once their cached
  result expires.
- **RAG embeddings**: without an embedding/OpenAI key, the gateway **falls back to
  local hashing embeddings**; on Postgres without pgvector, to JSON cosine.
- **Standup**: if the summariser model is unavailable, it returns the
  **deterministic** summary.

**Fix.** Add the relevant provider keys you need (e.g. `ABUSEIPDB_API_KEY`,
`VIRUSTOTAL_API_KEY`, `ABUSECH_AUTH_KEY`, `EMBEDDING_API_KEY` / `OPENAI_API_KEY`; see
`docs/ENVIRONMENT.md` §2.7 for the full list of the 38 providers, and the Help Center's
**Where to find other keys** for where to create each one), or accept
degraded-but-working behaviour. A key saved in the Console lasts until the backend
restarts; put it in `.env` as well (the `TLSOC_` name the guide gives). While a key
saved only in the Console differs from `.env`, the Console installs no update.

**How to confirm.** The usage ledger records provider failures as `outcome: error`
(visible in the **Cost** summary). A standup summary that is *not* the
deterministic fallback means the model is reachable.

---

## J2. Teams alerts stop arriving

**Symptom.** A Microsoft Teams channel that used to receive alerts receives nothing,
and **Send test** fails or reports success without a message in Teams.

**Likely cause.** The channel's address comes from an Office 365 connector (the older
Incoming Webhook). Microsoft retired those webhooks in May 2026, so the address no
longer delivers.

**Fix.** In Teams, create a Workflows webhook from the template **Send webhook alerts
to a channel**, paste its address into the channel's **Workflows webhook URL** field
and set **Message format** to **Adaptive Card (Workflows)**. The Help Center's
**Where to find other keys** page shows each step. A workflow belongs to the person
who created it, so add a co-owner.

**How to confirm.** **Send test** posts a card in the Teams channel.

---

## K. Cost panel empty

**Symptom.** `GET /api/usage/summary` shows zeros.

**Likely cause / fix.** No LLM calls in the window yet, or the usage store isn't
being written (ES backend not connected / mgmt-key issue; on SQL, a DB write
failure). Run something that calls a model (investigate, chat, standup), then
re-check. Candidate cases registered by the poller cost **nothing** (deterministic
risk only), so a queue of candidates with an empty Cost panel is expected.

**How to confirm.** `GET /api/usage/summary?window_hours=24` returns non-zero
`call_count`/`total_tokens`.

---

## L. Kill switch engaged

**Symptom.** Polling stopped; investigations return a `needs_human` case with
*"Kill switch engaged; investigation skipped."*

**Fix.** Settings → **Caps & kill switch** → uncheck **Kill switch** → Save (or
`PUT /api/settings -d '{"caps":{"kill_switch":false}}'`). With `setup_complete`
true and `polling_enabled` true, saving restarts the poller.

**How to confirm.** `GET /api/settings` shows `caps.kill_switch:false`; a
subsequent `POST /api/poll` runs normally.

---

## M. "Everything routes to NEEDS_HUMAN"

**Symptom.** Every case lands in `needs_human`, often with low/zero confidence.

**Likely cause.** No or invalid LLM key → the system **fails safe to a human**
(the router defaults to UNCERTAIN; any pipeline failure yields `needs_human`
rather than dropping the alert). In the same situation a chat answer carries a notice
that the model is not configured or its key was rejected; questions about the product
are still answered at no cost from the bundled Help Center.

**Fix.** Configure a valid provider key (Settings shows `anthropic_api_key:
configured ✓` and/or `openai_api_key: configured ✓`); confirm the per-role model
names are valid for that provider.

> **A registered local / self-hosted (LiteLLM-compatible) model behaves the same
> way.** If a role is pointed at a custom model whose `base_url` is unreachable,
> whose endpoint requires a key you didn't set (`litellm_api_key` / `LITELLM_API_KEY`
> blank), or that returns an incompatible response shape, the gateway call fails and
> the case fails safe to `needs_human` (a chat turn shows the provider notice) —
> exactly like a missing cloud key. Use **Settings → Models → "Add local model" →
> Test** (`POST /api/llm/providers/test`, non-metered) to isolate a bad `base_url` /
> missing key from an unrelated pipeline issue before touching anything else.

**How to confirm.** The provider shows configured; the usage ledger stops logging
`outcome: error` for completions; new investigations produce real verdicts.

> This is fail-safe behaviour, not a bug: routing to a human beats silently
> dismissing an alert.

---

## M2. A rule never auto-closes and the agent reports "no context" for a field that is there

**Symptom.** One detection rule routes to `needs_human` on essentially every case,
and the case evidence says something like *"…alert from 10.97.3.201; no HTTP or
execution context."* — while a direct query against the index shows the record
plainly carries `url.path`, `http.request.method` and `user_agent.original`. Raising
`investigator_model.max_tokens` or `caps.timeout_seconds` changes nothing, and
growing the analyst-confirmed precedent corpus for that rule changes nothing either.

**Likely cause.** The agent is telling the truth about *its inputs*. Each sample
event reaches the model as a **bounded projection** of the record, not the whole
record, and the field that decides your rule is not in the projection. Before
0.1.13 that projection was a fixed seven keys with no way to widen it; since 0.1.13
it defaults to the ECS set that usually carries the verdict, but a source with a
non-ECS schema (a vendor prefix like `data.url`, a custom detection field) still
needs to name its own paths. The tell that it is this and not a model problem: the
verdict does not improve with more tokens, more time, or more precedent, because
none of those supply a missing per-case discriminator.

**Fix.** Add the deciding paths to the evidence projection.

1. **Find out what your alerts actually carry.** Open **Sources → your source →
   Advanced — field mapping**, paste one real alert record and press *Suggest
   mappings*. `POST /api/sources/{id}/analyze-sample` returns
   `suggested_evidence_fields` — which of the default evidence paths that record
   carries — alongside the full `fields` inventory of every path in it.
2. **Set the projection.** Deployment-wide in **Settings → General → Case evidence
   fields**; for a single source, through its `evidence_fields` config key on
   `POST /api/sources` (there is no per-source Console control for this yet). Paths
   are dotted and are read the same way as the field mapping, so `data.url` and
   `data.srcip` work. An empty list restores the pre-0.1.13 identity-only
   projection; `["*"]` sends the whole record, bounded only by the per-event
   character budget beside it.
3. **Re-investigate one case** and read the new verdict and evidence.

**How to confirm.** Ask the agent in **Chat** to query the source for the entity
(e.g. `ip:10.97.3.201`) and look at the result table: each row now carries the fields
you added. That is the direct check — the rows the agent sees are the rows you see.

> **Two things that will NOT confirm it.** The Investigation trace shows the audited
> prompt *excerpt*, which is truncated at 1,000 characters and begins with the
> memory, runbook and precedent blocks, so it usually ends before the sample events;
> its absence there proves nothing. And a free-text `contains` query is an analysed
> *term* match, not a substring scan: it matches a word in an analysed field
> (`message`, `event.original`) but matches an exact-value `keyword` field only
> against its whole value, so `contains: "editpdf"` will not find
> `/mod/assign/feedback/editpdf/ajax.php`. The projection is the fix; the search
> disclosure only stops a zero being misread as an absence.

> **Rules that genuinely have no per-alert context are a different problem.**
> Aggregation and ES|QL detections (excessive-404 enumeration, session-key reuse
> across IPs, request-rate credential stuffing) alert on a *count*, so no single URL
> or user agent exists to attach. Widening the projection correctly does nothing for
> them: they need analyst precedent (§ Settings → Correlation, risk, auto-close →
> precedent) or a suppression/analyst policy, not more fields.

---

## N0. A replay experiment reports "insufficient evidence"

**Symptom.** A `replay_experiment` job succeeded, but `arm_comparison.verdict` is
`insufficient_evidence` or `indistinguishable_from_noise` and there is no number to
act on.

**Cause.** That is the answer, not a failure. The harness measures each arm's own
self-consistency first and refuses to call a difference real unless it clearly exceeds
that floor. Read `reason`: `noise_floor_not_measured` (`repeats < 2` cannot measure a
floor at all), `run_incomplete` (an interrupted or cancelled run), `no_paired_fixtures`,
`single_arm`, or `noise_floor_undersampled` (repeat cells were lost to exclusion, so the
floor rests on fewer comparisons than the table it would gate — `noise_floor_coverage`
shows the shortfall). An insufficient-evidence result carries its raw counts and NO
rate, difference or p-value: it is never converted into a score.

A separate verdict, `underpowered`, means the difference DID clear the floor but this
many discordant pairs cannot reach `alpha` under any split — add fixtures. Distinguish
it from `indistinguishable_from_noise` by reading `above_noise_floor` and
`significant_at_alpha`, which are reported separately from their conjunction
`exceeds_noise_floor`.

**Fix.** Run with `repeats >= 2`, enough fixtures for the paired table to be
informative (check `arm_comparison.n_pairs`, `b` and `c` — never read `p_exact`
without them), and a `spend_bound_usd` high enough that the run does not cancel.

**Also note.** The harness cannot answer a retrospective question about a change that
already shipped: the originating log events age out and the stored fallback strips
record content, so no fixture for a past build can be rebuilt. Capture runs forward.
See [`docs/development/replay-harness.md`](development/replay-harness.md).

**How to confirm.** `report.json` carries `noise_floor.measured: true`, a non-zero
`arm_comparison.n_pairs`, and `spend.tripped: false`.

---

## N0b. A replay experiment failed with "cannot be resumed"

**Symptom.** A `replay_experiment` job that was running when the worker restarted comes
back `failed`, with a failure reason saying the run cannot be resumed.

**Cause.** Deliberate. `spend_bound_usd` applies to the whole job, and a run's accrual
is read from a run-scoped ledger mirror a new worker cannot reconstruct. Resuming would
hand the remaining fixtures a fresh, untouched copy of the ceiling and let one
interruption spend it twice.

**Fix.** Submit a new run for the remaining fixtures. The first attempt's spend is
already visible in the usage ledger under `surface = "replay"` and in its keyed
`job:<id>:replay-spend` audit row; the refusal itself spends nothing.

---

## N. Settings won't save / read-only

**Symptom.** The Settings form is disabled, or a PUT returns `403 Settings are in
read-only mode`.

**Fix.** Disable `read_only_settings_mode` (the PUT that turns it off must set
`read_only_settings_mode: false`):
`curl -X PUT .../api/settings -d '{"read_only_settings_mode": false}'`.

**How to confirm.** `GET /api/settings` returns `"read_only": false`.

**Symptom: a save answers `503 audit_unavailable`.** Since Round 14 every settings, user,
role, source, runbook and dashboard change, and every job file download, writes its
audit row first; when the row cannot be written, nothing changes. Check the audit
store's health and the management key's write rights. On an Elasticsearch state backend
upgraded from an earlier build, the backend extends the audit mapping itself at every
start. When its log says it could not ("Audit template ... could not be read" or "could
not be updated", "Audit index mappings could not be read", "Audit index ... mapping could
not be extended", or "Audit index ... already maps ... another way"), apply the shipped
audit template and roll the audit write index (`docs/operations/upgrades.md`, "Applying
the Round 14 audit template"): until the mapping is extended, a date-like value in an
audit row can map a field as a date and later rows are refused.

**Symptom: on PostgreSQL the Audit log's People and settings or Agent activity view
answers `503 audit_unavailable`, while All still works, and account activity is empty.**
An earlier build could not read an audit row with a `\u0000` in it through a filter;
one failed sign-in with a NUL in the username wrote such a row. Upgrade: the current
build cleans audit text on write, refuses such usernames (a sign-in with one is an
ordinary `401`), and reads older rows as if
they had been cleaned (they are never rewritten). Read-only check for stored rows:
`SELECT count(*) FROM audit WHERE strpos(doc::text, '\u0000') > 0;`. A failed read is now
reported as `503 audit_unavailable` by account activity and as "The audit trail did not
answer" by chat, never as no rows.

---

## O. Invalid `correlation_rules` JSON

**Symptom.** The per-rule correlation editor shows an invalid-JSON hint and
changes don't persist; a PUT returns `422 Invalid settings`.

**Fix.** Make it valid JSON — a map of rule value → `{ mode, n, window_seconds,
group_by }` (see `docs/USAGE.md` §9). A `422` means schema validation failed (e.g.
`n < 1`, unknown `mode`/`group_by`).

**How to confirm.** Save succeeds; `GET /api/settings` reflects your map.
