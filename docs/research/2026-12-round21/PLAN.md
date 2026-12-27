# Round 21: completeness critique and round plan

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Author: the completeness critic and round planner. Read only: nothing in the repository was
edited. Inputs: the seven research notes beside this file (RBSEL, TRBUG, RBOVR, UIX, KEYGUIDE,
TOUR, EXT), their screenshots, and the tree at `dfbcd6bf` (`origin/Testing`, 0.2.1 re-dated,
tree identical to `origin/main` at the 0.2.1 promotion commit `4ef76639`), checked in a
detached worktree of that commit.

The user's eight asks, in short: (1) better runbook selection, 3 to 4 approaches and a toggle;
(2) fix "trial runbooks not in Start runbook"; (3) research only: overrides feeding a feedback
loop; (4) UI standardisation, more sources and logos, cleaner loading; (5) screenshot guides
where the Add a source flow says where to find a key; (6) a guided tour; (7) review the fork's
Testing branch; (8) highest quality code with sub-agents, research, plan, execute.

---

## 0. Summary in one screen

* **The research is strong and mostly correct.** I re-checked 30 load-bearing claims in the code
  (section 1); all hold, with four material corrections: the PostgreSQL fix EXT proposes would
  still overflow (A1), EXT's poll bound leaves a skip window (A2), UIX's wave 1 presets include
  two that cannot reach our HEC receiver (KEYGUIDE F9) and one whose severity reads upside down
  (Suricata), and RBSEL's methods C and D need facts that the product never stores after the
  verdict.
* **Five gaps no researcher covered** decide the shape of the round: the version must move to
  **0.2.2** because 0.2.1 is tagged and promoted; **Demo Mode hides Add a source**, so presets,
  logos and key guides would be invisible in the Demo the user evaluates with; the **entry chunk
  has about 923 B of headroom** that three packages each want most of; **changing the selection
  method while runbook trials run** silently changes a trial's population and its incumbent; and
  new generators and gates need a **CI home** under the fail-closed aggregate rule.
* **Four questions for the user** (section 4), each with a default so work can start: whether
  the trial version itself may be started by hand; vendor logos and vendor screenshots (not
  shippable without permission); whether "more log sources" means presets now or a native pull
  connector; and whether to build the fork's runbook "autorun" idea.
* **Plan** (section 5): 12 packages on branch `claude/round21` from `dfbcd6bf`, in three waves.
  Wave 1 runs the backend fixes from the fork review, the trial picker bug, the loading
  language (alone on the Console, because it touches about 80 files), and the backend halves
  of selection, key guides and presets. Wave 2 runs the Console halves plus the two remaining
  standardisation packages, split by file ownership. Wave 3 builds the tour against the
  finished pages, then an integration review and the records. Item 3 (overrides) gets no code,
  as the user asked; its research and phases go into the records and ROADMAP.

---

## 1. Claims verified against the code

| Claim (researcher) | Check | Result |
|---|---|---|
| No built-in sets `applies_when.mitre` (RBSEL W2) | Parsed every built-in's front matter | Holds: 11 use `rule_ids` (4 with `entity_types`), Generic incident uses `always` |
| Suggest a runbook cuts the pool at 40 titles, `Role.CHAT`, one-hour memory (RBSEL W8, RBOVR G6) | `runbook_runs.py` lines 218, 220, 3066, 3327 | Holds |
| Picker reads Published only; `attach_by_person` answers 409 or 404 (TRBUG) | `load_catalog` 340, `candidates_for_case` 2896, `attach_by_person` 1267, `published_catalog` 784 | Holds |
| Demo case path reads the real library, not the Demo view (TRBUG) | `state.runbook_library` (real), `runbook_library_view` read only by `routes_runbooks.py` 444 and `routes_runbook_trials.py` 216 | Holds |
| Picker pre-selects the fallback once the best match is attached (RBOVR) | `initialChoice` picks `best` else `fallback`; `candidates_for_case` spends the `best` slot even when that runbook is left out | Holds, and the cause is the `first_specific` flag being cleared by a left-out entry |
| After the verdict, selection facts come only from the stored Case (RBSEL, implicit) | `case_facts_from_case`: rule ids, trigger rule values, entity kind, band, source, verdict, model `Case.mitre`, count | Holds, and it matters (section 2.1) |
| Ledger row accepts extra fields (RBOVR) | `RunbookLedgerRow` `extra="allow"` | Holds |
| Operator rule catalog carries `mitre` and `description` (RBSEL 4.3) | `RuleDefinition` in `config.py`; `events_routing._rule_signal` reads `mitre` | Holds |
| `layout="page"` used inside 12 pages (UIX) | grep | Holds: 12 plus the 2 sanctioned sites |
| `Loader2` or `LoaderCircle` in 35 files (UIX) | grep | Holds |
| Three `animate-pulse` sites lack `motion-reduce` (UIX) | `Runbooks.tsx` 701, 1184; `RunbookEditor.tsx` 1561 | Holds |
| Entry budget 317,962 B baseline plus 1,024 B (UIX, TOUR) | `bundle-first-paint.test.ts` 220, 221 | Holds; the stamped figure must be re-measured on `dfbcd6bf` |
| No `data-tour` attribute exists (TOUR) | grep | Holds |
| `_AUDITED_MISC_KEYS`, `stamp_new_account` exist (TOUR) | `routes_prefs.py` 234, `whats_new.py` 60 | Holds |
| Elasticsearch `help_code` mints `tlsoc-readonly` and `tlsoc_ro` (KEYGUIDE F1) | `elastic.py` 1100 | Holds |
| `manifestIsElasticFamily` keys on `es_url` (KEYGUIDE F2) | `sources/draft.ts` 129 | Holds |
| `setup_help` rendered nowhere (KEYGUIDE F3) | only declared in `lib/types.ts` 627 | Holds |
| abuse.ch providers ship keyless and on (KEYGUIDE F6) | `abusech.py` 70, 73, 75 | Holds in code; the vendor's new rule could not be checked live from the sandbox |
| Teams posts a legacy MessageCard (KEYGUIDE F8) | `notifications/webhook.py` 128, 143 | Holds in code; retirement needs a tenant check |
| HEC accepts `Splunk <token>` but serves only `/api/ingest/{source_id}` (KEYGUIDE F9) | `webhook.py` 151, `routes.py` 1538; no `/services/collector` anywhere | Holds; the HEC manifest also claims "an existing HEC pipeline forwards to us with no change", which is false |
| SQL drain casts epoch milliseconds to `INTEGER` (EXT A1) | `repositories.py` 455, 456; compiled for PostgreSQL | Holds, and the proposed fix is incomplete (section 2.7) |
| `poll_query` has only a lower bound (EXT A2) | `querybuilder.py` | Holds |
| `_log_filter_extra` mutes carve-outs only for `LogFilterQuery` (EXT A3) | `elastic.py` 893 | Holds |
| Demo hides Add source (TOUR, KEYGUIDE) | `Sources.tsx` 700, 794 (`demoManaged`) | Holds, and nobody followed it to its consequence for items 4 and 5 |
| The runbook settings live in Settings, Integrations, Runbooks (RBSEL 7.2) | `settings-sections-meta.ts` | Holds |
| Navigation groups (TOUR T1 step 2 copy) | `registry.tsx` `FEATURE_GROUPS` | Six groups (Overview, Triage, Intelligence, Analytics, Communication, Platform); the draft copy names four |

