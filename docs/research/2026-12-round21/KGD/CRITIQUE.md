# R21-KGD SPEC critique

Independent critic, read only. Checked against the worktree at `dfbcd6bf`, PLAN.md, KEYGUIDE.md, the
FIX, SRC and UIL specs beside this one, and AGENTS.md. Most of the SPEC's section 2.1 claims hold
(re-read: `elastic.py` 1097 to 1111, `ConnectionSection.tsx` 26 to 31 and 121 to 131, `draft.ts` 129,
`fields.tsx` 103 to 107, 126, 156, 275, `abusech.py`, `routes_enrichment.py` 515 to 583,
`notifications/webhook.py` 127 to 151, `webhook.py` 127 to 131, `keys.tsx` 15 to 23,
`SourcePage.tsx` 437, `ConnectorPicker.tsx` 43). The palette contrast figures in 5.3 were recomputed
and are correct. The findings below are what does not hold or is missing.

Severity: **major** blocks a correct build or breaks the user's ask, a non-negotiable or another
package; **minor** is a gap a builder would have to guess, a copy or records error, or a weak test.

---

## Major

### 1. `exclude_docs: guides/` silently removes every guide picture from the Help Center

* Evidence: SPEC 5.6 last bullet and KGD-D1 add `guides/` to `mkdocs.yml` `exclude_docs`
  (`mkdocs.yml` 102 to 116). MkDocs reads that block as a gitignore spec; a pattern with only a
  trailing slash matches a directory of that name at any depth. Checked with the repository's own
  docs environment (mkdocs 1.6.1, pathspec 1.1.1): `guides/` matches
  `assets/guides/elasticsearch-read-key/open-light.svg` and `assets/guides/console/x.webp`. A strict
  build of a two-file site with `guides/` excluded and an image link to `assets/guides/g/x.svg`
  exits 0 with no warning and the SVG is absent from the site; with `/guides/` it is present.
  `build_docs_bundle.py`'s leak check (`NON_BUNDLED_DOC_DIRS`, line 37 and 288) only looks for
  `0.2/guides`, so no gate would notice. Every drawing and Console crop would 404 in the Help Center
  and in the Console (which loads them from the bundle), and the panels would show only the
  fallback line.
* Fix: write the entry as `/guides/` (anchored to `docs/`), say why in the comment, and add a
  test (in `scripts/test_build_docs_bundle.py` or `test_build_key_guides.py`) that parses the
  `exclude_docs` block with pathspec's gitignore rules and asserts no path under `assets/guides/`
  matches, plus a bundle assertion that one generated SVG and one console WebP exist under
  `public/docs/<line>/assets/guides/` after `docs:bundle`.

### 2. The one key request names `logs-*`, but both defaults read `all-logs-*`, so the guide's key fails Test connection

* Evidence: `READ_ONLY_KEY_REQUEST` (SPEC 5.7.2) and G1 step 3 use `logs-*`. The Elasticsearch
  connector's `data_view_pattern` default is `all-logs-*` (`elastic.py` around 1140) and
  `Preferences.data_view_pattern` is `all-logs-*` (`config.py` 5394). The pull flow runs Connect,
  then Test, then Data (`AddSourceSteps.tsx` 63 to 75), so on the Connect step a new source has no
  feeds and is not saved; KGD-D15's chain (5.9.4: feeds, else saved `config.data_view_pattern`, else
  nothing) yields nothing and the code shows `logs-*`. The draft already holds the prefilled default
  in `draft.pattern` (`draft.ts` 302 to 304, 352), which the chain ignores. A person who copies the
  code as shown gets a key with no read on `all-logs-*`, and C4 at the Test step reports that the
  key cannot read the pattern (`source_test.py` around 1100 to 1125). On Settings, Secret keys no
  patterns are passed at all, while the deployment reads `all-logs-*`.
* Fix: make the chain feeds (role not `ignore`), then `draft.pattern` (new or saved), then nothing;
  on Secret keys pass the deployment's `prefs.data_view_pattern`; add `patterns.test.ts` and
  `keyguides.test.tsx` cases for a new Elasticsearch draft on the Connect step (code shows
  `all-logs-*` with **Uses the index patterns this source reads.**). Keep the constant's `logs-*`
  as the placeholder but say in G1 step 3 that the Data step can change the patterns later and the
  key must cover them.

### 3. The picture viewer cannot appear on two of the five Settings surfaces, including one of the two Demo surfaces the plan names

