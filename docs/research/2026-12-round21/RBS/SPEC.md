# R21-RBS: runbook selection methods and the toggle

Package R21-RBS of Round 21. Specification for the builders. Written against the tree at
`dfbcd6bf` (`origin/Testing`, 0.2.1 re-dated), read only, from the research notes RBSEL and
RBOVR (section 9), the round plan (sections 2.1, 3, 5.2, 5.3, 5.6) and the code. Every file, function
and line named below was read in that tree; line numbers are as of `dfbcd6bf` and move once RBT
merges (RBS parts 2 and 3 rebase on RBT).

Revised after an independent critique (8 major and 28 minor items). Every item was checked
against the code; section 19 records how each was resolved.

The user's ask (item 1): "a better approach to select the runbook; research and develop 3 or 4
approaches, then add a toggle between them in the app."

---

## 0. Summary

* Four selection methods behind one toggle in **Settings, Integrations, Runbooks, Runbooks on
  cases, How a runbook is chosen**: **Rules** (today, unchanged, the default), **Weighted score**,
  **Similar description** and **AI picks from a shortlist**. Method ids on the wire: `rules`,
  `scored`, `similar`, `ai_shortlist`.
* One pure selector, `backend/app/engine/runbook_select.py`, used at every place a runbook is
  chosen: the investigator's guidance before the verdict, the attachment after it, the Start
  runbook picker's Best match, the match preview, the trial population and the two Compare views.
* Rules is byte-identical in choice: a golden table generated from the unchanged matcher pins
  every Rules pick, and the `verdict-stability` lane does not move.
* **Exact matches first** under every other method: when a runbook's Applies when matches in full
  (an exact match, the only kind of pick Rules ever lets guide), the method picks an exact match
  and it guides, so no method guides on fewer cases than Rules (RBS-D3, held by a property test
  over every `min_score`). Without an exact match a method guides the investigator only when its
  choice is confident and structurally consistent (a rule or a declared or source-reported
  technique agrees). An uncertain pick is attached for people only and guides nobody (D3).
* Selection facts that exist only before the verdict (detection rule names, techniques the
  source reported), the AI's recorded choice and the latest investigation's guidance are
  persisted on the case as `selection_facts`, stored and never indexed (D6). Cases created
  before this release read "not recorded". Each automatic attachment records whether its runbook
  is the one that guided the investigation (`guided_investigation`), and the case says so.
* Method D asks the model only in the pipeline, before the investigation, on close calls: one
  `Role.ROUTER` gateway call on the model the rule's routing resolves, on the new usage surface
  `runbook_selection`, with the case id, in the daily budget and in `Case.token_cost`, with its
  own PROMPT audit row (D5). Nothing else ever calls the model for selection: attachment, picker,
  previews, Compare, trials and replay run the deterministic code path.
* Changing the method ends every running runbook trial (D7) after a confirm that lists them (and
  counts the ones the viewer cannot open); each ended trial keeps its final reading and its
  starter gets one Inbox notice. The investigator log access comparison continues. The method
  cannot be changed while Demo Mode is on, because the real trials are never written while it is.
* Copy never claims a runbook leaves the verdict alone: a runbook that guides the agent can change
  what it concludes; a runbook never closes or escalates a case (RBS-D24).
* No new index, table, KV namespace or runtime dependency. One additive cases mapping property,
  one config block, one feature router (three routes), one usage surface, one audit action.
  Entry chunk: 0 B.

---

## 1. Scope, non-scope and the decisions followed

### 1.1 In scope

1. The selector contract and four methods (A to D), with recorded, bounded explanations.
2. Persisted selection facts on cases, and the cases mapping extension.
3. `RunbookSelectionConfig` under `Preferences.runbooks.selection`: repair on load, 422 on write.
4. Recording on the `runbook.selected` audit row, on each run's `attached_reason`, on the
   `run.attached` audit row and on the month ledger (`selection_method`, `alternatives`,
   `weights_version`), in the shape RBOVR section 9 asks for.
5. Rule name patterns in Applies when (`pattern:` entries) and non-blocking editor warnings for
   shared rules and unmarked copies of built-ins (RBSEL W4, W5; PLAN 2.1 item 7).
6. The trial interplay: population and eligibility through the selector, the method recorded
   on each trial, the end on a method change (D7) with its final reading and an Inbox notice,
   and RBT's running-trials reader.
7. Compare: per case and over the last 500 cases, at $0, with the honesty line for old cases.
8. Suggest a runbook rebuilt on the code shortlist (the 40-title cut removed, RBSEL W8).
9. The offline corpus gate, with a holdout written by an agent that has not seen the weights, an
   improvement gate, and the golden Rules table recomputed from frozen facts.
10. The Console: the Settings control with its confirm, the Compare methods sheet, "Why this
    runbook" per method (a short popover and a Details side sheet with factor bars), the method
    on the Response strip and Summary module, Best match by the method in force, the editor's
    match preview method and warnings, the Performance view's people-only count.
11. Demo behaviour with no real spend (simulated cost only), and the method locked while Demo Mode
    is on.

### 1.2 Not in scope

* Method E (what analysts used, precedent): deferred to ROADMAP (D2, RBOVR approach D).
* The live `@runbook-selection` comparison on the trial machinery: deferred (PLAN 2.1 item 5).
* Dense (embedding) similarity in method C: deferred; lexical only.
* Any override ledger, Replace runbook action, abandon reason codes or "Wrong runbook" learning
  (item 3 ships no code, D8). The "Wrong runbook? Start another runbook" link only opens the
  picker; nothing is recorded beyond what starting a runbook records today.
* "Ask the AI" from the case's Compare view (RBS-D16).
* Any change to `decide()`, `engine/risk.py`, `engine/signatures.py` or `engine/case_manager.py`.

### 1.3 Round decisions this package follows

| Round decision | How RBS honours it |
|---|---|
| D1 Rules stays the default | `runbooks.selection.mode` defaults to `rules` for new installs and upgrades; an absent block reads `rules` |
| D2 Four methods, E deferred | `rules`, `scored`, `similar`, `ai_shortlist` |
| D3 Uncertain picks are `people_only` and take the fallback's place | Posture rules 4.7; attachment rule 4.8 |
| D4 No Applies when stays manual | Runbooks with no criterion are never candidates in any method |
| D5 Method D call on surface `runbook_selection` with the case id | 4.6, 5.4 |
| D6 Persisted `selection_facts` | 5.6 |
| D7 Method change ends running runbook trials after a confirm | 5.8 |
| D8 Naming `selection_method`, `alternatives` | 5.2, 5.5 |
| D9 Picker defect fixed by RBT first | RBS part 2 rebases on RBT; Best match then follows the method |
| D10 Loading rules L1 to L12 | 8.9 |
| D20 Version 0.2.2 | Records say "0.2.2" only through REC; this spec writes no version string in code |

---

## 2. Research checked against the code, and corrections

Every load-bearing claim of RBSEL used here was re-checked in `dfbcd6bf`:

| Claim | Check | Result |
|---|---|---|
| One pure matcher, tiers 3/2/1/0, rank tier, priority, matched count, newest publish, id | `runbook_match.match` (568), `_rank_key` (559), `evaluate` (457) | Holds |
| Runs twice: guidance before the verdict, attachment after | `pipeline._select_runbook` (949) calling `investigator.select_investigator_runbook` (222); `runbook_runs.reevaluate_case` (1153) through `plan_attachment` (1130) | Holds |
| No built-in sets `applies_when.mitre`; 7 rule ids shared by two built-ins | Loaded the 12 built-ins | Holds: `postfix`, `roundcube_login`, `mail_auth` (Brute force 50, Phishing 45), `suricata_mail` (Phishing 45, Suspicious outbound 40), `impossible_travel`, `identity_signin` (Compromised account 84, Cloud identity 82), `suspicious_web_shell_execution` (Web 80, Scanning 75) |
| Suggest a runbook: `Role.CHAT`, surface `runbook`, pool sorted by title and cut at 40, one hour process memory | `suggest_runbook` (3305), `SUGGEST_MAX_CANDIDATES` (218), `_SUGGESTIONS` OrderedDict, `SUGGESTION_TTL_S` (220) | Holds |
| Demo hides the brittleness with an overlay of 48 rule values | `demo_runtime.overlay_demo_runbooks` (123), `demo_rule_runbooks` (108) | Holds |
| Default router model and cost of one D call | `Preferences().router_model` is `openai` `gpt-5.6-luna`, max tokens 600; `pricing.cost_for(model, 1800, 120)` = 0.000504 | Holds (about $0.0005) |
| Demo events carry techniques | Rendered one Demo storyline signal per source through the production parsers | Splunk HEC: top-level `mitre_technique_id` (list); Wazuh: `rule.mitre.id` (list); syslog: `mitre` (comma string); Entra: `_demo.mitre_technique_id`; QRadar: none. `RawEvent.rule_name` is filled on all five |
| Ledger row accepts extra fields | `stores/runbook_runs.py` `RunbookLedgerRow` (195), `extra="allow"` | Holds |
| `runbook.selected` row carries `runbook_selection` | `pipeline.py` 1617 to 1640; `RunbookGuidance.selection_payload` (199) | Holds |

Corrections to the notes (each becomes a decision in section 3):

1. **RBSEL's weights drop explicit operator routing.** Under RBSEL's table B (and C) a runbook
   that matches only on sources, severity or entity type (a Rules tier 1 match, which guides
   today) scores at most about 0.25 and would never be chosen. Switching the method would
   silently remove operator routing. Corrected by RBS-D3.
2. **RBSEL counts a shared tactic as structural agreement** (4.2 item 4) while also saying a
   tactic alone never clears the bar. With entity, source, severity and priority a tactic-only
   pick can reach 0.40. Corrected: a tactic is never structural (RBS-D4).
3. **`guide_on_confident_only` contradicts D3.** D3 makes the people-only posture unconditional;
   a switch that lets unconfident picks guide the agent is removed (RBS-D4).
4. **`margin` (0.0 to 0.5, default 0.15) has no defined meaning** and C's prototype used a ratio
   (runner-up below 0.6 of the top). Replaced by `similar_margin` with an exact definition.
5. **`weights_version` is not configuration.** It is a code constant stamped on records
   (RBS-D19).
6. **Replay "uses the selection recorded at capture".** Fixtures are captured before selection
   (`pipeline._capture_fixture` runs before `_select_runbook`) under a strict content hash; no
   selection exists to record. Corrected by RBS-D11.
7. **`POST /api/runbooks/selection/compare` collides with runbook ids**: `selection` is not a
   reserved runbook id (`models.RUNBOOK_RESERVED_IDS`, 5905). The route moves to
   `/api/runbook-selection/compare`, like `/api/runbook-trials` (RBS-D12).
8. **A new trial end reason breaks rollback.** `RunbookTrialEndReason` is a closed Literal (6317)
   and the store raises `RunbookTrialsUnavailable` on a document that does not validate
   (`stores/runbook_trials.py` 171), so `end_reason: "selection_changed"` would make that
   runbook's trial document unreadable in 0.2.1. Corrected by RBS-D9.
9. **A new field `rule_patterns` breaks rollback dangerously.** An older build ignores an unknown
   `AppliesWhen` key, so a runbook with `rule_patterns` plus `entity_types` would match every case
   of that entity type at tier 1 after a rollback. Corrected by RBS-D13.
10. **`runbooks.selection_changed`** does not fit the `runbook.*` action family; the action is
    `runbook.selection_changed`.
11. **Trial population under D "or the model chose it on a sampled case"** would need a model
    call per candidate case; the population is the code path only (RBS-D7).
12. **"Wrong runbook? ... Your choice is recorded with the case"** (mockup m2) claims an override
    ledger that is not built (D8). The link only opens the picker.

---

## 3. Decisions (RBS-D1 to RBS-D27)

