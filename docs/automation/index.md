---
title: Automation and autopilot
description: Understand which v0.1 automation is on, what remains opt-in, and where human authority is enforced.
---

# Automation and autopilot

Agentic SOC v0.1 starts in the **balanced** autopilot profile. It performs broad,
low-cost deterministic processing and admits selected candidates to metered
investigation. Autopilot is not permission for a model to close or act outside the
configured deterministic policy.

## Default posture

Fresh v0.1 preferences enable:

- polling and background scanning;
- event correlation and risk scoring;
- a risk-gated automatic investigation path for event feeds;
- cross-source related-case linking;
- threshold tuning with shadow evaluation;
- baselines, campaign correlation, SLA, and priority policy;
- realtime updates;
- a random review sample of automatic closes (5%, at most 10 a day and 3 per rule),
  queued for a person to classify and never changing the case (see
  [Auto-close review](auto-close-review.md)); and
- the case-automation engine with an empty rule set.

Batch inference is off by default. Notifications and case-automation rules (including
rules that attach a runbook) are operator choices rather than hidden defaults.

The [daily event review](../analyst/daily-event-review.md) is the one automatic job that
stays **off** by default: every morning at 06:00 it would read a whole day of your SIEM's event
logs, so a SOC manager turns it on, after a passing source test, from **Triage → Workspace →
Hunts → Schedule**, and becomes its owner. **Settings → General → Automation → Daily event
review** shows whether it is on and when it runs next. It never closes a case and calls no AI
model unless its lead triage is turned on too. Attaching
the matching runbook to cases that need a person is on by default; a runbook is a
checklist and never decides a case.

## Admission, spend, and caps

Alert-role feeds enter investigation without a routing gate. Every other record is
still recorded, correlated, and risk-scored, and how its cluster reaches an
investigation depends on whether its feed declares a role:

- a feed declared as **Events** sends a cluster to an investigation only when a
  signal fires (see [Event routing](#event-routing)). A cluster no signal sent waits
  as **Event activity**: open, visible in Case Manager, never dropped, and outside the
  response clock until a person picks it up;
- a feed that declares no role keeps the routing score gate: the balanced default
  sends clusters at a routing score of 70 or higher, as before version 0.2.1.

A per-source tick admits at most 25 automatic investigations and drains cap-deferred
candidates on later ticks, the strongest signal first.

The default budget is enabled at USD 10 per day, warns at 80%, and blocks a new
provider call at the ceiling. A blocked call routes to `NEEDS_HUMAN`; it is not
dropped or closed. Calls already in flight are not an atomic spend reservation, so
provider-side budgets remain necessary.

Investigations of event clusters also stop once the day's AI spend, chat excluded,
reaches 60% of the daily budget (the **events share**, set on the Budget card of the
Models page), so alerts keep the rest. Alert spend counts toward it, and it applies
when the budget only warns, too. An event cluster held this way waits in Active as
"Waiting for budget room" and drains when the share frees: the next UTC day, a higher
budget, or older spend leaving the 30-day window. One audit row per UTC day records
the stop, without amounts.

## Event routing

**Settings → Advanced → Event routing** chooses how clusters from feeds declared as
Events reach a paid investigation. Alert feeds, and feeds that do not declare a role,
are not affected.

- **On a signal** (the default). One of these must fire:
    - a rule on the auto-forward allowlist;
    - a detection rule mapped to ATT&CK, or a bundled ModSecurity detection;
    - a high or critical event, banded on the source's own severity scale;
    - a known bad address in the reputation cache (read only, never a new provider
      call);
    - a baseline anomaly for the hour of the week, once that hour's baseline has
      learnt (about three weeks of observations); or
    - a critical asset that is busy and shows a sign beyond volume: an event at medium
      or above, or three or more rules. After an asset-signal investigation the same
      cluster waits 24 hours unless another signal fires.

    Volume alone never starts an investigation.
- **On the routing score**: the behaviour before version 0.2.1. The score rises with
  volume, so busy, healthy machines are investigated too.

An upgrade that finds a declared Events feed switches to On a signal and says so in
Settings until an admin changes the mode or chooses **Keep On a signal**; saving another
routing setting leaves the note in place. A source whose feeds declare no role keeps
the routing score, and Settings names it; set each feed's role on its source page to
use signal routing for its events. The group also shows how many cases wait in Event
activity, with **Open in Case Manager**.

Each routing decision is recorded on the case when it is made, with what held it when a
signal fired but the events share or the per-poll cap kept the investigation waiting.
**Why is this waiting?** shows that record (**At the time**) beside a reading with
today's settings; for a push source, which cannot be read back, it shows the signals as
recorded instead. An Event activity case keeps its newest 1,000 event references and
counts every event it attached once, also when a poll re-reads them; a quiet case saves
the events it gathered at most **Save busy event activity at most every** later, in
either routing mode. It leaves Event activity once it has a verdict, an assignee, or a
person's decision, and its response clock starts then. From an Event activity case with
one rule a person can draft a pending suppression proposal (approved in
[Approvals](approvals.md)) from a sample of the case's own events, read from its own
source, or put the rule on the auto-forward allowlist. Only forwards from feeds declared
as Events write a `routing.forwarded` audit row; a feed that declares no role is routed
and audited as before version 0.2.1.

Routing never changes how a case is scored or decided: the close or escalate decision
stays with the deterministic case manager.

## The decision boundary

Automation can correlate, prioritize, enrich, investigate, tag, recommend, notify,
attach a runbook, or create an approval proposal. Automatic case
closure is produced only by the deterministic case manager:

- false-positive auto-close is policy-gated;
- true-positive auto-close is off by default; and
- needs-human can never auto-close.

## Tune the system deliberately

Use **Settings → General → Correlation, risk, auto-close** for correlation, risk,
escalation, and auto-close policy. Use **Settings → General → Detection & rules** for authored rules,
and **Platform → Auto-tuning** for data-backed threshold recommendations.

The named autopilot profile adjusts the risk floor, daily budget, and per-tick cap
together. Review all three effective values before changing profiles.

Next: [Detection and rules](rules.md), [Tuning and baselines](tuning-baselines.md),
[Approvals](approvals.md), and [Runbooks](../intelligence/runbooks.md).