* Evidence: KGD-D14 shows the viewer only when the container is at least 42rem. The enrichment
  provider sheet is `SheetContent size="default"` (`EnrichmentProvidersEditor.tsx` 258), which is
  `max-w-md`, 28rem (`ui/sheet.tsx` 67), less `px-6`: about 25rem. Settings rows cap content at
  `max-w-[42rem] xl:max-w-[41.5rem]` (`SettingsGrid.tsx` 51), so Secret keys and the Teams card
  sit at or under the threshold on desktop before the panel's own padding. Yet section 7 says the
  enrichment panels show the guide "with drawings and its Console crop", PLAN 5.9 item 5 asks for
  figures visible on the enrichment sheet, and the Demo check (section 13 step 2) expects a loaded
  picture there without a click. The crop box `[736, 460]` (section 12) anchored on the Key section
  of a 28rem sheet also captures the scrim and the page behind it.
* Fix: decide per surface and write it down. Either (a) widen the provider sheet to `wide`
  (46rem) while a guide is open, or always, and measure the Settings row width with the panel's
  padding; or (b) redraw frames at width 600 with a 12 px minimum (11 px holds from 550 px, about
  34rem) and set the threshold from that. Then fix section 7 and section 13 step 2 to match (press
  **See the picture** where the viewer cannot show), and give the four enrichment crops a sheet-sized
  16:10 box such as `[448, 280]` (REL-D32 holds: 14 x 592 / 448 is about 18.5 px).

### 4. Cross-package contracts disagree with the SRC and FIX specs

* Evidence:
  * SRC SPEC 4.9 (line 432): SRC creates `soc/sources/browse/GuideSlot.tsx` returning `null` and
    KGD part 2 replaces its body; KGD C1 instead says SRC leaves a `data-slot="connector-guides"`
    position and KGD adds one line in SRC's card file with orchestrator sign-off.
  * SRC SPEC 4.9 and its file table (line 163): SRC part 2 adds a `draft.ts` predicate for F2
    (`manifestIsElasticsearch`); KGD-D6 and C2 replace that with `ConnectorManifest.read_support`
    and ask SRC to read it in `ConnectorPicker.tsx`.
  * FIX SPEC 14.3 (line 1085): KGD's guide data `backend/app/guides/keys/*.toml` joins B8's
    `CONTENT_SETS` as a strict set. KGD moved the data to `docs/guides/keys/` (correction 5) and
    never mentions B8, so the portability guard either points at a missing path or skips KGD's
    content. FIX lines 170 and 1084 also say "KGD part 2 edits `help_code`"; KGD does it in part 1.
* Fix: adopt SRC's `GuideSlot.tsx` seam (KGD owns that file's body from part 2; no edit in SRC's
  card file, no sign-off needed), and have SRC drop the predicate and read `read_support`, which
  exists from KGD part 1 (merged before SRC part 1). Add a KGD contract C6 for FIX: the B8 set is
  `docs/guides/keys/*.toml`, strict (documentation hosts and `0.0.0.0` only, which the guides
  already respect), and the two generated pages fall under B8's knowledge corpus set. Record the
  part 1 move of the `elastic.py` edit so FIX's text is corrected at sign-off.

### 5. The named naming test fails on unchanged text, and the non-negotiable #1 row overclaims

