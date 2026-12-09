# Round 18 research critique

> **Pre-build research, kept as a record.** Written on 2026-12-08 before the Round 18 build. Where it differs from the specs and as-built notes in `docs/research/2026-12-round18/` (`chat-log-query/SPEC.md`, `case-summary/SPEC.md`, `ui-ux/FIXES.md`, `hunting/PLAN.md`), those are authoritative. Local paths, ports and the research agent's Journal entry were removed from this copy.

Branch `claude/round18` at `d1533adc`. Read only. Paths are relative to `backend/app/` unless they start with `webui/`, `docs/` or a top-level file. I re-checked the doubtful claims against the code and the cited sources; section 1 lists what held and what did not.

Reports reviewed: `chatlogs-code.md`, `chatlogs-market.md`, `hunting.md`, `uiux.md` (copied beside this one, except `hunting.md`, whose plan is `hunting/PLAN.md`) and the Summary report, which exists only as text in the task (the file `summary.md` was never written; its evidence is in `summary-work/`). [Note for this copy: `summary.md` was written out from that task text after this critique and is copied beside this one. `summary-work/` was a scratch folder of the research run and was not kept, so the files cited from it here and in `summary.md` are not in the repository.]

## 0. Verdict in brief

1. **Chat log querying.** The chatlogs-code design is safe under the 12 non-negotiables and fixes the real bug: today an IP matches `source.ip` only. As written it does not yet prove "investigate all logs from this IP" on a real Elasticsearch. CI has no Elasticsearch, and the fake hides type errors. Two more limits remain: the 8 s search timeout and exact hit tracking on a busy IP, and the 200-row table. Three reports propose three different filter and discovery APIs. Pick one.
2. **Hunting.** The plan answers both team requirements concretely (Deliverables A, B, C). Three problems: it is far too long for "quickly tell me how", its December list is about 35 person-days, and one proposal (hunt results as code provenance) would weaken the taint rule. "Draft detection rule" cannot express most hunt kinds.
3. **Summary.** The redesign replaces text with real encodings, and the data exists. I verified the risk formula, the triage fields and the `last_seen_millis` defect. Phase 1 alone still leaves Scope as one row and an Activity axis that cannot show a 10-minute burst beside a 4-day hold. Ship Phase 1 with the lazy `/events` read, and get the operator's eyes on screenshots before the full build.
4. **UI/UX.** Items 1, 2, 4, 10 and 15 are worth doing now. Item 3 is not a clear bug: the label is deliberate, documented, tested and shown to Super admins only. Some items touch files the Summary package owns, so they must be sequenced.

## 1. Claims I checked

