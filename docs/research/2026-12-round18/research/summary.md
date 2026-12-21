# Round 18 research: a visual case Summary

> **Pre-build research, kept as a record.** Written on 2026-12-08 before the Round 18 build. Where it differs from the specs and as-built notes in `docs/research/2026-12-round18/` (`chat-log-query/SPEC.md`, `case-summary/SPEC.md`, `ui-ux/FIXES.md`, `hunting/PLAN.md`), those are authoritative. Local paths, ports and the research agent's Journal entry were removed from this copy. Its evidence folder, `summary-work/`, was a scratch folder of the research run and was not kept.

## Summary (under 600 words)

- **The cause.** The Summary has no data graphic at all. On five seeded cases it holds 126 to 168 words, 15 or 16 icons of 24px or less, and zero bars, meters, axes or diagrams. The four or five `role="img"` elements are provenance-tag icons.
- **Flat hierarchy.** All six modules are grey panels of 14px sentences. Only the AI summary is larger (18px). At a 1460px pane, half the pane is empty.
- **A rule drives most of it.** "One home per fact" (`ui-standard.md:744-750`, `SummaryPanel.tsx:25-28`) bans the header's risk, verdict, confidence, severity and SLA from the Summary. Those are the facts that are naturally visual. The case's only chart (the risk meter and factor bars) sits folded in the inspector.
- **No requests of its own.** The Summary makes no request (`SummaryPanel.tsx:27-28`), so it cannot draw events or entities.
- **Two defects:**
  - The event span always reads "first seen" and never a range. `model.ts:161` reads `c.last_seen_millis`, which the server's Case never carries; the field exists only on `Cluster` (`models.py:447`).
  - Context counts only `related_case_ids`, which is empty in the Demo. Evidence on CASE-000036 lists four related cases.
- **Data already loaded, no new request:**
  - The triage read has the five risk factors with their weights, the auto-close bar for the verdict, the SLA clock, and MITRE techniques with tactics.
  - The case has verdict, confidence, `history`, `status_history` and `first_seen_millis`. First seen plus `risk_breakdown.inputs.span_seconds` gives a last-seen time at scoring.
  - The runbook run has every step's phase and state.
  - The rationale has the log queries the AI ran ("9 events matched").
- **Existing reads the Summary does not make yet:**
  - `/events` gives per-event times, IPs, users, hosts and severity. It needs `sources:read`, re-reads the SIEM and writes an audit row.
  - `/stages` gives the six-stage pipeline.
  - Keep `/threat-context` off the Summary: it may call enrichment providers.
- **Reusable components:** Panel, StatusDot, ListRow, the Explain kit, RiskExplain, DecisionExplain, SignalMeter, RiskFactorProfile, BarList, KpiTile, CaseHoverCard, ProvenanceTag, AskAi, OwnerMonogram and palette tokens.
  - `ATTACK_TACTIC_ORDER` (dashboard widget) should move to `lib/`.
  - Avoid `charts.tsx` (recharts). Copy `MetricHoverTrend`'s hand-built SVG instead.
- **How the leading tools do it** (Sentinel, Defender XDR, XSIAM, Google SecOps, Splunk ES 8, Elastic Attack Discovery, CrowdStrike, Datadog):
  - an instrument row of a few values with their thresholds;
  - a kill-chain or tactic strip;
  - entities as typed chips with a risk flag and counts;
  - time on an axis;
  - related incidents as records;
  - the AI narrative as one bounded block.
  - NN/g: use length and position for amounts and colour for category, and avoid gauges.
- **The redesign:**
  - A **Situation band** with three instruments:
    - verdict, and confidence against the auto-close bar;
    - the risk shown as a stacked bar of its five weighted factors;
    - the SLA as elapsed time against the target.
  - The **AI summary** (three lines, recommended action, "Logs queried").
  - **Response**: runbook steps as a strip grouped by phase.
  - **Attack chain**: 15 tactic cells in order, the case's tactics lit.
  - **Activity**: events and lifecycle markers on one time axis, with the time to detect.
  - **Scope**: entity rows with role, internal or external, reputation and count.
  - **Related**: chips with a verdict dot.
  - Decision, Detection, Context and Timeline as text modules go away. Their facts move into these encodings, and the explanatory sentences move into the explain panels.
- **Phasing:**
  - Phase 1 needs no backend change.
  - Phase 1b adds the `/events` and `/stages` reads.
  - Phase 2 (small, additive): a recorded, never-indexed `Case.event_digest` (entity roll-up by role, severity histogram, `last_seen_millis`) and a `related` list on the triage read.
- **Non-negotiables:** all 12 hold. No `decide()` change, no model call, no new dependency, entry chunk unchanged.
- **Decisions you need to make:**
  - D1 amend the one-home rule (required);
  - D2 let the Summary fetch;
  - D3 keep or remove the inspector's factor disclosure;
  - D4 the mapping exception for Phase 2;
  - D5 whether the band comes before the AI summary.

---

# FULL REPORT: Round 18 research, a visual case Summary

Scope: why the case Summary tab reads as "just text", what data and components already exist to fix it, how leading SOC tools make their incident overview visual, and a concrete redesign with phasing.

**Method.**
- The seeded Demo (`DEMO_MODE=seeded`, its own ports, signed in as Admin).
- Playwright at deviceScaleFactor 1.
- Five cases of different kinds, each at case pane widths of 687px, 1096px and 1460px, in light and dark.
- Every API field below was read live from the Demo.

**Path correction.** The task named `webui/src/soc/casedetail/summary/**`. The real folder is `webui/src/soc/pages/casedetail/summary/**`.

## 0. Short answer

**What is wrong.** The Summary has no data graphic. Measured on every case:
- 126 to 168 words;
- 15 or 16 icons of 24px or less;
- zero charts, bars, meters or diagrams (the four or five `role="img"` elements are provenance-tag icons).

Every module is a grey panel of 14px sentences with one 18px paragraph on top. At 1460px half of the pane is empty, and the widest modules hold three lines.

