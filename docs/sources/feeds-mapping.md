---
title: Feeds and field mapping
description: Scope Agentic SOC 0.2 collection with feed roles and validate source-to-OCSF field mappings.
---

# Feeds and field mapping

This guide applies to **Agentic SOC 0.2** and is for operators tuning what a source reads
and how its records become canonical events.

## Feed roles

One pull source can have multiple feeds. Each feed has its own pattern and cursor, and
every feed needs a role: there is no default. The Console asks for a choice ("Choose a
role for feed N") before it saves, and offers the role the source's test suggests,
marked **(suggested)** with its reason, for example "Suggested: Alerts, because 87% of
documents are event.kind: alert."

| Role | Behaviour |
| --- | --- |
| **Alerts** (`alerts`) | Detections the source already raised. Every cluster is investigated, subject to global caps and budget |
| **Events** (`events`) | Raw logs, normalised, correlated into clusters and risk-scored. A cluster goes to an investigation through deterministic routing; the rest wait in Case Manager under Event activity |
| **Ignore** (`ignore`) | The feed is dropped at ingest and left out of every read: its events never form cases, and Logs, chat and investigations do not show them. A pattern an index wildcard cannot express (a character class or a list) is still left out of the rows, but a count may include its events |

The Events help on each feed follows the deployment's routing mode. With signal routing
(the default), a cluster goes to an investigation when a signal fires: an allowlisted
rule, a detection rule mapped to ATT&CK, a high or critical event, a known bad address, a
baseline anomaly, or a critical asset with a sign beyond volume, not on volume. With
volume routing, it goes when its routing score reaches the floor.

An event-feed severity floor changes automatic forwarding; it does not silently drop
below-floor events. Disabling correlation or auto-investigation can leave a visible
candidate for manual review.

A feed saved before roles were required, without one, reads as undeclared: the Sources
list marks it **Role not declared**, and the source page's **About this source** panel reads
**Not declared** with **Choose in Configuration** (for a viewer who manages sources; others
read that a SOC administrator can choose it), until a role is chosen and saved.

**What a push source sends.** A push source (a webhook, syslog, a queue or an object store)
has no feeds; it declares one role for everything it receives, in the **What this source
sends** section of Add a source and of its **Configuration** tab: **Alerts** or **Events**,
stored as `config.role`. Until you choose, nothing is selected and a cluster from the source
goes to an investigation when its routing score reaches the floor. Choosing Alerts makes each
record its own case, so choose Events for traffic, audit and other high-volume logs. A role
of Ignore set through the API shows as a third choice.

**Why the role matters for chat and investigations.** Every record chat and the investigator
read carries its kind from its feed's role: **Alert** for a feed declared as Alerts, **Event**
for one declared as Events, and **Undeclared** for a feed (or a source) that declares no role.
Chat answers "how many alerts" from alert feeds only and gives each kind's count when both
appear; it never calls an undeclared record an alert or an event, and a case opened from an
undeclared feed reads "Opened from: Not known". Declare each feed's role so chat, the
investigator and the Logs page's **Kind** column can tell alerts from event logs (see
[Workspace Chat](../analyst/chat.md#alerts-event-logs-and-undeclared-records)).

**Data streams.** A feed whose pattern names a data stream (`logs-alerts-*`) is matched by the
stream's name, so the records chat and investigations read from its backing indices
(`.ds-logs-alerts-default-2026.12.16-000001`) carry the feed's role. Polling, partitions and
event routing match feeds as before.

A source with no feeds reads its whole pattern as one feed, shown as **All data (no
feeds configured)**. **Split into feeds** makes two feeds from it: an Alerts feed for
`event.kind:(alert OR signal)` and an Events feed for the rest. **Add one feed** makes a
single feed you configure yourself.

## Feed settings

Edit feeds on the source page's **Feeds** tab or in the Feeds section of
**Configuration**. Each feed supports:

- stable ID and human label;
- index pattern, with **Check pattern** to count the indices and events it matches;
- role and enabled state;
- connector-native query filter;
- per-feed field mapping and message field;
- OCSF severity floor;
- correlation and auto-investigation controls; and
- optional poll-interval override.

Feed-level mapping (under **Feed field mapping** on a feed) wins over source-level
mapping, which wins over global defaults. **Preview next poll** on the Feeds tab shows
what the next poll would read for each feed.
Keep connector-native filters operator-authored and reviewable; they are not model
instructions.

## Mapping priority

Source-level mappings live in one place: the **Field mapping** section of the source's
**Configuration** (and the Map fields step of the Add flow). Eight fields are mapped:

| Meaning | Field | Common paths |
| --- | --- | --- |
| Time | Time field | `@timestamp`, `timestamp`, `event.created` |
| Source address | Source IP | `source.ip`, `src_ip`, `client.ip` |
| User | User | `user.name`, `username`, `account` |
| Host | Host | `host.name`, `hostname`, `device.hostname` |
| Rule | Rule | `rule.id`, `alert.signature` |
| Rule name | Rule name | `rule.name` |
| Severity | Severity | `event.severity`, `severity`, `risk_score` |
| Message | Message | `message`, `event.original`, `description` |

Each field offers the fields a test of the source saw, with how often each is set and
the first sample's value. A mapping that used to sit in **Advanced settings** shows
"Moved from Advanced settings. Saving keeps it here." and is saved in this section from
then on. Push receivers keep their Field mapping too.

The native ID (`event.id`, `_id`, `uuid`) is not mapped; it is read from the record.
The OCSF mapper preserves the original record even when a field has no canonical home.
Correct mapping is still essential because correlation, risk, filters, and case
readability depend on canonical fields. The test's **Mapping coverage** and **Entity
coverage** checks report how often each mapped field is set in the data, and the
source page's **Fields** tab shows what the last test saw.

A feed's own rule field works in rule filters too. When a feed maps its own rule or rule
name field, a rule filter (a rule's sheet, **Open in Logs**, `@rule` in Logs, chat and
investigations) also matches that field on the feed's own indices; the source's own rule
field is still matched on every index. Rows and rule breakdowns still use the rule the
source's mapping gives.

## Severity values

A source's severity is read on its own ladder. Set the **severity ladder maximum** when a
source without severity values rates severity on a numeric ladder other than 0 to 100: 10 for
most CEF senders, 8 for FortiGate, 16 for Wazuh rule levels. On a push source the maximum is
applied once, when the record is read; on a pull source, when the stored value is read.

Logs, Case Manager, the severity rail, the noise funnel and event routing read every severity on
one ladder. A pull source's value, projected onto 0 to 100, reads Critical from 74, High from 48,
Medium from 22, Low from 8 and Info below. A pushed event is stored at the score of its OCSF
level, so a projected value below 15 reads Low, 15 to 39 Medium, 40 to 69 High and 70 or more
Critical, and a pushed event never reads Info in this release. With a ladder maximum of 10, CEF 0
and 1 read Low, 2 and 3 Medium, 4 to 6 High and 7 to 10 Critical, so CEF 7 and 8, High on the CEF
scale, read Critical; with FortiGate's 8, levels 0 and 1 read Low, 2 and 3 Medium, 4 and 5 High and
6 to 8 Critical. With the default routing severity signal, an event cluster that reads High or
Critical goes to an investigation.

When a source sends words, or a ladder where a low number is the most severe, a push source
can carry **severity values** (`config.severity_value_map`): a map from up to 32 values to
numbers on the 0 to 100 scale. Keys are matched without regard to case, and `*` maps any value
not listed. A preset writes each value as the score that level is stored at, so a vendor's level
reads as the band of its own name and a vendor Medium does not fire the default routing severity
signal. Suricata's priority is an example: `{"1": 50, "2": 30, "3": 10, "*": 10}` reads priority
1 as High, 2 as Medium, and 3 or anything else as Low. A mapped value never reads Info in this
release: the lowest it reads is Low. The map never changes the stored record, so event ids do not
move. A pull source refuses the key (`422 source_severity_map_invalid`).

A source holds severity values or a ladder maximum, never both. The values are already on the 0
to 100 scale, so a maximum applied after them would read every event as Critical. Creating or
updating a source, `PUT /api/settings` and the parse preview answer `422
source_severity_map_invalid` for a request that would give a source both, and a preset with
severity values (Check Point, Google Cloud, Azure and Suricata) leaves the maximum blank. A source an
earlier version saved with both, such as one given a ladder maximum while rolled back to 0.2.0, is
left as it is and reads by its severity values: while it holds them its ladder maximum is ignored
wherever a level is read, so each event it receives reads the band its own value names, in Logs,
Case Manager, event routing and the parse preview alike. Events already stored keep the level they
were stored at. Its other settings still save, clearing its ladder maximum or removing its severity
values is accepted, and a save that changes either one, or its type, is refused while it would
still hold both.

In the Console, a push source's **Severity** section shows its severity values as a sentence
("Severity values: 1 reads as 50, 2 as 30, 3 as 10, anything else as 10.") with **Remove**, which
clears the map at the next save. Beside the values the **Severity ladder maximum** field is
disabled, with a sentence saying why; **Remove** enables it. A ladder maximum an earlier version
saved beside the values stays editable, with a sentence saying it is ignored while severity values
are set and **Clear** beside it; any other number entered there is refused when you save. A preset
sets the values; there is no editor for the map in this release. A value the server refuses is shown on the
Field mapping step, under the Severity section.

A pushed record whose own time cannot be read takes a time from the message, the queue's
own time or the time it arrived; see
[The time of a pushed record](presets.md#the-time-of-a-pushed-record).

## Use the sample analyzer

**Field mapping** (on **Configuration** and in the Add flow) offers **Suggest from a
sample record**: paste one representative synthetic or redacted record as JSON. The
analyser flattens its field paths, deterministically suggests mappings and fills only
the mappings that are still empty. For a push receiver, **Preview parse**
on **Check delivery** does the same from a pasted payload, with **Use these mappings**.
Neither calls a model or persists the pasted sample.

Review every suggestion, save only field names, then test against a separate record.
Do not paste credentials, tokens, or unnecessary sensitive values.

## Validation checklist

1. Send records from both an alert and an event feed when both are configured.
2. Confirm each record is attributed to exactly one source and intended feed.
3. Confirm timestamps and source-native IDs are stable.
4. Confirm severity uses the source's declared scale.
5. Confirm user, host, address, rule, and message populate correctly.
6. Confirm ignored patterns do not appear.
7. Confirm below-floor event records remain visible without an unwanted model call.
8. Confirm the same native record on retry is not duplicated.

## Agentic SOC 0.2 boundaries

The analyzer does not profile a representative sample set, persist immutable mapping
versions, shadow old and new mappings, detect drift, or roll back automatically.
Operators own mapping approval and should retain reproducible test records.

## Related pages

- [Vendor presets](presets.md)
- [OCSF normalization](../concepts/ocsf.md)
- [Pull sources](pull.md)
- [Create your first case](../getting-started/first-case.md)

