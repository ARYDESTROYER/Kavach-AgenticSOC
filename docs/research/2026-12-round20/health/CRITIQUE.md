# Critique of the HEALTH spec (Round 20)

Independent review of `docs/research/2026-12-round20/health/SPEC.md` (1,715 lines, HEALTH-D1 to
HEALTH-D25) against the code on `92ace0fe`, the design standard
(`docs/development/ui-standard.md`), the 12 non-negotiables, R20-D1 and R20-D5, and the sibling
specs that exist today (`logs/SPEC.md`, `hunt/SPEC.md`, `chatui/SPEC.md`). Code is cited as
`path:line` from the repository root; spec lines as `SPEC:line`, the sibling specs as `LOGS:line`,
`HUNT:line` and `CHATUI:line`. The before screenshots in the health folder were looked at; the spec
has no mockup of the new page.

The spec is thorough and mostly accurate. It verifies the side effects of the existing health
reads correctly (the key check refresher at `backend/app/api/routes.py:1927`, the supervisor and
its audit writes at `backend/app/api/routes_updates.py:284-297`, GitHub discovery at
`backend/app/api/routes_releases.py:22-28`), keeps every model call and decision path untouched,
picks the right gateway seam (`backend/app/llm/gateway.py:1480-1483`) and defines a Demo
behaviour. The problems are in what the figures mean once they are on screen (times, "since",
debouncing, a second process), in a few places where a grant or the naming contract leaks, in the
contracts LOGS and HUNT already expect from HEALTH, and in a page design that repeats itself and
does not scan.

Severity: **blocker** (must change before the build starts), **major** (must change in the spec
before the part that builds it), **minor** (fix in the spec or record as a build note).

Summary: 0 blockers, 14 major, 27 minor (41 points).

---

## A. What the page reports

**1. Major. "Since" is the time someone first looked, not the time the problem started, for most
checks.**
Evidence: HEALTH-D23 and SPEC:1016-1022: the sampler runs `assess()` only over application,
realtime, caches, audit and the AI call counters; store, sources, background and the provider
checks are evaluated only when a viewer reads the route. A source failing since 02:00 that nobody
opens until 09:00 reads "Since 09:00". The data already holds the real onset for most of them:
`store.last_ok_at` (SPEC:421), a worker's `last_success_at` (`backend/app/state.py:3061-3071`),
a provider's `last_success_at` and `consecutive_failures` (`backend/app/llm/provider_health.py:333-363`),
a source's last good poll (`backend/app/engine/source_health.py:78-178`).
Required change: (a) give each check a `since_basis`: `data` where the onset comes from the record
(store unreachable since the last good probe, worker failing since the first failure after the
last success, provider since the first failure of the current run, source since its last good
poll) and `observed` otherwise; (b) let the sampler evaluate every section whose inputs it already
holds or can read cheaply (store probe results, provider snapshot, scheduler rows, cached source
rows); (c) the Console prints "Since 02:00" only for `data` and "Noticed at 09:00" for
`observed`. Add an acceptance test where no viewer reads for an hour.

**2. Major. Server-built details carry times as UTC `HH:MM` inside a sentence, so the Console
cannot show them in the viewer's zone.**
Evidence: SPEC:793-795 ("times are UTC `HH:MM` in the server text and the Console reformats
`since`") with details such as "It last answered at {time}" (check 1), "none has been saved since
{time}" (check 3) and "Its last pass failed at {time}" (check 20). Round 19 made every Console
time follow the viewer's zone and name it (`webui/src/soc/components/TimeText.tsx:1-30`, the
Appearance time zone). A viewer in Asia/Kolkata would read "Since 15:01 IST" in the problem row
and "It last answered at 09:31" in its own detail.
Required change: the API returns `detail_template` plus typed `detail_args` (times as ISO, counts,
durations in seconds, byte counts) or returns structured fields and lets `copy.ts` build every
sentence; the server's plain sentence stays only for the support summary and the Help Center
tests. Add a Vitest that renders a detail in a non-UTC zone.

