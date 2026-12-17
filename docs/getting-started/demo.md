---
title: Run the demo
description: Explore Agentic SOC 0.2 with isolated synthetic data and a deterministic zero-cost model.
---

# Run the demo

This guide applies to **Agentic SOC 0.2** and is for evaluators who want to explore the
complete analyst workflow without external sources or model spend.

## Requirements

- Python 3.11
- Node.js 22 and npm
- macOS or Linux with Bash

No provider key is required. Demo Mode substitutes the deterministic `$0` provider
even when a real key is present.

## Start the demo

From the repository root:

```bash
./scripts/run-demo.sh
```

The script prepares the API and console, completes the demo setup, and enables an
isolated live simulation. Follow the address and demo-only credentials printed by
the script. Stop the processes with <kbd>Ctrl</kbd>+<kbd>C</kbd>.

Set `DEMO_MODE=seeded` before running the script when you want a static dataset
instead of ongoing synthetic activity.

## What the demo exercises

The simulator creates protocol-compatible synthetic stories for Splunk HEC, QRadar
LEEF/offenses, Wazuh JSON, RFC syslog, and Microsoft Entra ID / Active Directory.
The Entra stream uses Microsoft Graph `auditLogs/signIns` and Identity
Protection-shaped vocabulary. All five pass through the real parser, OCSF
normalization, correlation, investigation, and deterministic decision pipeline.

A sixth source, **Elasticsearch (ECS logs)**, listed under **Sources** with the others, holds a week
of synthetic ECS events from the same storylines and is read through the same
Elasticsearch connector a real deployment uses. It is read only, never polled into cases:
chat's entity questions ("Investigate all logs from 198.51.100.77"), **Logs** and **View
event** read it, so their answers show the real Query DSL. The
[daily event review](../analyst/daily-event-review.md) on **Triage → Workspace → Hunts** shows
seven read-only morning reports computed from it as Demo Mode turns on, one for each of the
seven days before the Demo started (none of them run later than the Demo start), and chat's
hunts read it too.

Demo-generated cases, events, usage, retrieval data, and polling cursors are kept in
an isolated demo store. Demo spend is simulated: the mock model is never billed, and
each Demo call is priced at a fixed simulated rate so the cost figures add up. A
seeded case's cost matches the ledger rows of its investigation, and its AI
investigation trace shows that investigation's steps: the investigator's prompt, one
read-only log query and the verdict. The real
deterministic case policy is still used inside the sandbox: an uncertain verdict
remains open for a human.

In Demo Mode, an investigation you start (**Reinvestigate** on a case, or **Run
investigation** on **Workspace → Entity investigation**) pauses at each step, so you can watch the AI work on the case: the case header shows **AI
working** with its clock, the queue row and the Case Manager count mark the run, and a
close made meanwhile says the run's result will replace it. A manual run takes a few
seconds; its pauses never use more than a quarter of the run's time cap. Chat, report
summaries, runbook help and automatic runs are not slowed. A case keeps its own
storyline when you reinvestigate it: the Demo model reads the storyline only from the
case's own events, never from a precedent, a memory or a runbook that names another
one.

Known limitation: in Demo Mode, a change to the auto-close policy in **Settings** changes
the gate meter and its caption on a case's Summary (the decision row keeps what was
recorded), but the Demo keeps deciding with its own policy, so the two disagree until you
undo the change.

## Suggested tour

1. Open **Overview** and inspect source coverage, the Human-vs-AI close
   attribution, and the Noise-Reduction flow.
2. Open **Case Manager**, compare the Summary, Evidence, AI investigation, Response,
   Activity and Chat tabs, then try queue selection. The legacy **Cases**
   table remains available for comparison.
3. Open **Workspace Chat**: the start screen says what changed in the demo data since
   your last visit and suggests questions about it, such as your shift brief or a case
   that needs a person. Pick one and watch each lookup run; add a chart to a report and
   generate its summary. Demo answers and summaries are deterministic and cost nothing.
4. Open **Sources** and inspect the six sources (the five simulated source types and the
   read-only Elasticsearch source) and their recent activity.
5. Open **Hunts** (under Workspace) and read a morning report: its leads, the query each
   method sent, and the random review. Lead grades and actions are read-only in the Demo.
6. Open **Detection & Rules**, Campaigns, Baseline, and Tuning to see the advisory
   automation loop.
7. Open **Cost**. Every Demo figure there is simulated spend, and nothing is billed.
   A case's investigation cost matches its rows in the cost ledger.
8. Open **Audit** and trace the demo actions.

Use **Generate incident** in the Demo settings for an on-demand, cooldown-aware
five-source storyline. A successful request emits exactly eight native records:
four source-native alerts from Splunk, QRadar, Wazuh, and Entra plus four syslog
events that produce at least one Agentic SOC correlation detection. The response
attributes records, native alerts, and system detections per source.

## Reset the demo

**Reset (re-seed)** in **Settings → Organization → Experimental & Demo** deletes this
run's synthetic data and seeds it again from the same seed, so the demo starts over
with the same story. The Demo Mode indicator in the top bar offers the same **Reset**.
Resetting the demo needs `demo:manage`; it never touches real tenant data.

## Exit safely

Use **Exit & clear** in the Demo settings. This stops the simulator and removes the
run-scoped synthetic state. Real tenant configuration remains separate; deliberate
organization-setting changes made during the demo are not automatically undone.

!!! warning "Demo credentials are not deployment credentials"

    Never reuse the demo account or its password for a real deployment. Enable
    authentication, create named users, and use unique secrets before connecting
    non-synthetic data.

## Next steps

- [Install the evaluation stack](install.md)
- [Complete first-run setup](first-run.md)
- [Understand deterministic decisions](../concepts/deterministic-decisions.md)
