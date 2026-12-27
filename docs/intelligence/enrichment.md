---
title: Enrichment
description: Configure cached, fail-open threat-intelligence lookups for supported indicator types.
---

# Enrichment

Enrichment adds external reputation and context to IPs, domains, URLs, file hashes,
and emails. It is advisory and fail-open: one provider's timeout or failure
must not drop an alert or decide a case.

Open **Settings → Integrations → Enrichment**. Reading the catalog and testing a
lookup requires `enrichment:read`; changing the switches, the cache lifetime and
provider secrets requires `enrichment:manage`. The switches and the cache lifetime save
as soon as you change them, and cannot be changed while the settings lock is on; the
provider panel also disables its key fields while the lock is on. Each change is
recorded in the audit log, and so is each provider key you set or clear (its name only,
never its value).

## Built-in providers

Agentic SOC registers 38 provider adapters:

`AbuseIPDB`, `APIVoid`, `BinaryEdge`, `Censys`, `CIRCL hashlookup`, `Criminal IP`,
`CrowdSec`, `crt.sh`, `EmailRep`, `Google Safe Browsing`, `GreyNoise`, `HIBP`,
`Hybrid Analysis`, `IBM X-Force`, `ipdata`, `IPinfo`, `IPQualityScore`, `Maltiverse`,
`MalwareBazaar`, `MetaDefender`, `Netlas`, `Onionoo`, `OTX`, `Project Honeypot`,
`Pulsedive`, `RDAP`, `Robtex`, `SANS ISC DShield`, `SecurityTrails`, `Shodan`,
`Shodan InternetDB`, `Spamhaus`, `Spur`, `Team Cymru MHR`, `ThreatFox`, `URLhaus`,
`urlscan.io`, and `VirusTotal`.

Six of them are keyless and on by default: `Shodan InternetDB`, `IPinfo`, `RDAP`,
`CIRCL hashlookup`, `SANS ISC DShield` and `Onionoo`. Four more are keyless and off until
you turn them on: `Spamhaus`, `Team Cymru MHR`, `Robtex` and `crt.sh`. Every other
provider needs its own key.

The provider catalog is authoritative for each adapter's supported indicator types,
credential fields, and configured state. Key-gated providers run only when both
enabled and configured. Keyless providers can be enabled without storing a secret.

[Where to find other keys](../administration/keys.md) shows where to create the
VirusTotal, AbuseIPDB, abuse.ch and GreyNoise keys, step by step.

## abuse.ch needs a key

URLhaus, ThreatFox and MalwareBazaar come from abuse.ch, which has required a free
Auth-Key for its APIs since 30 June 2025. Their switches stay on by default, but the
three send nothing and show **Needs key** until the key is saved. One key serves all
three: save it once, in any of the three panels or as `TLSOC_ABUSECH_AUTH_KEY` in the
deployment's `.env` file, and all three show **Key set**.
[Create an abuse.ch Auth-Key](../administration/keys.md#abusech-auth-key) shows each
step.

A lookup abuse.ch does not answer, most often because the key is wrong or has been
revoked, returns a neutral result marked `no_answer`: in **Try a lookup**, the details
under the provider's result show it as the `query_status`. It is cached like any other
result, so after you correct the key, indicators looked up again show answers once
their cached result expires; new indicators show them at once.

A key saved in the Console lasts until the backend restarts. To keep it, put it in the
deployment's `.env` file under the variable each guide names; while a key saved only in
the Console differs from `.env`, the Console installs no update.

## Cache and fusion

Lookups are cached per provider and indicator to protect latency, cost, and provider
quotas. Redis is preferred; the cache falls back to process memory if Redis is
unavailable.

When fusion is disabled, provider results remain independently visible. When fusion
is enabled, the configured aggregation policy produces a bounded reputation score.
The default fusion behavior takes the strongest provider score; weighted fusion is
an operator opt-in.

## Demo Mode

Demo Mode never queries a provider, whatever the switches say: the synthetic demo makes
no external lookup, and **Try a lookup** returns an empty result that says why.

While Demo Mode is on, the Enrichment section shows and changes the demo's own copy of
the enrichment settings, under the note **Demo Mode is on**. A switch or a cache lifetime
you change there applies to the demo only and is discarded when Demo Mode ends or is
reset; your real enrichment settings stay as they were, and the change is recorded in the
demo's audit trail. Provider keys are not part of that copy: a key saved while Demo Mode
is on is saved for real and stays after Demo Mode ends, and the provider's panel says so
above its key fields.

## Configure safely

1. Enable only providers needed for your indicator mix.
2. Add credentials through the write-only secret control; saved responses expose
   configured booleans, never secret values.
3. Test with a non-sensitive indicator.
4. Confirm provider attribution, cache state, and error handling.
5. Set a cache lifetime that respects both freshness and provider quota. The longest
   lifetime is 30 days.

Provider terms, data handling, and rate limits remain the operator's responsibility.
Do not interpret a single provider verdict as a case disposition.

See [MITRE and threat context](mitre-threat-context.md) and
[Investigation](../analyst/investigation.md).
