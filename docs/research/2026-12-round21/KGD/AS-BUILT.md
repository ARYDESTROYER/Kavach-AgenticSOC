# KGD part 1, as built

Round 21, package KGD (key guides), part 1: the guide data, the generator with `--check`, the
drawings, the two Help Center pages, the manifest and enrichment corrections, the Teams payload
mode and the records of SPEC section 14 part 1. Built on branch `r21/kgd` from `05583ede` (the
Round 21 specifications and sign-off). Part 1 has no Console work; part 2 (the Console module,
the hosts, the Console pictures) follows after UIL and SRC part 2.

This note replaces the `KGD/HANDOFF-part2.md` that SPEC section 15 names: the hand-off to part 2
is section 5 below.

## 1. What shipped

Five commits on top of `05583ede`, one per SPEC section 15 step, then the commit of this note; the three review fix commits follow (section 8).

### 1.1 Contracts (step 1)

* `AuthField.generate` (`""` or `"token"`, default `""`) and `ConnectorManifest.read_support`
  (`"supported"` or `"not_yet"`, default `"supported"`) in `backend/app/connectors/base.py`, both
  additive with defaults, so every existing manifest and stored source reads as before.
* `webui/src/lib/types.ts` gains the two optional fields. Manifests are not in the OpenAPI
  document, so `npm run check:types` reports no drift and `openapi.json` and
  `api-types.gen.ts` are unchanged.

### 1.2 Honest manifests (step 2)

* Elasticsearch: the module constant `READ_ONLY_KEY_REQUEST` (one `POST /_security/api_key`
  request naming `agentic-soc-read`, role `agentic_soc_read`, no cluster privileges, `read` and
  `view_index_metadata` on `all-logs-*`), used as the key field's `help_code`; the key field's
  `help_link` and the manifest's `docs_url` point to the Elastic API key page; new help for the
  address, the key and the index patterns; plain numbered setup text E.
* OpenSearch and Wazuh: `read_support="not_yet"` and copy that says the bundled driver cannot
  read them yet (setup text O and W).
* Webhook and HEC: setup text K and H; the token and shared secret fields offer
  `generate="token"`; the HEC manifest copies the webhook's fields deeply and relabels the token
  **HEC token** with the `Authorization: Splunk` header as its code; the unused `path` config
  field is gone (a stored `path` is ignored, pinned by a test); both docstrings no longer claim
  that stock HEC senders work unchanged.
* Syslog S, Kafka F (no default changes, KGD-D24), Event Hubs field help, S3 setup text 3, and
  the registry's default setup help as numbered plain steps.
* abuse.ch: the trio's manifests are key-gated (`keyless=False`, one `abusech_auth_key` secret
  field shared by all three, the free tier line, the five setup steps, default on); a lookup
  abuse.ch does not answer is a neutral result marked `no_answer` (KGD-D8). VirusTotal,
  AbuseIPDB and GreyNoise copy per SPEC 5.7.7.

### 1.3 Teams (step 3)

* `TeamsChannel.send` sends an Adaptive Card 1.4 (subject, the case facts as a FactSet, the text)
  when the channel's `config.payload_format` is exactly `adaptive_card`; any other value or none
  sends the MessageCard exactly as before (KGD-D9). The `NotificationChannelConfig` docstring
  says so.
* The rollback lane gains one unconditional Round 21 KGD scenario: release N saves a Teams
  channel with `payload_format`, the previous release reads and rewrites the preferences, and N
  reads the key back. Its unit cases are in `scripts/test_rollback_lane.py`.

### 1.4 Guides, generator and pages (step 4)

* Guide data: 14 TOML files under `docs/guides/keys/`, 12 ready (G1 to G12) and 2 held
  (`opensearch-read-user`, `wazuh-read-user`). No Console figures yet (part 2 captures them).
* `scripts/build_key_guides.py` (stdlib only; imports `build_release_notes.py` for its text
  rules and WebP reader) validates the data (plain text with two inline marks, code rules,
  credential and placeholder rules, official link hosts, drawing frames, contrast in both
  themes, the 180 day age warning) and writes 30 drawings
  (`docs/assets/guides/<guide-id>/<frame-id>-{light,dark}.svg`), the two pages
  `docs/sources/keys.md` and `docs/administration/keys.md`, and the Console data
  `webui/src/soc/key-guides/guides.gen.json` and `guide-index.gen.json`. `--check` exits 1 on
  invalid guide data or stale output and 2 when it cannot read its inputs.
* `scripts/test_build_key_guides.py` (46 cases after the review) and
  `scripts/check_guide_links.py` (by hand, needs egress; not in CI). The checker asks the guides'
  official links, the vendor addresses their steps name (code spans such as
  `virustotal.com/gui/my-apikey`) and, with `--extra`, the manifest links the Console shows beside
  guided fields, which `KEY_GUIDE_LINKS_OUT=<file> python -m pytest -q
  tests/test_key_guides.py -k manifest_links` lists from `backend/`.
* Help Center: two nav lines (**Where to find source keys** after the support matrix, **Where to
  find other keys** after Notifications), the anchored `/guides/` exclusion,
  `NON_BUNDLED_DOC_DIRS` gains `guides`, and the bundle check requires every guide picture
  (`REQUIRED_DOC_ASSET_DIRS`).
* CI: the docs lane runs `python scripts/test_build_key_guides.py` and `python
  scripts/build_key_guides.py --check`; `DOCS_GENERATED_CHECKS` and the CI contract test pin it.
* `backend/tests/test_key_guides.py`: targets are real fields, no field has two ready guides,
  held guides only for `not_yet` connectors, the Elasticsearch code equals the manifest's
  request and grants read only, enrichment guides link the provider's own vendor, enrichment and
  AI guides say updates wait for `.env`, no compatibility names minted, the portability scan,
  the pages are in the knowledge corpus, and the generator imports only the standard library.

### 1.5 Docs and records (step 5)

`SECURITY.md`, the `config.py` comments, the `deploy/docker-compose.tlsoc.yml` comment,
`DEPLOY.md`, `.env.example`, `docs/ENVIRONMENT.md`, `docs/USAGE.md` and
`docs/TROUBLESHOOTING.md` (the trio needs its key; `no_answer`; Console keys and updates; a new
section J2 for Teams alerts that stop arriving); `docs/intelligence/enrichment.md` (abuse.ch
needs a key, one key serves all three, `no_answer`, the guide links);
`docs/administration/notifications.md` (a Microsoft Teams section: Workflows webhooks, the retired
connector, the two message formats, `payload_format`); `docs/sources/http-syslog.md` (a Splunk
HEC (HTTP Event Collector) section, headed "Splunk HEC-compatible" until the review, with the
real address, the `Splunk` header and why `/services/collector` senders cannot reach it; guide
links; the example host is `soc.example.com`);
`docs/sources/pull.md` (OpenSearch and Wazuh guides wait for their read path); and
`docs/sources/support-matrix.md` (sign-off S8: a Key guides table linking each connector's
guide, pinned by `test_support_matrix_links_every_ready_source_guide`). The knowledge corpus is
regenerated (1,510 chunks). `deploy/docker-compose.agnostic.yml` keeps its stale "keyless"
comment because it is the frozen updater base (KGD-D27).

## 2. Deviations from the SPEC

1. **G4 example host.** The HEC guide's example request uses `"host": "sensor-07"`, not
   `web-01`. With `web-01` in the corpus, the chat question "explain the alert from host web-01"
   in `test_app_knowledge.py` routed to product help instead of the case question.
2. **Official links moved to current pages.** The Fluent Bit HTTP output
   (`/manual/data-pipeline/outputs/http`), the Elastic create API key reference
   (`/docs/api/elasticsearch/operation/operation-security-create-api-key`) and the Elastic
   connection details page (`/docs/solutions/elasticsearch-solution-project/search-connection-details`)
   had moved; the guides cite the current addresses. Two links still answer through a redirect
   (section 4.3).