---

## 2. Completeness critique

### 2.1 RBSEL (runbook selection)

1. **Facts that do not exist after the verdict.** Methods C and D need the detection's rule name
   and the techniques the source asserted. Before the verdict the pipeline holds the member
   events, so they are available. After the verdict, `reevaluate_case` (status moves, tags,
   reopen, escalate), the Start runbook picker, the case's Compare methods panel and the trial
   population check (`pre_verdict_facts_from_case`) read only the stored Case, which has neither.
   The prototype's 62 of 80 for C came from reading events through the API, which the product
   would not do (#1, #2, the Round 20 limiter). **Fix:** the pipeline persists a small, bounded,
   untrusted-labelled `selection_facts` record on the Case (rule names at most 5 by 200
   characters, asserted technique ids at most 20 held to the grammar), stored and never indexed,
   added to the cases mapping extension the way Round 19 and 20 added fields. Cases created
   before the release read "not recorded", and **Compare methods over history must say so**,
   because C will look much weaker on old cases than in the prototype.
2. **Weights tuned on the evaluation data.** B's 0.40 bar and C's floor 2.5 and margin 0.6 were
   chosen on the same 80 Demo cases that produced the headline figures. The corpus lane must be
   written before the weights are frozen and must include scenarios that were not used to tune
   them (vendor renamings, routine telemetry, adversarial names), or its gate measures nothing.
3. **Trials while the method changes.** Under any method other than Rules, a trial's population
   becomes "the method in force picks the trial version", and the live arm's guidance is chosen
   by the same method. Switching the method mid-trial changes both the population and the
   incumbent, which corrupts the paired reading. RBSEL does not say what happens. **Decision:**
   a trial records the method it started under; changing the method ends every running runbook
   trial with a new reason `selection_changed` (the `mode_changed` pattern of
   `@investigator-logs`), and the Settings confirm dialog lists them before the change. The
   `@investigator-logs` comparison is paired per case with the same guidance in both arms, so it
   may continue; the dialog says so.
4. **Rules mode must be provably unchanged.** RBSEL says "byte-identical"; the plan makes that a
   test: a golden table of Rules selections over the Demo and the corpus, plus the existing
   `verdict-stability` CI lane, must not move.
5. **Scope of evaluation.** The live `@runbook-selection` comparison is an L-sized package on the
   trial machinery. The user asked for approaches and a toggle; the corpus lane plus a $0
   Compare methods preview gives operators evidence. The live comparison is deferred to ROADMAP
   and named in known limitations.
6. **Replay.** Method D is a model call before the investigation. The replay harness re-runs
   investigations; the spec must say replay uses the selection recorded at capture (or Rules
   when none was recorded), never a fresh D call outside the replay spend limiter.
7. RBSEL's `rule_patterns` criterion and editor warnings (W4, W5) change the runbook schema and
   validator; they belong to this round because they improve Rules, the default.

### 2.2 TRBUG (trial runbooks missing from Start runbook)

1. Diagnosis and fix F1 are correct. One consequence is not stated: an analyst with only
   `runbooks:run` still sees nothing for a never-published runbook in trial (critique 14 hides
   it), so if the reporter was an analyst, the report "persists" for them by design. This is
   why the user is asked whether the trial version itself should be startable (question 1).
2. The `first_specific` flag in `candidates_for_case` is consumed by a left-out best match, which
   is the real cause of RBOVR's "pre-selects the fallback" observation. Fixing that in the same
   function belongs here (a picker defect, not item 3 code).
3. D1 (`load_catalog` reads the Demo view, a `manual` tuple) must keep `manual` out of the
   selector's candidates in every method RBS adds, not only out of `matchable`.

### 2.3 RBOVR (overrides, research only)

1. The user said "no code changes on this". RBOVR's Phase 0 telemetry and Replace runbook are
   therefore **not built**. Two things are allowed because they are other items' work: RBS
   records the method and the ranked alternatives on each selection (item 1 needs them to
   explain itself), and RBT fixes the picker's fallback pre-selection (item 2, a picker defect).
2. **Naming conflict to settle now:** RBSEL calls it `selection_method`, RBOVR calls it
   `strategy`; RBSEL's deferred method E is RBOVR's approach D. Use `selection_method` and
   `alternatives` (top entries with id and tier, no rule values) in the shape RBOVR section 9
   asks for, so the later override ledger needs no migration.

### 2.4 UIX (standardisation, loading, sources, logos)

1. **Two wave 1 presets cannot work.** GitHub audit streaming and stock HEC senders (Fluent Bit
   `splunk` output, Splunk forwarders) post to `/services/collector`, which we do not serve
   (KEYGUIDE F9). Hold both until the HEC path decision; keep only senders whose full URL is
   configurable (OpenTelemetry Collector, Cribl), labelled with the exact address.
2. **Suricata reads upside down.** `alert.severity` 1 is high; without a value map it lands as
   low, which lowers risk and can keep an event cluster out of investigation under events
   routing's high-or-critical signal. Move Suricata to wave 2 behind a small severity value map.
3. **The Demo cannot show the catalogue.** UIX says "the Demo shows the catalogue with presets at
   $0", but Demo hides Add source. Without a change, the user sees neither new sources nor key
   guides in the Demo. **Decision:** in Demo Mode, Sources shows **Browse connectors**, the same
   catalogue read only, with each card's setup steps and key guide, and Connect disabled with
   the Demo reason.
4. The optional operator-uploaded icon is not "re-encoded by the existing case image path": the
   server path checks structure and strips metadata and never decodes pixels; re-encoding is a
   client canvas step. Storing up to 32 KB per source in `Preferences` also inflates every
   settings read and export. Deferred to ROADMAP.
5. The loading recordings ran on the Vite dev server; the CLS and timing acceptance must be
   re-measured on a production build with the Round 19 and 20 measurement scripts.
6. Windows Security fields (EXT B6) fit as a per-source evidence-fields preset on the
   Elasticsearch pull connector, which UIX's preset model (receivers only) does not cover; the
   preset shape must allow a pull connector.

### 2.5 KEYGUIDE (screenshot guides)

1. **Scope drift.** The user named the Add a source flow. KEYGUIDE covers seven surfaces. Priority
   for this round: the source flow and the source page (Connection section), then enrichment and
   AI keys; SSO and notification guides are a stretch.
2. **Visibility in the Demo.** Guides render through `docsAssetUrl` from the Help Center bundle;
   the Demo's Console runs on the Vite dev server, which serves `/docs` only if the bundle was
   built into `public/docs`. Acceptance must check both: figures in the seeded Demo with the
   bundle present, and text-only steps without it.
3. "Screen shotted guides" literally means screenshots. Real vendor console screenshots cannot
   ship in the Console (Microsoft forbids it; Elastic grants nothing). The recommended substitute
   (schematic drawings, our own Console screenshots, official links) is a user decision, folded
   into question 2.
4. F6 (abuse.ch needs a key) changes a shipped default (#10). It is the honest default, but it
   must be disclosed in What's new and the CHANGELOG, and the vendor rule could not be re-checked
   live from the sandbox (its egress allowlist blocks the host); the spec cites the vendor pages.
5. F8 (Teams): the safe change is additive. Add a Workflows (Adaptive Card) payload mode, default
   for new Teams channels, keep the legacy MessageCard selectable, and update the copy. Nothing
   is removed until a tenant check confirms the retirement.

### 2.6 TOUR (guided tour)

1. **Copy errors:** T1 step 2 names four navigation groups; there are six. T5 says Add source
   "walks through the type, address, key and record roles" and T6 says nothing about selection;
   both predate this round's features. The tour must be written last, against the integrated
   tree, and must cover: Browse connectors and presets, "Where do I find this?", the selection
   method on the Response tab ("Why this runbook"), and In trial entries in Start runbook.
2. **Anchors will move.** UIG2 rebuilds the Hunts lead cards and the Logs explorer modules that
   TOUR anchored to. Tour definitions and `data-tour` attributes go in after those packages
   merge, and the anchor contract test lands with them.
3. **Entry bytes.** TOUR alone wants up to 600 B (gate, start store, router key, Demo chip item)
   of the round's 923 B. See the ledger in 5.5.

### 2.7 EXT (fork review)

1. **A1's fix as written still overflows.** `.as_integer()` compiles to `CAST(... AS INTEGER)` on
   PostgreSQL; wrapping it in `BigInteger` gives `CAST(CAST(doc #>> ... AS INTEGER) AS BIGINT)`
   (compiled in the worktree's venv). The fix must read the value as a string (or float) and
   cast once to `BIGINT`, at line 456 and at the `member_count` sort (line 201). The test must
   run in the PostgreSQL acceptance lane, because SQLite hides it.
2. **A2's bound leaves a hole.** Bounding the poll at "now plus 10 minutes" still lets one event
   dated 9 minutes ahead move the cursor 9 minutes into the future, and correctly dated events
   in that gap fall outside the late-arrival window. The upper bound should be the poll's own
   start time, so the cursor never passes the present; events dated later are delayed until
   their time, never skipped (#4), and are counted. The count must not double every poll's
   requests: compute it only when a page comes back full or on a slow cadence.
3. **A4 and data streams.** Scoping each feed's rule field by `_index` must match a data stream's
   backing indices (`.ds-<stream>-*`); Round 20's `_feed_for_read_index` already maps backing
   indices to feeds and should be the one source of truth.
4. B7 (hardened built-in wording) changes Benign if text, which the investigator reads, so it
   moves verdicts; it needs version bumps and a measured replay or trial. Deferred.
5. C2 (merging Dependabot PRs) is a repository mutation that needs the maintainer's authorisation;
   it is recorded, not planned.

### 2.8 Contradictions between researchers

| Topic | Conflict | Resolution |
|---|---|---|
| HEC presets | UIX lists GitHub and stock HEC senders in wave 1; KEYGUIDE F9 shows they cannot reach us | Hold them; decide the HEC path later (ROADMAP) |
| Picker default | TRBUG: `initialChoice` skips in-trial entries; RBOVR: stop pre-selecting the fallback; RBSEL: Best match uses the method in force | One owner: RBT changes `candidates_for_case` and `initialChoice` first; RBS changes the Best group after |
| Field names | `selection_method` (RBSEL) against `strategy` (RBOVR) | `selection_method`, plus `alternatives` |
| Method E | RBSEL method E equals RBOVR approach D | One deferred item in ROADMAP |
| Loading in new components | KEYGUIDE's skeleton and TOUR's "Opening Case Manager" glyph predate WP-U1's rules | Both specs cite the UIL rules (L1 to L12) |
| Demo catalogue | UIX says presets show in the Demo; Demo hides Add source | Browse connectors in Demo (2.4 item 3) |
| `event.code` default | EXT suggests adding it globally; the global list feeds `contains` search fan-out and every prompt | Per source, through the Windows preset; global change deferred |

### 2.9 What nobody covered

1. **Version.** `v0.2.1` is promoted (`main` at `4ef76639`, trees identical to Testing). Round 21
   opens **0.2.2** on Testing: `VERSION`, a new `docs/releases/notes/0.2.2.json` with status
   `testing` (required on every ref by `scripts/check_version.py`), the existing empty
   `[Unreleased]` in the CHANGELOG, generated build metadata, and the documentation line stays 0.2.
   No state schema, updater protocol or signed-plan change is planned, so a patch number fits the
   0.2.1 convention.
2. **Entry budget** as a shared resource with an allocation ledger (5.5).
3. **CI homes** for new gates: the selection corpus gate as pytest in the backend offline lane;
   `scripts/build_key_guides.py --check` in the `docs` lane beside `build_release_notes.py
   --check`; no new lane unless a spec justifies one, and then the aggregate, the CI contract and
   AGENTS change in the same candidate.
4. **Shared-file protocol** for `models.py`, `config.py`, `routes.py`, the generated API types,
   `App.tsx`, `AppShell.tsx`, the grammar guard allow files and the docs navigation (5.3).
5. **Records** for a new release line entry (5.11), including the research folder and the What's
   new `tour` field the generator does not accept yet.

---

## 3. Decisions taken so work can proceed

Each is a default the specs follow unless the user answers otherwise.

| Id | Decision |
|---|---|
| D1 | Rules stays the default selection method for upgrades and new installs. Rationale: the selected runbook is trusted guidance that moves verdicts `decide()` reads (the fallback is already withheld for that reason). The toggle, Compare methods and the corpus lane let an operator switch with evidence. |
| D2 | The toggle offers four methods: Rules, Weighted score, Similar description, AI picks from a shortlist. Method E (precedent) is deferred. |
| D3 | Under B to D, a pick that is not confident or not structurally consistent attaches for people only (`people_only`) and guides nobody. It takes the fallback's place, so it adds no checklist. |
| D4 | A runbook with no Applies when stays manual under every method. |
| D5 | Method D's call is recorded with the case id on its own usage surface `runbook_selection`, inside the daily budget and the events share, counted in the case's usage view and on the Cost page. |
| D6 | Selection facts after the verdict come from a persisted, bounded `selection_facts` record; old cases read "not recorded". |
| D7 | Changing the selection method ends running runbook trials (`selection_changed`), after a confirm that lists them. |
| D8 | Item 3 ships no code. The research note, the phases and the naming alignment go into the records and ROADMAP. |
| D9 | Start runbook follows TRBUG F1 (question 1 may add F2). The picker stops pre-selecting the fallback when the best match is already on the case. |
| D10 | Loading language WP-U1 ships first and alone on the Console; its guard rules apply to every later package. |
| D11 | Chips become glyph and words for state facts (WP-U2), shown before and after in the Demo in the spec's review, kept if the reviewers find no regression in scanning speed or contrast. The Case Manager severity rail shows only for unacknowledged Critical and High. |
| D12 | Logos: vendor names in text only; ten vendor-evocative marks redrawn as category marks (ids kept); ten new category marks; a trademark notice. No vendor logos. Operator icons deferred. (Question 2 confirms.) |
| D13 | Sources: wave 1 presets over existing receivers, minus GitHub, stock HEC senders and Suricata; plus the records-envelope unwrap (CloudTrail, Azure diagnostic, Entra and Defender through Event Hubs) and the Suricata severity value map from wave 2; plus a Windows Security preset for the Elasticsearch pull connector. New pull connectors deferred until OpenSearch and Wazuh are readable. (Question 3 confirms.) |
| D14 | HEC alias path (F9) deferred; the HEC manifest stops claiming drop-in compatibility and gives its real address. |
| D15 | abuse.ch providers show "Needs key" and stay off until a key exists; Teams gains an additive Workflows payload mode. Both disclosed. |
| D16 | Key guides: schematic SVG frames generated from data, our own Console screenshots for the final step, official links; no vendor screenshots. Priority: the source flow, then enrichment and AI keys; SSO and notifications as a stretch. (Question 2 confirms.) |
| D17 | Demo Mode gets Browse connectors so presets, marks and guides are visible at $0. |
| D18 | Tour: offered automatically once to new accounts only; existing accounts reach it through What's new, the Help Center, the palette and page help; `tours_seen` audited; ring plus light dim on desktop, ring only on phones and in forced colours. Engine plus seven tours, written last. |
| D19 | Fork fixes A1 to A6, fail-open counters on Health (B3) and a portability guard over shipped content (B8) are in. Autorun (B1) is not built unless the user asks (question 4). B2, B4, B6 (global), B7, B9 are ROADMAP items. Nothing is copied from the fork; credit A1's finding in the commit message. |
| D20 | Version 0.2.2 Testing candidate; documentation line 0.2. |

---

## 4. Questions for the user (at most four)

1. **Starting a runbook's trial version by hand (item 2).** Today Start runbook lists only
   Published versions, so a runbook whose only version is in trial is missing. Planned fix:
   list it under "In trial (not published yet)" with the reason for people who manage or
   publish runbooks, start the Published version where one exists (with a "v3 in trial" chip),
   and answer 409 with the same sentence on a direct start. Should people also be able to start
   the unpublished trial version itself on a live case?
   *Default:* no. It is unapproved, and people working a case from the trial's own checklist
   would bias the trial's comparison with their classifications. An off-by-default setting
   (publishers only, the case left out of the trial's figures, labelled "Trial version, not
   published") goes to ROADMAP.
2. **Vendor logos and vendor screenshots (items 4 and 5).** Shipping real vendor logos or real
   screenshots of vendor consoles needs the vendors' permission (Microsoft's terms forbid both in
   a product's own interface; Elastic publishes no permission). Plan: original category marks
   with the vendor name in text, and key guides made of schematic step drawings, screenshots of
   our own Console and official vendor links.
   *Default:* accept that plan; a legal review of real screenshots for the Help Center only, and
   an operator-uploaded icon per source, go to ROADMAP.
3. **"More log sources" (item 4).** Option A: about ten vendor presets over the receivers we
   already have (Palo Alto, FortiGate, Check Point, Cisco ASA, generic CEF and LEEF, CrowdStrike
   SIEM Connector, GuardDuty, Google Cloud audit, Zeek, ECS on Kafka, Windows Security), plus
   CloudTrail and Azure, Entra and Defender streams through a small envelope change. Option B:
   also start one native pull connector (Splunk, Microsoft Sentinel or CrowdStrike) this round.
   *Default:* A. Native pull connectors are large and should follow readable OpenSearch and
   Wazuh, which the catalogue labels "Not read by this backend yet" today.
4. **The fork's runbook "autorun" (item 7).** The fork lets the AI run a case's runbook steps
   and record Decision options itself, which can skip containment steps.
   *Default:* do not build it this round; record a narrower "AI assists the run" (the AI runs
   read-only lookups and drafts notes, suggests Decision options, and a person records every
   decision) in ROADMAP. This round takes the fork's five defect fixes and two small ideas.

---

## 5. Round plan

### 5.1 Branch, version and starting point

* Branch `claude/round21` from `origin/Testing` `dfbcd6bf`. Package work happens in per-package
  worktrees and branches merged into `claude/round21` in the order of 5.4. Publishing (push, PR
  into Testing) only when the user authorises it.
* First commit (R21-BASE): `VERSION` 0.2.2, `docs/releases/notes/0.2.2.json` (schema 1, status
  `testing`, one empty update), generated metadata, `docs/research/2026-12-round21/` with the
  seven research notes and this plan (Markdown only, no screenshots beyond a curated handful;
  scratch paths rewritten), the entry chunk re-measured stamped and unstamped, the Journal start
  entry.

### 5.2 Packages

| Id | Title | Size | Wave | Depends on |
|---|---|---|---|---|
| R21-BASE | Version, research folder, baselines, entry ledger | S | 0 | none |
| R21-FIX | Fork review defects and small ideas (backend, updater, docs) | M-L | 1 | BASE |
| R21-RBT | Trial runbooks in Start runbook (backend and Console) | M | 1 | BASE |
| R21-UIL | One loading language (Console-wide) and stale wording | L | 1 | BASE |
| R21-RBS | Runbook selection methods and the toggle (4 parts) | XL | 1 to 2 | BASE; part 2 after RBT; part 4 after UIL and RBT |
| R21-KGD | Key guides (2 parts) | L | 1 to 2 | BASE; part 2 after UIL and FIX (shared `elastic.py`) |
| R21-SRC | Presets, receiver changes, category marks, Browse connectors (2 parts) | L | 1 to 2 | BASE; part 2 after UIL; shows FIX's future-dated count |
| R21-UIG1 | One grammar for facts and states; Case Manager queue signal | M | 2 | UIL |
| R21-UIG2 | Panels, headers, phone layout, time and zone | M-L | 2 | UIL |
| R21-TOUR | Guided tour (engine, then tours and entry points) | L | 2 to 3 | engine after UIL; tours after every UI package |
| R21-INT | Integration review of the merged tree and fixes | M | 3 | all build packages |
| R21-REC | Records, screenshots, What's new, closing gates | M | 3 | INT |

Package scopes:

* **R21-FIX.** A1: read `routing.decided_at_ms` and `member_count` as text and cast once to
  `BIGINT`; a PostgreSQL-lane test with real epoch milliseconds; the drain's swallowed failure
  becomes a named fail-open count. A2: the poll's upper bound at its start time, the cursor never
  past it, a held-back count exposed on source insights and a new Test connection check, tests
  for Elastic and the inheriting connectors. A3: carve-out mute on every read, post-filter kept
  as backstop, query body pins updated honestly. A4: per-feed rule fields scoped to each feed's
  indices (data stream aware through `_feed_for_read_index`), escaped with `_kql_text`, in both
  the plain term and `rule_identity_clause`. A5: updater disconnect guard with its test (updater
  lane, frozen base untouched). B3: a fail-open counter module and one Health check that shows
  named counts for the last hour (first users: the drain read and the held-back events). B8: a
  portability guard test over the runbook library, hunt library and use cases, knowledge corpus
  and release notes, with a generic token list. webui README: retire `SourceEditor.tsx` and the
  retired word. Credit the fork's A1 finding in the commit message.
* **R21-RBT.** TRBUG F1 in full: `RunbookCandidate` gains `group: in_trial`, `startable`,
  `unavailable_reason`, `trial {version}`; an engine helper for running trials (moved out of
  `routes_runbook_trials.trial_summaries`, fail-soft, leaving out `@investigator-logs`);
  `candidates_for_case` with `can_see_unpublished`, the chip and the in-trial entries; the
  `first_specific` fix and `initialChoice` never pre-selecting the fallback while a specific run
  exists, nor an in-trial entry; `attach_by_person` through the active library view with the 409
  sentence and `next_version_in_trial` on `run.attached`; Demo D1 (`RunbookCatalog.manual`, kept
  out of `matchable`, `replaced`, the suggestion pool and any future selector); the rule editor
  and automation skip copy; tests B1 to B9 and V1 to V7; Help Center paragraphs.
* **R21-UIL.** UIX L1 to L12: route fallback drawn as today's page anatomy with at most one
  archetype attribute; CSS reveal after 200 ms; no inner `layout="page"`; static KPI and row
  frames that follow the table's own columns; one label per region; refresh spins only after a
  click; one ring glyph and one 1.35 s period replacing `Loader2` in 35 files and
  `animate-spin`; held heights with a first-load CLS at most 0.05 per page (Runbooks first);
  quiet landing; four new guard rules with ratchet allow files; `ui-standard.md` and the
  design-system catalogue updated. Also EXT A6 (four Wizard strings), because UIL already edits
  `Wizard.tsx`. Excludes `StartRunbookDialog.tsx` and `RuleEditor.tsx` (RBT owns them).
* **R21-RBS.** Part 1 (backend, no behaviour change): `engine/runbook_select.py` with the
  selector contract (method, winner, tier, posture, explanation, ranked top 5); recording on
  `runbook.selected`, the run's `attached_reason` and the ledger (`selection_method`,
  `alternatives`, `weights_version`); persisted `selection_facts` (D6) with the cases mapping
  extension; operator rule catalog techniques and descriptions; normalised identity for new
  methods only; `RunbookSelectionConfig` under `runbooks.selection` with repair on load and 422
  through `api/runbook_selection_settings.py`; `rule_patterns` and the editor warnings in
  `runbook_model.py`; the corpus gate (`engine/runbook_selection_eval/`, pytest, frozen before
  weights); a golden Rules table. Part 2 (after RBT): methods B and C; `plan_attachment`,
  `reevaluate_case` and `candidates_for_case` call the selector; trials through the selector
  with `selection_changed` (D7); `match_preview` takes `method`; Compare endpoints `GET
  /api/cases/{case_id}/runbooks/selection` and `POST /api/runbooks/selection/compare`
  (`409 runbook_scope_unsupported` under row-level scope; Demo runs on the built-ins without the
  overlay and says so). Part 3: method D (code shortlist, close calls only, one `Role.ROUTER`
  gateway call on `runbook_selection`, enum output, fenced fact sheet, deterministic fallback B
  then A, recorded answer, replay rule), Suggest a runbook rebuilt on the same shortlist (the
  40-title cut removed), the Demo planner's $0 answer. Part 4 (Console, after UIL and RBT):
  Settings "How a runbook is chosen" with the confirm dialog, Compare methods sheet, "Why this
  runbook" per method with Explain kit factor bars, the method chip on the Response strip and
  Summary module, Best match by the method in force in Start runbook, the editor's match preview
  method choice and warnings.
* **R21-KGD.** Part 1 (backend, scripts, docs): guide data `backend/app/guides/keys/*.toml` with
  a validating loader; `scripts/build_key_guides.py` (stdlib, deterministic, `--check`) writing
  light and dark SVG frames, Help Center pages and `guides.gen.json`; P1 guides (Elasticsearch
  read-only key, Elastic Cloud endpoint and key, webhook token and sender, VirusTotal, AbuseIPDB,
  abuse.ch, GreyNoise, OpenAI, Anthropic), P2 Event Hubs; OpenSearch and Wazuh written and held;
  manifest fixes F2 (OpenSearch, Wazuh), F3 data, F9 copy (HEC address, `Splunk <token>` example,
  no drop-in claim), F10 (remove or wire the unused URL path field); F6, F7, F17 (enrichment);
  F8 (Teams Workflows payload mode). Part 2 (Console, after UIL; F1 after FIX merges `elastic.py`):
  the lazy `key-guides` component (text steps always, figure stepper, Copy, lightbox, verified
  stamp, official link, Generate a token), triggers under credential fields in the Connection
  section and source page, the setup_help plain-text fallback, enrichment and AI key surfaces,
  F4, F5, F11, F13, F16; SSO (F12) and notification guides if time allows; Console crops through
  the screenshot pipeline's fresh scene; entry guard case.
* **R21-SRC.** Part 1 (backend): `connectors/presets.py` (static data, transport settings, format
  hint, field mapping, severity ceiling, role, setup steps, a synthetic sample line, capability
  label) and an additive `ConnectorManifest.presets`; create-time application with `preset_id`
  validated and stored in the source config, read by nothing else; the records-envelope unwrap
  (`records_path`) and the Suricata severity value map in `receivers/formats.py`, with dedup and
  event uid ordinals kept stable (#4); the Windows Security preset for the Elasticsearch pull
  connector (per-source evidence fields). Part 2 (Console, after UIL and the marks): the
  catalogue with vendor search, capability words, presets as cards, no double borders, full
  descriptions; parse preview prefilled with the preset's sample; "Started from the ... preset" on
  the source page; ten redrawn and ten new category marks with the policy and trademark notice;
  Browse connectors in Demo Mode (D17); the source page header and status panel on the panel
  grammar (UIX V10); the future-dated count from FIX on the Overview tab and in the Test panel;
  source page time formats (UIX V5).
* **R21-UIG1.** UIX WP-U2 and WP-U6: state facts as glyph and words (outcome, risk band, AI
  verdict) on Cases, Standup and the Case Manager header; tabular numbers with a band word; chips
  only for labels and tags; one state vocabulary for system rows (`StatusDot`); the Case Manager
  severity rail only for unacknowledged Critical and High, checked for colour-vision separation.
* **R21-UIG2.** UIX WP-U3 (minus the Source page), WP-U4 (minus the Source page) and WP-U5:
  Hunts reports, report view, lead card, leads and schedule on panels; the Logs explorer modules
  on panels with untruncated source names and a labelled or palette-moved keyboard button (also
  on Audit); Baseline policy placement; Entity investigation's explainer as the help tip;
  Personas and Models rows; empty-state titles; one instant format per density and one zone
  spelling (Health, Hunts, trial views, chat start screen); header action slot rules; one Demo
  indicator per page; `KpiStrip` owning the phone collapse; the release pill collapsing below 480
  px; one Settings content width.
* **R21-TOUR.** Part 1 (wave 2, isolated folder): `webui/src/soc/tours/**` engine (runner,
  planner, anchor resolver, Popover and phone sheet presenter, spotlight), the backend misc keys
  (`tours_seen` audited, `tours_auto`, `tours_offer` stamped on the three account paths and the
  wizard), the Settings switch, unit and component tests. Part 2 (wave 3, after every UI package):
  the gate folded into an `OnboardingGate` if it saves bytes, the one-shot `tour` router key,
  `data-tour` anchors and the anchor contract test, seven tours with corrected copy covering this
  round's features, entry points (Help Center panel, palette actions, page help tip footers,
  Case Manager and Chat entries, the What's new `tour` field with the generator change, the Demo
  chip item only if the ledger allows), the Playwright pass in both themes and both widths.
* **R21-INT.** Integration review of the merged tree from the lenses in 5.8 plus seams; verified
  findings fixed in tracks by file ownership, each with a verifier.
* **R21-REC.** Records in 5.11, the screenshot run, What's new 0.2.2 with figures, the closing
  gates and baseline figures, and the hand-off.

### 5.3 File ownership and the shared-file protocol

Each package owns its files outright; nobody else edits them until that package merges. The
hot spots:

| File or area | Owner, in merge order | Rule |
|---|---|---|
| `backend/app/engine/runbook_runs.py` | RBT, then RBS parts 2 and 3 | RBS rebases on RBT's merged tree; RBT's tests must stay green |
| `webui/src/soc/runbooks/run/StartRunbookDialog.tsx` | RBT, then RBS part 4 | as above |
| `backend/app/models.py` | RBT (`RunbookCandidate`), RBS (`MatchExplanation`, `Case.selection_facts`), TOUR (misc normalisers) | additive classes only; rebase and rerun `check:types` after each merge |
| `backend/app/config.py` | FIX (poll setting if any), RBS (`RunbookSelectionConfig`) | additive blocks; FIX first |
| `backend/app/api/routes.py` | RBS (runbooks 422 hook), SRC (preset validation in source create) | named functions only; RBS first |
| `backend/app/connectors/elastic.py` | FIX; KGD's `help_code` edit after FIX merges | one constant shared with the Console snippet |
| `backend/app/connectors/receivers/webhook.py` | KGD (copy, path field) | SRC does not edit it; envelope work lives in `formats.py` (SRC) |
| `webui/src/soc/sources/**` | SRC part 2, except `sections/ConnectionSection.tsx`, `sections/fields.tsx`, `sections/hints.ts` (KGD part 2) | `draft.ts` belongs to SRC; KGD's F2 needs a predicate there, which SRC adds from KGD's spec |
| `webui/src/soc/components/HelpTip.tsx` | KGD part 2 | |
| `webui/src/soc/App.tsx`, `router.tsx` | UIL (route fallback), then TOUR part 2 | |
| `webui/src/soc/AppShell.tsx` | UIL, then UIG2, then TOUR part 2 | |
| `KpiStrip.tsx`, `KpiTile.tsx`, `PageHeader.tsx` | UIL, then UIG2, then TOUR part 2 (help tip footer) | |
| `webui/src/soc/pages/CaseManager.tsx`, case header | UIL, then UIG1, then TOUR part 2 (anchors) | |
| `soc/hunts/**`, `components/logs/explorer/**` | UIL, then UIG2, then TOUR part 2 | |
| `EnrichmentProvidersEditor.tsx`, `Security.tsx`, `settings/keys.tsx`, `wizard/RuntimeReviewSteps.tsx`, `NotificationsEditor.tsx` | UIL, then KGD part 2 | |
| `pages/settings/runbooks.tsx`, `runbooks/run/WhyAttached.tsx`, `runbooks/editor/*` | RBS part 4 (UIL edits only `RunbookEditor.tsx` line 1561 before) | |
| Grammar guard allow files | UIL creates the new rules | later packages may only shrink allow files |
| `bundle-first-paint.test.ts` | UIL, KGD part 2, TOUR part 2 | additive cases, merged in that order |
| Generated files (`api-types.gen.ts`, console map, knowledge corpus, `release-notes.gen.json`) | nobody hand-merges | regenerate after each merge; REC regenerates last |
| `docs/mkdocs.yml` nav | each package adds its own section | sequenced merges; REC checks the whole nav |
| `scripts/screenshots/*` | KGD part 2 (fresh scene crops), then REC | |
| CHANGELOG, notes 0.2.2, AGENTS, HANDOFF, ROADMAP, known limitations, Journal | REC (BASE creates skeletons; the orchestrator writes the Journal) | packages hand off text in their as-built notes |

### 5.4 Order and parallelism

```
Wave 0  BASE
Wave 1  FIX ── RBT ── UIL ── RBS part 1 ── KGD part 1 ── SRC part 1      (all in parallel;
                                                                          only UIL edits the
                                                                          Console widely)
        merge order: FIX, RBT, RBS part 1, KGD part 1, SRC part 1, UIL
Wave 2  RBS parts 2 and 3 (after RBT) ── RBS part 4 (after UIL)
        KGD part 2 ── SRC part 2 ── UIG1 ── UIG2 ── TOUR part 1           (all after UIL)
        merge order: SRC part 2, KGD part 2, UIG1, UIG2, RBS parts 2 to 4, TOUR part 1
Wave 3  TOUR part 2 ── then INT ── then REC
```

Parallelism: wave 1 runs six packages at once because only UIL touches the Console broadly and
RBT's two Console files are excluded from UIL. Wave 2 runs up to six at once, split by the
ownership table. The tour waits for the pages it describes.

### 5.5 Entry chunk ledger

Re-measured in BASE (expected about 318,063 B stamped against the 318,986 B budget, about 923 B
of headroom). Allocations, each measured stamped in the package's as-built note:

| Package | Allowance | Fallback if over |
|---|---|---|
| UIL | at most 300 B (route fallback anatomy, one archetype attribute) | one archetype for every page |
| UIG2 | at most 80 B (release pill collapse as CSS) | CSS only, 0 B |
| TOUR | at most 350 B (gate, start store, router key) | fold into `WhatsNewGate` as one `OnboardingGate`; drop the Demo chip item |
| Every other package | 0 B (lazy only; a bundle-first-paint case per new module) | none: a byte in the entry fails review |
| Reserve for INT | at least 150 B | |

No baseline rebase without an explicit decision recorded in the Journal.

### 5.6 What each specification must contain

Every package gets a SPEC written from its research note and this plan, critiqued by a separate
agent, then revised before building. Each SPEC states:

1. Scope and non-scope, with the user ask it serves and the decisions above it follows.
2. Files owned, files read only, and the merge position.
3. Contracts: models, routes (method, path, grants, error codes), config keys with bounds,
   repair on load and 422 on write, audit actions written before visible, KV or mapping changes
   (and the Elasticsearch bootstrap extension rule), realtime frames.
4. The 12 non-negotiables, one line each, with the test that holds it. RBS must spell out the
   guidance-to-verdict path (#3), steering and injection (#9), gateway and ledger (#6); KGD and
   SRC must spell out untrusted values (#9) and read-only keys (#1); FIX must spell out no skip
   (#4).
5. Demo behaviour at $0, including what the user will see in the seeded Demo.
6. Copy: every new sentence, British spelling, sentence case, no dashes, no retired word, the
   naming contract, and the loading rules L1 to L12.
7. Accessibility: keyboard, focus return, screen reader text, reduced motion, forced colours,
   zoom and phone width.
8. Performance: entry bytes (from the ledger), lazy chunks, CLS, backend latency per call.
9. Tests: backend (real stores, the PostgreSQL lane where SQL changes), Vitest, contract tests,
   older server and older client compatibility, Demo determinism; named test files.
10. Docs and records the package hands to REC (Help Center pages, CHANGELOG lines, What's new
    highlight text, known limitations, ROADMAP items, a Journal entry).
11. Build parts, each ending with the full gates and a hand-off note.

Package-specific SPEC requirements:

* RBS: the facts table (before and after the verdict, which are persisted), the weights table
  with `weights_version`, the posture rules, the trial interplay (D7), the replay rule, the
  corpus scenarios and gates written before weights are frozen, the golden Rules table, and the
  Compare honesty line for old cases.
* RBT: the RBAC visibility table and the blinding rule (the chip carries only the version).
* UIL: the before and after measurements on a production build, per page.
* KGD: the guide schema, the allowlist of official link hosts, the image caps, the fresh-scene
  capture list, and the visibility check in the Demo.
* SRC: each preset's vendor steps checked against the vendor's current documentation with a
  date, the capability label per preset, and the held list.
* UIG1: before and after screenshots of Cases, Standup and Case Manager in both themes for
  review before merging.
* TOUR: every step's anchor, grant, Demo and phone variant, against the integrated tree.

### 5.7 Process for each package (item 8)

1. SPEC by a spec agent (Opus), from the research note, this plan and the code.
2. Independent critique by a second agent; revise; the orchestrator signs off contract changes
   that cross packages.
3. Build in parts by sub-agents in isolated worktrees; each part runs the gates in 5.10 and ends
   with a hand-off note and a Journal entry for the orchestrator.
4. Two reviews per package (lenses below), findings verified by a third agent before fixing,
   fixes re-verified.
5. Merge into `claude/round21` in the order of 5.4; rebase dependants; regenerate generated
   files.
6. After all merges: R21-INT, then R21-REC.

### 5.8 Review lenses

Per package, two reviewers chosen from these lenses (RBS, RBT, KGD and FIX always get lens 2
and 3 as well):

1. **Contract and correctness:** the SPEC as built, types in sync, error codes, idempotency,
   edge cases, older clients and servers.
2. **Non-negotiables and safety:** #1 to #12, with special attention to guidance changing
   verdicts (#3), steering and prompt injection (#9), audit before visible (#2), the gateway
   (#6), storage (#12), no skip (#4).
3. **Security and access:** grants and role floors, trial blinding, Demo isolation, row-level
   scope, secrets never echoed, link and image hosts.
4. **Experience and accessibility:** a walk in the seeded Demo in light, dark and phone widths;
   axe 0; keyboard and focus; reduced motion; forced colours; copy rules.
5. **Performance:** entry bytes against the ledger, lazy chunks, CLS and smoothness budgets,
   backend latency and query cost.
6. **Test quality:** real stores rather than mocks, the PostgreSQL lane for SQL, regression pins,
   Demo determinism.
7. **Records truthfulness:** docs and What's new match behaviour; limitations stated.

The integration review uses all seven plus **seams**: selection with trials and the picker;
presets with marks, guides and Browse connectors; the tour against every page; loading on every
page; the fork fixes against the Logs explorer, chat log tools and Test connection.

### 5.9 Acceptance specific to the user's asks

1. A toggle in Settings, Integrations, Runbooks switches among four methods; each case explains
   the method that chose its runbook; Compare methods shows what each would pick, at $0 for
   three of them; Rules stays byte-identical and default.
2. In the seeded Demo, Admin sees "Scanner triage with the approved scanner list" under In trial
   with its reason; a direct start answers 409, never 404; the Demo's two Published operator
   runbooks start by hand.
3. The overrides research, its phases and the naming alignment are in the records; no override
   code ships.
4. No page chains page loaders, at most one moving mark per view, first-load CLS at most 0.05
   per page on a production build; one fact grammar; the stragglers on panels; ten new presets
   and twenty category marks visible in Demo through Browse connectors.
5. "Where do I find this?" under every credential field of the source flow, with schematic
   figures and our own Console crops, visible in the Demo on the enrichment sheet and on a Demo
   source's Configuration tab, and as text when the Help Center bundle is absent.
6. Seven tours that run in the seeded Demo in both themes and widths with axe 0 on every step.
7. The fork review is in the records; A1 to A5 fixed with tests; ideas in ROADMAP.
8. Every gate in 5.10 green; no new dependency; Demo at $0.

### 5.10 Gates (every part and the round)

`pytest -q` green with the count recorded (proxy and AWS variables unset, as CI runs); ruff
fatal clean (CI-pinned version) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`
and `scripts`; the PostgreSQL acceptance lane for SQL changes; the `verdict-stability` lane;
`npm run build` clean with the stamped entry recorded; `npm run test:strict` with zero stderr;
`npm run lint` 0 errors and 0 warnings; the design gates; `check:types` without drift;
`docs:check`; `scripts/check_docs.py`; `build_app_knowledge.py --check`; `check_version.py`;
`build_release_notes.py --check`; `build_hunt_usecases.py --check`; the new
`build_key_guides.py --check`; the selection corpus gate; the CI contract; the rollback lane
when storage or config changes; axe and the reduced-motion check on touched pages in both
themes; the smoothness measurement on touched pages.

### 5.11 Records

* **CHANGELOG** `[Unreleased]` entries per package, user facing first, then contracts.
* **What's new** `docs/releases/notes/0.2.2.json`: one update (`0.2.2.<date>-r21`) with
  highlights for runbook selection, Start runbook and trials, key guides, presets and marks,
  loading, the guided tour (with the new optional `tour` field, which `build_release_notes.py`
  learns), screenshots under `docs/assets/releases/0.2.2/` in both themes; generated Console
  notes, the backend's newest update id and `docs/releases/whats-new.md`.
* **Help Center:** `intelligence/runbooks.md` (methods, In trial in Start runbook) and a new
  runbook selection page; `analyst/case-manager.md`; `USAGE.md`; source pages for presets and
  the trademark notice; generated `sources/keys/*.md`; `sources/pull.md` (OpenSearch and Wazuh
  honesty) and `sources/http-syslog.md` (HEC address, example host); a new guided tours page
  linked from Get started; `development/ui-standard.md` (loading L1 to L12, fact grammar, guided
  tours); `development/design-system.md` (logo policy, marks, key-guide component, tour engine);
  Health (fail-open counts) and Troubleshooting (future-dated events, PostgreSQL drain);
  `docs/index.md` release section condensed (EXT D1); the 0.2 release page for 0.2.2.
* **Known limitations** under Version 0.2.2: Rules is the default and the live selection
  comparison is not built; Compare methods reads "not recorded" for older cases; HEC drop-in
  senders and the GitHub preset held; Suricata needs the value map; OpenSearch and Wazuh still
  not readable; Teams legacy mode kept; vendor screenshots and logos not shipped; tours not
  checked with screen readers in the sandbox if that remains true; anything the measurements
  still read over budget.
* **ROADMAP:** a Round 21 section: method E and the live `@runbook-selection` comparison; RBOVR
  phases 0 to 3 (E never); F2 trial version runs; narrow "AI assists the run"; HUC-17 per-host
  silence (B2); observed events in runbook AI prompts (B4); hardened built-in wording with
  version bumps and measurement (B7); AD identity content pack (B9); `event.code` globally;
  Dependabot PRs with their guard edits (C2); HEC alias path; preset wave 2 remainder and native
  pull connectors after OpenSearch and Wazuh; operator source icons; legal review of vendor
  screenshots.
* **AGENTS.md:** layout lines for new modules (`engine/runbook_select.py`,
  `engine/runbook_selection_eval/`, `api/runbook_selection_settings.py`, `connectors/presets.py`,
  `guides/`, the fail-open module, `scripts/build_key_guides.py`, `webui/src/soc/key-guides/**`,
  `webui/src/soc/tours/**`), the new config keys and misc keys, the cases mapping addition, the
  Round 21 summary bullet, the baseline figures and lane counts.
* **HANDOFF.md** (where we are, how to run, what is next) and **Journal.md** (start, every
  milestone, end; no local paths or credentials).
* **Research folder** `docs/research/2026-12-round21/`: the seven notes, this plan, every SPEC
  with its critique, as-built notes and measurement scripts.
* Console map and knowledge corpus regenerated last.

### 5.12 Risks for the round

| Risk | Mitigation |
|---|---|
| A selection method shifts verdicts and auto-closes | Rules default; `people_only` posture; golden Rules table; corpus gate; verdict-stability lane; D7 |
| Entry budget overrun | Ledger 5.5 with named fallbacks; bytes measured per package |
| Merge conflicts on shared files | Ownership table 5.3, fixed merge order, regenerate generated files |
| Presets name vendors and drift | Trademark notice; steps dated against vendor docs; held list |
| Envelope unwrap changes record counts | Dedup and uid ordinal tests (#4) |
| Tour anchors drift | Tours last; anchor contract test |
| Key guides illustrate wrong steps | Product fixes F1, F2, F3, F6, F8, F9 copy first; verified-on stamp |
| Fixes from the fork misapplied | A1 compiled for PostgreSQL and tested in its lane; A2 bound at poll start; A4 data stream aware |
| Records drift from behaviour | Lens 7 at every review and in INT |