**3. Major. The debouncing that R1 relies on does not work as described.**
Evidence: the lag monitor's p99 is over a sliding 60 s window
(`backend/app/api/routes_diagnostics.py:152-153`, `:214-228`). The sampler reads it every 10 s,
so "two consecutive readings" (SPEC:730-731) share 50 of their 60 seconds: one stall that lifts
the p99 is seen by six readings in a row, and the rule debounces for 10 s, not a minute.
`store_slow` takes the p95 of "at least 5 probes" in 5 minutes at one probe per 30 s
(SPEC:736, :951-954): with 10 probes the p95 is the slowest probe, so a single 1.2 s answer flips
the verdict for five minutes. R1 (SPEC:1703) claims both as the defence against crying wolf.
Required change: loop checks need the p99 over threshold in readings at least 60 s apart (for
example two readings 60 s apart, or the p99 over a 3 minute window); `store_slow` needs at least
3 probes over 1,000 ms in the last 10, or the median over threshold. State the effective dwell
time of every check in a table and test each with an injected clock.

**4. Major. The second-process callout fires after every restart and every supervised update.**
Evidence: HEALTH-D13 and SPEC:1074-1075: the Console warns when it sees two instance ids within
5 minutes. A restart draws a new id (SPEC:1071), so an administrator who has just applied an
update (the Console reconnects through it, `webui/src/soc/AppShell.tsx:1202-1213`) is told that
"More than one backend process is answering". A34 tests only the positive case.
Required change: warn only when ids alternate (A, B, A within 5 minutes), or when two ids are
seen whose `started_at` are both older than the newest switch. A new id that replaces the old one
and stays is a restart: show "This server restarted at {time}; figures marked This process start
again." once, in the status panel's sentence, not as a warning. Add the restart case to A34.

**5. Major. The audit counters would count the Demo's, the trial shadow's and the replay's audit
writers, and the "real" audit block would mix them.**
Evidence: SPEC:845-849 puts a module-level `note_audit_write` in `AuditLogger.write_strict` and
`SqlAuditRepository.write_strict`. Other `AuditLogger` instances run in the same process:
`backend/app/engine/demo_runtime.py:233`, `backend/app/engine/runbook_trial_shadow.py:388-541`
(`ShadowAuditLogger`, a subclass) and `backend/app/engine/replay/stack.py:527`. While Demo mode is
on, `state.audit` is the Demo's (`backend/app/state.py:1303-1305`), so "Rows saved" in Demo is
mostly Demo rows, contradicting HEALTH-D12, and a failing isolated writer could raise
`audit_failing`, an Unhealthy check. The same applies to the hour ring's `llm_calls` series
(SPEC:897-901), which is not split by the Demo flag although the counters are.
Required change: count on the instance: `state._real_audit` gets the counter (a wrapper or an
attribute set in `AppState`), and only `state.control_audit` (`backend/app/state.py:1313-1315`)
feeds the block and the check. Split the ring's model-call series by the Demo flag. Add a test
that Demo, shadow and replay writes leave the block unchanged.

**6. Minor. The cache check promises a recovery that never happens.**
Evidence: `Cache.connect()` runs once and leaves `_redis = None` on failure
(`backend/app/cache.py:48-60`); nothing reconnects. Check 22's detail says the memory fallback is
used "until it answers" (SPEC:777); it never will before a restart.
Required change: detail "Enrichment results and notification de-duplication use this server's
memory until the backend restarts with the cache server reachable." Distinguish "never connected
since start" (`_redis is None`) from "errors in the last 15 minutes" (the error counter).

**7. Minor. A process started without background tasks would read Unhealthy.**
Evidence: `collection_stopped` (check 4) holds when the poller manager's task is not running; the
task starts only under `start_poller` (`backend/app/state.py:3793`, `:3805-3817`), and the
schedulers' `running` is false then too (`backend/app/state.py:3131-3141`). The part 1 sample
`runtime-health.real.json` (SPEC:1527) is built in that mode.
Required change: when the process runs without background tasks, report one note
`background_off` ("Background work is off in this process") and suppress `collection_stopped` and
the "Stopped" worker states. Make the sample reflect a running process.

**8. Minor. One fault raises two or three degraded checks in the AI family.**
Evidence: an unauthenticated provider produces `provider_unauthenticated` (check 11) and, once five
calls fail, `model_errors_high` (check 14); a missing key can add `ai_not_ready` (check 10). The
verdict sentence then reads "3 checks need attention" for one cause.
Required change: add precedence in the AI family as for memory, disk and loop: a provider check
suppresses `model_errors_high`; `ai_not_ready` suppresses `provider_unauthenticated` for the same
provider.

