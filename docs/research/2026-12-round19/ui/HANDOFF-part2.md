# Round 19 UIX: hand-off from part 1 to part 2

Part 1 built the backend (UIX SPEC 4.1 to 4.5, the 7.1 tests) and the whole P0 list of SPEC section 10, (a) to (g),
on branch `r19/uix` from `c7088cbd`, one commit per item. Part 2 owns P1, (h) to (n), and the records UIX hands to
INT and REC. This file says what exists, the exact wire shapes with samples from the seeded Demo, the error codes
with their sentences, every place the build differs from the SPEC and why, what was cut, and what part 2 must do.

## 1. What exists

| Commit | Item | What it holds |
|---|---|---|
| `a0f23542` | Part 1 | `GET /api/nav/counts`, Knowledge case labels on `GET /api/rag/documents`, sentence-case persona labels, `modified_builtin_roles` on `GET /api/roles`, the Demo Inbox seed, 45 backend tests, five samples |
| `4abe758c`, `ed60f935` | P0 (a) | `measure-smoothness.mjs` and its before run on the UIX base (`MEASURE.md`) |
| `84de7b1c` | P0 (b) | 5.15: the solid `accent-bar` colour, the odd last strip tile spanning two columns on a phone, the enter-only route transition (no `AnimatePresence`, no exit) |
| `f5dd1328` | P0 (c) | 5.1: the neutral release chip, the source notice and "Updates unavailable" with its Why inside the release popover, the Approvals rail count, the breadcrumb leaf |
| `0e296c7c` | P0 (d) | 5.2 and 5.3: `CaseStatus` and `SeverityWord` on Cases and Standup, the loading geometry (the strip always rendered, `LoadingNumeral`), one Demo line |
| `15074bf6` | P0 (e) | 5.7 and 5.8: one range picker on Audit and Entity investigation, calendar bounds resolved in the viewer's zone, the Appearance zone on Audit with the one-time migration, the inspector on `SideSheet kind="inspector"`, `useRowPad` on Audit rows |
| `2425d38c` | P0 (f) | 5.13: `RuleLink target="block"`, used by Auto-tuning |
| this commit | P0 (g) | The after run in `MEASURE.md`, the Cases first-load fix the run found (CLS 0.0241 to 0), the script's custom range overlay opener, and this hand-off |

New modules part 2 can use:

- `webui/src/soc/nav-counts/count.ts` (`setNavCounts`, `clearNavCounts`, `useNavCount(key, allowed)`,
  `requestNavCountsRefresh()`), `nav-counts/poll.ts` (60 s poll while the tab is visible, stops on 401 or 403),
  `webui/src/lib/api-nav.ts` (`fetchNavCounts`). Only `approvals` is counted (SPEC 11).
- `webui/src/soc/components/LoadingNumeral.tsx`, `components/strip-density.ts` (`useStripDensity`),
  `soc/hooks/useDelayedFlag.ts`, `soc/hooks/useRowPad.ts` (`'py-1'` for a compact table, else `''`; append it last).
- `webui/src/soc/components/ReleaseDetails.tsx`: the release popover body, its own lazy chunk.
- `RuleLink` prop `target?: 'inline' | 'block'`.
- `AuditExportDialog` prop `zone?: ViewerZone`; `audit-model.ts` exports `isRoundedBound`, `serverBounds`,
  `LEGACY_TIMEZONE_STORAGE_KEY`, and `rangePhrase`, `rangeLabel` and `absoluteRange` take a zone.
- Backend: `backend/app/api/routes_nav.py`, `backend/app/api/case_labels.py`, `backend/app/engine/demo_inbox.py`.

## 2. Wire shapes (samples from the seeded Demo, `samples/`)

### 2.1 `GET /api/nav/counts` (`samples/nav-counts.json`)

Grant `proposals:read`. Never audited, never sweeps expired proposals, Demo-aware (reads the Demo queue while Demo is
on).

```json
{ "approvals": 2 }
```

`approvals` counts pending and applying proposals as the Approvals page lists them (lapsed ones read as expired and are
not counted). A store or KV read that fails answers `{"approvals": 0}` with 200, never an error.

| Status | Body | When | Console |
|---|---|---|---|
| 401 | `{"detail": "authentication required"}` | no session | the poller clears the count and stops |
| 403 | `{"detail": "permission denied: proposals:read"}` | no `proposals:read` | the poller clears the count and stops; the rail never asks without the grant |

### 2.2 `GET /api/rag/documents` (`samples/rag-documents.json`)

Each resolved-case document gains two keys; other documents carry neither.

```json
{
  "document_id": "resolved_case:demo-tune-00000539-0000",
  "title": "resolved_case:demo-tune-00000539-0000",
  "source": "resolved_case",
  "chunk_count": 1,
  "embedding_model": "text-embedding-3-small",
  "dim": 256,
  "added_at": "",
  "tags": [],
  "case_label": "CASE-000048",
  "case_closed_at": "2026-12-13T03:45:54.502000Z"
}
```

