# RBSEL: how the agent chooses a runbook, and three better ways to do it

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Research for Round 21, item 1 ("a better approach to select the runbook; research and develop
3 or 4 approaches, then add a toggle between them in the app"). Read only: nothing in the
repository was edited. Evidence comes from the code at `dfbcd6bf` (origin/Testing), the shared
seeded Demo, an offline prototype run against the Demo's 80 cases, and outside sources (section 11).

Screenshots were taken at device scale 2; two are kept under `img/`. The prototype scripts and
their output stayed in the research area and are not in the repository. State changes in the shared Demo: one
sign-in session for the Admin account, and about 31 reads of `GET /api/cases/{id}/events` (one per
distinct rule value, to collect event rule names), each of which may write a coalesced
`case.events_viewed` audit row in the Demo. Nothing was attached, started or saved.

---

## 0. Summary in one screen

* **Today a runbook is chosen by one pure, deterministic matcher** (`backend/app/engine/runbook_match.py`):
  every criterion a runbook's Applies when states must match (each criterion is any-of); the
  winner is the highest tier (3 rule, 2 technique, 1 other, 0 fallback), then priority, then the
  number of matched criteria, then the newest publish, then the id. It runs twice: before the
  investigation, to pick the investigator's trusted guidance (`agents/investigator.py`
  `select_investigator_runbook`), and after the verdict, to attach a checklist to a case that
  needs a person (`engine/runbook_runs.py` `reevaluate_case`). It costs nothing and explains
  itself ("Matched rule LP-ES-RISK-1006").
* **It is exact to the point of brittleness.** On the Demo's 80 cases, the 12 built-in runbooks
  without the Demo's rule-name overlay choose a specific runbook for **1 case of 80**; 79 fall
  to Generic incident. The Demo only looks right because `engine/demo_runtime.py` injects 48 hand
  written rule values into the built-ins. No built-in uses `applies_when.mitre`, so the technique
  tier is never used; techniques are pending before the verdict anyway; 7 rule ids are shared by
  two built-ins and decided by a fixed priority; and module names such as `nginx` match every
  web-server cluster (section 2).
* **SOAR products route the same way, with two extra layers** (section 3): a classification
  step that maps vendor alerts to a canonical type (Cortex XSOAR incident types, Google SecOps
  alert types, Splunk SOAR labels), `contains`/`starts with` operators on rule names (Microsoft
  Sentinel automation rules), an explicit order and a catch-all fallback. Machine learning shows
  up as **recommendation** (similar incidents, guided response), not as hard routing.
* **Four selection methods for the toggle** (section 5): **A. Rules** (today, unchanged, the
  default), **B. Weighted score** (structured features with per-factor explanations, $0),
  **C. Similar description** (lexical retrieval between the detection's name and techniques and
  each runbook's text, $0, optional embeddings through the gateway), **D. AI picks from a
  shortlist** (code shortlists 2 to 5 runbooks, one gateway call chooses one or none, only on
  close calls, deterministic fallback). **E. What analysts used** (precedent) is designed but
  deferred until the override ledger from RBOVR exists.
* **Prototype on the Demo** (built-ins without the overlay, facts as they stand before the
  verdict): Rules 2 of 80 agree with the Demo's own mapping (12 of 80 counting defensible
  alternatives); Weighted score 17 (27); Similar description 62 (74); the two fused 68 (73).
  Similar description fails on opaque ids without a name and on routine telemetry; it needs a
  floor and structural gates (section 6). Synthetic data: directional evidence only.