**9. Minor. The disk thresholds make a small volume permanently Unhealthy.**
Evidence: `DISK_UNHEALTHY` is "free under 2% **or** under 512 MiB" (SPEC:734). A 1 GiB artifacts
volume with 500 MiB free (49% free) reads Unhealthy for ever.
Required change: "under 2%, or under 512 MiB and under 20%".

**10. Minor. `chat_busy` reports a per-person refusal as the global limit.**
Evidence: `ChatTurnRegistry.acquire` raises `ChatTurnBusy("global")` or `ChatTurnBusy("user")`
(`backend/app/api/routes_chat.py:679-683`); check 36's detail names "The chat limit of {limit}
answers at once".
Required change: count refusals by reason; only `global` refusals feed `chat_busy`; per-person
refusals are a figure on the Chat row ("3 questions waited for the same person's earlier answers").

**11. Minor. Some states in the models cannot be derived, and some real states are missing.**
Evidence: `scheduler_health()` gives only `enabled`, `gated`, `running` and times
(`backend/app/state.py:3092-3142`), so "Running" and "Waiting" (SPEC:1277-1278) cannot be told
apart. Receivers also have `not_started` (`backend/app/engine/receiver_status.py:51-53`), absent
from `SourceRow.state`. The migration state has no `pending` (`backend/app/stores/sql/engine.py:52-59`).
Required change: one worker word for an enabled, ungated, live loop ("Running"); map
`not_started` to "Not started"; drop `pending`.

**12. Minor. Memory and processor readings need two corrections.**
Evidence: SPEC:933-940 reads cgroup files only at the root of `/sys/fs/cgroup`; on a host without
a private cgroup namespace (a systemd service) the limit lives under the path in
`/proc/self/cgroup`. `os.getloadavg()` (SPEC:359) is the host's load, not the container's.
Required change: resolve the cgroup path through `/proc/self/cgroup`; drop `load_1m` from the page
or label it "host load"; keep RSS against the limit but add the cgroup's own usage
(`memory.current`, v1 `memory.usage_in_bytes`) as a second line when it is readable.

---

## B. Security and grants

**13. Major. Check titles and details leak figures that another grant withholds.**
Evidence: HEALTH-D9 shows every check title to every reader and filters details only for
providers and source reasons (SPEC:662-666). But `budget_warning`'s title is "AI spend has passed
{pct} of today's budget" and `budget_reached` says the budget is spent (checks 21 and 34), while
`GET /api/budget/status` withholds `spent`, `fraction` **and** `band` from a caller without
`cost:view` (`backend/app/api/routes_models.py:1029`, `:1053-1059`). `audit_failing`'s detail
carries counts and the last saved time for a reader without `audit:view`; `investigations_waiting`
carries slot counts for a reader without `cases:read`. All six built-in roles hold these grants
(`backend/app/rbac/policy.py:439-528`), so the leak is to custom roles, which A3 exists to test.
Required change: every check declares the grant of the block it is computed from; for a viewer
without it, the title becomes the block's neutral title ("The AI budget needs attention", "Audit
writes need attention", "Investigations are waiting") and the detail is "Open {page} for the
detail." where the viewer may open it, else nothing. Extend A3 to assert no percentage, dollar
figure, audit count or slot count reaches a viewer without the grant.

**14. Major. Cache families are raw key segments: they would print the retired product prefix
and could print indicator values.**
Evidence: SPEC:837-842 takes "the first `:` segment of the unqualified key" and maps `notify` to
"notifications". No key starts with `notify`: notification keys start `tlsoc:notif:`
(`backend/app/notifications/dispatch.py:222`, `:260`), so the page would show a family "Tlsoc",
which breaks the naming contract in AGENTS.md section 1. Enrichment keys are `enrich:...`
(`backend/app/enrichment/dispatch.py:47`, `backend/app/tools/enrich.py:73`, `:133`); any future
key without a colon would make the family the whole key, an IP or a domain, shown to every
`settings:read` reader and, being a dotted name, passing the support scan (point 15).
Required change: a closed map of known prefixes to family ids (`enrich:` to `enrichment`,
`tlsoc:notif:dedup:` and `tlsoc:notif:rate:` to `notifications`), everything else `other`; never
store or return a raw segment. Test with a colon-free key holding a domain.