`case_label` is the case number, or `null` when the case has none, the viewer lacks `cases:read`, row scope hides the
case, the case is not among the 200 most recently updated closed cases, or the 300 ms read deadline passed (then every
label is `null` for that response). `case_closed_at` is ISO 8601 with `Z`, or `null` under the same conditions. The
Demo response held 70 documents, 56 resolved cases, all labelled. Knowledge (part 2, item (j)) renders the label as
plain text and falls back to "Resolved case".

### 2.3 `GET /api/roles` (`samples/roles-default.json`)

Adds `modified_builtin_roles: string[]` next to `matrix`: the built-in roles whose stored grants differ from the
default matrix (empty action lists ignored). `[]` on a fresh install. Roles (item (k)) shows "Modified" for these.

### 2.4 Personas (`samples/personas.json`)

Labels are sentence case: Generalist analyst, Cloud identity analyst, Identity and access analyst, Web application
analyst, Network and reconnaissance analyst, Data protection analyst, Malware and EDR analyst, Threat intelligence
analyst. Ids are unchanged.

### 2.5 Demo Inbox (`samples/demo-inbox.json`, `GET /api/notifications/inbox`)

Turning Demo on seeds four items per recipient (at most 50 recipients; `default` with auth off), newest first:
`case_escalated` "CASE-000014 was escalated" (unseen), `mention` "A teammate mentioned you on CASE-000005" (unseen),
`assignment` "CASE-000004 was assigned to you" (seen), `system` "Demo mode is on" (read). Ids are
`ntf-demo-{seed}-{n}-{recipient}`, `ref` is `{"demo": true}`, titles are cut at 80 characters with an ellipsis, and
event-role cases are skipped. One `fanout` call writes them.

As built after the Round 19 integration review (DEMO-7), the seeded Demo shows three items per account with auth on,
newest first: `system` "Demo mode is on" (read, at the enable instant), `mention` "farhan.qureshi mentioned you on
CASE-000005" (unseen, a real thread message whose `ref` carries `message_id`) and `case_escalated` "CASE-000014 was
escalated" (unseen, dated at its escalation). With auth off there is no mention. An assignment item goes only to an
account that owns a seeded open case, so the stock Demo has none. `samples/demo-inbox.json` is the as-built capture
and SPEC 4.4 has the rules.

## 3. Deviations from the SPEC, with reasons

1. **The release popover body is a lazy module** (`components/ReleaseDetails.tsx`), not `UpstreamSourceNoticeSection`
   inside `AppShell.tsx`. Inline, the shell grew the entry chunk by 1,401 B (319,504 B, over the 318,986 B budget);
   lazy, it measured 314,817 B after (c) and 314,907 B after (g) (stamped). It is warmed on pointer enter and focus of
   the chip, with a labelled Suspense fallback.
2. **`systemUpdateUnavailableCause`** is derived from `systemUpdateTriggerPresentation(...).label === 'Updates
   unavailable'` rather than a second copy of the cause rules, so the row and the old trigger cannot disagree.
3. **The nav-count poller listens for `visibilitychange` on `window`**, not `document`: an existing
   `nav.behaviour` test counts the document's listeners. The event bubbles to `window`, so behaviour is the same.
4. **`poll.ts` reads an error's status by shape** (`status` 401 or 403), not `instanceof ApiError`: many tests mock
   `@/lib/api` without the class.
5. **Severity word contrast pairs are their own gate kind** (`severity-word` in `webui/scripts/gate-contrast.mjs`),
   so the Overview panels' pair-count test keeps its number. The gate now checks 270 axes.
6. **The measurement script's reduced-motion rule** is "a transform must not change between two frames" (a static
   centring `translate` on the palette is allowed) plus "no CSS transform animation", not "no transform at all",
   which flagged the palette falsely.
7. **`navTime` in `router.tsx`** accepts the calendar rounding with the exact line EVT wrote
   (`now(-\d{1,5}[smhdwM])?(\/[smhdwM])?`), byte-identical, so `r19/evt` and `r19/uix` merge without a conflict.
   Audit needs it for `from=now-1d/d`. The entry budget counts it once.
8. **The Audit zone migration notice** is a `Callout intent="warning"` with the two buttons in `action`: `Callout`
   has no info intent (`warning`, `error`, `intro`), and `intro` needs a dismissal id the SPEC does not name.
9. **The Audit Demo line** reads "Demo mode: Agent activity is demo data; sign-ins and settings changes are real."
   (the SPEC's sentence after `DemoNotice`'s "Demo mode:" label, so the capital A stays).
10. **The Audit export dialog** gets the viewer's zone (`zone` prop), so an export of "Yesterday" counts the same
    window the list shows. The dialog still states its window in UTC, as the file does.
11. **`RuleLink target="block"`** is `block px-0 py-1` (keeps the old zero horizontal padding). A value that opens
    nothing keeps `block` on its span.
12. **The Audit log Help Center bullet is short on purpose**: a longer one moved "How do I search the audit log?" off
    the Finding events section in the knowledge corpus (`tests/test_app_knowledge.py`, two tests).