3. **The page intro's Console sentence is conditional.** "Where a guide ends in this Console,
   its last picture shows it." is written only when a guide on the page has a Console figure.
   Part 1 has none, so neither page says it yet; it appears once part 2 adds the figures.
4. **Text rules split prose from drawing words.** Alt texts and drawing words (titles, path
   crumbs, headings, labels, notes) are checked without the lone asterisk rule, so a pattern
   such as `all-logs-*` can appear in a drawing. Guide prose also refuses square and curly
   brackets and HTML entities outside code, which keeps Markdown links and templating out of
   text the Console renders as text.
5. **HEC module docstring.** SPEC names the HEC docstring; the module docstring of
   `receivers/webhook.py` made the same claim and is corrected too.
6. **MessageCard refactor.** The MessageCard and the Adaptive Card share one `_FACTS` table.
   The MessageCard's output is unchanged, pinned by a byte-for-byte test.
7. **`validate_bundle` gains an opt-in `docs_source` parameter** for the picture check, so the
   existing callers and tests that validate a bundle without a source tree keep working.
8. **B8 `CONTENT_SETS` line not added (contract C6).** FIX's guard
   `backend/tests/test_shipped_content_portable.py` is not in `05583ede`. `test_key_guides.py`
   runs a local strict scan of the guide data now, and once the guard exists it requires
   `CONTENT_SETS["key_guides"]` in strict mode. INT adds to FIX's guard:
   `"key_guides": ContentSet("strict", lambda: _files("key_guides", ["docs/guides/keys/*.toml"]))`
   (or the guard's equivalent form).
9. **Rollback lane order.** The KGD scenario is added on `05583ede`, not after RBT's. INT keeps
   both scenarios when it merges (RBT's first, then KGD's) and reruns the lane.
10. **`READ_ONLY_KEY_REQUEST` not rebased on FIX.** FIX is not in the base. The `elastic.py`
    edit touches only the new module constant above the class and `ElasticConnector.manifest()`;
    INT resolves any conflict with FIX's changes to the rest of the file in FIX's favour outside
    those two places.
11. **`CONTRIBUTING.md`.** Its docs lane row now mentions the key guides; the file is not in
    SPEC 4.1's list.
12. **Extra records.** `docs/TROUBLESHOOTING.md` section J2 (Teams) and the support matrix's
    Key guides table with its test (sign-off S8) go beyond SPEC section 14's list.
13. **Console behaviour the part 1 docs describe before part 2 builds it.** Part 1 ships no
    Console code, so these docs claims are true only once part 2 lands, and part 1 and part 2
    must ship in the same release (wave 1 must not be released or promoted to `main` without KGD
    part 2):
    * **Generate a token** under the webhook and HEC token fields (`AuthField.generate`), named
      by the receiver and HEC guides and `docs/sources/http-syslog.md`.
    * The Teams channel's secret field labelled **Workflows webhook URL** (today **Incoming
      Webhook URL**), named by the Teams guide, `notifications.md` and TROUBLESHOOTING J2.
    * The Teams **Message format** select with **Adaptive Card (Workflows)** and **Message card
      (older format)**, and `addChannel('teams')` writing `payload_format: 'adaptive_card'`
      ("A new Teams channel uses it" in `notifications.md`; today a new channel writes no
      format and so sends a MessageCard).
    * Connector setup text rendered under **How to connect** in the **Add a source** flow
      (`setup_help` has no renderer today), which `support-matrix.md` describes.
    * The shared abuse.ch key state: saving the key on one panel marks all three **Key set**
      (`enrichment.md`); today only the saving row updates (SPEC 2.1).

    `test_key_guides.py::test_console_shows_what_the_docs_name` holds the five labels, the
    `'adaptive_card'` mark and `setup_help`: it checks that the docs still name each label now,
    and once part 2's `webui/src/soc/key-guides/lookup.ts` exists it fails unless the Console
    source holds every one. The abuse.ch key state has no string to pin; INT and REC confirm it on
    the merged Console.

## 3. Measurements

* Drawings: 30 SVG files, 68,248 bytes in all; the largest 3,611 bytes
  (`elasticsearch-read-key/form-*`), the smallest 1,719 bytes; every one under the 16 KiB file
  bound and 640 px wide.
* Console data: `guides.gen.json` 31,810 bytes after the review (31,760 as first built; 12
  guides, 52 steps, 4 code blocks),
  `guide-index.gen.json` 3,955 bytes (17 entries over the source, secret, enrichment and
  notification surfaces). Neither is imported yet, so the entry chunk is unchanged: 318,013 B
  unstamped with `vite build` (the part changes two optional type fields only).
* Help Center: 101 public pages (`check_docs.py`), a strict bundle build that excludes
  `docs/guides/` and contains `assets/guides/`, `--check-only` consistent.
* Knowledge corpus: 1,510 chunks, current.
* Link check (`scripts/check_guide_links.py`, by hand on 22 December 2026): 19 of 19 guide links
  answered as first built. After the review the checker also asks the step addresses and the
  manifest links (`--extra`): 26 of 31 addresses answered. The five that did not refuse the
  checker's client, not the page: `auth.abuse.ch` (404 to the checker, 200 to a browser client),
  the AbuseIPDB key page at both spellings (403, a sign-in page) and the GreyNoise key page (403
  to the checker; to a browser client it redirects to `viz.greynoise.io/workspace/api-key`, which
  asks to sign in). The first run of the wider check found the GreyNoise manifest's documentation
  link answering 404; it now points at the Community API page the guide cites (section 8).
* Rollback lane on a local PostgreSQL 16: both scenarios passed (the pinned v0.2.0 at
  `57eab676` and the self-forward), including "release-n again: the Teams channel keeps
  payload_format adaptive_card".

## 4. Tests and gates run in the package

### 4.1 Passed

* New backend tests: `test_round21_kgd_manifests.py`, `test_round21_enrichment_keys.py`,
  `test_notifications_teams.py`, `test_key_guides.py`: 72 passed, 2 skipped after the review (69
  and 1 as first built). The skips are the FIX guard part (deviation 8) and the Console half of
  the label hold until part 2 (deviation 13).
* Updated and pinned backend tests, all passing: `test_ingest_customization.py`,
  `test_round3_wave2_enrichment.py`, the enrichment, connector, receiver, health, readiness,
  notification, route coverage and records files that import or pin what changed,
  `test_app_knowledge.py`, `test_release_version_guards.py` and `test_verdict_stability_gate.py`.
  The whole backend suite is left to the merge step.
* Scripts: `test_build_key_guides.py` 38 (46 after the review), `test_build_docs_bundle.py` 17,
  `test_check_ci_contract` 84, `test_rollback_lane` 53.
* `build_key_guides.py --check` (12 ready, 2 held, 30 drawings), `check_docs.py`,
  `build_app_knowledge.py --check`, `check_version.py`, `build_release_notes.py --check`,
  `build_hunt_usecases.py --check`, `check_ci_contract.py`, the docs bundle build and its check.
* ruff fatal (the CI pin) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and
  `scripts`: clean.
* Console: `tsc --noEmit` clean, eslint clean on `src/lib/types.ts`, `npm run check:types` no
  drift, the source tree guards (spelling, grammar, popover names, route standard, retired tabs,
  relative time, material, download revoke, API types, Settings copy: 203 cases) pass, and
  `vite build` succeeds.
* The spine check against `92ace0fe` is empty, and no added line carries an em or en dash.

### 4.2 Not run here

`npm run test:strict`, `npm run lint` over the whole tree and `npm run gates` are left to the
merge step; part 1 adds no Console code.

### 4.3 Redirects the link check followed

