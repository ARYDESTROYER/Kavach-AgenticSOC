---
title: Investigation
description: Run ad-hoc and case-based investigations while preserving evidence, cost, and decision provenance.
---

# Investigation

Agentic SOC supports two investigation paths. **Workspace → Entity investigation** starts
with an entity; a case's **Re-investigate** action starts with its stored evidence and context.
Both use the same metered gateway and deterministic case policy.

## Investigate an entity

1. Open **Triage → Workspace → Entity investigation**.
2. Choose IP, user, or host and enter the exact value.
3. Select the lookback and, when offered, a model override.
4. Review the retrieved event count before treating the answer as complete.
5. Open the resulting case to inspect evidence and the code decision.

The three visible stages are literal: the Console scopes configured telemetry,
correlates and analyzes the matching evidence, then saves the result as a case. This
is useful for a targeted IP/user/host pivot that did not begin from an existing case;
it is not a second case queue and it does not bypass normal case policy.

The configured lookback begins at `now-24h` by default. If it finds no events, the
manual path can widen through seven days, 30 days, and one year before returning a
no-events result. Queries remain scoped to connected log sources.

The run searches the main log source first. When that source holds nothing for the
entity, it looks further, one source at a time: in Demo Mode the other Demo sources,
otherwise the recent events each push source delivered (its live tail, up to the last
500 events, held in memory and lost on restart). Other pull sources are not searched.
A push source set to ignore is never read, and a record the source delivered twice
counts once. Each source is read through its own field mapping, so an address a QRadar
LEEF record carries in `src` is found as the **Logs** page shows it. The first source
with matching events is the one the case is built from. When nothing matches anywhere,
the page says so and names the widest window searched: the last 365 days.

Manual investigation requires `cases:reinvestigate` when RBAC is enabled.

## Re-investigate a case

Use re-investigation when new evidence arrived, a provider was restored, or an
analyst wants a different configured model to reassess the same story. Agentic SOC first
tries the case's stored event identifiers. If the source no longer retains those
events, it can rebuild a bounded cluster from the evidence already stored on the
case. The case is updated in place; it is not duplicated.

That update preserves the Case's original nullable `app_version` and `build_sha`:
they identify the build that created the case, not the build performing the current
re-investigation. The new audit and usage rows created by the run carry the current
append-build identity instead. Older cases remain `null`; no provenance is backfilled.

Re-investigation spends model tokens and creates usage-ledger entries. Confirm the
model and scope before applying it to many cases.