13. **Cases holds its filter band and Demo line through a first load** (found by the after run, not in the SPEC):
    the band no longer waits for the first page (`pageEmpty` is gone), and the Demo line shows while Demo is on
    and the first page loads (`demoRows || (firstLoad && demoActive)`), so the table no longer moves 70 px when
    the rows land.
14. **Entity investigation's empty press** keeps its existing sentence "Enter a ip value to investigate." (the SPEC
    says the path stays as it is); "an IP" would be the better wording if part 2 touches the copy.

## 4. What was cut and why

Nothing from P0: axe is 0 on every page and measured overlay in both themes, and reduced motion is clean. The (g)
after run in `MEASURE.md` ("Reading the remaining failures") lists every UIX line still over a budget, each with
its owner. Open UIX items found by the run, for part 2:

- **Cases at scale, CLS 0.033**: the "Showing the newest 200 of 2,000 cases" warning appears above the queue with
  the first page and moves it 86 px. Move it into the queue panel's header row, or hold its line while the first
  page loads when the store is large (item (i)).
- **Cases in the Demo column** sits at the budget line under the shared load (route header 107 to 115 ms against
  100, INP 112 to 128 ms against 120); re-measure on an idle machine before changing code.
- **"Loading Cases"**: `DataTable`'s loading title is `Loading ${ariaLabel}`, so every table reads its label in
  title case ("Loading Cases"); the header says "Loading cases". A sentence-case form belongs with the spelling
  guard (item (m)).
- Overview, Knowledge, Agent effectiveness (CLS 0.138 to 0.155) and Roles (CLS 0.087) are items (i), (j), (l)
  and (k).

## 5. What part 2 must do

In SPEC section 10 order, each a commit:

- **(h)** Team range and days mode (5.6): `TeamRangeControl.tsx` deleted, the shared picker with `calendar` and
  `custom` in days mode.
- **(i)** Overview and Metrics loading (the strip always rendered, as Cases now does with `LoadingNumeral` and
  `useStripDensity`), the Overview phone strip, drill-down.
- **(j)** Knowledge (render `case_label` and `case_closed_at` from 2.2; "Resolved case" without a label), Memory,
  Models, Tuning filters (one `FilterBar`, "Search rules", a primary `Select` "State"), Baseline, Campaigns.
- **(k)** What's new, Inbox (the Demo items in 2.5), Approvals (call `requestNavCountsRefresh()` after any new decide
  path; the page already does after decide and bulk), Roles ("Modified" from 2.3), Users, Docs.
- **(l)** Rule sheet ranges and density (its lists use `RuleLink target="block"`), dashboards, chat files,
  Effectiveness dates, relative times.
- **(m)** Count the console grammar ratchet down (`webui/src/soc/__tests__/guard-allow/UIX.json`; lower each entry in
  the same change and delete it at 0); the spelling and relative-time guards.
- **(n)** Help Center pages, `npm run gen:console-map`, `scripts/build_app_knowledge.py` (keep
  `tests/test_app_knowledge.py` green), screenshots, `AS-BUILT.md`.

Before each commit: the touched Vitest files, `npm run lint` on changed files, `npx tsc --noEmit`, and a stamped
`npm run build:app` with `REQUIRE_DIST_BUILD=1 npx vitest run src/soc/__tests__/bundle-first-paint.test.ts` whenever
the shell, the router or a shared entry module changes (UIX's entry allocation is 250 B; it stands at 3,196 B under the
base now).

## 6. For INT and REC

Known to break, not UIX's files to fix (SPEC 5.15, 7.1, 11):

- `backend/tests/test_docs_round16_integration.py::test_the_api_reference_counts_every_path_of_the_openapi_snapshot`
  (one more API path, `/api/nav/counts`).
- `backend/tests/test_docs_round13_records.py` router counts (`routes_nav.py` is one more feature router) and
  `test_the_start_here_records_name_the_newest_round` (pre-existing: the records name Round 18).

Docs UIX changed (REC keeps them in step): `docs/administration/audit-log.md` (time range, Time column),
`docs/administration/settings.md` and `docs/operations/upgrades.md` (the source notice and "Updates unavailable" now in
the release popover). Generated: `backend/app/knowledge/app_docs.json` and `manifest.json` (1,187 chunks),
`webui/openapi.json` and `webui/src/lib/api-types.gen.ts` (no drift).

Not edited (REC's): `Journal.md`, `CHANGELOG.md`, `docs/releases/**`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`.
AGENTS.md section 4 needs `routes_nav.py`, `case_labels.py`, `engine/demo_inbox.py`, `nav-counts/`, `SeverityWord`,
`LoadingNumeral`, `strip-density`, `useDelayedFlag`, `useRowPad` and `ReleaseDetails`; section 8's "A separate amber
source notice" sentence is now a section of the release badge's popover.

Proposals for `docs/development/ui-standard.md` (UIF owns it): a standalone link in a row uses `RuleLink
target="block"` or another 24px box; a page whose times follow the viewer's zone writes the zone through `@/lib/time`
and never keeps its own zone key.