* The OpenAI help article on key permissions now lands on "Managing projects in the API
  platform". G10's step 2 keeps SPEC open point 3's fallback in mind: check the permission
  names at capture time in part 2.
* The AbuseIPDB documentation root lands on its API v2 page.
* The GreyNoise key page `viz.greynoise.io/account/api-key`, which G9's step 1 and the provider's
  setup step name, redirects to `viz.greynoise.io/workspace/api-key` (seen in the review's check).
  The old address still leads there; part 2 checks the page at capture time and, if the move is
  permanent, updates the guide, the setup step and `verified_on` together.

## 5. Hand-off to part 2

* **Data shapes.** The JSON files match SPEC 5.5 exactly (`schema` 1, `generator`
  `scripts/build_key_guides.py`); `types.ts` and `lookup.ts` are part 2's. The index's `help`
  is a Help Center path with an anchor, such as `sources/keys/#elasticsearch-read-key`; a
  figure's `src` is under `assets/guides/`.
* **Console figures.** Add each crop to the TOML as a `console` frame after capture (SPEC
  section 12 lists the scenes and targets), then regenerate. The generator already checks a
  Console WebP's size, width and manifest target, and fails on a Console WebP no guide uses.
  The page intro's Console sentence appears by itself once a figure exists.
* **Anchors.** Hosts look guides up by `(surface, id, field)` through the index; the anchors and
  test ids are those of SPEC 5.9 and 5.10 (`data-guide-field`, `enrichment-provider-keys`,
  `wizard-ai-keys`).
* **Controls the copy already names.** **Generate a token** under the webhook and HEC token
  fields (`AuthField.generate == "token"`), and the Teams **Message format** select writing
  `payload_format` (`adaptive_card` for a new channel; a channel without it shows **Message card
  (older format)**). The docs describe both already.
* **Everything deviation 13 lists** must ship in part 2; `test_console_shows_what_the_docs_name`
  turns its Console half on when `key-guides/lookup.ts` lands. Wave 1 is not released or
  promoted without part 2.
* **`no_answer` in Try a lookup** (review KGD-T8). The mark sits inside the fenced raw JSON under
  a green "no malicious verdict" badge. Part 2 (or ROADMAP if out of scope) shows a plain muted
  line, "abuse.ch did not answer this lookup.", when a provider's `raw.query_status` ends in
  `no_answer` (the value is fenced, so match the end of the string). Part 1's copy now says where
  to look today: the `query_status` in the details under the provider's result.
* **Part 2 doc edits** (SPEC 14 part 2) are untouched: `INSTALL.md`, `first-run.md`,
  `pull.md`'s "How to create a read-only key" line and `event-logs-by-push.md` become **Where do
  I find this?**.

## 6. Hand-off to SRC

* `ConnectorManifest.read_support` is in `base.py`; SRC part 1 adds `presets` after it.
* `registry.py`: KGD changed only `_default_setup_help`; SRC rebases `_with_browse` on it.
* `docs/sources/http-syslog.md`: KGD added the **Splunk HEC (HTTP Event Collector)** section
  (between the webhook and Syslog sections; it was headed "Splunk HEC-compatible" until the
  review) and changed the example host; SRC adds its Syslog "Message format"
  subsection on top.

## 7. Records for REC

### 7.1 CHANGELOG `[Unreleased]`

* Added: key guides with drawings, official links and a checked-on date, under every credential
  field of the source flow and on the enrichment, AI key and Teams surfaces (Console in part 2);
  two Help Center pages, **Where to find source keys** and **Where to find other keys**;
  **Generate a token** for webhook and HEC sources; the support matrix links each connector's
  guide.
* Changed: abuse.ch URLhaus, ThreatFox and MalwareBazaar need a free Auth-Key (abuse.ch has
  required one since 30 June 2025) and show **Needs key** until it is saved; one key serves all
  three. New Teams channels send an Adaptive Card to a Workflows webhook. The Elasticsearch key
  request is one request named `agentic-soc-read`; it names the default pattern `all-logs-*`
  and the Console writes the source's own patterns in. Connector setup text is plain numbered
  steps. OpenSearch and Wazuh say they cannot be read yet.
* Removed: the unused webhook URL path field.
* Fixed: the HEC connector no longer claims stock HEC senders work unchanged; it names its real
  address and the `Splunk` header.
* Contracts: `AuthField.generate`, `ConnectorManifest.read_support`, Teams `payload_format`; an
  unanswered abuse.ch lookup is marked `no_answer`.

### 7.2 What's new

* Kind `new`, area `platform`, title **Where do I find this?**, summary "Step-by-step guides
  under each key and address field show where to create it, with drawings of the vendor's
  screen and pictures of this Console.", screenshots
  `docs/assets/releases/0.2.2/key-guide-{light,dark}.webp` of the Elasticsearch key guide open
  on the Demo source's Configuration tab (REC captures them after part 2).
* Kind `improved`, area `intelligence`, title **abuse.ch needs a key**, summary "URLhaus,
  ThreatFox and MalwareBazaar now ask for the free abuse.ch Auth-Key, which abuse.ch requires,
  and show Needs key until it is saved."

### 7.3 Help Center pages

New: `sources/keys.md`, `administration/keys.md` (generated; never edit by hand). Changed:
`sources/http-syslog.md`, `sources/pull.md`, `sources/support-matrix.md`,
`intelligence/enrichment.md`, `administration/notifications.md`.

### 7.4 Known limitations (0.2.2)

* Pictures are drawings, not vendor screenshots; vendor screens change, and each guide shows
  when it was checked.
* OpenSearch and Wazuh guides wait for their read path.
* There is no HEC-compatible `/services/collector` address; Splunk forwarders and the Fluent Bit
  `splunk` output cannot send to the HEC connector.
* Keys saved in the Console last until the backend restarts, and while one differs from `.env`
  the Console installs no update.
* An abuse.ch lookup that gets no answer (a wrong or revoked key, an outage) is a neutral result
  marked `no_answer` and is cached like any result, so a corrected key shows on new lookups first.
* Teams renders a Markdown subset in both message formats, so a log-derived value can show as a
  link (as before this release); the older Teams format stays selectable until a tenant check.
* The frozen updater base's compose file still calls the abuse.ch trio keyless in a comment.
* The queue consumer defaults keep their compatibility names.
* Part 2 items, if they remain true: pictures show inline from a 38rem panel and behind **See the
  picture** below it (phones, narrow windows); guides not checked with a screen reader in the
  sandbox.

### 7.5 ROADMAP

* An HEC alias path (`/services/collector`).
* Guides for Kafka, AWS, Google Cloud and the other queues.
* Vendor screenshots in the Help Center only after legal review.
* The link checker in a scheduled job with egress.
* A versioned migration of the queue consumer defaults `tlsoc-agentic-triage` and `tlsoc-1`
  (Kafka and Redis Streams group, MQTT client id, Redis Streams consumer) that keeps committed
  offsets.
* Escaping Markdown (`[`, `]`, `(`, `)`, `*`, `_`) in Teams fact values and text for both
  formats.
* The frozen compose comment, with the next updater base version.

### 7.5a From the review (for REC and INT)

* **Release gate bullet** for `docs/releases/channels.md` (review KGD-T4; REC owns the file):
  "Where the network allows, run `python scripts/check_guide_links.py` (with `--extra` and the
  manifest link list from `backend/`, see `scripts/check_guide_links.py`), walk again any guide
  the docs lane reports as checked more than 180 days ago, update its `verified_on` and run
  `python scripts/build_key_guides.py`." In GitHub Actions the generator now also annotates the
  guide file with a warning when its check is due.
