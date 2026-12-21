---
title: Hunt library
description: The six built-in hunts, their hypotheses, ATT&CK techniques and queries, how readiness and the ES|QL copy work, the file format and the licence rule for adding a hunt.
---

# Hunt library

A **library hunt** is a hypothesis written down once, with the queries that test it and the
rule that decides its outcome. Agentic SOC ships six. Chat runs them with `run_hunt` (see
[Threat hunting](../analyst/threat-hunting.md)), and the
[daily event review](../analyst/daily-event-review.md) runs two of them every morning, chosen
by its rotation. **Triage → Workspace → Hunts → Schedule** lists them under **Library**.

Every query is built by code from the hunt's file: the model, or a person, chooses which hunt
to run and over which window, never the request that is sent.

## The six hunts

All six read **event logs**: the feeds your sources declare as Events.

| Hunt | Use case | ATT&CK | Looks for | Validated when |
|---|---|---|---|---|
| `hunt-auth-spray`: Password spraying from one source | HUC-01 | T1110.003, T1110.001 | One source address failing to sign in to at least 3 accounts, with at least 10 failures (`spray`); then, as context, whether a success followed within 30 minutes (`then_success`) | `spray` has a candidate |
| `hunt-auth-fail-then-success`: Repeated failures, then a successful sign-in | HUC-02 | T1110, T1078 | At least 5 failed sign-ins then a success, for one account from one source, within 30 minutes (`seq`) | `seq` has a candidate |
| `hunt-web-exploit-then-upload`: Web exploitation attempts, then an upload | HUC-03 | T1190, T1505.003 | At least 3 failed web requests, then a successful upload, from one source to one server within an hour (`seq`) | `seq` has a candidate |
| `hunt-multi-technique-source`: One source behind several kinds of attack | HUC-04 | T1190, T1110 | One source failing in at least 2 categories of activity (web requests and sign-ins, say), with at least 10 failures (`multi`) | `multi` has a candidate |
| `hunt-new-signin-source`: A successful sign-in from a new network | HUC-09 | T1078 | An account signing in successfully from an address range (`/24` or `/64`) it has not used in the last 14 days (`new_pairs`) | `new_pairs` has a candidate |
| `hunt-web-tier-scan`: Is a scan of the web tier a compromise? | HUC-14 | T1595.002, T1595 | A source denied on at least 20 ports (`ports`, context); then whether it reached a server with a successful connection within an hour (`access`) | `access` has a candidate, so a scan with no access is Invalidated |

The queries, in the [Logs query language](../analyst/logs-search.md):

| Hunt and query | Primitive | Keys | Conditions |
|---|---|---|---|
| `hunt-auth-spray` `spray` | distinct | by `source.ip`, counting `user.name` | `event.category:authentication AND event.outcome:failure` |
| `hunt-auth-spray` `then_success` | sequence | by `source.ip` | first `event.category:authentication AND event.outcome:failure`, then `event.category:authentication AND event.outcome:success` |
| `hunt-auth-fail-then-success` `seq` | sequence | by `source.ip` and `user.name` | first `event.category:authentication AND event.outcome:failure`, then `event.category:authentication AND event.outcome:success` |
| `hunt-web-exploit-then-upload` `seq` | sequence | by `source.ip` and `host.name` | first `event.category:web AND event.outcome:failure`, then `event.category:web AND event.outcome:success AND (event.action:upload OR url.path:/upload*)` |
| `hunt-multi-technique-source` `multi` | distinct | by `source.ip`, counting `event.category` | `event.outcome:failure` |
| `hunt-new-signin-source` `new_pairs` | first seen | the pair `user.name` and `source.ip`, as a network | `event.category:authentication AND event.outcome:success`, against 14 days |
| `hunt-web-tier-scan` `ports` | distinct | by `source.ip`, counting `destination.port` | `event.category:network AND event.outcome:failure` |
| `hunt-web-tier-scan` `access` | sequence | by `source.ip` and `destination.ip` | first `event.category:network AND event.outcome:failure`, then `event.outcome:success` |

The thresholds are fixed in each hunt's file. `hunt-auth-spray` keeps the Round 18 research
thresholds, so a slower spray (fewer than 3 accounts or 10 failures from one source in the
window) is missed by that hunt; its use case says so.

## The outcome rule

Code decides a hunt's outcome, the same way in chat and in the daily event review:

- **Failed (no data)** when no source can be read for the hunt's record kind, or a field the
  hunt needs is missing on every source (the gap names the fields per source);
