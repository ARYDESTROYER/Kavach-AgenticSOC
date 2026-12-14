# Round 19 EVR: events routing and budget safety (SPEC)

Package EVR of Round 19 (branch `claude/round19` at `c8cf92ca`, version 0.2.1, update id `0.2.1.2026-12-r19`). Binding inputs:
`DECISIONS.md` (house rules, EVR section, D13 to D16), `critique.md` sections 1 to 3 and 4.3 EVR, `events.md` sections 1.3 to 1.7,
and the independent critique `SPEC-CRITIQUE.md` (41 findings, resolved in section 12). Every path is repository relative. "Verified"
means read in the code at `c8cf92ca` or computed with the real functions. Revision 2 (2026-12-13) applies the critique.

## 1. Goal and the operator's words

> "the logs will soon be a part of it, event logs. So far I only worked with the alerts being forwarded to our solution, Now events
> too. UI UX really needs to be excellent and smooth okay."

Turning on an event feed today is unsafe: the Round 10 gate forwards an events-role cluster to a paid investigation when its routing
score reaches 70, and that score rises with volume, so busy healthy machines are investigated first, 25 per tick, until the daily
budget blocks and real alerts fall to `NEEDS_HUMAN` without an investigation. EVR makes event feeds safe to turn on without
disturbing the alerts the operator already runs:

1. **Signal routing (D13).** New `events_routing.mode`, default `"signal"`: a cluster from a feed DECLARED as Events goes to an
   investigation only when a signal fires (4.3): an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event,
   a cached known-bad address among its events, a warm baseline anomaly, or a critical asset with a sign beyond volume (and a
   cooldown). `"volume"` keeps the Round 10 gate exactly.
2. **Undeclared roles keep Round 10 (C01).** A record whose feed never declared a role (an un-fed source such as the default
   `all-logs-*` attachment, a bare pattern, a pattern without `role`, a push source without a role) routes exactly as in Round 10 in
   either mode, stays in Active and the SLA, and is never share-limited. The Console names those sources and asks for a role.
3. **Events budget share (D15).** `budget.events_share`, default 0.6: investigations of event clusters stop once the day's AI spend
   (chat excluded, alert spend included) reaches 60% of `budget.daily_usd`, so alerts keep the rest. A stopped cluster stays a
   deferred candidate in Active ("Waiting for budget room"), never `NEEDS_HUMAN`.
4. **Visibility (D14).** `Case.origin_role` (`alert`, `event`, `mixed`; absent reads `unknown`) and an **Event activity** scope in
   the Case Manager for event-born candidates that no signal sent and nobody picked up. Active, SLA, aging, posture and
   analyst-confirmed outcomes leave Event activity out; a deferred event cluster stays in Active.
5. **Recorded decisions (C08).** Each routing decision is recorded on the case and the audit when made; "Why is this waiting?"
   shows "At the time" before "With today's settings".
6. **Bounds and calm (D16).** Member lists keep the newest 1,000 with their event times and a total; event activity attaches save
   at most every 120 s; attach history coalesces per hour; `case.changed` frames for event activity never make a view fetch rows it
   does not show; `GET /api/cases?compact=true` drops the member lists.
7. **Honest counts and telemetry.** Noise counters split declared event feeds from the rest and keep per-hour routing counters;
   "Records ingested" replaces "Alerts ingested"; "Alert reduction" keeps its meaning (alert feeds) with a separate Event activity
   lane; a Metrics "Event routing" panel shows routing over time.
8. **A volume test** on the real poller and pipeline proving a 100,000 events an hour tick stays inside stated bounds.