* **The HEC "compatible" wording elsewhere** (review KGD-T6). KGD renamed only its own heading
  and support matrix rows. These still call the connector HEC-compatible, and
  `docs/INGESTION.md` still says any HEC forwarder can send: `README.md`, `COMPATIBILITY.md`,
  `docs/INGESTION.md`, `docs/reference/compatibility.md`, `docs/sources/index.md` and the
  `SourceType.HEC` comment in `backend/app/constants.py`. REC (or INT) aligns them to "Splunk
  HEC (HTTP Event Collector)" and drops the any-forwarder claim.
* **Generated-page comments in the chat corpus** (review KGD-T12). The "Generated by ...; do
  not edit." comment of both key guide pages, like the hunt use cases page's, enters
  `app_docs.json` as page text. A later package (INT or a ROADMAP line) strips `<!-- ... -->`
  comments in `scripts/build_app_knowledge.py` before chunking and regenerates the corpus; KGD
  does not own that script.

### 7.6 AGENTS.md layout lines

`docs/guides/keys/` (guide data, excluded from the Help Center build), `scripts/build_key_guides.py`
with `test_build_key_guides.py` and `check_guide_links.py`, the two generated pages, the drawings
under `docs/assets/guides/`, `webui/src/soc/key-guides/**` (generated JSON now, the module in
part 2), `AuthField.generate`, `ConnectorManifest.read_support`, Teams `payload_format`, and the
docs lane step. The design system and UI standard lines of SPEC section 14 are part 2's.

## 8. Review and fixes

Two independent reviews of `51131f55` (contract and correctness; tests, docs and operability)
reported 17 findings. Each was checked against the tree before fixing; 17 confirmed, none
refuted. Fixed in `d699aa4e` (generator), `416a93b7` (link checks, held labels) and `898ff346`
(copy), plus this note.

| Finding | Verdict | Resolution |
|---|---|---|
| KGD1-R1 docs describe Console behaviour part 1 does not ship | Confirmed | Deviation 13 lists all five items; the support matrix names **Add a source**; `test_console_shows_what_the_docs_name` holds the labels for part 2; release coupling stated in sections 2 and 5 |
| KGD1-R2 bracket and padded-mark rules untested | Confirmed | `test_refuses_brackets_and_padded_marks`; both mutations now fail the suite |
| KGD1-R3 unused `unicodedata` import | Confirmed | Removed |
| KGD1-R4 Journal dated a day late; "Five commits" | Confirmed | Section 1 counts the note's commit; the returned Journal entries are dated 22 December 2026 |
| KGD-T1 tree tests break when a guide is re-checked | Confirmed (5 failures, 9 errors reproduced) | Tree tests use the newest `verified_on`; the age test follows the oldest ready guide; `test_tree_dates_follow_a_guide_checked_again`. The optional one-day slack for `verified_on` is not taken: SPEC 5.1 says "not after the generator's today" |
| KGD-T2 no British spelling check on guide copy | Confirmed | `check_plain` refuses the Console guard's American spellings in our own words (code spans, `**` labels, drawing words and official page titles keep theirs); tested |
| KGD-T3 link checker reads only `guide.links` | Confirmed | Step addresses and `--extra`; the manifest list test; offline checker tests; the wider check found and fixed the GreyNoise 404 |
| KGD-T4 nothing makes the by-hand check or the re-check happen | Confirmed | The age warning says what to do and annotates the guide file in GitHub Actions; the channels.md release gate bullet is handed to REC (section 7.5a) |
| KGD-T5 deviation 13 incomplete | Confirmed | Same fix as KGD1-R1 |
| KGD-T6 new HEC heading and row say "compatible" | Confirmed | Heading, both support matrix rows and the page description renamed; other files handed on (section 7.5a) |
| KGD-T7 description promises single sign-on guides | Confirmed | Named only while a ready guide targets `sso`; tested |
| KGD-T8 `no_answer` hard to see in Try a lookup | Confirmed | Guide, setup step, enrichment page and TROUBLESHOOTING say where it shows; the Console line handed to part 2 (section 5) |
| KGD-T9 Journal dated a day late | Confirmed | As KGD1-R4 |
| KGD-T10 two forbidden-import assertions could never fail | Confirmed | Full dotted names checked; self-test of the check |
| KGD-T11 write mode deletes stale drawings silently | Confirmed | Each removal is named on standard error; tested |
| KGD-T12 generated comment enters the chat corpus | Confirmed | Not KGD's script; handed to INT or ROADMAP (section 7.5a) |
| KGD-T13 conftest docstring calls abuse.ch keyless | Confirmed | abuse.ch dropped from the keyless list |

Deviations added by the fixes: the spelling rule (KGD-T2) and the conditional administration
description (KGD-T7) go beyond SPEC 5.4 and 5.6; the age warning gains a second sentence and a
GitHub annotation after SPEC 5.4's pinned first sentence; the GreyNoise `docs_url` change goes
beyond SPEC 5.7.7's copy; `check_guide_links.py` gains `--extra`; `backend/tests/conftest.py`
(a docstring line) is outside SPEC 4.1's list. FIX's `conftest.py` change is far from that line.

## 9. Journal entry

Returned in the package's final report for the orchestrator to append.

---

# KGD part 2, as built

Round 21, package KGD (key guides), part 2: the Console. Built on branch `r21/kgd` from
`e5109aaf` (wave 1 merged and its sign-off rulings), after part 1 and its review fixes. Part 2
adds the lazy key guide module, the triggers under every guided credential field, the field help
grammar of KGD-D4, the enrichment, Secret keys, setup wizard and Teams surfaces, the plain-text
setup help, **Generate a token**, the Console crops from the screenshot pipeline's fresh scene,
and the visibility check in the seeded Demo. The single sign-on guides (S1, S2), a stretch in
KGD-D17, are not built.

## 10. What shipped

Commits on top of `e5109aaf`, in order:

| Commit | What |
|---|---|
| `05ac648d` | The module `webui/src/soc/key-guides/` and its tests |
| `b51a7e13` | The connector forms (`fields.tsx`, `ConnectionSection.tsx`), the retired (?) popover and the guide slot |
| `7ac74de8` | Enrichment, Secret keys, the setup wizard's AI step and the Teams card |
| `d8df1e9d` | The bundle-first-paint case |
| `edf211e9` | The part 2 doc edits (SPEC 14) and the usage page's field help paragraph |
| `014096e8` | Knowledge corpus regenerated |
| `f9884a95` | Six fresh scene steps and eight crop pairs in the screenshot pipeline |
| `4285bc64` | This Console's pictures at the end of ten guides, pages and data regenerated |
| `c307e1fa` | The viewer test walks to the Console picture |
| `8b13fc24` | The crops taken again with the Console's own font files |
| this commit | The visibility check script and this note |

### 10.1 The module (`webui/src/soc/key-guides/`)

