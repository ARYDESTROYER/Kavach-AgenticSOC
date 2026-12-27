# R21-RBT part 1: hand-off to part 2 (Console)

Part 1 (backend) is built on `r21/rbt`. Part 2 (Console) builds on it. Everything below was
read from the code and from an in-process seeded Demo (seed 1337) with GET requests and one
refused POST.

## What the server now answers

`GET /api/cases/{case_id}/runbooks/candidates` keeps its shape and adds three optional fields
to each entry, plus one group:

| Field | Meaning |
|---|---|
| `group: "in_trial"` | A runbook in trial with no published version. Listed last, only to holders of `runbooks:manage` or `runbooks:publish` (an unrestricted view included), whether or not it matches the case |
| `startable` | `false` only on an `in_trial` entry. An older server sends nothing: read it as `true` |
| `unavailable_reason` | On an `in_trial` entry: "Version N is in trial. It can be started on a case once it is published." |
| `trial` | `{"version": n}`: on a published entry whose later version `n` is in trial (`n > version`), and on every `in_trial` entry (its own version). Never anything else of the trial |

The best slot is one rule (`_ranked_groups`): `best` names the case's top-ranked specific match
only when it is neither on the case nor the AI's remembered suggestion. When it is on the case,
no entry is `best` and the other matches lead the list (today's grouping, now explicit).

Search (`q`) also matches each entry's `applies_when.rule_ids` and `applies_when.mitre`, value by
value, for every group including `in_trial`.

`POST /api/cases/{case_id}/runbooks` for a runbook in trial with no published version answers
`409 runbook_state` with the in-trial sentence to a holder of manage or publish, and "Only a
published runbook can be started." to everyone else. Starting a published runbook whose next
version is in trial records `tool_input.next_version_in_trial` on `run.attached`.

The rule editor needs no new field: its viewer already reads the library row, and a runbook in
trial with no live version has `state: "trial"` there.

## Sample answer (seeded Demo, a scanning case with no runbook, as a super admin)

Eleven `all` entries are left out; explanations are shortened.

```json
{
  "candidates": [
    {
      "id": "scanning-reconnaissance",
      "title": "Scanning and reconnaissance",
      "summary": "A source is probing our hosts, ports or web paths. Most scanning is approved or harmless noise; find the exceptions.",
      "version": 1,
      "origin": "builtin",
      "group": "best",
      "phases": [
        "triage",
        "close"
      ],
      "explanation": {
        "tier": 3,
        "...": "..."
      },
      "reason": null,
      "startable": true,
      "unavailable_reason": null,
      "trial": null
    },
    {
      "id": "generic-incident",
      "title": "Generic incident (NIST 800-61)",
      "summary": "A general response procedure for a case no other runbook covers, following the NIST incident response life cycle.",
      "version": 2,
      "origin": "builtin",
      "group": "fallback",
      "phases": [
        "triage",
        "investigate",
        "contain",
        "eradicate",
        "recover",
        "close"
      ],
      "explanation": {
        "tier": 0,
        "...": "..."
      },
      "reason": null,
      "startable": true,
      "unavailable_reason": null,
      "trial": null
    },
    {
      "id": "brute-force-tuned",
      "title": "Brute force with lockout checks",
      "summary": "Many failed sign-ins against one or more accounts, from one or many sources. The question that matters is whether any attempt succeeded.",
      "version": 2,
      "origin": "operator",
      "group": "all",
      "phases": [
        "triage",
        "investigate",
        "contain",
        "close"
      ],
      "explanation": null,
      "reason": null,
      "startable": true,
      "unavailable_reason": null,
      "trial": null
    },
    {
      "id": "scanner-triage-tuned",
      "title": "Scanner triage with the approved scanner list",
      "summary": "Scanning and reconnaissance, tuned: the investigator checks the approved scanner list and the assessment calendar before anything else.",
      "version": 1,
      "origin": "operator",
      "group": "in_trial",
      "phases": [
        "triage",
        "close"
      ],
      "explanation": null,
      "reason": null,
      "startable": false,
      "unavailable_reason": "Version 1 is in trial. It can be started on a case once it is published.",
      "trial": {
        "version": 1
      }
    }
  ],
  "omitted": 11
}
```

A direct start of `scanner-triage-tuned` on that case:

```
409 {"detail":{"code":"runbook_state","message":"Version 1 is in trial. It can be started on a case once it is published."}}
```

## Console contract already in place

* `webui/src/lib/types-runbooks.ts`: `RunbookCandidateTrial` and the three optional fields, the
  `in_trial` group.
* `webui/src/lib/types-contract-pins.ts`: the `RunbookCandidateTrial` pin.
* `webui/openapi.json` and `webui/src/lib/api-types.gen.ts` regenerated; `npm run check:types`
  reads no drift.

## Notes for part 2

* The seeded Demo has no published runbook with a later version in trial, so the **v3 in trial**
  mark is only visible in tests (SPEC section 12, known limitation).
* The Demo's two display-only runbooks (`brute-force-tuned`, `phishing-sender-checks`) are now
  ordinary `all` entries and start by hand; the Console needs nothing special for them.