- otherwise **Validated** when every query listed under "validated when" has at least one
  candidate (a candidate from a read that was cut still counts);
- **Inconclusive** when none has, and any read of the hunt was cut, timed out, lost a shard or
  failed on a source;
- else **Invalidated**.

In chat the model states its own reading of the outcome too, and the answer says when it
differs from the one code computed.

## Readiness

A hunt is **ready** on a source that the hunt can read (an Elasticsearch source with an
Events feed, or a push source declared as events) and that holds every field the hunt needs.
The Library list and `hunt_library` in chat show, per source, Ready or the fields it is
missing. A push source's fields are checked on the events it holds when it is read. The daily
event review's rotation only picks ready hunts and reports the others as data gaps. Seeing
readiness needs `sources:read`.

## ES|QL for copy

Each hunt shows its queries as ES|QL for every Elasticsearch source, with **Copy**, so you can
run them in Kibana or Discover yourself. For example, `spray` on a source whose data view is
`logs-*`:

```text
FROM logs-*
| WHERE @timestamp >= NOW() - 7 days AND (event.category == "authentication" AND event.outcome == "failure")
| STATS events = COUNT(*), distinct_values = COUNT_DISTINCT(user.name) BY source.ip
| WHERE distinct_values >= 3 AND events >= 10
| SORT distinct_values DESC
| LIMIT 500
```

The ES|QL is rendered from the same conditions as the request Agentic SOC sends, and is shown
only: Agentic SOC never runs ES|QL. A sequence's ES|QL counts the first and then events per
key; the check that a then event follows a first event within the time is done by Agentic SOC,
and the ES|QL says so in a comment.

## The file format

Each hunt is one TOML file in `backend/app/hunts/library/<id>.toml`, shipped with the backend
and read-only at run time:

```toml
[hunt]
id = "hunt-auth-spray"                  # hunt- and 3 to 48 lowercase letters, digits or hyphens
version = 1
name = "Password spraying from one source"
peak_type = "hypothesis"                # hypothesis, baseline or model_assisted
mitre = ["T1110.003", "T1110.001"]      # ids in the bundled ATT&CK corpus
description = "One source tries a few passwords against several accounts."
false_positives = ["A single user mistyping after a password reset (one account only)."]
references = ["https://attack.mitre.org/techniques/T1110/003/"]
record_kind = "event"
reads_per_source = 2                    # 1 to 10, at least one per query

[hunt.hypothesis]
actor = "External attacker"
behavior = "Failed sign-ins from one source across several accounts"
location = "Internet-facing sign-in: VPN, portal, remote desktop"
evidence = "Authentication events with source.ip, user.name and event.outcome"

[hunt.data]
fields = ["source.ip", "user.name", "event.outcome", "event.category"]

[[hunt.queries]]
id = "spray"
role = "finding"                        # finding or context
primitive = "distinct"
by = ["source.ip"]
target = "user.name"
where = "event.category:authentication AND event.outcome:failure"
min_distinct = 3
min_count = 10

[hunt.outcome]
validated_when = ["spray"]              # every listed query must have a candidate
```

The validator refuses a file whose id and file name disagree, an unknown key, an ATT&CK id
outside the bundled corpus, a field a query uses but `hunt.data.fields` does not list (or one
outside the fixed list a hunt may name), a condition the query language refuses (a leading
wildcard, `@role`), a `reads_per_source` below the number of queries, a "validated when" that
names a context query, and a reference outside the allowed sites below. The backend tests run
it on every file.

## Adding a hunt, and the licence rule

A new hunt is a new file and a maintainer-reviewed change: it ships with a release, with its
use case in the [use cases](../analyst/hunt-use-cases.md), and the
[hunt evaluation](../development/hunt-evaluation.md) gate must pass with it.

The six built-in hunts are written from scratch in this format and cite only
`attack.mitre.org`. For any later hunt:

- Splunk ESCU and MITRE CAR (Apache-2.0) and the OTRF ThreatHunter-Playbook (MIT) may inspire
  a hunt rewritten in this format, with attribution in its `references` and, for the
  Apache-2.0 sources, a NOTICE entry.
- Never Elastic's hunting content (Elastic License 2.0), Sigma rule text (Detection Rule
  License 1.1; importing rules is a later feature) or GPL text.
- `references` may only point to `attack.mitre.org`, `github.com/splunk/security_content`,
  `car.mitre.org` or `github.com/OTRF`.

None of the six adapts third-party text, so no NOTICE entry ships for them.