* `types.ts` (SPEC 5.5), `lookup.ts` (the index: `findGuide(surface, id, field?)` with an exact
  field first and a field-less entry second, `guidesForConnector`, `connectorHasGuide`,
  `splitPatterns`), `token.ts` (32 random bytes as 43 base64url characters), `patterns.ts`
  (clean the patterns, refuse a star, a colon or a quote, at most 20, then write them into the
  code body's `["<patterns>"]`), `marks.tsx` (`**label**` and `` `code` `` as text nodes),
  `SetupHelpText.tsx` (numbered lines as an ordered list, the rest as paragraphs),
  `HowToConnect.tsx` (a closed disclosure), `read-support.ts` (the not-read-yet sentence),
  `GeneratedSecret.tsx`, `ConnectorGuideList.tsx`, `core.ts` and `index.ts`.
* `KeyGuideTrigger.tsx`: **Where do I find this?**, a link-styled button with `aria-expanded`
  and `aria-controls`, a region named by the guide's title that is `inert`, `aria-hidden` and
  then `hidden` once closed (150 ms, at once under reduced motion), the panel behind
  `React.lazy`, UIL's `LoadingState` "Loading the steps" in an 8rem frame while it loads, and an
  error boundary that says "The steps could not load. Reload the page to try again." with
  **Open in Help Center**.
* `KeyGuidePanel.tsx` (its own lazy chunk with `guides.gen.json`): the stamp "Checked on D Mon
  YYYY against ...", the warnings, the numbered steps, code with **Copy** (toast "Copied") and
  the patterns line, the picture viewer from a 38rem content box (measured with
  `useElementWidth`) with **Previous picture**, **Next picture**, **Enlarge** and a polite live
  line, **See the picture** on each step with a picture below 38rem, the full-size dialog that
  returns focus to its opener, official links in a new tab with "(opens in a new tab)",
  **Open in Help Center** and **See also**. `GuideFigure.tsx` picks the theme's file from the
  Help Center bundle, caps a picture at its own width and swaps a missing one for "The picture is
  not available here. The steps are complete without it."

### 10.2 Hosts

* **Connector forms** (KGD-D4): the (?) popover is gone from every `FieldRow` branch. Help stays
  under the field; `help_link` is an inline **Learn more**; `help_code` is a closed **Show an
  example** with **Copy**; a field with a ready guide shows **Where do I find this?** instead of
  its example, spans both columns and carries `data-guide-field`. A receiver's token or shared
  secret field offers **Generate a token** (or **Generate a secret**), never on a read-only
  form. The Connection section names the source's feed patterns (feeds not ignored, else the
  pattern list) to the Elasticsearch key guide, shows the not-read-yet callout for OpenSearch and
  Wazuh, puts `data-testid="ingest-address"` on a saved receiver's address, and shows **How to
  connect** with the plain-text setup help when the connector has no guide.
* **Guide slot** (`sources/browse/GuideSlot.tsx`, SRC contract C1 and C2): the body is
  `ConnectorGuideList`, the not-read-yet line, one trigger per guide labelled with its title, then
  **How to connect**. SRC part 2 creates the same file; the merge keeps this body.
* **Enrichment**: the trigger sits between a key field and **Save**; a provider with a guide
  opens its panel at the wide width, chosen before it opens; **How to set up** is hidden while a
  key field has a guide; saving the abuse.ch Auth-Key marks URLhaus, ThreatFox and MalwareBazaar
  **Key set** together; **Try a lookup** shows "abuse.ch did not answer this lookup." when an
  abuse.ch provider's `query_status` ends in `no_answer` (part 1 hand-off, review KGD-T8).
* **Secret keys**: a trigger under each guided key, the new help lines of SPEC 8.1, and the
  deployment's data view pattern given to the Elasticsearch key guide ("Uses the index patterns
  this deployment reads.").
* **Setup wizard, AI step**: `data-testid="wizard-ai-keys"` and a trigger under each key.
* **Teams**: the secret is **Workflows webhook URL** with the retired connector note, a
  **Message format** select (**Adaptive Card (Workflows)**, **Message card (older format)**; a
  channel without the field shows the older format), a new channel writes `adaptive_card`, and
  the Teams guide's trigger sits under the secret field.

