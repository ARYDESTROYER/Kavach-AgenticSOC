---
title: Threat hunting
description: Hunt in Workspace Chat with code-built queries over your event logs, read the hunt's outcome, and know what a hunt can and cannot prove.
---

# Threat hunting

A **hunt** starts from a hypothesis ("is anyone spraying passwords at the VPN?") and looks
for evidence of it in your logs, before any alert says so. In **Triage → Workspace → Chat**
the assistant hunts with four read-only tools whose queries are built by code, never written
by the model. Every morning the [daily event review](daily-event-review.md) runs the same
kind of hunts on a schedule, when an administrator has turned it on.

Hunting reads; it never changes a case, a source or a setting, and it never closes anything.

## A hunt is a loop

Ask in your own words: "Hunt for password spraying against our VPN this week", "Is anyone
trying one password on many accounts?" or "Run the hunt hunt-web-tier-scan over the last 7
days". The assistant works through five steps, and the run log shows each lookup as it goes:

1. **Hypothesis.** It states the hypothesis as Actor, Behaviour, Location and Evidence (the
   ABLE framework), with the ATT&CK techniques it maps to.
2. **Data check.** It checks that your sources hold the fields the hunt needs (with the field
   list or the hunt library's readiness). A missing field is a **data gap**, never "no
   activity".
3. **Run.** It runs a library hunt when one fits, else one of the hunt primitives below. Code
   builds every query; the model only chooses the primitive, its fields and its conditions.
4. **Pivot.** It follows the candidates: the entity's events in every role
   ([Investigate an IP, user or host](chat.md#investigate-an-ip-user-or-host-in-your-logs)),
   related cases and campaigns.
5. **Conclude.** It ends with one of four outcomes, the findings and the data gaps.

A question about one indicator you typed ("what do we know about 192.0.2.90?", or the
`/hunt <indicator>` command) is a **lookup**, not a hunt: the assistant answers it directly,
without the loop.

## The four outcomes

| Outcome | Meaning |
|---|---|
| **Validated** | Found what the hypothesis describes. |
| **Invalidated** | Looked and found nothing that matches. |
| **Inconclusive** | Found something, or could not read everything, but not enough to say. |
| **Failed (no data)** | Could not look: the fields the hunt needs are missing, or no source holds the records it reads. |

The answer opens with a callout such as "Hunt outcome: Validated. Found what the hypothesis
describes." It is marked as the **assistant's reading** (the AI provenance tag), because the
model states it. When the turn ran a library hunt, code computed that hunt's own outcome
too; if the two differ the callout adds "The hunt's own outcome was invalidated." (with the
hunt's id when the turn ran several). A model callout that disagrees with code is replaced by
code's. Validated and Failed (no data) show as warnings, Invalidated and Inconclusive as
information; no outcome is ever shown as a green "safe".

After the callout come the findings (the tables the outcome rests on) and, when there are
any, a **Data gaps** block naming each source and the fields it lacks, for example "Data
gaps: EDR has no `url.path`." A saved transcript keeps the outcome.

## The hunt tools

| Tool | What it does |
|---|---|
| `hunt_analyze` | One primitive over your event logs: `distinct`, `sequence`, `first_seen`, `rare` or `sample` |
| `run_hunt` | Runs one [library hunt](../intelligence/hunt-library.md): its outcome, the candidates of each query, the record kinds read, the data gaps and the native queries |
| `hunt_library` | The six built-in hunts: hypothesis, ATT&CK, the fields each needs and its readiness on each source |
| `hunt_reports` | The daily event review's reports and leads; reads no log |

The first three need `sources:read`, like every log lookup; `hunt_reports` needs
`hunts:read`.

### The primitives in plain words

- **Distinct** (`distinct`): which keys reach many different values, such as one source
  address failing to sign in to three or more accounts, or one address touching twenty
  ports.
- **Sequence** (`sequence`): A then B for the same key within a time, such as five failed
  sign-ins then a success from the same address within 30 minutes. It reads one extra hour
  before the window so a pattern across the window's start is seen.
- **First seen** (`first_seen`): pairs present in the window and absent from the history,
  such as a user signing in from an address range (`/24` or `/64`) it has not used in the
  last 14 days.
- **Rare** (`rare`): values almost nothing else has, such as a process name seen on at most
  two hosts and in under 0.1% of the history.
- **Sample** (`sample`): a seeded random sample of the window's events, spread over their
  sources and datasets, for a person to read.

Conditions are written in the [Logs query language](logs-search.md) over a fixed list of
ECS fields (the role fields of addresses, users, hosts, domains, hashes and URLs, and common
fields such as `event.category`, `event.outcome`, `event.action`, `process.name`, `url.path`
and `dns.question.name`). A condition that names `@role`, `@source` or `@feed`, or starts a
value with a wildcard, is refused, and the run log says why.

## Alerts, events and undeclared records

Every hunt result names the records it read: alerts, events, or records whose feed
declares no role (see
[Alerts, event logs and undeclared records](chat.md#alerts-event-logs-and-undeclared-records)).

- `hunt_analyze` reads every kind unless you ask for one ("hunt in the event logs only").
- `run_hunt` reads the hunt's own kind: event logs, for all six built-in hunts. When no
  source you can read declares event logs, it reads the records whose feed declares no role
  instead and says so: "No source declares event logs, so this hunt read records whose feed
  declares no role." Asked for event logs explicitly, it never falls back and ends Failed (no
  data).
- Each answer states the kinds it rests on, for example "This hunt read event logs only."

Declare a feed's role on its source page, the **Feeds** tab, so hunts and the daily event
review can tell event logs from alerts.

## Which sources hunting reads

Hunting reads **Elasticsearch sources** and **push sources** only in this version. An
OpenSearch or Wazuh source answers "Hunting reads Elasticsearch sources and push sources only
in this version." and is never counted as a zero.

A push source keeps only its newest 500 events, so a hunt reads those and nothing older: a
first-seen or rare question needs a history the source does not hold, so it is not asked
there, and the source is named as a data gap. To hunt over all of your event logs, send them
to a searchable store and add that as a pull source (see
[Send event logs to a searchable store](../sources/event-logs-by-push.md)).

## What a hunt cannot prove

- **No candidates is not "no threat".** It means nothing matched in these sources, fields
  and window.
- **A cut read says "at least".** A request that timed out, lost a shard or hit a bucket cap
  keeps what it found, labelled "at least"; a hunt that found nothing on a cut read is
  Inconclusive, not Invalidated.
- **A cut history is not "first seen".** A value whose history request was cut is listed as
  "not seen in the part of the history read" and never counts as new or rare.
- **A sample is a sample.** The random sample shows a few events per dataset; it does not
  see every event.
- **Thresholds miss slower attacks.** `hunt-auth-spray` needs at least 3 accounts and 10
  failures from one source in the window, so a slower spray is missed by that hunt.

## Limits and safety

- **Windows.** A hunt reads the last 7 days unless you name another window, and at most 30
  days. The first-seen and rare history reads the 14 days before the window unless you ask
  for another span (1 to 30 days).
- **Reads.** Each read of a source counts against the question's limit of log source reads
  (**Source reads per question** under **Settings → General → Chat assistant**, 40 by
  default), shared with the other log lookups.
- **Audited first.** Every read of a source is written to the audit log before it is sent;
  a read whose row cannot be written is not sent.
- **Fenced.** The model sees counts, the top candidates and at most five sample rows a read,
  as untrusted data. Instructions found in log values are never followed, and a value found
  in your logs is never sent to an enrichment provider.
- **Read-only.** Hunting never changes a source, a case or a setting.

## Hunt reports

Ask for a hunt report ("Create a hunt report with these sections: Hypothesis, Scope and data,
Queries run, Findings, Outcome, Recommendations, Data gaps") and save it as a chat report
(see [Reports](chat.md#reports)). The **Hunt** category of the
[prompt library](chat.md#the-prompt-library) holds six hunt promptbooks that run a library
hunt, pivot and write the report: Password spraying this week, New sign-in sources, Web
exploitation then upload, One source, several attacks, Is a scan of our web servers a
compromise?, and Rare processes on one host.

The [use cases](hunt-use-cases.md) list 18 hunts with their prompts, the data each needs,
the expected result and the false lead to avoid.

## The daily event review in chat

Ask "walk me through this morning's daily event review" and the assistant reads the newest
report with `hunt_reports`: the window it read, the leads and how many are new, data
problems, and each method's outcome, in the words the Hunts page uses (**Random review**,
**First-seen pairs**, an **Address** lead), with a link to the Hunts page; the report's
table opens that report there. When a scheduled review finished in the last 36 hours with a
lead, the start screen offers it as a suggestion ("Walk me through this morning's daily
event review: 4 leads, 2 new.", or "1 lead, 1 new." for a single lead). Lead values are read as
untrusted data, and an AI note is never passed to chat. See
[Daily event review](daily-event-review.md).

## Demo Mode

In Demo Mode the hunt tools read the Demo's **Elasticsearch (ECS logs)** source (about 5,000
event documents over 14 days); the other Demo sources answer "Demo simulators are not
hunted; in the Demo, hunting reads the Elasticsearch (ECS logs) source." The assistant answers every step of the six promptbooks (the hunt, a follow-up on what
it found, and a hunt report in the sections the step lists) and "walk me through this
morning's review" at no cost.