* Evidence: section 6 row 1 says "No guide or manifest mints `tlsoc_*` names", and
  `test_no_connector_help_mints_compatibility_names` (11.1) refuses `tlsoc` in any manifest
  `help`, `help_code` or `setup_help` outside `TLSOC_` names. The Elasticsearch
  `data_view_pattern.help` example is `'fosstlsoc-logs-*,all-logs-*'` (`elastic.py` 1148), which
  the SPEC leaves "unchanged" (5.7.2), so the test fails as written. Separately, the Kafka and Redis
  Streams consumer group default `tlsoc-agentic-triage`, the MQTT client id default and the Redis
  consumer `tlsoc-1` (`queues.py` 103 to 104 and the MQTT and Redis manifests) do mint
  compatibility names in the customer's brokers. They must not change: a new group id starts a new
  consumer group and loses or replays committed offsets (#4).
* Fix: narrow the row to "no key request, help text or setup text mints a `tlsoc` name"; keep the
  test on `help`, `help_code` and `setup_help`; either rewrite the Elastic pattern help example
  (for example `'logs-*,all-logs-*'`) in KGD's `manifest()` edit or allow `fosstlsoc-logs-*` as the
  documented upstream index literal; list the consumer group and client id defaults as accepted
  compatibility literals (AGENTS naming contract) and add a ROADMAP line for a versioned migration.

### 6. The collapsed guide stays in the tab order

* Evidence: 5.9.1 keeps the panel mounted when closed and collapses it with a CSS grid-rows
  transition. Nothing says the collapsed region is removed from the accessibility tree, so its
  links, **Copy**, **See the picture** and **Enlarge** buttons remain focusable while invisible
  (WCAG 2.4.3 and 2.4.7). Section 9 also labels the region by the guide title, which lives in the
  lazy panel and does not exist before the chunk loads or when it fails.
* Fix: set `inert` and `aria-hidden` on the region while closed (and `hidden` after the 150 ms
  transition ends, or at once under reduced motion); label the region with `aria-label` from the
  index entry's `title`, which the trigger already has; add a `KeyGuideTrigger.test.tsx` case that
  tabbing past a closed guide never lands inside it.

---

## Minor

### 7. G1 is also the Secret keys guide, but its steps describe the source flow

* Evidence: G1 targets `secret/es_api_key` (8.2). Step 3 says "the index patterns this source
  reads", step 6 says "Paste the value into **API key (read-only)** and select **Test
  connection**", and its crop shows Add a source. Settings, Secret keys labels the field
  **Elasticsearch read-only API key** (`keys.tsx` 16) and has no Test connection.
* Fix: drop the `secret/es_api_key` target, or make step 6 surface neutral ("Paste it into the
  key field, then test the source or save the key"), and pass the deployment's pattern (item 2).

### 8. A wrong or revoked abuse.ch key still reads as a clean result

* Evidence: the trio calls `http_json_soft` (`_common.py` 100 to 119), which returns `None` on any
  HTTP error, so a 401 becomes `query_status == ""` and an `ok=True, score=0` clean miss
  (`abusech.py` 96 to 103, 162 to 169). After KGD the panel says **Key set** while every lookup
  quietly reads "not listed".
* Fix: keep the result neutral (no change to the legacy reputation error path, #3) but mark it,
  for example `raw={"query_status": "no_answer"}`, add a test, end G8 with "Use **Look up an
  indicator** on the Enrichment page to check the key", and list the limitation.

### 9. GreyNoise setup step states a false rule

* Evidence: 5.7.7 GreyNoise step 3, "Providers that need a key stay off until you turn them on."
  AbuseIPDB and VirusTotal need a key and are on by default (`config.py` 1237 to 1238), and after
  KGD so is the abuse.ch trio.
* Fix: "GreyNoise is off by default. Turn it on after you save the key."

### 10. Stale "keyless" records outside the owned list

* Evidence: `SECURITY.md` 345 to 348 (the abuse.ch trio default on, keyless),
  `deploy/docker-compose.agnostic.yml` 101 and `deploy/docker-compose.tlsoc.yml` 72 comments,
  `config.py` comments at 150 and 1244 to 1260 (`# keyless` on `use_urlhaus` and its siblings), and
  the `abusech.py` module docstring 1 to 8 ("KEYLESS by default"), which 4.1 excludes ("manifests
  only").
* Fix: add `SECURITY.md`, the `config.py` comments and the `abusech.py` docstring to part 1's owned
  edits. Do **not** edit `deploy/docker-compose.agnostic.yml`: it is the frozen updater base, and
  `scripts/check_version.py` (around 361 to 374) hashes the whole file against
  `deploy/update-base-v1.sha256`, so even a comment change fails the gate and strands installed
  hosts. Leave its comment as is (or change only `docker-compose.tlsoc.yml`) and say so in the
  known limitations or the records.

### 11. Setup text names Console labels that do not exist, and the default text gives wrong advice for queues

* Evidence: E step 3 and G2 step 2 say **CA certificate**; the field is **CA certificate (PEM)**.
  F step 2 says **Security**; the field is **Security protocol** (`queues.py` 93). The default text
  (5.7.3) says "Use a credential that can only read", but SQS needs `DeleteMessage`, Pub/Sub needs
  acknowledge, and a Kafka consumer commits offsets, so a strictly read-only credential cannot
  consume.
* Fix: use the exact labels; default line "Use a credential with the least access this source
  needs to read or receive, never an administrator."

### 12. Several rewritten texts are never shown, and one rule hides help on an older server

* Evidence: KGD-D7 shows `setup_help` only when no connection field has a ready guide, and
  `ConnectorGuideList` shows guides "else" **How to connect**, so the new E, K and H texts appear
  nowhere in the Console. 5.10 hides **How to set up** whenever the provider has a guide, but on an
  older server the trio has no key field, so the guide never renders and its old steps are hidden
  too, which contradicts 11.4.
* Fix: in Browse connectors show **How to connect** after the guide list for every connector; in
  the enrichment sheet hide **How to set up** only when a trigger actually renders.

### 13. Help Center page details the generator must get right

* Evidence: `check_docs.py` requires front matter and exactly one H1 (around 186 to 190); 5.6 never
  states the H1. The `see` template `[<title>](<page>.md#<id>)` is wrong across folders
  (administration to sources needs `../sources/keys.md#id`). The intro "the last picture of a guide
  shows this Console" is false for G4 (no pictures) and G12 (no crop). Section 10's "24 SVG
  drawings" is 15 frames, so 30 files.
* Fix: specify `# Where to find source keys` and `# Where to find other keys`; generate relative
  links from the page pair; change the intro to "Where a guide ends in this Console, its last
  picture shows it."; correct the count.

### 14. `InlineText` already exists

* Evidence: `webui/src/soc/whats-new/InlineText.tsx` renders exactly `**bold**` and `` `code` ``
  as elements and everything else as text.
* Fix: reuse it (or move it to a shared module both import) instead of a second implementation;
  keep one test.

### 15. The 11 px claim does not hold for Console crops

* Evidence: KGD-D14 derives 11.2 px from the 720 px drawings. A crop 736 CSS px wide shown at
  672 px renders the Console's 12 px help text at 10.96 px.
* Fix: base the threshold on the widest figure (736 px gives 46rem), or capture crops at the box
  the panel shows (for example `[672, 420]`).

### 16. Screenshot chain is ambiguous

* Evidence: fresh steps form a tree in `scripts/screenshots/steps.json` (`fresh.sign-in-code`
  after `fresh.after-launch`; `fresh.hunts-enable` after `fresh.health-degraded`); section 12
  says "after the last existing fresh step". `fresh.webhook-saved` also leaves a saved source in
  every later fresh capture, REC's included.
* Fix: name the predecessor (`fresh.hunts-enable`) and tell REC the extra source exists.

### 17. The rollback lane run needs an owner

* Evidence: 11.1 asks for a Teams channel with `payload_format` under v0.2.0, but
  `scripts/rollback_lane.py` and its scenarios are not in 4.1.
* Fix: either own an additive scenario in `rollback_lane.py` and `test_rollback_lane.py`, or say it
  is a one-off manual run recorded in the hand-off note.

### 18. Pattern substitution accepts exclusions and a bare wildcard

* Evidence: 5.9.4's regex `^[^"\\\s,]+$` accepts `-logs-debug*` (an exclusion in a data view
  string, meaningless in role descriptors) and `*`.
* Fix: drop entries starting with `-`, and refuse `*` (show the placeholder instead).

### 19. `FieldRow` number and switch branches are not specified

* Evidence: the number branch passes `labelAction={<ConnectorFieldHelp ... />}` to `NumberField`
  and the switch branch renders it inline (`fields.tsx` 126, 156); 5.10 describes only the generic
  branch.
* Fix: state where **Learn more** and **Show an example** go for number and switch fields.

### 20. Numbering and shared-file slips

* Evidence: KGD-D6 cites "cross-package contract C3" for `read_support`; section 4.2 calls it C2
  (C3 is UIL). `docs/sources/http-syslog.md` is edited by SRC too (SRC SPEC line 154, which wrongly
  says KGD rebases on SRC although KGD merges first), and `connectors/registry.py` is edited by SRC
  (SRC-D7, the records field); neither shared file is named in 4.1.
* Fix: correct the reference; add both files to 4.1 with "KGD first, SRC rebases".

### 21. A Console-saved key blocks the supervised update

* Evidence: `engine/update_service.py` 50 to 58 blocks an update while an in-memory secret differs
  from a fresh environment load; `abusech_auth_key` is in that list (line 89). KGD now invites
  every operator to save the abuse.ch key in the Console.
* Fix: extend the KGD-D18 sentence: "Until it is in `.env`, updates from the Console wait for
  it." or record it as a known limitation.

### 22. Frame and generator details a builder would guess

* Evidence: G5 frame `copy` row "Primary key = (dots)" (8.2); bullet characters are not ASCII and
  the code rules refuse them. 5.3 places non-full-width callouts "18 px right of the anchor's
  estimated right edge" without the estimate, although KEYGUIDE lesson 3 says never to depend on
  text width, and the overlap and in-frame refusals depend on it. `--check` finds stale SVGs but not
  stale console WebPs (5.4). The chunk-failure line in 5.9.1 needs an error boundary that is not
  named.
* Fix: use `********`; define the estimate (for example 7.2 px per character at 13 px and 6.6 at
  12 px plus 16 px padding) and test it; report stale files under `console/` not referenced by any
  ready guide; use `soc/ErrorBoundary.tsx` around the `Suspense`.

### 23. VirusTotal copy goes beyond the quoted terms

* Evidence: 5.7.7 and G6 say "A business SOC needs a Premium key", while correction 3 keeps only
  "must not be used in commercial products or services". Whether an internal SOC is a commercial
  service is the operator's reading.
* Fix: quote the term and say "Check VirusTotal's terms before using the free key at work."

### 24. Adaptive Card text renders Markdown

* Evidence: Adaptive Card `TextBlock` and `FactSet` values render a Markdown subset, so a
  log-derived entity such as `[x](https://...)` becomes a link. The MessageCard already does this,
  so it is parity, not a regression, but section 6 row 9 calls the text safe.
* Fix: say "same exposure as the MessageCard" in row 9, or escape `[`, `]`, `(`, `)`, `*`, `_` in
  the fact values for both formats and pin it in `test_notifications_teams.py`.