`backend/tests/test_key_guides.py::test_console_shows_what_the_docs_name` now runs its Console
half (part 1's marker `key-guides/lookup.ts` exists) and passes.

### 10.3 Docs and the screenshot pipeline

* `INSTALL.md`, `docs/getting-started/first-run.md`, `docs/sources/pull.md` and
  `docs/sources/event-logs-by-push.md` name **Where do I find this?**; `docs/USAGE.md` describes
  the new field help. The console map has no new entry; the knowledge corpus is regenerated
  (1,530 chunks).
* `scripts/screenshots/`: `docs/assets/guides/console/` is a screenshot folder (`take.py`
  `OUT_PREFIXES` and its reference pattern); six fresh steps chain from `fresh.hunts-enable`
  (`fresh.eventhub-connect`, four enrichment panels, `fresh.webhook-saved` last) and sit before
  `fresh.sign-in-code` in the step table, so a full run still signs out last; eight light and dark
  pairs (16 targets, 77 in all) with the 608 by 380 crop box of SPEC 12.
* Ten guides end in this Console's picture (G1, G2, G3, G5 to G11); the pages gain "Where a guide
  ends in this Console, its last picture shows it."

### 10.4 Visibility check (`KGD/check-guides.mjs`, SPEC 13)

Run by hand against a seeded Demo started from this worktree (`DEMO_MODE=seeded
scripts/run-demo.sh` on free ports), light and dark, 1440 by 900 and 390 by 844, device scale 2,
on 23 December 2026: **22 of 22 checks passed**.

| SPEC 13 step | Result (both themes) |
|---|---|
| 2 VirusTotal | The panel opens at 736 px (46rem); 3 steps; "Checked on 22 Dec 2026 against the VirusTotal API documentation."; the viewer with 2 loaded pictures, each no wider than its own width, this Console's picture last; axe 0 on the open panel; Tab from the trigger of the closed guide moves past it |
| 3 URLhaus | **Needs key** on URLhaus, ThreatFox and MalwareBazaar; **How to set up** hidden while the trigger shows; pictures loaded |
| 4 Elasticsearch (ECS logs), Configuration | Both triggers; the viewer; the code names the source's feed patterns `logs-demo-ecs-alerts-*` and `logs-demo-ecs-*`; "Uses the index patterns this source reads."; no Generate button |
| 5 Secret keys | Five triggers, the Elasticsearch guide first, the OpenAI trigger present; the viewer; the code names the deployment's `all-logs-*`; "Uses the index patterns this deployment reads." |
| 6 Browse connectors | Not run: the page comes with SRC part 2; `GuideSlot` is covered by its four tests |
| 7 every `/docs/` request answered 404 | The steps complete, the picture's place says "The picture is not available here. The steps are complete without it.", no console error besides the refused loads |
| 8 phone | No viewer; **See the picture** on each step with a picture; the dialog shows a loaded picture; Escape returns focus to the button |

No page error and no console error came from the guides. The only refused request was the
Demo's own `GET /api/sources/demo-elastic/test` (404, no stored test). The script sets the
account's theme to each theme in turn and puts it back at the end. Screenshots of every open
guide, both themes and both widths, are kept outside the repository with the round's
screenshots (`KGD/`).

## 11. Deviations from the SPEC (part 2)

1. **Inline marks are a copy, not an import (KGD-D25).** Importing
   `whats-new/InlineText.tsx` made Rollup split it into a shared chunk named in the entry's
   preload map, which costs entry bytes (KGD's allowance is 0 B, SIGNOFF W1). `marks.tsx` renders
   the same two marks the same way; `marks.test.tsx` pins its HTML to `InlineText`'s, and the
   chunk-home test refuses an import of `InlineText` from `key-guides/`.
2. **Plain `React.lazy`, not `retryingLoader`.** Importing the retrying loader into the host
   chunk added an entry export (9 B). A failed panel chunk shows the error boundary's sentence and
   **Open in Help Center** instead of retrying.
3. **The Help Center address is built in the trigger** (the same rule as `docsArticleUrl`):
   importing `lib/docs-url.ts` added a chunk to the Settings routes' preload lists in the entry.
4. **The host code shares the SecretField chunk.** `components/SecretField.tsx` re-exports
   `key-guides/core.ts` (the trigger and the index lookups), so the hosts, which all load
   SecretField already, add no chunk and no entry byte. `index.ts` keeps the module's public
   names; the chunk-home test holds the arrangement. The SecretField chunk grows 6,650 B, against
   SPEC 10's estimate of at most 4,000 B for the host chunks; the index JSON is 2,683 B of it.
5. **No `data-tour` anchors** (SIGNOFF S19): TOUR part 2 adds `data-tour="key-guide-trigger"`.
6. **Help Center links open in a new tab**, like the official links, so the form keeps its place.
7. **Viewer caption** (superseded by the review fix KX-15, section 15). A drawing whose title already starts "Step n:" shows its title alone;
   this Console's picture shows "Step n. In this Console" (the generator's figure title).
8. **Placement** (superseded by the review fix KX-4, section 15). On an enrichment panel the trigger sits between the key field and **Save**;
   on the Teams card it sits under the secret field.
9. **Single sign-on guides** (S1, S2, a stretch in KGD-D17) and the `guide-sso-callback` crop are
   not built. The notification guides are Teams only, as specified.
10. **Dark Console crops switch the page's dark class.** The fresh install's organisation default
    theme is dark, so a Console that follows the system theme draws both pictures dark, and the
    setup wizard has no theme control (reloading it would lose the step). For each dark target
    the capture sets the `dark` class and the colour scheme on the root, the switch the theme
    provider makes, and puts them back after the shot; the wizard's AI step captured both ways
    gave the same bytes. Light targets keep the fresh scene's pinned light theme.
11. **The webhook address is shown under a documentation host** (now https, review fix C4, section 15). A second browser in the
    `fresh.webhook-saved` step maps `soc.example.com` to the scene's Console, so the Address reads
    `http://soc.example.com/api/ingest/edr-webhook` and no loopback address or port reaches the
    picture or the privacy scan. The host is plain HTTP, and a page under it is not a secure
    context, so it keeps its sign-in only until it reloads: the step moves within the page.
12. **Crop alt texts.** The Elasticsearch crop is taken in the setup wizard's source step, so its
    alt says "a new Elasticsearch source" rather than "Add a source"; the Event Hubs alt says
    "Configure step", the push flow's step name, not "Connect step".
13. **Pipeline checks.** `take.py` creates a new screenshot folder on its first write; its
    message now says "outside the screenshot folders"; `test_round20_rel_screenshots.py` pins 77
    targets and the new message. `scripts/test_build_key_guides.py` copies the screenshot
    manifest (and, for the cross-guide test, the Console pictures) into its temporary trees.
14. **Layout shift measured by the check script** (`--cls`), not the Round 19 smoothness
    script, whose page list does not hold the four touched pages; the measure is the same (layout
    shifts without recent input from navigation until ready plus one second).
15. **The check script lives beside this note** (`KGD/check-guides.mjs`), not in a lowercase
    `kgd/` folder.
16. **Capture-time checks the sandbox could not make.** The GreyNoise key page (G9 step 1 and
    the provider's setup step) and the OpenAI key pages (SPEC open point 3, the restricted
    permission names in G10 step 2) answer automated clients with a refusal or a challenge
    (CloudFront 403 for GreyNoise to both a plain client and a headless browser; a challenge page
    for OpenAI). Neither guide changed; the check goes to REC or the maintainer (section 14).

## 12. Measurements (part 2)

* **Entry chunk: 310,091 B, equal to the base, 0 B.** Measured on the stamped build
  (`TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`, a 40-character SHA and an ISO date,
  `npm run build`), and on `e5109aaf` built the same way: both 310,091 B.
* `KeyGuidePanel` chunk: 34,816 B minified (limit 60,000 B), 9,871 B gzip with the guide data
  (limit 16 KB). Never imported or preloaded by the entry (bundle-first-paint, 37 of 37 with
  `REQUIRE_DIST_BUILD=1`).
* Host chunk: SecretField 2,110 B to 8,760 B (deviation 4; 8,580 B after the review fixes, and the
  full table of every host chunk is in section 15); `marks` 620 B, its own chunk, loaded
  with the panel or the setup text.
* Console data: `guides.gen.json` 37,706 B (10 Console figures added), `guide-index.gen.json`
  3,955 B.
* Console pictures: 16 WebP files, 339,898 B in all, from 10,120 B to 44,664 B, each 1,216 by 760
  pixels (608 by 380 CSS pixels at scale 2); every guide's images under the generator's 614,400 B.
* First-load layout shift (production build, seeded Demo backend, three cold loads, both themes):
  Sources source page Configuration 0.000, Settings Enrichment 0.022, Settings Secret keys 0.000,
  Settings Alerting and notifications 0.000; worst 0.022 against UIL's 0.05.
* Build: 3,847 modules; Help Center 102 public pages; knowledge corpus 1,530 chunks.

## 13. Tests and gates run (part 2)

* Backend (proxy and AWS variables unset): `test_key_guides.py`, `test_connector_presets.py`,
  `test_round20_rel_screenshots.py`, `test_app_knowledge.py` and `scripts/test_build_key_guides.py`,
  479 passed; `test_chat_tools_knowledge.py` passed with the knowledge run;
  `test_console_shows_what_the_docs_name` runs and passes.
* Scripts: `build_key_guides.py --check` (12 ready, 2 held, 30 drawings), `test_build_key_guides.py`
  46 OK, `take.py --check-only` (77 targets, 54 steps, every reference), `check_docs.py` (102
  pages), `build_app_knowledge.py --check` (1,530 chunks), `check_version.py`, `docs:check`; ruff
  fatal rules clean on the pipeline, and no new ruff finding in the changed scripts.
* Console: `tsc --noEmit` (in the build), ESLint on the 46 changed Console files 0 problems.
  Vitest: `key-guides` 51 of 51; the sources, settings, wizard, enrichment, notifications and
  SecretField suites 69 files, 738 tests; `src/soc/__tests__` 171 files, 2,009 tests, 1 skipped
  (the console grammar guard, the copy and relative-time guards and the uix files among them).
  Two tests failed only under the load of a parallel capture and passed alone
  (`TestPanel.test.tsx` 11 of 11, `spec-independent-drilldown.test.tsx` 13 of 13); the viewer test
  failed on the fourth picture the guide gained and was updated (`c307e1fa`).
* Not run here: the whole backend suite, `npm run test:strict` over the whole Console and
  `npm run gates` (no design system change); the Console has no new check:types input (no backend
  model change in part 2).
* Dash check on the lines added since `e5109aaf`: none. Spine check against `92ace0fe`
  (`case_manager.py`, `risk.py`, `signatures.py`): empty.

## 14. Hand-offs (part 2)

### 14.1 To the merge and later packages

* **SRC part 2** creates `sources/browse/GuideSlot.tsx` too: keep this body
  (`<ConnectorGuideList manifest={manifest} />`). SRC part 2 also rewrites the connector picker;
  the fresh steps choose a connector by the start of its name in a textbox named "Search
  connectors", which the rewrite must keep or the steps follow it.
* **TOUR part 2** adds `data-tour="key-guide-trigger"` (S19) on the trigger.
* **UIG2** rebases on `fields.tsx` and the Settings rows; the field help grammar (KGD-D4) and the
  42rem row cap stay.
* **The existing install figures are stale.** `install-04b-connect` and
  `install-05-setup-ai-runtime` still show the Round 20 field help (the read-only key disclosure,
  no **Where do I find this?**). Recapture them after the wave 2 merge with
  `take.py --scene fresh --only install-04b-connect,install-05-setup-ai-runtime`.
* **`fresh.webhook-saved` saves a source.** It leaves a Generic Webhook source named "EDR
  webhook" in the fresh scene: any step chained after it sees it in the Sources list, the source
  count and Health. Chain other fresh steps from `fresh.hunts-enable` or before.
* **Capturing in this sandbox.** A worktree whose `webui/node_modules` links to another
  checkout's folder shares Vite's dependency cache with every other development server using
  it, and the development server refuses the linked font files. A private `node_modules` folder
  of links (with its own `.vite`) and real copies of `@fontsource-variable` and `@fontsource` gave
  stable runs with the Console's own fonts. Nothing of this is in the repository.

### 14.2 For REC

* **CHANGELOG `[Unreleased]`, Added:** "Key guides: **Where do I find this?** under the key and
  address fields of a new source, on the enrichment panels, in Settings, Secret keys, in the
  setup wizard's AI step and on the Teams channel, with drawings of the vendor's screen, this
  Console's own pictures, official links and the date each guide was checked; **Generate a
  token** for webhook and HEC sources; **How to connect** with the connector's setup steps where
  no guide exists." **Changed:** "Connector field help is a line under the field with **Learn
  more** and **Show an example**, never a popover; OpenSearch and Wazuh say on the form that this
  backend cannot read them yet; a new Teams channel sends an Adaptive Card to a Workflows webhook
  and the card shows a **Message format** choice; the abuse.ch key saved on one panel marks all
  three providers **Key set**; **Try a lookup** says when abuse.ch did not answer." (with part
  1's lines in section 7.1).
* **What's new:** the two highlights of section 7.2; the screenshot pair
  `docs/assets/releases/0.2.2/key-guide-{light,dark}.webp` of the Elasticsearch key guide open on
  the Demo source's Configuration tab, captured by REC (the Demo screenshots of this part show
  the view).