| Claim | Source | Result |
|---|---|---|
| `ip` is a `term` on `prefs.source_ip_field` only | `connectors/elastic.py:1267-1278` | Holds |
| Free text excludes `destination.ip` | `evidence_fields.py:111-114` | Holds |
| Group-by limited to 7 logical fields | `connectors/base.py:164-174` | Holds |
| Model sees at most 5 rows of 9 keys | `agents/chat_tools/logs.py:129-130` | Holds |
| Log tables are `provenance="source"`; the taint ledger observes only `code` | `logs.py:1084`, `agents/chat_tools/taint.py:362-385` | Holds |
| Fan-out audit row has `source_id: null` | `agents/chat_tools/registry.py:442-457` | Holds, and **wider than stated**: the chat audit call never passes `source_id` on any path, single source included (compare `audit/audit_log.py:110`) |
| Default window 24 hours for log tools | `agents/prompts.py:896-899`, `elastic.py:1329` | Holds |
| Logs view refuses `ip`, `user`, `host` | `agents/chat_tools/common.py:750` | Holds |
| Read-only role is `read`, `view_index_metadata` | `DEPLOY.md:935-937` | Holds; covers `_field_caps` and ES\|QL |
| Chat is outside the AI budget | `llm/gateway.py:69-74` | Holds |
| `POST /api/investigate` needs `cases:reinvestigate` | `api/routes.py:2679-2683` | Holds |
| ATT&CK ids in the hunt plan exist; `T1562.001` absent, `T1685` present | `threat/mitre_techniques.json` | All 24 ids checked; holds |
| RDP storyline: `192.0.2.90`, 14 failures over `admin0..2`, then `admin0` success at +60 s | `engine/demo_generator.py:475-492` | Holds |
| Demo sources keep 500 events | `engine/demo_sources.py:670` | Holds |
| Case never carries `last_seen_millis` | `models.py:447` (Cluster only); `webui/src/soc/pages/casedetail/summary/model.ts:161` | Holds; the Summary span always reads "first seen" |
| Summary makes no request; Context counts only `related_case_ids` | `SummaryPanel.tsx:25-28`, `:82-85` | Holds |
| Risk score is a weighted mean, so factor segments sum to the score | `engine/risk.py:100-110`; `risk_score` set from it (`agents/pipeline.py:473`) | Holds |
| Triage read carries `auto_close_policy`, `sla`, `mitre[].tactics` | `api/routes_triage.py:201-273` | Holds; the policy is **today's**, not the decision-time gate |
| `/events` writes one coalesced audit row per viewer, case and 10 minutes | `api/routes_case_events.py:36-38` | Holds |
| Menu highlight is 1.27:1 light, 1.09:1 dark | `webui/src/styles/theme.css:23-24,46,59,210-211,230,240` | Holds (recomputed: 1.274 and 1.095) |
| Case Manager opens the first case at every width | `webui/src/soc/pages/CaseManager.tsx:1278-1282` | Holds |
| Elastic text-to-ES\|QL benchmark: 59.0% best, 19.8% weakest, 500 questions, about half of failures fixable by retry | https://www.elastic.co/search-labs/blog/text-to-esql-benchmark | Holds (post dated 28 September 2026) |
| Cyber Defense Benchmark: best model 3.8%, none passed | https://arxiv.org/abs/2604.19533 | Holds |
| WCAG 1.4.11 requires 3:1 for a focused or selected state | https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html | **Partly.** The page says state indicators and focus indicators need 3:1, but it "does not define any requirement for the difference in contrast between the two states" when only a background changes. Item 1 is a likely failure and a certain usability problem, not a clear-cut WCAG failure. |

## 2. Corrections

1. **Audit `source_id` is null on every chat log call**, not only on fan-out. The fix belongs in `registry.py:_record_execution` for all paths (chatlogs-code G13).
2. **The fake hides the most likely real failures.** `es/fake.py:770-795` treats any field ending in `.ip` as an IP field. For a non-IP value it falls back to text equality, where a real cluster answers 400 for the whole search. `elastic.py` itself notes that "the in-memory fake stringifies every value". So the entity clause's typing rules (`ip` versus `keyword`, CIDR on a `keyword` field matching nothing, type conflicts across indices) cannot be proven offline. CI has no Elasticsearch service at all (`.github/workflows/ci.yml` runs Postgres and Redis images only, lines 263 and 276). Both the hunting and market reports put a real-cluster lane in January, for ES|QL only. The DSL entity path needs it too.
3. **Demo data puts the C2 address in `source.ip`.** The beacon events store `198.51.100.77` as `source.ip` on host `appsrv02` (`engine/demo_generator.py:529-536`, `_hit` at `:245-246`). The Demo has no `destination.ip` anywhere. Hunt case HUC-05 (`host`, `destination`) and the chat "matched as" breakdown both need new seeded events. The hunting report also calls `203.0.113.77` the "lure" address and `198.51.100.77` the "beacon target"; the code names them `_C2_IP` and `_TOR_IP` (`demo_generator.py:427-428`). The use-case files should use the code's roles.
4. **UI item 3 ("Updates unavailable") is deliberate, not a stray state.** Only a Super admin with `system_updates:read` sees it (`webui/src/soc/AppShell.tsx:300-306`). A test asserts the label (`webui/src/soc/components/__tests__/SystemUpdateControl.test.tsx:341-363`), and the install guide documents the header's "Enable updates" (`docs/getting-started/install.md:337-338`). The UI standard text (`docs/development/ui-standard.md:2206-2211`) disagrees with the code, so this is a contract decision, not a P1 fix.
5. **UI item 1 WCAG wording** should say "likely fails 1.4.11 focus-indicator contrast", per the correction in section 1. The fix stays right.
6. **"Draft detection rule" cannot express most hunts.** A rule is field predicates (`equals`, `prefix`, `tag`, `exists`) plus a threshold correlation grouped by one entity type (`config.py:504-530`). Stack and threshold hunts fit. `distinct`, `sequence`, `beacon`, `first_seen`, `rare` and `outlier` do not. HUNT-09 must say which kinds can draft a rule.
7. **"Open investigation" from a destination-role finding finds nothing.** The manual investigation keeps only events whose entity value (the source IP for an IP) equals the value (`api/routes.py`, `_cluster_for_request`, `members = [e for e in events if e.entity_value(entity_type) == value]`). Cases are source-IP centric (`models.py:2052`). Either limit the button to source-role findings or send event ids. With event ids the case groups by those events' own source IP, so the button must say so.
8. **The summary report path:** the Summary lives in `webui/src/soc/pages/casedetail/summary/`. The report's correction is right; the AGENTS.md shorthand omits `pages/`.