**15. Major. The support summary's final scan does not stop host names, and the spec says it
does.**
Evidence: the scan's alphabet `^[A-Za-z0-9 _.:+,()-]{0,96}$` (SPEC:1064-1067) admits
`es-prod-01.corp.example` and any dotted domain; only `://`, `@`, `/` and IP addresses are caught.
R7 (SPEC:1709) and HEALTH-D11 present the scan as the guard for "something new a later change
adds". A23's hostile host name is a source name, which is dropped by construction, so the test
passes without exercising the scan. Dict keys (`libraries`, families) are not said to be scanned.
Required change: replace the global alphabet with per-field patterns declared on
`HealthSupportSummary` (ids and enums from closed sets, `version` and library versions as
`^\d+(\.\d+){0,3}([a-z0-9.+-]{0,16})?$`, `commit_sha` hex, times ISO 8601, `platform` from a
closed set); any string field without a pattern fails a unit test at import; scan keys as well as
values. Add a hostile test that injects a dotted host name into a field that is not dropped by
construction (a worker id, a cadence, a library name).

**16. Minor. Exception text must never reach the page body, and no test says so.**
Evidence: unknown reasons and worker errors are "code-built" (SPEC:337-339), and A23 checks only
the support summary. Store and Redis exceptions routinely carry a DSN or URL (a PostgreSQL DSN
with a password in an `asyncpg` error, a Redis URL).
Required change: add a test that makes every sub-read raise an exception whose text holds a DSN
with a password, a URL and a host name, and asserts the whole `RuntimeHealth` body contains none
of them for every role.

**17. Minor. Library and interpreter versions go to every reader.**
Evidence: `ApplicationBlock.libraries` and `python_version` (SPEC:383-387) are visible with
`settings:read`, held by tier 1 analysts. The public build identity carries only the product
version (`backend/app/api/routes.py:413-438`).
Required change: show `libraries` and `python_version` only with `settings:manage`; the support
summary follows the same rule.

**18. Minor. `ai.spend` should need what the Budget card needs.**
Evidence: `GET /api/budget/status` needs `models:read` for the caps and `cost:view` for the spend
(`backend/app/api/routes_models.py:1032-1036`, `:1053`); 4.4 gates `ai.spend` on `cost:view` only.
Required change: `ai.spend` needs both; the caps alone (with `models:read`) may show without the
spend.

**19. Minor. Copy diagnostics is an export; decide its trail now.**
Evidence: HEALTH-D10 leaves it unaudited; the product audits every other export (the data export
and the audit export). Polling stays unaudited either way.
Required change: record one coalesced `health.support_copied` row per viewer per 10 minutes
through a `ViewRecorder` (`backend/app/audit/views.py:238-337`) and add it to
`event_categories.json`; or state in the Help Center that copying is not recorded. Q3 should be
closed in the spec, not left to the build.

---

## C. Contracts with LOGS and HUNT

**20. Major. LOGS adds read limiter counters to the source health rows and says HEALTH shows
them; HEALTH does not.**
Evidence: LOGS:37-38 and LOGS:460-463: `sources_health_rows` gains `read_limiter` (granted,
waited and refused per class over 60 minutes, `process_local: true`), "HEALTH shows it".
`SourceRow` (SPEC:425-441), the sources table (SPEC:1229-1235), the check catalogue and the support
summary have nothing for it.
Required change: add `reads_granted_1h`, `reads_waited_1h` and `reads_refused_1h` (sum and per
class) to `SourceRow`, a "Reads" column or second line on the row, a note check
`source_reads_refused` ("Reads from {n} sources were turned away in the last hour"), and a
fixture built from LOGS' exact field. Merge LOGS part 1 before HEALTH part 1, as LOGS:1365 says.