* **Help Center:** no new page in part 2; `sources/keys.md` and `administration/keys.md` now end
  ten guides with this Console's picture. `INSTALL.md`, `first-run.md`, `pull.md`,
  `event-logs-by-push.md` and `USAGE.md` changed.
* **Known limitations (0.2.2), part 2's:** pictures show inline from a 38rem panel and behind
  **See the picture** below it (phones, narrow windows); the guides were not checked with a
  screen reader in the sandbox; a guide's picture comes from the Help Center bundle, so a
  deployment without the bundle shows the steps and the missing picture line; the single sign-on
  guides wait for a later round.
* **ROADMAP:** the single sign-on guides (S1, S2) and their callback crop; the GreyNoise key page
  address and the OpenAI restricted permission names checked by hand in a browser (deviation 16),
  then `verified_on` updated and the generator run.
* **AGENTS.md layout lines** (with section 7.6): `webui/src/soc/key-guides/**` (the lazy panel,
  the trigger in the SecretField chunk, the generated data), `docs/assets/guides/console/` (the
  fresh scene's crops), the six fresh steps, `KGD/check-guides.mjs`.
* **Design system and UI standard** (SPEC 14): the key guide component's rules (text first,
  pictures supplementary, no vendor artwork, a picture never wider than its own width) for
  `docs/development/design-system.md`, and the field help grammar of KGD-D4 for
  `docs/development/ui-standard.md`.

## 15. Review and fixes (part 2)

Two independent reviews of `929d7c4d` (A: contract, correctness and the non-negotiables, 9
findings; B: experience, copy, accessibility and the loading and grammar rules, 17 findings)
reported 26 findings. Each was checked against the tree before fixing: 26 confirmed, none
refuted. A first fixer left the panel, trigger and host fixes uncommitted when it stopped; they
were checked, kept (one test import completed, one promised parity test added) and committed
with the rest:

| Commit | What |
|---|---|
| `a279ff05` | The guide panel and its trigger (C2, C5, C7, C8, KX-2, KX-7, KX-11 to KX-14, KX-17) |
| `b40810a4` | The hosts (C3, C6, KX-3 to KX-6, KX-9, KX-10, KX-13, KX-16) |
| `85eeb065` | Guide copy, Console picture titles and a compact index (KX-8, KX-15, C1) |
| `0ecd0c2d` | Console crops that wrap and an https address (KX-1, C4) |
| this commit | This section |

A test that fails before its fix and passes after holds each code finding. For the six that
only add tests (C2, C6, C7 in three parts, C8), the test was run against the mutation the
review named: each mutation now fails the suite.