**Reinvestigate** does not make you wait. Its dialog names the investigation time cap and
the cost to date, starts a fresh run and closes at once; the case header then shows
**AI working** until the run finishes, and the person who started it gets an Inbox item
with the result. While a run on the case is queued or running, a second request is
refused with "An AI investigation is already running on this case." and no second run
starts. A closed case is reinvestigated in place, unless new events already opened
another case for the same activity: then you are pointed to that open case instead. If
you close the case while the run works, the run's result replaces your close when it
finishes, and you get an Inbox notice that says so; your note, disposition, actions
taken, comments and screenshots are kept. See
[Case Manager](case-manager.md#when-the-ai-is-working-on-a-case).

## Read the result in layers

In a case:

1. **Summary** is the case at a glance, a visual incident overview with one small graphic
   per module, each tagged with where it comes from. The **Situation** band comes first:
   the AI verdict and its confidence on a meter against the auto-close bar of today's
   policy, with a one-line caption ("Meets bar 85% and ceiling 30 · today's policy") and
   the whole sentence, whether the confidence and the risk together meet it, on hover;
   the risk as a stacked bar of the factors recorded when the case was scored (a case
   scored before they were recorded says so and invents none); and, under an SLA policy,
   the SLA clock. Under the verdict, the decision line says who settled the case, and
   **View record** opens the policy inputs and any automation applied beside the case.
   **AI summary** follows with the AI's reading in at most three sentences, its
   recommended action, the logs it queried and its key findings, whose event chips open
   those events on Evidence; it is the model's own reasoning, tagged as AI, never the
   deterministic decision's text, and a case the AI has not assessed says so.
   **Response** draws an attached runbook's run as a phase strip with its next required
   step. **Attack chain** places the MITRE ATT&CK techniques on the tactics in kill-chain
   order, each technique once at the first of its tactics. **Activity** draws two lanes
   with their own scales: the detection window (the events as ticks) and the case clock
   (opened, decided, acknowledged, closed, with the time between in words). **Scope** shows
   who touched what, from the events' sources to their targets, with event counts where
   they differ (it reads the events only if you may read sources; otherwise it shows the
   primary entity and the rule's values and says why), and **Related cases** lists other
   cases with the same entity or linked by correlation, and the campaign.
2. **How this case was built**, opened from the Summary's Activity module in a side
   sheet (the former Timeline tab), shows when the six pipeline stages occurred. The visible labels are Input,
   Correlate, Risk Assigned, Triage, Investigate, and Decision. Expanding **Risk
   Assigned** shows the arithmetic with the weights in force when the case was scored and
   the event count of its scoring run; a case that later gained events keeps the count it
   was scored on. A case scored before 0.2 did not record its inputs: it says so, uses
   today's weights, and keeps the recorded score when they disagree. **Decision** shows
   the decision recorded when the case was decided: when it was made, what code decided
   and why, and the confidence and risk thresholds it compared. When today's auto-close
   policy would decide the same inputs differently, the stage says so. A case decided
   before 0.2 has no recorded decision, so the stage re-derives one with today's policy,
   says so and shows no time. If a later investigation run failed, the stage says the
   case was routed to a person. The terminal marker alone pulses to identify the current
   end of the story. See [Explainable numbers](explainable-numbers.md).
3. **Evidence** holds what the sources said: **What happened** (why the detection fired
   and the source evidence), the primary entity under **Entities**, **Threat context**
   (below), **Related cases**, and the signature's anomaly baseline when it has one.
4. **AI investigation** shows the **AI assessment** (the model's reasoning, what it found
   and ruled out, the reproduction query, and the full assessment evidence one click
   away), the action the AI recommended (**Recommended action** while the case is open,
   **Recommended at triage** once it ended), **What the investigator read** (each log read of
   the run, see [What the investigator reads](#what-the-investigator-reads)), the detailed **Investigation inputs** (the memory consulted, RAG knowledge
   retrieved, runbook references retrieved, the Published runbook whose guidance the
   investigator received with its version, and the platform threshold-tuning snapshot
   for the latest run), the optional full trace, and earlier gradings of the AI. The
   assessment never falls back to the decision's text: when no assessment text was
   recorded, it says so. The verdict and confidence are in the case header and the case
   facts, so they are not repeated here. Runbook passages retrieved through RAG remain
   distinct from the runbook whose guidance the investigator received. Platform tuning
   records correlation or severity-threshold changes, not model fine-tuning.
5. **Threat context**, a section of the Evidence tab (formerly its own tab), adds
   enrichment, ATT&CK, related-case context, and **How this case was clustered**. That read-only diagram uses persisted facts to show Input alerts →
   Correlation cluster → Opened case (Input events for a case built from feeds declared as
   Events, Input records for one built from both kinds). For a case that keeps only its
   newest 1,000 references, the diagram counts every member and says how many it lists.
   Focus or hover a node to inspect contributing source counts, grouping, threshold/window,
   status, verdict, and related links. Alert references are bounded one-way hashes; raw
   source identifiers and payloads are not returned. Older cases may show limited or no
   cluster metadata rather than a reconstructed story.

Investigation inputs are projected from the **latest investigation run** only. The
runbook appears as an input only when the investigator actually received its guidance;
a runbook that was matched but never reached the investigator (the Generic incident
fallback, which is never given to it as guidance, the cheap router path, the kill switch,
a guidance budget) shows as **Selected only** on the AI investigation tab and never counts
as an input. A case investigated before Round 14 keeps its stored procedure id under
**Older runbook**. If no applicable input was recorded,
the summary stays absent. If
provenance could not be read, the Console reports that limitation instead of treating
it as a successful empty result.

Knowledge history has a separate lifetime contract. `retrieval_history_status` is
authoritative for the whole Case: `available` means its known lifetime was instrumented,
while `unavailable` means earlier history cannot be reconstructed. Re-investigating a
legacy case does not change that lifetime marker. Its `knowledge_used` list is cumulative,
de-duplicated, bounded, and always an array for backward compatibility.
`retrieval_observation_status` is authoritative for its meaning: `measured` proves at
least one complete retrieval, `not_measured` means a new history-complete Case has not
completed one, and `unavailable` is the legacy default. A later fully measured modern
run may advance the observation marker on a legacy Case, but its lifetime-history marker
stays `unavailable`. An empty array is a measured zero only when the observation status
is `measured`.

For the latest run, `procedure_provenance` independently records retrieval as
`measured`, `not_attempted`, or `unavailable` with a reason. This tells you whether that
specific run completed retrieval, deliberately skipped it, or could not establish the
result. It does not repair or replace the Case's lifetime history status, and a populated
reference list proves reference coverage only, not retrieval quality or whether every run
retrieved knowledge.

RAG remains fail-soft. If corpus refresh/seeding cannot be verified, the investigator may
still use bounded last-known-good references. If one configured query group fails, chunks
from successful groups may still ground the prompt. In either case the latest run records
`unavailable` with an `incomplete:*` or specific failure reason, and the partial context
does not advance `retrieval_observation_status` or enter the case-level coverage measure
as a completed observation. Only completion of every configured query group makes the
run `measured`; a completed zero-hit result is then an honest measured empty result.

The trace marks people's steps, case chat and automatic code steps apart from the AI's
steps, and its filter offers All, Agent, Tool, Code, People, Chat and Runbook. Runbook
shows the runbook AI help a person asked for on a runbook step, each named after that
person with the cost of its own call. On a narrow screen the filters wrap onto a second
row. The step counts
show once, beside the **Investigation trace** heading; while a filter is on, the trace
also says how many steps it shows, for example "3 of 12 steps". Opening the Evidence tab
is not a step of the investigation, so the trace leaves it out; it stays in Activity and
the audit log. Each step's
**Details** show what it recorded: the model, latency, tokens, cost and how the cost was
found, and the tool input, query and output, with log values marked untrusted. A call
shows its own cost and latency when the ledger names it, otherwise an even split, and
the trace says when it shows only the newest records. On a case with a very long
history, the AI investigation tab also says when its rationale was built from the newest
records only, for example "Built from the newest 500 of 1,200 records. The audit log has
the rest." Without `cost:view`, cost figures in step text read "hidden" and amounts
"(amount hidden)".

The trace is diagnostic evidence, not a second decision system. Tool calls available
to the investigator are read-only log search, cached enrichment, and knowledge
retrieval. Memory, knowledge, runbooks, and threshold tuning may inform preprocessing
or the agent assessment; deterministic case policy remains the final close/escalate
route authority.

## What the investigator reads

Every log read an investigation makes is written to the audit log before it is sent to the
source, and listed afterwards on the case's **AI investigation** tab under **What the
investigator read**. How much the investigator reads is a setting: **Settings → Advanced →
Investigator log access**.

### The original access and reading all sources

- **The original access** (the default in 0.2.1): the investigator runs `es_query` on the
  case's own source over the last 24 hours, as before. Each read now carries the record
  kind of its rows and has its audit row written before it is sent.
- **Read all log sources** (opt-in): the investigator reads every log source you can browse,
  the case's own first. Before its first step, code makes an **opening read** of the case's
  entity, host and user on your sources (at most half of the read cap). Every read starts
  from the **case window**, from one hour before the case's first event to 15 minutes after
  its last, and never reaches further back than **Look back at most** (30 days by default).
  The investigator may widen a read to 24 hours, 7 days or 30 days only by giving a reason
  (no activity in the case window, a baseline, first-seen history, or another reason it
  writes down); nothing widens on its own.
- **The read cap**: one investigation makes at most **Log reads per investigation** source
  reads (12 by default, 1 to 100); one lookup on one source counts once, and a lookup over
  more sources than reads are left is refused with a sentence that names the reads left.
  A shared **Log reads per minute per source** limit (120 by default, 10 to 6,000) keeps
  chat ahead of investigations, the daily event review and trial investigations, in that
  order; it is counted in each backend process.
- At most five sample rows of a read reach the model, inside an untrusted-data fence, with
  the record kind of each; counts and aggregates carry the rest.

### The read list on the AI investigation tab

**What the investigator read** opens with one line: for a run that read all sources, "7 of
12 reads · 3 sources · case window" and the window in your time zone; for the original
access, "1 read", the source and "last 24 hours". A case with more than one run offers an
**Investigation run** picker, newest first. Each row is one read on one source: its id (`R1`,
`R2`), what it did (Opening read, Entity profile, Counts, Events, Fields, Surrounding events,
Event lookup) with the entity it searched, the source, the kinds it asked for (All kinds,
Alerts, Events, Undeclared), its window ("Case window", "Widened to 7 days"), the result ("41
records, exact", "at least 200 events", Timed out, Source busy, "Not searchable: ...", "Not
read: read limit", "Not read: the audit log could not be written", "No outcome recorded") and
the counts by kind ("3 alerts, 38 events"). A search counts kinds in the events it returned,
so when those are fewer than its total the counts end in "returned" ("5 events returned"). A
read the AI cited is marked **Cited**; a read on several sources is marked on the sources whose
events the evidence holds (else where it found events), never on a source that returned
nothing. The read count, each result and the counts by kind explain themselves: hover or
select the figure (in a row, open its details) for what is counted and where the read cap is
set. A case the AI investigated before this release lists its event lookups on the case's own
source, by name, with their counts; one whose audit rows hold no reads says "No log reads
were recorded for this case's investigation."

- **Open in Logs** opens the read's source, window and entity on the Logs page; a read filtered
  to alerts opens that source's alerts (`@role:"alerts"`). A read filtered to event logs or to
  undeclared records has none, because `@role:"events"` also matches records whose feed declares
  no role; **Query** gives its query instead. An alerts read has none either when it read a push
  source's in-memory events (Logs reads their role from the source's role as it is set now) or
  when its query was not kept as a KQL query, since nothing then shows that the source read only
  its alerts indices.
- **Query** opens the read's window, entity, reason and query in its language, with Copy.
- **View events** opens the event sheet on the read's events, with Previous and Next.
- Queries and events need `sources:read`; without it the rows show the rest and say so, and a
  finding shows its event counts by source as text instead of chips.
- A run that read nothing says why: the router decided without an investigation, no log
  source could be read (with each source's reason), or automated investigation was stopped.
- The list is read from the case's newest 500 audit rows; when an older run's rows are past
  them, it says so and links the Audit log filtered to the case. It reads again only when a
  run ends.

The list is one keyboard grid: Tab reaches it once, Up and Down move between reads, Left and
Right between a read's cells and actions, Enter opens the read's details, `o` opens Logs, `v`
opens View events and Escape goes back to the row. On a phone the rows stack and the actions
sit in one menu.

### Citations, references and the fail-safe

When the investigator reads all sources, a finding cites events by reference: a case member,
a sample row it was shown (`R2.3`), or a whole read (`R2`). Code keeps only references to
events the investigation actually saw. On the tab a finding shows "Events: 3 on Corporate
Elastic, 1 on Firewall" as chips that open those events, "And 10 events from read R2 (not
shown to the AI)" for the newest rows of a cited read the AI did not see, and each cited
read's query by source with **Open in Logs**. A query longer than 4,000 characters is never
cut: the finding says "Query too long to store; open the read in Logs". A finding that cites
nothing reads "No cited event". **Cites N events** counts every event the finding cites and
opens the case's own events; a sample from another source is not among them, so the Evidence
tab says how many are on another source ("1 is on another source; open it from the finding's
Events").

<figure markdown="span">
[![The AI investigation tab of a case with its finding: Found, The same account signed in from two countries less than an hour apart, Cites 2 events, and the chips 1 on Elasticsearch (ECS logs) and 1 on IBM QRadar SIEM. The event sheet is open beside it on the Elasticsearch event, its kind and feed reading Event, ECS event logs feed.](../assets/screenshots/investigator-evidence.webp) ](../assets/screenshots/investigator-evidence.webp)
<figcaption>A finding's events by source, one opened in the event sheet (seeded Demo).</figcaption>
</figure>

A citation of an event the investigation never saw is removed and counted under the list
("2 cited events were not among the events this investigation saw and were removed."). When
removed citations are at least as many as the kept ones, the verdict goes to a person with
confidence 0 ("Most of the AI's citations could not be verified, so this case was sent to a
person."). This is the investigator's own fail-safe: the close or escalate decision is still
made by code against your auto-close policy, and a verdict that cites nothing is not sent to
a person by it.

### Limits and cost

Reading all sources has its own caps, well above the original access's: **Tool calls per
investigation** 8 (2 to 20; the opening read counts one), **Tokens per investigation** 120,000
(at least 1,000; the original access uses the per-case token cap) and **Time per
investigation** 300 seconds (at least 30). On a worst-case offline run that used every tool
call on the largest rows, an investigation used about 88,000 tokens; on the evaluation corpus
the median was about 14,500. The time default is an estimate: model latency decides it. Every
model call goes through the usage and cost ledger and the daily AI budget. **Look up addresses
found in logs** (off by default) sends up to 3 addresses per investigation to your enrichment
providers; otherwise a value read from a log is never sent to a third-party service.

### Switch it on, and compare first

Turn on **Read all log sources during investigations** in **Settings → Advanced →
Investigator log access**. It is off by default in 0.2.1 because its caps are about six times
the original access's, and this release goes to Stable next.

Before switching, **Compare with your analysts' classifications**: **Start comparison** runs
a separate investigation that reads all sources beside the original access on a sample of new
cases (at most 20 a day by default), inside the daily AI budget, and compares both with how
your analysts classify the cases. It needs about 100 classified pairs and 14 days before it
reads anything; the reading is one of **Reading all sources ahead**, **No clear difference**,
**Reading all sources behind** or **Not enough evidence yet**, beside the paired counts and a
People column that is a comparison, not a cause. It needs runbook trials on (**Settings →
Integrations → Runbooks → Trials**), does not run in Demo mode or under row-level data scope,
and ends by itself when investigations start reading all sources; while they do, a new one
cannot start. Every figure of the panel explains itself. The live investigation is never
changed by it.

In Demo mode investigations always read all sources, so you can see how it works; the switch
still shows your own setting, which Demo mode never changes.

## Work the runbook

The runbook on the **Response** tab is the procedure the people on the case follow; the investigator
reads the same Published runbook as guidance. It never closes a case and never changes
the verdict. The Next step card shows the first required step not yet done: confirm an
AI draft note, run a read-only lookup, record a decision or an action, or mark the step
Not applicable or Blocked with a reason. When every required step is done it says so and
offers **Close case**, which opens the case's own close dialog. Lookup results are collected under your
permissions and shown as untrusted data; a lookup you cannot see says so instead of
showing its rows. See [Case Manager](case-manager.md#work-the-runbook) for the full
tab, and [Runbooks](../intelligence/runbooks.md) for writing one.

## Chat in context

Open **Triage → Workspace → Chat** for questions across your data, or a case's **Chat**
tab in Case Manager for a conversation scoped to that case. Both use the same read-only
assistant: for one question it can search logs, count and read cases, query metrics,
look up an indicator, and search the knowledge corpus, and it shows every lookup as it
runs. It cannot close a case or approve a proposal, and log-derived values are treated
as untrusted data.

Workspace Chat is your personal, saved conversation workspace: searchable, pinnable
history, answers with charts and tables you can add to a report, and token and cost
figures for every question. The Case Manager **Chat** tab stays scoped to its case and
never appears in personal history. Each question and its final answer text (without
charts or the run log) are posted to the case's discussion thread, where anyone who can
read the case sees them; this needs `cases:comment`, and without it the answer says it
was not saved to the case thread. Use Workspace Chat for a reusable line of inquiry and
the case tab for evidence and follow-up tied to one case. See
[Workspace Chat](chat.md) for the details.

## Failure and cost boundaries

- A provider or tool failure must not drop the alert; the case routes to human review.
- Every model call passes through the shared usage and cost ledger.
- Budget exhaustion stops the provider call before it starts and routes the case to
  `NEEDS_HUMAN`.
- Raw log streams are not sent wholesale to a model; evidence is selected or
  aggregated first.

Use [Logs and search](logs-search.md) to validate source facts and
[Runbooks](../intelligence/runbooks.md) and
[Knowledge and memory](../intelligence/knowledge-memory.md) to understand retrieved
context and its trust boundary.