**Why: mostly a rule, not missing data.**
- Round 17 wrote "one home per fact": the Summary must never restate the header's severity, status, risk, AI verdict and confidence, owner or SLA (`docs/development/ui-standard.md:744-750`, `SummaryPanel.tsx:25-28`). Those are exactly the facts that are naturally visual.
- The one visual encoding a case has (the risk meter and the factor bars) lives in the inspector, folded behind "Show risk factors" (`SignalProfile.tsx:46-84`, `:241-308`).
- The Summary also "makes no request of its own" (`SummaryPanel.tsx:27-28`), so it cannot draw the events, entities or build story that other reads already serve.

**Most of the data is already in the browser:**
- the triage read: the five recorded risk factors with their weights, the auto-close bar for the verdict, the SLA clock, and the MITRE techniques with tactics;
- the case: verdict, confidence, history and status history;
- the runbook run: every step's phase and state;
- the rationale: the log queries the AI ran.

Two existing reads (`/events`, `/stages`) add per-event times, users, hosts and IPs, and the six-stage pipeline.

**Recommendation.**
- Replace the six text modules with a "Situation band" of three instruments: verdict and confidence against the auto-close bar, a risk composition bar, and an SLA clock.
- Keep the AI summary as the one prose block.
- Add four visual modules:
  - Attack chain (a MITRE kill-chain strip);
  - Activity (events on a time axis with the case's lifecycle markers);
  - Scope (entity cards with role, count, internal or external, reputation);
  - Response (the runbook as a phase strip).
- Phase 1 needs no backend change. One small additive backend change (a recorded `event_digest` on the case) makes Scope and Activity robust when source events age out.

## 1. Live audit: why it reads as "just text"

Cases shown (seeded Demo):

| Case | Kind | Status | Verdict, confidence | Risk | Events | MITRE | Screens |
|---|---|---|---|---|---|---|---|
| CASE-000044 (demo-recent-00000539-0000) | True positive, open, runbook running | escalated | TRUE_POSITIVE 0.99 | 20 | 6 | 2 (T1566, T1078) | c44-tp-open-* (6 shots) |
| CASE-000036 (demo-00000539-0006) | True positive resolved by a person | resolved | TRUE_POSITIVE 0.71 | 50 | 9 | 1 (T1190) | c36-tp-resolved-* |
| CASE-000038 (demo-00000539-0003) | False positive closed automatically | closed | FALSE_POSITIVE 0.97 | 22 | 6 | 1 (T1595) | c38-fp-autoclosed-* |
| CASE-000037 (demo-00000539-0004) | Needs human, SLA overdue 42h | escalated | NEEDS_HUMAN 0.88 | 19 | 9 | 1 (T1078) | c37-nh-escalated-* |
| CASE-000030 (demo-00000539-0013) | Needs human, on hold, data staging, overdue 4d | on_hold | NEEDS_HUMAN 0.57 | 18 | 9 | 1 (T1048) | c30-nh-onhold-* |

**"Many entities".** The Demo has no case with more than one primary entity, because `Case.entity` is a single value (`backend/app/models.py:2052`). The events behind a case do name more. CASE-000036's events carry:
- source IP 192.0.2.176;
- user `anonymous`;
- host `web-api`;
- destination 10.80.0.12 (`GET /api/cases/demo-00000539-0006/events`, `rows[*]` and `rows[*]._raw.dst`).

The Summary shows only the first.

**DOM probe** on the Summary panel at 1540px (`summary-work/measure.cjs`):

| Case | Words | Data graphics | Icons (24px or less) | Module area covered by text boxes | Panel height |
|---|---|---|---|---|---|
| CASE-000044 | 168 | 0 | 16 | 22% | 814px |
| CASE-000036 | 137 | 0 | 16 | 23% | 640px |
| CASE-000038 | 126 | 0 | 15 | 22% | 625px |
| CASE-000037 | 165 | 0 | 16 | 22% | 814px |
| CASE-000030 | 164 | 0 | 16 | 21% | 814px |

**What is wrong, concretely:**

1. **No visual encoding.** The page has no bar, meter, axis, quantity-carrying colour or diagram. The only coloured shapes are the provenance tags (AI, Code, SIEM). The inspector beside it at least has the risk meter (20/100 with a bar).
2. **Flat hierarchy.**
   - Module titles are 14px semibold, the body is 14px regular and captions are 12px. Only the AI summary is 18px (`AiSummaryModule.tsx:93`).
   - No numeral on the Summary is larger than 14px.
   - The eye lands on the AI paragraph and then has nowhere to go: every other module has the same panel, weight and size.
3. **The most decision-relevant facts are absent by rule.** Verdict, confidence, risk, severity and SLA appear only in the 12px header meta strip.
   - CASE-000037 is 42 hours overdue and CASE-000030 is four days overdue.
   - The Summary says nothing about that time pressure. The only signal is small red header text (c37-nh-escalated-wide-light.png, c30-nh-onhold-mid-dark.png).
4. **Prose where a picture belongs.** The Decision module is three sentences describing a comparison of two numbers with a threshold (`DecisionModule.tsx:282-309`; words from `model.ts:185-207`, `:267-318`):
   - "Sent to an analyst by the case policy."
   - "True-positive auto-close is off, so a person decides."
   - "Made by code against the auto-close policy, never by the model."
5. **Repeats.**
   - "Sent to an analyst by the case policy" appears in Decision and again as a Timeline row.
   - Detection's trigger lead repeats what Evidence states in full.
   - Provenance tags repeat on every module and every Timeline row.
6. **The Timeline is a list, not a timeline.** It has five rows of time, icon and sentence (`TimelineModule.tsx:300-335`), with no axis. A 10-minute detection gap and a 4-hour human response look the same. "Times in UTC" and "How this case was built" are more text at its foot.
7. **Detection wastes width.**
   - At 1460px, Detection is 935px wide and holds one sentence and two label/value pairs.
   - The event span always reads "first seen 18:56 UTC", never a range: `model.ts:161` reads `c.last_seen_millis`, which the server's Case never has (it exists only on `Cluster`, `backend/app/models.py:447`).
8. **Context hides what Evidence shows.** Context counts only `Case.related_case_ids` (`SummaryPanel.tsx:82-85`), which is empty on every Demo case. Evidence on CASE-000036 lists four related cases (same-entity history from the threat-context read).
9. **Sparse grid at width.** At 1460px the content ends about 770px from the top of the window; the lower half is empty. Context at 935x190px holds two technique lines.
10. **Dark mode** has the same structure on near-black. Contrast is fine; hierarchy is not.

## 2. Data already available without new backend work

**Fields the Case Detail page already holds when the Summary renders.** Every row below is loaded today; the Summary just does not draw it.

| Fact | API and field | Visual use |
|---|---|---|
| Risk score | case `risk_score`; triage `chips.risk.value` and `display` | numeral plus bar |
| Five risk factors and their weights | triage `chips.risk.breakdown.{volume,velocity,reputation,diversity,asset_criticality}`, `breakdown.inputs.weights`, `total_weight` (`routes_triage.py:162-218`; `RiskInputs`, `models.py:313-375`) | stacked contribution bar, value x weight / total_weight. CASE-000036: reputation 30.0, volume 14.6, diversity 3.0, velocity 1.9, asset 0, total 49.6 |
| Recorded risk inputs | `risk_breakdown.inputs.event_count`, `span_seconds`, `rate_per_minute`, `rule_values`, `reputation_input`, `reputation_source`, `asset_match`, `scored_at` | reputation dot for the primary IP; event span (first seen plus `span_seconds`) |
| Severity | `severity_band`, `severity_source`; triage `chips.severity` | label and colour on markers |
| Priority, impact, urgency | `priority_level`, `impact_band`, `urgency_band`; triage `chips.priority`, `chips.impact` | P chip |
| Verdict and confidence | `verdict`, `confidence`, `verdict_history[]` | verdict banner; confidence marker |
| Auto-close bar for the verdict | triage `auto_close_policy.{verdict_class,enabled,min_confidence,max_risk_score,objection_window_minutes}` (`routes_triage.py:251-274`), passed as the `policy` prop | threshold tick on the confidence track; risk-ceiling tick |
| Who decided | `decision_by`; `history[]` entries with `event: decision`, `rationale`, `status`, `escalate` | banner caption; lifecycle marker |
| Lifecycle times | `created_at`, `first_seen_millis`, `acknowledged_at`, `first_response_at`, `status_history[]`, `history[].ts` (`attach` entries carry `added_events`) | case clock axis with markers |
| SLA | triage `sla.{state,target_minutes,due_at,elapsed_minutes,breached,running,clocks.response,clocks.resolution}`, held as `serverSla` | SLA bar |
| MITRE | triage `mitre[].{id,name,tactics}` and `mitre_total` (at most 8; `routes_triage.py:209-221`), held as `triageMitre` | kill-chain strip |
| Trigger | `trigger_reason.{mode,n,window_seconds,observed_count,window_start,window_end,severity_min,severity_max,rule_values}` | trigger chip; window band on the axis |
| Source | `source_id`, `source_name`, `source_breakdown{}` | SourceMark on the axis |
| Primary entity | `entity.{type,value}`; scope from `caseFacts.entityScope` (`caseFacts.ts:80`) | entity card |
| Related cases and campaign | `related_case_ids[]`, `cross_source_cluster_id`; campaign via `GET /api/cases/{id}/campaign` (`CaseDetail.tsx:1095`) | chips with a verdict dot |
| Runbook progress | `RunbookRun.snapshot.steps[].phase`, `steps{id:{status}}`; `numberedSteps()` and `runProgress()` (`soc/runbooks/run/model.ts:105-125`) | phase-segmented strip |
| AI work | rationale `tools[].{tool,query,summary}` (for example "9 event(s) matched; returning 9."), `reasoning`, `evidence[]`; `agent_persona`; `token_cost` (null without `cost:view`); `InvestigationView` for a live run | "Logs queried" chip; AI run ring |
| Automation and notifications | `automation_actions[]`, `notifications_sent[]` | count badges on the decision marker |
| People's grading | `feedback[]`, `disposition`, `caseOutcome()` | "agrees with the AI" mark |

**Existing reads the Summary does not make today.**

| Read | Fields | Cost and caveats | Use |
|---|---|---|---|
| `GET /api/cases/{id}/events?limit=50` (`routes_case_events.py:267`) | `rows[].{ts,source_ip,user,host,rule,severity,message,_raw}`, `expected`, `available`, `reason` | Needs `cases:read` and `sources:read`. Re-reads the source on the read-only client (#1). Writes one coalesced `case.events_viewed` audit row per viewer per case per 10 minutes (`routes_case_events.py:37-40`). Unavailable for push sources and for aged-out events. | event ticks or histogram; entity roll-up with counts |
| `GET /api/cases/{id}/stages` (`routes_triage.py:1499`) | Six stages with headlines ("9 alerts from IBM QRadar SIEM", "Risk 50/100", "Routed to web specialist", "Verdict: true positive · conf 71%", "Escalated by policy") and `risk_calculation.factors[].contribution` | Pure read, no model call. Today it loads lazily for the "How this case was built" sheet. | pipeline strip |
| `GET /api/cases/{id}/timeline` | AI spans with latency, tokens and cost | Lazy today (AI investigation tab). | AI step strip (optional) |
| `GET /api/cases/{id}/threat-context` (`routes.py:9138`) | `related_cases[]` (case_number, verdict, score), `clustering.related_cases[].relationship`, `ioc_reputation[]` | Builds an `EnrichTool` and may call enrichment providers on a cache miss (`threat_context.py:87-150`). Keep it off the Summary. | related chips; better through a small additive read (5.8) |

**Not available anywhere:** a recorded entity roll-up beyond the primary entity, and the case's last event time. Both are in the cluster at creation (`Cluster.member_events`, `Cluster.last_seen_millis`, `models.py:436-447`) and are dropped.

## 3. Components the Console already has

| Component | Path | Fit |
|---|---|---|
| Panel, SectionTitle, PANEL_GAP | `webui/src/design-system/panel.tsx:88`, `:193` | keep as the module frame |
| StatusDot | `design-system/status-dot.tsx:44` | reputation and scope dots |
| ListRow, ListRows | `design-system/list-row.tsx:76` | entity rows; related cases |
| Callout | `design-system/callout.tsx` | the investigation error notice |
| SourceMark | `@/design-system` | source mark on the axis |
| Explain kit (ExplainTrigger, ExplainPanel) | `design-system/explain/` | every derived number |
| RiskExplain, RiskDerivation, DecisionExplain, FactExplain | `soc/pages/casedetail/explain/RiskExplain.tsx:50`, `DecisionExplain.tsx:61` | wrap the risk bar and the gate meter |
| SignalMeter, RiskFactorProfile, riskFactorBarColor, caseRiskFactors | `soc/pages/casedetail/SignalProfile.tsx:46`, `:241`, `:99`, `:312` | factor rows and band colours; already accessible |
| RiskGauge (SVG arc with an optional notch) | `soc/components/RiskGauge.tsx:90` | possible numeral ring; see 4.9 on rings |
| BarList | `soc/components/BarList.tsx:60` | entity counts, rule counts |
| KpiTile, KpiTileGrid | `soc/components/KpiTile.tsx:696`, `:1597` | band numerals that never truncate |
| MetricHoverTrend (hand-built SVG columns) | `soc/components/MetricHoverTrend.tsx:1-20` | the pattern for the event histogram |
| Sparkline, MiniBars, DonutChart, HBarChart, TrendArea | `soc/components/charts.tsx:435`, `:475` | Avoid: they import recharts (about 422 kB per the `KpiTile.tsx` comment), which Case Detail does not load today. |
| AreaSpark, MultiSeriesTrend | `soc/components/charts-soc.tsx:135`, `:248` | Avoid: same recharts problem. |
| MitreHeatmap (DOM grid, viridis ramp, screen-reader table) | `soc/components/MitreHeatmap.tsx:111` | Built for coverage counts, too heavy for one case's 1 to 8 techniques. Reuse its screen-reader table pattern. |
| ATTACK_TACTIC_ORDER | `soc/dashboard/widgets/mitre.tsx:38-55` | The kill-chain order: 15 tactics plus the legacy "Defense Evasion". Move it to `lib/` so the case chunk does not import the dashboard widget chunk. |
| CaseHoverCard | `soc/components/CaseHoverCard.tsx:53` | related case chips |
| ProvenanceTag (icon variant) | `soc/components/ProvenanceTag.tsx:122` | one per instrument |
| AskAiChip, casedetail AskAi, CopyChip | `soc/components/AskAiChip.tsx:103`, `casedetail/shared.tsx` | entity cards |
| OwnerMonogram | `soc/components/OwnerMonogram.tsx:49` | person markers |
| TraceTimeline, traceCountsText | `soc/components/TraceTimeline.tsx:134` | AI step counts |
| StageTimeline | `soc/pages/casedetail/StageTimeline.tsx:348` | stays in the sheet |
| ClusterFormationDiagram | `soc/pages/casedetail/ClusterFormationDiagram.tsx:162` | precedent for a pipeline graphic |
| Palette: SEVERITY_COLOR, VERDICT_COLOR, scoreBand, sequential, CATEGORICAL | `soc/components/palette.ts:146`, `:167`, `:224`, `:126`, `:71` | all colours |
| nextStep, numberedSteps, runProgress, PHASE_LABEL | `soc/runbooks/run/model.ts`, `soc/runbooks/shared/labels` | the Response strip |

## 4. What leading tools do, and why they read as visual

**4.1 Microsoft Sentinel incident details.**
- A left panel always shows severity, status, owner and the first entities.
- The Overview tab is four widgets:
  - Incident timeline ("can help you reconstruct the timeline of attacker activity");
  - Similar incidents (up to 20, with a "Similarity reason");
  - Entities;
  - Top insights.
- Source: https://learn.microsoft.com/en-us/azure/sentinel/investigate-incidents
- Takeaway: the overview is lists of things (alerts, entities, incidents) with icons and severity, not sentences about them.

**4.2 Microsoft Defender XDR incident.**
- The Summary page "gives you a snapshot glance":
  - "Alerts and categories: A visual and numeric view of how advanced the attack has progressed against the kill chain";
  - "Scope: Displays the number of impacted devices, users, and mailboxes. It lists the entities in order of risk level";
  - Evidence: "the number of entities affected".
- The attack story graph shows "where it started, and how far the attacker went".
- The queue's side pane shows "the priority assessment, the factors influencing the priority score".
- Source: https://learn.microsoft.com/en-us/defender-xdr/investigate-incidents
- Takeaway: kill-chain progression, counted scope and score factors are first-class.

**4.3 Cortex XSIAM case.**
- The case Overview has:
  - a Grouping graph ("a visual mapping of how issues and artifacts are linked together");
  - Evidence causality chains;
  - an Issue feed ("a chronological visualization of the case lifecycle");
  - Associated assets and artifacts;
  - MITRE ATT&CK tactics and techniques.
  - Source: https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/investigation-and-response/analyze-and-resolve-cases/analyze-case-details
- Artifacts are grouped "by class, such as User, Hash, or IP"; "malicious artifacts as identified by WildFire are highlighted red"; hover shows key details; each has Ask AI.
  - Source: https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/investigation-and-response/analyze-and-resolve-cases/analyze-case-details/associated-assets-and-artifacts.md
- The incident MITRE widget "displays the number of alerts associated with each tactic and technique".
  - Source: https://docs-cortex.paloaltonetworks.com/r/Cortex-XSIAM/Cortex-XSIAM-Documentation/Manage-incidents (seen through a search result; the page now redirects).

**4.4 Google SecOps case Overview.**
- Admin-composed widgets:
  - Alerts, with "Switch to timeline view";
  - Entities highlights;
  - Entities graph ("a visual graph of case entities");
  - Statistics ("distribution graphs for selected entity fields");
  - Recommendations (similar cases);
  - Gemini Summary;
  - Quick Actions.
- Source: https://docs.cloud.google.com/chronicle/docs/soar/investigate/working-with-cases/whats-on-the-case-overview-tab
- Takeaway: the AI summary is one widget among graphs.

**4.5 Splunk Enterprise Security 8.**
- The intermediate findings (risk) timeline plots findings by time on x and risk score on y.
- Icons are colour-coded by risk severity, with entity-type icons and tooltips, and the timeline is linked to a table below.
- Source: https://help.splunk.com/en/splunk-enterprise-security-8/administer/8.8/risk-based-alerting/access-the-intermediate-findings-timeline-to-review-findings-in-splunk-enterprise-security

**4.6 Elastic Attack Discovery.**
- The attack flyout Overview has three sections:
  - Attack Summary (LLM text);
  - Visualizations, with "an Attack Chain diagram that maps the attack to MITRE ATT&CK tactics";
  - Insights, with Entities and Correlation panels.
- The header shows title, status, alert count and assignees.
- Sources: https://www.elastic.co/docs/solutions/security/ai/attack-discovery/manage-discoveries-from-attacks-page and https://www.elastic.co/docs/solutions/security/ai/attack-discovery

**4.7 CrowdStrike Falcon.**
- The case management workbench "provides an elegant visual graph of attack activity, asset relationships, and threat context".
- The product page says: "Visualize the complete attack path ... from a clear, intuitive graph".
- Source: https://www.crowdstrike.com/en-us/platform/next-gen-siem/incident-management/
- Public detail is thin.

**4.8 Datadog incident Overview.**
- Modules:
  - a Condensed Timeline ("when status changes occurred and when impact started and ended");
  - Latest Notifications;
  - Pending Tasks;
  - Responders with avatars;
  - the five most recent timeline entries.
- Source: https://docs.datadoghq.com/service_management/incident_management/investigate/

**4.9 Perception guidance (NN/g).**
- Length and 2D position are judged most accurately.
- "Don't encode magnitude with color."
- Pies, donuts and gauges make values hard to compare.
- Dashboards are for "at-a-glance information on which users can act quickly".
- Source: https://www.nngroup.com/articles/dashboards-preattentive/
- For the Summary: prefer linear bars with markers over rings.

**Common traits that make them read as visual:**
- a few large values with their thresholds;
- a kill-chain or tactic strip;
- entities as typed chips or cards with a risk flag and counts;
- time on an axis;
- related incidents as clickable records with a verdict;
- the AI narrative as one bounded block among graphics.

None of them explain a threshold in three sentences.

## 5. Proposed redesign

### 5.1 Principles

1. **Picture first, words second.** Each module leads with an encoding and carries one caption. The prose stays in the AI summary.
2. **Show the why, not a copy of the chip.** The header keeps the current values as chips. The Summary draws the instrument behind each one: confidence against the auto-close bar, the risk's composition, the SLA clock. This needs decision D1.
3. **Length and position for quantities; colour for category and state.** Severity, verdict and score bands use the existing tokens, always with a word.
4. **Honest data.** Show recorded values only; missing data reads "not recorded" or an em dash, never zero (ui-standard "Evidence-led analytics", `ui-standard.md:2100-2120`). Derived numbers sit inside explain triggers (`ui-standard.md:798`).
5. **No chart library in the case pane.** Use hand-built SVG and CSS. No new dependency; the entry chunk is untouched.
6. **One provenance tag per instrument**, not one per row.

### 5.2 Layouts

The widths follow the existing `@container/summary` breakpoints (`SummaryPanel.tsx:137-140`): one column below 36rem, two from 36rem, three from 64rem. The measured panes were about 700px (two columns), about 1100px (three columns, compact) and about 1500px (three columns, wide).

**About 1500px pane:**

```
+------------------------------------------------------------------------------------------------+
| SITUATION                                                                                      |
| [shield] TRUE POSITIVE  AI         | RISK 50 /100            Code | RESPONSE SLA         Code   |
| 71% confident                      | [####======...........] .   | [=========|.....]           |
| 0%  [------------o-----|---] 100%  |  reputation 30  volume 15   |  met 10m after open         |
|      held for a person: TP          |  diversity 3  velocity 2    |  resolution 3h52m of 24h    |
|      auto-close is off              |  asset 0   (score = sum)    |                             |
| Resolved by asha.iyer, agrees with the AI                                                      |
+------------------------------------------------------------------------------------------------+
+------------------------------------------------------------+ +-------------------------------+
| AI summary                                     AI          | | Response              3 of 7  |
| The web firewall blocked an exploit attempt against the    | | Triage Invest Contain Erad .. |
| loan API from one address. The same address retried ...    | | [###][###|#..][...][...][..]  |
| > Recommended: Contain and monitor                         | | Next: Involve HR or legal ... |
| Logs queried: ip : "192.0.2.176" -> 9 events               | | Investigate, step 4 of 7  ->  |
+------------------------------------------------------------+ +-------------------------------+
+------------------------------------------------------------------------------------------------+
| Attack chain                                                                    AI  2 of 15    |
| Recon  ResDev  [Initial Access]  Exec  [Persistence]  [PrivEsc]  [Stealth]  CredAcc  ... Impact|
|                  T1566 Phishing        T1078 Valid Accounts (4 tactics)                        |
+------------------------------------------------------------------------------------------------+
+------------------------------------------------------------+ +-------------------------------+
| Activity                                        SIEM, Code | | Scope                 4 seen  |
|  9 events  06:33 to 06:42 UTC   every occurrence, sev 90    | | [ip]   192.0.2.176 ext  * 100 |
|  | | | | | | | | |                                         | |        primary, source   9 ev |
|  +----+----+----+----+----+----+----+----+----+----+---   | | [user] anonymous          9 ev|
|  o first  <10m to detect>  <> opened <> sent to analyst     | | [host] web-api    int     9 ev|
|  ... ... ...  (o) asha.iyer acknowledged    (o) resolved    | | [ip]   10.80.0.12 dest    9 ev|
|  06:30        07:00          08:00          10:35           | |  Copy  Ask AI on each         |
+------------------------------------------------------------+ +-------------------------------+
+------------------------------------------------------------------------------------------------+
| Related                    (o)CASE-000001 TP same entity  (o)CASE-000042 TP  (o)CASE-000033 TP |
+------------------------------------------------------------------------------------------------+
```

**About 1100px pane:**
- The band keeps its three instruments in one row; each caption wraps to two lines.
- The AI summary spans two columns, with Response beside it.
- The Attack chain spans all three columns.
- Activity spans two columns, with Scope beside it.
- Related is a chip row.

```
+--------------------------------------------------------------------------+
| TRUE POSITIVE 71%  [----o---|-] | RISK 50 [####===...] | SLA [=====|..]  |
+--------------------------------------------------------------------------+
+-----------------------------------------------+ +------------------------+
| AI summary (3 lines) + Recommended + Logs     | | Response  3/7 phases   |
+-----------------------------------------------+ +------------------------+
+--------------------------------------------------------------------------+
| Attack chain: [Initial Access] - [Persistence] - [PrivEsc] - [Stealth]   |
|   (unlit tactics shown as short ticks between lit ones)                  |
+--------------------------------------------------------------------------+
+-----------------------------------------------+ +------------------------+
| Activity axis                                 | | Scope (4 rows)         |
+-----------------------------------------------+ +------------------------+
| Related chips                                                            |
+--------------------------------------------------------------------------+
```

**About 700px pane:**
- The band becomes two rows: verdict and confidence on top, then Risk and SLA side by side.
- Response and Scope pair up; every other module takes the full row.
- The attack chain shows only the lit tactics as connected chips, with "4 of 15 tactics" and a 15-tick position strip under them.

```
+---------------------------------------------+
| TRUE POSITIVE  71%  [------o----|--]  bar .85|
| held for a person: TP auto-close off         |
+----------------------+----------------------+
| RISK 50 [###==....]  | SLA [=======|..]     |
+----------------------+----------------------+
| AI summary                                   |
+----------------------+----------------------+
| Response             | Scope                |
+----------------------+----------------------+
| Attack chain (lit tactics as chips + ticks)  |
| Activity axis (fewer labels)                 |
| Related chips                                |
+---------------------------------------------+
```

**Phone (below 36rem):**
- One column, in the same DOM order.
- The axis keeps only its first and last labels; chips wrap.
- `scrollWidth` must stay within the viewport (the Round 17 A4 check in `docs/research/2026-12-round17/case-summary/measure-case-summary.mjs`).

**DOM and reading order (fixed):** notices (review sample, investigation error), Situation, AI summary, Response, Attack chain, Activity, Scope, Related.

**First glance:** the verdict word and the two numerals (confidence and risk), then the AI summary.

### 5.3 Modules and their encodings

| Module | Encoding | Data | Backend |
|---|---|---|---|
| Situation: verdict and gate | Verdict word with icon and VERDICT_COLOR. A 0 to 100% confidence track with a marker at the confidence and a labelled tick at `min_confidence` ("auto-close bar 0.85"). When auto-close is off for the verdict class, the track is hatched and says "auto-close off for true positives"; needs-human shows "never auto-closes" with no bar. Caption: the existing decision line, plus "agrees with the AI" from the grade. | `verdict`, `confidence`, triage `auto_close_policy`, `decisionSummary()` (`model.ts:267`), `caseOutcome()`, `feedback[]` | None. Wrapped in DecisionExplain; labelled "today's policy" when the recorded gate is not loaded. |
| Situation: risk composition | A numeral over a 0 to 100 track filled by five stacked factor segments, each of length value x weight / total weight, with two-word labels. A ceiling tick at `max_risk_score` when auto-close is on. Caption "Mostly reputation". | triage `chips.risk.breakdown` and `inputs.weights` | None. Wrapped in RiskExplain; the tooltips reuse RISK_FACTOR_META. |
| Situation: SLA clock | Elapsed time against the target, with a due tick. An overrun extends in `--critical` with "overdue by 4d"; a stopped clock reads "met 10m after open". | triage `sla` (`triageSla()`, `triageReads.ts:58`) | None |
| AI summary | Keeps its role (G17), cut to three lines at 16px. The recommended action becomes one pill line. A "Logs queried" line shows the first `rationale.tools[]` query in InlineCode with its matched count, and the run ring shows while a run is active. | `rationale.reasoning`, `recommended_action`, `rationale.tools[]`, `aiRun` | None |
| Response | Step cells grouped by the six phases, filled by state: done; not applicable (hatched); blocked (red outline); waiting; to do. The next step is ringed; its title and "Open step" sit under the strip, with "3 of 7". | `runbookRun`, `numberedSteps()`, `nextStep()` | None |
| Attack chain | 15 tactic cells in ATTACK_TACTIC_ORDER. Lit cells take the AI tone and show the technique ids under them; unlit cells are muted ticks. One technique spanning several tactics draws one bracket across them. "+N more" opens Threat context. | triage `mitre[].tactics`, `mitre_total` | None. Move ATTACK_TACTIC_ORDER to `lib/`. |
| Activity | One time axis from the first event to now or to the close. The top lane shows event ticks (a histogram when there are many) coloured by severity. The bottom lane shows lifecycle markers: diamonds for the code (opened, decided) and monograms for people (acknowledged, resolved), with a brace "10m to detect" and a faint band for the trigger window. Caption chips: "Every occurrence", "severity 90". | Phase 1: `first_seen_millis`, `inputs.span_seconds` and `event_count` (a span bar), `created_at`, `history[]`, `status_history[]`, `trigger_reason`. Phase 1b: `/events` `rows[].ts` and `severity`. | Phase 1 none; Phase 2 `event_digest` |
| Scope | Entity rows with a type icon, the value in InlineCode, and role words (primary, source, destination, account, device). An internal or external dot from `entityScope`, a reputation dot for the primary IP from the recorded `reputation_input` ("at investigation"), and an event-count bar (BarList). Copy and Ask AI on each row. | Phase 1: the primary entity and `rule_values`. Phase 1b: distinct `source_ip`, `user` and `host` from `/events` with counts. Phase 2: the recorded roll-up. | Phase 2 for robustness |
| Related | Chips with a verdict dot, the case number and the relationship words; each opens CaseHoverCard. The campaign gets its own chip. | `related_case_ids`, campaign read | Small additive read (5.8) |

### 5.4 What moves out or goes away

- **Decision's three sentences** become the gate meter and one caption.
  - The authority sentence moves into the meter's explain panel and the Decision record sheet.
  - The Code tag and "View record" stay on the band.
- **Detection disappears.**
  - Its trigger lead becomes the Activity caption chips.
  - Its entity row moves to Scope.
  - Its event count moves to the Activity caption.
- **Context splits** into Attack chain and Related.
- **The Timeline becomes the Activity axis.**
  - "{n} more in Activity" becomes the "All activity" link.
  - "Times in UTC" becomes the axis label.
  - "How this case was built" stays as a link on the axis (later it can become a strip, 5.9).
- **Per-row provenance icons go;** each instrument carries one tag.
- **The inspector's Signal meter** can stay as a digest. Its factor disclosure can go once the Summary draws the factors (D3).

### 5.5 Empty and partial states

- **AI has not assessed:** the verdict cell reads "Awaiting AI" in a neutral tone, with the run ring when the run is queued or running. There is no gate meter; Risk and SLA still show.
- **Policy not known** (an older server, or the read failed): the track shows without a tick and says "policy not known".
- **No recorded risk inputs** (a case scored before 0.2.0): the risk bar shows the total as one segment, with "factors not recorded".
- **No MITRE techniques:** the Attack chain does not render. For a true positive, the AI summary footer may say "No ATT&CK technique mapped".
- **Events not retrievable** (`available: false` with `push_source_not_retrievable`, `aged_out` or `source_unavailable`, or the viewer lacks `sources:read`):
  - Activity draws only the span bar and the markers, with the reason on one muted line.
  - Scope shows only the primary entity.
  - Never draw zero events.
- **No SLA:** the cell is omitted and the band reflows to two instruments.
- **No runbook:** Response does not render.
- **No related cases:** Related does not render.
- **Missing values** are an em dash with the reason, never 0.

### 5.6 Motion

Motion follows `ui-standard.md:1740-1780` and explains state change only.
- No draw-in or count-up on static data.
- Allowed:
  - the existing AI run ring while a run is queued or running;
  - one short opacity and transform cue on an instrument whose value changed through SSE (new events attached, or a re-investigation's verdict), keyed to the payload;
  - 120ms hover and focus emphasis on markers.
- Reduced motion: everything is static.

### 5.7 Accessibility

- **Each graphic** has `role="img"` with an accessible name that states the full reading (for example "Confidence 71 percent; the auto-close bar is 85 percent; true-positive auto-close is off"). A visually hidden list or table carries the same data (the MitreHeatmap pattern).
- **Never colour alone** (WCAG 1.4.1): verdict and severity words, hatching for not applicable, an outline for blocked, a dot plus words for scope and reputation.
- **Interactive parts** are buttons with 24px targets (WCAG 2.5.8), focus rings, and hover cards that also open on focus.
- **Numerals** are tabular and never truncated.
- **New colour pairs** go through the existing contrast gate in both themes and in forced colours.
- **Keyboard order** equals DOM order. The Alt+1 to Alt+6 tab shortcuts and the section links keep working.

### 5.8 Non-negotiables and backend tiers

**Non-negotiables.**
- #3: nothing on the Summary decides. The gate meter draws recorded inputs against the policy in `autoCloseLine`'s words (`model.ts:185-207`) and labels a re-derivation "today's policy". `decide()`, `engine/risk.py` and `engine/signatures.py` are untouched.
- #6 and #7: no model call, and nothing goes to a model.
- #1: the only log re-read is the existing `/events` route on the read-only client, in Phase 1b only.
- #9: entity, rule and event values render as text nodes or InlineCode. Tactic and technique names come from the curated corpus.
- #12: Phase 1 and Phase 1b need no backend change.

**Phase 1: no backend change.**
- Ships: the Situation band; the AI summary with the logs line; Response; Attack chain; the Activity span and markers; Scope with the primary entity and recorded reputation; Related from `related_case_ids` and the campaign.
- Also fixes the "first seen" span: use `first_seen_millis + risk_breakdown.inputs.span_seconds`, labelled "at scoring", instead of the absent `last_seen_millis` (`model.ts:160-169`).

**Phase 1b: existing reads.**
- `/events?limit=50`, only when the viewer holds `sources:read`.
- `/stages`.
- Both fetched lazily after first paint.
- Cost: one source read per open, plus a coalesced audit row.

**Phase 2: small additive backend change (recommended).**
- `Case.event_digest`:
  - written at case creation and updated on attach, from the cluster already in memory;
  - holds distinct values per role (source IP, destination, user, host, process, file hash, URL) with counts, capped at about 20 per role;
  - plus a 24-bucket severity histogram, rule counts and `last_seen_millis`;
  - stored and never indexed, like `risk_breakdown.inputs` (the Round 16 additive mapping exception pattern, `backend/app/es/indices.py`);
  - older cases read "not recorded";
  - benefits: no SIEM re-read, it survives ageing out, and no audit row per view.
- The triage read adds `related`: same-entity history from the case store (case id, number, verdict, relationship), without the enrichment that `/threat-context` performs.
- Both are additive fields on existing routes: no new route, index or table.

### 5.9 Optional later pieces

- **A case pipeline strip** from `/stages`: Input "9 alerts", Correlate "1 case", Risk "50", Triage "web specialist", Investigate "TP 71%", Decide "Escalated by policy", with the Code stages marked. This follows XSIAM's causality view and `ClusterFormationDiagram`, and could replace the "How this case was built" link.
- **An AI work strip** from the trace: steps, tool calls, duration, and cost for `cost:view` holders.
- **An entity graph** only after Phase 2 gives real relationships. With one primary entity and three co-occurring values, a graph would be decoration.

### 5.10 What changes beyond the Summary files

- **UI standard:** `docs/development/ui-standard.md:739-810` (the one-home rule and the Summary contract).
- **Tests:**
  - `webui/src/soc/pages/casedetail/summary/__tests__/*` (seven files);
  - `webui/src/soc/pages/__tests__/CaseDetail.summary.test.tsx`;
  - `CaseDetail.summary-sheets.test.tsx`.
- **User docs:** `docs/USAGE.md`, `docs/getting-started/first-case.md`, `docs/getting-started/quickstart.md`, `docs/intelligence/runbooks.md`, `docs/reference/api.md`, `docs/HANDOFF.md`. Then regenerate the knowledge corpus (`scripts/build_app_knowledge.py --check`).
- **What's new** entry with screenshots.
- **A measurement script** like Round 17's, asserting:
  - at least one data graphic per module other than the AI summary;
  - no overflow at 390px;
  - the band starts within the first 240px of the pane;
  - the contrast gate passes on the new pairs.

## 6. Decisions for the orchestrator

- **D1 (required for Phase 1).** Amend "one home per fact" (`ui-standard.md:744-750`): the header keeps the current value as a chip, and the Summary may draw the instrument behind risk, confidence against the auto-close bar, and the SLA. Without D1, the band shrinks to the risk composition and a decision diagram.
- **D2.** Allow the Summary its own requests: `/events` and `/stages` (lazy), and the Phase 2 fields. Round 17 said the Summary makes none (`SummaryPanel.tsx:27-28`).
- **D3.** Keep the inspector's Signal factor disclosure, or drop it.
- **D4.** For Phase 2 `event_digest`: approve a fourth additive Elasticsearch mapping exception (stored, never indexed), or nest it inside an existing never-indexed object.
- **D5.** Place the band before the AI summary (recommended; it changes the first impression the operator dislikes), or after it.

## 7. Sources

**External:**
- https://learn.microsoft.com/en-us/azure/sentinel/investigate-incidents
- https://learn.microsoft.com/en-us/defender-xdr/investigate-incidents
- https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/investigation-and-response/analyze-and-resolve-cases/analyze-case-details
- https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/investigation-and-response/analyze-and-resolve-cases/analyze-case-details/associated-assets-and-artifacts.md
- https://docs-cortex.paloaltonetworks.com/r/Cortex-XSIAM/Cortex-XSIAM-Documentation/Manage-incidents (seen through a search result; the page now redirects)
- https://docs.cloud.google.com/chronicle/docs/soar/investigate/working-with-cases/whats-on-the-case-overview-tab
- https://help.splunk.com/en/splunk-enterprise-security-8/administer/8.8/risk-based-alerting/access-the-intermediate-findings-timeline-to-review-findings-in-splunk-enterprise-security
- https://www.elastic.co/docs/solutions/security/ai/attack-discovery/manage-discoveries-from-attacks-page
- https://www.elastic.co/docs/solutions/security/ai/attack-discovery
- https://www.crowdstrike.com/en-us/platform/next-gen-siem/incident-management/
- https://docs.datadoghq.com/service_management/incident_management/investigate/
- https://www.nngroup.com/articles/dashboards-preattentive/

**Code (repository at d1533adc, read only):**
- **Summary package** (`webui/src/soc/pages/casedetail/summary/`):
  - `SummaryPanel.tsx:25-28, 82-85, 137-140`
  - `model.ts:116-175, 160-169, 185-207, 267-318, 458-535, 545-605`
  - `AiSummaryModule.tsx:85-131`
  - `DecisionModule.tsx:263-330`
  - `DetectionModule.tsx:43-130`
  - `ContextModule.tsx:153, 170-250`
  - `TimelineModule.tsx:300-398`
- **Case detail:**
  - `webui/src/soc/pages/casedetail/SignalProfile.tsx:46-84, 99-110, 241-308, 312`
  - `webui/src/soc/pages/casedetail/triageReads.ts:58-133`
  - `webui/src/soc/pages/casedetail/caseFacts.ts:80`
  - `webui/src/soc/pages/CaseDetail.tsx:626-631, 1065-1078, 1089-1105, 2751`
- **Shared components:**
  - `webui/src/soc/dashboard/widgets/mitre.tsx:38-55`
  - `webui/src/soc/components/charts.tsx:424-513`
  - `MetricHoverTrend.tsx:1-20`
  - `MitreHeatmap.tsx:1-30, 111`
  - `RiskGauge.tsx:90`
  - `KpiTile.tsx:696, 1597`
  - `BarList.tsx:60`
  - `CaseHoverCard.tsx:53`
  - `ProvenanceTag.tsx:122`
  - `palette.ts:71, 126, 146, 167, 224`
  - `webui/src/soc/runbooks/run/model.ts:105-125, 181`
- **Types** (`webui/src/lib/types.ts`): Case 2481, RationaleTool 5475, CaseRationale 5577, InvestigationView 6351, CaseEventsPage 6491.
- **Backend:**
  - `backend/app/api/routes_triage.py:162-274, 1499`
  - `backend/app/api/routes_case_events.py:1-41, 267-300`
  - `backend/app/api/routes.py:9138-9158`
  - `backend/app/engine/threat_context.py:87-150`
  - `backend/app/models.py`: 313-385 (RiskInputs, RiskBreakdown), 412-430 (TriggerReason), 436-447 (Cluster, last_seen_millis), 2030-2240 (Case)
- **UI standard:** `docs/development/ui-standard.md:26-45, 739-810, 1740-1780, 2100-2120`