| Finding | Verdict | Resolution |
|---|---|---|
| KGD2-C1 host chunks grow past SPEC 10's 4,000 B; the note gave only the SecretField figure | Confirmed (both builds measured, below) | The index carries each guide's title and Help Center path once, then one `[surface, id, field, guide]` row per target (index schema 2), and `lookup.ts` reads it through named imports, so the bundle carries no `schema` or `generator`: the index part of the SecretField chunk is about 2,120 B (was 2,683 B). The overrun remains and needs an orchestrator ruling (below) |
| KGD2-C2 Copy not pinned to the patterns written in | Confirmed (the review's mutation passed every test) | `copies the code with the patterns written in`: the clipboard holds the shown code with the source's patterns and never the placeholder request |
| KGD2-C3 Secret keys writes in only the deployment's own pattern | Confirmed (`draftToConfig` drops `es_url` for the deployment connection; rule 2 of `es/source_connection.py`) | `deploymentPatterns` adds the read feeds (else the data view pattern) of every saved Elasticsearch source with no address and no key of its own, not a Demo row, de-duplicated in order; Settings passes `prefs.sources`; a composition test with such sources beside others that do not count |
| KGD2-C4 the receiver token crop shows plain HTTP beside a TLS example | Confirmed (crop read `http://soc.example.com/...`) | `fresh.webhook-saved` opens `https://soc.example.com` and the browser context answers each request from the scene's Console (`route.fetch`; the never-ending event stream is refused, so the Console polls); the step checks the address reads https; the pair recaptured. The page is now a secure context |
| KGD2-C5 a closed guide region carries the guide title as its name | Confirmed | `role` and `aria-label` only while shown; a closed region is unnamed, so an unanchored label query meets only the field. Tests check it closed and with the panel's chunk held pending; the check script finds the OpenAI guide by `data-key-guide`. Hand-off below |
| KGD2-C6 the http(s) rule for Learn more is untested | Confirmed | A `javascript:` link renders no link, an `https:` link renders one; `FieldAfterHelp` also drops a non-http(s) link before deciding the layout |
| KGD2-C7 shared key rule, `no_answer` provider gate, lightbox focus return untested | Confirmed (each mutation passed) | `sharedKeyUpdate` with a second required key unset keeps that provider's state; `lookupGotNoAnswer` is false for VirusTotal and for other statuses; Escape from the full-size picture returns focus to **See the picture** |
| KGD2-C8 the trigger's Help Center address can drift from `docsArticleUrl` | Confirmed | Parity test over four versions and three paths (the test imports `lib/docs-url.ts`; product code does not) |
| KGD2-C9 GuideSlot is created by both KGD and SRC part 2 | Confirmed (merge note, no code change) | Hand-off 14.1 stands: keep `<ConnectorGuideList manifest={manifest} />` and SRC's signature, one test file; run `check-guides.mjs` step 6 once SRC part 2 is merged |
| KX-1 every Console crop is cut on the right | Confirmed (contact sheets of all 16) | A crop may name a `fit` column; the capture draws it so the crop's element is the box less 16 px a side, widened once by the column's own padding, and puts it back after the shot. `take.py` accepts `fit` only on a boxed crop and every key guide crop carries one (tested). All 16 recaptured: nothing is cut at the right. The SPEC 12 box stays 608 by 380 (16:10, the generator and REL-D32 require it), so the enrichment crops keep the panel's empty background below **Where do I find this?** |
| KX-2 focus drops to the page at either end of the viewer | Confirmed | The end buttons are `aria-disabled` with a guarded press, never `disabled`; focus stays on the pressed button (test); the check script reads `aria-disabled` |
| KX-3 the example's scrolling code cannot take focus | Confirmed (axe scrollable-region-focusable) | The `pre` is a named region with `tabIndex=0` and the focus ring; a field with an example spans the grid |
| KX-4 Save moves below an open guide | Confirmed | Enrichment and Teams put the guide after the field's **Save** (tests check the order) |
| KX-5 a guided field runs the full grid width | Confirmed | A field with a guide or an example stops at 46rem (`WIDE_FIELD_MAX`), its guide with it |
| KX-6 the setup wizard's add flow is too narrow for the viewer | Confirmed | Under the wizard (heading level 3) the flow leaves out its own step rail (14rem) at every width and names its step in line; by layout arithmetic the guide's content box grows from the measured 566 px to about 790 px, past the viewer's 38rem (KGD-D14). Not measured in a browser after the fix |
| KX-7 Enlarge does not enlarge; the phone view scales text down | Confirmed | The dialog is as wide as the picture (within 96vw) and shows it at its own width; narrower screens pan it in a named, focusable area; Enlarge shows only while the viewer draws the picture below its own width |
| KX-8 VirusTotal and AbuseIPDB step 2 fits only the enrichment panel | Confirmed | Step 2 names both places: the enrichment panel with **Save**, or **Settings**, **Secret keys** with **Save changes**; pages and the knowledge corpus regenerated |
| KX-9 a token field's help reads under the generated token | Confirmed | Input, help, then **Generate a token** and the new token, the error, the guide (test) |
| KX-10 three disclosure grammars | Confirmed | **Show an example** and **How to connect** use the trigger's trailing chevron that turns, no native marker; one class string, held together by a test |
| KX-11 a failed chunk is silent and plain | Confirmed | The failure box is a polite status with the warning glyph in the Callout's warning colours |
| KX-12 missing pictures repeat the same line | Confirmed | One failed picture takes the viewer, its buttons and every **See the picture** away and says it once under the steps; a phone's full-size failure returns focus to that line |
| KX-13 Learn more and the trigger on separate lines; footer links misaligned | Confirmed | One line for **Learn more** and the trigger (the trigger's `lead`); every footer link leads with the new tab glyph |
| KX-14 the written-in patterns are compact JSON | Confirmed | Spaced like the rest of the descriptor: `["logs-a-*", "logs-b-*"]` |
| KX-15 Console crops captioned "Step n. In this Console" | Confirmed | A Console figure now carries a title like a drawing's; the generator requires one that starts with its own step number ("Step 2: paste the key and select Save"); the viewer shows it as written |
| KX-16 OpenSearch and Wazuh say "cannot read" three times, worded two ways | Confirmed | Where the callout says it, How to connect leaves out the setup text's own line and numbers the rest from 1. The Credential field's help keeps its own sentence, which says what the key reads today |
| KX-17 the loading frame and the panel differ; no edge on a Settings row | Confirmed | One frame (`GUIDE_FRAME`: panel surface, hairline border) for the loading state and the panel |

**C1, the host chunks, for a ruling.** Built with `vite build`, stamped the same way
(`TLSOC_VERSION=0.2.2`, `testing`, a 40-character commit id, an ISO date), at `e5109aaf` and at
`85eeb065` (the Console has not changed since), minified bytes:

| Chunk | Base | After | Change |
|---|---:|---:|---:|
| Entry (`index`) | 310,091 | 310,091 | 0 |
| `KeyGuidePanel` (lazy, never preloaded) | 0 | 36,559 (10,355 gzip) | +36,559 |
| `TestPanel` (connection sections, `fields.tsx`, Generate a token, setup text) | 78,100 | 85,217 | +7,117 |
| `SecretField` (trigger, lookups, index) | 2,110 | 8,580 | +6,470 |
| `Settings` | 274,778 | 277,644 | +2,866 |
| `marks` (new, with the panel or the setup text) | 0 | 620 | +620 |
| `icons` | 107,533 | 107,980 | +447 |
| `AddSourceSteps`, `Sources`, `WizardSourceFlow`, `AddSourceFlow`, `SampleViewer`, `RuntimeReviewSteps`, `SourcePage` | | | +655 together |
| `HelpTip` | 1,834 | 1,598 | -236 |
| **Outside the panel** | | | **+17,939** |

SPEC 10 caps the growth from the trigger, lookup and index at 4,000 B across the host chunks.
That part is the SecretField chunk's +6,470 B (the index about 2,120 B of it, the trigger and
its error boundary most of the rest), 2,470 B over; the review fixes added about 380 B to the
trigger (the failure status, the shared frame, `lead`) and the compact index saved about 560 B.
The remaining +11,469 B outside the panel is host UI the SPEC asks for (field help lines,
**Show an example**, **Generate a token**, How to connect, the not read yet callout, the Teams
and enrichment changes), which SPEC 10 does not budget. The entry chunk is unchanged (W1). The
orchestrator rules whether 6,470 B in the shared credential chunk stands.

**Checks after the fixes.** The visibility check (`check-guides.mjs`) against a seeded Demo
started from this worktree: 22 of 22 passed in both themes at 1440 and 390, axe 0 on the open
panel; step 6 still waits for SRC part 2. The fresh scene recaptured the 16 crops (`take.py:
16 written`, then 4 written and 12 unchanged after the padded fit; the Elasticsearch pair changes
on every run because the stand-in's certificate does).

**Gates after the fixes.** Console: `tsc --noEmit` clean; ESLint on the 48 Console files changed
since `e5109aaf`, 0 problems; Vitest over `src/soc/__tests__` and `src/soc/components`, 385 files,
4,406 passed and 1 skipped; the key guide, sources, settings, wizard, enrichment and
notification suites with the grammar, spelling, loading language, popover, demo and
relative-time guards, 68 files, 806 passed; `bundle-first-paint` 37 of 37 with
`REQUIRE_DIST_BUILD=1` on the stamped build; `check:types` no drift; `docs:check` passes; no
guard allow file changed. Backend, with the proxy and AWS variables unset: `test_key_guides`,
`test_connector_presets`, `test_round20_rel_screenshots`, `test_app_knowledge` and
`test_chat_tools_knowledge`, 445 passed. Scripts: `test_build_key_guides` 46 OK,
`build_key_guides --check`, `take.py --check-only` (77 targets, 54 steps), `check_docs` (102
pages), `build_app_knowledge --check` (1,530 chunks) and `check_version` pass; ruff fatal clean
and no new finding in the changed Python files. Dash check on the lines added since `e5109aaf`
and on the commit messages: none. Spine check against `92ace0fe`: empty.

**Hand-off from the review.** Packages that merge after this one (SRC part 2, TOUR, UIG2): a
closed key guide region has no role and no name, so `getByLabelText(/OpenAI API key/)` and
Playwright `getByLabel` meet only the field; find a guide by its host's `data-key-guide`, or
open it first. The Secret keys guide now reads `prefs.sources`, so a change to which sources use
the deployment's connection (`es/source_connection.py` rule 2) changes the patterns it writes in.

## 16. Journal entry (part 2)

Returned in the package's final report for the orchestrator to append.

## 17. V-CON-2

Ruling I54 (V-CON-2), track `r21/p6-polish`. Every picture viewer was a region named `Pictures`,
so the Demo Elasticsearch source's Configuration tab, with its endpoint and API key guides both
open, gave two landmarks of one name (axe `landmark-unique`, a best practice rule the WCAG sets
leave out, so the earlier browser rechecks did not run it). The viewer is now named `Pictures,
<guide title>`, never labelled by the heading alone: the trigger's own region already carries the
guide's title, and a second region of that name would repeat the problem.

* `KeyGuidePanel.test.tsx` opens both guides through their triggers and runs axe with
  `landmark-unique` by name: on the base it fails (two `Pictures` regions), and it passes now.
* `check-guides.mjs` gains check 4b: on that tab it opens both guides (keeping open the one check
  4 left open), reads the two viewer names and runs axe on the page's main region with
  `landmark-unique` beside the WCAG sets. Against a seeded Demo it passed in light and dark at
  1440, with the names `Pictures, Find your Elastic Cloud endpoint` and `Pictures, Create a
  read-only Elasticsearch API key` and axe 0, and the whole check read 24 of 24. With the earlier
  panel the same axe run reads two `Pictures` regions and one `landmark-unique` violation.

The same guide opened twice on one page would still give two regions of one name, as its two
trigger regions already would; no Console page shows one guide twice at once (the enrichment
editor shows one provider at a time).