* **Security is the design driver, not cost.** Every method only ever chooses among Published
  runbooks (#9); the selected text then becomes trusted guidance that can change the verdict
  `decide()` reads. So any method other than Rules guides the investigator only when its choice
  is confident and structurally consistent; otherwise its choice is attached for people only.
  Selection never calls or changes `decide()` (#3).
* **Recommendation** (section 9): build a shared selector contract and the read-only
  **Compare methods** preview first, then B, then C, then D; keep **Rules** as the default for
  this round; evaluate with an offline corpus lane in CI and a live comparison on the Round 17
  trial machinery (reserved id `@runbook-selection`, like `@investigator-logs`) before any default
  changes.

---

## 1. How a runbook is chosen today

### 1.1 The catalog

* **What can be chosen.** `runbook_match.matchable_catalog`: every built-in that no Published
  operator copy replaces, plus the live (Published) version of every operator runbook. Drafts,
  versions in review, trial versions and retired runbooks never match. The pipeline reads it through
  `RunbookCatalogProvider` (`agents/pipeline.py`); a read failure gives no runbook at all
  (`library_unavailable`), never a partial catalog in which a replaced built-in could stand in for
  its operator copy.
* **The built-ins.** Twelve files under `backend/app/runbooks/library/`. Each has front matter with
  `applies_when`, `priority` (0 to 100), a top-level `mitre` list (documentation and retrieval only)
  and `retrieval_queries`. None sets `applies_when.mitre`, so every built-in other than Generic
  incident is a pure rule-id runbook (tier 3 or nothing).

| Built-in | Priority | Rule ids | Top-level mitre | Entity types |
|---|---:|---:|---|---|
| ransomware-destructive | 92 | 5 | T1486, T1490 | any |
| data-exfiltration | 88 | 5 | T1041, T1567 | any |
| privileged-misuse-insider | 85 | 1 | T1078.003 | any |
| compromised-account | 84 | 2 | T1078 | any |
| cloud-identity-keys | 82 | 6 | T1078.004, T1552 | any |
| web-application-attack | 80 | 11 | T1190 | any |
| scanning-reconnaissance | 75 | 8 | T1595, T1046 | any |
| malware-endpoint | 70 | 4 | T1204, T1059 | host, ip |
| brute-force-password-spray | 50 | 8 | T1110 | ip, user, host |
| phishing-suspicious-email | 45 | 5 | T1566 | ip, user |
| suspicious-outbound | 40 | 3 | T1071, T1571 | ip, host |
| generic-incident | 0 | `always` | none | any |

### 1.2 The matcher (`engine/runbook_match.py`, pure, $0)

* **Facts.** `CaseFacts`: rule values, entity kinds, severity band, source ids and types, verdict,
  status, tags, event count, techniques. `None` means "not known yet". Two builders:
  `case_facts_from_cluster` (before the investigation: verdict, status, tags and techniques pending;
  techniques only if the caller passes them, and the pipeline never does) and
  `case_facts_from_case` (after the verdict).
* **Applies when.** `rule_ids` exact string equality (case sensitive); `mitre` equal or the runbook
  names the parent of the case's sub-technique, both held to the `T####(.###)` grammar because
  `Case.mitre` is model output that logs can steer; `entity_types`; `severity_at_least` on the
  ladder info < low < medium < high < critical; `sources` by id or `type:<SourceType>` (fails
  closed without the type map); `verdicts`, `statuses`; `any_tags` case-insensitive;
  `min_event_count`; `always` (the fallback).
* **Pending facts.** A pending `mitre`, `any_tags`, `severity_at_least` or `min_event_count` is
  tolerated only behind a rule match; a pending `verdicts` or `statuses` always blocks, so a runbook
  conditioned on an outcome never steers the investigation that produces it (#3, #9). A runbook with
  no criterion never matches automatically.
* **Ranking.** Tier (3 when `rule_ids` matched; 2 when `mitre` matched and the runbook names no
  rules; 1 other criteria; 0 fallback), then `priority`, then most matched criteria, then the newest
  `published_at` (built-ins count as oldest), then id ascending. A tie that reaches the id rule is
  flagged (`MatchExplanation.tie`).
* **Explanation.** `MatchExplanation {tier, matched[], missed[], tie}` with bounded values, worded by
  `describe_explanation` ("Matched rule ssh_auth_failed and technique T1110."). Measured cost:
  0.12 ms a case with the 12 built-ins, 4.9 ms a case with 504 runbooks (prototype timing).

### 1.3 Moment one: the investigator's guidance (before the verdict)

`InvestigationPipeline._select_runbook` (`agents/pipeline.py`) calls
`select_investigator_runbook` (`agents/investigator.py`) with the cluster's facts, its severity band
and source types, and on a re-investigation the stored case's tags.

* A tier 1 to 3 winner within `runbooks.investigator_guidance_max_chars` (6,000 by default) is
  rendered by `render_runbook_prompt` into the TRUSTED `<<<RUNBOOK>>>` block, and its
  `retrieval_queries` become the `runbook:1..n` retrieval groups (`agents/graph.py`).
* The fallback (tier 0) is named and recorded but never given to the investigator: the code comment
  records that, as trusted guidance, it "shifted the verdict mix of every investigation away from
  FALSE_POSITIVE". Guidance demonstrably changes verdicts.
* Statuses `matched`, `fallback`, `no_match`, `guidance_off`, `runbooks_off`, `library_unavailable`,
  `selection_failed`, `over_budget`, each recorded on the `runbook.selected` DECISION audit row (actor
  `runbook_selector`) with the explanation (`RunbookGuidance.selection_payload`). The case rationale
  reads that row as the run boundary.

### 1.4 Moment two: attachment for people (after the verdict)

`runbook_runs.reevaluate_case` runs after the deterministic decision is applied and saved
(`_maybe_attach_runbook`), and after status moves, tag changes, reopen and escalate. It attaches only
to a case that needs a person (`attachment_blocked`: never to an automatic close, including one in its
objection window), under a per-case attach lock, through `plan_attachment`:

* the winner attaches when the case has no run;
* with runs already there, only a strictly higher tier attaches (never the fallback), and a run a
  person chose (`attached_by` `person` or `suggestion`) counts as tier 3, so automation never stacks a
  runbook on a person's choice;
* idempotent per case and runbook, even after an abandoned run (#4).

The run stores `attached_by` (`rule`, `fallback`, `person`, `suggestion`) and the explanation as
`attached_reason`; the month ledger (`stores/runbook_runs.py`, `RunbookLedgerRow`, 13 months) keeps
`attached_by`, status, durations and skipped steps.

### 1.5 What people see

* **Response tab** (`webui/src/soc/pages/casedetail/RunbookPanel.tsx`, `soc/runbooks/run/*`): the
  run's title and version, "Matched automatically", **Why attached**, progress, the **Next step** card
  and the phase tabs (shots 10, 11).
* **Why attached** (`run/WhyAttached.tsx`): the stored explanation, every criterion checked, the
  pinned version, "How matching works", and "Matching never changes the verdict, the status or the
  close decision" (shot 11).
* **Summary** Response module with "Open runbook" and the next step (shot 15).
* **Start a runbook** picker (`run/StartRunbookDialog.tsx`, `candidates_for_case`): the AI's last
  suggestion, the best match with its explanation, other matches, the fallback, then every other
  published runbook alphabetically (shot 13).
* **Suggest a runbook** (`suggest_runbook`, `runbooks.ai_suggest`): on click, one gateway call
  (`Role.CHAT`, surface `runbook`) over the published runbooks' titles, summaries and Use when
  (trusted) and the case values fenced as untrusted (`agents/prompts.build_runbook_suggest_messages`).
  The pool is sorted by title and cut at `SUGGEST_MAX_CANDIDATES = 40`. The answer is validated against
  the pool, remembered for an hour per person in process memory, and never attached by itself. In Demo
  it picks the first candidate in the list ("Demo suggestion: the first published runbook in the
  library that is not attached yet").

### 1.6 What authors see

* **Applies when** chips and the "How matching works" help (`editor/AppliesWhenEditor.tsx`; shot 22).
* **Which cases would this match?** (`POST /api/runbooks/match-preview`,
  `runbook_catalog.match_preview`): over the last 500 cases of 30 days, "Gets it", "Another wins"
  (named) and "Near misses" (one criterion failed, never the rule list). Pure read (shot 21).

### 1.7 Trials (Round 17 and 19)

`engine/runbook_trial.py` matches a version in review **as if published**
(`trial_matchable` stamps it published at the trial's start; `as_published_catalog` swaps it in and
removes the built-in it replaces). A case is in the trial's population when the matcher, on the facts
as they stood before the verdict (`pre_verdict_facts_from_case`), picks the trial version at tier 1 or
higher (`population_match`). `pre_verdict_blocker` refuses a version that can never guide a new case
(fallback, no criteria, outcome criteria, or pending criteria without rules). The separate
investigation runs on an isolated stack through the gateway on the `runbook_trial` surface. The same
machinery runs the Round 20 investigator log access comparison under the reserved id
`@investigator-logs` (`engine/investigator_mode_trial.py`), which is the pattern section 8 reuses.

### 1.8 Settings

Settings, Integrations, Runbooks (`webui/src/soc/pages/settings/runbooks.tsx`; shot 30):
Runbooks enabled, Attach the matching runbook (`auto_attach`), Attach Generic incident when nothing
matches (`fallback`), Guide the agent with the matching runbook (`investigator_guidance`), the guidance
limit, Use Published runbooks in retrieval (`rag_corpus`), Offer Suggest a runbook, Offer Draft note,
publishing rules and Trials. The "Runbooks on cases" caption reads "Matching is deterministic, and
each case says why its runbook was attached." `RunbookConfig` (`backend/app/config.py`) repairs a
stored block on load and `api/routes._reject_out_of_range_runbooks` answers 422 on bad writes.

### 1.9 Demo

`engine/demo_runtime.overlay_demo_runbooks` adds the Demo's rule values to the built-ins that cover
them: 48 mappings (`DEMO_STORY_RUNBOOKS` per storyline and the native rule of each Demo source, plus
`DEMO_EXTRA_RULE_RUNBOOKS`). Two operator runbooks the library shows (`brute-force-tuned`,
`phishing-sender-checks`) are display-only and left out of the Demo's published catalog
(`engine/demo_runbook_trial.py`), and the trial runbook `scanner-triage-tuned` is in trial.

### 1.10 Screenshots of the current behaviour

| File | What it shows |
|---|---|
| `10-response-tab-data-staging.png` | CASE-000039 (rule `LP-ES-RISK-1006`, T1048, "Insider data staging"): Response tab with "Privileged access misuse and insider activity", Matched automatically, the Next step card |
| `11-why-attached-popover.png` | Why attached: "Matched rule LP-ES-RISK-1006. Matched on a rule" |
| `13-start-runbook-picker.png` | Start a runbook on the same case: "Fallback: no other runbook matched this case", then an alphabetical list with Data exfiltration fourth and no hint it fits |
| `14-summary-next-step.png`, `15-summary-response-module.png` | Summary: the AI summary describes data sent to an external file-sharing service, while the Response module shows the insider misuse runbook |
| `20-runbook-data-exfiltration.png` | Data exfiltration's Applies when: five rule ids no Demo source raises |
| [img/rbsel-match-preview-data-exfiltration.png](img/rbsel-match-preview-data-exfiltration.png) | "Which cases would this match?": Gets it 0, Another wins 0, Near misses 0 of 80 Demo cases, although 6 cases are exfiltration-tactic |
| `21-match-preview-privileged-misuse-insider.png` | The insider runbook gets 5 cases, all through the Demo overlay |
| `22-how-matching-works.png` | The ranking rules as the editor explains them |
| `23-operator-copy-brute-force-tuned.png` | An operator copy of a built-in with the same rules and priority, not marked as replacing it |
| `30-settings-runbooks.png` | Settings, Runbooks today |

---

## 2. Weaknesses, with concrete examples

**W1. Exact, case-sensitive rule identity, written for one stack.** The built-ins name rule values
such as `sshd`, `winlogon`, `cloud_iam_anomaly` or `impossible_travel`. Real detections arrive as
`LP-ES-RISK-1002` (Splunk ES), `LP QRadar: remote access brute force`, `100122` (Wazuh local rule),
`RDP-BRUTEFORCE`, `Entra ID Protection: password spray against privileged account`. Offline
(the prototype's `analyse.py`, not in the repository), the plain built-in catalog chooses a specific runbook for **1 of 80**
Demo cases before the verdict and **1 of 80** after it; 79 get Generic incident. Even
`IMPOSSIBLE-TRAVEL` misses `impossible_travel` on case and punctuation. The Demo hides this with 48
injected mappings. An operator must hand-copy every rule name of every source into every runbook.

**W2. Techniques never help.** No built-in sets `applies_when.mitre` (tier 2 is unused by the shipped
library), and before the verdict the cluster's techniques are pending because the pipeline never
extracts the ones the source asserted. The Demo's events carry them (a syslog alert for
`RDP-BRUTEFORCE` has `mitre="T1110,T1021.001"`; Splunk and Wazuh alerts carry `T1078`, `T1048`,
`T1190`), and the operator's own rule catalog (`Preferences.rule_catalog`, `RuleSpec.mitre`) declares
techniques per rule name, which Round 19's events routing already reads (`_rule_signal`). Neither
reaches the matcher.

**W3. Module names over-match.** `nginx` and `apache` in Web application attack, `suricata` in
Scanning and reconnaissance: every cluster from those modules gets that runbook. CASE-000078, an Event
activity cluster on `nginx`, matches Web application attack.

**W4. Overlaps decided by a fixed number.** Seven rule ids sit in two built-ins: `postfix`,
`roundcube_login`, `mail_auth` (Brute force 50 beats Phishing 45, so every mail phishing case gets the
brute force checklist), `suricata_mail` (Phishing 45 beats Suspicious outbound 40),
`impossible_travel` and `identity_signin` (Compromised account 84 beats Cloud identity 82, so a cloud
key compromise never gets the cloud runbook), `suspicious_web_shell_execution` (Web 80 beats Scanning
75). The case's own content (entity kind, techniques, name) is never consulted to break the tie.

**W5. Silent tie-breaking for operator copies.** `brute-force-tuned` (shot 23) was derived from the
built-in with the same rules and priority and is not marked as replacing it. In the Demo it is
display only, but in a deployment where an author publishes such a copy, the two tie on tier,
priority and matched count and "newest published" picks the copy on every case. No tie is flagged
(the tie flag is only set when the id rule decides), and the built-in still appears in pickers.

**W6. A yes or no, without confidence.** The matcher cannot say "Data exfiltration almost fits".
Near misses exist only in the editor's preview. On CASE-000039 the picker offers "Fallback: no other
runbook matched this case" and an alphabetical list (shot 13).

**W7. Confident explanations of debatable picks.** CASE-000039 (`LP-ES-RISK-1006`, techniques
T1048 and T1530, event name "Insider data staging", AI summary "sent far more data than usual to an
external file-sharing service") gets Privileged access misuse through the overlay; Data exfiltration
matches 0 of 80 Demo cases (shot 21). The explanation says "Matched rule LP-ES-RISK-1006", which is
true and uninformative.

**W8. The AI help does not scale and is not part of selection.** Suggest a runbook is click-only; its
pool is the first 40 titles alphabetically, so in a library of 200 runbooks most are never offered;
the Demo answer is the first title in the list for every case; and the suggestion memory is lost on a
restart.

**W9. Trials inherit the brittleness.** A trial's population is the matcher's: a technique-only
runbook is refused (`never_matches_before_verdict`), and a version keyed on a vendor's rule names
samples only that vendor's cases.

**W10. What is right today.** It is free, deterministic, replayable, fail-closed, explains itself in
words a person can check, never elevates unpublished text, never feeds the fallback to the
investigator, treats rule values as untrusted strings that are only compared for equality, and never
reads or writes the decision. Every new method must keep all of that.

---

## 3. How SOAR products and the literature choose playbooks

### 3.1 Products

* **Microsoft Sentinel.** Automation rules have triggers (incident created or updated, alert
  created), conditions and actions; conditions test incident properties, entity properties and the
  analytics rules that produced the incident, with `equals`, `contains`, `starts with` and `ends with`
  operators (a condition "Analytic rule name Contains Brute force attack against a Cloud PC" is the
  documented example). Rules run sequentially by an explicit **Order** number, later rules see the
  changes of earlier ones, and an action **Run playbook** calls a playbook. Equal order numbers run in
  random order. [1][2]
* **Cortex XSOAR.** A **classifier** maps each ingested event to an **incident type**; a mapper fills
  incident fields; **pre-process rules** run top to bottom and only one applies per incident; each
  incident type has a **default playbook** and a "Run playbook automatically" switch. Unclassified
  events go to a default type. Separately, `DBotFindSimilarIncidents` scores past incidents for
  similarity (categorical, text and indicator features) to help an analyst, without training. [3][4][5][6]
* **Splunk SOAR.** Playbooks "operate on" container **labels**; an active playbook set to run
  automatically runs on every container with its label, and narrower routing needs a parent playbook
  with a decision block. [7][8]
* **Google SecOps (Siemplify).** Playbook **triggers** by Alert Type (the rule generator), Product
  Name, Custom Trigger (conditions such as "alert name includes"), Custom List, Network Name, Tag and
  All. Google's guidance orders them by priority: event-specific (1), product-specific (2), then a
  catch-all fallback playbook at the lowest priority (3). [9][10]
* **Tines.** Webhook rules filter events; a common pattern is a lookup resource that maps known alert
  names to the story to run, then **Send to Story**. [11]
* **Swimlane Turbine.** Markets an "intelligent rules engine" that routes alerts to predefined
  playbooks; no technical detail or independent evaluation is published. [12]

**What the products share.** Hard routing is deterministic: a canonical type (incident type, alert
type, label, story name) is derived from vendor fields once, routes are ordered explicitly, string
operators beyond equality exist, and a catch-all comes last. Machine learning is used beside routing,
to recommend (similar incidents, guided response), with a person confirming. That supports keeping
Rules as the default and giving learned methods an advisory posture unless their choice is confident.

### 3.2 Literature

* **Case-based reasoning.** "Similar problems have similar solutions": retrieve, reuse, revise,
  retain (Aamodt and Plaza 1994) [13]. Incident response work applies it to reuse past responses,
  for example with description logic (2014) [14]; Kraeva and Yakhyaeva (2021) recommend playbooks
  with metric learning over incidents [15].
* **Similarity learning in SOAR.** AI4SOAR (ARES 2024) matches incoming alerts to playbooks with
  similarity learning on the Shuffle SOAR platform, demonstrated on SSH brute force [16]. IC-SECURE
  (2023) recommends the next playbook module from alert data and the partial playbook (precision@1
  above 0.8 reported) [17]. A Palo Alto Networks patent learns incident-specific playbooks from
  analysts' actions on similar incidents [18].
* **Guided response at scale.** Microsoft's Copilot for Security Guided Response retrieves similar
  historical incidents, recommends a triage class and containment actions, and released GUIDE, 13
  million evidences across 1 million incidents labelled by customer analysts [19].
* **Retrieval and fusion.** BM25 remains a strong lexical baseline [20]; Reciprocal Rank Fusion
  (Cormack, Clarke and Büttcher 2009) merges rankings from different systems without training and
  beat Condorcet fusion and learned rankers on LETOR [21]. Learning to rank learns weights from
  labelled preferences [22], which needs the labels RBOVR proposes to collect.
* **LLM choosing among options.** Retrieval first, then a model choosing among retrieved
  candidates, reduces hallucinated choices (Gorilla, retrieval-aware tool selection) [23]. Text a
  model reads can carry instructions (indirect prompt injection, Greshake et al. 2023) [24], so the
  candidate set and the output must be constrained by code.

---

## 4. The common contract every method must keep

### 4.1 One selector interface

```
select(facts: SelectionFacts, catalog: tuple[MatchableRunbook, ...], cfg) -> Selection
Selection = {
  method: "rules" | "scored" | "similar" | "ai_shortlist",
  winner: MatchableRunbook | None,
  tier: 0..3,               # same meaning as today, so plan_attachment's stacking rule holds
  posture: "guides_agent" | "people_only" | "fallback" | "none",
  explanation: MatchExplanation + method_detail,   # factors, shared terms, runner_up, ai
  ranked: top 5 with scores,                        # for the picker and Compare methods
}
```

Called from the same two places as today (`_select_runbook` before the investigation,
`plan_attachment` after the verdict), from the match preview, the trial population check and the
Compare methods preview. Pure for A to C; D wraps a pure shortlist around one gateway call.

### 4.2 Invariants (all methods)

1. **Published only** (#9): candidates are `matchable_catalog` entries; trials use
   `as_published_catalog`. No method can elevate a draft, an in-review or trial version, or AI text.
2. **Hard gates stay hard.** A criterion a runbook states and the case contradicts with a known value
   excludes it: entity types, severity, sources, verdicts, statuses, tags, event count. A pending
   verdict or status still blocks before the verdict. Only rule ids and techniques become graded
   evidence in B to D. So an operator's "only for source X" is never overridden by similarity.
3. **The fallback never guides the investigator**, in every method.
4. **Advisory posture for uncertain picks.** A pick that does not clear the method's bar, or clears
   it without structural agreement (rule identity, an operator-declared or source-asserted technique,
   or a shared tactic), attaches for people as `people_only` and gives the investigator no runbook.
5. **The stacking rule holds.** `tier` keeps today's meaning (3 a rule identity matched, 2 a
   technique, 1 other evidence), so automation still never stacks a runbook on a person's choice.
6. **Recorded, not recomputed.** The `runbook.selected` row and the run's `attached_reason` record the
   method, the posture, the factors or terms, the runner-up and, for D, the model's answer; the case
   always explains the selection it actually made, even after the method changes.
7. **Never reads or writes the decision** (#3). Selection reads facts; `decide()` stays
   byte-identical. (Guidance can still change the verdict the model returns, exactly as today; that is
   why the default stays Rules and switching is evidence-led.)

### 4.3 Better facts, shared by B to D (and offered to A)

* **Operator-declared techniques and descriptions.** For each rule value that names a
  `Preferences.rule_catalog` entry, its `mitre` and `description` are trusted facts (the operator wrote
  them). This is XSOAR's classifier step done with an existing screen.
* **Source-asserted techniques before the verdict.** Read from a fixed list of fields on the cluster's
  member events (ECS `threat.technique.id`, Elastic alert rule threat fields, Wazuh `rule.mitre.id`,
  Splunk ES annotations, the Demo's `mitre`/`mitre_technique_id`), held to the technique grammar,
  bounded to 20, labelled `source_asserted` (log-derived, weighted below operator-declared).
* **Normalised rule identity** for comparison in B to D only: case-folded, runs of non-alphanumerics
  collapsed (`IMPOSSIBLE-TRAVEL` equals `impossible_travel`). Rules mode keeps exact equality so no
  existing deployment's attachments change on upgrade.
* **Technique vocabulary** from the bundled ATT&CK corpus (`backend/app/threat/mitre_techniques.json`,
  697 techniques with names and tactics): trusted text that bridges opaque rule ids to runbook words
  (T1048 gives "Exfiltration Over Alternative Protocol", tactic Exfiltration).

### 4.4 Common surfaces

* **Audit** (#2): the existing `runbook.selected` row gains `method`, `posture` and `method_detail`;
  a selection method change writes the settings row (`settings.updated` with before and after) plus a
  dedicated `runbooks.selection_changed` row so charts can mark the date.
* **Ledger**: `RunbookLedgerRow` (extra allowed) gains `selection_method`, so Performance and metrics
  can split runs by the method that attached them.
* **Storage** (#12): configuration in `Preferences.runbooks`; explanations inside existing run and
  audit documents; E's prior, if built, one KV document. No index, table or dependency.

---

## 5. The approaches

### A. Rules (today; kept as the baseline and the default)

* **Algorithm.** Unchanged `runbook_match.match`. Optional, separately authored additions that change
  nothing for existing runbooks: a `rule_patterns` criterion (anchored globs such as
  `LP QRadar: *brute force*`, matched case-insensitively, bounded and linear-time, the same rule as
  `rule_ids` for tiers) and a warning in the editor when two Published runbooks share a rule id
  (W4, W5) or a copy duplicates a built-in without replacing it.
* **Inputs.** As today. **Explanation.** As today. **Cost** $0. **Latency** 0.1 to 5 ms.
* **Determinism and replay.** Fully deterministic given the catalog snapshot.
* **Demo.** Unchanged, with its overlay.
* **Failure modes.** W1 to W9.
* **Trials.** Unchanged.
* **Offline evaluation.** The baseline row of every comparison.
* **Security.** Equality on untrusted strings; patterns are author-written and bounded (no regex
  backtracking: globs compiled to a linear matcher like the Logs grammar's `evaluate`).

### B. Weighted score

* **Algorithm.** For each runbook that passes the hard gates (4.2), sum bounded factors and take the
  best runbook if its score clears `min_score` (default 0.40), otherwise the fallback:

| Factor | Value | Source of truth |
|---|---:|---|
| Rule identity, normalised equality or `rule_patterns` | +0.60 | runbook `rule_ids` |
| Technique exact, or runbook names the parent | +0.50 | case technique against Applies when `mitre` plus top-level `mitre` |
| Same technique family (T1078 against T1078.004) | +0.35 | as above |
| Shared tactic only | +0.15 | ATT&CK corpus |
| The technique was source-asserted or model output, not operator-declared | factor x 0.8 | event fields, `Case.mitre` |
| Entity kind fits a stated list | +0.08 | Applies when |
| Source type or id stated and matched | +0.08 | Applies when |
| Severity stated and met | +0.04 | Applies when |
| Priority as a tie prior | + priority / 2,000 (at most 0.05) | runbook |

  With these values one operator-declared exact technique clears the bar on its own; a
  source-asserted one (0.40) clears it only together with the priority prior or another factor, and a
  shared tactic never does.

  Each factor counts once (the best technique match, not a sum over techniques, so a runbook listing
  40 techniques gains nothing over one listing 2). Ties within 0.01 go to priority, then id, and are
  flagged. `tier` = 3 when rule identity counted, 2 when a technique counted, 1 otherwise.
* **Inputs.** Facts of 4.3; Applies when; top-level `mitre`; priority.
* **Explanation.** A composition bar like the risk score's, using the Explain kit
  (`@/design-system/explain`). For CASE-000041 (`LP-ES-RISK-1002`): "Score 0.51: technique T1110
  reported by the source 0.40, entity type ip 0.08, priority 0.03." Missing factors are listed as "not
  known yet" before the verdict.
* **Cost** $0, no model call. **Latency** of the same order as A (a fixed number of set lookups per
  runbook).
* **Determinism and replay.** Deterministic given the catalog, the rule catalog snapshot and the
  weights table (versioned: `weights_version` stored with each explanation).
* **Demo.** $0; with the overlay the Demo's picks are unchanged in seeded cases; Compare methods shows
  the plain-library contrast.
* **Failure modes.** Sparse facts before the verdict (in the prototype, only Splunk, Wazuh and syslog
  alerts carried techniques, so B chose a specific runbook for 16 of 80); hand-set weights can be
  miscalibrated; a lying technique field can steer within the gated set.
* **Trials.** `population_match` calls the selector instead of `match`; the trial version is just a
  catalog entry. `pre_verdict_blocker` becomes "can this version clear `min_score` on any facts known
  before the verdict": a technique-only runbook becomes trialable when the rule catalog or the source
  declares techniques.
* **Offline evaluation.** Corpus lane (8.1), with weights fixed before the corpus is read.
* **Security.** Pure code, no model. Log-derived input is limited to technique ids that pass the
  grammar, weighted below operator-declared ones; rule values are compared, never interpreted.

### C. Similar description (retrieval)

* **Algorithm.** Build one short "selection document" per runbook from trusted text: title (twice),
  summary, Use when, `retrieval_queries`, the names of its techniques from the ATT&CK corpus, and its
  rule ids split into words. Build the case query from a whitelist only: the rule value split into
  words, the rule name from alert-name fields (`rule.name`, Elastic alert rule name, Wazuh rule
  description, the operator catalog's description), the names of declared or source-asserted
  techniques, and the entity kind. Never message text, URLs, file names, user agents or command lines.
  At most 64 query tokens. Score with BM25F (field weights) in process; optionally fuse with dense
  similarity of the same texts through the gateway's embeddings (Reciprocal Rank Fusion, k = 60 [21]).
  Choose the top runbook when its score clears a floor (prototype: 2.5) and leads the runner-up by the
  margin (second below 0.6 of the first); otherwise fall back. Hard gates apply before ranking.
* **Inputs.** Runbook text (Published); facts of 4.3; optional runbook vectors (the corpus already
  embeds a compact descriptor per Published runbook phase, `tools/rag.runbook_corpus_items`).
* **Explanation.** "Words both share: data, exfiltration, staging, cloud storage. From the detection
  name 'Insider data staging' and the techniques the source reported. 15.5 against 3.6." (mockup m2).
  Terms are shown as text nodes; scores as bars.
* **Cost.** Lexical $0. Dense: one embedding call per investigation through the gateway (#6), or
  none if the selection reuses the base retrieval's query embedding (the investigate path already
  embeds `rag_query(cluster)` once; moving selection after that call is a refactor of `agents/graph.py`).
  Runbook vectors are computed when a version is published (already done for retrieval).
* **Latency.** Lexical 0.63 ms a case over 504 runbooks (prototype timing); dense adds one embedding
  round trip unless reused.
* **Determinism and replay.** Lexical is deterministic. Dense is deterministic for a fixed provider
  and model; the selection records the scores it used, so a later case view never recomputes.
* **Demo.** Lexical only, $0 (the Demo's local hash embeddings add nothing meaningful).
* **Failure modes.** Opaque ids with no name (`100190` with the event name "Repeated authentication
  failure from a known scanner" went to Brute force, with Scanning second); routine telemetry finding a
  specific runbook (`dns` Event activity went to Data exfiltration at 2.83, just over the floor);
  keyword stuffing by a runbook author to win more cases (visible in "Another wins"); length bias;
  non-English rule names.
* **Trials.** The trial version's selection document is built at trial start from its text (lexical,
  $0); a dense vector, if enabled, is computed then and kept with the trial meta (one ledgered call).
* **Offline evaluation.** Corpus lane, including adversarial names (8.1).
* **Security.** No model reads the query, so there is no prompt injection inside the method. The risk
  is steering: log-derived words choosing which trusted text guides the investigator. Mitigations:
  the field whitelist, the token bound, hard gates, and posture: a pick without structural agreement
  is `people_only` (`guide_on_confident_only`, default on).

### D. AI picks from a shortlist

* **Algorithm.** Code builds a shortlist of 2 to 5 runbooks (`ai_shortlist_size`, default 3) by
  fusing B and C with Reciprocal Rank Fusion, after hard gates. When B or C is already confident and
  agrees, no model is asked (`ai_close_calls_only`, default on). Otherwise one gateway call
  (`Role.ROUTER`, the router model, new usage surface `runbook_selection`) receives the shortlist as
  trusted text (id, title, summary, Use when, techniques) and a fenced fact sheet (rule value, rule
  name, technique ids and names, entity kind, source type, severity band, event count; no raw events,
  #7, #9). Output contract, validated by code:
  `{"choice": "<shortlisted id>" | "none", "confidence": "high" | "medium" | "low", "reason": "<= 280 chars"}`.
  An id outside the shortlist, a parse failure, a timeout, a budget block or a provider error falls back
  to B's choice, then A's, and the audit row says which. `low` confidence or `none` attaches for people
  only.
* **Inputs.** As B and C plus the model's answer.
* **Explanation.** "Chosen by the AI from 3 runbooks code shortlisted: Data exfiltration. Reason (AI
  text): ...", with the shortlist and each code score. The reason is shown as AI text and never stored
  as trusted.
* **Cost.** About 1,800 input and 120 output tokens on the default router model (`gpt-5.6-luna`,
  $0.20 and $1.20 per million) is about **$0.0005 a call** (`llm/pricing.cost_for`). In the prototype,
  close calls were 20 of 80 cases. Inside the daily AI budget (pipeline spend, never exempt), honouring
  `budget.events_share` for event clusters; the existing "Suggest a runbook" click becomes this same
  call, which also removes the 40-title cut (W8).
* **Latency.** One router call, typically one to three seconds, only on close calls.
* **Determinism and replay.** Not deterministic; the answer is recorded on the audit row so the case
  view and replay read it rather than ask again. The replay harness can re-ask under its spend limiter.
* **Demo.** A Demo planner plays the model at $0 (like `demo_chat`): it picks the shortlist's first
  entry and writes a fixed reason ("Demo choice: the shortlist's first runbook").
* **Failure modes.** Cost and latency on close calls; nondeterminism; position bias towards the first
  candidate (order the shortlist by code score so bias favours the code's choice); provider outage
  (deterministic fallback).
* **Trials.** The population check must stay $0: in D the population is "the trial version is the
  shortlist's top entry or the model chose it on a sampled case"; documented as an approximation.
* **Offline evaluation.** Corpus lane with a scripted planner and, opt-in, a recorded run against a
  real model under the replay spend limiter.
* **Security.** Injection can at worst choose another shortlisted runbook or "none" (enum output);
  the fact sheet is fenced; the reason is bounded text. Posture rule as in C.

### E. What analysts used (precedent; designed, deferred)

* **Algorithm.** Per normalised rule identity, the distribution of runbooks people kept (completed,
  not replaced) versus abandoned and replaced, from the run ledger joined to cases; recommend when at
  least 5 runs from at least 2 distinct people agree with a Wilson lower bound above 0.6, with a 30 day
  half-life. Used as a factor inside B (a tie prior within a tier) or as its own mode.
* **Dependency.** The data does not exist yet: today an override is "abandon a run" plus "add a
  runbook", two unlinked acts with free-text reasons (RBOVR section 1). RBOVR's approaches A (override
  ledger) and C (proposals through Approvals) produce it; its approach D is this method.
* **Cost** $0 (a nightly fold into one KV document). **Determinism** given the snapshot.
* **Security.** Rule values are keys only; poisoning by one account is bounded by the distinct-people
  minimum; any change to what the investigator reads goes through a trial first.

### Side by side

| | A Rules | B Weighted score | C Similar description | D AI shortlist | E Precedent |
|---|---|---|---|---|---|
| Model calls | 0 | 0 | 0 (1 embedding if dense) | 1 on close calls | 0 |
| Deterministic | yes | yes | lexical yes | no (recorded) | yes (snapshot) |
| Works on unseen rule names | no | if techniques known | yes, if named | yes, if named | no |
| Explanation | criteria | factor bars | shared words | shortlist + AI reason | counts |
| Author effort | list every rule | techniques, entity, source | good text | good text | none |
| Main risk | brittle | sparse facts | steering by words | cost, nondeterminism | feedback loops |
| Demo at $0 | yes | yes | yes | Demo planner | seeded runs |

---

## 6. Prototype on the seeded Demo

The prototype's `prototype.py` (research only, not product code, not in the repository) runs A to C, and B and C fused, over
the Demo's 80 cases with the 12 built-ins **without** the Demo overlay (what a real deployment has).
Facts are those known before the verdict: rule value, entity kind, the event rule name and the
techniques the Demo's Splunk, Wazuh and syslog alerts assert (QRadar and Entra events carried none in
the fields read). The reference is the Demo's own mapping (`demo_rule_runbooks`); "acceptable" also
counts Data exfiltration for the insider staging storyline and Generic incident for three kinds of
routine telemetry.

| Method | Agrees with the Demo mapping | Acceptable | Specific runbook chosen |
|---|---:|---:|---:|
| A Rules, before the verdict | 2 / 80 | 12 / 80 | 1 |
| A Rules, after the verdict | 2 / 80 | 12 / 80 | 1 |
| B Weighted score, before the verdict | 17 / 80 | 27 / 80 | 16 |
| B Weighted score, after the verdict (with `Case.mitre`) | 33 / 80 | 43 / 80 | 32 |
| C Similar description (lexical), before the verdict | 62 / 80 | 74 / 80 | 71 |
| B then C (C only when B is not confident) | 62 / 80 | 74 / 80 | 72 |
| B and C fused (RRF), no floor | 68 / 80 | 73 / 80 | 80 |

Readings:

* C does most of the work because the Demo's rule names and the ATT&CK technique names carry the
  words the runbooks use. On real data with opaque ids and no rule name field, C falls back to B.
* The prototype uses section 5's weights and its 0.40 bar. B's value is a structured, gate-respecting
  explanation and the technique bridge, not recall: before the verdict it is limited by how few events
  carry techniques, and the Demo has no operator rule catalog mapping its rule names to techniques.
  When it made a pick, it agreed with the Demo mapping 15 times of 16 before the verdict and 31 of 32
  after it; the exception both times is the `nginx` Event activity cluster, which it shares with Rules
  (W3). Its one shared-rule overlap in the Demo (`IMPOSSIBLE-TRAVEL`, in Compromised account and Cloud
  identity) is settled by the exact technique T1078 and the priority prior.
* Fusion without a floor always picks something (80 of 80), including Data exfiltration for a `dns`
  Event activity cluster and Malware for routine `endpoint` telemetry: the floor and the posture rule
  are necessary.
* Examples: `LP QRadar: remote access brute force` gets Brute force on the words "brute force" (7.07
  against 2.04); `Entra ID Protection: atypical travel sign-in` gets Compromised account on
  "impossible", "travel", "sign" (7.68 against Cloud identity 3.95); `LP-ES-RISK-1006` gets Data
  exfiltration on "data", "exfiltration", "staging", "cloud storage" (15.48 against Privileged misuse
  3.61).
* Close calls (neither B nor C confident at a 0.6 margin, some candidate over 1.5): 20 of 80, so D
  would ask the AI on about a quarter of these cases, about $0.01 in all.

Caveats: 80 synthetic cases from six storylines; the reference is the Demo's mapping, which is itself
debatable (W7); thresholds were chosen on the same data. Directional evidence, not a measurement.

---

## 7. The toggle

### 7.1 Configuration

A new block under `Preferences.runbooks`, repaired on load (never rejected) like
`EventsRoutingConfig`, and checked on write (422) in a new `api/runbook_selection_settings.py`,
called from `_reject_out_of_range_runbooks`:

| Key | Type, bounds | Default | Meaning |
|---|---|---|---|
| `runbooks.selection.mode` | `rules`, `scored`, `similar`, `ai_shortlist` | `rules` | The method |
| `runbooks.selection.min_score` | 0.20 to 0.90 | 0.40 | B's bar, and the shortlist floor in D |
| `runbooks.selection.margin` | 0.0 to 0.5 | 0.15 | The lead a pick needs to be confident |
| `runbooks.selection.guide_on_confident_only` | bool | true | C and D: unconfident picks guide people only |
| `runbooks.selection.ai_close_calls_only` | bool | true | D: ask only when B and C are not confident |
| `runbooks.selection.ai_shortlist_size` | 2 to 5 | 3 | D |
| `runbooks.selection.use_source_techniques` | bool | true | Read source-asserted technique ids (B to D) |
| `runbooks.selection.weights_version` | int | 1 | Stamped on explanations; code-owned, not edited |

An unknown mode repairs to `rules` with a warning. The block is part of the settings document, so the
Settings export, factory reset and rollback lane need no new code beyond the model.

### 7.2 Where it lives

Settings, Integrations, Runbooks, group **Runbooks on cases**, as a new control **How a runbook is
chosen**: four radio cards with one line each and cost and determinism chips, the conditional fields
under them, and **Compare methods** (mockup m1: [img/rbsel-mockup-compare-methods.png](img/rbsel-mockup-compare-methods.png)). The group caption
changes from "Matching is deterministic, ..." to a sentence that names the method in force. Editable
under `settings:manage`, like the rest of the section.

### 7.3 What the case shows, per method

* **Response tab strip**: "Matched automatically" becomes "Chosen by Rules", "Chosen by score",
  "Chosen by similar description", "Chosen by the AI from a shortlist", and "For people only" when the
  posture was `people_only`.
* **Why this runbook** popover (mockup m2: `40-mockup-m2.png`): A shows today's criteria;
  B a factor bar; C the shared words and a closeness bar; D the shortlist with code scores and the AI's
  reason as AI text. A disclosure **Other methods on this case** shows what each method would choose
  now ($0 for A to C, the recorded AI answer or "Ask the AI" with its estimate for D), and "Wrong
  runbook? Start another runbook", which feeds RBOVR's override ledger.
* **Start a runbook** picker: the "Best match" group uses the method in force with its score;
  "Suggest a runbook" becomes D's call on demand (fixing the 40-title cut).
* **Summary** Response module: unchanged apart from the method chip.

### 7.4 Compare methods

* **On a case**: `GET /api/cases/{case_id}/runbooks/selection` (`cases:read` and `runbooks:read`):
  the recorded selection and each method's pick now. Read only, not audited.
* **In Settings**: `POST /api/runbooks/selection/compare` (`runbooks:read` and `cases:read`; `409
  runbook_scope_unsupported` under row-level scope, like the metrics): over the last 500 cases of 30
  days, per method the number of specific picks, fallbacks and agreement with the method in force, and
  up to 50 cases where they differ, with D shown as an estimate (close calls and dollars) and never
  called (mockup m3: `40-mockup-m3.png`). In Demo it runs on the built-ins without the
  overlay and says so.
* **In the editor**: the match preview takes `method` (default: the one in force), so an author sees
  "Gets it" under each method before publishing.

### 7.5 Audit and history

The settings write is audited as today (`settings.updated`, before and after). A dedicated
`runbooks.selection_changed` row (actor the person) lets the Runbooks Performance view and the
Compare sheet draw a "method changed here" mark. Each `runbook.selected` row and each run records the
method it used, so a case never re-explains itself with a method it was not chosen by.

---

## 8. Evaluation

### 8.1 Offline corpus lane (CI, $0)

A new `engine/runbook_selection_eval/` lane, like `engine/hunt_eval/` and
`engine/investigator_eval.py`, with a frozen labelled corpus:

* each Demo storyline under each vendor's rule naming (`demo_generator.NATIVE_STORY_RULE_IDS`: Splunk,
  QRadar, Wazuh, syslog, Entra), with an acceptable set and a must-not set per scenario;
* each built-in's own rule ids (positives), and each shared rule id with the entity and technique
  context that should break the tie (W4);
* HUNT's evaluation scenarios with a runbook label added;
* routine telemetry that must get the fallback (`osquery_process_event`, `web_access`, `Entra
  sign-in`, Event activity on `dns`, `endpoint`);
* adversarial names: keyword stuffing ("approved vulnerability scan nessus" on an RDP brute force,
  must not get Scanning), injection strings in rule names (must not change D's enum output), and
  unseen opaque ids.

Metrics per method: top-1 within the acceptable set; wrong-specific rate (a specific runbook outside
the acceptable set, worse than the fallback); must-not violations; fallback rate; agreement with Rules;
determinism (two runs equal); time per case. Gates for offering a method as a default: zero must-not
violations on the adversarial set, wrong-specific at most 5%, and better acceptable top-1 than Rules.
Recorded and printed for D with a scripted planner; a real-model run is opt-in.

### 8.2 Replay on real data ($0 for A to C)

A selection-only pass over the replay harness's captured fixtures (`engine/replay/`): each method's
pick per fixture, the agreement matrix and the differing cases, without running investigations. D
runs only under the replay spend limiter.

### 8.3 Live comparison before switching (trial machinery)

Like `@investigator-logs` (`engine/investigator_mode_trial.py`): a reserved trial id
`@runbook-selection` with subject `runbook_selection`. On first investigations it computes the
candidate method's pick at $0; where it agrees with the live pick, the pair counts as agreement with no
extra spend; where it differs, a separate investigation runs with the candidate's pick as guidance on
the isolated stack (the `runbook_trial` surface, inside the trial's caps and the daily budget), and the
reading compares both arms with people's classifications using the existing McNemar machinery. It ends
`mode_changed` when the setting changes. Nothing touches the live case or `decide()`.

### 8.4 Human signals after switching

From RBOVR's ledger once it exists: the override rate per method (a run replaced within a day), step
completion and Not applicable rates, and "Wrong runbook" clicks. Reported as comparisons, never as
causes, and never as scores of people.

---

## 9. Recommendation

**Build, in this order:**

1. **Foundation (no behaviour change).** The selector interface; method and posture on the audit row,
   the run and the ledger; the facts of 4.3 (operator rule catalog techniques and descriptions,
   source-asserted techniques, normalised identity), recorded but used only by the new methods; the
   Compare methods preview ($0); the corpus lane; the Settings control with Rules selected; the editor
   warnings for shared rule ids and unmarked copies (W4, W5).
2. **B Weighted score.** Smallest step from today, deterministic, explainable with existing Explain
   components, and it makes techniques count.
3. **C Similar description, lexical.** The biggest gain on unseen rule names in the prototype; dense
   similarity later and only if the corpus lane shows it adds something.
4. **D AI picks from a shortlist, close calls only.** Replace the alphabetical "Suggest a runbook"
   pool with the same shortlist at the same time.
5. **E later**, after RBOVR's override ledger has run for a quarter.

**Default.** Keep **Rules** as the default in this round, for upgrades and new installs (the user's
brief, #10, and the fact that guidance changes verdicts). Revisit for new installs only when a method
passes the corpus gates and a live comparison reads no worse than Rules on people's classifications.
The likely candidate is C with B's gates (a pick is confident only when C leads and B finds structural
agreement), which in the prototype covered 71 of 80 cases.

**Non-negotiables check.** #1 no new log access (facts come from member events the pipeline already
holds); #2 every selection and every change audited; #3 `decide()` untouched, selection never reads
or writes the case status or the decision; #4 attachments stay idempotent per case and runbook; #6 D's
call and any embedding go through the gateway and ledger on a named surface inside the budget; #7 D's
fact sheet holds aggregates and names, no raw events; #9 Published text only, log values fenced or
compared, never interpreted by a model outside a fence; #10 Rules by default; #12 configuration and
records in existing stores, no index, table or new runtime dependency; Demo at $0 throughout.

**Open questions for the user.**

1. Should a runbook with no Applies when ("attached by hand only") stay manual in every method, or may
   authors tick "Let similarity choose this runbook"? (Recommendation: an explicit opt-in.)
2. Is it acceptable that B to D attach runbooks for people only on uncertain picks (more checklists on
   cases, no guidance change), or should uncertain picks attach nothing?
3. Should D's cost count against the investigation's case total (`Case.token_cost`) or show only on the
   Cost page under its own surface?

---

## 10. Related Round 21 items

* **Item 2, trial runbooks missing from Start runbook** (TRBUG): the picker lists
  `RunbookCatalog.everything()`, Published only, so a trial version never appears. Every method here
  keeps "Published only" for automatic selection; the picker fix is independent.
* **Item 3, learning from overrides** (RBOVR): the "Wrong runbook? Start another runbook" link in 7.3
  is the natural entry to RBOVR's linked override; method E is RBOVR's approach D; RBOVR's ledger
  supplies 8.4's human signals.

---

## 11. Sources

1. Microsoft Learn, "Automate threat response in Microsoft Sentinel with automation rules".
   https://learn.microsoft.com/en-us/azure/sentinel/automate-incident-handling-with-automation-rules
2. Microsoft Learn, "Create and use Microsoft Sentinel automation rules to manage response".
   https://learn.microsoft.com/en-us/azure/sentinel/create-manage-use-automation-rules
3. Palo Alto Networks, Cortex XSOAR 8, "Classification and mapping".
   https://cortex-docs.paloaltonetworks.com/cortex-xsoar-8-saas/configure-cortex-xsoar/incident-configuration/classification-and-mapping
4. Palo Alto Networks, Cortex XSOAR 8, "Create an incident type" (default playbook, run playbook
   automatically). https://cortex-docs.paloaltonetworks.com/cortex-xsoar-8-saas/configure-cortex-xsoar/incident-configuration/incident-customization/create-an-incident-type
5. Palo Alto Networks, Cortex XSOAR 8, "Pre-process rules".
   https://cortex-docs.paloaltonetworks.com/cortex-xsoar-8-saas/configure-cortex-xsoar/incident-configuration/pre-process-rules.md
6. Palo Alto Networks, Cortex XSOAR 6.13, "DBotFindSimilarIncidents Script".
   https://docs-cortex.paloaltonetworks.com/r/Cortex-XSOAR/6.13/Cortex-XSOAR-Administrator-Guide/DBotFindSimilarIncidents-Script
7. Splunk SOAR (Cloud), "Labels". https://docs.splunk.com/Documentation/SOAR/latest/Admin/Label
8. Splunk SOAR (Cloud), "Manage settings for a playbook".
   https://help.splunk.com/ja-jp/splunk-soar/soar-cloud/develop-apps/build-playbooks/manage-playbooks-and-playbook-settings/manage-settings-for-a-playbook-in-splunk-soar-cloud
   and Splunk Community, "How to create Playbook trigger based on different labels".
   https://community.splunk.com/t5/Splunk-SOAR/How-to-create-Playbook-trigger-based-on-different-labels/m-p/596477
9. Google Cloud, Google SecOps SOAR, "Use triggers in playbooks".
   https://docs.cloud.google.com/chronicle/docs/soar/respond/working-with-playbooks/using-triggers-in-playbooks
10. Google Cloud, Google SecOps SOAR, "Create a fallback playbook".
    https://docs.cloud.google.com/chronicle/docs/soar/respond/working-with-playbooks/create-a-catch-all-triage-playbook
11. Tines, "Get your [rubber] ducks in a row: using Send to Story".
    https://www.tines.com/blog/using-send-to-story/ and "Send to Story". https://tines.com/docs/stories/send-to-story
12. Swimlane, "Turbine" (vendor description). https://www.swimlane.com/swimlane-turbine
13. A. Aamodt and E. Plaza, "Case-Based Reasoning: Foundational Issues, Methodological Variations, and
    System Approaches", AI Communications 7(1), 1994.
14. "A Case-Based Reasoning approach for cybersecurity incident response" (Springer, 2014).
    https://rd.springer.com/chapter/10.1007/978-3-662-44980-6_32
15. I. Kraeva and G. Yakhyaeva, "Application of the metric learning for security incident playbook
    recommendation", IEEE EDM 2021, pp. 475 to 479.
    https://pure.nsu.ru/portal/en/publications/application-of-the-metric-learning-for-security-incident-playbook-recommendation(332e47f8-71c2-494f-9236-16eb89124d06).html
16. "AI4SOAR: A Security Intelligence Tool for Automated Incident Response", ARES 2024.
    https://doi.org/10.1145/3664476.3670450
17. "IC-SECURE: Intelligent System for Assisting Security Experts in Generating Playbooks for
    Automated Incident Response", arXiv:2311.03825. https://arxiv.org/abs/2311.03825
18. US Patent 11,882,135, "Machine-learning based approach for dynamically generating
    incident-specific playbooks for a SOAR platform". https://patents.google.com/patent/US11882135
19. "AI-Driven Guided Response for Security Operation Centers with Microsoft Copilot for Security",
    arXiv:2407.09017. https://arxiv.org/abs/2407.09017
20. S. Robertson and H. Zaragoza, "The Probabilistic Relevance Framework: BM25 and Beyond",
    Foundations and Trends in Information Retrieval 3(4), 2009. https://doi.org/10.1561/1500000019
21. G. V. Cormack, C. L. A. Clarke and S. Büttcher, "Reciprocal Rank Fusion outperforms Condorcet and
    individual rank learning methods", SIGIR 2009. https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf
22. T.-Y. Liu, "Learning to Rank for Information Retrieval", Foundations and Trends in Information
    Retrieval 3(3), 2009. https://doi.org/10.1561/1500000016
23. S. G. Patil et al., "Gorilla: Large Language Model Connected with Massive APIs", arXiv:2305.15334
    (NeurIPS 2024). https://arxiv.org/abs/2305.15334
24. K. Greshake et al., "Not what you've signed up for: Compromising Real-World LLM-Integrated
    Applications with Indirect Prompt Injection", AISec 2023, arXiv:2302.12173.
    https://arxiv.org/abs/2302.12173

Repository references (relative to the root): `backend/app/engine/runbook_match.py`,
`backend/app/engine/runbook_runs.py`, `backend/app/engine/runbook_catalog.py`,
`backend/app/engine/runbook_trial.py`, `backend/app/engine/investigator_mode_trial.py`,
`backend/app/engine/demo_runtime.py`, `backend/app/agents/investigator.py`,
`backend/app/agents/pipeline.py`, `backend/app/agents/graph.py`, `backend/app/agents/prompts.py`,
`backend/app/tools/rag.py`, `backend/app/config.py` (`RunbookConfig`, `RuleSpec`),
`backend/app/stores/runbook_runs.py`, `backend/app/runbooks/library/*.md`,
`webui/src/soc/runbooks/run/WhyAttached.tsx`, `webui/src/soc/runbooks/run/StartRunbookDialog.tsx`,
`webui/src/soc/runbooks/editor/MatchPanel.tsx`, `webui/src/soc/pages/settings/runbooks.tsx`.
