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