**21. Major. HUNT's daily review row does not fit HEALTH's worker model, so "the 6am one" would
show a raw string and no next run.**
Evidence: HUNT:889-894: the row's `cadence` is `"daily HH:MM {zone}"` and there is no
`next_run_at`. HEALTH maps closed cadence tokens to words (SPEC:1279-1282) and relies on
`next_run_at` (Q1, SPEC:1710), which HUNT has not adopted. A zone such as `Europe/London` holds
`/`, so the support summary would print `"redacted"` for the cadence. HUNT's `gated` also folds a
lost owner into "paused" with no reason.
Required change: agree one row shape in both specs before HEALTH part 1: `cadence: "daily"`,
`local_time: "06:00"`, `zone`, `next_run_at` (ISO UTC) and `paused_reason` (closed:
`demo`, `setup`, `kill_switch`, `owner_lost`, `manual`). HEALTH shows "Daily at 06:00
{zone} · next {time in the viewer's zone}" and "Paused: its owner can no longer run it". Add a
test that renders HUNT's exact row; the support summary carries `cadence` and `paused_reason`
only.

**22. Minor. The merge order disagrees with the sibling specs.**
Evidence: HEALTH says it merges last for `routes_chat.py` and `AppShell.tsx` (SPEC:1504-1506);
LOGS:1365 and CHATUI:1098 fix "LOGS part 1, then HUNT, then HEALTH, then CHATUI and REL". LOGS:1377
says HEALTH only reads `state.py`; HEALTH edits it (SPEC:1474).
Required change: adopt the shared order; list the `state.py` lines in LOGS' table too.

**23. Minor. Generated files must be regenerated in each part, not only at integration.**
Evidence: SPEC:1507-1508 regenerates the OpenAPI types and the console map "once on the merged
tree", yet each part is "committable alone". `settings:health` must exist in
`backend/app/knowledge/console_map.json` for `ask-topics.contract.test.ts`
(`webui/src/soc/components/ask-topics.ts:1-9`, `:36-38`), and `check:types` fails on an
ungenerated route.
Required change: part 1 runs `npm run gen:types`; part 2 runs `npm run gen:console-map` and
`scripts/build_app_knowledge.py`; integration regenerates once more.

---

## D. Design

**24. Major. The page repeats itself and does not scan; replace the KPI strip with a subsystem
strip.**
Evidence: every KPI tile repeats a group row: Uptime (also the panel sentence "Running 3 d 4 h"
and the Started row, three times), Memory, Processor, Event loop delay, Model calls and AI spend
(SPEC:1176-1183 against :1201-1252). ui-standard says a fact has one home
(`docs/development/ui-standard.md:874`). The groups were drawn as a two-column grid from a 60rem
section (SPEC:1116-1118), but at 1440 px the full-width Settings section is about 54.5rem (the
before screenshot: section from x 544 to the rule at x 1416), so the page is one column of eight
panels and about 70 rows, roughly 4,000 px, with no way to see which group holds the trouble
without scrolling. As drawn it is a settings form of read-only rows, which is correct but not
sleek.
Required change:
- Replace the six-number strip with one `KpiStrip` of eight subsystem tiles (Application, State
  store, Sources, AI and models, Background work, Live updates, Caches, Audit trail), each with
  the subsystem's state word (OK, Needs attention, Failed, Not measured, Hidden for your role) and
  one context line that is the most telling figure ("2 of 6 sources failing", "p95 4 ms",
  "128 calls, 2 failed"). A tile is a link to its group (focus moves to the group heading); only
  a Failed tile is red, with the word. Keep at most eight tiles so it stays one row from 64rem.
- Give each group the same state word in its action slot, so a scroll down the page reads as a
  checklist.
- Drop the uptime sentence; Uptime lives in the Application group.
- Keep groups in one column below 75rem of section width (the 1440 case) and make the long ones
  compact: the sources and workers tables first, the static rows (Python, libraries, limits) in
  a closed "Details" disclosure at the end of Application.
- Add a mockup at 1440 and 390 px, light and dark, to the spec before part 2 starts.

**25. Major. Two surfaces now say "Healthy" and "Degraded" and mean different things, and the new
link joins them.**
Evidence: the top bar pill says "Healthy" when the store answers and `/api/health` names no
degradation code (`webui/src/soc/AppShell.tsx:420-516`, "Healthy" at `:496`, "Degraded" at
`:483`); those codes are only corpus and provider states (`backend/app/api/routes.py:309-355`).
The Health page says Degraded for a failing source, a full disk or a slow store. With HEALTH-D17
an administrator clicks "Open Health" from a green "Healthy" pill and lands on "Degraded". The pill
says "In-memory store" (muted) where the page says Degraded (check 8). In Demo the pill is not
drawn at all (`webui/src/soc/AppShell.tsx:1239`), so the link is unreachable there.
Required change: keep the pill's anonymous contract, but change its popover: title "State store
and knowledge" for the store states, the sentence "This covers the state store and the knowledge
corpus. Health checks {n} more." and the link "Open Health for every check". On the page, show
the pill's reading as the first line of the State store group so the two can be compared. Record
the difference in the Help Center.

**26. Minor. The trends show a shape with no value, and the processor reading is easy to misread.**
Evidence: 96 by 24 px lines with no axis or label (SPEC:1330-1339); the value beside them is the
current one, so a sighted reader cannot tell a peak of 430 MB from 4.3 GB. "12% · 2 cores"
(SPEC:1203) is 12% of one core, which most readers take as 12% of capacity.
Required change: print the window's highest value as a 12px muted label at the trend's end
("max 430 MB"); write processor as "0.12 of 2 cores" or "6% of 2 cores".

**27. Minor. "Ask about this" on Health opens a chat that cannot read health.**
Evidence: every section title row carries "Ask about this" with `settings:<id>`
(`webui/src/soc/pages/Settings.tsx:743`, `webui/src/soc/pages/settings/primitives.tsx:178-180`);
chat has no health tool this round (SPEC:65-66, Q4). An operator who asks "why is it degraded?"
gets Help Center prose.
Required change: either omit `askTopic` for `health` this round, or make the console map entry's
templated question "What does the Health page show?" and say in the Help Center that chat does
not read the figures yet.

**28. Minor. The verdict is a composite, and the existing diagnostics surface says it has none.**
Evidence: `GET /api/diagnostics/health` states "There is no composite health score, only the two
counts" (`backend/app/api/routes_diagnostics.py:2125-2127`). HEALTH-D3 cites that endpoint's
honesty contract while adding a three-word composite.
Required change: say in HEALTH-D3 why a verdict is acceptable here (three words, every reason
listed, notes never change it, no number), and keep the Agent effectiveness diagnostics free of
the verdict.

---

## E. States and copy

**29. Minor. Several states have no copy.**
Evidence and required copy:
- Sources group without `sources:read` (rows `null`, SPEC:460): the counts rows stay; under them
  "The source list needs access to Sources."
- Investigation runtime without `models:read` (`runtime_provider` `null`, SPEC:505): "Ready" or
  "No usable key (open Models for the provider)".
- Collection with no enabled pull source (push only): "No pull sources · receivers collect on
  their own".
- `503 health_unavailable`: the error state says "The backend did not answer" (SPEC:1364), which is
  false for a 503; use "Health could not be assembled. The backend recorded the error."
- A planned update in progress (`deploymentUpgrade.connection === 'reconnecting'`,
  `webui/src/soc/AppShell.tsx:1202`): "Reconnecting after a planned update. Figures will return
  when the backend is back." instead of the refresh-failed warning.
- Workers table with no rows (a custom deployment) and the jobs block with zero of everything:
  "No background workers in this process" and "No jobs in the last 24 hours".

**30. Minor. "Checked 10:42:05" has no zone.**
Evidence: SPEC:1154-1155 uses `TimeText` with seconds; the `clock` kind is only for a column whose
header names the zone (`webui/src/soc/components/TimeText.tsx:5-12`).
Required change: `kind="event"` ("Checked 2026-12-16 10:42:05 UTC" in the viewer's zone) or a
relative reading with the full instant for screen readers ("Checked 4 s ago").

---

## F. Accessibility, keyboard, phone and layout shift

**31. Minor. Keyboard and screen reader gaps.**
Evidence and required change:
- Every problem row's link is named "View" (SPEC:1160-1161); give it a visually hidden suffix
  ("View State store").
- "Show {n} more notes" needs `aria-expanded` and `aria-controls`.
- Focus moves to a group's `h3` with `tabIndex={-1}` (SPEC:1380-1382), but `SettingsGroup` renders
  its own `h3` with no way to pass it (`webui/src/soc/pages/settings/primitives.tsx:324-345`).
  Either list `primitives.tsx` as an edit (a `headingRef` or `headingTabIndex` prop) or move focus
  to the group container, which is a labelled `role="group"`.

**32. Minor. The phone layout is specified only for the sources table.**
Evidence: SPEC:1386-1393 turns the sources table into `ListRows`; the workers table, the "Ask about
this" control in the title row and the per-row trend placement are not described.
Required change: workers become `ListRows` (worker and state word on line one, schedule and last
success on line two); "Ask about this" stays on the title line and the three controls wrap under
it; trends sit under the value at 72 by 20 px. Add 390 px screenshots of the status panel with
three problems and of the Background group.

**33. Minor. Refreshes can shift the page, and the budget only measures the first load.**
Evidence: the refresh-failed warning and the second-process callout are inserted above the status
panel (SPEC:1365, :1166-1168); the spend tile is removed when `ai.spend` turns `null` mid-session
(SPEC:1172-1174, and SPEC:871 makes a failed budget read `null` for every viewer), which changes
the strip's cell count that ui-standard tunes dividers to
(`docs/development/ui-standard.md:2066-2075`). A31 and the measurement measure only the first load.
Required change: keep tiles in place and show "Not measured" instead of removing one; put the
refresh status in the title row's "Checked" line ("Last refresh failed at {time}; showing figures
from {time}") rather than inserting a callout; extend the measurement to a refresh that fails and
one that turns spend `null`, budget 0.01.

---

## G. Code facts

**34. Minor. The Settings section metadata is not in the entry chunk.**
Evidence: the palette is lazy (`webui/src/soc/AppShell.tsx:102-104`) and a test asserts the
metadata stays off first paint (`webui/src/soc/__tests__/bundle-first-paint.test.ts:372-393`).
SPEC:282 ("In the entry chunk through the command palette") and HEALTH-D17's fallback ("the
metadata keywords trimmed second") rest on the old docstring of
`webui/src/soc/pages/settings/settings-sections-meta.ts:1-21`.
Required change: budget the 600 B for the popover link only; drop the keyword trimming; A40 checks
the meta marker stays out of the entry as today.

**35. Minor. Smaller wrong or missing facts.**
- `state.jobs` already exposes the store (`backend/app/state.py:645-647`); no `jobs_store` property.
- The bus already counts drops per subscriber in `offer()` (`backend/app/realtime.py:252-257`);
  note the cumulative counter there instead of repeating the check before each call.
- "View rows dropped" sums two recorders; the log event and case events recorders have their own
  (`backend/app/api/routes_log_event.py:111`, `backend/app/api/routes_case_events.py:146`). Sum all
  four or say which two.
- `HEALTH_LINKS` (SPEC:741-743) lacks `#/settings?s=general`, which check 31 uses.
- HEALTH-D1's list of the `organization` sections omits Branding, Advanced, All settings and
  Experimental & Demo, and every one of them is gated on `settings:manage` or narrower
  (`webui/src/soc/pages/settings/settings-sections-meta.ts:499-603`): an analyst will see an
  Organization group holding only Health. Say so and check the rail reads well that way.
- `worker_failing` for `baseline_producer` should link to `#/baseline`, and `campaign_correlation`
  to `#/campaigns` (`webui/src/soc/registry.tsx:297`, `:412`), not the background anchor.
- `JobStore.status_counts` decodes the whole registry document, which may hold up to
  `MAX_REGISTRY_PARAM_BYTES` of parameters (`backend/app/stores/jobs.py:40-42`, `:486-489`), on
  the event loop every 15 s on a cache miss; time it in part 1 and move the decode off the loop if
  it exceeds 5 ms.
- The gateway note follows `self._usage.write(doc)` too (`backend/app/llm/gateway.py:1480-1483`),
  which may swallow a failure, so "counts only recorded calls" holds only on the strict path; say
  so.

---

## H. Tests

**36. Major. The tests would not catch drift in the producers Health reads.**
Evidence: A4 to A9 run over `HealthSnapshot` builders (SPEC:1601-1602); nothing ties the snapshot
to the real shapes of `scheduler_health()` (`backend/app/state.py:3092-3142`), the source health
rows and their enrichment (`backend/app/api/routes.py:1885-1928`), `receiver_status`, the
provider snapshot (`backend/app/llm/provider_health.py:333-363`) or the budget status
(`backend/app/engine/budget.py:158-183`). A17's `sys.getsizeof` is shallow. A26 measures the
payload on the seeded Demo only, and no bound is set on `sources.rows`.
Required change: add producer contract tests that build each block from the real producer
(a failing source through `sources_health_rows` and `enrich_health_rows`, a failing tuner through
`_scheduler_failure`, a provider through `ProviderHealth.record_*`, HUNT's and LOGS' exact rows
from points 20 and 21); add the restart case of point 4, the Demo audit case of point 5, the
no-viewer case of point 1, the viewer-zone case of point 2 and the grant cases of point 13;
measure the sampler with `tracemalloc`; bound `rows` server side (50, failing first, with
`rows_total`) and test the payload with 200 sources and 12 roles.

---

## I. Scope, missing signals and release lines

**37. Major. "All stats of the application running" leaves out the API itself and notification
delivery.**
Evidence: the page has model calls, live updates, cache and audit, but nothing about HTTP
requests (rate, server errors, latency), the most basic sign that the application is serving, and
nothing about notification sends, which an operator relies on to hear about cases. Both have a
cheap seam: every request passes `RequestIdMiddleware` (`backend/app/middleware/request_id.py:76`,
`backend/app/main.py:147`), and every channel send returns `ok`
(`backend/app/notifications/dispatch.py:300-310`).
Required change: add `MinuteCounters` for requests by status class and a latency histogram in
the request middleware (excluding `/api/events` and `/api/health*`), shown as an "API" row group
in Application with a trend and a degraded check `api_errors_high` (at least 20 requests and 5% or
more 5xx over 15 minutes); count channel sends and failures by channel type with a degraded check
`notifications_failing` ("{n} of {m} notifications failed in the last hour"). If the scope does not
fit, record both as the first follow-ups in section 11 and in the known limitations.

**38. Minor. The two parts are heavy; name the cut line.**
Evidence: about 1,500 and 1,700 lines of code with 1,100 and 900 of tests (SPEC:1515-1546), 41
checks, eight groups, two rings, a support summary and a measurement script.
Required change: order part 2 so it can stop cleanly: P0 the status panel, the subsystem strip
and the groups with their states; P1 the hour trends; P2 the day ring, Copy diagnostics and the
second-process logic. Point 24 removes the duplicated strip, which saves work.

**39. Minor. The lines handed to REL are incomplete.**
Evidence: AGENTS.md section 4 counts "53 `routes_*.py` feature routers" and lists engine modules;
`docs/TROUBLESHOOTING.md` is the companion troubleshooting page named in AGENTS.md section 1,
beside `docs/operations/troubleshooting.md` (SPEC:1667).
Required change: hand REL the router count (54), the new modules for AGENTS.md section 4
(`engine/runtime_health.py`, `engine/health_assess.py`, `models_health.py`,
`api/routes_health.py`), a line for `docs/TROUBLESHOOTING.md`, and a known limitation for the top
bar and the page reading health differently (point 25) if the popover change is not made.

**40. Minor. Unhealthy on a single reading of memory is strong; say what the operator does.**
Evidence: `memory_critical` and `disk_critical` (checks 5 and 6) are Unhealthy with no action
sentence beyond the figures (SPEC:753-754).
Required change: add the action to each detail ("Restart the backend or raise its memory limit";
"Free space on the data volume or move job artifacts").

**41. Minor. HEALTH-D16 is a fragile change for little gain.**
Evidence: the preferences failure branch returns before the rail renders
(`webui/src/soc/pages/Settings.tsx:641-653`), and the hooks above it must not move
(`webui/src/soc/pages/Settings.tsx:563-571`). When `GET /api/settings` fails, the health route on
the same backend usually fails too.
Required change: keep it only if it renders Health without the rail and without changing hook
order, and test that a preferences failure with a working health route shows both; otherwise drop
HEALTH-D16 and put "Settings could not load: open Health" in the existing error's description
with a link.

---

## Points the build should keep

- One server-assembled read with a 5 s single-flight cache and no side effects (HEALTH-D2,
  HEALTH-D14), and the spies in A10.
- The gateway hook after the one ledger write, fail-open, with no new row (#6).
- Unknowns listed apart from problems, and "Not measured" never shown as zero.
- No new configuration, storage, topic or dependency (R20-D1).
