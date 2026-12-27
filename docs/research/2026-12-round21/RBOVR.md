# RBOVR: learning from people who override the runbook the agent chose

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Research only. No code was changed in any repository. The repository was read at the
detached worktree of `origin/Testing` at `dfbcd6bf` (release: re-date 0.2.1). File paths
below are relative to the repository root.

State changes made on the shared Demo while researching: one sign-in as the seeded Demo
account (a new session row) and read-only page views. Two dialogs (Abandon run, Start a
runbook) were opened and cancelled; nothing was abandoned, attached, suggested or saved.

The user's ask (item 3 of Round 21): "Overriding agent selected runbooks and maybe that
goes into the feedback loop? Explore this idea too please. No code changes on this, just
research and approaches."

---

## 0. Summary in one screen

* **Today an override is two unlinked acts.** A person who disagrees with the runbook the
  selector attached opens the run's menu, chooses **Abandon run** (a required free-text
  reason), then **Add runbook** (an optional note). Nothing ties the abandoned run to the
  one that replaced it, the reason is free text, and the month ledger that feeds the
  library figures and the Performance view records `status: abandoned` but neither the
  reason nor the replacement. A rejected AI suggestion leaves no durable trace of which
  runbook was offered. So the product cannot yet count "people replaced X with Y for
  rule R", which is the raw material of every approach below.