## 3. Contradictions between reports

| Topic | chatlogs-code | chatlogs-market | hunting | Recommendation |
|---|---|---|---|---|
| IP direction | `entity`, `entity_kind`, `entity_role` on `search_logs` and `log_stats`, compiled like `rule_any` | `ip_role` plus a new `destination_ip_field` setting | uses R18-LOGQ | `entity` design (it reuses the proven `rule_any` path and covers users, hosts, hashes, domains). Keep `ip` meaning one field, and say so in the observation. |
| One-call profile | Prompt asks the model for a parallel batch of 4 calls | `investigate_entity` tool, one size-0 request plus a table | not addressed | Add `investigate_entity` as a thin code-composed tool over the entity filter. The headline ask should not depend on a model issuing 4 calls correctly; the benchmarks show planning is where models fail. |
| Field discovery | `log_fields` (Phase 2) | `describe_fields` with top values | `check_data` with exists counts | One tool, `log_fields`, with an `exists` count option, used by both chat and hunts. |
| Arbitrary fields | Phase 2 `where` on fields `_field_caps` marks searchable | `field_filters` on any mapped field | `where` on a fixed allowlist of about 30 ECS paths | December: the fixed allowlist (hunting), checked against `_field_caps`. Any mapped field later. One module shared by chat and hunts. |
| Taint of hunt results | log-derived values stay `source` provenance; keep | not addressed | hunt candidates as **code** provenance "so the taint ledger lets later pivots use them" (hunting 4.3) | **Keep `source`.** Marking log-derived values as code would let an attacker-chosen domain or IP be sent to third-party enrichment, which the taint rule exists to stop (`taint.py:14-20`). Pivots inside the deployment need no taint. External lookups of log values stay analyst-typed. |
| ES\|QL | display only | optional `run_esql` later, off by default | render in December, execute in January | Agreed: render only this round. |

## 4. Question 1: chat log querying

**Safety.** The design keeps every rule:
- #1: reads, `_field_caps` and `fetch_by_keys` all go through `_ro`.
- #2: one audit row per source read.
- #3 and #4: untouched.
- #6: no model call.
- #9: values are bound as `term` values, KQL is escaped, and new top values are fenced.
- #12: no new index, table, namespace or dependency.