Nothing here touches `decide()`, `engine/risk.py` or `engine/signatures.py` (#3). Nothing is dropped (#4): every events cluster is
still correlated, scored and saved as a case.

## 2. What exists (verified)

| Fact | Where |
|---|---|
| Events gate: `eligible = background_scan and auto_investigate_eligible and _auto_correlate_allowed and (is_alert or wildcard or allowlisted or routing_score >= floor)`; `capped = eligible and not forwarded` | `backend/app/engine/ingest.py:447-468` |
| Routing score: volume, velocity, diversity renormalised over available weights (0.60); reputation never present at gate time | `backend/app/engine/risk.py:122-153`, `ingest.py:435-436` |
| Measured with default `Preferences()`, 119 s window: 300 events, 1 rule: 80.0; 40 events, 2 rules: 82.69; 6 events: 35.7. Criticality 90: 40 events 83.73, 6 events 43.46; criticality 70, 1 rule: 20 events 70.51 | `risk.py`, `correlation.py` |
| Asset helpers take `(entity_value, prefs)`; criticality also comes from `asset_networks` CIDRs | `risk.py:30-50`, `:53-75` |
| Feed role defaults to `events`; an un-fed pull source reads every record as `events`; a push source without `config.role` (or all-alerts feeds) is `events`; the default data view is `all-logs-*`; `sources: []` means the implicit legacy source | `config.py:3305`, `:3532-3557`, `:4505-4512`; `connectors/elastic.py:644-659`, `:705-748`; `ingest.py:78-100`, `:955-970` |
| A stored feed entry keeps its raw dict in `SourceInstance.config["index_patterns"]`; `IndexPattern._accept_legacy` never injects `role`, so `"role" in feed.model_fields_set` tells an explicit role | `config.py:3316-3332`, `:3541-3551` |
| `RawEvent.index_role`, `feed_id`; `Cluster.member_events`, `is_alert` (any member alerts-role) | `models.py:108-133`, `:434-480`; `correlation.py:222-253` |
| Per-tick cap 25, shared over the fan-out by `InvestigationBudget` | `ingest.py:50-73`, `:367`; `engine/poller_manager.py:403-404` |
| Candidate reason text (two decimals) re-saved whenever it changes; candidate summary "Candidate awaiting analysis: {reason}." never refreshed by an attach | `ingest.py:306-310`, `:534-560`; `agents/pipeline.py:2238-2241` |
| Candidate registration writes one POLL audit row (`actor="poller"`, "registered candidate ...") | `pipeline.py:2262-2268` |
| Attach merges member ids and keys with no cap and appends one history entry per attach | `ingest.py:247-326` |
| Four more builders merge member lists with no cap: candidate, assemble, fail-to-human, analyst policy close | `pipeline.py:2073-2076`, `:2211-2230`, `:2289-2292`, `:2567-2570` |
| Member count consumers use the list length: runbook match, tuner, triage stages, chat cases, reinvestigate rebuild | `runbook_match.py:141-155`; `threshold_tuner.py:864-875`; `routes_triage.py:1419`; `chat_tools/cases.py:878`, `:1169`; `case_cluster.py:349-351` |
| Every case save reads the case (`get_doc_strict`), indexes with `refresh=True` and publishes `case.changed`; the Console fetches each changed id when a 600 ms batch holds 25 or fewer, loaded or not | `stores/cases.py:137-162`; `realtime.py:576-605`; `CaseManager.tsx:226`, `:1615-1635` |
| Explainer mirrors the gate order; `GATES` pinned exactly by a test | `engine/forwarding.py:59-67`, `:242-345`; `tests/test_round4_wave3_eventdetect.py:684` |
| Forwarding route rebuilds the cluster (`cluster_for_case` through the case's own connector, Demo included) and answers `unknown` when nothing can be rebuilt | `api/routes.py:9285-9328`; `engine/case_cluster.py:175-230`; `state.py:2307-2311`, `:4515-4538` |
| Deferred drain: store query on the `deferred:` prefix, keyset pages oldest first, at most 4 pages, `cluster_for_case` (a source read) before each run | `stores/base.py:331-360`; `stores/cases.py:233-283`; `poller_manager.py:89-97`, `:473-560` |
| Budget: `status()` reads daily (UTC calendar day) and 30-day rolling spend, chat excluded; a failed read degrades to $0, never `None`; block routes to `NEEDS_HUMAN` | `engine/budget.py:150-260` |
| Trial precedent words a share as headroom ("Stop trials once the day's AI spend reaches this share") | `config.py:1470-1473`; `engine/runbook_trial.py:449-488` |
| Realtime baseline: `is_warm`, `warmup`, `percentiles`, `modified_z` pure; `modified_z` returns `math.inf` against a flat history | `state.py:2602-2706`; `engine/baseline.py:356-525` |
| Reputation cache `enrich:<ip>`, written only by an earlier enrichment, TTL 6 h | `tools/enrich.py:133-165`, `:262`; `config.py:1190` |
| Rule catalog: 13 `event.module` classifiers and 5 ModSec detection sub-rules, none with `mitre`; `RuleDefinition.mitre` exists | `config.py:588-612`, `:5119-5161` |
| Suppression proposals: drafted only from a closed FALSE_POSITIVE, single rule, literal field and value | `agents/proposer.py:148-220`; `routes.py:8452-8475` |
| Analyst-confirmed outcome counts a close with a declared disposition; read by metrics, tuner, trials, aggregates, diagnostics | `engine/analyst_outcomes.py:150-192` |
| Triage read serves `sla` for every case; SLA clocks start at detection or creation | `api/routes_triage.py:217`; `engine/metrics.py:516-572`, `:1121-1205`; `engine/sla_reading.py:87-130` |
| Shared metrics page: `store.list(limit=...)`, newest 5,000 | `api/metrics_shared.py:108-135` |
| Bulk Reinvestigate is the `case_reinvestigate` job, forced, up to 5,000 ids | `engine/jobs.py:710-760`; `casedetail/queue.ts:36`; `CaseManager.tsx:2150-2154` |
| `awaiting_reason` is mapped text with a `keyword` sub-field (256) | `backend/app/es/indices.py:114-119` |
| Queue scan projection and predicate; sorts; the "N new cases · Show" prompt | `routes.py:7049-7057`, `:7211-7264`; `queue.ts:29-115`, `:186-216`; `CaseManager.tsx:1027`, `:1200-1206`, `:3194-3203` |
| Scope control: Active, Mine, Review, All; the band row is 373 px at 1440 | `CaseManager.tsx:213-218`, `:2714-2750`; shot `sweep-case-manager-390-light.png` |
| `soc/App.tsx:25` imports `./router` statically (entry chunk); in-memory `NavOpts` pass through `navigate` | `router.tsx:225-290`; `nav-types.ts:24` |
| Noise counters: one KV document, per hour pooled bands plus `by_source`; no role; funnel stage "Alerts ingested" | `stores/noise_counters.py:1-80`; `engine/noise_counters.py:440` |
| Poll window read drains at most 64 pages of `poll_batch_size`; the truncation flag is dropped | `connectors/elastic.py:69-77`, `:1125-1222`, `:1301-1323` |
| Stored Preferences repair pattern, 422 on the request body; autopilot migration markers | `config.py:4215-4385`, `:4228-4292`; `routes.py:2033-2110`, `:2384-2387` |
| Demo: `demo_source_connector("demo-elastic")` is the real `ElasticConnector` over the in-memory client; seeded cases are numbered by `number_seeded_cases`; a Demo source keeps at most 20 rows per case for rules it knows | `state.py:4085`, `:4515-4538`; `engine/demo_sources.py:191-197`, `:247-259`, `:675`, `:909-911` |

## 3. User flows

1. **Upgrade, alerts in an undeclared feed (the operator today).** The stored document is migrated (4.2): `mode="signal"`,
   `changed_on_upgrade=false` (no declared Events feed). Every record of the `all-logs-*` attachment is undeclared, so its clusters
   route exactly as in Round 10, open cases stay in Active and the SLA. Settings, Event routing and Sources show a Callout naming
   the source: "This deployment's Elasticsearch connection does not say which of its records are alerts ...". Nothing else changes.
2. **Upgrade with declared feeds.** A source with an Alerts feed and an Events feed: `changed_on_upgrade=true`. Alert feeds behave as
   before; Events-feed clusters forward only on a signal. Settings shows "Changed on upgrade" until an admin saves the mode.
3. **Fresh install adds an Events feed.** Clusters correlate and score as before. A signal forwards; everything else is Event
   activity. Investigations of event clusters stop at 60% of the daily budget; alerts keep the rest.
4. **Analyst works Event activity.** Case Manager, **Event activity** (count badge), sorted by Most events. Rows read "Event activity
   · 312 events". Opening one shows "Waiting: No signal sent these events to an investigation", "Why is this waiting?" with "At the
   time" and "With today's settings", and three tools: Suppress similar, Send this rule's event clusters to an investigation, Set
   asset criticality. The analyst can Investigate (forced, never gated), assign, close or bulk close (bulk Reinvestigate is limited
   to 25 here). Once it has a verdict, an assignee or a person's decision, it leaves Event activity for Active and its SLA starts.
5. **Share reached.** At 60% of $10 an event-born eligible cluster is deferred with the share reason; one audit row
   `routing.events_share_reached` per UTC day; the Budget card says "Event investigations stopped at 14:32"; alert clusters keep
   investigating. The deferred cluster sits in Active as "Waiting for budget room", counts toward SLA, and drains by signal
   strength when the share frees (the next UTC day, a higher budget, or a lower spend in the 30-day window).
6. **Admin restores volume routing.** Settings, Advanced, Event routing, "On the routing score": Round 10 decisions return for
   declared Events feeds; the share still applies.
7. **A busy candidate.** A DNS server adds 100,000 events a day: the case keeps the newest 1,000 references with their times and
   counts all; Summary Scope and Evidence say "The case keeps its newest 1,000 of 100,000 events."; its history shows one attach
   row per hour.
8. **Metrics.** The noise flow reads "Records ingested" with "of which 12,000 from event feeds" when split; "Alert reduction" counts
   alert-feed records and the cases they opened; an Event activity lane and the Metrics "Event routing" panel show routing.

## 4. Backend contracts

### 4.1 Constants (`backend/app/constants.py`)

Directly after `class IndexRole` (line 913):

```python
#: Round 19 (EVR): ``Case.origin_role`` values. Absent (None): created before 0.2.1, or members from a feed with no declared role.
ORIGIN_ROLES: tuple[str, ...] = ("alert", "event", "mixed")
#: Round 19 (EVR, D13): ``events_routing.mode`` and ``events_routing.severity_signal`` values.
EVENTS_ROUTING_MODES: tuple[str, ...] = ("signal", "volume")
EVENTS_SEVERITY_SIGNALS: tuple[str, ...] = ("high", "critical", "off")
#: Round 19 (EVR): signals in evaluation and display order, and the deferred-drain rank of each (higher drains first).
ROUTING_SIGNALS: tuple[str, ...] = ("allowlist", "rule", "severity", "reputation", "anomaly", "asset")
ROUTING_SIGNAL_RANK: dict[str, int] = {"allowlist": 7, "reputation": 6, "severity_critical": 5, "anomaly": 4, "rule": 3,
                                       "severity_high": 2, "asset": 1}
```

Directly after `TERMINAL_CASE_STATUSES` (line 584):

```python
#: Round 19 (EVR, D16): a case keeps at most this many member keys, ids and times (the newest); ``Case.member_count`` counts all.
CASE_MEMBER_KEYS_MAX = 1000
#: Round 19 (EVR, C16): at most this many hourly ``attach`` history entries; older ones fold into one rolled-up entry.
CASE_ATTACH_HOURS_MAX = 168
```

### 4.2 Configuration (`backend/app/config.py`)

**`BudgetConfig`** (line 1944), after `soft_warn_pct`:

```python
    # Round 19 (EVR, D15): investigations of event clusters stop once the AI spend (chat excluded, alert spend included) reaches
    # this share of ``daily_usd`` (and of ``monthly_usd`` when set), so alerts keep the rest. Applies in ``warn`` mode too.
    # 1.0 turns the share off; 0.0 stops them. Routing only (#3).
    events_share: float = Field(default=0.6, ge=0.0, le=1.0)
```

**`EventsRoutingConfig`**, a new class directly after `BudgetConfig`:

```python
class EventsRoutingConfig(BaseModel):
    """How a cluster from a feed declared as Events reaches a paid investigation (Round 19 EVR, D13). Routing only: never read by
    ``decide()``, never changes ``compute_risk`` (#3). ``signal``: forward on a signal (engine/events_routing.py). ``volume``: the
    Round 10 gate. Alerts-role clusters and records whose feed declares no role are never affected."""
    mode: Literal["signal", "volume"] = "signal"
    severity_signal: Literal["high", "critical", "off"] = "high"
    mitre_rule_signal: bool = True
    asset_criticality_min: int = Field(default=70, ge=1, le=100)
    asset_cooldown_hours: int = Field(default=24, ge=0, le=168)
    attach_save_seconds: int = Field(default=120, ge=30, le=3600)
    # Set by the load migration; cleared when an admin saves ``mode`` explicitly (C34).
    changed_on_upgrade: bool = False
```

**`Preferences`**: `events_routing: EventsRoutingConfig = Field(default_factory=EventsRoutingConfig)` directly before `enrichment`
(after `auto_investigate_risk_floor`, line 4675). `lib/types.ts` uses the same rule: directly before `enrichment` (after
`auto_forward_allowlist`, the last routing field it declares) (C39).

**Role declaration (pure, `engine/events_routing.py`, read by config and routes):**
`undeclared_role_sources(prefs_or_dict) -> list[UndeclaredSource]` (`source_id`, `name`, `implicit: bool`): an empty `sources` list
is the implicit legacy source (`implicit=True`); an enabled source is undeclared when it is a push source (`ingest_mode` not `pull`)
whose `config.role` is not one of `alerts`, `events`, `ignore` and whose `index_patterns` are not all dicts with an explicit `role`,
or a pull source whose `index_patterns` is absent or holds any enabled entry that is a bare string or a dict without `role`. Works
on a raw dict (the migration) and on `Preferences`. Pinned by tests for each shape.

**Load validator** `_events_routing_on_load` (`@model_validator(mode="before")`), directly after `_migrate_autopilot`, never raising:

- Migration, only for a persisted document (all of `_PERSISTED_CONFIG_MARKERS`) without an `events_routing` key:
  `{"mode": "signal", "changed_on_upgrade": <declared>}` where `<declared>` is true when some enabled source has a feed whose stored
  dict says `"role": "events"` (or a push source with `config.role == "events"`): only then does the upgrade change any routing.
  Undeclared records route as in Round 10 whatever the mode (4.3 rule 2), so no migration path can stop an undeclared alert.
- Repair (any document, copy before change, one `logger.warning` per repaired key naming the key and both values): `mode` and
  `severity_signal` outside their tuples (after `str().strip().lower()`) to `"signal"` and `"high"`; `mitre_rule_signal` and
  `changed_on_upgrade` not a bool to `True` and `False`; `asset_criticality_min`, `asset_cooldown_hours`, `attach_save_seconds` a
  bool or not a number to 70, 24, 120, else `int(round(x))` clamped to 1..100, 0..168, 30..3600; a non-dict `events_routing` to the
  defaults; `budget.events_share` a bool, non-number or NaN to 0.6, else clamped to 0.0..1.0.

**Settings write, 422** (`backend/app/api/events_routing_settings.py`, new, not a router): `reject_out_of_range_events_routing(body)`
on the REQUEST BODY, called in `routes.py` `put_settings` `_apply` on the line after `_reject_out_of_range_runbooks(body)`. `detail`:
`Invalid settings: events_routing must be an object`; `... events_routing.mode must be "signal" or "volume" (received <repr>)`;
`... events_routing.severity_signal must be "high", "critical" or "off" (received <repr>)`; `... events_routing.mitre_rule_signal
must be true or false (received <repr>)`; `... events_routing.asset_criticality_min must be a whole number from 1 to 100
(received <repr>)`; the same for `asset_cooldown_hours` (0 to 168) and `attach_save_seconds` (30 to 3600); `... budget.events_share
must be a number from 0 to 1 (received <repr>)`. In the same `_apply`, after the deep merge: when the body carries
`events_routing.mode`, `changed_on_upgrade` becomes `False` (the admin chose; `settings.updated` audits it); otherwise the stored
value is kept (the body cannot set it).

**`PUT /api/budget`** (`api/routes_models.py:992`): out-of-range `events_share` answers FastAPI's 422; when absent from
`body.model_fields_set` the stored value is kept; the audit summary appends ` events_share=<x>`.

### 4.3 The routing predicate (`backend/app/engine/events_routing.py`, new)

Pure except `EventRoutingContext` and `EventsShareTracker`. Imports from `risk.py` only `compute_routing_risk`,
`_has_asset_context(entity_value, prefs)` and `_asset_criticality(entity_value, prefs)` (C32); never `case_manager` or `decide`.

```python
SignalStateName = Literal["fired", "not_fired", "learning", "unavailable", "off", "not_read", "not_applicable"]

@dataclass(frozen=True)
class SignalState:
    signal: str; state: SignalStateName; sentence: str; value: float | None = None; threshold: float | None = None

@dataclass(frozen=True)
class AnomalyReading:     # realtime baseline, read before this tick is folded
    warm: bool; modified_z: float; median: float; threshold: float; n: int; target: int

@dataclass(frozen=True)
class ReputationReading:  # enrichment cache only, never a provider call
    state: Literal["read", "enrichment_off", "unavailable", "limit"]
    addresses: int; cached: int; over: int; threshold: float; entity_score: float | None

@dataclass(frozen=True)
class SignalReadings:
    anomaly: AnomalyReading | Literal["learning_off", "unavailable"] | None = None   # None: not read
    reputation: ReputationReading | None = None                                       # None: not read

@dataclass(frozen=True)
class RouteDecision:
    forward: bool
    gate: Literal["alert", "allowlist", "signal", "volume", "no_signal", "risk_floor"]
    mode: Literal["signal", "volume"]          # the mode applied to THIS cluster (volume for undeclared roles)
    role_declared: bool
    signals: tuple[SignalState, ...]           # all six in signal mode; () in volume mode
    fired: tuple[str, ...]
    rank: int                                  # max ROUTING_SIGNAL_RANK of the fired signals, 0 when none

def role_declared(cluster) -> bool   # every non-alerts member has RawEvent.role_declared; no members reads False
def route_decision(cluster, prefs, *, routing_score: float, readings: SignalReadings | None,
                   asset_cooldown: Callable[[str], bool] | None = None) -> RouteDecision
```

`route_decision` is THE predicate for gate 6; `ingest.handle_clusters`, `forwarding.explain_forwarding`, `simulate_routing` and the
drain use it; no other code decides routing. Rules, in order:

1. `cluster.is_alert`: forward, gate `alert`, any mode (Round 10 behaviour).
2. Not `role_declared(cluster)`, or mode `volume`: forward when wildcard or any `rule_values` on `auto_forward_allowlist` (gate
   `allowlist`) or `routing_score >= auto_investigate_risk_floor` (gate `volume`), else gate `risk_floor`; `mode="volume"`. Byte for
   byte the Round 10 predicate (C01: an undeclared record keeps Round 10 whatever the setting).
3. Mode `signal`: evaluate the six signals; forward when any fired; gate `allowlist` when only the allowlist fired, else `signal`
   when forwarded, else `no_signal`.

**`RawEvent.role_declared: bool = False`** (`models.py`, directly after `index_role`): true only when the connector resolved the
event's feed from a stored entry with an explicit role. Pull: `ElasticConnector._tag_events` sets `ev.role_declared = "role" in
f.model_fields_set` next to `ev.index_role = ...` (`connectors/elastic.py:731-732`; un-fed and `_role_for_index` paths stay False).
Push: `ingest.py` sets it next to `push_role` from the same rule as 4.2. Default False keeps every connector and fixture that does
not declare on Round 10 routing.

Signals (each sentence is code-built over config and numbers; never a rule value, entity value, address, field name or any other
log-derived text, #9):

| Signal | Fired when | States and sentences (`{x}` numbers formatted like `forwarding._score_text`) |
|---|---|---|
| `allowlist` | `"*"` on the allowlist or any `cluster.rule_values` on it | fired "a rule is on the auto-forward allowlist"; not_fired "no rule is on the auto-forward allowlist" |
| `rule` | `mitre_rule_signal` and a member's `ev.rule` names an enabled catalog rule with a non-empty `mitre`, or one of the five bundled ModSec detection sub-rules (`MODSEC_DETECTION_RULES`, the names of `config._MODSEC_SUBRULES`, exported beside it) | fired "{n} event(s) matched a detection rule mapped to ATT&CK techniques" or "... a bundled ModSecurity detection rule"; not_fired "no event matched a detection rule mapped to ATT&CK techniques"; off "the detection rule signal is off" |
| `severity` | a member's `band_for_severity(ev.severity, severity_scale_for_source(prefs.source_by_id(ev.source_id or cluster.source_id)))` is in `{critical, high}` (`high`) or `{critical}` (`critical`) | fired "an event is {band} on its source's severity scale"; not_fired "the highest event severity is {band}"; off "the severity signal is off" |
| `reputation` | reading `read` and `over >= 1` (an address's cached score >= `threat_context.ioc_malicious_threshold`, 50) | fired "{over} of {addresses} public addresses in these events have a cached reputation of {t} or more"; not_fired "none of the {addresses} public addresses in these events has a cached reputation of {t} or more ({cached} cached)"; no address `not_applicable` "these events hold no public address"; `enrichment_off` `off` "enrichment is off"; `unavailable` "the reputation cache could not be read"; `limit` `not_read` "the reputation cache was not read for this cluster in this poll (read limit)"; not read "the reputation cache was not read here" |
| `anomaly` | reading warm, `modified_z > threshold` (3.5) and `value >= median + max(3, 0.25 * median)` (C30); a drop never fires | fired "the event count is unusual for this hour of the week (modified z {z}, over {t})", or "... (far above the usual count)" when z is infinite; not_fired "the event count is within the baseline for this hour of the week"; learning "the baseline for this hour of the week is still learning ({n} of {target} observations)"; `learning_off` `unavailable` "baseline learning is off"; `unavailable` "the baseline could not be read"; not read "the baseline was not read here" |
| `asset` | `_asset_criticality(entity_value, prefs) >= asset_criticality_min` (context present) AND `routing_score >= floor` AND a sign beyond volume (a member at medium or above on its source's scale, or 3 or more distinct rules) AND not cooling down (C07) | fired "the entity is a critical asset ({crit}), busy (routing score {s}, floor {f}) and shows {sign}"; not_fired variants "... but shows no sign beyond volume", "... but its routing score {s} is below the floor {f}", "... but it went to an investigation on this signal in the last {h} hours"; "the entity's asset criticality {crit} is below {min}"; not_applicable "the entity has no asset criticality" (`{sign}` is "an event at medium or above" or "{k} distinct rules") |

**Why these signals.** All cost nothing at gate time and call no external service: allowlist, rule, severity and asset are pure; the
anomaly is an in-memory read; the reputation reads the suite's own cache. The rule signal counts only rules an operator mapped to
ATT&CK (a statement that the rule is a detection) and the bundled ModSec detections, never the `event.module` classifiers that match
every event. Excluded: a fresh enrichment call (external, paid quota), related cases (a store query per cluster), `event.kind: alert`
records (an operator declares those with an Alerts feed; SRC's test suggests the role).

**Asset cooldown.** `EventRoutingContext.asset_cooldown(signature) -> bool`: true when this process forwarded this signature on the
asset signal (alone or first) within `asset_cooldown_hours`; an in-process map of at most 10,000 signatures (oldest dropped), a
restart forgets (known limitation). Another signal firing ignores the cooldown.

**`EventRoutingContext`** (async, built in `state.py`, attached as `InvestigationPipeline.routing_signals`; None: no readings, no
share, no cooldown):

```python
@dataclass
class EventRoutingContext:
    baseline: Callable[[], Awaitable[Any | None]] | None   # the realtime engine; None when learning is off
    cache: Any | None                                     # state.cache
    budget_gate: Callable[[], Any | None] | None          # state.budget_gate
    audit: Any | None
    reads_per_tick: int = 2000
    async def readings(self, cluster, prefs) -> SignalReadings
    def share_tracker(self, prefs) -> EventsShareTracker
    def asset_cooldown(self, signature: str) -> bool
    def note_asset_forward(self, signature: str) -> None
    def new_tick(self) -> None          # resets the cache read allowance
```

`readings` reads the anomaly for a non-empty `cluster.signature` (bucket `engine.bucket_for_time(now_utc())`, value
`float(cluster.count)`, `median = engine.percentiles(...)[0]`, never folding) and the reputation over the entity (when a public IP)
plus up to 20 distinct public addresses from the members' `source.ip`, `destination.ip` and `related.ip` (ECS paths through
`dotted_get`, each checked with `ipaddress` and `tools.enrich._is_public_ip`; the values are cache keys only, never printed or
stored), one `await cache.get_json("enrich:" + ip)` each (prefix pinned by a round-trip test through `EnrichTool.enrich_ip`).
`prefs.enrichment.enabled` false gives `enrichment_off`; when the tick's allowance is spent the reading is `limit`. Every read is
wrapped: an exception gives `unavailable`, never raises. Pure signals short-circuit the reads (a cluster already forwarded by the
allowlist, rule or severity reads nothing).

**`simulate_routing`** (C23, pure, for SRC's later C19 and C20): `simulate_routing(events: list[RawEvent], prefs) -> RoutingPreview`
runs `engine.correlation.correlate`, then `route_decision` with `readings=None`:

```python
@dataclass(frozen=True)
class RoutingPreview:
    mode: str; clusters: int; alert_clusters: int; event_clusters: int; undeclared_clusters: int
    forwarded: int; forwarded_by_signal: dict[str, int]; held: int; not_read: tuple[str, ...]   # ("reputation", "anomaly")
```

**Events share** (pure plus a tracker):

```python
@dataclass(frozen=True)
class EventsShareState:
    share: float; applies: bool; reached: bool; window: Literal["daily", "monthly"] | None
    limit_usd: float | None; spent_usd: float | None; monthly_limit_usd: float | None
    reason: Literal["off", "share_off", "no_ceiling", "warn_mode", "applies"]
def events_share_state(*, budget, day_spent: float | None, month_spent: float | None) -> EventsShareState
```

`applies` = budget enabled, `events_share < 1.0`, and a positive `daily_usd` or `monthly_usd` (`reason` names which of these failed;
`warn_mode` is `applies` with `on_exceed="warn"`, stated in the copy). `reached` = applies and (`day_spent >= share * daily_usd`,
window `daily`) or (`month_spent >= share * monthly_usd`, window `monthly`); daily wins when both. `EventsShareTracker.state()`
calls `budget_gate.status()` once and caches it until `invalidate()`; a failed ledger read already reads $0 inside `status()`, and
the tracker treats an exception from `status()` itself as `None` spend; `None` never reaches (fail open, as `BudgetGate`; C31). No
estimate is added: a run that starts below the line finishes. `note_reached(state)` writes the audit row (4.7) once per UTC day per
process.

**Who the share applies to.** `share_subject(existing_case, cluster)`: the merged origin (below) is `event`. Never `alert`, `mixed` or
`None`, never a person's Investigate or Reinvestigate. The bulk `case_reinvestigate` job applies it to cases that are event activity
(4.14). The drain applies it to stored `origin_role == "event"`.

**Origin role.** `cluster_origin_role(cluster)`: `None` when not `role_declared(cluster)` (unless every member is alerts-role);
`alert` when every member is alerts-role; `event` when none is; else `mixed`. `merge_origin_role(existing, cluster)`: no case, the
cluster's; equal, unchanged; a case with `None` stays `None` except the legacy inference (C37): an open case with no verdict and no
decider whose incoming cluster is `event` takes `event`, with history `{"ts", "event": "origin_inferred", "origin_role": "event"}`;
different known roles: `mixed`.

**Event activity** (`is_event_activity(case)`): status in `OPEN_CASE_STATUSES`, `origin_role == "event"`, `verdict is None`,
`decision_by is None`, `assignee.strip() == ""`, and `awaiting_reason` non-empty and not starting with `deferred:` (C02: a cluster a
signal sent but the share or the cap deferred stays in Active). `event_activity_span(case) -> (entered_at, left_at, left_by)`:
`entered_at` is the newest `{"event": "event_activity", "state": "entered"}` history entry (written by EVR code when a case first
becomes event activity, at registration or attach); `left_at` is the earliest later mark among an `event_activity` `left` entry
(written when a routing reason change takes it out), an `assigned` or `analyst_action` entry, a `decision` entry, a `status_history`
transition and `acknowledged_at`; `left_by` is `routing`, `person`, `run`, or `close` (an `analyst_action` whose action closes it, or
a terminal transition). `closed_as_event_activity(case) = left_by == "close"`. Both pure, read by 4.11.

**Reasons** (stored `awaiting_reason`, machine text, never shown raw) and summaries (C33):

```python
NO_SIGNAL_REASON = "no routing signal: event clusters go to an investigation on a signal, not on volume"
EVENTS_SHARE_REASON_DAILY = "deferred: event investigations reached their share of the daily AI budget"
EVENTS_SHARE_REASON_MONTHLY = "deferred: event investigations reached their share of the 30-day AI budget"
def same_reason_band(old: str, new: str) -> bool
def candidate_summary(reason: str) -> str
```

`same_reason_band`: both match `^available-signal routing score (\d+(?:\.\d+)?) is below the auto-investigate floor
(\d+(?:\.\d+)?)$` with the same floor and `int(old // 10) == int(new // 10)`; otherwise `old == new`. `candidate_summary`:
`NO_SIGNAL_REASON` gives "Event activity: no signal sent these events to an investigation."; a share reason gives "Waiting for
budget room: investigations of event clusters stopped at their share of the AI budget."; every other reason keeps "Candidate
awaiting analysis: {reason}." (pinned by `test_round13_polish_fixb.py`). An attach that changes the reason rewrites the summary only
when the stored one is a candidate summary (starts "Candidate awaiting analysis:", "Event activity:" or "Waiting for budget room:").

**Routing record** (C08): `routing_record(decision, *, now_ms) -> CaseRouting` (4.9) with `signals` reduced to
`{signal, state, value, threshold}` and every number a float.

### 4.4 Ingest, attach, the drain and the pipeline

**`ingest.handle_clusters`** (gate region `ingest.py:432-520`), after gates 1 to 5 (unchanged, same order); `ctx.new_tick()` once
per call:

1. `routing_score` as today. `decision = route_decision(cluster, prefs, routing_score=..., readings=None, asset_cooldown=...)`; in
   signal mode for a declared cluster not yet forwarded, `readings = await ctx.readings(cluster, prefs)` and decide again.
2. `eligible = gates_1_to_5 and decision.forward`.
3. When eligible and `share_subject(existing, cluster)` and the tracker is reached: `share_blocked = True`, not forwarded, no cap slot,
   `stats["deferred_events_share"] += 1`, `note_reached` once.
4. Cap claim as today; `capped = eligible and not share_blocked and not forwarded` (C29). After an event-born forwarded run,
   `tracker.invalidate()`; a forward whose first fired signal is `asset` calls `ctx.note_asset_forward(signature)`.
5. Reason order: `capped` (today's text), `share_blocked` (the window's share reason), background scan off, severity floor,
   auto-correlate off, then `decision.mode == "volume"` (today's routing text) or `NO_SIGNAL_REASON`.
6. A forwarded events-role cluster (gate not `alert`) writes one `routing.forwarded` audit row (4.7) before the run, and the run is
   called with `routing=routing_record(decision)` (a new keyword threaded through `investigate_cluster` to `_assemble_case`).
7. Existing candidate path: `attach_cluster(..., awaiting_reason=new_reason if not same_reason_band(old, new) else None,
   routing=record if the gate or fired set changed or the stored record is older than 24 h else None)`.

New stats keys: `deferred_events_share`, `forwarded_on_signal`, `no_signal`, `undeclared_volume`, plus the routing counter delta
(4.8). The POLL audit summary appends ` deferred_events_share=<n>` when non-zero and ` window_truncated=1` when 4.6 flags it.

**`attach_cluster` / `_attach_cluster_to`** (`ingest.py:247-326`):
- Members through `engine/case_members.merge_members` (below); `origin_role = merge_origin_role(...)`; `routing` replaced when given.
- History (C16): one `attach` entry per UTC hour: when the newest `attach` entry's `ts[:13]` equals now's, update it in place
  (`added_events += n`, `ts = now`, `attaches += 1`, `first_ts` kept), else append `{"ts", "first_ts", "event": "attach",
  "added_events", "attaches": 1}`. Beyond `CASE_ATTACH_HOURS_MAX` attach entries, the oldest fold into one entry `{"event": "attach",
  "rollup": true, "first_ts", "ts", "added_events", "attaches"}` kept at the oldest's place; other entries are never touched.
- Event activity marks: entering (no `entered` entry newer than the last `left`) appends `{"ts", "event": "event_activity",
  "state": "entered"}`; a reason change that ends it (a share or cap reason) appends `"state": "left", "reason": "signal"`.
- Summary refresh per `candidate_summary` when the reason changes.
- Save rule: nothing new and the reason band, routing record and origin unchanged: no save (today). An event activity case that
  gained members goes through the attach buffer instead of saving now (C05).

**Attach buffer** (`engine/case_members.EventAttachBuffer`, one per pipeline as `pipeline.event_attach_buffer`): pending incoming
entries per case id (keys, ids, times; the newest 1,000 kept, all counted), at most 100,000 pending entries in all (over it, the
largest case flushes first). An attach to an event activity case adds to the buffer and saves (merging every pending entry under
the case lock) only when `attach_save_seconds` passed since its last save, or the reason band, routing record or origin changed, or
`member_count` reaches twice the last saved value, or the case stops being event activity. `flush_all()` on shutdown (`state.py`
shutdown hook) takes each case lock and saves. A crash loses only pending references, which the case's `member_count` then misses
(known limitation). Alert-born and Active cases never buffer.

**`engine/case_members.py`** (new, pure apart from the buffer):

```python
@dataclass(frozen=True)
class MemberMerge:
    ids: list[str]; keys: list[str]; millis: list[int]; count: int; floor_millis: int; added: int
def merge_members(existing: Case | None, cluster: Cluster, *, cap: int = CASE_MEMBER_KEYS_MAX) -> MemberMerge
def case_member_count(case) -> int   # max(case.member_count, len(member_event_keys or member_event_ids))
```

Incoming entries pair each key with its id and event time from `cluster.member_events` (time 0 when unknown). An incoming key is new
when it is not retained (legacy cases without keys: compare by id) and not (`floor_millis > 0` and `0 < ts <= floor_millis`).
Merged lists are `prior + new` (insertion order); when over `cap`, the first entries are evicted from all three lists together and
`floor_millis = max(previous floor, max(time of the evicted entries))` (C41: the newest EVICTED time, so a late event newer than
every evicted one still attaches). `count` = `case_member_count(existing)` (0 without a case) + `added`. Legacy cases without
`member_event_millis` read time 0 for retained entries; their first eviction sets the floor from the incoming entries' times as
before (stated in the Explain).

**Pipeline builders** (`pipeline.py` candidate, assemble, fail-to-human, analyst policy close): `merge_members(existing, cluster)`,
`member_count`, `member_floor_millis`, `member_event_millis`, `origin_role=merge_origin_role(...)`; the candidate path also sets
`routing`, the event activity `entered` entry, `candidate_summary(reason)`, and adds `tool_input={"routing": record}` to its POLL
row; `_assemble_case` sets `routing` from the new keyword (None keeps the stored record; a forced run records nothing new).

**Drain** (`engine/poller_manager.py:_drain_deferred`, C21, C22): `tracker = ctx.share_tracker(prefs)` per drain (None: no share).
- Pass 1, unchanged order (oldest first, keyset pages): `list_deferred_candidates(..., exclude_origin="event")`, so event-born
  candidates never take an alert's place or a source read in this pass.
- Pass 2, only while allowance remains and the share is not reached: one page of `list_event_deferred_candidates(older_than=...,
  decided_after_ms=now - 24 h, limit=min(DRAIN_PAGE_MAX, max(50, 2 * left)))`, sorted `routing.rank` desc, then
  `routing.decided_at_ms` desc, then `case_id`; re-check `tracker.state()` after each run (`invalidate()`). Skips counted in
  `last_drain_skipped_events_share: int`. A share-deferred event candidate older than 24 h is not drained automatically (the
  Console says "The budget stopped this more than a day ago. Investigate to run it."); a later tick where its signal fires again
  re-arms it (step 7 above).
- Store push-down next to `list_deferred_candidates` in `stores/base.py`, `stores/cases.py` and `stores/sql/repositories.py`:
  `exclude_origin` (ES `must_not` `{"term": {"origin_role.keyword": "event"}}` plus the bare field; SQL `COALESCE(doc->>'origin_role',
  '') <> 'event'`); `list_event_deferred_candidates` (ES filter `origin_role` `event`, the `deferred:` prefix, `routing.decided_at_ms
  >= x`, sort as above with `missing: _last`; SQL the same through JSON accessors, SQLite and PostgreSQL). A third-party store
  without them reads the old single query and filters in Python.

**Batch funnel re-entry** (`state.py:2528-2545`, opt in): a confirmed detection whose candidate is event-born while the share is
reached is registered with the share reason and not investigated. The funnel's own batched router calls are outside the share
(known limitation).

**Wiring** (`state.py`): directly after the real pipeline is built in `_wire()` (`state.py:1752`),
`self._real_pipeline.routing_signals = EventRoutingContext(baseline=self._routing_baseline, cache=self.cache, budget_gate=lambda:
self.budget_gate, audit=self._real_audit)` where `_routing_baseline` returns `await self._ensure_realtime_baseline()` when
`_baseline_learning_on()`, else None. `InvestigationPipeline.__init__` gains `self.routing_signals = None` and
`self.event_attach_buffer = EventAttachBuffer(...)`. The Demo pipeline gets `DemoRoutingContext` (section 6).

### 4.5 Explainer (`backend/app/engine/forwarding.py`)

`GATES = ("ignored", "suppressed", "background_scan", "severity_floor", "auto_correlate", "no_signal", "risk_floor",
"events_share", "forwarded")`. `explain_forwarding(cluster, prefs, *, readings=None, share=None, existing_origin=None,
asset_cooldown=None)`; every current caller keeps working. Gate 6 calls `route_decision`; `events_share` applies when forwarded,
`share.reached` and `share_subject` holds with `existing_origin` in place of the case. Mapping (C32):

| `RouteDecision.gate` | Explainer gate | `forwarded_by` |
|---|---|---|
| `alert`, `allowlist`, `signal`, `volume` | `forwarded` (or `events_share` when the share holds it) | the decision gate |
| `no_signal` | `no_signal` | null |
| `risk_floor` | `risk_floor` | null |

`ForwardingExplanation.to_dict()` gains `routing_mode` (the decision's), `role_declared`, `forwarded_by`, `signals: list[{signal,
state, sentence, value, threshold}]`, `origin_role` (the cluster's), `events_share: {share, applies, reached, reason, window,
limit_usd, spent_usd, monthly_limit_usd} | None`. `routing_gate_applied` keeps its Round 16 meaning in volume mode and is false in
signal mode (the asset row carries the numbers).

Sentences: `no_signal`: "Registered as a candidate: event clusters go to an investigation on a signal, and none fired: " + the six
sentences joined with ", " and " and " + "."; `events_share` (daily): "Registered as a deferred candidate: the day's AI spend reached
{p}% of the daily budget, so investigations of event clusters wait until there is room."; (monthly) the same with "the 30-day
budget"; `forwarded` in signal mode: "Auto-investigated: background scan is on, the cluster is above its severity_floor,
Auto-Correlate is on, and a signal fired: " + fired sentences + "."; an undeclared cluster adds the note "Its feed does not declare
a role, so it is routed on the routing score as before version 0.2.1."; volume mode and the other gates: today's sentences.

**Route `GET /api/cases/{case_id}/forwarding`** (cases:read, unchanged 404): readings from the pipeline's routing context (Demo: the
Demo context), the share from the tracker, `existing_origin=case.origin_role`, the cooldown; adds `recorded`: `case.routing` as
`{mode, gate, fired, signals, rank, decided_at}` (ISO from `decided_at_ms`) or null for a case without one. `reached` is returned to
every caller (the stored reason already tells a cases:read reader); the amounts are null without `cost:view` (C24). The `unknown`
answer adds `routing_mode`, `signals: []`, `events_share: null` and still carries `recorded`. Chat's `explain_decision` passes no
readings (honest `not_read` states).

### 4.6 Poller and the volume path (`backend/app/engine/poller.py`)

- Truncation: after the window read, `window_truncated = getattr(self._source, "last_poll_window_truncated", None)` (SRC sets it,
  `sources/SPEC.md` S1); when None, `True` if any feed's window events (grouped by `feed_id`) number at least `_MAX_FRONTIER_PAGES *
  prefs.poll_batch_size`. `stats["window_truncated"]` and `stats["window_events"]` land in `record_tick` and the POLL summary; SRC's
  `/api/sources/health` finding `window_truncated` reads it (named in `sources/SPEC.md` 4.11).
- `stats["stage_ms"] = {"read", "correlate", "handle", "noise", "baseline"}` (`time.perf_counter`), for the volume test and logs.
- Noise delta (4.8) gains the role split and the routing counters.

### 4.7 Audit

New actions in `backend/app/audit/event_categories.json` `actions` (category `agent`), mirrored in
`webui/src/soc/components/audit/events.ts`, directly after `case.review_request_failed` (the last pipeline-side entry; EVT inserts
after `case.events_viewed` and TRIAL beside its `runbook.*` entries, so the hunks stay apart); the `$comment` sentence is left to
INT (as EVT-C28):

- `routing.events_share_reached`, label "Event investigations stopped at their budget share": `action_type="decision"`,
  `actor="pipeline"`, `actor_type="system"`, `outcome="success"`, `surface="automated_scan"`, `tool_input={"share": 0.6, "window":
  "daily", "utc_day": "2026-12-12"}` (no amounts, C24), `result_summary="the day's AI spend reached 60% of the daily budget;
  event clusters wait as deferred candidates"` (C09). Once per UTC day per process.
- `routing.forwarded`, label "Event cluster sent to an investigation": `action_type="poll"`, `actor="poller"`, `actor_type="system"`,
  `case_id` (when known), `tool_input={"routing": record}` (numbers and fixed words, #9), `result_summary="event cluster forwarded on
  a signal: severity"` (the fired names) or "... on the routing score". Written before the run (audit first).

The candidate POLL row gains `tool_input={"routing": record}`. Settings writes stay audited by `settings.updated`. Reads add no rows.

### 4.8 Noise counters (`backend/app/stores/noise_counters.py`, `backend/app/engine/noise_counters.py`)

Delta (poller `poller.py:750-779`, push `ingest.py:886-920`) adds `events_ingested: {band: int}` (members with `index_role !=
"alerts"` and `role_declared`), `events_clustered: {band: int}` (clusters with origin `event`) and `routing: {by_signal: {signal: n},
no_signal, deferred_share, deferred_cap, undeclared_volume}` (one count per NEW routing record, never per re-evaluation: a forward
counts under its highest-rank signal). Stored per hour: the pooled bucket gains the three maps, written SPARSE (zero bands and zero
counters omitted, C28); per source `events_ingested_total: int` (the shape SRC reads, `sources/SPEC.md` 4.11; R-EVR-3). Pooled
`ingested` and `clustered` stay byte-identical. A writer writes `events_ingested` (possibly `{}`) for every hour it touches, so
presence marks a split hour. Size: at most 210 B per pooled hour for the two band maps and 160 B for `routing` (measured worst case,
seven-digit counts in every key; typical 90 B and 60 B) and 35 B per source-hour; at 2,160 hours and 5 sources the document grows by
at most 1.18 MB (typical 0.70 MB), tested.

`clear_source(source_id)` (C26, SRC's R-EVR-1): removes that source's `by_source` sub-blocks from every hour through `kv_mutate`;
pooled totals stay (they were real ingest); tested.

`read_window` adds `events_ingested`, `events_clustered`, `routing` (summed), `role_split: {"from": iso | None, "complete": bool}`
and per source `events_ingested_total`. `build_noise_reduction` adds:
- `role_split: {available, complete, from, events_ingested, other_ingested, events_clustered}` (over split hours only).
- `alert_reduction: {basis, records, cases, rate, from}` (C12): basis `alert_feeds` when the split is available and the window's
  split hours hold event-feed records: records = pooled ingested minus `events_ingested`, cases = cases created in those hours with
  `origin_role` not `event` (the route passes `origin_counts` from `aggregate_cases(group_by=("origin_role",))`); else basis
  `all_records`, today's computation. The headline keeps the name "Alert reduction".
- `event_lane: {records, clusters, event_activity_open, forwarded_on_signal, held}` (null without a split).
- The first stage label becomes "Records ingested". `routes_metrics` passes the new keys and adds `routing_by_day` (the routing
  counters per UTC day of the window) for the Event routing panel.

### 4.9 Models (`backend/app/models.py`)

`Case`, directly after `member_event_keys` (line 2053), coordinated with EVT's insert near `CaseEventsPage` (separate hunks):

```python
    # Round 19 (EVR, D14, D16): the roles of the member events since creation (None: created before 0.2.1 or members from a feed
    # with no declared role; reads "unknown"); every distinct member event attached (the lists keep the newest
    # CASE_MEMBER_KEYS_MAX); each retained member's event time (parallel to the keys, 0 when unknown); the newest EVICTED
    # event time (0: nothing evicted); the routing decision as recorded. Reporting and routing only, never read by decide() (#3).
    origin_role: Literal["alert", "event", "mixed"] | None = None
    member_count: int = 0
    member_event_millis: list[int] = Field(default_factory=list)
    member_floor_millis: int = 0
    routing: CaseRouting | None = None
```

`CaseRouting` (directly before `Case`): `mode: str`, `gate: str`, `forwarded_by: str | None = None`, `fired: list[str] = []`,
`rank: int = 0`, `role_declared: bool = True`, `decided_at_ms: int = 0`, `signals: list[dict[str, Any]] = []` (at most six;
`value` and `threshold` always floats so the dynamic mapping is float from the first document). `@model_validator(mode="after")
_member_count_covers_lists`: `member_count = max(member_count, len(keys or ids))`; `member_event_millis` longer than the keys is
cut. Elasticsearch maps the new fields dynamically (keyword-friendly text, long, float); none is date-like; no template change. SQL
keeps them in the JSON document. `RawEvent.role_declared` (4.3). `CaseEventsPage.member_total: int = 0` after `expected`.

### 4.10 Case list (`GET /api/cases`, `routes.py:7436`, `cases:read`)

New query parameters (additive):
- `activity`: `only` | `exclude` (case-folded). Any other value: 400 `unknown activity '<v>'; expected one of ['exclude', 'only']`;
  with `review`: 400 `activity and review are mutually exclusive; send one`.
- `compact`: bool (422 for a non-boolean). True removes `member_event_ids`, `member_event_keys` and `member_event_millis` from every
  row and adds `compact_applied: true` (D16: the full model stays the default this release).
- `sort_field=member_count` joins the allowed sorts (ES `member_count` with `missing: _last`, SQL JSON integer, scan path
  `_queue_sort_key`).

Every row carries `origin_role`, `member_count`, `member_floor_millis`, `routing`. A request with `activity` or `compact` takes the
JSON path; `activity` also echoes `activity_applied` and `events_routing: {"mode", "changed_on_upgrade"}`.

Push-down: `CaseRepository.list` and `list_window` gain `activity: str | None = None` (base, ES, SQL). Elasticsearch clause
(fake-compatible; the fake supports `prefix` on the keyword, `stores/cases.py:260`):

```python
EVENT_ACTIVITY = {"bool": {"filter": [{"terms": {"status": list(OPEN_CASE_STATUSES)}},
    {"bool": {"should": [{"term": {"origin_role.keyword": "event"}}, {"term": {"origin_role": "event"}}], "minimum_should_match": 1}},
    {"exists": {"field": "awaiting_reason"}}],
  "must_not": [{"exists": {"field": "verdict"}}, {"exists": {"field": "decision_by"}},
    {"prefix": {"awaiting_reason.keyword": "deferred:"}}, {"term": {"awaiting_reason.keyword": ""}},
    {"bool": {"filter": [{"exists": {"field": "assignee"}}],
              "must_not": [{"bool": {"should": [{"term": {"assignee.keyword": ""}}, {"term": {"assignee": ""}}], "minimum_should_match": 1}}]}}]}}
```

`only` adds it to `filter`, `exclude` to `must_not`. SQL: `doc->>'origin_role' = 'event'`, `doc->>'verdict' IS NULL`, `doc->>'decision_by'
IS NULL`, `COALESCE(doc->>'assignee', '') = ''`, `COALESCE(doc->>'awaiting_reason', '') <> ''`, `doc->>'awaiting_reason' NOT LIKE
'deferred:%'`, status open. A third-party store whose signature lacks `activity` takes the queue scan, which adds `origin_role` and
`awaiting_reason` to `CASE_QUEUE_SCAN_FIELDS` and `is_event_activity` to `_queue_page_matches`.

### 4.11 SLA, aging, attention, posture and outcomes

- **Excluded** (each result gains `event_activity_excluded: int`): `metrics.aging`, `metrics.sla_metrics` (and its explain samples),
  `shift_report._is_attention` and `sla_aging`: open cases where `is_event_activity`, and terminal cases where
  `closed_as_event_activity`. A case without `origin_role` is never excluded, so legacy outputs stay byte-identical.
- **Per case** (C11): `sla_reading.case_sla_reading` returns None for those cases and the triage read adds `sla_not_tracked:
  "event_activity"`; a case that left event activity starts both clocks at `left_at` (`_CaseTimings` gains `sla_start`, read by
  `sla_case_reading` in place of `created`), so it never joins Active already breached.
- **Posture** (C12): `api/metrics_shared.fetch_case_page` reads `store.list(limit=..., activity="exclude")` (a store without the
  parameter: today's read); MTTA, MTTR and dwell skip `closed_as_event_activity` cases.
- **Outcomes** (C13): `analyst_outcomes._confirmation` returns no label for `closed_as_event_activity`, so the tuner, Agent
  effectiveness, the review comparison, trial statistics and diagnostics never learn from event activity cleared in bulk. Team
  activity keeps counting those closes as closes (people did the work); the Help Center says so. Amended by the integration
  review (BE-SEAM-2): only a false-positive label is dropped. A true positive a person found in event activity (an explicit
  classification or graded feedback) stays ground truth, since clearing never produces one and the tuner's true-positive guard
  needs it. The exact aggregate's analyst projection carries `origin_role`, `status_history` and `acknowledged_at`, so chat
  and the dashboards apply the same rule (BE-SEAM-3).
- **Aggregates** (R-EVR-2, C12): `engine/case_aggregate.py` gains the group `origin_role` (absent reads `unknown`), the filter
  `origin_role`, and the metric `event_activity_open`; chat `case_stats` offers the `origin` group.

### 4.12 Budget status (`GET /api/budget/status`, `models:read`)

`BudgetGate.status()` adds `events_share: {share, applies, reason, reached, window, limit_usd, monthly_limit_usd, reached_at}`;
`reached_at` is the newest `routing.events_share_reached` audit row of the UTC day (one bounded audit read, cached 60 s). `reached`
follows the forwarding route's rule (returned to every caller); the amounts are null without `cost:view` (the route's withholding
loop).

### 4.13 Case events and member counts (C15)

`GET /api/cases/{id}/events`: `member_total = case_member_count(case)`; `expected` stays the retained count. `case_member_count` is
adopted by `runbook_match.case_event_count` (TRIAL request), `threshold_tuner._observed_count`, `routes_triage.py:1419`, chat
`cases.py:878` and `:1169`, and `case_cluster.py:349-351`; each tested with 1,500 members of which 1,000 are retained.

### 4.14 Event activity actions (`backend/app/api/routes_event_activity.py`, new feature router)

- `GET /api/events-routing` (`cases:read`): `{mode, changed_on_upgrade, undeclared: [{source_id, name, implicit}], counts:
  {event_activity_open}}`; source names need `sources:read`, else ids only. Read by the Settings group, the Event activity intro and
  SRC's Sources page.
- `POST /api/cases/{case_id}/event-activity/suppression` (`cases:write`): for an event activity case with exactly one rule, drafts a
  pending suppression proposal through `draft_suppression_proposal(case, ..., event_activity=True)` (the verdict requirement waived
  only for this flag; every other guard kept: single rule, literal prevalent field and value, allow and deny lists). Audit first:
  `action_type=PROPOSAL`, `actor` the person, "drafted suppression proposal {id} from event activity". `409
  event_activity_required`, `422 suppression_not_derivable` ("No safe field and value covers most of these events."). Approval stays
  in Approvals (`proposals:approve`).
- `POST /api/cases/{case_id}/event-activity/allowlist` (`settings:manage`): adds the case's single rule to
  `auto_forward_allowlist` through the settings write path (audited `settings.updated` before visible); `409
  single_rule_required`; idempotent.
- Bulk Reinvestigate (C14): `engine/jobs.py:_case_reinvestigate`, before the audit row: an event activity case while the share is
  reached fails its item with "The day's AI spend reached the share of the budget for event clusters, so this one was not
  investigated." The Console limits the Event activity scope's bulk Reinvestigate to 25.

### 4.15 Realtime (`backend/app/realtime.py`)

`publish_case_changed` adds `"activity": true` when `is_event_activity(case)` (lazy import, inside the existing try; ids and enums
only, #7 and #9). Nothing else changes.

## 5. Console design

Every new figure has an Explain (`@/design-system/explain`). All server sentences render as text nodes (#9). No new runtime
dependency. Nothing new reaches the entry chunk: `router.tsx` is NOT edited (C27); the scope opens through an in-memory NavOpts key
`queueScope` (type-only in `nav-types.ts`, like TRIAL's), read by the lazy Case Manager; a reload opens Active (known limitation).
Times use UIF's `@/lib/time` in the viewer's zone with the zone printed (D24).

### 5.1 Shared helpers (`webui/src/lib/case-members.ts`, `webui/src/lib/api-events-routing.ts`, new)

`caseMemberCount(c)`; `caseMembersRetained(c)`; `memberRetentionText(retained, total)` = `The case keeps its newest ${fmt(retained)}
of ${fmt(total)} events.` (null when total <= retained); `isEventActivity(c)` mirrors 4.3. Adopted by `casedetail/SignalProfile.tsx`
and `lib/explain/risk.ts`; UIX adopts them in `Cases.tsx` and `Investigate.tsx`. `getEventsRouting()`,
`draftEventActivitySuppression(id)`, `allowlistEventActivityRule(id)`.

### 5.2 Case Manager, Event activity scope (`CaseManager.tsx` scope, row and live handling; `casedetail/queue.ts`)

- One name everywhere: "Event activity" (C36). `QueueScope` adds `'events'`. `queueQuery`: active `activity=exclude`; events
  `activity=only` with default sort `member_desc` ("Most events", `sort_field=member_count`), Latest offered; every query adds
  `compact=true`. `caseInScope` and `queueMembership` apply `isEventActivity`. The empty-pane critical count adds `activity:
  'exclude'`. The detail reads member data from `getCase`, never from a compact row (test).
- Scope control: Active, Mine, **Event activity**, Review, All. Offered when its count is above zero or the scope is open (count:
  `listCases({status_group: 'active', activity: 'only', limit: 1, compact: 'true'})` on mount and resync). From a 28rem queue the
  segment reads "Event activity" with a badge (`text-2xs`, up to 99 then "99+"); below 28rem it shows the `CircleDashed` glyph and
  the badge, with the accessible name and tooltip "Event activity, {n} not investigated" (below 360 px the badge moves into the
  sr-only text). Verified by the Playwright check (7.3).
- Heading "Event activity"; scope line `{n} event clusters · {loaded} loaded` with an Explain: "Open cases built from event records
  that no signal sent to an investigation and that nobody has picked up. They are not in Active, the SLA or backlog figures. The
  server counts every case, not one page." In volume mode: "... whose routing score is below the floor ...".
- Intro Callout (`introId="event-activity-scope"`, dismissible per person): signal mode "Correlated event clusters that no signal sent
  to an investigation. Nothing here has an AI verdict, and none of it counts toward Active or the SLA. Open one to read its events,
  tune it, start an investigation or close it."; volume mode "Correlated event clusters whose routing score is below the floor of
  {floor}. ..." (same tail). With `changed_on_upgrade`: "Since version 0.2.1 event clusters go to an investigation on a signal, not
  on volume." and, for `settings:manage`, "Event routing settings" (`#/settings?s=advanced&a=advanced-event-routing`).
- Rows: event activity reads "Event activity" (glyph `CircleDashed`) then ` · {n} events`; in Active a share-deferred event cluster
  reads "Waiting for budget room", a cap-deferred one "Waiting for a free slot"; accessible names add the same words.
- Live (C05, C19): a `case.changed` frame with `activity: true` for an id not loaded is ignored in Active, Mine and Review; in Event
  activity it counts toward "N new cases · Show"; `flushLive` fetches only ids in the loaded rows (others recount only). In Event
  activity a changed loaded row updates in place without moving; order refreshes on Show, Refresh or a sort change.
- Empty: "No event activity"; "Event clusters that no signal sent to an investigation show here. None are waiting."
- Bulk: close, assign and set status as today; Reinvestigate above 25 selected is disabled with "Investigate up to 25 event clusters
  at a time." and the confirm dialog shows the count and the share line (5.5 words).
- Dark theme: tokens only; keyboard: the segmented control's arrow keys; no new shortcut.

### 5.3 Case detail

- `AwaitingReason.tsx` `awaitingWords`, exact matches first: `NO_SIGNAL_REASON` "No signal sent these events to an investigation.
  Event clusters are investigated on a signal (an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a
  known bad address in the reputation cache, a baseline anomaly, or a critical asset with a sign beyond volume), not on volume.";
  daily share "Waiting for budget room. The day's AI spend reached the share of the budget kept for event clusters, so this starts
  when there is room again (after {05:30 IST} ({00:00 UTC}) or when the budget is raised)."; monthly share "... reached the share of
  the 30-day budget ..., so this starts when the 30-day spend falls below the share or the budget is raised."; a share reason with a
  `routing.decided_at_ms` older than 24 h "The budget stopped this more than a day ago. Investigate to run it."; the `deferred:` cap
  mapping stays for the cap text only.
- `GATE_WORDS` adds `no_signal` "No signal fired, so these events did not go to an investigation." and `events_share` "The day's AI
  spend reached the share of the budget kept for event clusters."
- `ForwardingDetails`: when `recorded` is present, a block "At the time ({time})" (gate words, fired signals) first, then "With
  today's settings" (the walk), each labelled (C08). When `signals` is non-empty, a list "Signals" (glyph by state: `Check` fired,
  `Minus` not fired, `Clock` learning, `Ban` off, unavailable, not read or not applicable, each with an sr-only state word, then the
  server sentence). In signal mode the routing line appears only inside the asset row; volume mode keeps today's line; an undeclared
  cluster shows the server note. The share line follows 5.5. Explain on the list: "Each signal is checked with today's settings and
  readings. The baseline and the reputation cache are read, never asked of a provider. The reputation signal starts empty and fills
  as investigations enrich addresses; the anomaly signal needs about four weeks of history for each hour of the week."
- **Event activity tools** (`casedetail/records/EventActivityActions.tsx`, new, lazy, rendered under the waiting card when
  `isEventActivity`): "Suppress similar" (`cases:write`; opens a confirm with the rule count, then the drafted proposal's link to
  Approvals, or the refusal sentence), "Send this rule's event clusters to an investigation" (`settings:manage`, single-rule cases;
  confirm "Clusters of this rule will go to an investigation whatever their signals. You can remove the rule in Settings."),
  "Set asset criticality" (a link to Settings, Correlation, risk, auto-close, the asset editor anchor).
  As built (integration review BE-SEAM-1, DEMO-2): the quoted confirm and button wording are superseded for module
  values. The allowlist confirm names the value and says it reaches every source ("Every event cluster whose rule value is
  ..., from every source, will go to an investigation whatever its signals."). When the triage read's `rule_kind` is
  `module` (the case's value came from the default rule field `event.module` of an Elasticsearch-family source), the action
  is not offered, a person with `settings:manage` sees why, and the route refuses it with `409 rule_is_module`; Suppress
  similar stays, and its confirm and the proposal's rationale name the module.
- SLA (C11): with `sla_not_tracked`, `CaseHeaderMeta.tsx` and the Summary `SituationBand` read "No SLA: event activity" with an
  Explain "Event activity has no SLA. When someone assigns, acknowledges or investigates it, its clocks start from that moment."
- Summary Scope (`ScopeModule.tsx`, `scope-model.ts`): the caption gains `memberRetentionText` when the case evicted, with an
  Explain: "A busy case keeps references to its newest 1,000 events and their times. Older references are dropped as new ones arrive
  and are still counted. An event older than the newest dropped one is not counted again." Push-source cases add "Push sources keep
  their newest 500 events in memory, so older events of this case cannot be shown." (D20).
- History (C16): `CaseHistory.tsx` reads an hourly attach entry as "{n} new events attached ({k} times, {first} to {last})" and a
  rollup as "{n} new events attached before {date}"; the Summary `model.ts` and `activity-model.ts` place a span from `first_ts` to
  `ts`.
- Evidence events: EVT renders the retention line under its table through its local `retentionLine`, swapped for
  `memberRetentionText` at INT.

### 5.4 Settings, Advanced, Event routing (`webui/src/soc/pages/settings/advanced.tsx`, meta)

New `SettingsGroup id="advanced-event-routing"` directly after "Background scans": title "Event routing"; caption "How clusters from
feeds declared as Events reach a paid investigation. Alert feeds, and feeds that do not declare a role, are not affected."
- Role Callout (warning, not dismissible, while `undeclared` is non-empty, C01): "These sources do not say which of their records
  are alerts: {names}. Their clusters still go to an investigation on the routing score, as before version 0.2.1, and stay in
  Active. Set each feed's role on its source page to use signal routing for its events." (the implicit source reads "This
  deployment's Elasticsearch connection"). A link "Open Sources".
- Upgrade Callout (info) while `changed_on_upgrade`: "Changed on upgrade to 0.2.1: event clusters now go to an investigation on a
  signal, not on volume. Choose On the routing score to keep the earlier behaviour." It clears when an admin saves the mode (C34).
- `SegmentedControl` "Send event clusters to an investigation": "On a signal" | "On the routing score". Help (signal): "When one
  fires: an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a known bad address in the reputation
  cache, a baseline anomaly, or a critical asset that is busy and shows a sign beyond volume. Volume alone never starts one."; help
  (volume): "When the routing score reaches the floor of {floor}. The score rises with volume, so busy, healthy machines are
  investigated too. This was the behaviour before version 0.2.1."
- `Select` "Severity that counts as a signal": "High and critical" | "Critical only" | "Off" ("Banded on each source's own severity
  scale."); `Switch` "Detection rules mapped to ATT&CK count as a signal"; `NumPref` "Asset criticality that counts as critical" (1
  to 100) with help "A critical asset sends an event cluster when it is busy and shows a sign beyond volume: an event at medium or
  above, or three or more rules."; `NumPref` "Asset signal cooldown" (0 to 168 hours, "After an asset-signal investigation the same
  cluster waits this long unless another signal fires."); `NumPref` "Save busy event activity at most every" (30 to 3,600 seconds).
  All but the mode are disabled in volume mode ("Used only when event clusters go on a signal.").
- Row "Event share of the AI budget", value "{p}%", button "Change on Models" (`#/models`).
- `settings-sections-meta.ts`: `advanced` `ownedKeys` adds `events_routing`; anchor `{section: 'advanced', anchor:
  'advanced-event-routing', label: 'Event routing', keywords: ['events', 'event routing', 'signal', 'volume', 'routing score', 'event
  activity', 'role']}`; `npm run gen:console-map`.

### 5.5 Budget card (`webui/src/soc/components/BudgetCard.tsx`, handed to EVR by UIX)

After "On exceed": `NumPref` label "Stop event investigations at", unit "% of the budget", 0 to 100 step 5, stored as `events_share
= pct / 100`; help "Investigations of event clusters stop once the day's AI spend, chat excluded, reaches this share of the daily
budget, so alerts keep the rest. Alert spend counts toward it. It applies when the budget only warns, too. 100% turns it off."
(C09). Under the gauge, one sentence by state (C10), amounts only with `cost:view`:

| State | Sentence |
|---|---|
| room (daily) | "Event investigations can start until today's AI spend reaches ${limit} ({p}% of ${daily})." |
| reached (daily) | "Event investigations stopped at {time} at {p}% of today's budget (${limit}). New ones wait until {05:30 IST} ({00:00 UTC}) or a higher budget." |
| reached (monthly) | "Event investigations stopped at {p}% of the 30-day budget (${limit}). They start again as older spend leaves the 30-day window, or with a higher budget." |
| warn mode | the room or reached sentence, then "The budget only warns, but this share still stops event investigations." |
| budget off | "The budget is off, so the event share does not apply." |
| share 100% | "Event investigations can use the whole budget." |
| no ceiling | "No daily or 30-day ceiling is set, so the event share does not apply." |

Without `cost:view` the amounts drop ("Event investigations stopped at 60% of today's budget."). Explain: "A run already started
finishes, so spend can pass the share by the runs in progress. Chat is outside the budget."

### 5.6 Record labels and the noise flow

| File | From | To |
|---|---|---|
| `engine/noise_counters.py:440` | Alerts ingested | Records ingested |
| `components/NoiseFunnel.tsx`, `noise-flow-labels.ts`, `alert-reduction.ts` reasons, `metrics-explain/builders.ts`, `AgentOutcomesExplain.ts`, `CloseAttributionChart.tsx` | "alerts ingested", "alert counters", "no alerts were ingested", "more cases than it counted alerts" | "records ingested", "record counters", "no records were ingested", "more cases than it counted records" |
| `AgentOperationalOutcomes.tsx:466`, `:718` | ingested alerts; Ingested alerts / day | ingested records; Records ingested / day |
| `HumanVsAiCard.tsx:175`, `:419` | alerts-ingested figure; alerts ingested | records-ingested figure; records ingested |
| `NoiseLineage.tsx:279`, `:310` | persisted redacted alerts; Ingested alerts | persisted redacted records; Ingested records |
| `dashboard/kpi-bindings.ts`, `registry.ts`, `builtins.ts`, `widgets/strip.tsx`, `trend.tsx`, `detection.tsx` | Alerts ingested | Records ingested |
| `agents/chat_tools/metrics.py:915`, `:1261`, `:1322-1338`; `engine/agent_improvement.py:1178` | Alerts ingested, alerts ingested, Raw alerts | Records ingested, records ingested, Raw records |

"Alert reduction" keeps its name (C12); its Explain states the basis: `alert_feeds` "Counts records from every feed except those
declared as Events, and the cases they opened, from {date}. Event feeds are counted in Event activity." or `all_records` "Counts every
record ingested; no Events feed sent records in this window." The first stage adds, when split, "of which {e} from event feeds" (with
" from {date}" when not complete). A third lane, **Event activity** (only when `event_lane` is non-null): records from event feeds,
event clusters, open event activity, sent on a signal, each with an Explain. Sentences meaning upstream detections stay
(`AgentOperationalOutcomes.tsx:1032`).

### 5.7 Metrics, Operational: Event routing panel (`webui/src/soc/components/EventRoutingPanel.tsx`, new, lazy)

One line in the Metrics Operational tab mounts it (UIX's file; contract addition). From `routing_by_day`: a stacked bar per day of
event clusters sent on a signal (by signal, chart ramp from the kit), a line of new event activity, share stops and cap deferrals as
counts, and "Signal routing since {date}"; the Budget card's reached time links here. Every figure has an Explain naming its counter
and that a re-evaluation is never counted twice. Empty: "No event clusters in this window." Volume mode adds "Event routing is on the
routing score." The AutomationNudge card gains one line "Event routing: on a signal" (or "on the routing score"), linking to the
Settings group (contract addition in `pages/AutomationNudge.tsx`).

## 6. Demo data

New `backend/app/engine/demo_event_activity.py`: `async build_demo_event_activity(read_events, now_millis, prefs) -> list[Case]`,
three Case objects built directly (never through the pipeline), deterministic from the corpus and `now_millis` (C04). `read_events`
is a callable wired in `state.py` to the Demo Elasticsearch connector (`demo_source_connector("demo-elastic")`, read only) over
EVT's D25 corpus (`logs-demo-ecs-events-*`, `events/SPEC.md` section 6). Entities, chosen by rule over the 24 hours before
`now_millis` (host names are corpus data, never hard-coded):

| Case | Entity (type `host`) | Members |
|---|---|---|
| A busy server | the `srv-` host with the most events (expected `srv-dns02` for seed 1337) | that host's events in the window, newest 1,000 kept with `member_count` = all |
| A workstation | the `ws-` host with the most process-start events | its events in the window |
| A quiet host | the `srv-` host with the fewest events, at least 3 | its events in the window |

Each: `source_id` the Demo Elasticsearch source, `member_event_ids` and `member_event_keys` the documents' own ids and keys (so the
real connector re-reads them: Evidence, Scope, View event and the forwarding route all work), `member_event_millis`, `origin_role=
"event"`, status open, no verdict, `awaiting_reason=NO_SIGNAL_REASON`, `candidate_summary`, the `entered` history entry, a
`routing` record built by `route_decision` with the Demo readings, risk from `compute_risk` over the members. Saved in `state.py`'s
Demo enable and reset after the existing seeded cases, numbered by a second `number_seeded_cases` call (existing numbers
unchanged). No `record_case_history` rows are needed (the rows come from the corpus).

**Demo routing context** (C38): `DemoRoutingContext` gives deterministic readings: anomaly learning ("120 of 504 observations"),
reputation `read` with the counterparts' counts and none cached, no share (`applies=false`, reason `off`), no cooldown. $0.

Order of work: EVR's branch tests the builder over a synthetic in-memory corpus with declared feeds; the seeded-Demo assertions
(three cases, `no_signal` through the route, Evidence rows) run at INT once EVT's corpus and feeds and SRC's `role_declared` stamp
are merged (INT pins the host names and counts). Demo pins that count All cases, open cases or cases opened (the Demo chat suites
`test_demo_chat_planner.py`, `test_demo_chat_round12.py`, `test_demo_chat_e2e.py`, and any other the builder's run finds) are
re-pinned in the same change and listed in the report; Active counts are unchanged.

## 7. Tests and acceptance

### 7.1 New backend tests (`backend/tests/`)

- `test_events_routing_gate.py`: defaults; the three measured entities on a declared Events feed: 0 investigations, 3 candidates
  with `NO_SIGNAL_REASON`; each signal alone forwards (allowlist, wildcard, a mitre-mapped rule, a ModSec sub-rule, a high member, a
  critical member under `critical`, a warm anomaly with z 6 over 3.5 and value over the median guard, a counterpart address cached at
  80 over 50, criticality 90 with 40 events and a medium member); criticality 90 with 40 low events and 2 rules stays; a flat-history
  one-event deviation does not fire and prints no "inf"; severity `off`, rule signal off; learning does not fire; alerts-role and
  mixed clusters forward in both modes; volume mode reproduces Round 10 (300 and 40 forwarded, 6 candidate); the same three entities
  WITHOUT a declared role reproduce Round 10 in signal mode (C01); the asset cooldown: a criticality-90 server at 40 events a tick
  with a medium member for 10 ticks, its case auto-closed after each run, gets at most one investigation (C07).
- `test_events_routing_explain.py`: a seeded random property test (500 clusters, both modes, declared and not, random readings and
  share) asserts `explain_forwarding` agrees with `handle_clusters` on forward, gate and reason; sentences hold no rule value, entity
  value or address; the gate mapping table.
- `test_events_share.py`: $6.01 of $10: an event cluster deferred with the daily share reason, no cap slot, not counted as capped
  (C29), no `NEEDS_HUMAN`, in Active, in `sla_metrics` and in the attention queue (C02); an alert cluster in the same tick
  investigated; share 1.0, budget off and no ceiling never stop; warn mode stops; monthly window and its reason; a raising
  `status()` and a raising ledger both fail open (C31); one audit row per UTC day with no amounts in `tool_input` (C24); the drain
  skips event-born while reached, drains them after the day turns by rank then newest, never one older than 24 h; an alert-born
  candidate behind 500 event-born ones drains on the first tick (C22); a forced Investigate runs while reached; the bulk job fails an
  event activity item with the share sentence (C14).
- `test_events_routing_config.py`: repair for every field and bad value; migration (implicit source, bare pattern, dict without role,
  push without role: `changed_on_upgrade=false`; an explicit events feed: true; fresh; programmatic; already migrated);
  `undeclared_role_sources` for each shape; 422 messages; `changed_on_upgrade` cleared by an explicit mode save and kept otherwise;
  `PUT /api/budget` 422 and keep-when-omitted.
- `test_case_members_bound.py`: 100,000 events over 400 merges: at most 1,000 keys, ids and times, `member_count` 100,000, window
  re-reads of evicted keys not re-counted, a late event newer than the newest evicted one attaches (C41); legacy count; worst case
  JSON (keys 80 chars, ids 40) at most 200,000 B; history after 100,000 events over 30 days holds at most 168 attach entries plus one
  rollup (C16).
- `test_attach_buffer.py`: an event activity case: 10 ticks 30 s apart with new members and the same band: one save at 120 s;
  a band change, a routing change and a doubling each save at once; leaving event activity flushes; `flush_all` saves every pending
  merge; Active and alert-born cases save on every attach as today; `chat_tools.cases._last_attach` reads the hourly entry.
- `test_origin_role.py`: every builder; merges; legacy stays None; undeclared stays None; the legacy inference with its history entry
  (C37).
- `test_event_activity.py`: `is_event_activity` and `event_activity_span` over every mark; SLA not tracked and the clocks starting at
  `left_at` (C11); the analyst outcome excluded for a bulk close (C13); posture page reads `activity="exclude"` (C12); exclusion
  counts; legacy outputs byte-identical; `case_aggregate` `origin_role` group and `event_activity_open`.
- `test_case_list_activity.py`: `only`/`exclude` exact on the fake Elasticsearch store, SQLite and the scan path, a share-deferred
  event case excluded from `only`; 400 messages; `compact` drops the three lists; worst case (1,000 keys of 80 chars, 1,000 ids of
  40) shrinks by at least 120,000 B; the Demo ratio is reported, not gated (C03); `member_count` sort with legacy rows last; echo keys.
- `test_member_count_consumers.py`: runbook match, tuner, triage stage text, chat cases and the rebuild at 1,500 members (C15).
- `test_reputation_counterparts.py`: 20-address bound, the per-tick read limit, private addresses skipped, sentences with counts
  only (C17).
- `test_noise_counters_role_split.py`: pooled totals byte-identical; split sums; sparse maps; `complete`; routing counters counted
  once per decision; size bound; `clear_source` (C26, C28); `alert_reduction` bases; `event_lane`.
- `test_forwarding_route_signals.py`: new keys; `recorded` from the case; amounts null without `cost:view`; `reached` in both routes.
- `test_event_activity_routes.py`: the three routes, permissions, audit-first rows, refusals; suppression drafting guards.
- `test_realtime_activity_frame.py`: `activity: true` only for event activity.
- `test_poller_volume.py` (C06): `Poller.poll_once` with a fake pull connector (a declared Events feed; 833 new events a tick, a
  5,000-event window over 500 entities, 10 per entity) and the real `InvestigationPipeline` on the in-memory Elasticsearch stores
  with the mock gateway, signal mode, counting saves, bytes saved, refreshes and frames through a wrapped store and bus. Bounds: tick 1
  at most 15 s, 500 candidate saves, 501 audit rows, 500 frames; tick 2 (30 s later) at most 8 s, at most 50 saves; the tick after
  120 s flushes at most 500 saves; no case JSON over 200,000 B; `stats["stage_ms"]` printed per stage; with `poll_batch_size=10` and
  1,000 window events `window_truncated` is true in stats, the POLL summary and `record_tick`. A 1,000,000-an-hour run (8,333 new a
  tick) is printed, not gated. A missed bound is a defect to fix, never a bound to raise without the orchestrator.
- `test_demo_event_activity.py`: the builder over a synthetic corpus (three cases, deterministic, routes answer `no_signal`, Evidence
  rows, Active unchanged); INT adds the seeded-Demo pins (section 6). Byte-identity: sha256 of `engine/case_manager.py`,
  `engine/risk.py`, `engine/signatures.py` equal to `c8cf92ca`.

### 7.2 Existing tests the change touches (C25)

| Files | Decision |
|---|---|
| `test_round4_wave3_eventdetect.py` (`GATES` at `:684`) | Re-pinned to the new nine-gate tuple. |
| `test_overhaul_b1_ingestion.py`, `test_overhaul_b2_autopilot.py`, `test_round16_fxd2.py`, `test_round16_fxf.py`, `test_round16_wp10_case_numbers.py`, `test_round16_wp15b_spine.py`, `test_round16_wp16b_integration.py`, `test_notifications.py`, `test_precedent_authority.py`, `test_round13_polish_fixb.py`, `test_ingest_customization.py`, `test_provider_circuit_breaker.py`, `test_round16_investigation_registry.py`, `test_round4_wave6_poller_concurrency.py`, `test_source_aware_investigation.py`, `test_source_customizability.py`, `test_source_feeds.py` | Unchanged: their events carry no declared role, so they route on the Round 10 gate whatever the mode. A test that declares an Events feed AND asserts a volume forward pins `events_routing.mode="volume"` (each such edit listed in the report). Each file is run. |
| `test_chat_tools_noise_coverage.py`, `test_kpi_strip_bindings.py`, `test_demo_chat_planner.py`, `test_demo_chat_round12.py`, `test_demo_chat_e2e.py` | Re-pinned for "Records ingested" (Demo chat transcripts change only in that label and the Demo counts of section 6; listed). |
| Webui: `lib/__tests__/round14-contracts.test.ts`, `soc/__tests__/overview.commandcenter.test.tsx`, `overview.humanvsai.test.tsx`, `overview.inventory.test.tsx`, `chat/blocks/__tests__/charts.test.tsx`, `round12-pure.test.ts`, `chat/report/__tests__/exports.test.ts`, `components/__tests__/HumanVsAiCard.test.tsx`, `NoiseFunnel.policy.test.tsx`, `NoiseFunnel.test.tsx`, `noise-flow-labels.test.ts`, `metrics-explain/__tests__/numbers-review.test.ts`, `dashboard/__tests__/dashboard-widget-states.test.tsx`, `dashboard-widgets.test.tsx` | Re-pinned for "Records ingested"; "Alert reduction" pins stay. |
| `backend/app/knowledge/app_docs.json` | Regenerated by `build_app_knowledge.py` from the edited docs. |
| Case serialisation pins (any test comparing a full `Case` dump) | Re-pinned for the five new fields, each listed. |

### 7.3 Webui and phone

Vitest: `casedetail/__tests__/queue.events.test.ts`, `__tests__/CaseManager.events.test.tsx` (offer rule, badge, glyph form, row
words, intro by mode, empty, live frames ignored and fetched only when loaded, in-place updates, bulk limit), `records/__tests__/
AwaitingReason.events.test.tsx` (recorded then today, the share words by window, 24 h words), `records/__tests__/
EventActivityActions.test.tsx`, `lib/__tests__/case-members.test.ts`, `components/__tests__/NoiseFunnel.records.test.tsx` (bases,
lane), `components/__tests__/BudgetCard.events-share.test.tsx` (every state of 5.5), `components/__tests__/EventRoutingPanel.test.tsx`,
`settings/__tests__/advanced.event-routing.test.tsx` (role Callout, upgrade Callout, disabled rows), `CaseHistory` and Summary model
hourly entries, the "No SLA" reading; axe on each in both themes. Playwright (C35): `docs/research/2026-12-round19/events-routing/
measure-phone-fit.mjs` on the seeded Demo at 390 and 360 px in both themes asserts the band row's `scrollWidth <= clientWidth` with
the Event activity segment offered; results recorded next to the script.

### 7.4 Acceptance (measurable)

Every test above passes; the three measured entities on a declared Events feed produce 0 investigations by default, and 3 without
a declared role (Round 10); every listed signal produces 1; the explainer agrees on 500 of 500; an alert is investigated after the
share is reached; a share-deferred event cluster is in Active and the SLA; no case exceeds 1,000 keys; the compact worst case shrinks
by at least 120,000 B; the volume bounds hold; byte-identity holds; axe 0 violations on Case Manager (Active, Event activity, 390
px) and Settings Advanced in both themes; the phone fit passes; the entry chunk is unchanged (no router edit) within 318,986 B
stamped; `check:types`, `check_docs`, `build_app_knowledge --check` pass; Demo screenshots (section 10) read correctly in both themes.

## 8. Non-negotiables

1. Read-only key untouched: no new log read at the gate (baseline and cache only); the Demo builder reads the Demo client.
2. The share's first reach and every event-cluster forward are audited before the run; routing records ride the registration row;
   settings, budget, allowlist and suppression writes are audited first; no unaudited write.
3. `decide()`, `risk.py`, `signatures.py` byte-identical; every change is routing before any verdict.
4. Nothing dropped: every events cluster stays a case; bounds drop references, never cases, and say so; late arrivals newer than the
   newest evicted event attach.
5. Chat untouched except label copy, the `origin` group and the explainer's extra keys.
6. No new model call; the share is a pre-flight over the one ledger, not a second ledger.
7. Nothing new reaches a model; frames carry ids and enums only.
8. Enrichment cache read only, bounded per tick, never a provider call.
9. Signal sentences carry numbers and config only; addresses are cache keys only; the Console renders every server string as text.
10. Defaults stay smart and safe: signal routing and the 60% share are on for declared event feeds; undeclared feeds keep Round 10;
    volume is one switch away.
11. Spine tested first (part 1) on the real poller and pipeline; the Console degrades to today's views when the new keys are absent.
12. No new index, table, KV namespace or dependency; upstream untouched.

## 9. File plan

**Owned (DECISIONS EVR):** `backend/app/engine/ingest.py`, `engine/forwarding.py`, `engine/poller.py`, `agents/pipeline.py`
(candidate, assemble and routing regions plus the `routing` keyword on `investigate_cluster`), `stores/noise_counters.py`, the
`/cases` list and forwarding regions of `api/routes.py` and two lines in `put_settings`, `webui/src/soc/pages/CaseManager.tsx` (scope,
row, live handling), the copy in `AgentOperationalOutcomes.tsx`, `HumanVsAiCard.tsx`, `NoiseLineage.tsx` and the other 5.6 copy
files, `components/BudgetCard.tsx` (handed by UIX).

**New:** `backend/app/engine/events_routing.py`, `engine/case_members.py`, `engine/demo_event_activity.py`,
`api/events_routing_settings.py`, `api/routes_event_activity.py` (one feature router), the tests of section 7,
`webui/src/lib/case-members.ts`, `lib/api-events-routing.ts`, `casedetail/records/EventActivityActions.tsx`,
`components/EventRoutingPanel.tsx`, `docs/research/2026-12-round19/events-routing/measure-phone-fit.mjs`.

**Contract additions next to the related code (for the orchestrator to confirm, C26):**

| File | Region | Change |
|---|---|---|
| `constants.py`, `config.py`, `models.py`, `audit/event_categories.json`, `components/audit/events.ts`, `lib/types.ts` | as 4.1, 4.2, 4.7, 4.9 | shared contract |
| `connectors/elastic.py` (SRC) | `_tag_events`, next to `ev.index_role =` (`:731-732`) | `ev.role_declared` (or SRC adds it; open question) |
| `state.py` (SRC, EVT) | `_wire()` after the real pipeline (`:1752`); Demo enable and reset after `number_seeded_cases` (`:4085`); the shutdown hook | routing context, Demo cases, `flush_all` |
| `engine/poller_manager.py` | `_drain_deferred` | the two passes |
| `stores/base.py`, `stores/cases.py`, `stores/sql/repositories.py` | `list`, `list_window`, next to `list_deferred_candidates` | `activity`, `exclude_origin`, `list_event_deferred_candidates`, `member_count` sort |
| `engine/metrics.py`, `engine/sla_reading.py`, `engine/shift_report.py` | `_CaseTimings`, `aging`, `sla_metrics`, posture MTTA/MTTR, `case_sla_reading`, `_is_attention`, `sla_aging` | 4.11 |
| `engine/analyst_outcomes.py` | `_confirmation` | one exclusion |
| `engine/case_aggregate.py`, `agents/chat_tools/stats.py` | group and metric lists | `origin_role`, `event_activity_open`, `origin` |
| `engine/budget.py` | `status()` | `events_share` |
| `engine/jobs.py` | `_case_reinvestigate`, before the audit row | the share check |
| `realtime.py` | `publish_case_changed` | `activity` |
| `agents/proposer.py` | `draft_suppression_proposal` | `event_activity` flag |
| `engine/noise_counters.py`, `api/routes_metrics.py` | `build_noise_reduction`; the noise-reduction route | 4.8 |
| `api/metrics_shared.py` | `fetch_case_page` | `activity="exclude"` |
| `api/routes_models.py` | `put_budget`, budget status | 4.2, 4.12 |
| `api/routes_case_events.py`, `api/routes_triage.py` | `member_total`; `sla_not_tracked`, `:1419` | 4.11, 4.13 |
| `engine/runbook_match.py` (TRIAL), `threshold_tuner.py`, `chat_tools/cases.py`, `case_cluster.py` | the member count lines | `case_member_count` |
| `agents/chat_tools/metrics.py`, `engine/agent_improvement.py` | the label lines | copy |
| `casedetail/records/AwaitingReason.tsx`, `explain/routing.ts`, `SignalProfile.tsx`, `lib/explain/risk.ts`, `CaseHistory.tsx`, `summary/model.ts`, `activity-model.ts`, `ScopeModule.tsx`, `scope-model.ts`, `situation-model.ts`, `SituationBand.tsx`, `CaseHeaderMeta.tsx` | as 5.3 | case detail |
| `pages/settings/advanced.tsx`, `settings-sections-meta.ts` (TRIAL, UIF) | after "Background scans"; the `advanced` entry | 5.4 |
| `casedetail/queue.ts`, `nav-types.ts` (type only) | scopes, sorts; `queueScope` | 5.2 |
| `lib/api-case-records.ts` (EVT reads it) | `CaseEventsPage`, `CaseForwarding` types | `member_total`, forwarding keys |
| Metrics Operational tab, `pages/AutomationNudge.tsx` (UIX) | one mount line; one line | 5.7 |
| `NoiseFunnel.tsx`, `noise-flow-labels.ts`, `alert-reduction.ts`, `metrics-explain/builders.ts`, dashboard label files | as 5.6 | copy and the lane |
| Docs: `docs/automation/index.md` (owned: Admission and "Event routing"), `docs/analyst/case-manager.md` (owned: the scope), `kpi-glossary.md`, `dashboards.md` (UIX), `explainable-numbers.md`, `docs/USAGE.md:152` | the related paragraphs | prose |

**Must not touch:** `engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`, `es/*`, `router.tsx`, `SourceEditor.tsx`,
`Sources.tsx`, `CaseEvents.tsx`, `UnifiedLogs*`, runbook files beyond the one `runbook_match.py` line, `demo_generator.py` output,
`demo_elastic.py` and the corpus module (EVT), `api-types.gen.ts` beyond EVR's fields.

## 10. Build split

**Part 1, backend** (must ship: 4.1 to 4.7, 4.9 to 4.11, 4.13, 4.15, the volume test; then 4.8, 4.12, 4.14, section 6): the
backend tests, `docs/automation/index.md`. Hands to part 2: the OpenAPI fields (`npm run check:types` for EVR's fields only), the
reason constants, gate and signal names, sentence formats, list echo keys, the routes, and every re-pinned test.

**Part 2, Console and docs** (must ship: 5.1 to 5.3 and 5.5; then 5.4, 5.6, 5.7, the event activity tools): the webui tests, the
remaining docs, console map and knowledge regeneration, the phone-fit script, screenshots at 1440x900 and 390 wide in both themes
from the seeded Demo under the session scratchpad's `round19/shots/evr/`: Case Manager Event activity with the intro,
an event activity case with "Why is this waiting?" open (At the time and today), Settings Event routing with a role Callout, the
Budget card reached, the noise flow with the Event activity lane, the Event routing panel. What is cut becomes a named limitation.

## 11. Known limitations, requests and records

**Known limitations:** the share adds no estimate (overshoot up to the runs in progress); the Batch funnel's own model calls are
outside the share; after an eviction a late event older than the newest evicted one is not counted; a crash loses pending
attach-buffer references; the asset cooldown and the share's once-a-day audit row are per process; the anomaly signal needs about
four weeks per hour-of-week bucket and the realtime producer still writes one KV document per signature per tick; the reputation
signal reads only cached addresses (at most 20 per cluster, 2,000 reads a tick) and starts empty; event activity never expires on its
own; per-feed routing overrides are not offered; the queue push-down covers the bundled stores; posture metrics read the newest 5,000
cases (event activity no longer crowds them); truncation is inferred until SRC's flag lands; noise hours before the upgrade carry no
split; open candidates created before the upgrade gain an origin only on their next event-born attach; push-source event activity
cannot show events older than its 500-row ring (D20); the Event activity scope does not survive a reload (no router edit); suppress
and allowlist act one case at a time (no bulk form, review-first).

**Requests:** **SRC**: set `ElasticConnector.last_poll_window_truncated` (in `sources/SPEC.md` S1) and its `window_truncated` finding;
stamp `ev.role_declared` in `_tag_events` (unless the orchestrator gives the line to EVR); make the feed role a required choice in the
Add flow and feed editor (no silent Events default) with the existing "Suggested: Alerts" pre-selection; a Warning finding when a
feed's role is Events and 50% or more of its sampled documents are `event.kind: alert` ("This feed's role is Events, but {n}% of its
documents are alerts. Set the role to Alerts to investigate every alert."); a "Role not declared" badge on sources listed by `GET
/api/events-routing`; read per-source `events_ingested_total` (an int); call `clear_source`; the mode-aware Events role help: signal
"Raw logs. Correlated into clusters; a cluster goes to an investigation when a signal fires (an allowlisted rule, a detection rule
mapped to ATT&CK, a high or critical event, a known bad address, a baseline anomaly or a critical asset with a sign beyond volume),
not on volume. The rest wait in Case Manager under Event activity."; volume "Raw logs. Correlated into clusters; a cluster goes to
an investigation when its routing score reaches the floor of {floor}. The rest wait in Case Manager under Event activity."; the feeds
intro "Events (correlated, investigated on a signal)"; `simulate_routing` and `RoutingPreview` (4.3) for C19 and C20 when built.
**EVT**: render the retention line (done through `retentionLine`); the corpus host names stay as `events/SPEC.md` section 6 states.
**TRIAL**: adopt `case_member_count` in `runbook_match.case_event_count`. **UIX**: `caseMemberCount` in `Cases.tsx` and
`Investigate.tsx`; `compact=true` and `activity=exclude` for open-case counts (Cases tiles, navigation count, Overview); keep the
5.6 strings; the Metrics mount line and the AutomationNudge line.

**Records:** CHANGELOG (signal routing for declared Events feeds, undeclared feeds unchanged, the share, Event activity, recorded
decisions, bounds and the attach buffer, compact list, role split and routing counters, record labels, the two audit actions, the
volume test) with an upgrade note (who changes: only deployments with an explicit Events feed; how to restore volume; the role
Callout); the release notes state that the full case list stays the default this release and `compact=true` is the path forward
(D16, C40); What's new `0.2.1.2026-12-r19` entry "Event feeds are safe to turn on" with the six screenshots of section 10; known
limitations as above. **AGENTS.md** §5 #10 last sentence: "This posture never touches #3: `decide()` stays the sole close/escalate
authority, and the events gate is routing-only: since Round 19 a cluster from a feed declared as Events goes to an investigation only
on a signal (an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a cached known-bad address, a warm
baseline anomaly, or a busy critical asset with a sign beyond volume) unless `events_routing.mode` is `volume` (the Round 10 routing
score gate), records whose feed declares no role keep the Round 10 gate, and investigations of event clusters stop at
`budget.events_share` (60%) of the AI budget, leaving deferred candidates in Active; it reads `compute_risk()` and never changes
scoring or `decide()`." §10 Round 10 bullet, after "never dropped, #4)": "(Round 19: that volume gate is `events_routing.mode =
"volume"` and still applies to undeclared feeds; the default `signal` mode forwards declared event clusters on signals only, event
activity nobody picked up sits outside Active and SLA, and member lists keep the newest 1,000)". §4 entries for
`events_routing`, `budget.events_share`, `Case.origin_role`/`member_count`/`member_event_millis`/`member_floor_millis`/`routing`,
`RawEvent.role_declared`, `engine/events_routing.py`, `engine/case_members.py`, `engine/demo_event_activity.py`,
`routes_event_activity.py` (router count), the noise split and routing counters. **HANDOFF** and **ROADMAP**: entity activity
records instead of candidate cases (D14 later step), candidate expiry, share estimates, baseline write batching, per-feed routing
overrides, a compact row projection for the case list.

## 12. Critique resolution

| Id | Resolution |
|---|---|
| EVR-C01 | Accepted, changed in form. Verified `config.py:3305`, `elastic.py:644-659`, `ingest.py:78-100`, `config.py:4512`. Instead of one global volume fallback, undeclared roles are judged per record: `RawEvent.role_declared` (explicit `role` in the stored feed, `model_fields_set`), and a cluster with an undeclared member routes on the Round 10 gate in either mode with origin None, so it stays in Active and the SLA and is never share-limited (4.3 rule 2). This also protects fresh installs of the legacy attachment. `undeclared_role_sources` drives a non-dismissible Callout (5.4) and `GET /api/events-routing` for SRC; `changed_on_upgrade` is true only when an explicit Events feed exists. Tests in 7.1. SRC requests: required role choice, the Alerts suggestion, a mismatch finding. Open question 1. |
| EVR-C02 | Accepted. `is_event_activity` also requires a non-empty reason not starting `deferred:` (all hold reasons, which covers the volume-mode floor text); ES `exists` plus `must_not` prefix on `awaiting_reason.keyword` (mapped, `es/indices.py:114-119`), SQL equivalent, `awaiting_reason` in `CASE_QUEUE_SCAN_FIELDS`; row words "Waiting for budget room"; test in `test_events_share.py`. |
| EVR-C03 | Accepted, option 2 (it is D16's definition). Compact drops the member lists (and the new times); acceptance on the worst case (at least 120,000 B smaller); the Demo ratio reported, not gated; a row projection is a ROADMAP item. |
| EVR-C04 | Accepted. Verified `demo_sources.py:909-911` and the Demo connector seam (`state.py:4515-4538`). The cases are built over EVT's corpus on the Demo Elasticsearch source with members being real documents read through the real connector; host choice by rule; seeded-Demo pins at INT (section 6). |
| EVR-C05 | Accepted. The attach buffer (`attach_save_seconds`, sooner on band, routing, origin, doubling or leaving; `flush_all` on shutdown); `case.changed` gains `activity`; Active, Mine and Review ignore unloaded event activity frames and `flushLive` fetches loaded ids only; the volume test counts saves, bytes, refreshes and frames. |
| EVR-C06 | Accepted. `Poller.poll_once` with a fake pull connector and the real pipeline on in-memory stores; `stats["stage_ms"]`; bounds for three ticks; the 1M an hour figure printed, not gated. |
| EVR-C07 | Accepted. Verified `risk.py:30-50` and 70.51 at 20 events. The asset signal now also needs a sign beyond volume (a medium member or three rules) and a per-signature cooldown (`asset_cooldown_hours`, 24); copy and test updated. |
| EVR-C08 | Accepted. `Case.routing` written at decision time (registration, decision change, forward), `tool_input.routing` on the registration row and on a new `routing.forwarded` row written before the run; the route returns `recorded`; the Console shows "At the time" then "With today's settings". |
| EVR-C09 | Accepted. Field name kept; every string states headroom over the whole AI spend: the Budget card label and help, the explainer sentence and the audit summary. |
| EVR-C10 | Accepted. Verified the 30-day rolling window (`budget.py:191-231`). One sentence per state (5.5), window-aware reasons and waiting words, a volume-mode intro, a mode-aware SRC sentence; the share applies in warn mode, said in the help. |
| EVR-C11 | Accepted, shape changed. `case_sla_reading` returns None and the triage read adds `sla_not_tracked: "event_activity"` (an additive key, so no existing SLA reader changes type); the clocks start at `left_at` from `event_activity_span`; tests. |
| EVR-C12 | Accepted. The metrics page read excludes event activity; "Alert reduction" keeps its name with a stated basis (alert feeds when event feeds sent records, else all records); a separate Event activity lane; `case_stats` `origin` group; the 5.6 rename limited to "Records ingested". |
| EVR-C13 | Accepted in part. Analyst-confirmed outcomes, the tuner and MTTA, MTTR and dwell leave out closes made while a case was event activity (derived by `event_activity_span`, so no close route changes). Team activity keeps counting them as closes, a decision stated in the Help Center (people did the work; the critique allowed deciding they count). Tests. |
| EVR-C14 | Accepted, both parts. The Console limits bulk Reinvestigate in Event activity to 25; the job fails event activity items with the share sentence while the share is reached. |
| EVR-C15 | Accepted. Verified all six sites. `case_member_count` adopted in each (runbook match through a TRIAL request); a 1,500-member test. |
| EVR-C16 | Accepted. One attach entry per UTC hour with `first_ts` and `attaches`, at most 168 plus one rollup; `CaseHistory.tsx` and the Summary models read them; a history size test. |
| EVR-C17 | Accepted. The cache is read for up to 20 public counterpart addresses (source, destination, related), with a per-tick read limit; counts-only sentences; the help says it starts empty. |
| EVR-C18 | Accepted. A `rule` signal for catalog rules with a `mitre` mapping and the five bundled ModSec detection sub-rules (`mitre_rule_signal`, on, repaired); "Send this rule's event clusters to an investigation" on the case (`settings:manage`, audited). |
| EVR-C19 | Accepted in part. Suppress similar (a pending proposal through the existing drafter, verdict requirement waived for event activity only), allowlist the rule and set asset criticality on the case; default sort Most events; rows never move under the pointer. Rejected for bulk: each acts on configuration one rule or address at a time, and a bulk form would add many rules or ranges in one click against the review-first rule (#10); stated as a limitation. |
| EVR-C20 | Accepted. Sparse per-hour routing counters in the noise document, counted once per decision; `routing_by_day` on the noise-reduction route; the Event routing panel on Metrics, Operational; the Budget card's reached time from the audit row. |
| EVR-C21 | Accepted. Event-born deferred candidates drain in a second pass by `routing.rank` (allowlist, reputation, critical, anomaly, rule, high, asset) then newest; older than 24 h never drains on its own and says so; a re-fired signal re-arms it. |
| EVR-C22 | Accepted. Pass 1 always excludes event origin in the store (`exclude_origin`), so no event-born candidate costs a rebuild read ahead of an alert; the 500-behind test. |
| EVR-C23 | Accepted. `simulate_routing` and `RoutingPreview` exported and named in the SRC request (SRC's C19 and C20 remain unbuilt per D12). |
| EVR-C24 | Accepted. `tool_input` keeps share, window and day only, so no withholding change is needed; `reached` is returned in both routes with the reason stated; amounts withheld without `cost:view` in both. |
| EVR-C25 | Accepted. Section 7.2 lists every file with a decision; `role_declared` defaulting to False keeps the Round 10 semantics tests unchanged without pinning the mode. |
| EVR-C26 | Accepted in part. Section 9 lists every non-owned file with its region; `clear_source` added with a test. The per-source split stays an int, `events_ingested_total`: SRC's revised spec already reads that shape (`sources/SPEC.md` 4.11, SRC-CR-21 resolution), and bands would add about 35 B per source-hour for no reader. |
| EVR-C27 | Accepted. `router.tsx` is not edited; the scope opens through a type-only in-memory NavOpts key read in the lazy Case Manager; no entry bytes; a reload opens Active (limitation). |
| EVR-C28 | Accepted. Sparse maps; the bound restated from measurement (210 B, 160 B, 35 B; 1.18 MB worst at 2,160 hours and 5 sources). |
| EVR-C29 | Accepted. `capped = eligible and not share_blocked and not forwarded`; tested. |
| EVR-C30 | Accepted. Verified `baseline.py:490-494`. The median guard `max(3, 0.25 x median)`; "far above the usual count" for infinity; tested. |
| EVR-C31 | Accepted. The tracker documents that `status()` already fails open to $0 and treats an exception from it as no reading; both tested. |
| EVR-C32 | Accepted. Signatures stated; the gate mapping table (4.5); the routing line only inside the asset row in signal mode. |
| EVR-C33 | Accepted. `candidate_summary` for the two new reasons, refreshed when the reason changes; other reasons keep today's pinned text. |
| EVR-C34 | Accepted. `changed_on_upgrade` clears when an admin saves the mode (audited by `settings.updated`). |
| EVR-C35 | Accepted. A Playwright fit check at 390 and 360 px in both themes; the segment shows a glyph and badge below 28rem. |
| EVR-C36 | Accepted. "Event activity" everywhere, including the segment's accessible name; the internal scope id stays `events`. |
| EVR-C37 | Accepted. An open legacy candidate with no verdict and no decider takes `origin_role="event"` from an event-born attach, with a history entry. |
| EVR-C38 | Accepted. `DemoRoutingContext` with deterministic readings. |
| EVR-C39 | Accepted. One rule in both files: directly before `enrichment`; the `models.py` hunks stay apart from EVT's (EVT critique section 5). |
| EVR-C40 | Accepted. The deprecation line, the reset time in the viewer's zone with UTC, the Batch funnel limitation, SRC's named `window_truncated` finding, the push ring sentence, the AutomationNudge line, per-feed overrides and the anomaly warm-up in help and limitations. |
| EVR-C41 | Accepted. `member_event_millis` beside the keys; the floor is the newest evicted time; the late-event test. |