* **An override is a relative preference about selection, not a label about the case.**
  The repository already follows this rule for verdicts ("the derived agree/override
  signal is not a label", `webui/src/soc/pages/casedetail/grading.tsx`;
  `backend/app/engine/analyst_outcomes.py`). Overrides must never become ground truth for
  the threshold tuner, the precedent authority or agent statistics, and they never reach
  `decide()` (#3).
* **The literature agrees on three things.** Implicit feedback is biased by what was
  shown (people accept what is put in front of them), but relative preferences ("Y over
  X") are fairly reliable (Joachims et al. 2005, 2017). High override rates are not proof
  of a bad recommendation (in hospital alerting 73% of alerts were overridden and about
  60% of those overrides were appropriate; Nanji et al. 2018). And a system that learns
  from the data its own choices produced can lock itself in (Sculley et al. 2015; Jiang
  et al. 2019; Ensign et al. 2018).
* **Five approaches**, from safest to most adaptive: (A) an override ledger with coded
  reasons, shown as a quality signal that routes content problems to runbook authors;
  (B) a blind "which runbook fits?" review sample that gives unbiased labels; (C)
  selection proposals through Approvals, drafted by a deterministic nightly observer
  with Wilson lower bounds, minimum samples, distinct people and decay; (D) a bounded,
  decayed preference prior used only inside a tier, offered as one strategy of the item 1
  selection toggle; (E) a contextual bandit with logged propensities, which this
  deployment's volumes and the ethics of exploring on live incidents do not justify yet.
* **Recommendation for a later round:** ship A and B first (they are cheap, deterministic
  and fix the content of runbooks rather than routing around them), then C (the
  Approvals pattern the threshold tuner already uses). Offer D only as an opt-in
  selection strategy once C has run for a quarter. Defer E. Any learned change that would
  alter what the **investigator** reads goes through a runbook trial first, because
  runbook text steers the verdict that `decide()` then reads.
* **If the user wants data to exist before any of that is built**, the minimum is five
  additive fields and one dialog change, with no new namespace, index or table (section 9).

---

## 1. What exists today

### 1.1 How a runbook gets onto a case

There are two separate selections, both made by the same pure matcher
(`backend/app/engine/runbook_match.py`, `match()`), at $0 and with no model call:

1. **Investigator guidance, before the verdict.** `select_investigator_runbook()` in
   `backend/app/agents/investigator.py` matches the cluster's facts (no verdict, status or
   tags yet, so verdict-conditioned runbooks stay pending). The winner's Published text is
   rendered into the investigator prompt (within `runbooks.investigator_guidance_max_chars`);
   the fallback (Generic incident, tier 0) is named but never given to the model. The
   choice is written to a `runbook.selected` audit row with a `runbook_selection` object
   (id, version, title, origin, status, `used`, reason, tier, explanation, tied count).
2. **Attachment for people, after the verdict.** `reevaluate_case()` in
   `backend/app/engine/runbook_runs.py` runs after the pipeline's decision and on status
   moves, tag changes, reopen and escalation. `plan_attachment()` attaches the winner when
   the case needs a person (auto-closed cases never get a run), once per case and
   runbook (#4). A later re-evaluation attaches another runbook only if its tier is
   higher than every run already on the case; it never removes or replaces a run. A run a
   person chose counts as tier 3, "so automation never stacks a runbook on top of a
   person's choice", and a runbook the case already has, even an abandoned run of it, is
   never attached again.

Selection order (module docstring of `runbook_match.py`): highest tier (3 rule matched,
2 technique matched on a runbook with no rules, 1 other criteria only, 0 fallback), then
`priority`, then most matched criteria, then newest `published_at`, then id. A tie that
survives to the id rule is flagged (`MatchExplanation.tie`). Ties are exactly where an
override carries the most information, and where the user's item 1 (better selection
approaches with a toggle) will act first.

An automation rule can also attach a runbook (`attach_by_automation`, tier 3,
`attached_reason.automation_rule`). That is the operator's configured choice, not the
agent's, so an override of it is feedback about the automation rule and should be
counted apart.

### 1.2 How a person changes it today

Screens from the seeded Demo (device scale 2, not kept in the repository):

| Shot | What it shows |
|---|---|
| `01-response-tab-rule-attached.png` | Response tab: "Compromised account or suspicious sign-in, Version 1, Matched automatically", the Next step card and phase tabs. |
| `02-why-attached.png` | "Why this runbook is attached": matched rule, version pinning, "Matching never changes the verdict, the status or the close decision." |
| `03-run-menu.png` | The run's "Runbook actions" menu: Add runbook, Abandon run, Export. There is no Replace. |
| `04-abandon-dialog-free-text.png` | "Abandon this runbook?" with one free-text field, "Why are you abandoning it?", placeholder "For example: the wrong runbook for this case", 1 to 5,000 characters. |
| `05-start-runbook-picker.png` | "Start a runbook": the attached runbook is left out of the list, so the pre-selected entry is the Fallback (Generic incident), then All published runbooks, Suggest a runbook (one AI call), and "Note for the team (optional)". |
| `06-runbook-library.png` | Library KPIs (Published, Runs 30 days, Completed, Cases with a runbook, Needs attention) and columns Runs (30 days), Completed, Median to complete, Review due. No override or replacement column. |

So the override path is:

1. **Abandon run** (`POST /api/cases/{case_id}/runbooks/{run_id}/abandon`,
   `runbooks:run`): the run becomes `abandoned`, keeps its step state, and stores
   `abandoned_reason` (free text) on the case's run document. Abandoning never changes
   the case (#3).
2. **Add runbook** (`POST /api/cases/{case_id}/runbooks`, `runbooks:run`): any Published
   runbook; `attached_by` is `person`, or `suggestion` when the same person accepted the
   AI's suggestion for this case within the hour; `attached_reason` is
   `{by, note, suggestion?}`. Up to 5 runs per case (`MAX_RUNS_PER_CASE`).
3. Variants: add a second runbook without abandoning (augmentation); abandon without
   adding (no procedure wanted); **Switch to vN** (version, not selection); close the
   case with required steps open (`case.closed_with_open_steps`, D34).

Two small observations for whoever builds this later:

* The picker pre-selects the **fallback** once the case already has its best match
  (because runs on the case are left out). A person replacing a wrong specific runbook is
  steered toward Generic incident, which is also the most convenient choice. That biases
  any future override statistics toward "replaced with Generic".
* A person who starts a different runbook while the first one stays active creates two
  active runs; the data cannot tell "replace" from "add".

### 1.3 What is recorded

| Record | Where | Holds | Missing for override learning |
|---|---|---|---|
| Run document | KV `runbook_runs`, key `case:<id>` (`backend/app/stores/runbook_runs.py`) | `attached_by` (`rule`, `fallback`, `person`, `suggestion`), `attached_reason` (match explanation with tier and tie, or `{by, note}`), `attached_actor`, `attached_at`, status, `abandoned_reason`, step states | No link between an abandoned run and the run that replaced it; reason is free text |
| Month ledger row | KV `runbook_runs`, key `ledger:<yyyy-mm>`; 512 KiB per month, 13 months kept; `RunbookLedgerRow` has `extra="allow"` | run, case, runbook, version, `attached_by`, started, completed, status, step totals, skipped steps, step durations | No abandon reason, no replacement, no tier, no strategy; "rule values and titles are never stored here" (joined from cases at read time) |
| `run.attached` audit row | execution audit, `ActionType.RUNBOOK` | run id, runbook id, version, `attached_by`, trigger, tier; actor (system `runbook_selector` or the person) | Ranked alternatives at the time of attach |
| `run.abandoned` audit row | same | run id, free-text reason, actor | Reason code, replacement |
| `run.version_switched`, `run.started`, `run.completed`, `case.closed_with_open_steps` | same | as named | n/a |
| `runbook.selected` audit row | investigation audit (`agents/investigator.py`) | the guidance runbook, `used`, tier, explanation, tied count | Needed to know whether an overridden runbook also **guided the investigation** |
| AI suggestion | `PROMPT` audit row (tokens and cost only) and a process-local memory of the suggested id for one hour (`_SUGGESTIONS`, `SUGGESTION_TTL_S = 3600`) | accepted suggestions become `attached_by: suggestion` | A rejected suggestion leaves no durable record of which runbook was offered |

### 1.4 Existing feedback mechanisms and the safety rails they already use

| Mechanism | Code | Learns from | Rails worth reusing |
|---|---|---|---|
| Rate the AI and the close classification | `webui/src/soc/pages/casedetail/grading.tsx`, `FeedbackEntry` in `backend/app/models.py` | the analyst's disposition and optional stars | "The derived agree/override signal is not a label"; the Console never sets `actual_outcome` |
| Analyst-confirmed outcome | `backend/app/engine/analyst_outcomes.py` | only graded feedback or explicit classification actions | Terminal state, model verdict or a lifecycle action are never ground truth |
| Auto-close review | `backend/app/engine/auto_close_review.py` | a seeded, capped random sample (about 5%, 10 a day, 3 per rule) classified by a person before seeing the AI's answer | Server-minted seed so a crafted alert cannot steer the sample; daily and per-rule caps; review grades kept out of agent statistics (`engine/review_origin.py`) |
| Threshold tuning observer | `backend/app/engine/threshold_tuner.py` | independent analyst-confirmed outcomes only | Wilson lower bound (`engine/stats.py`) plus minimum samples; bounded knobs; review-first `Proposal` with expiry and an evidence fingerprint; shadow evaluation that forces review if a change would have hidden one confirmed threat; rollback token; never imports the case manager |
| Precedent authority | `backend/app/engine/precedent.py` | analyst-confirmed outcomes per canonical rule identity | Rule identity as the gate (similarity alone never qualifies); `stratified_selection` so one bulk action cannot dominate; futility findings |
| Runbook trials | `engine/runbook_trial*.py`, `routes_runbook_trials.py` | a shadow investigation with the trial version's guidance, compared case by case | Isolated stack, blinding, exact McNemar with interim and final thresholds, "Comparison, not cause" |
| Runbook Performance | `backend/app/engine/runbook_performance.py` | run ledger and guided cases | `MIN_RATE_N = 30` before a rate shows; "comparison, never a cause"; `attached_by` breakdown already exists |
| Library metrics and rule gaps | `backend/app/engine/runbook_catalog.py` (`metrics`) | ledger | Runs started, completed, abandoned; rules with cases but no runbook |
| Approvals | `Proposal` in `backend/app/models.py`, `stores/proposals.py` | drafted changes | Drafting never mutates; approve is the single write path; `expires_at`; `evidence_fingerprint` with provenance |

### 1.5 Gaps for learning from overrides

* G1. No "replace" act; abandon and add are unlinked.
* G2. Abandon reasons are free text only, so they cannot be counted; content problems
  ("step 4 is out of date") and selection problems ("wrong incident type") are mixed.
* G3. The ledger drops the reason and the replacement; the library and Performance view
  can show abandoned counts but not why or what replaced them.
* G4. No record of the ranked alternatives at attach time, so later analysis cannot tell
  a near miss (the replacement was ranked second) from a coverage gap (the replacement
  did not match at all).
* G5. No record of whether the overridden runbook also guided the investigation.
* G6. Rejected AI suggestions are not durable.
* G7. Kept runs are silent: nobody is asked whether the attached runbook was right, so a
  wrong runbook that people tolerate looks identical to a right one.
* G8. The Demo seeds only `attached_by: rule` runs (the Performance read for
  `compromised-account` shows 8 rule, 0 person, 0 abandoned), so no override view could be
  shown in the Demo without new seed data.

---

## 2. What an override means

Not every change to a run is the same signal. A taxonomy, with how much each tells us
about **selection** (not about the case's verdict):

| Event | How to detect | Meaning | Selection signal strength |
|---|---|---|---|
| Fallback replaced by a specific runbook Y | a `fallback` run abandoned (or left) and Y added | Y's Applies when probably misses this rule or technique (a coverage gap) | **Strong and low-risk**: adding a rule to Y's Applies when is a narrow, reviewable change |
| Specific X replaced by Y before any step was done | X abandoned with no Done step, Y added within the session | the selector picked the wrong procedure | Strong, but anchored on what the picker showed |
| X replaced by Y after several steps | X has Done steps | the case evolved (phishing turned into account compromise) or X was wrong late | Weak for selection; useful as "case changed" context |
| X abandoned, nothing added | abandoned, no new run | no procedure needed (benign trigger), or the person wants no required steps | Ambiguous; needs a reason code |
| X kept, Y added | two active runs | X incomplete for this case | Weak positive for X, weak positive for Y |
| AI suggestion accepted | `attached_by: suggestion` | the person agreed with the AI over the selector (or the selector found nothing) | Medium |
| AI suggestion shown and not taken | not recorded today | the AI's pick was not wanted | Medium, unrecorded |
| Switch to a newer version | `run.version_switched` | not a selection signal | None |
| Close with required steps open | `case.closed_with_open_steps` | runbook too heavy, or wrong | Weak, content-leaning |
| Kept and completed | ledger `completed` | accepted, possibly from automation bias | Weak positive |

Two distinctions matter more than any statistic:

* **Content versus selection.** "This runbook is wrong for this case" should change
  selection; "this runbook is right but step 4 is out of date" should go to the runbook's
  author and change nothing about selection. A reason picker that separates them is the
  single most valuable addition.
* **Early versus late.** An override before any work is mostly a selection judgement; one
  after half the steps is mostly the case changing. Record the steps done and the minutes
  since attach at the time of the override.

---

## 3. What the literature and products say

### 3.1 Implicit feedback is biased, relative preferences are informative

* Joachims, Granka, Pan, Hembrooke and Gay, "Accurately interpreting clickthrough data as
  implicit feedback", SIGIR 2005: eye tracking showed **trust bias** (people click the
  top result even when a lower one is better) and quality bias, so clicks are poor
  absolute relevance labels; relative preferences derived from them are reasonably
  accurate. The SOC equivalent: a kept runbook is not an endorsement, but "replaced X
  with Y" is a usable pairwise preference "Y over X for this case".
* Joachims, Swaminathan and Schnabel, "Unbiased Learning-to-Rank with Biased Feedback",
  WSDM 2017 (best paper): biased feedback can still train a ranker if the bias is modelled
  as a propensity and corrected by inverse propensity weighting. Relevance here: if a
  learned selection is ever built, it needs to know what was **shown** (the attached
  runbook and the picker order) to correct for it. That is why section 9 records the
  ranked alternatives at attach time.

### 3.2 Override rates as a quality signal: lessons from clinical decision support

Clinical decision support has thirty years of data on people overriding automated
recommendations, with incentives very like a SOC (time pressure, alert fatigue,
liability).

* Nanji et al., "Medication-related clinical decision support alert overrides in
  inpatients", JAMIA 2018: 73.3% of allergy, interaction and duplicate alerts were
  overridden, and **about 60% of the overrides were appropriate**. A high override rate is
  a reason to look, not proof that the recommendation is wrong, and 40% of overrides were
  themselves the mistake.
* Wright et al., "Structured override reasons for drug-drug interaction alerts in
  electronic health records", JAMIA 2019: 10 sites offered 3 to 100 coded reasons (177
  unique); three categories covered 78% of overrides; many lists included reasons
  irrelevant to the alert type. Recommendations: keep the list short and specific to the
  alert type, make overrides visible to the people who maintain the alerts, and give
  them a way to respond.
* Seidling et al., "Coded entry versus free-text and alert overrides: what you get depends
  on how you ask", International Journal of Medical Informatics 2010: the same alerts in
  two systems, one with coded reasons and one with free text; the reasons matched in only
  46%, and free text had 209 spellings of one reason. **How the reason is asked changes
  the data.** Implication: a short coded list plus optional free text, and review the
  "Other" bucket regularly.

### 3.3 Feedback loops

* Sculley et al., "Hidden Technical Debt in Machine Learning Systems", NeurIPS 2015:
  hidden feedback loops, where a model's outputs shape the data it is later trained on,
  are a named source of ML debt.
* Jiang, Chiappa, Lattimore, György and Kohli, "Degenerate Feedback Loops in Recommender
  Systems", AIES 2019: the recommender cannot stop degeneration caused by user dynamics,
  only speed it up or slow it down; exploration and a growing candidate pool slow it.
* Ensign et al., "Runaway Feedback Loops in Predictive Policing", FAT* 2018: a system that
  sends patrols where it previously found crime keeps finding crime there regardless of
  the true rate, because it only observes where it looks.

Applied here: if overrides demote runbook X for rule R, X stops being attached for R,
nobody overrides it any more, and its override rate looks fine. Worse, nobody fixes X,
because the signal that it is wrong disappeared. Any learning must route problems to a
person who can fix the runbook, expire its adjustments so they are re-tested, and never
let silence count as approval.

### 3.4 Bandits and counterfactual evaluation

* Li, Chu, Langford and Schapire, "A Contextual-Bandit Approach to Personalized News
  Article Recommendation" (LinUCB), WWW 2010: 12.5% click lift, measured on more than 33
  million events.
* Chapelle and Li, "An Empirical Evaluation of Thompson Sampling", NeurIPS 2011: Beta
  priors per arm, competitive with UCB.
* Bottou et al., "Counterfactual Reasoning and Learning Systems", JMLR 2013: importance
  sampling lets you estimate how another policy would have done from logs, **if** the
  logs record the probabilities with which actions were chosen.

Applied here: the maths fits (context = case facts, arms = candidate runbooks, reward =
kept and completed without a later contradiction), but the volume does not (the Demo
shows 31 runs in 30 days; a busy SOC might see hundreds per rule per year, not millions),
the reward is delayed and noisy, and exploration means **deliberately attaching a
procedure you believe is worse to a live incident**. The one safe use is narrow:
randomise only between near-tied candidates in the picker order (never the automatic
attachment) and log the propensities, so the logs can evaluate item 1's strategies
offline.

### 3.5 Human factors

* Parasuraman and Riley, "Humans and Automation: Use, Misuse, Disuse, Abuse", Human Factors
  1997: misuse (over-reliance, the reason kept runs are weak positives) and disuse
  (ignoring automation after false alarms, the reason an override flood may say more
  about trust than about the runbook).
* Dietvorst, Simmons and Massey, "Algorithm Aversion", Journal of Experimental Psychology:
  General 2015, and their 2018 follow-up: people abandon an algorithm after seeing it err,
  but giving them even slight control over it makes them far more willing to use it. A
  visible, cheap Replace with a reason is itself a trust feature.
* Amershi et al., "Guidelines for Human-AI Interaction", CHI 2019 (verified from the
  paper): G9 Support efficient correction; G11 Make clear why the system did what it did;
  G13 Learn from user behavior; G14 Update and adapt cautiously; G15 Encourage granular
  feedback; G16 Convey the consequences of user actions; G17 Provide global controls;
  G18 Notify users about changes. Sections 6 and 7 map each touchpoint to these.
* Alahmadi, Axon and Martinovic, "99% False Positives", USENIX Security 2022: most
  "false positives" analysts see are benign triggers, true alarms explained by legitimate
  activity. Many "no runbook needed" abandons will be this; a reason code for it keeps
  them out of the selection statistics.

### 3.6 Noisy labellers, and why not to score people

* Dawid and Skene, "Maximum Likelihood Estimation of Observer Error-Rates Using the EM
  Algorithm", Applied Statistics 1979: the standard way to weight labellers by estimated
  reliability.
* UK ICO, "Employment practices and data protection: monitoring workers", October 2023:
  systematic monitoring needs transparency and, as good practice, an impact assessment;
  automated decisions about workers carry Article 22 safeguards.

The product already decided, for Team activity, "counts with context, never a ranking or
score" (Round 15). A per-analyst reliability weight would be exactly such a score. The
safer alternative uses structure instead of weights: count each person at most once per
rule and window, require several distinct people, cap any one person's share, and use the
blind review sample (approach B) to measure how often overrides are right in aggregate.

### 3.7 Products

* **Microsoft Sentinel** tuning insights show per-rule statistics grouped by true and
  false positive classification and suggest entity exclusions from incidents closed as
  false positives ("Get fine-tuning recommendations for your analytics rules", Microsoft
  Learn). The suggestions are only as good as the closing labels; the analogue here is
  that override learning is only as good as the reason codes.
* **ServiceNow Predictive Intelligence** (assignment group classification): the official
  guidance trains on historic records and filters out retired groups; community guidance
  uses the out-of-the-box **reassignment count** indicator to find where the classifier
  needs attention, that is, monitoring overrides rather than training on them directly
  (community posts, not official documentation).
* **Cortex XSOAR** ships ML classifiers for incident types and fields, not a documented
  playbook recommender. Patents describe learning from analysts' revisions:
  US11882135 (analysts' revised action sequences saved as a new playbook) and US11563755
  (accept or reject each suggested step with a reason; the model learns from those
  decisions). Patents describe methods, not shipped behaviour.
* **Google Security Operations** (Gemini playbook authoring) lets people rate a
  generated playbook with thumbs up or down and a comment; it authors playbooks rather
  than selecting among existing ones.
* **GitHub Copilot**: Ziegler et al., "Productivity Assessment of Neural Code Completion",
  MAPS 2022: the **acceptance rate** of shown suggestions predicted perceived productivity
  better than other usage measures (27% acceptance). Acceptance and override rates are
  useful aggregate health measures even when individual events are noisy.
* **Research on playbook recommendation**: Kremer et al., "IC-SECURE", arXiv 2023,
  recommends the next module while an analyst builds a playbook (precision@1 above 0.8);
  it is authoring help, not selection among existing playbooks.

No product found documents a closed loop where analysts' playbook swaps automatically
retrain playbook selection. The pattern that exists in shipped products is: collect a
labelled correction, show it as a tuning insight, and let a person apply the change.

---

## 4. Constraints any proposal must respect

* **#3, decide() untouched.** Runs never change a case, and nothing here may read or write
  `AutoClosePolicy` or import `engine/case_manager.py`. A subtle path exists, though:
  **selection changes what the investigator reads**, and runbook text can steer the
  verdict that `decide()` then evaluates (the matcher already blocks verdict-conditioned
  runbooks before the verdict for exactly this reason). So:
  * learned adjustments apply to the **attachment for people** only;
  * a learned change that would alter **investigator guidance** must pass a runbook trial
    (Round 17 machinery) or a proposal reviewed with the trial's evidence;
  * when guidance and attachment diverge, "Why attached" says so ("The investigation was
    guided by X; this case's runbook is Y because people on this rule usually choose Y").
* **Not a label.** An override is a selection preference. It must not feed
  `analyst_confirmed_outcome`, the threshold tuner, the precedent authority, the
  auto-close review, agent effectiveness or trial readings.
* **#2 audit.** Every override, reason, proposal, approval and adjustment is an
  append-only audit row, written before it is visible (`audited_write`).
* **#6 gateway.** Approaches A to D need no model call. If an AI summary of override
  reasons for a runbook author is ever added, it is one gateway call on the `runbook`
  surface, budget-gated, with a deterministic Demo answer.
* **#9 untrusted text.** Free-text reasons and notes are user input; they may quote log
  values. Never put them in trusted context; fence them if a model ever reads them.
* **#12 storage.** Extend the existing `runbook_runs` run document and month ledger
  (`RunbookLedgerRow` already allows extra fields) and use the existing `Proposal` store.
  A small KV document for learned preferences, if approach D is built, follows the KV
  pattern (strict CAS, opaque `runbook_`-prefixed field). No index or table.
* **Demo Mode** at $0: seed deterministic overrides over the seeded cases, served through
  the Demo's run store; no writes to the real library.
* **No new npm runtime dependency.** Every touchpoint below uses existing primitives
  (radio group, dialog, table column, Panel, Explain kit).

---

## 5. Risks and how to contain them

| Risk | What it looks like | Containment |
|---|---|---|
| Convenience bias | People replace a long runbook with Generic incident or abandon it to avoid required steps before closing | Record required steps of both runbooks; flag "replacement has fewer required steps" in aggregate; reason code required; never learn toward the fallback (a learned change can only move between specific runbooks); compare later outcomes (reopen, review disagreement) for cases where the override happened |
| Picker anchoring | The picker pre-selects the fallback after the best match is attached, inflating "replaced with Generic" | Change the default (no pre-selection, or "Other matches" first) before collecting data |
| Careless overrides | One busy analyst abandons everything | Count each person at most once per rule per window; require at least 3 distinct people and 2 distinct days; cap any one person at a third of the evidence |
| Adversarial overrides | An insider (or a stolen account) abandons the data exfiltration runbook to skip containment, or farms overrides so future cases of a rule get a weaker procedure | No automatic change in A, B, C; distinct-people and per-person caps; a learned change can never move a rule-matched (tier 3) runbook below a lower tier; mark containment-critical runbooks as "protected", where abandoning asks a second person (the pattern of `runbooks.step_approvals`); every change visible on the rule sheet and in the audit log |
| Loop that hides a bad runbook | Demotion removes exposure, so the override rate drops and nobody fixes it | Route content problems to the author (Needs attention); adjustments expire (30 to 90 days) and re-test; show "demoted for rule R" on the library row; Performance view keeps counting demoted runbooks |
| Silence counted as approval | Kept runs treated as correct | Kept is weak evidence; use the blind review sample (B) for accuracy |
| Case-mix confounding | A runbook used on harder rules looks worse | Compute rates per (rule identity, runbook), never a global league table; "comparison, not cause" wording as in Performance |
| Version drift | Overrides of v1 count against v2 after the author fixed it | Key by version; discount older versions (half weight after a new publish) or reset on publish |
| Small samples | 3 of 3 overrides reads 100% | Wilson lower bound (`engine/stats.py`); 3 of 3 gives a lower bound of 0.44, 6 of 10 gives 0.31, 12 of 30 gives 0.25; show "Not enough evidence yet" below the minimum |
| Staleness | Last year's pattern after a detection rule changed | Exponential decay with a 30-day half-life (weights 1.0, 0.71, 0.5, 0.25, 0.125 at 0, 15, 30, 60, 90 days); proposals expire like tuning proposals |
| Privacy and worker monitoring | Override counts per analyst become a performance score | No per-person views beyond the audit log the product already has; aggregates by runbook and rule only; reasons shown to authors without names unless the viewer can read the audit log |
| Guidance steering the verdict | A learned selection changes what the investigator reads, moving verdicts unmeasured | Learned changes affect attachment for people only; guidance changes go through a trial (section 4) |

---

## 6. Approaches

Each approach lists what it is, the data it needs, the UI touchpoints, pros and cons.
They build on each other; A is the foundation of all the rest.

### Approach A: override ledger and quality signal (measure, then route to authors)

**What.** Make an override a first-class, countable act and show it, with no automatic
change to selection.

* A **Replace runbook** action on the run menu: one dialog that abandons the current run
  and starts the chosen one in a single audited act, linking the two
  (`replaced_by_run_id` on the old run, `replaces_run_id` in the new run's
  `attached_reason`). Abandon remains for "no runbook needed".
* A **"Why did you change it?" reason picker** (radio group, one required, optional free
  text), short and specific (Wright 2019, Seidling 2010):
  1. Different kind of incident (selection)
  2. A more specific runbook fits (selection)
  3. Runbook content is wrong or out of date (content: goes to the author)
  4. Another run on this case already covers it (duplicate)
  5. No runbook needed for this case (benign trigger or informational)
  6. The case changed during the investigation (evolution)
  7. Other (free text required)
* **Counting.** Per (rule identity, runbook, version) in a 90-day window: automatic
  attachments that reached a person, selection overrides (codes 1, 2), content flags
  (code 3), no-runbook (code 5), and the replacement distribution ("replaced with Y: 4,
  with Z: 1"). Wilson interval from `engine/stats.py`; nothing shown as a rate below 10
  attachments; "flag" only when the lower bound of the selection override rate is at
  least 0.25 with at least 3 distinct people.
* **Routing.** A content flag count or a selection flag puts the runbook in **Needs
  attention** (the existing library KPI) with a "People replaced this" reason, and adds an
  Inbox notice to the runbook's owner or reviewers. Fixing the runbook is the default
  remedy.

**Data needed.** The fields in section 9. Rule identity is joined from the case at read
time (the ledger never stores rule values).

**UI touchpoints.**
* Response tab: Replace runbook (G9 efficient correction), the reason picker (G15 granular
  feedback), and one line after saving: "Recorded. Your reason goes to the runbook's
  reviewers; it does not change how runbooks are chosen." (G16 convey consequences).
* Library: a **Replaced (90 days)** column ("3 of 12", or "Not enough yet"), sortable, and
  the Needs attention reason.
* Performance view: a **"How people changed it"** section: kept, replaced, abandoned with
  no replacement, content flags, top replacements, and reason codes, with the Explain kit
  showing counts, interval and window.
* Rule sheet (`RuleLink`/`RuleSheet`): "Runbooks people chose for this rule" (attached,
  replaced with, counts).
* Editor: the content-flag reasons and step-level "Not applicable" counts beside the
  steps they name.

**Pros.** Deterministic, $0, explainable, no learning loop, uses existing patterns
(ledger, Wilson, Needs attention, Inbox). Fixes the runbook rather than routing around it.
Produces the dataset every later approach needs. Small build.

**Cons.** Selection improves only when a person acts. Overrides are still anchored on
what was shown. Reason quality depends on the picker.

### Approach B: blind "which runbook fits?" review sample (explicit labels)

**What.** The auto-close review pattern applied to selection. A seeded random sample of
cases that reached a person with an attached runbook (kept **and** overridden), about 5%,
capped at 5 a day and 2 per rule, is queued for a reviewer with `runbooks:publish` or a
lead role. The reviewer sees the case Summary and the list of published runbooks that
match, **without** being told which one was attached or chosen, and answers "Which runbook
fits this case best?" (one, "none needed", or "none of these fit").

**Why.** It answers what implicit data cannot: how often the selector is right when
nobody complains (G7), how often overrides are right (the Nanji lesson), and how each of
item 1's selection strategies would score on an unbiased set. It also calibrates approach
C's thresholds.

**Data needed.** A small ring ledger like `stores/auto_close_review.py` (or entries on the
run document plus a ring in the existing namespace), the seed (`sha256` of the case id
with a fixed prefix, as the auto-close review does), daily counts.

**UI touchpoints.** A "Runbook fit" review card in the Review scope of Case Manager (the
existing `ReviewCard` grammar); a Runbooks "Selection accuracy" panel: agreement of the
automatic choice with reviewers, with Wilson interval from 30 reviews, and of overrides
with reviewers; for item 1, a per-strategy accuracy table on the reviewed set ("comparison
on N reviewed cases").

**Pros.** Unbiased labels; catches silent acceptance; measures overrides themselves;
gives item 1's toggle a fair yardstick. Proven pattern in this codebase.

**Cons.** Reviewer time; slow to accumulate (at 5 a day, 30 reviews in a week or two in
an active SOC, much longer in a small one). Needs care that the reviewer cannot infer the
attached runbook from the case's Activity.

### Approach C: selection proposals through Approvals (human-reviewed learning)

**What.** A deterministic nightly **selection observer** (a sibling of the threshold
tuner, never importing the case manager) reads the override ledger and the review sample,
and drafts a `Proposal` of a new kind, `runbook_selection`, when the evidence is strong.
Three bounded change types, in order of preference:

1. **Coverage:** "Add rule R to runbook Y's Applies when". Trigger: the fallback (or
   nothing) was attached for rule R and people chose Y at least 5 times across at least
   3 people and 3 days in 90 days, with Y's share of those choices having a Wilson lower
   bound of at least 0.5. This is the lowest-risk, highest-value signal.
2. **Preference within a tier:** "For rule R, prefer Y over X" (raise Y's priority for R,
   or a per-rule pin). Trigger: X auto-attached on R and replaced with Y, Wilson lower
   bound of the replaced-with-Y share at least 0.5, at least 8 decayed overrides, at least
   3 distinct people, and no protected-runbook flag on X.
3. **Removal:** "Remove rule R from X's Applies when". Only when (2) holds **and** the
   blind review sample agrees, because removal reduces coverage.

The change is applied as a **runbook draft** (the governed path: Draft, In review, then
Published, optionally through a trial), or as an entry in a small per-rule selection
override table owned by the selector, never as a silent weight. Before drafting, a
**shadow replay** over the window shows how many attachments would change and whether any
changed case was later classified as a threat by people (if yes, the proposal carries a
warning, as the tuner's shadow evaluation forces review). Proposals expire (30 days) and
carry an `evidence_fingerprint`, so a stale proposal cannot be approved.

**Data needed.** A's ledger fields, B's reviews when available, the matcher (pure) for
the replay, the case store for outcomes.

**UI touchpoints.** Approvals card: "People replaced *Compromised account* with *Cloud
identity and access key compromise* on 7 of 9 cases of rule *Entra ID Protection: atypical
travel* in 90 days (5 people). Proposed: add the rule to the second runbook's Applies
when." with the cases, reasons, replay result and Approve, Reject; the runbook editor
opens the draft; "Why attached" then reads "Matched rule R (added on 2027-03-02 after
people's choices, approved by name)" (G11, G18). Settings: Runbooks group switch "Suggest
selection changes from people's choices" (G17), on by default only if the user agrees
(it writes nothing without approval).

**Pros.** People stay in control; every change is explainable as a runbook edit;
reuses the tuner's rails (Wilson, minimum samples, decay, expiry, fingerprint, shadow
replay, audit) and the runbook governance and trials; the loop cannot hide a runbook
silently because the change is a visible edit. Matches what shipped products do (Sentinel
tuning insights, Approvals).

**Cons.** Slower than automatic learning; needs a new proposal kind and an observer;
thresholds need tuning on real volumes; a busy approver may rubber-stamp (mitigate with
the replay warning and expiry).

### Approach D: bounded, decayed preference prior inside a tier (an item 1 strategy)

**What.** A per (rule identity, runbook) Beta posterior of "kept" versus "replaced",
updated from A's ledger with a 30-day half-life, with a prior anchored to the matcher
(for tier 3, Beta(8, 2), worth ten observations, a prior override probability of 0.2). It
is used only as a **tie-breaker or reorder within the same tier** (it never moves a runbook
across tiers and never selects the fallback), and only for **attachment for people**. It
would be one of the 3 to 4 strategies in item 1's selection toggle ("Learned from people's
choices"), off by default.

Posterior override mean examples with that prior: no data 0.20; 3 overrides of 5 0.33;
6 of 8 0.44; 9 of 12 0.50. A demotion applies only when the mean is at least 0.5 with at
least 3 distinct people and a replacement candidate in the same tier exists; it expires
after 60 days without renewal so the runbook is re-exposed and re-tested.

**Data needed.** A's ledger; a small KV document of posteriors (recomputed nightly, never
on the hot path); the strategy id stamped on every attachment.

**UI touchpoints.** Item 1's toggle (Settings, Runbooks); "Why attached" line: "Among
equally matching runbooks, people on this rule kept this one most often (9 of 11 in 90
days)" (G11); a library badge "Demoted for rule R by people's choices, until date" (G18);
Performance view shows the adjustment and its evidence.

**Pros.** Adapts without an approver; explainable in one line; confined to ties, where
the matcher today falls back to `published_at` and id, which carry no meaning.

**Cons.** Real feedback-loop risk (section 3.3); convenience bias can leak in; harder to
audit than an edit; small volumes make posteriors jumpy; must be kept away from
investigator guidance or trialled.

### Approach E: contextual bandit with logged propensities (deferred)

**What.** Treat selection as a contextual bandit (context: rule identity, techniques,
entity kinds, source types, severity; arms: candidate runbooks; reward: kept and
completed with no later contradiction). Use Thompson sampling or LinUCB, explore only
among near-tied candidates in the **picker order**, and log the propensity of every
order shown so inverse propensity or doubly robust estimators can evaluate other
strategies offline (Bottou 2013; Joachims 2017).

**Pros.** Principled; the logs would allow offline evaluation of any future selection
strategy.

**Cons.** Volumes are orders of magnitude below what bandits need (LinUCB's result used
33 million events); rewards are delayed, sparse and noisy; exploring on automatic
attachment would knowingly give a live incident a worse procedure; hard to explain to an
analyst or auditor; adds the most loop risk. **Not recommended** for this product's
scale. The useful part (logging what was shown and in which order) is already in
section 9.

### Comparison

| | A Ledger and signal | B Blind fit review | C Proposals | D Bounded prior | E Bandit |
|---|---|---|---|---|---|
| Changes selection | No | No | Yes, after approval | Yes, automatically within a tier | Yes, automatically |
| Human in the loop | Authors fix runbooks | Reviewers label | Approver per change | No (switch only) | No |
| Loop risk | None | None | Low (visible edits, expiry) | Medium | High |
| Data needed | Section 9 fields | Review ledger | A + replay (+ B) | A + posteriors | A + propensities, large volume |
| Model calls | 0 | 0 | 0 | 0 | 0 |
| Touches investigator guidance | No | No | Only through governance or trial | No (attachment only) | Would need a trial |
| Effort | Small | Small to medium | Medium | Medium | Large |
| Literature fit | Wright 2019, Seidling 2010, Copilot acceptance | Auto-close review, Dawid-Skene concerns | Sentinel tuning, tuner rails | Chapelle and Li 2011, Jiang 2019 caution | Li 2010, Bottou 2013 |

---

## 7. UI touchpoints in one place

| Where | Element | Approach | HAX guideline |
|---|---|---|---|
| Response tab, run menu | **Replace runbook** (one act, links old and new); Abandon stays for "no runbook needed" | A | G9 |
| Replace and Abandon dialogs | **"Why did you change it?"** coded reasons (7) plus optional text; required steps of both runbooks shown | A | G15 |
| After saving | One line on what happens to the reason | A, C | G16 |
| Start a runbook picker | Stop pre-selecting the fallback when a specific runbook is on the case; "Other matches" first | A (data quality) | G10 |
| Why attached | When a learned or approved preference applied, say which, with counts and the approver | C, D | G11, G18 |
| Library table | **Replaced (90 days)** column; Needs attention reason "People replaced this"; demotion badge | A, D | G18 |
| Performance view | **How people changed it**: kept, replaced, no-runbook, content flags, top replacements, reason codes, Explain panel | A | G11 |
| Runbook editor | Content flags and step skip counts beside the steps | A | G13 |
| Rule sheet | Runbooks people chose for this rule | A | G11 |
| Case Manager Review scope | **Runbook fit** review card (blind) | B | G15 |
| Runbooks page | Selection accuracy panel (reviewed cases, per strategy) | B | G2 (how well it does) |
| Approvals | `runbook_selection` proposal card with evidence and replay | C | G14 |
| Settings, Runbooks group | "Suggest selection changes from people's choices"; item 1 strategy toggle | C, D | G17 |

Copy rules from the existing Console carry over: British spelling, "comparison, not
cause", no "playbook", times with zone, counts with context and never a ranking of people.

---

## 8. Recommendation for a later round

1. **Phase 0, now or whenever the user agrees (small):** the telemetry in section 9 and
   the picker default fix. It costs little, changes no behaviour, and lets data accumulate
   while item 1's strategies are built.
2. **Phase 1 (one package): approach A plus B.** Replace runbook, the reason picker, the
   ledger fields read into the library column, the Performance section, the rule sheet and
   Needs attention; the blind fit review with its accuracy panel. Demo seeds a handful of
   overrides and reviews at $0. This gives item 1's toggle an honest yardstick:
   agreement with reviewers on the blind sample, and agreement with people's final choice
   on all cases (labelled as anchored).
3. **Phase 2 (one package, after about a quarter of data): approach C.** The selection
   observer and the `runbook_selection` proposal kind, coverage proposals first,
   preference proposals second, removal only with review agreement.
4. **Phase 3 (optional): approach D** as an opt-in strategy in item 1's toggle, only within
   a tier and only for attachment, with expiry, once C's thresholds have been validated
   against B.
5. **Not planned: approach E.** Revisit only if a multi-tenant deployment ever pools
   anonymised selection telemetry at volumes that make it meaningful.

Throughout: overrides never become case labels, nothing imports the case manager (add the
same import guard test the tuner and the auto-close review have), and any change that
would alter investigator guidance goes through a runbook trial.

---

## 9. Minimal telemetry to start recording now (only if the user asks)

All additive, no new namespace, index or table, no model call, no change to selection.

1. **Link replacements.** When a person starts a runbook on a case where they abandoned
   another run in the last 30 minutes (or through a future Replace action), store
   `replaces_run_id` in the new run's `attached_reason` and `replaced_by_run_id` on the
   abandoned run. Ledger row extra fields (the model has `extra="allow"`):
   `replaced_by` (runbook id only) and `replaces` (runbook id only).
2. **Reason code on abandon.** Add an optional `reason_code` (the seven codes of approach
   A) to `RunAbandonBody`, keep the free text, and record the code on the run, the
   `run.abandoned` audit row and the ledger row (`abandon_code`). Until the dialog has the
   radio group, the code is absent and reads "not recorded", never guessed.
3. **Context at the time of the override.** On the ledger row: `steps_done_at_end` and
   `required_open_at_end` (counts), and `minutes_active` (attach to abandon).
4. **What was shown.** On automatic attachments: `strategy` (today `"match_v1"`, later
   item 1's strategy id) and `alternatives`, the top 3 other candidate runbook ids with
   their tier, already computed by `match()` (ids and tiers only, bounded, no rule values
   in the ledger). This is the "log what was shown" lesson of Joachims 2017 and Bottou
   2013, and it lets later analysis tell a near miss from a coverage gap.
5. **Guidance overlap.** On automatic attachments: `guided_investigation: true|false`,
   whether the same runbook id was the investigator's guidance for this case (read from the
   case's latest `runbook.selected` row or passed by the pipeline), so an override of a
   runbook that also guided the verdict can be counted apart.

Optional sixth: record the AI's suggested runbook id on the existing `PROMPT` audit row's
`tool_input` (`suggested_runbook_id`), so unaccepted suggestions become countable.

Sizes stay small (a ledger row grows by well under 200 bytes; months are capped at
512 KiB and kept 13 months). Exports: the run document already travels with a cases export as `case_runbook_runs`, so the
links and codes on it follow; the month ledger is a derived projection (whether an export
carries it was not checked here and should be when this is built).
Reset behaviour is unchanged (a cases reset already clears the namespace). Demo: seed a few rows with
each code. Tests: the ledger round trip with the new fields, an older build reading a
newer row (extra fields ignored), and the guard that none of these fields reach
`analyst_confirmed_outcome`, the tuner or `decide()`.

---

## 10. Open questions for the user

1. Should the product add a **Replace runbook** action, or keep Abandon plus Add and infer
   the link? (Recommendation: add it; it is the clearest data and the best experience.)
2. Is a **blind fit review** acceptable reviewer workload (about 5% of human-handled cases
   with a runbook, at most 5 a day)?
3. Should selection learning ever change **automatic attachment** without an approver
   (approach D), or always go through Approvals (approach C)?
4. Should **protected** runbooks (containment-critical) require a second person to abandon?
5. Is it acceptable that learned preferences never change **investigator guidance**
   unless a trial has measured the change?

---

## 11. Sources

Repository (relative to the root): `backend/app/engine/runbook_runs.py`,
`backend/app/engine/runbook_match.py`, `backend/app/api/routes_case_runbooks.py`,
`backend/app/stores/runbook_runs.py`, `backend/app/agents/investigator.py`,
`backend/app/engine/runbook_performance.py`, `backend/app/engine/runbook_catalog.py`,
`backend/app/engine/threshold_tuner.py`, `backend/app/engine/precedent.py`,
`backend/app/engine/auto_close_review.py`, `backend/app/engine/analyst_outcomes.py`,
`backend/app/engine/stats.py`, `backend/app/models.py` (`RunbookRun`, `MatchExplanation`,
`RunbookCandidate`, `FeedbackEntry`, `Proposal`), `backend/app/config.py`
(`RunbookConfig`), `webui/src/soc/runbooks/run/RunbookStrip.tsx`,
`webui/src/soc/runbooks/run/ReasonDialog.tsx`,
`webui/src/soc/runbooks/run/StartRunbookDialog.tsx`,
`webui/src/soc/pages/casedetail/grading.tsx`.

Literature and products:

* Joachims, Granka, Pan, Hembrooke, Gay. Accurately interpreting clickthrough data as implicit feedback. SIGIR 2005. https://www.doi.org/10.1145/1076034.1076063
* Joachims, Swaminathan, Schnabel. Unbiased Learning-to-Rank with Biased Feedback. WSDM 2017. https://arxiv.org/abs/1608.04468
* Nanji et al. Medication-related clinical decision support alert overrides in inpatients. JAMIA 25(5), 2018. https://academic.oup.com/jamia/article/25/5/476/4569609
* Wright et al. Structured override reasons for drug-drug interaction alerts in electronic health records. JAMIA 26(10), 2019. https://pmc.ncbi.nlm.nih.gov/articles/PMC6748816
* Seidling et al. Coded entry versus free-text and alert overrides: what you get depends on how you ask. International Journal of Medical Informatics, 2010 (PubMed 20869911). https://www.pubmed.gov/20869911/
* Sculley et al. Hidden Technical Debt in Machine Learning Systems. NeurIPS 2015. https://papers.nips.cc/paper/5656-hidden-technical-debt-in-machine-learning-
* Jiang, Chiappa, Lattimore, György, Kohli. Degenerate Feedback Loops in Recommender Systems. AIES 2019. https://arxiv.org/abs/1902.10730v2
* Ensign, Friedler, Neville, Scheidegger, Venkatasubramanian. Runaway Feedback Loops in Predictive Policing. FAT* 2018. https://proceedings.mlr.press/v81/ensign18a.html
* Li, Chu, Langford, Schapire. A Contextual-Bandit Approach to Personalized News Article Recommendation. WWW 2010. https://arxiv.org/abs/1003.0146?context=cs
* Chapelle, Li. An Empirical Evaluation of Thompson Sampling. NeurIPS 2011. https://papers.nips.cc/paper/2011/hash/e53a0a2978c28872a4505bdb51db06dc-Abstract.html
* Bottou et al. Counterfactual Reasoning and Learning Systems. JMLR 14, 2013. https://arxiv.org/abs/1209.2355
* Parasuraman, Riley. Humans and Automation: Use, Misuse, Disuse, Abuse. Human Factors 39(2), 1997. https://journals.sagepub.com/doi/10.1518/001872097778543886
* Dietvorst, Simmons, Massey. Algorithm Aversion. Journal of Experimental Psychology: General 144(1), 2015. https://faculty.wharton.upenn.edu/wp-content/uploads/2016/11/20-Dietvorst-Simmons-Massey-2015.pdf
* Amershi et al. Guidelines for Human-AI Interaction. CHI 2019. https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/
* Alahmadi, Axon, Martinovic. 99% False Positives: A Qualitative Study of SOC Analysts' Perspectives on Security Alarms. USENIX Security 2022. https://www.usenix.org/conference/usenixsecurity22/presentation/alahmadi
* Dawid, Skene. Maximum Likelihood Estimation of Observer Error-Rates Using the EM Algorithm. Applied Statistics 28(1), 1979. https://ideas.repec.org/a/bla/jorssc/v28y1979i1p20-28.html
* UK ICO. Employment practices and data protection: monitoring workers. October 2023. https://ico.org.uk/media/for-organisations/uk-gdpr-guidance-and-resources/employment-information/employment-practices-and-data-protection-monitoring-workers-1-0.pdf
* Microsoft Learn. Get fine-tuning recommendations for your analytics rules in Microsoft Sentinel. https://learn.microsoft.com/azure/sentinel/detection-tuning
* ServiceNow. Train the classification solution to predict the assignment group (official) and community guidance on tuning Predictive Intelligence. https://www.servicenow.com/docs/r/H8yQl2SqBqnT6LbpTm28UQ/m4GX~Qeq8JBrjhP1wN02xw and https://www.servicenow.com/community/platform-analytics-articles/tuning-predictive-intelligence-models-part-1/ta-p/2301076
* Palo Alto Networks. Cortex XSOAR Administrator Guide, Machine Learning Models. https://docs-cortex.paloaltonetworks.com/r/Cortex-XSOAR/6.12/Cortex-XSOAR-Administrator-Guide/Machine-Learning-Models
* US patents 11882135 and 11563755 (ML-generated SOAR playbooks from analyst action sequences and accept or reject feedback). https://patents.google.com/patent/US11882135
* Google Cloud. Create and edit a playbook with Gemini (Google Security Operations SOAR). https://docs.cloud.google.com/chronicle/docs/soar/respond/working-with-playbooks/create-edit-playbook-with-gemini
* Ziegler et al. Productivity Assessment of Neural Code Completion. MAPS 2022. https://arxiv.org/abs/2205.06537
* Kremer et al. IC-SECURE: Intelligent System for Assisting Security Experts in Generating Playbooks for Automated Incident Response. arXiv 2023. https://arxiv.org/abs/2311.03825
* Gama, Žliobaitė, Bifet, Pechenizkiy, Bouchachia. A Survey on Concept Drift Adaptation. ACM Computing Surveys 46(4), 2014 (forgetting windows and decay). https://api.crossref.org/works/10.1145/2523813