Three points need explicit handling:
- **More attacker text reaches the model.** New group-by fields (`user_agent`, `url_path`, `process`) put attacker-chosen strings into the observation as top values. They stay fenced, but add a test where a user-agent top value carries an instruction.
- **`read_log_events` must stay off.** Recommend deferring it. With new group-by fields the aggregates already answer "what did it do" (paths, ports, outcomes, processes), so the chat SPEC rule (5 rows of 9 keys) can stay this round.
- **Unbounded SIEM load.** Chat runs in "unlimited" mode outside the budget. One "investigate" turn fans out 4 or more calls over every source. Add a per-turn cap on log reads (the market report's guardrail 7) as a sane default (#10).

**Does it answer the ask?** Partly, as specified:
- **Real Elasticsearch is unproven.** See corrections 2 and 3. Add an Elasticsearch 8.19 service lane to CI for the connector tests (digest-pinned, which `check_ci_contract` must accept). Also ask the operator to run a `_field_caps` probe on their `all-logs-*` for the role fields. COMPATIBILITY.md says the upstream engine emits ECS (`COMPATIBILITY.md:177-178`), but nobody has checked that it fills `destination.ip` or `related.ip`. `related.ip` is filled by Elastic ingest pipelines, not necessarily by a custom Logstash pipeline.
- **Timeouts on a busy IP.** A plain search has an 8 s per-source timeout (`logs.py:628-633`). An entity query compiled as `LogFilterQuery` turns on `track_total_hits: true` (`elastic.py:1343-1347`). On a busy IP over 7 to 30 days, counting every hit inside 8 s can time out. Take the totals from the aggregate path (long budget, `logs.py:641-650`) and keep the table search on bounded hit tracking.
- **"All logs" means newest 200.** Counts are exact; the table is not. State it in the answer and make "Open in Logs" exact. Paging (PIT plus `search_after`) is Phase 2.
- **The Demo cannot show Elasticsearch.** Option: a Demo "Elasticsearch" source built on the in-memory client behind the real `ElasticConnector`, so the Demo exercises the real DSL path. Otherwise screenshots for What's new come from simulators only.
- **Default window.** 7 days is reasonable; first and last seen must say "within the last 7 days". Auto-widen once to 30 days on zero hits, as the manual ladder does (`config.py:4508-4513`).

## 5. Question 2: hunting plan

It answers both requirements concretely:
- **Deliverable A, hunting in chat:** a hunt protocol (ABLE hypothesis, data check, four outcomes), tools on `aggregate_composite`, a TOML library, human-click actions.
- **Deliverable B, testing and documenting use cases:** 18 use cases with decoys and expected outcomes, a seeded corpus, a CI tool gate, a scripted planner, a live benchmark, four Help Center pages.
- **Deliverable C:** a 12-task list with acceptance criteria.

Gaps:
1. **Requirement wording is unverified.** The relayed user request names no requirement text. The hunting report quotes two ("Agents should be able to do threat hunting using chat interface", "Testing and documenting agentic threat hunting usecases"). Confirm they came from the user and were not inferred.
2. **Too long for the ask.** The user asked to "quickly tell me how these could be done" for a December list. The orchestrator should hand back one page: the approach in 5 lines plus the task table.
3. **Schedule is unrealistic.** HUNT-01 to HUNT-12 add up to about 35 person-days (S 1, M 3, L 6.5), and the plan also depends on R18-LOGQ. For December propose an MVP:
   - HUNT-01 (catalog);
   - HUNT-03 (protocol and promptbooks on existing tools);
   - HUNT-04 and HUNT-05 (shared filters, `log_fields`);
   - HUNT-06 with `distinct`, `rare`, `first_seen` and `sequence` only;
   - 6 library hunts;
   - the CI tool gate;
   - docs for 8 use cases.
   Move `beacon`, `outlier`, the live benchmark and the hunt block to January.
4. **Provenance relabel.** See section 3. Reject it.
5. **Rule drafts.** See correction 6.
6. **Destination findings.** See correction 7.
7. **Cost.** Long hunts in chat are bounded only by the optional chat cap. The benchmark's own surface inside the budget is right. Also add a hunt step cap, or show the hunt cost in the answer.
8. **Demo corpus.** The plan says not to change `demo_generator.py` output. chatlogs-code proposes seeding destination events in the Demo simulators (`demo_sources.py`). Both move pinned Demo transcripts. Decide once and re-pin in one change.

## 6. Question 3: Summary redesign

It fixes "just text" with real encodings on data that exists:
- confidence against the auto-close bar;
- a stacked risk bar (valid, because the score is a weighted mean);
- an SLA clock;
- a tactic strip from `mitre[].tactics`;
- a runbook phase strip;
- a time axis.

The live screenshot `summary-work/shots/c36-tp-resolved-wide-light.png` confirms the complaint: four grey text panels, and the lower half of the pane is empty.

Gaps:
1. **The axis scale breaks.** CASE-000036's events span about 9 minutes and its lifecycle 4 hours; CASE-000030 is on hold for 4 days. On one linear axis the event burst is a pixel. Use two lanes with their own scales (detection window, response clock), or a broken axis. Write this into the spec.
2. **Phase 1 Scope is one row.** Every Demo case has one primary entity. Ship Phase 1 together with the lazy `/events` read (gated on `sources:read`, after first paint), or Scope will look empty. Keep `event_digest` (Phase 2) as the durable fix.
3. **Unused key findings.** The investigator writes `rationale.evidence[]` (summary plus `event_ids`, `webui/src/lib/types.ts:5612`). A "Key findings" list with event-count chips that open Evidence turns the AI prose into scannable records. The redesign does not use it.
4. **Today's policy versus the decision-time gate.** The triage read returns today's policy (`routes_triage.py:250-273`), while the decision row records the gate used then. When they differ, the meter must say "today's policy"; the report says this, and the spec must test it. The gate is two conditions (confidence at or above a bar, risk at or below a ceiling), split across two instruments, so the caption must state the combined result.
5. **A sparse Attack chain.** Most Demo cases map one technique. A 15-cell strip with one lit cell reads as empty. Use the compact chip form when one or two tactics are lit.
6. **Phase 2 `event_digest` carries log values on the Case.** Chat `get_case`, the report digest and the standup must exclude it or fence it (#7, #9). The Elasticsearch side extends the cases mapping exception (D4) and needs an AGENTS.md section 5 update.
7. **Process risk.** Round 17 already promised a "premium" Summary, and the operator rejected it. Build Phase 1 quickly in the Demo and show screenshots at the three widths and both themes before finishing tests and docs. Set measurable acceptance:
   - one data graphic per module except the AI summary;
   - the band above the fold at 1440x900;
   - no empty half-pane at 1460 px;
   - no overflow at 390 px.

## 7. Question 4: UI/UX now or later

- **Do now (small, every session, low risk):**
  - 1, the menu highlight (add the 3:1 gate pair);
  - 2, palette Enter;
  - 4, Case Manager on phones;
  - 10, the queue status truncation;
  - 15, the Logs Message column width, which directly supports log querying.
- **Cheap follow-ons:** 7 (Metrics picker), 8 (donut greys), 9 (chart y-axis), 13 (Settings rename; regenerate the console map and knowledge corpus), 20 (the "Use these" label).
- **Decide first:** 3, the update label (a contract conflict; see correction 4).
- **Later:** 5, 6 and 12 (shared primitives, medium risk), 14, 19, 21, 22.
- **Sequencing conflict:** 11 (phone case header, `CaseDetail.tsx`) and 18 (owner truncation, `CaseHeaderMeta.tsx`) touch the case header that the Summary's D1 changes. Run them after the Summary package or inside it.

## 8. Missing across all reports

1. **No real-Elasticsearch acceptance** for anything this round. This is the user's stated target ("mostly for elastic search").
2. **No single file-ownership plan.** LOGQ and hunting both edit `agents/chat_tools/logs.py`, `connectors/elastic.py`, `connectors/base.py`, `agents/prompts.py`, `engine/demo_chat.py` and `engine/demo_sources.py`. Serialise them: LOGQ first, then hunting.
3. **No per-turn log-query cap** in the chatlogs-code design.
4. **No What's new entry plan** with screenshots for 0.2.2 (a process rule): the notes file `docs/releases/notes/<VERSION>.json` and the version bump.
5. **No time estimate** for the Summary and LOGQ packages. The user said "We need this up and ready soon".

## 9. Decisions for the orchestrator

1. **Filter API:** `entity` on the existing tools plus a thin `investigate_entity`. Single field `ip` stays as is.
2. **Discovery:** one `log_fields` tool with exists counts, shared with hunts; the December field allowlist is fixed ECS paths.
3. **Taint:** hunt and log results stay `source` provenance (reject the hunting 4.3 relabel).
4. **`read_log_events`:** defer; keep the chat SPEC 5-by-9 rule this round.
5. **CI:** add an Elasticsearch 8.19 lane now for connector contract tests, or accept fake-only proof and ask the operator for a live probe.
6. **Demo:** add a Demo Elasticsearch source over the in-memory client, or simulator matching only. Re-pin Demo transcripts once.
7. **Entity defaults:** 7-day window with one auto-widen to 30 days, plus a per-turn log-read cap.
8. **Summary decisions D1 to D5:** recommend yes to D1, D2 and D5. D3: keep the inspector digest and drop its factor disclosure. D4: defer Phase 2 to a follow-up, using the cases mapping exception with an AGENTS.md update.
9. **Summary process:** a screenshot review with the operator before completion.
10. **Hunting:** confirm the requirement wording; answer the user with a one-page summary; December MVP as in section 5.3.
11. **UI item 3:** amend the standard, or hide the non-actionable label.

## 10. Sources

- Elastic text-to-ES|QL benchmark: https://www.elastic.co/search-labs/blog/text-to-esql-benchmark
- Cyber Defense Benchmark: https://arxiv.org/abs/2604.19533
- WCAG 2.2 Understanding Non-text Contrast: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- ECS related fields (cited by both chat log reports): https://www.elastic.co/docs/reference/ecs/ecs-related