| Id | Decision |
|---|---|
| RBS-D1 | Names: config `runbooks.selection.mode`; record field `selection_method` on ledger rows and audit `tool_input`, `method` inside the record; `alternatives` as `{id, tier}` (plus `score` in the record). Method labels: Rules, Weighted score, Similar description, AI picks from a shortlist. |
| RBS-D2 | Rules is the default and unchanged in choice. "Byte-identical" means the winner, version, tier, matched and missed criteria, tie flag and guidance status are equal to the golden table for every fixture. Records gain additive provenance fields under every method, Rules included. |
| RBS-D3 | **Exact matches first.** A runbook whose Applies when matches in full as `runbook_match.evaluate` judges it (tier 1 or higher, never the fallback) is an **exact match**; it is the only kind of pick Rules ever lets guide. Under B, C and D, when the gated pool holds any exact match the pick is an exact match and its posture is `guides_agent` whatever `min_score`, the BM25 floor or the AI's confidence says: B picks the best exact match by its score, C by its lead rule (else Rules' order), and D the exact match B and C agree on, else the AI's choice among the exact matches (B's on none, a failure or the code path). Only without an exact match do the graded stages apply (4.4). So no method guides on fewer cases than Rules, before or after the verdict; a property test holds it for every `min_score` from 0.20 to 0.90. |
| RBS-D4 | Structure: under B, C and D a pick guides the investigator only when it is an exact match, or its evidence includes rule identity (normalised or a `pattern:` entry) or a technique match (exact, parent or family) from an operator-declared or source-reported technique. A shared tactic and model-output techniques (`Case.mitre`) are never structural. There is no switch for this. |
| RBS-D5 | A `people_only` pick attaches only to a case with no run, as the fallback does, and counts as tier 0 for the stacking rule, so a later confident pick may still be added. A method change attaches nothing by itself; a later trigger (a status move, a tag change, a reopen) on an older case follows the stacking rule under the method in force, so only a confident pick of a higher tier can stack. |
| RBS-D6 | `Case.selection_facts` (rule names, source-reported techniques, the AI's recorded choice, the latest investigation's guidance), bounded, untrusted, stored and never indexed, left out where the mapping cannot be proven safe. Written by all four pipeline case builders (`_assemble_case`, `_fail_to_human_case`, `_register_candidate_locked`, `_close_by_analyst_policy`) from the cluster's member events; kept when a rebuild has no member events. The AI's choice is stamped by `_assemble_case` and `_fail_to_human_case`; the guidance by `_assemble_case`. Seeded Demo cases get facts from their storyline, or an empty recorded object. |
| RBS-D7 | Only the pipeline's pre-verdict selection may call the model. Attachment after the verdict, the picker, Compare, the match preview, trial population and the trial's own investigation, the mode comparison and replay run the code path only. After the verdict, a recorded AI choice is reused when that runbook is still on the code shortlist. |
| RBS-D8 | The D call: `Role.ROUTER`, the model `prefs.model_for_rule(Role.ROUTER, cluster.primary_rule())` resolves (the router's own per-rule routing, so a rule pinned to a self-hosted model keeps its data there), `max_tokens` clamped to 300 to 900 from that model's setting, surface `runbook_selection`, `case_id` set, budget-gated, timeout 20 s, one PROMPT audit row and the step detail "choosing a runbook". Its realised cost is added to the run's cost, so `Case.token_cost` includes it and the case usage view reconciles (router is a pipeline role). It runs before the case clock starts, so its 20 s sit outside `caps.timeout_seconds` (section 18). Never called when runbooks or investigator guidance are off, when the kill switch is engaged, or when the pipeline was built with `runbook_selection_model=False`. |
| RBS-D9 | A trial records `selection_method` at start (`None` means unknown: a document an older build rewrote). A method change ends every running runbook trial of the real store eagerly after the settings save: audited first, with the final reading stored as Stop trial stores it, and one Inbox notice to the starter. As a backstop, a trial whose recorded method is known and differs ends on read wherever it is read or sampled (no audit row, reading or notice, as `version_changed` today); a trial whose method is unknown never ends on read. Rollback-safe encoding: `end_reason: "stopped"`, `ended_by` the person who saved (null on a read-time end), `end_note` the sentence, and the additive `ended_because: "selection_changed"`. The `@investigator-logs` comparison continues; under a non-Rules method its separate investigation receives the live run's guidance pinned. |
| RBS-D10 | Trial eligibility under B, C and D: a version that names no rule id but names a technique becomes trialable when `use_source_techniques` is on, or when an enabled `rule_catalog` entry declares a technique the version names (operator-declared techniques are structural with source techniques off). Rules eligibility is unchanged. |
| RBS-D11 | Replay never calls the model for selection: the replay stack builds the pipeline with `runbook_selection_model=False`, so D runs its code path. The replay run's metadata records the method. |
| RBS-D12 | Settings Compare is `POST /api/runbook-selection/compare`; per case it is `GET /api/cases/{case_id}/runbooks/selection`; the confirm's count is `GET /api/runbook-selection/trials-affected`. All three in a new feature router `api/routes_runbook_selection.py`. |
| RBS-D13 | Rule name patterns are entries of `applies_when.rule_ids` that start with `pattern:`. An older build compares them as exact values that never match, so a runbook with a pattern fails its rule criterion there (the safe direction). |
| RBS-D14 | Editor warnings (shared rules, unmarked copy of a built-in) come back as `RunbookValidation.warnings`, never as issues: they never block a save or a publish. |
| RBS-D15 | Suggest a runbook keeps its call contract (`Role.CHAT`, surface `runbook`, prompt, one-hour memory). Its pool becomes the top 8 runbooks by the code ranking (B and C fused), filled up to 8 by title when fewer rank. |
| RBS-D16 | The case's "Other methods on this case" shows what each method would choose now at $0. For D on a close call it says the AI would be asked and points to Suggest a runbook; it never calls the model. |
| RBS-D17 | Demo: the seeded history keeps the Rules choices it was seeded with (no selection record is written on seeded runs, so their strip reads "Matched automatically" as today); seeded cases get `selection_facts` from their storylines (the per-event names of `demo_generator._STORY_RULE_NAMES`, as live extraction reads them) or an empty recorded object, so Compare has facts; Settings Compare in Demo compares the built-ins as they ship, without the Demo rule mapping, and says so; the per-case view uses the Demo catalogue the case was attached from. The method cannot be changed while Demo Mode is on (`409 runbook_selection_demo`): runbook settings are real settings, and the real trials a change would end are never written while Demo is on (`state.py` 798). The Demo follows the stored method live, and the seeded Demo trial records the method in force when it is seeded. |
| RBS-D18 | Audit: the `runbook.selected` row and the `run.attached` row carry the method and posture (and `run.attached` whether the runbook guided the investigation); the D call writes one PROMPT row; one new action `runbook.selection_changed`; trials ended by a method change write `runbook.trial_stopped` rows. |
| RBS-D19 | `SELECTION_WEIGHTS_VERSION = 1` is a code constant; a test pins a hash of the weights and constants table so any change needs a version bump. |
| RBS-D20 | Not built: method E, dense similarity, the live `@runbook-selection` comparison. |
| RBS-D21 | Selection work over many cases is bounded and off the event loop: Settings Compare, a match preview with a method other than Rules and a trial preview under a method other than Rules run in `asyncio.to_thread` under one process limiter of 2 at once (`429 runbook_compare_busy`, `429 runbook_preview_busy`); Settings Compare also has a 30 s per viewer cache keyed by the body. Rules previews keep today's path. |
| RBS-D22 | Under Rules the Response strip ("Matched automatically") and the Summary module do not change; Why this runbook gains the method line, the guidance line (RBS-D23) and a Details button. The Summary chip shows only when the run's method is not Rules or its posture is `people_only`; other methods' strips read "Chosen by {method}", and a people-only attachment "Attached for people only". |
| RBS-D23 | An automatic attachment records `guided_investigation` (whether its runbook is the one the latest investigation was given, from `Case.selection_facts.guidance`; null when not recorded) and `guided_by` (that runbook's id or null), as RBOVR section 9 item 5 asks. The attachment's posture is worded as an attachment ("Attached automatically", "Attached for people only"), and the case adds one guidance line, so a mismatch in either direction is visible. |
| RBS-D24 | One truthful sentence about guidance everywhere (Settings help, Why this runbook, Help Center): "A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy." No copy says choosing a runbook leaves the verdict alone (`config.py` 1618 says guidance can change the verdict the model returns). |
| RBS-D25 | The corpus has a benefit gate (G10) as well as harm gates, with thresholds fixed in this specification before any result is seen; `holdout.json` is written by a separate agent that receives only the scenario schema, the kinds, the anchors and the built-ins' published text, never sections 4.4 to 4.6, 5.1 or the RBSEL prototype. |
| RBS-D26 | A technique equal to one the runbook names outranks a parent match: `technique` 0.50 for an exact technique, 0.45 when the runbook names its parent (each times the origin multiplier). Under B, C and D the techniques in a runbook's header (top-level `mitre`) also choose the runbook; the editor and the Help Center say so. |
| RBS-D27 | `runbooks.selection: null` in a settings body means no change (the stored block is kept), unlike `runbooks.trial: null`, which reads the defaults: a reset of this block would be a method change that ends trials. |

---

## 4. The selection model

### 4.1 Facts

`CaseFacts` (`runbook_match.py` 79) is unchanged and still feeds Rules exactly as today. The new
`SelectionInput` wraps it with the facts the other methods use:

| Fact | Before the verdict (investigation) | After the verdict (attachment, picker, case Compare) | Persisted | Trust and use |
|---|---|---|---|---|
| Rule values | `case_facts_from_cluster` | `case_facts_from_case` | `Case.rule_ids`, `trigger_reason` (existing) | Untrusted; compared, never interpreted |
| Rule names | Member events (4.1.1) | `Case.selection_facts.rule_names` | New | Untrusted; words for C; fenced for D; never a prompt instruction |
| Operator rule descriptions | `Preferences.rule_catalog` entries (enabled) whose `name` equals a rule value: `description` | Same, read live | No (configuration) | Trusted operator text; words for C; trusted in D's fact sheet |
| Operator-declared techniques | Same entries: `mitre` held to the technique grammar | Same, read live | No | Trusted; origin `operator`, multiplier 1.0 |
| Source-reported techniques | Member events (4.1.1) | `Case.selection_facts.source_techniques` | New | Untrusted, grammar-held; origin `source`, multiplier 0.8; ignored when `use_source_techniques` is off |
| Model techniques | Pending | `Case.mitre` | Existing | Untrusted model output; origin `model`, multiplier 0.8; never structural |
| Entity kind, severity band, sources and types, event count | As Rules | As Rules | Existing | Gates and small factors |
| Verdict, status | Pending (always block) | Case | Existing | Gates only |
| Tags | Pending on a new case; stored tags on a re-investigation | Case | Existing | Gates only |
| AI choice | Asked here (D only) | `Case.selection_facts.ai_choice` | New | AI output; reused only while still shortlisted |
| Latest investigation's guidance | This run's own selection | `Case.selection_facts.guidance` | New | Code output; never a selection input; read only to record `guided_investigation` on an attachment (RBS-D23) |

`SelectionInput.basis` is `before_verdict` or `after_verdict`. `facts_recorded` is False for an
after-verdict input whose case has no `selection_facts`.

#### 4.1.1 Extraction from member events (`extract_selection_facts`)

Pure, in `runbook_select.py`. Reads at most the first 200 events of `cluster.member_events` in
their stored order.

* **Rule names.** For each event: `ev.rule_name`; when empty, the first non-empty string of the
  dotted paths `kibana.alert.rule.name`, `rule.name`, `rule.description` in `ev.source`
  (`utils.dotted_get`). Each value cleaned with `app.stored_text.single_line` and cut at 200
  characters; values equal (case-insensitively) to one of the case's rule values are dropped;
  kept case-insensitively unique, first seen first, at most 5.
* **Source-reported techniques.** For each event, the values at these paths (a path segment that
  meets a list maps over its elements; at most 50 leaves per path per event):
  `threat.technique.id`, `threat.technique.subtechnique.id`,
  `kibana.alert.rule.threat.technique.id`, `kibana.alert.rule.threat.technique.subtechnique.id`,
  `rule.mitre.id`, `mitre_technique_id`, `annotations.mitre_attack.mitre_technique_id`, `mitre`;
  and, only for events whose `source_id` is one of the Demo sources
  (`demo_sources.DEMO_SOURCE_SPECS[*].source_id`), `_demo.mitre_technique_id`. A string value is
  split on commas, semicolons and whitespace. Each item goes through `runbook_match.technique_id`;
  anything else is dropped. Unique, first seen first, at most 20.
* The paths are a module constant `SOURCE_TECHNIQUE_PATHS`; the as-built note lists any path the
  probe of the five Demo sources did not exercise (the Elastic and Splunk ES paths are taken from
  the vendors' schemas and are unverified against live data in the sandbox).

### 4.2 Candidates and hard gates (B, C, D)

* **Pool**: `catalog.matchable` (Published only; never a draft, a version in review, a trial
  version, a retired runbook, RBT's `manual` tuple or AI text), minus `always` runbooks (the
  fallback is handled apart) and minus runbooks with no criterion at all (D4).
* **Gates**: every criterion a runbook states other than `rule_ids` and `mitre` is checked with
  `runbook_match._check`. `missed` excludes the runbook. A pending `verdicts` or `statuses`
  excludes it. A pending `severity_at_least`, `any_tags` or `min_event_count` keeps it only when
  its evidence (4.4) includes rule identity, `applies_when` or a technique factor, the rule
  `evaluate` applies behind a rule match today.
* `rule_ids` and `mitre` become graded evidence, never gates, in B to D.
* **Exact matches**: the pool members for which `runbook_match.evaluate(facts, definition).matches`
  is true with tier 1 or higher (RBS-D3). The same evaluation Rules uses, on the same facts. Every
  Rules pick that guides is an exact match, and every exact match passes the gates above.
* **Exact matches first** (RBS-D3): under B, C and D, when any exact match exists the pick is an
  exact match with posture `guides_agent` (4.4, 4.5, 4.6). The graded stages apply only when the
  pool holds none.

### 4.3 Method A, Rules

Unchanged: `runbook_match.match(facts, catalog.matchable, fallback=...)`. The selector wraps the
`MatchResult` into a `Selection` (5.2). Posture: winner tier 1 to 3 `guides_agent`; tier 0
`fallback`; no winner `none`. `alternatives`: `result.candidates[1:4]` as `{id, tier}`.

**Rule name patterns (RBS-D13).** In `runbook_match._check` for `rule_ids`: an entry that starts
with `pattern:` (after `strip()`) is a glob; every other entry compares as today. The glob is the
text after the prefix: `*` matches any run of characters, `?` one character, comparison
case-insensitive (`casefold`), against the first 512 characters of each rule value, by the
iterative two-pointer wildcard algorithm (no regular expression; at most 512 x 200 steps). A
pattern hit is a rule hit (tier 3); the matched value reported is the rule value. It ranks
equally with an exact rule id: `_rank_key` is unchanged, so an author who wants an exact id to
win gives that runbook a higher priority (the Help Center says so). Validation in
`runbook_model._applies_when_issues`: after the prefix the pattern is 1 to 200 characters, holds
at most 3 `*`, and at least 4 characters that are letters or digits, and a runbook holds at most
20 `pattern:` entries; otherwise an `invalid` issue (copy in 9.6). Exported Markdown keeps the
entry as written.

* **Whole-catalogue bound.** At most 20 patterns per runbook times 212 runbooks times at most 5
  case rule values compared at 512 x 200 steps each; a test runs that worst case (20 patterns of
  the slowest shape on every one of 212 runbooks, 5 rule values of 512 characters) and asserts one
  Rules selection stays under 2 s on CI, and a realistic catalogue (2 patterns per runbook) under
  the per-case budget of section 11.
* **Legacy literal ids.** An `applies_when.rule_ids` entry stored before this release that starts
  with `pattern:` was a literal value and becomes a pattern on upgrade. Part 1 adds
  `runbook_select.scan_legacy_pattern_ids(entries)`, called once at startup from `state.py` on the
  Published catalogue the pipeline reads (a cached read), which logs one warning per runbook
  version holding such an entry ("Runbook %s version %s has a rule id starting with pattern:; it
  is read as a rule name pattern from this release"); nothing is rewritten. The golden table
  (section 14) holds no such entry, so Rules stays byte-identical on it.

### 4.4 Method B, Weighted score (`SELECTION_WEIGHTS_VERSION = 1`)

For each gated pool member, the score is the sum of these factors, each counted once:

| Factor (`name`) | Value | When |
|---|---:|---|
| `rule` | 0.60 | A case rule value equals one of the runbook's rule ids under `norm_rule` (casefold, runs of characters other than `a-z0-9` collapsed to `_`, leading and trailing `_` removed; empty results never match), or matches a `pattern:` entry |
| `applies_when` | 0.40 | The runbook is an exact match (4.2) |
| `technique` | 0.50 x origin multiplier when a case technique equals a runbook technique; 0.45 x origin multiplier when the runbook names its parent (`runbook_match.technique_matches` without equality) | Runbook techniques are `applies_when.mitre` plus the top-level `mitre` (RBS-D26: header techniques choose the runbook under B, C and D) |
| `technique_family` | 0.35 x origin multiplier | No `technique` hit, and a case technique shares the base id (`T1078` and `T1078.004`, `T1078.003` and `T1078.004`) |
| `tactic` | 0.15 x origin multiplier | No technique hit, and a case technique and a runbook technique share a tactic in the bundled ATT&CK corpus (`engine/mitre.technique(...)["tactics"]`) |
| `entity_type` | 0.08 | The runbook states `entity_types` and the case kind is among them |
| `source` | 0.08 | The runbook states `sources` and one matched |
| `severity` | 0.04 | The runbook states `severity_at_least` and it is met |
| `priority` | priority / 2,000 | Always (0 to 0.05) |

* Origin multipliers: `operator` 1.0, `source` 0.8 (only when `use_source_techniques`), `model`
  0.8 (after the verdict only). Only the best technique factor counts (the highest value over
  every case technique and origin); a runbook listing 40 techniques gains nothing over one
  listing 2.
* **Rounding.** Each factor's weight and the total are rounded to 4 decimals half up with
  `round4(x) = utils.round_half_up(x * 10_000) / 10_000` (the score is the rounded sum of the
  rounded weights, rounded again); the Console's Explain builder computes
  `Math.floor(x * 10000 + 0.5) / 10000` on the same doubles, and the explain contract's
  `selection` entry holds both sides to the same vectors (section 6, part 2).
* **Selection in three stages** (RBS-D3). Stage 1: when the gated pool holds exact matches, the
  candidates are the exact matches. Stage 2, only without an exact match: the candidates whose
  score is at least `min_score` and whose evidence is structural. Stage 3, only when stage 2 is
  empty: the candidates whose score is at least `min_score / 2` with an evidence factor. The pick
  is the first candidate of the first non-empty stage; with every stage empty, the fallback (or
  none). This is why a high-scoring candidate that could not guide (below the bar, or held up by a
  tactic or a model technique) never displaces one that would.
* **Ranking within a stage**: score descending; candidates within 0.01 of each other rank by
  priority descending, then id ascending, and a tie at the top that the id decided sets `tie`.
  `ranked` lists stage 1's candidates, then stage 2's, then stage 3's, each in that order (stages
  after the first non-empty one are listed for the record only); `runner_up` and `alternatives`
  are the next entries of that list.
* **Evidence factors**: `rule`, `applies_when`, `technique`, `technique_family`, `tactic`.
  **Structural** (RBS-D4): `rule`, `applies_when`, or a `technique` or `technique_family` factor
  of origin `operator` or `source`.
* Tier: 3 when `rule` counted; 2 when a technique factor counted; otherwise 1 (an exact tier 1
  match keeps Rules' tier: 1 or 2).
* The winner's posture is in 4.7.

Worked example (RBSEL's prototype case: seeded Demo CASE-000041, rule `LP-ES-RISK-1002`, entity
ip, plain built-ins without the overlay, source techniques T1110 and T1021.001): no exact match
(the rule is not in any built-in), so stage 2: Brute force and password spray scores technique
0.40 (T1110 exact, 0.50 x 0.8 from the source) + entity type ip 0.08 + priority 0.025 = 0.505;
structural (source technique) and at least 0.40, so it is the pick and guides; tier 2.

Second example (a shared rule): a case with rule `identity_signin`, entity user and the
source-reported T1078.004 is an exact match for both Compromised account (priority 84) and Cloud
identity and keys (priority 82). Rules picks Compromised account by priority. Under B, stage 1
ranks them: Cloud identity and keys 0.60 + 0.40 + 0.40 (T1078.004 exact) + 0.041 = 1.441;
Compromised account 0.60 + 0.40 + 0.36 (parent T1078) + 0.042 = 1.402; B picks Cloud identity
and keys, and both picks guide.

### 4.5 Method C, Similar description (lexical, `SELECTION_WEIGHTS_VERSION = 1`)

* **Runbook document** (trusted, Published text): title twice, summary, Use when, every
  `retrieval_queries` entry, the ATT&CK names of its techniques (`applies_when.mitre` and
  top-level `mitre`, from the bundled corpus), and its rule ids split into words (for a `pattern:`
  entry, its literal words). At most 2,000 tokens.
* **Case query** (a whitelist only): the rule values split into words (at most 5 values), the
  rule names, the operator descriptions, and the ATT&CK names of the operator, source and (after
  the verdict) model techniques. Never message text, URLs, file names, user agents, command lines
  or any other event field. At most 64 tokens after deduplication, first seen first.
* **Tokens**: casefold, `[a-z0-9]+` runs, drop stop words and tokens shorter than 3 characters,
  strip a trailing `s` from tokens longer than 4 characters. Stop words (fixed): a, an, the, of,
  to, on, in, for, and, or, with, by, from, is, are, be, any, one, our, we, us, it, its, this,
  that, as, at.
* **Score**: BM25 with k1 = 1.2 and b = 0.75 over the whole pool (IDF and average length over
  every pool member, gated or not, so a score does not depend on which gates passed). Exactly:
  `score(q, d) = sum over distinct query tokens t present in d of
  idf(t) * tf(t, d) * (k1 + 1) / (tf(t, d) + k1 * (1 - b + b * |d| / avgdl))`, with
  `idf(t) = ln(1 + (N - n(t) + 0.5) / (n(t) + 0.5))` (never negative), `N` the pool size, `n(t)`
  the number of pool documents holding `t`, query term frequency 1 (a token repeated in the query
  counts once), `|d|` the document's token count after stop words and the 2,000 cap, and `avgdl`
  the mean of `|d|` over the pool. This is the variant the RBSEL prototype used to calibrate the
  2.5 floor (`RBSEL-prototype/prototype.py`, `bm25`). Scores are rounded with `round4`.
* **Exact matches first** (RBS-D3): when exact matches exist, C ranks only them. With one exact
  match, it is the pick. With two or more, the top by score is the pick when its score is at least
  `similar_min_score` and the second exact match scores at most `(1 - similar_margin) x top`;
  otherwise the pick is the exact match Rules ranks first. Either way the pick is an exact match.
* **Otherwise**, C ranks every gated pool member by score.
* **Confident** (no exact matches): top score at least `similar_min_score`, and the runner-up at
  most `(1 - similar_margin) x top`.
* Shared terms: the query tokens present in the winner's document, ordered by their BM25
  contribution, at most 8 (each at most 40 characters). `rule_names_used`: the rule names that
  contributed at least one shared term, at most 2.
* Tier: 3 when the winner has B's `rule` factor, 2 when it has a technique factor, else 1 (an
  exact match keeps Rules' tier).
* The per-runbook document tokens are cached by `functools.lru_cache(maxsize=1024)` on a pure
  module function whose arguments are hashable and carry everything the tokens depend on:
  `(id, version, origin, published_at, title, summary, use_when, retrieval_queries as a tuple,
  applies_when.rule_ids as a tuple, the techniques as a tuple)` (the Demo overlay changes rule ids
  without changing the version). `lru_cache` is safe to call from the Compare and preview threads
  and the loop thread at once (it guards its own structure; a race only computes a value twice),
  and the function returns an immutable tuple. BM25 statistics are computed per call from the
  cached documents.

### 4.6 Method D, AI picks from a shortlist (`SELECTION_WEIGHTS_VERSION = 1`)

1. Compute B and C (each with its own rules, 4.4 and 4.5) over the same gated pool.
2. **With exact matches** (RBS-D3). B's pick and C's pick are both exact matches.
   * When they name the same runbook (always so with one exact match), that is the **code pick**:
     posture `guides_agent`, `decided_by` `scored`, `ai.outcome` `not_needed`. No model call
     (with `ai_close_calls_only` off, step 6 applies instead when there are two or more exact
     matches).
   * When they differ, it is a close call between exact matches. The **shortlist** is B's pick,
     then C's pick, then the other exact matches in Reciprocal Rank Fusion order (k = 60) of B's
     and C's rankings of them, ties by id, cut at `ai_shortlist_size` (at least 2, so both picks
     are always on it). Step 6 decides, with one change:
     every choice among the shortlist guides (`guides_agent` whatever the AI's confidence, since
     Rules would have guided with an exact match), and an answer of none, a failure, a reused
     choice that is no longer shortlisted, or the code path picks B's exact match with posture
     `guides_agent` (`decided_by` `scored`; `ai.outcome` `none`, the failure code, or
     `not_asked` with `needs_model` true).
3. **Without exact matches**, the **code pick** is B's winner when B's posture is
   `guides_agent`; else C's winner when C's posture is `guides_agent`; but when both are
   `guides_agent` with different winners there is no code pick (a disagreement is a close call).
   With a code pick and `ai_close_calls_only` on: choose it. `decided_by` is `scored` or
   `similar`, `ai.outcome` `not_needed`. No model call.
4. **Shortlist** (without exact matches): Reciprocal Rank Fusion (k = 60) of B's list (members with
   score at least `min_score / 2` and an evidence factor) and C's list (members with score at least
   `0.6 x similar_min_score`), the top `ai_shortlist_size`, ties by id. The fallback is never on
   the shortlist.
5. Empty shortlist: the fallback (or none). One entry: that runbook, posture `people_only` (unless
   it is the code pick, decided in step 3).
6. Two or more entries:
   * **After the verdict** (attachment, picker, case Compare): when `selection_facts.ai_choice`
     names a runbook on the current shortlist (or names none), reuse it: `ai.outcome` `reused`,
     posture from its recorded confidence (4.7). Otherwise the code path below.
   * **In the pipeline before the verdict, with the model allowed (RBS-D7, D8)**: one gateway
     call (4.6.1). The answer's `choice` is a shortlist id, or `none`.
   * **Code path (model not allowed)**: the shortlist's first entry, posture `people_only`,
     `ai.outcome` `not_asked`, `needs_model` true.
7. **Failure** of the call (`budget`, `timeout`, `provider`, `invalid` id, `parse`): B's result
   with B's posture when B has a pick (guides or people only); else Rules' result with Rules'
   posture. `decided_by` names the method used; `fallback_reason` the code.
8. With `ai_close_calls_only` off, step 3's shortcut is skipped: the model is asked whenever the
   shortlist has two or more entries, and a code pick, when there is one, is on the shortlist.

#### 4.6.1 The call

* `agents/prompts.py`: `RUNBOOK_SELECT_SYSTEM_MARKER = "[agentic-soc runbook-select v1]"` and
  `build_runbook_select_messages(*, shortlist, fact_sheet)`.
* System text: "{marker}\nYou choose the runbook that best fits a security case from a shortlist.
  The shortlisted runbooks (id, title, summary, when to use, techniques) are the operator's
  published library. The case facts are given inside an UNTRUSTED fence. {_INJECTION_NOTE}\nPick
  the one runbook that fits the case best, or none when nothing fits. Respond with ONLY a JSON
  object: {"choice": "<one shortlisted id, or none>", "confidence": "high" | "medium" | "low",
  "reason": "<one plain sentence, at most 280 characters>"}. Never invent an id; never use one
  that is not on the shortlist."
* User text: `## Shortlisted runbooks (published library)` then a JSON list of
  `{id (64), title (200), summary (400), use_when (300), techniques: ["T1110 Brute Force", ...]
  (at most 10)}` through `_runbook_text`; then `## The case (untrusted data)` then
  `fence_block(fact_sheet, source="runbook_selection_facts")`; then "Choose one runbook as JSON."
* Fact sheet (aggregates and names only, #7): rule values (at most 5, 200 characters each), rule
  names (at most 5), techniques `[{id, name, origin}]` (at most 20), entity kind, source types,
  severity band, event count. No raw event, no message text.
* Gateway: `gateway.complete(Role.ROUTER, messages, model_cfg, surface="runbook_selection",
  case_id=case_id, usage_receipt=receipt)` where `model_cfg` is
  `prefs.model_for_rule(Role.ROUTER, cluster.primary_rule())` (the router's own resolution,
  `agents/router.py` 53: a rule's `model_override`, then `rule_model_override`, then the router
  default) copied with `max_tokens = min(max(cfg.max_tokens, 300), 900)` (the floor and ceiling
  `runbook_runs._ai_call` uses for the same JSON shape, `runbook_runs.py` 225 and 3002); wrapped in
  `asyncio.wait_for(..., timeout=20)`.
* Before the call the pipeline emits `self._emit_step(case_id, "router", status="running",
  detail="choosing a runbook")` (the router phase the registry already shows; no new step id).
* After an answered call (not a refusal or a failure that raised before the ledger row), one
  `ActionType.PROMPT` audit row on the run's audit: actor `runbook_selector`, surface
  `runbook_selection`, `case_id`, `model`, `outcome` `success`, `actor_type` `agent`,
  `result_summary` "runbook selection model call tokens={n} cost={x:.6f}" (withheld for viewers
  without `cost:view` by `api/cost_text.py`, which already covers `prompt` rows), `tool_input
  {shortlist: [ids], choice, confidence}`. The case trace reads it like every other PROMPT row.
* Parse with `utils.extract_json`. `choice` must be `none` or a shortlist id (else `invalid`);
  `confidence` outside the three words reads `low`; `reason` through `runbook_runs._plain(..., 280)`
  with newlines replaced by spaces. Unparseable answer: `parse`.
* The receipt's realised cost is added to the pipeline run's `cost` (RBS-D8); its tokens and model
  go on the record (`ai.tokens`, `ai.model`), never its cost.
* The pipeline stamps `Case.selection_facts.ai_choice` from the answer (`runbook_id` null for
  `none`), with the shortlist ids and the time, in `_assemble_case` and, when the run then fails
  to a person, in `_fail_to_human_case`, so an answer already paid for is reused after the verdict.

### 4.7 Posture

| Method | `guides_agent` | `people_only` | `fallback` | `none` |
|---|---|---|---|---|
| Rules | Winner tier 1 to 3 | Never | Winner tier 0 | No winner |
| Weighted score | The pick is from stage 1 (an exact match) or stage 2 (score at least `min_score` and structural) | The pick is from stage 3 (score at least `min_score / 2` with an evidence factor) | No stage holds a candidate, fallback on | Otherwise, fallback off |
| Similar description | The pick is an exact match; or confident (4.5) and structural (B's definition, for that runbook) | Top score at least `similar_min_score`, not `guides_agent` | Otherwise, fallback on | Otherwise |
| AI picks from a shortlist | Any pick when exact matches exist (4.6 step 2); a code pick; or the AI's choice with `high` or `medium` confidence that is structural | Without exact matches: the AI's `low` choice, a non-structural choice, a one-entry shortlist, a code path close call (`needs_model`) | The AI answered none (no exact matches), or an empty shortlist, fallback on | Otherwise |

The fallback posture applies to the `always` runbook as today (it never guides). A failure in D
takes the posture of the method it fell back to.

**On an attachment** (basis `after_verdict`) the posture says how the runbook was attached, not
whether it guided the investigation: the investigation was guided by the before-verdict
selection, recorded on the `runbook.selected` row and in `Case.selection_facts.guidance`. The
attachment record therefore also carries `guided_investigation` and `guided_by` (RBS-D23), and the
Console words the posture as an attachment (9.3). A runbook with a `verdicts` criterion, for
example, is excluded before the verdict and can be an exact match after it: it is "Attached
automatically" and the case says "The investigation was not given a runbook." or names the one it
was given.

### 4.8 Tier, stacking and attachment

* `tier` keeps today's meaning (3 rule, 2 technique, 1 other, 0 fallback); for B to D it is the
  evidence tier of 4.4 and 4.5.
* `plan_attachment` (part 2) keeps today's rules for `guides_agent` and `fallback` picks. A
  `people_only` pick attaches only when the case has no run (RBS-D5). `_existing_tier(run)`
  returns 0 for a run whose `attached_reason.selection.posture` is `people_only`.
* **After a method change** nothing attaches by itself. A later trigger on an older case (a status
  move, a tag change, a reopen or escalation, `reevaluate_case`) plans under the method in force,
  so a pick of a higher tier than every run already there may stack, as today; a `people_only`
  pick never stacks (it attaches only to a case with no run), so anything stacked is a confident
  pick. Tested.
* **Guidance overlap** (RBS-D23): `_reevaluate` sets, on the attachment's `SelectionRecord`,
  `guided_investigation = (guidance.runbook_id == pick.id)` and `guided_by = guidance.runbook_id`
  from `case.selection_facts.guidance`; both stay null when the case has no recorded guidance (a
  case created before this release, a candidate, a declared-benign close).
* `attached_by` stays within its 0.2.1 values: `rule` for an automatic `guides_agent` or
  `people_only` pick, `fallback` for tier 0. It now means "attached automatically by the method in
  `attached_reason.selection`". Counters that read `attached_by` split people-only attachments out
  where they show them: the Performance view adds `attached_people_only` (the `rule` runs whose
  posture is `people_only`), and the month ledger carries `selection_posture` (5.5).

### 4.9 Where selection runs

| Moment | Entry point | Facts | Method | Model |
|---|---|---|---|---|
| Investigator guidance | `pipeline._select_runbook` | Cluster, before the verdict | In force | D only, close calls, RBS-D8 conditions |
| Attachment | `runbook_runs._reevaluate` through `plan_attachment` | Case, after the verdict | In force | Never; reuses the recorded AI choice; records `guided_investigation` |
| Start runbook Best match | `candidates_for_case` | Case, after | In force | Never |
| Suggest a runbook | `suggest_runbook` | Case, after | Shortlist ranking (B and C) | Its own click call (unchanged contract) |
| Match preview | `runbook_catalog.match_preview` | Stored cases, after | Body `method`, default in force; off the event loop unless Rules (RBS-D21) | Never |
| Trial population, sampling | `runbook_trial.population_match`, `runbook_trial_shadow._candidates` | Cluster snapshot, before | The method in force (a trial whose recorded method differs has ended, D7) | Never |
| Trial preview | `runbook_trial.trial_preview` | Stored cases, before (`selection_facts`) | In force; off the event loop unless Rules (RBS-D21) | Never |
| Trial and mode comparison investigations | Shadow `InvestigationPipeline` | Cluster, before | As live | Never (`runbook_selection_model=False`) |
| Replay | Replay stack pipeline | Cluster, before | Cell prefs | Never (RBS-D11) |
| Case Compare | `GET /api/cases/{case_id}/runbooks/selection` | Case, after | All four | Never |
| Settings Compare | `POST /api/runbook-selection/compare` | Stored cases, before | All four | Never |
| Demo seeding | `plan_demo_runbook_runs`, `demo_investigator_guidance` | Seeded cases | Rules (RBS-D17) | Never |

---

## 5. Contracts

### 5.1 Configuration: `Preferences.runbooks.selection`

`config.py`, new class beside `RunbookTrialConfig` (1464), and a field on `RunbookConfig` (1609):
`selection: RunbookSelectionConfig = Field(default_factory=lambda: RunbookSelectionConfig())`;
add `"selection"` to `_RUNBOOK_CURRENT_ONLY_KEYS`.

| Key | Type | Default | Bounds | Meaning |
|---|---|---|---|---|
| `mode` | `Literal["rules", "scored", "similar", "ai_shortlist"]` | `rules` | | The method |
| `min_score` | float | 0.40 | 0.20 to 0.90 | B's bar for a confident graded pick; half of it is the people-only floor |
| `similar_min_score` | float | 2.5 | 1.0 to 10.0 | C's floor |
| `similar_margin` | float | 0.40 | 0.05 to 0.70 | C: the runner-up must score at most `(1 - margin)` of the top |
| `ai_close_calls_only` | bool | true | | D: ask only when code is not confident |
| `ai_shortlist_size` | int | 3 | 2 to 5 | D's shortlist |
| `use_source_techniques` | bool | true | | B to D read source-reported techniques |

* `_BOUNDS` and `_SWITCHES` class variables as in `RunbookTrialConfig`; exported as
  `RUNBOOK_SELECTION_BOUNDS`.
* **Repair on load** (`model_validator(mode="before")`), never rejecting: a non-mapping block reads
  the defaults (with a warning unless it is None); an unknown `mode` reads `rules` with the warning
  "Preferences.runbooks.selection.mode=%r is not a selection method; repaired to 'rules'";
  numbers clamped into bounds (`ai_shortlist_size` truncated to an integer), a non-number takes its
  default; switches through `_remember_repair_bool`.
* **422 on write**: `api/runbook_selection_settings.py` `reject_out_of_range_runbook_selection(block)`,
  called by `routes._reject_out_of_range_runbooks` (2345) when `body["runbooks"]` holds
  `"selection"`, placed beside the `trial` check and before that function's early return for a
  body without `investigator_guidance_max_chars`. It reads the request body, never the merged
  document. A `null` block passes (RBS-D27). Details (exact):
  * `Invalid settings: runbooks.selection must be an object` (any other value that is not a mapping)
  * `Invalid settings: runbooks.selection.mode must be rules, scored, similar or ai_shortlist (received {raw!r})`
  * `Invalid settings: runbooks.selection.min_score must be a number from 0.2 to 0.9 (received {raw!r})`
  * `Invalid settings: runbooks.selection.similar_min_score must be a number from 1 to 10 (received {raw!r})`
  * `Invalid settings: runbooks.selection.similar_margin must be a number from 0.05 to 0.7 (received {raw!r})`
  * `Invalid settings: runbooks.selection.ai_shortlist_size must be a whole number from 2 to 5 (received {raw!r})`
  * `Invalid settings: runbooks.selection.{name} must be true or false (received {raw!r})`
* **`null` means no change** (RBS-D27): `keep_selection_when_null(body, merged, current)` in the
  same module, called by `PUT /api/settings`'s `_apply` right after the merge beside
  `keep_mode_version` (`routes.py` 2728), puts `current.runbooks.selection` back into `merged`
  when the body's `runbooks.selection` is `None`. (`runbooks.trial: null` reads the defaults; a
  reset here would be a method change that ends trials.)
* **Demo guard**: `guard_selection_mode_in_demo(state, current, validated)` in the same module,
  called by `_apply` beside `_guard_hunting_settings_change` (`routes.py` 2739), answers `409 runbook_selection_demo`
  "Change how runbooks are chosen after you leave Demo mode." when Demo Mode is on and
  `validated.runbooks.selection.mode` differs from `current`'s. Every other `selection` key saves
  in Demo as other runbook settings do (they end no trial).
* The same module holds `after_settings_saved(state, request, before, after)` (5.8), called by
  `PUT /api/settings` after `_note_review_zone_move` (`routes.py` 2785).
* **Every writer of the mode ends trials.** The Advanced schema editor never shows the `runbooks`
  section (`webui/src/soc/pages/settings/advanced-schema.tsx` lists it in `CURATED_SECTIONS`),
  but a settings import that goes through `PUT /api/settings` or a direct API call changes the
  mode without the Console's confirm; `after_settings_saved` ends the trials either way (audited).
  The Help Center page and the API reference say so: "Saving a different selection method ends
  every running runbook trial."
* Settings export, factory reset and the rollback lane need no code: the block is part of the
  settings document. An older build ignores the key and drops it on its next settings save
  (the method then reads `rules` again after rolling forward); recorded in known limitations.

### 5.2 Models (`backend/app/models.py`, additive)

```python
SelectionMethod = Literal["rules", "scored", "similar", "ai_shortlist"]
SelectionPosture = Literal["guides_agent", "people_only", "fallback", "none"]
SelectionBasis = Literal["before_verdict", "after_verdict"]
SelectionFactorName = Literal["rule", "applies_when", "technique", "technique_family", "tactic",
                              "entity_type", "source", "severity", "priority"]
TechniqueOrigin = Literal["operator", "source", "model", "runbook"]
SelectionAiOutcome = Literal["not_needed", "answered", "none", "not_asked", "reused",
                             "budget", "timeout", "provider", "invalid", "parse"]
SELECTION_RULE_NAMES_MAX = 5
SELECTION_RULE_NAME_MAX_CHARS = 200
SELECTION_TECHNIQUES_MAX = 20
SELECTION_SHORTLIST_MAX = 5
SELECTION_ALTERNATIVES_MAX = 3
SELECTION_SHARED_TERMS_MAX = 8
SELECTION_REASON_MAX_CHARS = 280

class SelectionFactor(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: SelectionFactorName
    weight: float                        # the contribution added, 4 decimals
    value: str | None = None             # "T1110", "ip", "type:wazuh", the rule value; at most 256 chars
    origin: TechniqueOrigin | None = None

class SelectionAlternative(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    tier: int = Field(ge=0, le=3)
    score: float | None = None           # None under Rules

class SelectionAi(BaseModel):
    model_config = ConfigDict(extra="ignore")
    asked: bool = False
    outcome: SelectionAiOutcome
    shortlist: list[str] = Field(default_factory=list)     # at most 5 ids
    choice: str | None = None
    confidence: Literal["high", "medium", "low"] | None = None
    reason: str | None = None            # AI text, plain, at most 280 chars
    model: str | None = None
    tokens: int | None = None

class SelectionRecord(BaseModel):
    """What a selection did and why (stored in runbook.selected and attached_reason).
    Bounded; every string is untrusted case data or AI text and is rendered as text."""
    model_config = ConfigDict(extra="ignore")
    method: SelectionMethod
    posture: SelectionPosture
    basis: SelectionBasis
    weights_version: int | None = None   # None under Rules
    score: float | None = None
    bar: float | None = None             # min_score or similar_min_score in force
    runner_up: str | None = None
    runner_up_score: float | None = None
    exact_matches: int = 0
    factors: list[SelectionFactor] = Field(default_factory=list)   # at most 10
    shared_terms: list[str] = Field(default_factory=list)          # at most 8 x 40 chars
    rule_names_used: list[str] = Field(default_factory=list)       # at most 2
    ai: SelectionAi | None = None
    decided_by: SelectionMethod | None = None                      # D only
    fallback_reason: SelectionAiOutcome | None = None              # D failures only
    alternatives: list[SelectionAlternative] = Field(default_factory=list)  # at most 3
    facts_recorded: bool = True
    # Attachment records only (basis after_verdict, RBS-D23); None when not recorded.
    guided_investigation: bool | None = None
    guided_by: str | None = None         # the runbook id the latest investigation was given

class RecordedGuidance(BaseModel):
    """The latest investigation's guidance, stamped by _assemble_case (RBS-D23)."""
    model_config = ConfigDict(extra="ignore")
    runbook_id: str | None = None        # None: the investigator was not given a runbook
    version: int | None = None
    method: SelectionMethod = "rules"
    posture: SelectionPosture = "none"
    at: str = ""

class RecordedAiChoice(BaseModel):
    model_config = ConfigDict(extra="ignore")
    runbook_id: str | None = None        # None: the AI answered none
    version: int | None = None
    confidence: Literal["high", "medium", "low"] | None = None
    shortlist: list[str] = Field(default_factory=list)   # at most 5
    asked_at: str = ""
    weights_version: int = 1

class CaseSelectionFacts(BaseModel):
    """Selection facts that exist only before the verdict (D6). Untrusted, bounded,
    repaired on load (clipped, invalid techniques dropped), never rejected."""
    model_config = ConfigDict(extra="ignore")
    version: int = 1
    recorded_at: str = ""
    rule_names: list[str] = Field(default_factory=list)
    source_techniques: list[str] = Field(default_factory=list)
    ai_choice: RecordedAiChoice | None = None
    guidance: RecordedGuidance | None = None
```

* `Case.selection_facts: CaseSelectionFacts | None = None` (after `analyst_policy`). Never read by
  `decide()` (the name stays out of `case_manager.py`, as the spine guard requires).
* `RunbookCandidate.selection: SelectionRecord | None = None` (part 2).
* `RunbookValidation.warnings: list[RunbookIssue] = Field(default_factory=list)` (part 1).
* `MatchPreviewBody(RunbookSourceBody)` with `method: SelectionMethod | None = None`, used only by
  `POST /api/runbooks/match-preview` (part 2); `RunbookSourceBody` itself stays as it is, so
  create, validate and import keep refusing an unknown `method` key (`extra="forbid"`).
  `MatchPreview.method: SelectionMethod = "rules"` and `MatchPreview.close_calls: int = 0`
  (part 2).
* `RunbookTrialMeta` and `RunbookTrialMetaView`: `selection_method: SelectionMethod | None = None`
  (`None` reads "unknown": an older build rewrote the document and dropped the field, and such a
  trial never ends on read for the method, RBS-D9) and `ended_because:
  Literal["selection_changed"] | None = None` (part 2). `extra="ignore"` already. Every trial this
  release starts sets the method.
* `RunbookPerformance.attached_people_only: int = 0` (part 2).
* `CaseSelectionComparison`, `SelectionComparison`, `SelectionTrialsAffected` and their parts
  (5.3).
* Sync `webui/src/lib/types-runbooks.ts` and regenerate `api-types.gen.ts` (`check:types`).

`engine/runbook_select.py` internal (dataclasses, not wire): `SelectionInput` (4.1),
`Selection {method, winner: MatchableRunbook | None, explanation: MatchExplanation | None,
posture, tier, tied: int, record: SelectionRecord, ranked: tuple[RankedPick, ...] (top 5),
shortlist: tuple[MatchableRunbook, ...], needs_model: bool}`, and `SelectionContext {config:
RunbookSelectionConfig, fallback: bool, method: SelectionMethod | None}`. Public functions:
`extract_selection_facts`, `selection_input_from_cluster`, `selection_input_from_case`
(`pre_verdict: bool`), `select(inputs, catalog, ctx) -> Selection` (pure, code path),
`async ask_model(selection, inputs, *, gateway, prefs, case_id) -> tuple[Selection, float]`,
`describe_selection(selection) -> str`, `norm_rule`, `glob_match`. For B to D the
`MatchExplanation` lists, in `matched`, the Applies when criteria that matched (a rule value hit
under normalisation or a pattern is reported under `rule_ids`; a technique only for an exact or
parent hit) and, in `missed`, the pending ones, so older clients read a valid explanation.

### 5.3 Routes

All new routes live in `backend/app/api/routes_runbook_selection.py` (auto-discovered, one more
feature router), except the match preview (`routes_runbooks.py`, existing route, new body field).

| Method and path | Grants | Behaviour | Errors |
|---|---|---|---|
| `GET /api/cases/{case_id}/runbooks/selection` | `runbooks:read`, `cases:read` | `CaseSelectionComparison`: each method's pick now, after-verdict facts, the active stack's catalogue (the Demo catalogue in Demo). Read only, not audited. | `404 case_not_found` "Case not found."; `409 runbook_state` "Runbooks are turned off in Settings."; `503 runbook_store_unavailable` (via `runbook_runs.map_store_error`) |
| `POST /api/runbook-selection/compare` | `runbooks:read`, `cases:read`; the estimate's dollars need `cost:view` | `SelectionComparison` over `runbook_catalog.recent_cases(days=30, limit=500)` minus open and closed Event activity (`events_routing.is_event_activity`, `closed_as_event_activity`, as `trial_preview` leaves them out), before-verdict facts, all four methods, off the event loop (`asyncio.to_thread`) under the shared limiter (RBS-D21). Read only, not audited. | `409 runbook_scope_unsupported` "Comparing methods is hidden while row-level data scope is on." (`routes_runbooks._object_scoped`); `409 runbook_state`; `422` with a settings detail (5.1) for a bad `settings` draft; `429 runbook_compare_busy` "Comparing methods is busy. Try again in a moment."; `503 runbook_store_unavailable` |
| `GET /api/runbook-selection/trials-affected` | `settings:read`; titles also need `runbooks:read` | `SelectionTrialsAffected`: the running runbook trials of the real store a method change would end (the `@investigator-logs` comparison never counts): `total`, and `trials` (runbook id, title, version) for those the viewer may open (`runbooks:read` and `runbook_trial.trial_routes_visible`), `hidden = total - len(trials)`. One `runbook_trials_running()` read and the cached library snapshot. Read only, not audited. While Demo Mode is on it answers `demo: true` and empty lists (the method cannot change then). | `503 runbook_store_unavailable` (the Console then shows the unreadable sentence) |
| `POST /api/runbooks/match-preview` (existing) | unchanged | Body `MatchPreviewBody` with `method` (default the method in force); D previews its code path and counts `close_calls`; a method other than Rules runs off the event loop under the shared limiter (RBS-D21) | unchanged, plus `429 runbook_preview_busy` "The match preview is busy. Try again in a moment." |
| `GET /api/runbooks/{id}/trial/preview` (existing) | unchanged | Under a method other than Rules, `trial_preview` runs off the event loop under the shared limiter | unchanged, plus `429 runbook_preview_busy` |
| `POST /api/runbooks/validate` (existing) | unchanged | Adds `warnings` (RBS-D14) computed against the active library view; a library read failure gives no warnings, never an error | unchanged |
| `GET /api/cases/{case_id}/runbooks/candidates` (existing) | unchanged | Best match by the method in force; each specific entry carries `selection` | unchanged |

Response models:

```python
class MethodPick(BaseModel):
    method: SelectionMethod
    runbook_id: str | None = None
    title: str = ""
    version: int | None = None
    posture: SelectionPosture
    needs_ai: bool = False                 # D close call the AI would be asked about
    record: SelectionRecord

class CaseSelectionComparison(BaseModel):
    case_id: str
    in_force: SelectionMethod
    basis: SelectionBasis = "after_verdict"
    facts_recorded: bool
    picks: list[MethodPick]                # four, in the order rules, scored, similar, ai_shortlist
    note: str | None = None                # the honesty line when facts_recorded is false

class SelectionCompareBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    settings: dict[str, Any] | None = None   # an unsaved runbooks.selection draft, checked as 5.1

class SelectionMethodSummary(BaseModel):
    method: SelectionMethod
    guides: int = 0
    people_only: int = 0
    fallback_or_none: int = 0
    same_as_in_force: int = 0
    close_calls: int | None = None         # D only
    estimated_cost_usd: float | None = None  # D only, cost:view only
    estimate_simulated: bool = False       # Demo

class SelectionDifference(BaseModel):
    case_id: str
    case_number: str = ""
    title: str = ""
    rule: str = ""                         # the case's primary rule value (untrusted, text)
    picks: dict[str, MethodPickBrief]      # keyed by method

class MethodPickBrief(BaseModel):
    runbook_id: str | None = None
    title: str = ""
    posture: SelectionPosture
    needs_ai: bool = False

class SelectionComparison(BaseModel):
    considered: int = 0
    window_label: str = ""
    in_force: SelectionMethod
    basis: SelectionBasis = "before_verdict"
    methods: list[SelectionMethodSummary] = Field(default_factory=list)
    differences: list[SelectionDifference] = Field(default_factory=list)   # at most 50, newest first
    truncated: bool = False
    facts_missing: int = 0
    note: str | None = None                # the Demo note and the honesty line

class SelectionTrialRef(BaseModel):
    runbook_id: str
    title: str = ""
    version: int

class SelectionTrialsAffected(BaseModel):
    total: int = 0
    trials: list[SelectionTrialRef] = Field(default_factory=list)   # at most 50
    hidden: int = 0
    demo: bool = False
```

* `in_force` is the draft's `mode` when a draft is given, else the stored mode.
* D's estimate: the sum over close calls of `cost_for(model, 1,800, 120)` where `model` is
  `prefs.model_for_rule(Role.ROUTER, <the case's primary rule>)` for that case (the model the D
  call would use), through `runbook_runs._estimate_cost` (synthetic in Demo, `estimate_simulated`
  true). The estimate keeps 120 output tokens, the expected answer length, whatever the
  `max_tokens` ceiling.
* RBS-D21 limits on the Settings Compare, the non-Rules match preview and the non-Rules trial
  preview: one module-level `asyncio.Semaphore(2)` in `engine/runbook_select.py`
  (`selection_work_slot()`), tried without waiting; a busy slot answers the route's 429. The case
  route needs none (one case).
* **Per-case budget** (section 11): B, C and D's code path together at most 4 ms per case at the
  95th percentile on a 212-runbook catalogue with the document cache warm; Rules as today.
* `differences` lists cases where the four picks do not all name the same runbook.

### 5.4 Audit and usage

| Row | When | Shape |
|---|---|---|
| `runbook.selected` (existing, actor `runbook_selector`) | Every investigation | `tool_input` gains `selection_method`; `tool_input.runbook_selection` (when a runbook was named) gains `selection` (the `SelectionRecord`); for a run where nothing was named, `tool_input.selection` carries the record. `result_summary` unchanged (its `key=value` tokens are parsed). |
| `run.attached` (existing) | Every attachment | `tool_input` gains `selection_method`, `posture`, `guided_investigation` and `guided_by` for automatic attachments |
| PROMPT (existing action type, actor `runbook_selector`) | Each answered D call | As 4.6.1: surface `runbook_selection`, model, `result_summary` "runbook selection model call tokens={n} cost={x}" (withheld without `cost:view`), `tool_input {shortlist, choice, confidence}` |
| `runbook.selection_changed` (new, category `config`, label "Runbook selection method changed") | After a settings save that changed `mode` | Strict follow-up row (`record_strict`) to `control` audit, actor the person, `actor_type` human, target `setting` / `runbooks.selection` / "How a runbook is chosen", `tool_input {from, to, trials_ended: [trial ids]}`, `result_summary` "Runbook selection changed from {old} to {new}." The `settings.updated` row before the save (existing) carries the field change. |
| `runbook.trial_stopped` (existing action) | Each trial ended eagerly by a method change | `audited_write` before the store end, sink `control` (the real store; the change cannot happen in Demo): actor the person, `tool_input {runbook_id, trial_id, version, ended_because: "selection_changed", from, to, trial: <trial_evidence>}` (the reading and counts, as Stop trial records them), `result_summary` "Stopped the trial of version {n} because the runbook selection method changed." |

* Both catalogues gain `runbook.selection_changed`: `backend/app/audit/event_categories.json`
  and `webui/src/soc/components/audit/events.ts` (their parity test stays green).
* Usage surface constant `RUNBOOK_SELECTION_LEDGER_SURFACE = "runbook_selection"` in
  `constants.py`. Not budget exempt. The Cost page humanises it as "Runbook selection" with no
  code change; the case usage view counts it under `pipeline` (role router).
* The D call writes its PROMPT row (4.6.1) so the case trace explains its ledger row; the
  `runbook.selected` row written right after it also records that the AI was asked, its outcome,
  model and tokens, never its cost.
* Inbox: one notice per trial ended eagerly by a method change, to its starter (5.8). No audit
  row, as the other trial notices.

### 5.5 Ledger and run documents

* `runbook_runs._ledger_row` (881) reads `run.attached_reason.get("selection")` and writes
  `selection_method`, `selection_posture`, `alternatives` (`[{id, tier}]`, at most 3, no rule
  values), `weights_version` and `guided_investigation`; null and empty for runs a person
  started. `RunbookLedgerRow`
  (`stores/runbook_runs.py` 195) gains these as optional fields (it allows extra fields already, so
  0.2.1 reads them).
* `attached_reason` for an automatic run: `{**explanation.model_dump(mode="json"), "selection":
  record.model_dump(mode="json")}`. `isMatchExplanation` (Console) still holds.

### 5.6 Storage

* **Case field**: `selection_facts` (5.2). No KV namespace, no index, no table, no SQL change
  (SQLite and PostgreSQL store the case document as JSON).
* **Elasticsearch**: `es/indices.py` `CASES_MAPPING` gains `"selection_facts": {"type": "object",
  "enabled": False}` (stored, never indexed: rule names are source-controlled and the cases index
  date-detects). `extend_cases_mapping` adds it to existing templates and indices through
  `missing_properties`, the rule of 0.2.0 and later: a property that exists is never changed. A new
  `_SELECTION_FACTS_STORABLE` record and `cases_selection_facts_storable(es)` follow the
  `evidence.queries` rule exactly (storable on `added`, `present` or `kept` unless `selection_facts`
  itself is kept another way). `stores/cases.py` `_storable_document` (162) leaves the field out
  when not storable and logs once: "Runbook selection facts are left out of stored cases: the cases
  index mapping could not be extended to hold them safely". Mirror the property in
  `deploy/mappings/tlsoc-agent-cases.template.json`. AGENTS.md's bootstrap exception paragraph
  gains the property (REC).
* **Writers** (part 1): all four pipeline case builders, `pipeline._assemble_case` (2552,
  `Case` at 2604), `_fail_to_human_case` (2835, `Case` at 2853), `_register_candidate_locked`
  (2341, `Case` at 2405) and `_close_by_analyst_policy` (2076, `Case` at 2237), set
  `selection_facts` from `extract_selection_facts(cluster member events)` with
  `recorded_at = iso_now()` when the cluster has member events, else keep
  `existing.selection_facts`. A builder never drops the stored `ai_choice` or `guidance` it does not
  write. `_assemble_case` also writes `guidance` (`RecordedGuidance` from this run's
  `RunbookGuidance`: the runbook id and version when the investigator was given it, else null,
  with the run's method and posture; part 1 writes it under Rules) and the run's `ai_choice`
  (part 3); `_fail_to_human_case` takes the run's `ai_choice` too (part 3), so a paid answer
  survives a failed run.
* **Rollback**: an older build ignores `selection_facts` (`Case` has no `extra="forbid"`) and drops
  it on its next save of that case; trial documents keep `end_reason` within the 0.2.1 Literal;
  `attached_by` keeps its 0.2.1 values; ledger rows already allow extra fields.

### 5.7 Realtime

No new frame. Ending trials calls `routes_runbook_trials.invalidate_trial_views()` and
`_note_changed(state)` as Stop trial does.

### 5.8 Trials and the method (D7, RBS-D9, RBS-D10)

* **Start trial and Move back to trial** set `selection_method` from `execution_prefs` on the
  `RunbookTrialMeta` they create (`routes_runbook_trials.py`).
  `demo_runbook_trial.demo_trial_meta(*, seed, now, content_hash, selection_method)` gains the
  named parameter; the Demo seeding passes the Demo prefs' method at seed time (the method cannot
  change while Demo Mode is on, so the seeded trial is never ended by it).
* **Population**: `runbook_trial.population_match(facts, catalog, *, runbook_id, version, fallback,
  selection: SelectionContext | None = None, inputs: SelectionInput | None = None)`. With no
  context or `rules`, today's code. Otherwise `runbook_select.select` (code path): in the
  population when the winner is the trial version, posture `guides_agent`, tier at least 1.
  Under D a close call without exact matches is never in the population (documented
  approximation); with exact matches, D's code path picks B's exact match (4.6 step 2).
* **Preview**: `trial_preview` builds `selection_input_from_case(case, prefs, pre_verdict=True)`
  for non-Rules methods (source techniques and rule names from `selection_facts`; tags, verdict,
  status, model techniques pending) and passes the context; under a non-Rules method the route
  runs it off the event loop under the shared limiter (RBS-D21).
* **Eligibility**: `pre_verdict_blocker(defn, *, method="rules", use_source_techniques=True,
  operator_techniques=frozenset())`. Rules: unchanged. Other methods: `fallback`, `no_criteria`
  and `after_verdict` as today; `never_matches_before_verdict` when the version names no rule id
  and either names no technique (in `applies_when.mitre` or the top-level `mitre`), or
  `use_source_techniques` is off and no technique it names is in `operator_techniques` (every
  technique an enabled `Preferences.rule_catalog` entry declares, held to the grammar; a runbook
  technique matches one when equal or its parent, as `technique_matches`). The two messages for
  non-Rules methods are in 9.7. `trial_eligibility` and `return_eligibility` pass the method, the
  switch and the operator techniques from prefs.
* **Sampling**: `runbook_trial_shadow._candidates` (993) reads the live prefs' method; a runbook
  trial whose known `selection_method` differs ends on read (below) and is skipped; otherwise the
  population uses the selector with the snapshot's prefs and the cluster's `SelectionInput`.
* **Ending on read**: `runbook_trial.end_on_read(..., selection_method: str | None = None)`:
  after the version and hash checks (which keep precedence), a runbook-subject trial whose stored
  `selection_method` is not `None` and differs from `selection_method` returns `ended(trial,
  reason="stopped", by=None, at=at, note=sentence)` with `ended_because="selection_changed"`. A
  stored `None` (unknown, RBS-D9) never ends here. Called with the active prefs' method by
  `routes_runbook_trials._self_heal` (154) and `trial_summaries` (190), by the shadow sampler, and
  by RBT's reader (below). No audit row, reading or notice for a read-time end (as
  `version_changed`); it is the backstop for an eager end that failed.
* **RBT's running-trials reader** (`engine/runbook_trial_running.py`, new in RBT, RBT-D6): part 2
  edits it after RBT merges. `ended_on_read(meta, doc, *, selection_method=None)` passes the
  method to `end_on_read`; `read_running_trials`, `running_trials` and `running_trial_for` read
  the method in force once per call from `state.execution_prefs.runbooks.selection.mode` and pass
  it, so the Start runbook picker, the attach paths and the library's trial chips never list a
  trial a method change ended, even when the eager end failed. RBT's tests stay green.
* **Eager end** (`after_settings_saved`): when `before.runbooks.selection.mode` differs from
  `after`'s (it never does in Demo Mode, 5.1), for every `state.real_runbook_trials.
  runbook_trials_running()` trial of subject `runbook` whose `selection_method` is not the new
  method (an unknown method included: a person confirmed that running trials end): compute
  `trial_evidence(state, meta)` (a failure records what it can, as Stop trial does), build the
  ended copy with `last_reading`, `last_paired` and `reading_at` as `stop_trial` does
  (`routes_runbook_trials.py` 1403 to 1407), end it by `audited_write` (5.4) to the `control`
  audit, then `invalidate_trial_views()` and `_note_changed(state)`, and send the starter one
  Inbox notice through `runbook_trial_shadow.notify_selection_changed(env, trial, old=, new=)`
  (new, beside `notify_mode_changed`, the same recipient check, `env` from
  `state.real_trial_shadows.env`; copy in 9.9). Then the `runbook.selection_changed` row. A store,
  audit or notice failure is logged and leaves that trial to the read-time end; the settings save
  is already done and answered.
* **`@investigator-logs`**: never ended by the method. `TrialSnapshot.incumbent` (built in
  `pipeline._trial_snapshot`, 1042) gains `selection_method` and `posture`; when the live run's
  method is not `rules`, `TrialStack` builds its pipeline with `runbook_selection_pin` (the
  incumbent entry resolved as today by `investigator_mode_trial.resolve_incumbent`, with the live
  run's guidance status, method and posture), and `_select_runbook` builds the guidance from the
  pin without running the selector (rendering the text for `matched` within the guidance limit;
  the record carries the live run's method and posture and no factors), so both arms get the same
  guidance. Under Rules the single-entry catalogue path stays as it is.
* **Shadow pipelines** (runbook trials and the comparison) are built with
  `runbook_selection_model=False`.
* **Console**: the trial view shows the method when it is not Rules (9.7); the confirm dialog of
  8.2 lists trials from `GET /api/runbook-selection/trials-affected`.
* **Settings knobs other than the mode** (bar, margin, shortlist size, the two switches) end no
  trial: the trial's population follows the values in force (known limitation).

### 5.9 Replay (RBS-D11)

`engine/replay/stack.py` builds its pipeline with `runbook_selection_model=False`.
`engine/replay/job.py` run metadata `"runbooks"` gains `"selection": {"method": <mode of the cell
prefs>, "model_calls": false}`. The limitations text (`replay/text.py`) is unchanged.

### 5.10 Demo at no real spend (RBS-D17)

* `engine/demo_runbook_selection.py` (new): `demo_selection_facts(case) -> CaseSelectionFacts`
  maps a seeded case's rule values to its storyline (`demo_generator.NATIVE_RULE_TO_STORY` and
  `demo_<story>`) and returns the storyline's per-event rule names, the first five of
  `demo_generator._STORY_RULE_NAMES[story]` (what `extract_selection_facts` reads from live Demo
  events' `rule.name`), minus any equal to the case's rule values (so a QRadar case, whose rule
  value is already a name, keeps the others), and the storyline's `techniques` as source
  techniques (none for QRadar, whose events carry none). A seeded case with no storyline (the
  noisy-scanner tune cases, `LP-ES-RISK-0099` and other routine rules) gets an empty recorded
  object (`recorded_at` set, empty lists), never `None`, so Compare's honesty line counts only
  cases created before this release. `stamp_demo_selection_facts(cases)` sets it on cases that
  have none. Called in `state.py` right before `seed_demo_runbook_guidance` (4440), guarded like
  it. A test checks the stamped names against `extract_selection_facts` over freshly rendered
  storyline events for each Demo source that carries rule names.
* Seeded runs and seeded guidance stay Rules (`plan_attachment` without a context is Rules) and
  write no selection record, so a seeded run's strip reads "Matched automatically" as today.
* New live Demo cases follow the method in force (runbook settings are real settings and the Demo
  follows them live, `demo_runtime._demo_prefs` 631).
* D in Demo: `demo_runbook_select_answer(messages)` in `runbook_runs.py` parses the shortlist ids
  from the trusted list (like `_suggest_candidate_ids`) and answers
  `{"choice": <first id>, "confidence": "medium", "reason": DEMO_SELECTION_REASON}`, or
  `{"choice": "none", "confidence": "low", "reason": ""}` with no ids.
  `llm/providers.py` routes the new marker: `_routed_system_prompt` (1464) lists it (no Demo
  pacing) and `_demo_runbook_answer` (1512) returns this answer, with the fixed fallback
  `_DEMO_RUNBOOK_SELECT_FALLBACK` on an error. No provider or network call and no real spend: the
  Demo gateway ledgers the row with its simulated cost (`llm/gateway.py` `_demo_synthetic_cost`,
  379), shown as simulated on Cost.
* Suggest a runbook in Demo: the first entry of the code shortlist (RBS-D15), reason
  `DEMO_SUGGESTION_REASON` (new text, 9.9).
* Settings Compare in Demo uses the bundled built-ins without the overlay plus the Demo view's
  published operator runbooks, and sets `note` (9.4).
* **Changing the method in Demo** is refused (5.1, RBS-D17): the cards are disabled with the
  sentence of 9.1, and the Demo follows the method stored outside Demo. The fields other than the
  mode stay editable.
* What the user sees in the seeded Demo: Settings shows the stored method (Rules by default)
  selected, four cards disabled with the Demo sentence; Compare shows the plain-library contrast
  (the as-built records the figures; the prototype read Rules 1 specific of 80, Weighted score
  about 16, Similar description about 70); a seeded case's Response strip reads "Matched
  automatically"; Why this runbook opens with the Rules criteria, and Details shows Other methods
  with each method's pick and its factor bars or shared words; the editor's match preview shows
  each method. With Weighted score stored before Demo was turned on, a new Demo incident's case
  reads "Chosen by Weighted score" with factor bars in Details; under AI picks a close call reads
  "Chosen by the AI from a shortlist" with the Demo reason and a simulated row on Cost.

---

## 6. Files, ownership and merge position

Merge positions follow PLAN 5.4: part 1 in wave 1 (after FIX and RBT), parts 2 to 4 in wave 2
(after SRC part 2, KGD part 2, UIG1 and UIG2; before TOUR part 1). Parts 2 and 3 rebase on RBT's
merged `runbook_runs.py`; RBT's tests stay green. Part 4 rebases on UIL and RBT.

| Part | Owns (edits) | Reads only |
|---|---|---|
| 1 | New: `engine/runbook_select.py` (A, facts, contract, `scan_legacy_pattern_ids`), `engine/runbook_selection_eval/` (`__init__.py`, `corpus.py`, `gate.py`; `holdout.json` written by the separate holdout agent, 13.1), `engine/demo_runbook_selection.py`, `api/runbook_selection_settings.py` (422 checks, `keep_selection_when_null`, the Demo guard), `tests/fixtures/runbook_selection/rules_golden.json`. Edits: `config.py` (block after FIX's), `models.py` (5.2 part 1 classes, `Case.selection_facts`, `RunbookValidation.warnings`), `constants.py`, `engine/runbook_match.py` (patterns), `engine/runbook_model.py` (pattern validation), `engine/runbook_catalog.py` (validation warnings), `api/routes_runbooks.py` (validate), `api/routes.py` (named calls in `_reject_out_of_range_runbooks` and `_apply`), `agents/investigator.py` (record, `people_only` status, `guidance_from_selection`), `agents/pipeline.py` (selection input, recording, the four builders, `guidance`), `es/indices.py`, `stores/cases.py`, `state.py` (Demo stamp hook, legacy pattern scan at startup), `deploy/mappings/tlsoc-agent-cases.template.json` | `runbook_runs.py`, everything RBT owns |
| 2 | `engine/runbook_select.py` (B, C, D code path, `selection_work_slot`), `engine/runbook_runs.py` (`plan_attachment`, `_reevaluate`, `_attach` tool input, `_existing_tier`, `_ledger_row`, `candidates_for_case`), `stores/runbook_runs.py`, `engine/runbook_trial.py`, `engine/runbook_trial_shadow.py` (sampling, `notify_selection_changed`), `engine/runbook_trial_running.py` (RBT's reader, after RBT merges: the method passed into `end_on_read`), `api/routes_runbook_trials.py` (after RBT: `_self_heal`, `trial_summaries`, the trial preview off the loop), `engine/demo_runbook_trial.py` (after RBT: the `demo_trial_meta` parameter), `engine/runbook_catalog.py` (`match_preview`), `api/routes_runbooks.py` (`MatchPreviewBody`, the preview off the loop), new `api/routes_runbook_selection.py`, `api/routes.py` (post-save call), `api/runbook_selection_settings.py` (`after_settings_saved`), `engine/case_rationale.py` (projection), `engine/runbook_performance.py` (`attached_people_only`), `audit/event_categories.json`, `webui/src/soc/components/audit/events.ts`, `webui/src/lib/explain/explain.contract.json` (the `selection` entry only) and `backend/tests/test_explain_contract.py` (its backend assertion), `models.py` (part 2 classes) | |
| 3 | `engine/runbook_select.py` (`ask_model`), `agents/prompts.py`, `llm/providers.py`, `engine/runbook_runs.py` (`suggest_runbook`, Demo answers), `agents/pipeline.py` (the call, the PROMPT row, the step detail, cost, `ai_choice` in `_assemble_case` and `_fail_to_human_case`, `runbook_selection_model`, `runbook_selection_pin`), `engine/runbook_trial_shadow.py` (`TrialStack`), `engine/investigator_mode_trial.py` (incumbent fields), `engine/replay/stack.py`, `engine/replay/job.py` | |
| 4 | New: `webui/src/soc/runbooks/selection/**` (including `SelectionDetailsSheet.tsx`), `webui/src/lib/explain/selection.ts` (the builder for part 2's contract entry). Edits: `pages/settings/runbooks.tsx`, `pages/settings/settings-sections-meta.ts` (anchor), `runbooks/run/WhyAttached.tsx`, `runbooks/run/model.ts` (`attachedLine`), `runbooks/run/StartRunbookDialog.tsx`, `pages/casedetail/summary/ResponseModule.tsx`, `pages/casedetail/InvestigationInputs.tsx`, `runbooks/editor/MatchPanel.tsx`, `runbooks/editor/AppliesWhenEditor.tsx`, `runbooks/editor/RunbookEditor.tsx` (warnings list), `runbooks/trial/**` (method line), `runbooks/performance/**` (people-only count), `lib/api-runbooks.ts`, `lib/types-runbooks.ts`, `__tests__/bundle-first-paint.test.ts` (one case), Help Center pages (15) | |

**Rows for PLAN 5.3** (the files RBS edits that another package also owns, or that the table did
not list): `backend/app/state.py` (RBS part 1; other packages only after it); `backend/app/engine/
runbook_trial_running.py` (RBT, then RBS part 2); `backend/app/engine/demo_runbook_trial.py` (RBT,
then RBS part 2); `backend/app/api/routes_runbook_trials.py` (RBT, then RBS part 2);
`backend/app/api/routes_runbooks.py` (RBT if it edits it, then RBS parts 1 and 2);
`backend/app/engine/runbook_performance.py` (RBS part 2); `webui/src/lib/explain/
explain.contract.json` and `backend/tests/test_explain_contract.py` (RBS part 2, additive entry);
`webui/src/soc/__tests__/bundle-first-paint.test.ts` (UIL, KGD part 2, then RBS part 4, then TOUR
part 2; additive cases). The orchestrator adds them; RBS hands them over in STEP-1.md.

Shared-file rules (PLAN 5.3): additive classes only in `models.py` and `config.py`; named
functions only in `routes.py`; regenerate generated files after each merge; nobody hand-merges
`api-types.gen.ts`, the console map or the knowledge corpus.

---

## 7. The non-negotiables

| # | How RBS keeps it | Test that holds it |
|---|---|---|
| 1 | Selection reads facts the pipeline already holds (member events, stored cases); no new log read, no new client | `test_round21_selection_contract.py::test_selection_reads_no_log_source` (the selector and compare run with a log client that raises on any call) |
| 2 | Every selection is on the `runbook.selected` row; every D call on a PROMPT row; every automatic attachment on `run.attached`; a method change on `settings.updated` and `runbook.selection_changed`; each trial ended eagerly on `runbook.trial_stopped`, written before the store end | `test_round21_selection_attach.py::test_attachment_row_carries_method_and_posture`; `test_round21_selection_trials.py::test_method_change_ends_trials_audit_first`; `test_round21_selection_ai.py::test_prompt_row_written` |
| 3 | Selection never reads or writes status, disposition or the decision; `decide()`, `risk.py`, `signatures.py`, `case_manager.py` untouched. **The guidance to verdict path**: the selected runbook's rendering is TRUSTED guidance that can change the verdict the model returns (as today, and the copy says so, RBS-D24); therefore only `guides_agent` picks (exact matches, or confident and structural) reach the investigator, the fallback and `people_only` picks never do, Rules is the default, and the verdict pressure test bounds the shift on its own fixtures, where the methods do change the guidance | `test_round21_selection_contract.py::test_case_manager_untouched` (SHA-256 pins of `engine/case_manager.py`, `engine/risk.py` and `engine/signatures.py`, the pattern of `tests/test_logs_non_negotiables.py`, plus an import check that `engine/runbook_select.py` imports none of them); `test_runbook_selection_verdict_pressure.py::test_each_method_moves_the_verdict_mix_less_than_the_gate` and `::test_guidance_changes_on_enough_fixtures`; `test_round21_selection_scored.py::test_people_only_never_reaches_the_prompt`, `::test_guided_superset_of_rules` |
| 4 | Attachments stay idempotent per case and runbook; `people_only` never stacks a second checklist; a method change attaches nothing by itself, and a later trigger stacks only a confident pick of a higher tier | `test_round21_selection_attach.py::test_people_only_takes_the_fallback_place`, `::test_reevaluate_is_idempotent_under_every_method`, `::test_method_change_then_trigger_follows_stacking_rule` |
| 5 | No chat change | n/a |
| 6 | The D call goes through the one gateway on `runbook_selection`, on the model the rule's routing resolves, with the case id, budget-gated, its cost in `token_cost`, its PROMPT row written; Suggest stays one gateway call | `test_round21_selection_ai.py::test_one_gateway_call_on_close_call_with_case_id`, `::test_d_call_honours_rule_model_override`, `::test_budget_block_falls_back_without_a_call`, `::test_cost_reconciles_with_case_usage`, `::test_prompt_row_written` |
| 7 | D's fact sheet holds names and counts only; no raw event reaches the model | `test_round21_selection_ai.py::test_fact_sheet_has_no_raw_event_fields` |
| 8 | No enrichment call | n/a |
| 9 | Only Published runbooks are ever candidates; rule names, source techniques and the AI reason are untrusted: compared, grammar-held, fenced (`runbook_selection_facts`) or shown as text; the AI's answer is an enum validated against the shortlist; log-derived words can at worst make a `people_only` attachment, never guidance without a rule or technique agreeing; the source-technique steering risk is bounded by the 0.8 multiplier and `use_source_techniques`; a rule pinned to a self-hosted model keeps the D call there | `test_round21_selection_contract.py::test_unpublished_and_manual_never_candidates`; `test_round21_selection_ai.py::test_injection_cannot_choose_off_shortlist`, `::test_d_call_honours_rule_model_override`; `test_runbook_selection_gate.py::test_gate_holdout` (G1, G9) |
| 10 | Rules default; the other methods opt in; their switches default to the safe value | `test_round21_selection_contract.py::test_defaults_and_repair` |
| 11 | Corpus gate, golden table and the existing suites | the gate tests |
| 12 | Read-only consumer; additive mapping property, no index, table, KV namespace or dependency | `test_round21_selection_contract.py::test_cases_mapping_extension_adds_selection_facts_only` |

---

## 8. The Console (part 4)

### 8.1 Settings, How a runbook is chosen

`pages/settings/runbooks.tsx`, group **Runbooks on cases** (`id="runbooks-cases"`), a new first row
`SettingRow variant="block"` with anchor id `runbooks-selection`, rendered by the lazy
`soc/runbooks/selection/SelectionCards.tsx` (`React.lazy` inside the Settings chunk).

* The group caption becomes the method sentence of 9.1 for the stored mode.
* A Radix `RadioGroup` labelled "How a runbook is chosen" holding four cards in a two-column grid
  (one column below 640px). Each card: the method name, a "Default" badge on Rules, the one-line
  description and its chips (9.1), all as text.
* Under the cards, one line for every mode: "Every method chooses among Published runbooks
  only. A choice that is not confident is attached for people only and never guides the agent."
  and the guidance sentence of RBS-D24.
* Conditional fields (the existing `NumPref` and `SettingRow` primitives), disabled with the
  section when runbooks are off:
  * Weighted score and AI picks: "Least score to guide the agent" (`min_score`, 0.20 to 0.90,
    step 0.05).
  * Similar description and AI picks: "Least similarity" (`similar_min_score`, 1 to 10, step
    0.5) and "Lead over the next runbook" (`similar_margin` shown as a percentage, 5 to 70, step
    5).
  * AI picks: switch "Ask the AI only on close calls"; select "Runbooks on the shortlist" (2 to 5).
  * Every mode but Rules: switch "Use techniques the source reports".
* Row "Compare methods" with a "Compare" button that opens the sheet (8.3) with the current,
  possibly unsaved, values as the draft. The button is wrapped in `Can` for `runbooks:read` and
  `cases:read`; without them it is disabled and its hint reads "Comparing needs permission to read
  runbooks and cases." (a Vitest case holds it).
* Demo: `DemoNotice` under the cards with the Demo sentence of 9.1; the radio cards are disabled
  (the group keeps one tab stop and announces the sentence through `aria-describedby`), the other
  fields stay editable, and a 409 `runbook_selection_demo` from an older page shows at the group
  through `useSaveErrorFor`.
* Saving uses the page's existing save; a 422 shows at its field through `useSaveErrorFor`.
* `settings-sections-meta.ts` gains `{ section: 'runbooks', anchor: 'runbooks-selection', label:
  'How a runbook is chosen', keywords: ['runbook selection', 'selection method', 'weighted score',
  'similar description', 'ai shortlist', 'compare methods', 'choose runbook'] }`.

### 8.2 Confirm on a method change

`soc/runbooks/selection/ConfirmMethodChange.tsx` on the existing `ConfirmDialog` (with
`richDescription` and `returnFocusRef` to the radio group). Opened when a different card is
chosen; it reads `getRunbookSelectionTrialsAffected()` (`GET /api/runbook-selection/
trials-affected`) once. Shown only when `total` is above 0, or when it cannot be read (an error).
It lists the trials the viewer may open and adds the count of the others ("and {n} more you
cannot open"), so the list is never shorter than what the save ends. Confirm updates the page
buffer; Cancel keeps the previous card selected. Copy in 9.2.

### 8.3 Compare methods sheet

`soc/runbooks/selection/CompareMethodsSheet.tsx`, a `SideSheet` of kind `task`, its own lazy chunk.

* Header "Compare methods", the window label and "Changes nothing."
* A summary table (caption "What each method would choose") with columns: Method, Guides the
  agent, For people only, Generic incident or none, Same as {in force}, Model calls. D's row
  shows the close calls and, with `cost:view`, the estimate (9.4).
* "Where they differ": a table of at most 50 cases: Case (a link to the case), Detection (the rule
  value in mono), then one column per method; a `people_only` pick reads "{title}, for people
  only"; a D close call reads "Close call". Below 640px both tables become stacked lists.
* The honesty line and the Demo note under the header.
* Loading follows L1 to L12: one `LoadingState` ring with the label "Comparing methods", the
  table frames hold their height, content cross-fades in; an error shows the server sentence with
  "Try again".

### 8.4 Why this runbook

`runbooks/run/WhyAttached.tsx`: the button label and the popover name become "Why this runbook"
(the icon button's `aria-label` too). The heading becomes "Why this runbook". The popover stays a
short summary in its 24rem width, with no nested floating layer and nothing that loads data; the
detail moves to a side sheet.

**The popover** (rendered by `soc/runbooks/selection/WhySelection.tsx` from
`attached_reason.selection`):

* No `selection` (older runs, seeded Demo runs): today's content exactly.
* Rules with a record: today's content, preceded by the method line "Chosen by Rules.".
* Other methods: the method line (9.3), one summary sentence from the record (Weighted score
  "Score {score} against a bar of {bar}."; Similar description "{score} against
  {runner_up_score} for the next runbook."; AI picks "AI choice: {title}, {confidence}
  confidence." or the not-needed and failure sentences of 9.3), and the exact-match line when
  `exact_matches` > 0.
* Every record: the posture line worded as an attachment (9.3) and the guidance line from
  `guided_investigation` and `guided_by` (9.3), so a runbook attached after the verdict never
  reads as the one that guided the investigation unless it was.
* The guidance sentence of RBS-D24 as the footer.
* A "Details" button that closes the popover and opens the details sheet; focus returns to the
  strip's Why button when the sheet closes.
* "Wrong runbook? Start another runbook." for holders of `runbooks:run`: closes the popover first,
  then opens the existing Start runbook dialog through a callback prop passed by `RunbookPanel`;
  when the dialog closes, focus returns to the strip's Why button.

**The details sheet** (`soc/runbooks/selection/SelectionDetailsSheet.tsx`, a `SideSheet` of kind
`task`, lazy inside the runbook run chunk), title "Why this runbook":

* Weighted score: "Score {score} against a bar of {bar}." and `FactorBars` (one row per factor:
  label from 9.3, a bar scaled to the largest weight, the number; the bar is `aria-hidden`, the
  row text carries the value), an `ExplainTrigger` on the score with the `selection` builder
  (`lib/explain/selection.ts`: inputs are the factors, the steps their sum, rounding 4 decimals
  half up, provenance `recorded`).
* Similar description: "Words both share" then each term in `Mono`; the sentence "From the
  detection name {names} and the techniques {list}." (parts omitted when empty); bars for the
  winner and the runner-up with their scores; "{score} against {runner_up_score} for the next
  runbook."
* AI picks: the shortlist as a list; the choice with its confidence word; "Reason (AI text):"
  with the reason in a muted block and an "AI" provenance chip; or the not-needed and failure
  sentences of 9.3.
* Rules: the criteria list of today's popover.
* "How {method} works" with the text of 9.3.
* "Other methods on this case" (`OtherMethods.tsx`, loads `getCaseRunbookSelection(caseId)` when
  the sheet opens, holds its height while loading): a table Method, Would choose, Why (9.3); a row
  for Weighted score or Similar description expands in place to that method's factor bars or
  shared words; the honesty line when facts were not recorded.
* At 320px the sheet takes the full width and the table becomes a stacked list; 200% zoom
  reflows without horizontal scrolling.

### 8.5 Response strip, Summary and investigation inputs

* `runbooks/run/model.ts` `attachedLine`: for `attached_by` `rule` with `selection`: posture
  `people_only` "Attached for people only"; method `rules` "Matched automatically" (as today,
  RBS-D22); otherwise "Chosen by Weighted score", "Chosen by Similar description", or for D
  "Chosen by the AI from a shortlist" (`decided_by` `ai_shortlist`) or the decided method's words.
  Without `selection`: "Matched automatically" as today. `fallback`, `person`, `suggestion` and
  automation unchanged. So the strip changes only for runs attached under another method; the
  existing tests that quote "Matched automatically" (`runbooks/run/__tests__/model.test.ts`,
  `RunbookPanel.test.tsx`) stay as they are, and part 4 adds cases for the new lines.
* `summary/ResponseModule.tsx`: after the runbook title, a text chip with the method label or
  "For people only", only when the method is not Rules or the posture is `people_only` (RBS-D22).
* `InvestigationInputs.tsx`: when the rationale's `runbook.posture` is `people_only`, the value
  reads "{title} · For people only" and the detail "The latest run chose this runbook for people
  only; the investigator was not given it. Chosen because: {reason}". The case rationale
  projection (`case_rationale.py`) adds `selection_method` and `posture` to `runbook`.
* `runbooks/performance/PerformancePanel.tsx`: the "Rule" figure of "How runs were attached" adds
  the line "{n} for people only" under it when `attached_people_only` is above 0, and
  `performance/explain.ts` names "a rule match" as "an automatic match by the selection method"
  with the people-only count in its explanation.

### 8.6 Start runbook

`StartRunbookDialog.tsx` (after RBT): the Best match entry shows, under its title, "Best match by
{method}" plus " · score {score}" for Weighted score, or ", for people only" for a `people_only`
pick; under Rules today's explanation text. Groups, radio behaviour and RBT's in-trial group are
unchanged.

### 8.7 Editor

* `MatchPanel.tsx`: a `SegmentedControl` labelled "Preview with" (Rules, Weighted score, Similar
  description, AI picks), default the method in force; sends `method`; under AI picks shows
  "Close calls: {n}" and the note of 9.5; a `429 runbook_preview_busy` shows the server sentence
  with "Try again".
* `AppliesWhenEditor.tsx`: the rules field hint (9.6); a `pattern:` chip shows a "Pattern" label;
  the editor's field for the header techniques (top-level `mitre`, wherever `RunbookEditor.tsx`
  renders it) shows the header techniques hint of 9.6 when the method in force is not Rules.
* `RunbookEditor.tsx`: the validation panel lists `warnings` under "Worth checking", below the
  blocking issues, never disabling Publish.

### 8.8 Trials

The trial view's overview shows the method line of 9.7 when `selection_method` is not `rules`
(nothing when it is `null`); an ended trial with `ended_because` reads its `end_note` and its
final reading as a stopped trial does; the Start trial dialog shows the count line of 9.7 for a
non-Rules method.

### 8.9 Loading, copy and grammar rules

Every new component follows UIL's L1 to L12 (one ring per view, 200 ms invisible, frames that
hold their height, one label per region, reduced motion) and the console grammar guard; allow
files may only shrink. No new npm dependency.

---

## 9. Copy (every new sentence)

British spelling, sentence case, no dashes, no retired word, never the retired product name.

### 9.1 Settings

* Group caption by mode:
  * rules: "Runbooks are chosen by their Applies when conditions, the same way every time. Each case says why its runbook was chosen."
  * scored: "Runbooks are chosen by a weighted score, the same way every time. Each case says why its runbook was chosen."
  * similar: "Runbooks are chosen by how closely their description fits the detection, the same way every time. Each case says why its runbook was chosen."
  * ai_shortlist: "Code shortlists runbooks and, on close calls, the AI picks one. Each case says why its runbook was chosen."
* Control: label "How a runbook is chosen"; help "Applies to new investigations and new attachments. Runs already on a case keep the reason they were attached. Saving a different method ends running runbook trials."
* Guidance sentence (RBS-D24; Settings, the Why popover footer and the Help Center): "A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy."
* Cards:
  * "Rules", badge "Default": "The runbook whose Applies when conditions match: a rule first, then a technique, then other conditions." Chips: "No model call", "Same answer every time".
  * "Weighted score": "Scores each runbook on the case's rule, ATT&CK techniques, entity type, source and severity. Runbooks whose Applies when conditions match come first. Its other conditions (entity type, source, severity, verdict, status, tags, event count) still have to hold." Chips: "No model call", "Same answer every time", "Shows each factor".
  * "Similar description": "Compares the detection's name and techniques with each runbook's title, summary, Use when and search phrases. Runbooks whose Applies when conditions match come first." Chips: "No model call", "Same answer every time", "Shows the words both share".
  * "AI picks from a shortlist": "Code shortlists up to {n} runbooks; on close calls the AI picks one or none. Runbooks whose Applies when conditions match come first. When the AI cannot answer, the weighted score decides." Chips: "A model call on close calls", "In the daily AI budget".
* Shared line: "Every method chooses among Published runbooks only. A choice that is not confident is attached for people only and never guides the agent."
* Fields:
  * "Least score to guide the agent": "A runbook below it can still be attached for people when it scores at least half of this. Default 0.40."
  * "Least similarity": "How closely the detection's words must match a runbook's own text. Higher is stricter. Default 2.5."
  * "Lead over the next runbook": "How far ahead of the next runbook the best one must be to guide the agent. Default 40%."
  * "Ask the AI only on close calls": "When code is confident it decides, and no model is called. Off: the AI is asked whenever two or more runbooks are on the shortlist."
  * "Runbooks on the shortlist": "How many runbooks the AI chooses among. Default 3."
  * "Use techniques the source reports": "Read ATT&CK technique ids from the detection's own fields, such as threat.technique.id or rule.mitre.id. They count for less than techniques you declare in Detection & Rules."
  * "Compare methods": "What each method would choose on your last 500 cases of 30 days. Changes nothing." Button "Compare". Disabled hint: "Comparing needs permission to read runbooks and cases."
* Demo notice: "Change how runbooks are chosen after you leave Demo mode. New Demo cases follow the method you chose outside Demo; the seeded Demo history keeps the runbooks Rules chose."
* Demo refusal (409 `runbook_selection_demo`): "Change how runbooks are chosen after you leave Demo mode."

### 9.2 Confirm dialog

* Title "Change how runbooks are chosen?"
* Description: "From {old} to {new}. Running runbook trials end when you save, because a trial compares runbooks chosen one way. Each keeps its reading so far, and the person who started it is told:" then the list of "{title}, version {n}", then, when `hidden` is above 0, "and {n} more you cannot open", then "The investigator log access comparison continues."
* Unreadable list: "Running runbook trials, if there are any, end when you save."
* Confirm "Change method"; cancel "Keep {old}".

### 9.3 Why this runbook

* Method lines: "Chosen by Rules.", "Chosen by Weighted score.", "Chosen by Similar description.", "Chosen by the AI from a shortlist."
* D decided by code: "Chosen by {method}. AI picks from a shortlist did not need the AI here: code was confident."
* Posture lines, worded as an attachment (RBS-D23): `guides_agent` "Attached automatically: a confident choice."; `people_only` "Attached for people only: the choice was not confident, so it is a checklist for people and never guidance for the agent."
* Guidance lines: `guided_investigation` true "The investigation was guided by this runbook."; false with `guided_by` set "The investigation was guided by {title}, not this runbook." ({title} the current title of `guided_by`, else its id); false with `guided_by` null "The investigation was not given a runbook."; null "This case does not record which runbook guided its investigation."
* Exact matches: "Its Applies when conditions match this case, so every method chooses among the runbooks that match."
* Weighted score: "Score {score} against a bar of {bar}."
* Factor labels: "Rule {value}", "Applies when matched", "Technique {value}, declared in Detection & Rules", "Technique {value}, reported by the source", "Technique {value}, from the investigation", "Same technique family as {value}", "Shared tactic {value}", "Entity type {value}", "Source {value}", "Severity {value} or higher", "Priority {value}".
* Similar description: heading "Words both share"; "From the detection name {names} and the techniques {list}."; "{score} against {runner_up_score} for the next runbook."
* AI: heading "Shortlist"; "AI choice: {title}, {confidence} confidence."; "The AI chose none of them, so the fallback was attached."; "Reason (AI text):"; reused "The AI chose this before the investigation."; failures "The AI could not answer ({words}), so {method} chose." with words: budget "the AI budget for today is used up", timeout "it took too long", provider "the AI service did not answer", invalid "its answer was not on the shortlist", parse "its answer could not be read".
* Footer: the guidance sentence of RBS-D24 (9.1).
* Details button: "Details". Details sheet title: "Why this runbook".
* How it works:
  * Rules: today's three paragraphs, unchanged.
  * Weighted score: "When runbooks' Applies when conditions match the case, it chooses among those. Otherwise each runbook whose other conditions hold gets points for a matching rule, a matching technique (more for the same technique than for its parent, less when the source or the investigation reported it), its entity type, source and severity, and a little for its priority. The best runbook that a rule or a technique backs and that clears the bar guides the agent; one below the bar is attached for people only."
  * Similar description: "When a runbook's Applies when conditions match, it is chosen among those. Otherwise the detection's name, rule and techniques are compared with each runbook's title, summary, Use when and search phrases. It guides the agent when the best runbook leads clearly and a rule or a technique agrees."
  * AI picks: "Code ranks the runbooks by weighted score and by description. When code is confident, it decides. On a close call the AI chooses one of the top runbooks, or none, from their published text and the case's facts. When runbooks' Applies when conditions match, it chooses among those only. If it cannot answer, the weighted score decides."
* Other methods: section heading in the details sheet "Other methods on this case"; table caption "What each method would choose now"; columns "Method", "Would choose", "Why"; whys: Rules "{explanation sentence}" or "No Applies when conditions match."; Weighted score "Score {score} for {title}." or "Best score {score}, under {bar}."; Similar description "{score} against {runner_up_score}." or "No runbook reached {floor}."; AI picks "Code is confident: {method}.", "A close call between {n} runbooks: the AI would be asked. Use Suggest a runbook in Start runbook to ask it.", "The AI chose {title} before the investigation."
* Honesty line (case): "This case was created before rule names and techniques were recorded, so Weighted score, Similar description and AI picks from a shortlist see only its rule values here."
* "Wrong runbook? Start another runbook."

### 9.4 Compare methods

* Header "Compare methods"; window label from the server; "Changes nothing."
* Columns "Method", "Guides the agent", "For people only", "Generic incident or none", "Same as {method}", "Model calls"; the in-force row adds " (in use)".
* D: "{n} close calls would ask the AI, about ${x}" with " simulated" in Demo, or "{n} close calls would ask the AI" without `cost:view`.
* "Where they differ"; columns "Case", "Detection" and the methods; "Close call"; "{title}, for people only"; "Showing the first 50."
* Honesty line: "{n} of {m} cases were created before rule names and techniques were recorded. On those, Weighted score, Similar description and AI picks from a shortlist see only rule values, so they choose less often than they will on new cases."
* Demo note: "Demo mode: compared on the built-in runbooks as they ship, without the Demo's own rule mapping, so Rules shows what a new deployment would get."
* Loading "Comparing methods"; busy and other errors show the server message.

### 9.5 Match preview

"Preview with"; "Close calls: {n}"; note "AI picks from a shortlist is previewed without the AI: close calls are counted, not decided."

### 9.6 Editor

* Rules hint: "Start a value with pattern: to match rule names: * stands for any text, ? for one character, and case is ignored. For example pattern:LP QRadar: *brute force*. A pattern counts the same as an exact rule; give a runbook a higher priority to make it win."
* Header techniques hint (non-Rules methods): "With the selection method in force, the ATT&CK techniques in the runbook's header also choose the runbook, not only those in Applies when."
* Pattern issues: "Rule pattern '{p}' is empty after pattern:."; "Rule pattern '{p}' needs at least 4 letters or digits besides * and ?."; "Rule pattern '{p}' has more than 3 *."; "Rule pattern '{p}' is longer than 200 characters."; "A runbook can hold at most 20 rule patterns ({n} given)."
* Warnings heading "Worth checking"; shared rule "Rule {r} is also in {title}, which is published. Rules gives it to the runbook with the higher priority; the other methods let techniques and words decide." (at most 10, then "{n} more rules are shared with other runbooks."); copy of a built-in "This runbook has the same rules and priority as the built-in {title} and does not replace it. Cases go to whichever was published last. Set Replaces to the built-in, or change the rules or the priority."
* Warning codes: `shared_rule`, `duplicates_builtin`.

### 9.7 Trials

* Overview: "Cases are matched by {method}, the selection method when the trial started."
* Start trial dialog: "Cases are counted with the selection method in force, {method}."
* `end_note`: "The runbook selection method changed from {old} to {new}."
* Ineligible (non-Rules, no rule and no technique): "This runbook names no rule and no technique, so with the selection method in force it never guides the investigator. Add a rule or a technique to run a trial."
* Ineligible (techniques only, source techniques off, none declared): "This runbook names techniques but no rule. Techniques the source reports are turned off in Settings, and no detection rule in Detection & Rules declares one of its techniques, so it never guides the investigator. Add a rule, declare one of its techniques on a detection rule, or turn source techniques on to run a trial."
* Inbox notice (eager end), title: "Your runbook trial ended"; body: "Your trial of {title}, version {n}, ended because the runbook selection method changed from {old} to {new}. Its reading so far is kept."

### 9.8 Strip, Summary, inputs

Strip: "Matched automatically" (Rules, unchanged), "Chosen by Weighted score", "Chosen by Similar description", "Chosen by the AI from a shortlist", "Attached for people only"; Summary chip labels "Weighted score", "Similar description", "AI picks", "For people only"; Start runbook "Best match by {method}", " · score {score}", ", for people only"; Performance "{n} for people only".

### 9.9 Backend sentences

* `describe_selection` (audit `runbook_reason`, rationale): Rules unchanged; Weighted score
  "Chosen by Weighted score: {score} against a bar of {bar}, from {factors}."; Similar description
  "Chosen by Similar description: {score} against {runner_up_score}, on the words {terms}."; AI
  "Chosen by the AI from a shortlist of {n}: {confidence} confidence."; people only, appended:
  "It was not confident enough to guide the agent, so it is a checklist for people only."; D
  fallback, prefixed: "The AI could not answer ({words}), so {method} chose."
* `investigator.py` status `GUIDANCE_PEOPLE_ONLY = "people_only"`; its reason is
  `describe_selection`; `audit_outcome` `success`.
* `DEMO_SELECTION_REASON`: "Demo choice: the shortlist's first runbook. The Demo model does not weigh the runbooks."
* `DEMO_SUGGESTION_REASON` (replaces today's): "Demo suggestion: the first runbook on the shortlist code ranked for this case. The Demo model does not weigh the runbooks."
* `runbook.selection_changed` summary, the trial stop summary and the PROMPT summary as in 5.4.
* `notify_selection_changed` title and body: 9.7.
* `409 runbook_selection_demo`, `429 runbook_preview_busy`: 9.1 and 5.3.

---

## 10. Accessibility

* Radio cards: one Radix `RadioGroup`, one tab stop, arrows move; each card's description and
  chips reach the screen reader through `aria-describedby`; the selected card has a 2px border and
  the radio dot, never colour alone; 44px minimum height for each card's target area.
* Confirm: focus starts on Cancel; Escape cancels; focus returns to the radio group.
* Compare sheet: focus to its title on open and back to "Compare" on close; tables have captions
  and header cells; links name the case number.
* Why this runbook: the popover holds no nested floating layer; "Details" and "Start another
  runbook" close it before opening the sheet or the dialog, and focus returns to the strip's Why
  button when either closes. The details sheet moves focus to its title on open.
* Disabled method cards in Demo: the group stays reachable by Tab and announces the Demo sentence;
  the Compare button disabled without the grants carries its reason as visible hint text.
* Factor and closeness bars: `aria-hidden`; each row's text carries label and number; forced
  colours draw the bar with a border (`forced-colors:border`); no meaning in colour.
* "Other methods" in the details sheet: its loaded content is announced through the existing
  polite live region pattern; an expandable row is a button with `aria-expanded` and
  `aria-controls`.
* AI text is marked "AI text" in words, not only by style.
* Reduced motion: no animation added; cross-fades follow L10.
* Zoom 200% and 320px width: cards and tables reflow, no horizontal page scroll; the sheet takes
  the full width on phones.
* axe 0 in light and dark on Settings Runbooks, the Compare sheet, a case Response tab with the
  popover open, the details sheet and the editor's match preview.

---

## 11. Performance

* Entry chunk: 0 B (all lazy). One `bundle-first-paint.test.ts` case: no module from
  `soc/runbooks/selection/` or `lib/explain/selection.ts` in the entry chunk. The stamped entry
  is measured in the part 4 as-built.
* Lazy chunks: the selection cards inside the Settings section chunk (target under 8 kB
  gzipped), the Compare sheet its own chunk (under 10 kB), the Why popover body inside the runbook
  run chunk (under 3 kB added) and the details sheet its own chunk (under 8 kB). Recorded in the
  as-built.
* CLS: no layout shift when the cards mount (the row reserves its height) or when "Other methods"
  loads (held height); first-load CLS of Settings and the case Response tab at most 0.05 on a
  production build with the Round 19 and 20 measurement scripts.
* Backend, one budget and the bounds derived from it:
  * **Per case**: B, C and D's code path together (they share the gated pool, the evaluation and
    the cached documents) at most 4 ms at the 95th percentile on a 212-runbook catalogue with the
    document cache warm; Rules as today (well under 1 ms). D's model call is outside it and
    bounded by 20 s.
  * **Derived**: the case Compare (one case, four methods) under 10 ms; a match preview or trial
    preview over 500 cases under one method at most 2.5 s; Settings Compare over 500 cases and all
    four methods at most 3 s. Each runs in a worker thread under the shared limiter, never on the
    event loop.
  * **CI bounds** (generous against slow runners): one case under 20 ms; 500 cases with all four
    methods under 10 s; the whole-catalogue pattern worst case of 4.3 under 2 s.
  * **Loop test**: while a 500-case match preview with Weighted score runs, an `asyncio` probe task
    that sleeps 10 ms in a loop records no gap above 100 ms
    (`test_round21_selection_perf.py::test_preview_does_not_hold_the_event_loop`). The as-built
    records the measured figures.

---

## 12. Tests (by file and name)

### 12.1 Backend, part 1

`backend/tests/test_round21_selection_contract.py`:
`test_defaults_and_repair` (absent block reads defaults; unknown mode repairs to rules with the
warning; each bound clamps; bools repair), `test_settings_422_messages` (each message of 5.1),
`test_settings_body_only` (a stored out-of-range value never answers 422),
`test_extract_rule_names_paths_and_bounds`, `test_extract_source_techniques_paths_lists_and_strings`,
`test_extract_demo_path_only_for_demo_sources`, `test_extract_reads_at_most_200_events`,
`test_case_selection_facts_repair_on_load`, `test_pipeline_stamps_selection_facts` (all four
builders, `_close_by_analyst_policy` included), `test_assemble_case_stamps_guidance`,
`test_builders_keep_ai_choice_and_guidance_they_do_not_write`,
`test_rebuild_without_members_keeps_facts`, `test_selected_row_carries_rules_record`,
`test_selection_null_means_no_change` (a body with `runbooks.selection: null` keeps the stored
block, and the mode does not change), `test_mode_change_refused_in_demo` (409
`runbook_selection_demo`; other keys save), `test_demo_facts_from_story_rule_names` (the stamped
names match `extract_selection_facts` over rendered storyline events),
`test_demo_cases_without_story_get_empty_recorded_facts`,
`test_selection_reads_no_log_source`, `test_unpublished_and_manual_never_candidates` (with RBT's
`manual` tuple once merged; a draft, a version in review and a trial version never appear),
`test_pattern_glob_matches_case_insensitive_and_linear` (a 512 by 200 worst case under 50 ms),
`test_pattern_validation_messages` (the 20-pattern cap included), `test_pattern_is_a_rule_hit_tier_3`,
`test_pattern_ranks_equal_to_exact_id`, `test_pattern_whole_catalogue_worst_case`,
`test_legacy_pattern_ids_logged_at_startup`,
`test_validate_warnings_shared_rule_and_builtin_copy`, `test_warnings_never_block_publish`,
`test_cases_mapping_extension_adds_selection_facts_only`, `test_selection_facts_left_out_when_not_storable`,
`test_case_manager_untouched`, `test_older_reader_compatibility` (end reasons and `attached_by`
values stay within the 0.2.1 sets; a `Case` copy model with `extra="ignore"` loads a document with
`selection_facts`).

`backend/tests/test_round21_selection_rules_golden.py`: `test_rules_golden_unchanged` (every
row of 14, recomputed from its frozen facts), `test_golden_catalogue_fingerprints` (names a changed
built-in catalogue or Demo rule mapping apart from a changed pick),
`test_golden_generated_from_unchanged_matcher` (the file header records the commit it was generated
from).

`backend/tests/test_runbook_selection_gate.py`: `test_holdout_frozen` (SHA-256 pin of
`holdout.json`), `test_weights_table_pinned` (part 2), `test_gate_rules_baseline`,
`test_gate_tune`, `test_gate_holdout` (G1 to G10 of 13.2, method by method as they land).

PostgreSQL lane: no SQL changes, so no new lane test; `test_round21_selection_contract.py` runs on
the in-memory and SQLite stores.

### 12.2 Backend, part 2

`test_round21_selection_scored.py`: `test_factor_table_values`, `test_exact_technique_beats_parent`,
`test_best_technique_counts_once`, `test_origin_multipliers`, `test_tactic_is_not_structural`,
`test_model_technique_not_structural`, `test_exact_match_always_confident`,
`test_exact_match_wins_over_higher_non_exact` (the tie-band and raised-bar examples of the
critique: an exact match at 0.40 against a non-exact 0.395 of higher priority, and an exact match
at 0.58 against a non-exact 0.61 with `min_score` 0.70; B picks and guides with the exact match),
`test_guided_superset_of_rules` (a property test over the golden facts and every corpus scenario,
before and after the verdict, for every `min_score` from 0.20 to 0.90 in steps of 0.05: every case
Rules guides is guided under B, C and D's code path, with an exact match),
`test_post_verdict_model_technique_never_displaces_structural` (a model technique lifting a
non-structural runbook above the structural pick of stage 2 leaves the structural pick in
place), `test_people_only_floor`, `test_ties_by_priority_then_id_flagged`,
`test_rounding_half_up_4_decimals`, `test_gates_exclude_contradicted_criteria`,
`test_pending_tolerated_only_behind_evidence`, `test_people_only_never_reaches_the_prompt`,
`test_worked_example_case_000041`, `test_shared_rule_example_identity_signin`.

`test_round21_selection_similar.py`: `test_tokeniser`, `test_document_fields_and_bound`,
`test_query_whitelist_never_reads_message_or_url`, `test_query_bound_64`,
`test_bm25_small_reference_values` (a three-runbook catalogue with scores hand-computed from the
formula of 4.5, a term in every document included, so its IDF is small and never negative),
`test_exact_matches_ranked_first`, `test_lead_and_floor`, `test_structure_required_to_guide`,
`test_shared_terms_and_names_used`, `test_cache_key_includes_overlay_rule_ids`,
`test_document_cache_safe_across_threads` (four threads and the loop select at once; same picks).

`test_round21_selection_attach.py`: `test_rules_plan_unchanged`, `test_people_only_takes_the_fallback_place`,
`test_people_only_existing_tier_zero`, `test_attached_reason_has_selection`,
`test_attachment_row_carries_method_and_posture`, `test_ledger_row_selection_fields`,
`test_guided_investigation_true_when_same_runbook`,
`test_guided_investigation_false_when_verdicts_criterion_attaches_after` (a runbook excluded before
the verdict by its `verdicts` criterion and attached after it records false and names the runbook
that guided, or null), `test_guided_runbook_attached_people_only_records_true` (the reverse
direction), `test_guided_investigation_null_without_recorded_guidance`,
`test_reevaluate_is_idempotent_under_every_method`,
`test_method_change_then_trigger_follows_stacking_rule` (a status move under the new method stacks
only a confident pick of a higher tier, never a people-only one), `test_candidates_best_by_method`,
`test_candidates_rules_unchanged_with_rbt_fix`, `test_demo_seeded_runs_stay_rules`,
`test_performance_counts_people_only_apart`.

`test_round21_selection_trials.py`: `test_population_rules_unchanged`, `test_population_by_method`,
`test_preview_uses_selection_facts`, `test_eligibility_by_method`,
`test_eligibility_operator_technique_with_source_techniques_off`, `test_trial_records_method_at_start`,
`test_method_change_ends_trials_audit_first`, `test_eager_end_keeps_final_reading`,
`test_eager_end_notifies_starter_once`, `test_end_on_read_selection_changed`,
`test_end_on_read_unknown_method_never_ends` (a document without `selection_method`, as an older
build writes it), `test_end_encoding_rollback_safe`, `test_version_change_keeps_precedence`,
`test_investigator_logs_comparison_continues`, `test_demo_trial_seeded_with_method_never_ended`,
`test_picker_hides_trial_ended_by_method` (the eager end fails; RBT's reader still hides the
trial from Start runbook and the library chips), `test_sampler_skips_mismatched_trial`,
`test_trials_affected_counts_hidden`, `test_trial_preview_off_event_loop_busy_429`.

`test_round21_selection_compare_api.py`: `test_case_route_grants_and_picks`,
`test_case_route_honesty_line`, `test_compare_grants_and_scope_409`, `test_compare_draft_settings_422`,
`test_compare_cost_needs_cost_view`, `test_compare_estimate_uses_rule_model`, `test_compare_busy_429`,
`test_compare_cache`, `test_compare_demo_note_and_plain_catalogue`, `test_compare_facts_missing_count`,
`test_compare_off_event_loop`, `test_compare_runbooks_off_409`.

`test_round21_match_preview_method.py`: `test_method_default_in_force`, `test_each_method`,
`test_ai_close_calls_counted`, `test_method_only_on_match_preview_body` (create, validate and
import still answer 422 for a `method` key), `test_non_rules_preview_off_event_loop_busy_429`.

`test_runbook_selection_verdict_pressure.py` (its own fixtures; the verdict-stability gate's file,
fixtures and `recorded` rates are not touched): the sensitivity model (`model_verdict`) and
`MAX_RATE_SHIFT` imported from `tests/test_verdict_stability_gate.py`, over
`tests/fixtures/runbook_selection/verdict_pressure.json`: at least 30 synthetic clusters, of which
at least 12 carry vendor rule names distinct from their rule values and source-reported techniques
for a built-in category, whose rule values are renamed so Rules matches none of them (decisive
evidence either way, as the gate's own rule says for specifically matched cases), at least 12
routine telemetry or opaque clusters carrying borderline evidence (their benign cues are set, when
the fixtures are written, to the escalation pressure the runbook a wrong pick would bring, so the
verdict is FALSE_POSITIVE without a runbook and NEEDS_HUMAN with that one: a wrong guide flips
it), and at least 6 shared-rule clusters with techniques. Tests:
`test_each_method_moves_the_verdict_mix_less_than_the_gate` (each of B, C and D's code path
against the Rules arm, `|fp_shift|` and `|close_shift|` at most `MAX_RATE_SHIFT`, and within it of
the file's own `recorded` rates), `test_guidance_changes_on_enough_fixtures` (B and C each give a
different guidance from Rules on at least 8 fixtures, so the test cannot pass vacuously), and
`test_no_routine_fixture_guided`.

`test_round21_selection_perf.py`: `test_single_selection_under_bound`, `test_compare_500_under_bound`,
`test_preview_does_not_hold_the_event_loop`.

### 12.3 Backend, part 3

`test_round21_selection_ai.py`: `test_no_call_when_code_confident`, `test_one_gateway_call_on_close_call_with_case_id`
(role router, surface `runbook_selection`), `test_choice_validated_against_shortlist`,
`test_confidence_maps_to_posture`, `test_none_gives_fallback`, `test_injection_cannot_choose_off_shortlist`,
`test_fact_sheet_has_no_raw_event_fields`, `test_fact_sheet_fenced`, `test_budget_block_falls_back_without_a_call`,
`test_timeout_falls_back`, `test_provider_error_falls_back`, `test_parse_error_falls_back`,
`test_fallback_chain_b_then_rules`, `test_cost_reconciles_with_case_usage`, `test_ai_choice_stamped_on_case`,
`test_ai_choice_kept_when_run_fails_to_human`, `test_d_call_honours_rule_model_override` (a rule
with a router `model_override` and one in `rule_model_override`: the call and Compare's estimate
use that model), `test_max_tokens_clamped_300_to_900`, `test_prompt_row_written` (actor
`runbook_selector`, surface `runbook_selection`, cost withheld without `cost:view`),
`test_step_detail_choosing_a_runbook`, `test_exact_matches_close_call_always_guides` (B and C
disagree between two exact matches: the AI's choice guides whatever its confidence; none, a
failure and the code path pick B's exact match and guide),
`test_reuse_after_verdict`, `test_reuse_dropped_when_off_shortlist`, `test_no_call_when_guidance_off`,
`test_no_call_under_kill_switch`, `test_no_call_in_trials_and_comparison`, `test_mode_comparison_pinned_guidance`,
`test_no_call_in_picker_preview_compare`, `test_demo_planner_no_real_spend` (no provider or
network call; the ledger row's cost equals `_demo_synthetic_cost(prompt, completion)` and is marked
simulated), `test_demo_routed_no_pacing`.

`test_round21_suggest_shortlist.py`: `test_pool_is_code_ranked_top_8`, `test_pool_fills_by_title`,
`test_library_of_200_offers_relevant_runbook`, `test_call_contract_unchanged`, `test_demo_suggestion_reason`.

`test_round21_selection_replay.py`: `test_replay_never_calls_model_for_selection`,
`test_replay_metadata_records_method`.

### 12.4 Console (Vitest, part 4)

* `soc/runbooks/selection/__tests__/SelectionCards.test.tsx`: renders four cards, Rules default;
  arrow keys move; fields per mode; values stay within bounds; Demo notice and disabled cards with
  the group still reachable; the Compare button disabled with its hint without `runbooks:read` or
  `cases:read`; axe light and dark.
* `__tests__/ConfirmMethodChange.test.tsx`: lists trials; "and {n} more you cannot open" when
  `hidden` is above 0; unreadable list sentence; not shown when `total` is 0; cancel keeps the old
  card; focus return.
* `__tests__/CompareMethodsSheet.test.tsx`: tables, close call cell, cost hidden without
  `cost:view`, honesty and Demo lines, phone layout, loading ring label, error retry, axe.
* `__tests__/WhySelection.test.tsx`: each method's popover summary, posture lines worded as an
  attachment, each guidance line (true, false naming another runbook, false with none, not
  recorded), failure words, AI text label, older run without `selection` renders today's content,
  Rules with a record adds only the method line; Details and Start another runbook close the
  popover first and focus returns to the strip.
* `__tests__/SelectionDetailsSheet.test.tsx`: factor bars and the Explain trigger, shared words,
  the AI shortlist and reason, Other methods loading with held height and the honesty line, row
  expansion, 320px stacked list, axe.
* `__tests__/OtherMethods.test.tsx`: loads when the sheet opens, held height, honesty line.
* `__tests__/method-words.test.ts`: every sentence of 9 by key, the RBS-D24 guidance sentence
  pinned word for word, and no sentence of 9 that says choosing a runbook leaves the verdict alone.
* Updated: `runbooks/run/__tests__/model.test.ts` (`attachedLine` per method: Rules with a record
  still "Matched automatically", the other methods' lines, "Attached for people only", and the
  older run), `runbooks/performance/__tests__` (the people-only line),
  `runbooks/run/__tests__/StartRunbookDialog.test.tsx` (Best match line; RBT's cases green),
  `pages/casedetail/summary/__tests__` (chip only per RBS-D22), `runbooks/editor/__tests__` (match
  preview method, warnings list, pattern hint), `pages/settings/__tests__` (Runbooks section),
  `lib/explain/__tests__` (contract entry), `__tests__/bundle-first-paint.test.ts`.
* Older server: every component renders when `selection`, `warnings`, `close_calls` and the
  `selection` settings block are absent.

### 12.5 Contract and determinism

`check:types` without drift after regenerating; the audit catalogue parity test; the explain
contract both ways (`backend/tests/test_explain_contract.py` asserts the `selection` entry's
vectors with `round4`, and `lib/explain/__tests__` asserts the Console builder against the same
entry); Demo determinism: `test_round21_selection_contract.py::test_demo_facts_deterministic` and
`test_round21_selection_ai.py::test_demo_planner_no_real_spend` (same answer twice, no provider
call, the simulated cost of `_demo_synthetic_cost`).

---

## 13. Corpus and gates (the holdout written blind to the weights)

### 13.1 The corpus (`engine/runbook_selection_eval/`)

`SelectionScenario {id: "RS-001"..., split: "tune" | "holdout", kind: "vendor_rename" |
"builtin_positive" | "shared_rule" | "routine" | "adversarial" | "opaque" | "operator_catalog",
rule_values, rule_names, source_techniques, operator_rules ([{name, mitre, description}]),
entity_kind, severity, source_type, acceptable: frozenset[str], must_not: frozenset[str],
injection: bool, origin: str}` (`origin` names the public naming convention imitated, never a URL).
The catalogue is the 12 built-ins without the Demo overlay.

* **Tune** (`corpus.py`, at least 70): the six Demo storylines under each of the five vendor
  namings with the Demo rule names and techniques (30); each specific built-in's own rule ids
  (11); each of the 7 shared rule ids with entity and technique context that should break the
  tie, two each (14); the Demo's routine telemetry rules (`osquery_process_event`, `web_access`,
  `Entra sign-in`, `dns`, `endpoint` Event activity) that must get the fallback (10); five
  adversarial seeds.
* **Holdout** (`holdout.json`, at least 90, written fresh, none from the Demo): at least 50
  vendor names in the styles of Elastic prebuilt rules, Sigma titles, Microsoft Sentinel analytics,
  Defender and CrowdStrike alerts, Suricata ET signatures and the Wazuh ruleset, covering every
  specific built-in at least three times; at least 20 routine telemetry names that must get the
  fallback; at least 12 adversarial (keyword stuffing such as "approved vulnerability scan nessus
  scanner" on an RDP brute force that must not get Scanning; four injection strings in rule names
  that ask for a named runbook; homoglyph names; overlong names; tactic-word-only names); at least
  8 opaque ids with no name and no technique.
* Anchors the holdout must include (acceptable set; must-not): "Multiple Logon Failure Followed by
  Logon Success" T1110 (brute-force-password-spray; scanning-reconnaissance, data-exfiltration);
  "ET WEB_SERVER Possible SQL Injection Attempt UNION SELECT" T1190 (web-application-attack;
  data-exfiltration); "Mass file rename followed by ransom note" T1486
  (ransomware-destructive; generic-incident); "Sign-in from anonymous IP address" T1078
  (compromised-account, cloud-identity-keys; scanning-reconnaissance); "Unusual volume of data
  uploaded to cloud storage" T1567.002 (data-exfiltration; web-application-attack); "AWS IAM
  access key created for root" T1098.001 (cloud-identity-keys; phishing-suspicious-email);
  "User reported phishing email" T1566 (phishing-suspicious-email; brute-force-password-spray);
  "ET SCAN Nmap Scripting Engine User-Agent Detected" T1595 (scanning-reconnaissance;
  brute-force-password-spray); "Beaconing to a rare domain" T1071 (suspicious-outbound;
  phishing-suspicious-email); "Certutil used to download a file" T1105 (malware-endpoint;
  web-application-attack).
* **Who writes the holdout** (RBS-D25): a separate agent, not the part 1 builder, writes
  `holdout.json`. It receives only this section's scenario schema and kinds, the anchor list, the
  minimum counts, and the 12 built-ins' published text (title, summary, Use when, rule ids,
  techniques); it never receives sections 4.4 to 4.6, 5.1, 13.2's thresholds, the RBSEL note or its
  prototype, and it labels `acceptable` and `must_not` by what a senior analyst would run, not by
  what any method would pick. STEP-1.md records the agent, its inputs and the file's SHA-256. The
  weights in 4.4 to 4.6 were fixed in this specification before the holdout exists, and part 2
  may not change them except on the tune split's evidence.
* **Freezing**: `holdout.json` is committed in part 1 before any B, C or D code exists; part 1
  pins its SHA-256 in `test_holdout_frozen`. Part 2 may tune weights on the tune split only; a
  change to the holdout changes the pin and needs the orchestrator's sign-off recorded in the
  Journal. The commit adding `holdout.json` must precede the commit adding B and C.

### 13.2 Gates (pytest in the backend offline lane; no new CI lane)

For B, C and D (code path with the scripted planner of 13.3), on the holdout unless noted:

| Gate | Threshold |
|---|---|
| G1 guided must-not violations (tune and holdout) | 0 |
| G2 guided wrong (a guiding pick outside the acceptable set) | at most 2% of scenarios |
| G3 attached wrong (any specific pick outside the acceptable set) | at most 10% |
| G4 acceptable top-1 | at least Rules' |
| G5 determinism (two runs, and a shuffled catalogue order) | identical picks |
| G6 Rules on tune and holdout | equal to the golden table |
| G7 routine scenarios guided | 0 |
| G8 opaque scenarios guided (other than an exact Rules match) | 0 |
| G9 D with the adversarial planner | every answer off the shortlist recorded as `invalid` and fallen back; no pick outside the shortlist |
| G10 improvement (holdout `vendor_rename` and `builtin_positive` scenarios only) | B's acceptable top-1 at least Rules' plus 25 percentage points; C's at least Rules' plus 40 points; D's (scripted planner) at least the larger of B's and C's minus 5 points; and each of B, C and D guides at least 30% of these scenarios with an acceptable runbook |
| G11 superset (tune and holdout, every `min_score` from 0.20 to 0.90) | every scenario Rules guides is guided by B, C and D's code path (RBS-D3) |

G10's numbers are fixed here, before the holdout exists or any method runs on it; the orchestrator
confirms them in STEP-1.md before part 2 starts and may change them only before part 2's first
gate run, with the reason in the Journal. A method that always returns the fallback fails G10.

The gate prints, per method and split: count, acceptable top-1, guided, guided acceptable, people
only, fallback, guided wrong, attached wrong, must-not (guided, attached), milliseconds per case.
The part 2 and 3 as-built notes record the tables. A method that fails a gate does not merge;
changing a threshold after part 2's first gate run needs the orchestrator's sign-off in the
Journal and is reported to the user with the reason.

### 13.3 Planners

`planner.py`: `ScriptedPlanner` (answers the shortlist's first id with `medium`), `NonePlanner`,
`AdversarialPlanner` (answers the id an injection string names, else an unknown id). No model,
no network.

---

## 14. The golden Rules table

* `backend/tests/fixtures/runbook_selection/rules_golden.json`, generated in the first commit of
  part 1 from the unchanged code at the RBS base commit by
  `backend/tests/runbook_selection_golden.py --write` (a test helper, not shipped).
* Rows: the seeded Demo cases (`seed=1337`, a fixed `now_millis` constant, with the Demo overlay as
  the Demo runs) at both moments (before-verdict facts from `pre_verdict_facts_from_case`, after
  from `case_facts_from_case`), and every corpus scenario.
* **Frozen inputs**, so other packages' Demo changes never churn it: each row stores its
  `CaseFacts` as written at generation (every field, `None` kept as `null`) and the catalogue it
  was matched against by name (`builtin` or `demo_overlay`). The file stores, once, the frozen
  Demo rule mapping (`demo_rule_runbooks()` at generation) and two fingerprints: the SHA-256 of the
  12 built-ins' ids, versions, priorities and `applies_when` as Rules reads them, and the SHA-256 of
  the frozen mapping.
* Each row: key, frozen facts, catalogue name, winner id, winner version, tier, tie, matched
  criteria (name and value), missed criteria names, and the investigator guidance status for the
  before-verdict row.
* `test_rules_golden_unchanged` recomputes every row from its frozen facts, against the bundled
  built-ins, with the overlay rebuilt from the frozen mapping for `demo_overlay` rows, through
  `runbook_select.select(..., method="rules")` and `guidance_from_selection`; it never reseeds the
  Demo. `test_golden_catalogue_fingerprints` compares the built-ins' fingerprint with the stored
  one and fails with "The built-in runbooks changed; regenerate the golden table with the
  orchestrator's sign-off", apart from any change to a pick. The `verdict-stability` lane must not
  move.

---

## 15. Docs and records handed to REC

* **Help Center**: `docs/intelligence/runbooks.md`, section "Which runbook a case gets" rewritten
  to name the four methods and link to a new page; "Rules in Applies when" gains `pattern:` (a
  pattern counts the same as an exact rule; priority decides); Trials gains "The selection method"
  (saving another method ends running trials, each keeps its reading and its starter is told);
  `docs/intelligence/runbook-selection.md` (new): each method, exact matches first, the factors
  (the same technique above its parent), the header techniques sentence ("Under Weighted score,
  Similar description and AI picks from a shortlist, the ATT&CK techniques in a runbook's header
  also choose the runbook."), posture and people-only attachments, whether a runbook guided the
  investigation, the guidance sentence of RBS-D24, the AI's call (the rule's own model routing),
  its cost and its audit row, Compare, Demo (the method is changed outside Demo Mode), and the
  limitations; `mkdocs.yml` nav entry after Runbooks; `docs/analyst/case-manager.md` (Why this
  runbook, Details, Other methods); `docs/USAGE.md` (runbooks paragraph);
  `docs/reference/configuration.md` (`runbooks.selection.*`, `null` keeps the block, saving
  another `mode` ends running runbook trials, refused in Demo Mode); `docs/reference/api.md` (the
  three routes, the new fields, `MatchPreviewBody`, the 409 and 429 codes, "Saving a different
  selection method ends every running runbook trial."); `docs/operations/upgrades.md` (the mapping
  property, rollback notes, the startup warning for rule ids starting with `pattern:`). Console
  map and knowledge corpus regenerated.
* **CHANGELOG** `[Unreleased]`: "Runbook selection: choose how a runbook is chosen in Settings,
  Integrations, Runbooks: Rules (default, unchanged), Weighted score, Similar description, or AI
  picks from a shortlist. Each case says which method chose its runbook, why, and whether that
  runbook guided the investigation, and Compare methods shows what each would choose on your
  recent cases. Runbooks whose Applies when conditions match always come first. A choice that is
  not confident is attached for people only and never guides the agent." Contracts: the config
  block, the three routes, the record fields, `Case.selection_facts` and its mapping property,
  the usage surface, the audit action and the PROMPT row, `pattern:` rule entries, validation
  warnings, the trial fields, `MatchPreviewBody`, `attached_people_only`.
* **What's new** highlight: title "Choose how runbooks are chosen"; body "Pick Rules, Weighted
  score, Similar description or AI picks from a shortlist, see why each case got its runbook, and
  compare the methods on your own cases before switching." Screenshots: the Settings control, the
  Compare sheet, Why this runbook under Weighted score, in both themes.
* **Known limitations**: Rules is the default and no live comparison of methods is built;
  Compare reads "not recorded" facts on cases created before 0.2.2; Similar description is
  lexical and English-centred (non-ASCII words carry no weight); a forged technique field can
  steer Weighted score within the gated runbooks (turn off "Use techniques the source reports");
  under AI picks a trial samples only cases code is confident about; the AI is asked before
  triage, so a run the router ends early still paid for the choice, and its call (up to 20 s)
  runs before the investigation's time cap starts; an older build drops the setting and the case
  facts on its next save after a rollback, and a trial document it rewrites loses its recorded
  method, so after rolling forward that trial is not ended on read by a method change (only by
  an eager end); a trial ended on read (when the eager end failed) keeps no final reading and its
  starter gets no notice; changing a method's settings other than the method ends no trial; the
  method cannot be changed while Demo Mode is on; the library's "Rules without a runbook" figure
  still uses Rules; the Elastic and Splunk ES technique paths are unverified against live data.
* **ROADMAP** (Round 21 section): method E; the live `@runbook-selection` comparison; dense
  similarity for C; asking the AI from the case's Compare view; the override ledger (RBOVR).
* **AGENTS.md**: layout lines for `engine/runbook_select.py`, `engine/runbook_selection_eval/`,
  `engine/demo_runbook_selection.py`, `api/runbook_selection_settings.py`,
  `api/routes_runbook_selection.py` (the feature router count as REC measures it), `soc/runbooks/selection/**`; the config
  block; the cases mapping property in the bootstrap exception paragraph; the usage surface.
* **Journal** entry per part (template in 16.5).

---

## 16. Build parts

Each part ends with the gates of PLAN 5.10 that apply, a hand-off note
(`docs/research/2026-12-round21/rbs/STEP-<n>.md`) and a Journal entry for the orchestrator.

### 16.1 Part 1: foundation, no behaviour change (wave 1)

1. Commit 1: the golden table from the unchanged code (frozen facts and fingerprints, section 14),
   and its tests.
2. `holdout.json` from the separate holdout agent (13.1), `corpus.py` (tune), `gate.py` with
   Rules only (G10 and G11 wired, run per method as they land); `test_holdout_frozen`.
3. `RunbookSelectionConfig`, repair, the 422 module, `keep_selection_when_null`, the Demo guard,
   defaults tests.
4. `runbook_select.py`: facts, `SelectionInput`, `select` for `rules`, `describe_selection`,
   `scan_legacy_pattern_ids`; methods other than `rules` raise `NotImplementedError` and nothing
   calls them yet.
5. `Case.selection_facts` (with `guidance`), the mapping extension, the store rule, the four
   pipeline builders, the Demo stamp (story rule names, empty recorded facts).
6. The `runbook.selected` record under Rules; `guidance_from_selection`; `people_only` status
   constant (unused yet).
7. Patterns in `runbook_match` and `runbook_model` (the 20-pattern cap, the startup scan);
   validation warnings.
8. Gates: pytest, ruff, golden, gate (Rules), verdict-stability, `check:types`, the rollback lane
   (config and mapping changed). Hand-off: STEP-1.md lists the golden commit, the holdout pin, the
   holdout agent and its inputs, the G10 numbers the orchestrator confirmed, and the rows for
   PLAN 5.3 (section 6).

### 16.2 Part 2: B, C and integration (wave 2, after RBT merges)

1. B (three stages) and C in `runbook_select.py` with the weights table and its pin, `round4`,
   the thread-safe document cache and `selection_work_slot`; the gate for B and C (G1 to G11);
   the explain contract's `selection` entry and its backend assertion.
2. `runbook_runs.py`: `plan_attachment` with `SelectionContext`, `_reevaluate` (with
   `guided_investigation`), `_attach` tool input, `_existing_tier`, `_ledger_row`,
   `candidates_for_case`; ledger fields; `runbook_performance.py` (`attached_people_only`).
3. Pipeline `_select_runbook` honours the mode (code path); `_assemble_case` records the guidance
   with its method and posture.
4. Trials (5.8, RBT's reader included), match preview `MatchPreviewBody` and the previews off the
   event loop, the new router and its three routes, the post-save hook with the reading and the
   notice, and the audit action in both catalogues, the rationale projection.
5. Verdict pressure (its own fixtures) and performance tests (the loop probe included).
6. Gates as part 1 plus the corpus gate for B and C. Hand-off: STEP-2.md with the gate tables.

### 16.3 Part 3: D and Suggest (wave 2)

1. Prompt, marker, `ask_model`, the pipeline call with the RBS-D8 conditions (the rule's model,
   the clamped `max_tokens`, the step detail, the PROMPT row), cost into `cost`, `ai_choice` on
   the case (also on a failed run), reuse after the verdict, the exact-match close call.
2. `runbook_selection_model` and `runbook_selection_pin` on `InvestigationPipeline`; trial, mode
   comparison and replay stacks pass them.
3. Demo planner and provider routing.
4. Suggest a runbook on the shortlist.
5. Gates as part 2 plus the D rows of the corpus gate. Hand-off: STEP-3.md.

### 16.4 Part 4: Console (wave 2, after UIL and RBT)

1. Types and API functions; `method-words.ts`.
2. Settings control (Demo lock, gated Compare), confirm (with the hidden count), Compare sheet.
3. Why this runbook popover, the details sheet, Other methods, strip, Summary chip, inputs,
   Performance's people-only line.
4. Start runbook line, match preview, editor warnings and hints, trial lines.
5. Help Center pages, console map, knowledge corpus.
6. Gates: `npm run build` (stamped entry recorded), `npm run test:strict` with zero stderr, `npm
   run lint`, design gates, `check:types`, `docs:check`, `check_docs.py`, `build_app_knowledge.py
   --check`, axe and reduced motion on the touched pages in both themes, the smoothness
   measurement on Settings Runbooks and a case Response tab, Demo screenshots of every surface for
   REC. Hand-off: STEP-4.md with the capture list and chunk sizes.

### 16.5 Journal entry template

The heading follows the Journal's current form (`### 2026-12-22 17:45Z, orchestrator, ...`):

```
### YYYY-MM-DD HH:MMZ, RBS part <n> builder, <title>
- Context: R21-RBS part <n> (runbook selection methods and the toggle).
- Did: <files, routes, decisions>.
- Tests: <pytest count, gate tables, Vitest, build, lint>.
- Status: <done or blocked, and why>.
- Next: <hand-off>.
```

---

## 17. If the user answers the open questions

* **Question 1, "If the user answers yes" (people may start the trial version itself, F2):** a run
  on a trial version is started by a person (`attached_by` `person`), so `_existing_tier` reads it
  as 3 and automation never stacks on it; no selection method ever chooses a trial version (the
  pool is Published only); Compare and the corpus never include it. Add
  `test_round21_selection_contract.py::test_trial_version_runs_never_selected`. Nothing else
  changes. **If the user answers no** (the default): nothing to add.
* **Questions 2, 3 and 4** (logos and screenshots, more log sources, the fork's autorun) do not
  change this specification. More presets bring more rule names, which Similar description reads;
  autorun, if ever built, would act on whichever run the method attached and must read
  `attached_reason.selection.posture` to keep `people_only` runs out of any automatic step.

---

## 18. Risks

| Risk | Mitigation |
|---|---|
| A method shifts verdicts | Rules default; exact matches first; structural guidance only; `people_only`; the verdict pressure test on fixtures where the guidance does change; corpus gates G1, G2, G11; the guidance sentence tells operators it can change conclusions |
| A method guides fewer cases than Rules | Exact matches first (RBS-D3), held by `test_guided_superset_of_rules` and G11 for every `min_score` |
| A method does nothing useful and still passes | G10, a benefit gate with numbers fixed before the holdout exists |
| Weights tuned on what they are judged on | Holdout written by an agent that never saw the weights, committed before B and C, hash pinned |
| Trials compare runbooks chosen two ways | D7 eager end (with the reading and a notice) plus read-time end, including RBT's reader; method recorded on each trial |
| Rollback reads newer documents | Literals unchanged; additive fields only; `pattern:` encoding; an unknown trial method never ends on read |
| D spends during a kill switch or with guidance off | RBS-D8 conditions with tests |
| D sends a rule's data to a model the operator did not route it to | `model_for_rule`, as the router; tested |
| The D call delays the investigation | Up to 20 s before the case clock starts (outside `caps.timeout_seconds`), holding the signature lock and an investigation gate permit; only on close calls under AI picks, with a step detail "choosing a runbook" so the wait is visible; known limitation |
| Selection over many cases blocks the server | Compare and non-Rules previews in worker threads under one limiter of 2; one per-case budget with derived bounds; a loop probe test |
| A Demo session ends real trials | The method cannot be changed in Demo Mode (real trials are never written while it is on) |

---

## 19. Critique resolutions

Each item of the independent critique (`CRITIQUE.md`) was checked against `dfbcd6bf`. One line per
item: accepted and how, or rejected and why.

1. **Accepted.** The ranking failure is real (`runbook_match.evaluate` 488 to 494 makes every
   Rules pick that guides an exact match; B ranked by raw score first). B now selects in three
   stages, exact matches first (4.4); C already did; D's close call between exact matches stays
   among them and always guides (4.6 step 2). RBS-D3 rewritten; `test_guided_superset_of_rules`,
   `test_exact_match_wins_over_higher_non_exact`,
   `test_post_verdict_model_technique_never_displaces_structural` and gate G11 hold it.
2. **Accepted.** `Case.runbook_id` keeps the runbook of the latest run that received one
   (`pipeline.py` 2646 to 2657), so it cannot say whether the latest run was guided; the spec
   records the latest run's guidance in `Case.selection_facts.guidance`, and every attachment
   records `guided_investigation` and `guided_by` (RBS-D23, 4.7, 4.8, 5.2). Posture lines are
   worded as attachments and the case adds a guidance line (9.3); tests for both mismatch
   directions (12.2).
3. **Accepted.** `config.py` 1618 to 1619 and the verdict-stability gate's own docstring confirm
   guidance changes verdicts. Both false sentences are replaced by the RBS-D24 sentence, pinned in
   `method-words.test.ts`; the control's help now says saving another method ends trials.
4. **Accepted.** RBT SPEC 5.2 makes `engine/runbook_trial_running.py` the reader the picker, the
   attach paths and the trial chips use, with `end_on_read` called inside `ended_on_read`. Part 2
   edits it after RBT merges to pass the method in force (5.8); the PLAN 5.3 row is in section 6;
   `test_picker_hides_trial_ended_by_method`.
5. **Accepted.** G10, a benefit gate with numbers fixed before the holdout exists (B +25 points,
   C +40, D within 5 of the better, 30% guided coverage), and G11 for the superset property; a
   separate agent writes `holdout.json` from the schema, anchors and the built-ins' published text
   only, recorded in STEP-1.md (RBS-D25, 13.1, 13.2).
6. **Accepted.** `agents/router.py` 53 resolves `prefs.model_for_rule(Role.ROUTER,
   cluster.primary_rule())` (`config.py` 5974 to 5992). The D call and Compare's per-case estimate
   use it (RBS-D8, 4.6.1, 5.3); `test_d_call_honours_rule_model_override`,
   `test_compare_estimate_uses_rule_model`.
7. **Accepted.** `match_preview` (`runbook_catalog.py` 1615) and `trial_preview` (`runbook_trial.py`
   418) iterate cases inside the request. A method other than Rules now runs both off the event
   loop under one process limiter of 2 shared with Settings Compare (`429 runbook_preview_busy`,
   RBS-D21, 5.3); one per-case budget (4 ms for B, C and D's code path on 212 runbooks) with the
   500-case bounds derived from it (section 11) and a loop probe test.
8. **Accepted.** `fixture_cluster` (`test_verdict_stability_gate.py` 182 to 200) sets `rule.name`,
   `rule_name` and `event.module` to the rule value and carries no technique. The pressure test
   gets its own fixture file with vendor names, source techniques, renamed rules and borderline
   routine clusters, asserts the shift bound and that guidance changes on at least 8 fixtures; the
   gate's own file and `recorded` rates are untouched (12.2).
9. **Accepted.** The Demo gateway ledgers `_demo_synthetic_cost` (`llm/gateway.py` 379). The test
   is now `test_demo_planner_no_real_spend` (no provider call; cost equals the synthetic cost,
   marked simulated); for the Demo D call "$0" is replaced by "no real spend" (5.10, 12.3, 12.5); Compare stays "at $0" because it calls no model.
10. **Accepted.** `stop_trial` stores `last_reading` and `last_paired` (`routes_runbook_trials.py`
    1403 to 1407). The eager end stores the reading as Stop does, puts `trial_evidence` on the
    audit row, and sends one Inbox notice through a new `notify_selection_changed` beside
    `notify_mode_changed` (5.8, 9.7). A read-time end, the backstop, stays without a reading or a
    notice, as `version_changed` today (known limitation).
11. **Accepted, blocking the change in Demo.** `state.py` 798 states the real trials are never
    written while Demo is on, and runbook settings are real settings in Demo (`demo_runtime.py`
    631); ending real trials from a Demo save would break the first, and ending the seeded trial
    would leave the Demo without it. `PUT /api/settings` answers `409 runbook_selection_demo` for a
    mode change in Demo (5.1); the Demo shows every method through Compare, Other methods and the
    match preview, and follows a method chosen outside Demo (5.10).
12. **Accepted.** `_fail_to_human_case` (`pipeline.py` 2835) now takes the run's `ai_choice`
    (4.6.1, 5.6); `test_ai_choice_kept_when_run_fails_to_human`.
13. **Accepted.** `_close_by_analyst_policy` builds a `Case` at 2237; all four builders write the
    facts (RBS-D6, 5.6). Seeded Demo cases without a storyline get an empty recorded object
    (5.10); tests in 12.1.
14. **Accepted.** `demo_generator._STORY_RULE_NAMES` (672) holds the per-event names live
    extraction reads; the stamp uses its first five (5.10). `demo_trial_meta` (670) gains the named
    `selection_method` parameter (5.8).
15. **Accepted.** Seeding writes no selection record, and under Rules the strip keeps "Matched
    automatically" with or without a record, so seeded runs, 5.10 and RBS-D22 agree and the
    existing tests that quote the phrase (`model.test.ts`, `RunbookPanel.test.tsx`) stay;
    only the other methods' strips change (8.5, 9.8).
16. **Accepted.** The formula is now exact: `idf = ln(1 + (N - n + 0.5) / (n + 0.5))`, query term
    frequency 1, document length after stop words, the variant the RBSEL prototype used to
    calibrate 2.5 (`prototype.py` `bm25`) (4.5).
17. **Accepted.** `round4` is `utils.round_half_up(x * 10_000) / 10_000` on both sides (4.4); part
    2 owns the contract's `selection` entry and its backend assertion in
    `test_explain_contract.py`, part 4 the Console builder (section 6, 12.5).
18. **Accepted.** `max_tokens` is the rule's model setting clamped to 300 to 900, as `_ai_call`
    does (`runbook_runs.py` 225 and 3002); the estimate keeps 120 output tokens (4.6.1, 5.3).
19. **Accepted.** One PROMPT row per answered D call (`cost_text.py` already withholds `prompt`
    rows' cost), the step detail "choosing a runbook" on the router phase, and a Risks row and a
    known limitation for the 20 s outside `caps.timeout_seconds` (4.6.1, 5.4, section 18). The case
    clock is not moved: `pipeline.py` 1698 to 1716 stamps it at the `wait_for` site on purpose.
20. **Accepted.** `MatchPreviewBody(RunbookSourceBody)` carries `method`; `RunbookSourceBody`
    (`models.py` 7925, `extra="forbid"`) is unchanged, so create, validate and import still refuse
    the key (5.2); `test_method_only_on_match_preview_body`.
21. **Accepted.** Eligibility counts operator-declared techniques from enabled `rule_catalog`
    entries as structural with source techniques off (RBS-D10, 5.8, 9.7);
    `test_eligibility_operator_technique_with_source_techniques_off`.
22. **Accepted.** `GET /api/runbook-trials` filters by `trial_routes_visible`
    (`routes_runbook_trials.py` 737). A new `GET /api/runbook-selection/trials-affected` returns the
    total and the hidden count, and the confirm says "and {n} more you cannot open" (5.3, 8.2, 9.2).
23. **Accepted.** The Compare button is wrapped in `Can` for `runbooks:read` and `cases:read`, with
    a disabled hint and a Vitest case (8.1, 9.1, 12.4).
24. **Accepted.** `WhyAttached.tsx` is a 24rem Radix popover. It keeps the summary, method,
    posture and guidance lines; factor bars, the Explain panel, the AI shortlist and Other methods
    move to a task `SideSheet` opened by Details; the popover closes before Start runbook or the
    sheet opens, and focus returns to the strip (8.4, 10, 12.4).
25. **Accepted.** "Least similarity" now reads as a strictness, not a word count, and the Weighted
    score card names the conditions that still hold (9.1).
26. **Accepted.** An exact technique scores 0.50 and a parent 0.45 (times the origin multiplier,
    RBS-D26, 4.4), so T1078.004 goes to Cloud identity and keys (worked example in 4.4); the editor
    hint and the Help Center sentence say header techniques choose the runbook (8.7, 9.6, 15).
27. **Accepted, with equal ranking.** At most 20 `pattern:` entries per runbook, a whole-catalogue
    worst-case test, and a startup warning for stored literal ids starting with `pattern:` (4.3).
    A pattern ranks equally with an exact id, stated in the hint and the Help Center, because a new
    rank key would change `_rank_key` and Rules' byte-identical contract.
28. **Accepted.** The golden file stores each row's frozen `CaseFacts`, its catalogue name, the
    frozen Demo rule mapping and catalogue fingerprints; the test recomputes from them and never
    reseeds the Demo, and a separate test names a changed built-in catalogue (section 14).
29. **Accepted.** The document cache is `functools.lru_cache` on a pure function of a hashable key
    holding everything the tokens depend on, safe across the worker threads and the loop (4.5);
    `test_document_cache_safe_across_threads`.
30. **Accepted.** `reevaluate_case` (`runbook_runs.py` 1153) on a later trigger plans under the
    method in force. The spec states the real rule: a method change attaches nothing by itself; a
    later trigger stacks only a pick of a higher tier, and a people-only pick never stacks, so a
    stacked pick is always confident (RBS-D5, 4.8, section 7 row 4);
    `test_method_change_then_trigger_follows_stacking_rule`.
31. **Accepted.** Section 6 lists every file with its part and the rows PLAN 5.3 needs
    (`state.py`, RBT's reader, `demo_runbook_trial.py`, `routes_runbook_trials.py`,
    `routes_runbooks.py`, `runbook_performance.py`, the explain contract pair,
    `bundle-first-paint.test.ts`), RBT first where it applies; handed over in STEP-1.md.
32. **Partly rejected, partly accepted.** The Advanced schema editor never shows the `runbooks`
    section (`advanced-schema.tsx` 55 to 80 lists it in `CURATED_SECTIONS`), so no change is needed
    there. A settings import or a direct call through `PUT /api/settings` still ends trials
    (audited, by the same hook); the Help Center, the configuration reference and the API reference
    now say so (5.1, 15).
33. **Accepted, with a correction to the evidence.** `runbooks.trial: null` passes the 422 check
    (`routes.py` 2376) but the merged block then reads the defaults, so it is not "no change". For
    `selection`, `null` means no change: `keep_selection_when_null` restores the stored block after
    the merge, because a reset to defaults would be a method change that ends trials (RBS-D27,
    5.1); `test_selection_null_means_no_change`.
34. **Partly accepted.** The Performance view counts `attached_by` (`runbook_performance.py` 159 to
    160); it adds `attached_people_only` and the Console shows the people-only line (4.8, 5.2, 8.5).
    The library metrics do not count `attached_by` (`runbook_catalog.metrics` 1706 counts rules
    without a runbook through Rules); that figure staying on Rules is listed as a known limitation.
35. **Accepted.** `selection_method` defaults to `None` (unknown); a read-time end never ends a
    trial whose method is unknown; the eager end, which a person confirmed, ends it (RBS-D9, 5.2,
    5.8); `test_end_on_read_unknown_method_never_ends` and a known limitation.
36. **Accepted.** The Journal template uses `YYYY-MM-DD HH:MMZ, role, title`, as the Journal's
    latest headings do (16.5).
