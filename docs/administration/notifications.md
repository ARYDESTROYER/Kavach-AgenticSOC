---
title: Notifications
description: Configure channels, triggers, templates, digests, and delivery tests in Agentic SOC 0.2.
---

# Notifications

Agentic SOC can deliver email, Resend, Slack, Microsoft Teams, generic webhook,
PagerDuty, Telegram, and in-app notifications. Notifications run after case state is
saved and never determine whether a case closes or escalates.

## Configure a channel

1. Open **Settings → Integrations → Alerting & notifications**.
2. Choose a provider/channel type.
3. Configure non-secret routing fields and trigger conditions.
4. Enter the channel secret or webhook URL in the secret field.
5. Preview the template.
6. Send a test notification.
7. Enable the channel only after delivery is confirmed.

`GET /api/notifications/providers` returns the provider catalog.
`POST /api/notifications/preview` renders an unsaved template safely, and
`POST /api/notifications/test` performs a test send. Per-channel secrets use
`POST /api/notifications/channels/{channel_id}/secret` and are never returned.

## Microsoft Teams

Microsoft retired the Office 365 connector webhooks in May 2026, so an address from
the older Incoming Webhook connector no longer delivers. In the Teams channel, create
a Workflows webhook from the template **Send webhook alerts to a channel** and paste
the address it gives you into the channel's **Workflows webhook URL** field.
[Create a Teams Workflows webhook](keys.md#teams-workflow) shows each step.

Workflows webhooks accept two message formats, chosen with **Message format** on the
Teams channel:

- **Adaptive Card (Workflows)**, the current format. A new Teams channel uses it.
- **Message card (older format)**. A Teams channel saved before version 0.2.2 keeps
  sending it until you change the format. Choose it only for a receiver that needs it.

Both formats carry the same subject, case facts and text. Teams renders a subset of
Markdown in both, so a value taken from a log, such as an entity name, can show as a
link. Through the API the format is `payload_format` in the channel's `config`:
`adaptive_card` sends the Adaptive Card, and any other value, or none, sends the
message card.

## Templates and safety

Agentic SOC includes a bounded mustache-style template system. Rendered variables are
escaped by default, and raw insertion is restricted to trusted keys. Keep subjects
header-safe, avoid sensitive evidence in broad channels, and preview every template
after adding user-, case-, or source-derived fields.

## Delivery behavior

The dispatcher supports condition-based triggers, deduplication, rate limiting, and
digest behavior. Delivery is best-effort: a downstream outage must not roll back the
case decision. Monitor both the Agentic SOC audit/notification state and the receiving
provider.

In-app notifications are stored per user in a bounded inbox. Users can control their
notification preferences, mark items read, dismiss them, or mark all read.

The navigation group that holds them is **Communication**: **Inbox** and **What's new**.
Its row opens Inbox. The top-bar bell keeps the name **Notifications**. **What's new**
lists every release with its highlights and screenshots, newest first, and opens the
release's notes; the same notes are in the Help Center under
[What's new](../releases/whats-new.md). After an update, a short welcome shows once when
a person signs in; **Show What's new after updates**, on the **What's new** page or under
**Settings → Account → Appearance**, turns it off for that person. With sign-in turned
off, everyone shares one set of preferences, so the welcome shows once per installation.
A new account starts with the current release marked as seen. So does the built-in
`Admin` account the backend creates when sign-in is turned on after setup is complete.
Before setup completes (a fresh installation, or the local demo) it is not marked, so
its first sign-in shows the welcome once.

AI investigations add Inbox items too: the person who started a run gets one when it
finishes, and a person whose close the run replaced gets one that says so. Runs started
by a background job or automatically send none.

The [daily event review](../analyst/daily-event-review.md) has an Inbox category of its own,
**Daily event review**: its notice ("Daily event review of 2026-12-15 (UTC): 4 leads, 1 data
problem.") goes to the review's owner and to whoever started a run, unless they muted the
category, and to anyone else who can read hunts only after they turn the category on (it is
off for them by default). The channel trigger **Daily event review finished** (off by
default) sends the same line and a link to the report to every enabled channel after each
scheduled review, with the overridable `daily_review` template.

Server-owned application jobs update one stable Inbox item in place with status,
completed/total progress, bounded result counts, and a curated same-app result link.
Terminal status is audit-before-visible: the Inbox and matching SSE projection wait
until the terminal transition audit is confirmed, and reconciliation repairs an audit
gap before publishing it.
Marking that item read does not stop the job or remove its active-work indicator.
Actor-scoped SSE provides live nudges and polling is the fallback; navigation and
reload do not cancel accepted work. Terminal toasts are transient and deduplicated,
so Inbox and **Analytics → Jobs** remain the durable truth. Active job rows are
protected from ordinary bounded-Inbox eviction; a terminal update that arrives while
the operator is offline or logged out is available on return.

Scheduler worker health is list-only and never creates personal notifications.
Newly accepted local LLM Batch rows freeze a strict, maximum-200 audience of active
effective-`models:read` accounts and reconcile one stable, generation-bound note per
recipient. It carries safe provider/model labels, progress, and terminal counts only;
there is no Batch Cancel, Download, or completion toast. Strict authorization-store
outage remains pending/retryable, and permission or account-generation loss removes and
fail-closed filters the note. Later users/grants, legacy Batch rows, and recipients past
the bound remain Jobs-list-only. The bounded path is regression-backed across strict
store outage, stable retry, revocation, generation changes, and factory-reset fencing.
See [Background jobs](../operations/background-jobs.md).

## Secret persistence

Notification credentials entered through the UI are memory-only and disappear on
backend restart. For restart-safe operation, provide the notification secret map via
the deployment environment and protect it like any other credential.

## Operational checklist

- Use a low-privilege sender identity.
- Restrict webhook destinations and rotate their tokens.
- Test escaping with adversarial-looking case/source text.
- Set provider-side rate limits and failure alerts.
- Confirm deduplication and digest expectations before enabling high-volume triggers.
- Re-test after changing templates, channels, proxy rules, or certificates.

See [Configuration reference](../operations/configuration.md),
[Background jobs](../operations/background-jobs.md), and
[Troubleshooting](../operations/troubleshooting.md).
