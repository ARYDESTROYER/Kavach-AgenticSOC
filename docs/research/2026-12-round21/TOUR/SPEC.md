# R21-TOUR: guided tours

Package R21-TOUR of Agentic SOC Round 21, version 0.2.2 Testing candidate. Specification for the
builder, revision 2 (after the independent critique in `CRITIQUE.md`; every item is answered in
section 17). Sources: the round plan (sections 2.6, 3 D18, 5.2 R21-TOUR, 5.3, 5.5, 5.6, 5.9 item 6),
the research note TOUR, the other Round 21 specifications (UIL, UIG1, UIG2, SRC, KGD, RBT, RBS) and
the code at `dfbcd6bf` (`origin/Testing`). Every code claim below was read in that tree; every Demo
claim was read on the shared seeded Demo with GET requests only. The entry figures in section 11
were measured on a scratch copy of that tree with prototypes of the gate and the request store
(nothing was committed).

Decisions are numbered TOUR-D1 onwards. Words in **bold** are Console copy. The engine copy
(sections 5 and 6.10) is final. The step copy of the seven tours (sections 6.3 to 6.9) is a
**draft resolved in the part 2 anchor audit**: each step names the package and fact it depends on,
and the audit checks every quoted label against the integrated tree before the copy is frozen
(TOUR-D23).

---

## 0. Summary

The Console explains itself through the setup wizard, the Help Center, What's new, page help tips
and Demo mode, but nothing shows a person where things are inside the live product. R21-TOUR adds
**guided tours**: short, non-modal coach marks that point at real controls, one step at a time.

1. A small lazy tour engine on Console tokens (no new dependency): a pure runner, a pure planner,
   a pure placement function, an anchor resolver, a step card (a portalled card on desktop, a
   bottom sheet on phones and at high zoom), and a spotlight ring with a light dim on desktop. The
   step is never a Radix layer, so it takes no page shortcut and no Escape away from the page.
2. Seven tours written as data: **Get to know the Console**, **Triage a case**, **Ask the
   assistant**, **Search logs**, **Connect and test a source**, **Work with runbooks** and
   **Hunts and the daily review**, each at most six steps, each step with its grant, Demo and phone
   variant, and its dependencies on this round's packages.
3. Pull first. Tours start from the Help Center, search (Ctrl+K), the help tip of Logs, Sources,
   Runbooks and Hunts, Case Manager, the Chat prompt library and a What's new highlight. A new
   account is offered the Console tour in a toast, at most three times, never in a browser tab
   where What's new opened and never on Chat; existing accounts are never offered a tour.
4. Per-person state is three keys in the existing `user_prefs` document: `tours_seen` (finished
   tours, audited like the What's new acknowledgement), `tours_offer` (the one-time offer) and
   `tours_auto` (the personal switch **Offer guided tours**).
5. First paint carries only a folded `OnboardingGate` (the What's new gate, the tour host and the
   tour request store in one module, two Suspense boundaries): measured +337 B against the 350 B
   allowance, with a measured fallback at +264 B. No router key, no Demo chip item, no AppShell
   change.

No model call, no log read, no new route, no new KV namespace, index, table, mapping or realtime
frame, no new dependency. Built in two parts: the engine and state first, the tours and entry points
last, against the integrated tree.

---

## 1. Scope and non-scope

**User ask served:** item 6, "A guided tour as well please." Plan decision D18 (offered
automatically once to new accounts only; existing accounts reach it through What's new, the Help
Center, the palette and page help; `tours_seen` audited; ring plus light dim on desktop, ring only on
phones and in forced colours; engine plus seven tours, written last). Also D10 (the loading rules L1
to L12 apply), D17 (Browse connectors in Demo, which the Sources tour points at), plan 2.6 item 1
(the tour covers Browse connectors and presets, **Where do I find this?**, the selection method on
the Response tab and In trial entries in Start runbook) and the entry ledger (plan 5.5, TOUR at most
350 B).

**In scope**

* Backend: three `UserPrefs.misc` keys with normalisers; `tours_seen` in the audited key list; the
  offer stamp on every new account and on the first setup completion.
* Console engine: `webui/src/soc/tours/**` (catalogue, planner, runner, placement, anchor resolver,
  step card, phone sheet, spotlight, offer, entry helpers), `webui/src/soc/onboarding.ts` (helpers
  shared with What's new), the request store and the folded entry gate in
  `webui/src/soc/whats-new/WhatsNewGate.tsx`.
* Seven tour definitions and their `data-tour` anchors on the integrated tree.
* Entry points: the Help Center **Guided tours** panel, a **Guided tours** group in the command
  palette, help tip footers (Logs, Sources, Runbooks, Hunts), Case Manager (help tip, view menu,
  About dialog, empty pane), the Chat prompt library under **Learn the app**, What's new highlights
  with a `tour`, and the offer toast.
* The personal switch **Offer guided tours** in Settings, Account, Appearance.
* One key exemption in the case view: Alt+1 to Alt+6 and `]` pressed inside a tour step reach the
  open case (TOUR-D25).
* `scripts/build_release_notes.py` learns the optional highlight field `tour`.
* Help Center page **Guided tours**, reference rows, the UI standard section, the measurement script.

**Out of scope (and where it goes)**

* A `tour` deep link in the router (TOUR-D6), and so tour links from the installed Help Center:
  ROADMAP. This drops the "one-shot `tour` router key" of plan 5.2; the orchestrator signs off the
  deviation (section 4.3).
* A tour item in the Demo chip popover (TOUR-D6): dropped for entry bytes, as plan 5.5 allows.
* Hotspot beacons, a getting-started checklist for administrators, per-step analytics: ROADMAP.
* A tour step inside the Add source flow, the Browse connectors sheet or a source's Configuration
  tab (the tour would have to open them): the Sources tour names **Where do I find this?** and
  vendor presets in its copy instead (TOUR-D8).
* Screen reader passes with NVDA and VoiceOver: cannot run in the sandbox; a known limitation
  unless done on a real machine (section 13).

---

## 2. Corrections to the research

| Note | Claim | What the code says | Consequence here |
|---|---|---|---|
| TOUR T1 step 2 (and PLAN 2.6) | Navigation has four groups | `registry.tsx` `FEATURE_GROUPS`: Overview, Triage, Intelligence, Analytics, Communication, Platform | Copy names all six (step `console.nav`) |
| TOUR 6.1 table | `[data-testid="nav-strip"]` is the navigation rail, measured "(0,0 240x900)" | `NavSidebar.tsx` 805 to 815: a `button` with `tabIndex={-1}`, `aria-hidden="true"`, `absolute inset-y-0 left-60 w-1.5`, the 6px click strip past the panel's edge; the measurement was wrong | `shell.nav` is the panel `.nav-clip` inside `aside[aria-label="Primary navigation"]` (`NavSidebar.tsx` 749 and 758); `isVisible` tests the element itself for `aria-hidden` (5.6.1) |
| Not in the note | A spotlight above the 30 top bar is above the shell | The desktop navigation is `fixed ... z-40` with an opaque `bg-surface` panel (`NavSidebar.tsx` 752, 758); a ring at `z-[35]` is painted under it | Spotlight `z-[41]`, card and sheet `z-[42]`, under dialogs and sheets (`z-50`) and the skip link (`z-[100]`, `AppShell.tsx` 1363) (TOUR-D11) |
| Not in the note | A Radix Popover step leaves the page alone | Three helpers read any `[role="dialog"][data-state="open"]` as a blocking modal: `pages/casedetail/caseSheet.ts` 43 to 49 `blockingDialogOpen` (read by `CaseManager.tsx` 2452 and `CaseDetail.tsx` 2108), `chat/shortcuts/useChatShortcuts.ts` 68 to 71 `anyLayerOpen` (read by `Composer.tsx` 597) and `CaseHoverCard.tsx` 110 to 116. Radix's dismissable layer listens for Escape on the document in the capture phase (`@radix-ui/react-use-escape-keydown`) and the top layer calls `preventDefault` on every Escape (`@radix-ui/react-dismissable-layer`), which `Composer.tsx` 568 and 594, `PromptRunner.tsx` 116, `nav-rail-interactions.tsx` 163, `nav-rail-tip.tsx` 176 and `useChatShortcuts.ts` 96 then ignore | The desktop step is a portalled `div role="dialog"` with no `data-state`, positioned by the host; Escape and the arrow keys are handled on the step only (TOUR-D2) |
| TOUR 6.2, 7 item 8 | On phones Take action becomes Close plus the More options menu | `CaseDetail.tsx` 2430 to 2460: below a 40rem pane the **Take action** trigger stays, drawn as the one overflow icon and still named "Take action"; More options (2690) and Ask AI (2676, `hidden @[40rem]/case:inline-flex`, a pane container query, so also on a narrow desktop pane) are hidden; Case facts (2731) always shows | Phone anchor of `case-manager.act` is the same trigger; the facts step never names Ask AI |
| TOUR 6.2 | Case facts and Ask AI have no test ids | `data-testid="case-inspector-toggle"` and `data-testid="case-ask-ai"` exist | The facts anchor goes on the Case facts button |
| TOUR 14 | Gate budget about 350 B, store about 120 B, router key about 60 B | Prototype on `dfbcd6bf`, built unstamped: one Suspense boundary +274 B; two boundaries +346 B; two boundaries with the store folded into the gate +337 B; with a `useState` counter in place of `useSyncExternalStore` +264 B; a router `tour` key +154 B by itself | Router key dropped; two boundaries and the folded store kept (TOUR-D6, section 11) |
| TOUR 10, 17 | Help Center articles link into the Console with the `tour` key | The installed Help Center is served from the Console's own origin under `/docs/<major.minor>/` (`pages/Docs.tsx` 388), where a `#/...` link would reach the Console; only the published copy is on another origin | No deep links this round because there is no router key; tour links from the installed Help Center go to ROADMAP; the page says where to start each tour |
| TOUR 11.1 | The offer card sits in the tab order right after the top bar | That needs a slot in `AppShell.tsx` (entry bytes; a UIL and UIG2 file) | The offer is a sonner toast: announced politely, reachable with **Alt+T** (sonner 1.7.4 default hotkey `altKey`+`KeyT`, not overridden by `ui/sonner.tsx`) |
| TOUR 11.1 | "Not now" offers again next session, at most twice | Nothing stores a count | `tours_offer` carries a remaining count, decremented when the toast shows (TOUR-D3) |
| TOUR 9 | `tours_seen` records tours "finished or closed" | Help Center state would read **Taken** for a tour closed at step 1 | `tours_seen` records finished tours only; the offer is cleared separately (TOUR-D4) |
| TOUR 9, 11.1 | The wizard's `onComplete` in `App.tsx` stamps the offer | `App.tsx` is in the entry; `POST /api/setup/complete` (`routes.py` 837) runs at the same moment; `App.tsx` 193 to 196 patches only `whats_new_seen` and nothing re-reads preferences after the wizard (`prefs.tsx` 227 to 239) | The backend stamps on the first setup completion; `App.tsx` gains no bytes; the person who ran the wizard sees the offer from the next page load (TOUR-D5) |
| TOUR 5.1, 11.4 | Reuse `pageOpenable` and `opensRecord` | Both live in `whats-new/notes.ts`, which imports `release-notes.gen.json` (about 100 kB); `WHATS_NEW_OPEN_DELAY_MS` lives in `WhatsNewHost.tsx` 37, which imports `RELEASE_NOTES` (24) | They move to `soc/onboarding.ts` with the delay constant; the What's new modules re-export them (TOUR-D16) |
| TOUR 5.3 | The host hides the step while "any other dialog" is open (`anotherDialogOpen()`) | `WhatsNewHost.tsx` 40 to 44: `[role="dialog"][data-state="open"]` matches every open Radix Popover too (help tips, the Demo chip popover), and the case's own side sheets (`caseSheet.ts` 22) | The tour hides only under a modal dialog or the palette (TOUR-D22); the What's new check adds `[data-tour-step]` so What's new still waits while a step shows; help tip footers close their popover first |
| TOUR 6.2 | Chat history anchor is the rail header | `ChatWorkspace.tsx` 814 to 830 renders the docked rail and the 48px strip from `HistoryRail.tsx` (`HistoryRail` at 503, `HistoryStrip` at 1006); in sheet mode the **History** button of `ThreadToolbar.tsx` opens a sheet | One anchor id placed on the rail's header row and the strip's toggle (`HistoryRail.tsx`) and on the toolbar button (`ThreadToolbar.tsx`); only one form is in the DOM; `ChatWorkspace.tsx` is not edited |
| TOUR 6.2 | Logs fields anchor is the sidebar | `FieldSidebar.tsx` 292: a `nav` that is about 2,070px tall in the Demo | Anchor its heading row, not the `nav` |
| TOUR T4 step 3 | The chart splits by level or by kind; dragging narrows the range | `VolumeChart.tsx` 1 to 18, 229: Level, Kind or Source; dragging selects a span to read; under Kind it counts records (R20-D4: an undeclared record is never called an event) | Copy corrected; the Logs steps say records |
| TOUR T7 step 5 | "Grading a lead improves the review" | Grades are recorded and summed in Metrics; nothing learns from them | Copy corrected |
| TOUR T7 | The review runs at 06:00 | `config.HuntingSchedule`: `local_time` (default `06:00`), `timezone` (empty uses the SLA policy's zone), `days`; Investigate needs `hunts:run`, `cases:write`, `cases:reinvestigate` and a role floor (`hunts/grants.ts` 51); Mark benign hides the lead from later reports for the days chosen in its dialog (`LeadActions.tsx` 601, default 30) | Copy says 06:00 by default in the review's time zone, says the role decides which actions show, and says "for the days you choose" |
| TOUR T1 step 5 | "Leave from this chip" | Reset and Exit need the demo management grant (`DemoIndicator.tsx` 182 to 247) | Copy says the chip explains how Demo mode ends |
| TOUR T5 step 5 | Add source walks through "the type, address, key and record roles" | `AddSourceSteps.tsx` 67 to 81: Choose a connector, Connect, Test, Choose data, Map fields, Review and save (pull); Choose a connector, Configure, Field mapping, Review and save, Check delivery (push); SRC-D14 shows **Browse connectors** wherever Add source is not offered, in Demo and for a viewer without `sources:manage` | Copy corrected; one step covers Add source and Browse connectors (`sources.connectors`) |
| TOUR 7 item 2 | While a page loads, the card shows the shared `LoadingGlyph` with "Opening Case Manager" | The route fallback already draws the ring; two moving marks break L1 | The card shows a static line after 200 ms (TOUR-D10) |
| TOUR 6.2 | A page tour reaches its anchors on its page | The registry's record keys (`router.tsx` 187, 189, 197): `runbooks` `id` opens a runbook (`Runbooks.tsx` 700, another header), `sources` `sourceId` and `tab` open a source page, `hunts` `tab` picks a tab while `run` and `lead` select a report and a lead inside Reports (`HuntsPage.tsx` 260 to 291) | Those three tours navigate to the bare page when the route is off their list view (TOUR-D21) |
| Not in the note | StrictMode mounts the host twice in development | `notes.ts` 175 records that the Console runs under StrictMode | Clearing the request on unmount is deferred and cancelled by a remount (section 5.6) |
| Not in the note | `patchMisc` is a safe way to append to a list | `prefs.tsx` 227 to 239 sends the delta and never re-reads; the store replaces a list value whole (`stores/user_prefs.py` 129, 155 to 162) | The marker is merged with a fresh read just before the write (TOUR-D4) |

Verified as stated: `_AUDITED_MISC_KEYS` (`routes_prefs.py` 234) and `stamp_new_account`
(`whats_new.py` 60) exist; `store.patch` deep-merges `misc` and `UserPrefs.model_validate` runs the
misc normalisers (`stores/user_prefs.py` 129 to 167, `models.py` 1361 to 1397), so a patched `null`
is removed by a normaliser that returns `None`; `body.model_dump(exclude_none=True)` keeps `None`
values inside `misc` (checked in the backend virtual environment); user delete drops the bucket
(`auth/service.py` 349) and a factory reset purges the KV store (`engine/reset.py` 378); only a
factory reset sets `setup_complete` back to false; no `data-tour` attribute exists; `HelpTip` has a
`footer` slot that forces the popover (`HelpTip.tsx` 48, 86); `PageHeader` and `HelpTip` are not in
the entry chunk, `prefs.tsx`, `router.tsx` and `WhatsNewGate.tsx` are (source map of the base
entry); `Panel` marks its title row `data-panel-title-row` and passes other props to its root
(`design-system/panel.tsx` 120, 160 and 166); the queue row carries `data-case-id`
(`CaseManager.tsx` 682); the case tabs are Summary, Evidence, AI investigation, Response, Activity,
Chat (`case-tabs.ts`); `api.prefs.getUser()` reads `GET /api/prefs/user` (`lib/api.ts` 1220);
`MOBILE_QUERY` is `(max-width: 767.98px)` (`hooks/useMediaQuery.ts` 15); the inspector side sheet is
`role="region"` beside the page from 1280px and a modal dialog below it (`ui/side-sheet.tsx`).

---

## 3. Decisions

| Id | Decision | Why |
|---|---|---|
| TOUR-D1 | Seven tours ship this round: `console`, `case-manager`, `chat`, `logs`, `sources`, `runbooks`, `hunts`. Each has at most six steps. All seven are required (plan 5.9 item 6) | D18 |
| TOUR-D2 | Non-modal coach marks: the page stays fully usable, nothing is inert, there is no focus trap and no `aria-modal`. The step is never a Radix layer: on desktop a portalled `div role="dialog"` placed by the host from the target's rect (5.6.2), on phones and at high zoom a fixed bottom sheet; neither carries `data-state`, and the tour adds no document key listener. CSS only (no `motion`) | APG non-modal dialog; a Radix layer blocks page shortcuts and swallows every Escape (section 2) |
| TOUR-D3 | **One automatic offer, new accounts only.** `tours_offer` is stamped `console:3` on a new account. The host shows the offer toast when the stamp holds a count from 1 to 3, the switch is on, What's new has settled without opening (5.6), What's new has not opened in this browser tab, the page is not Chat, no record is open and no modal dialog is up. Showing it writes the count minus one (or clears it at zero) and marks the tab, so the offer appears at most three times, at most once per browser tab, whatever the person does. **Take the tour** clears the stamp; **Don’t show again** clears it and turns the switch off; **Not now** writes nothing more. A browser tab's session is the `sessionStorage` lifetime: it survives a reload and ends when the tab closes | D18; push fatigue; a bounded, server-side count |
| TOUR-D4 | `tours_seen` lists the tours a person **finished** (`<id>.<version>`); closing early writes nothing on the server. The marker is written only when the preferences were read (`loaded`), merged with a fresh `GET /api/prefs/user` just before the write; otherwise it is kept in this browser and merged into the next successful write. In-progress steps live only in `sessionStorage` | Truthful **Taken** state; one audit row per finished tour; no lost update |
| TOUR-D5 | The offer is stamped by the backend: `stamp_new_account` (the three create paths, and the seeded admin when setup is complete) and `POST /api/setup/complete` for the caller's bucket, only when setup was not complete before. The Console reads the stamp on its next preferences read: the person who ran the wizard sees the offer from the next page load (a reload or the next sign-in), never straight after the wizard | Zero entry bytes; the wizard's own completion is the existing setup call |
| TOUR-D6 | **Entry:** the What's new gate is folded into one `OnboardingGate` that also loads the tour host, each host under its own Suspense boundary; the request store lives in the gate module (no `tours/start.ts`). Measured +337 B; if the stamped measurement on the integrated tree is over 350 B, the gate replaces `useSyncExternalStore` with the measured `useState` counter (+264 B). No router `tour` key (+154 B, and no consumer in the Console), no Demo chip item | Plan 5.5 allowance 350 B and its named fallbacks |
| TOUR-D7 | Shell anchors are an alias table of existing `data-testid`, `aria-label` and class literals (0 entry bytes). Page anchors are `data-tour="<area>.<name>"` attributes in lazy chunks. An anchor on a `Panel` resolves to its title row, or to the panel when it has none | Entry bytes; tall panels make useless rings |
| TOUR-D8 | A tour navigates and points; it never clicks, types or saves, and never opens a sheet, a dialog or a flow. The one navigation besides changing page is in **Triage a case**: when no case is open, **Next** on the queue step opens the first row's case through the router | Harmless by construction; steps about a case need a case |
| TOUR-D9 | Tours start only from the entry points in section 5.8 and the offer. A new request replaces a running tour (no marker for the replaced one) | Pull first |
| TOUR-D10 | Loading in the tour follows L1 to L12: the card never shows a moving mark; while the next step's page or anchor is pending, the current card stays, its buttons are `aria-disabled`, and after 200 ms its muted line reads **Opening {page}…** (static text, `aria-busy`) | Plan D10; the route fallback owns the ring |
| TOUR-D11 | Spotlight: a 2px ring in `--ring` 4px outside the anchor, kept inside the viewport, plus a dim outside the ring on desktop (`hsl(var(--shadow-color) / 0.20)` light, `/ 0.50` dark). No dim in the sheet layout; in forced colours the ring is `Highlight` and the dim disappears (the UA drops box shadows). `pointer-events: none`. Layers: spotlight `z-[41]` (above the `z-40` navigation and the `z-30` top bar), card and sheet `z-[42]`, both under dialogs, sheets, menus and popovers (`z-50`), toasts and the skip link (`z-[100]`) | D18; the ring must show on navigation anchors |
| TOUR-D12 | Leaving a page tour's view (a navigation the tour did not make to another page, or, for a tour with `view: "list"`, off its list view: a runbook or a source page opened, another Hunts tab chosen) pauses it: the step closes, the step is kept in `sessionStorage`, a toast says **Tour paused**, and every entry point offers **Resume** for the rest of the browser tab's session | Never lose a person's place; never block |
| TOUR-D13 | Starting a page tour while that page change is refused by an unsaved-changes guard ends the tour with a toast; there is no waiting state | Simpler than a parked card |
| TOUR-D14 | What's new highlights gain an optional `tour` (a catalogue id), exclusive with `open`. The dialog and the page show **Take the tour** for it | Plan 5.11 and TOUR 10 |
| TOUR-D15 | `webui/src/soc/tours/catalog.json` is the one source of tour ids, versions, titles, summaries, minutes, pages, views, grants, chaining and search words. The release notes generator and a backend parity test read it | One source of truth |
| TOUR-D16 | `pageOpenable`, `opensRecord`, `anotherDialogOpen` and `WHATS_NEW_OPEN_DELAY_MS` move to `webui/src/soc/onboarding.ts`, beside the new tab flag (`markPushed`, `wasPushed`) and What's new outcome (`settleWhatsNew`, `whatsNewSettled`); `whats-new/notes.ts` and `WhatsNewHost.tsx` re-export them | The tour chunk must never load the release notes |
| TOUR-D17 | No analytics. Only finishing a tour is audited (the existing audited preferences write); the offer, its count, progress and the switch are not | TOUR 13; #2 concerns agent actions |
| TOUR-D18 | Tour copy is static bundle text, British spelling, sentence case, no dashes, no figures except key names, **06:00** and **24 hours**, never says the AI closes a case, calls log rows records (R20-D4) and names a time's zone | #3, #9, the copy rules |
| TOUR-D19 | Two media rules: anchors and copy follow `MOBILE_QUERY` (`(max-width: 767.98px)`, the shell's own phone layout); the presentation uses the sheet when `SHEET_QUERY` (`(max-width: 767.98px), (max-height: 479.98px)`) matches | Phone anchors exist only in the phone shell; 200% zoom and 320 by 256 reflow need the sheet |
| TOUR-D20 | Focus moves to the step heading on a start, **Next** and **Back**, never on a re-show after a dialog closed and never when the person opened a case themselves (`CASE_OPENED`). On end it goes to the request's invoker if connected, else the element that held focus when the first step opened, else `#socMain` | APG; works for palette, help tip and Help Center starts |
| TOUR-D21 | **View rule.** A catalogue entry with `"view": "list"` (`sources`, `runbooks`, `hunts`) needs its page's list view, read by `onListView(page, opts)` in `catalog.ts`: `runbooks` without `id`, `sources` without `sourceId`, `hunts` with no `tab` or `tab: "reports"` (a selected report or lead keeps the Reports tab and its anchors). When the route is on another page or off the list view, the host calls `navigate(page)` with no options, through the router (so an unsaved-changes guard still asks, TOUR-D13). Entries with `"view": null` (`case-manager`, `chat`, `logs`) navigate only when the page differs, so an open case, conversation or query is kept | A record view or another tab lacks the page's anchors |
| TOUR-D22 | The step hides only while a modal dialog is open: an open `[role="dialog"]` or `[role="alertdialog"]` with `data-state="open"` that is not inside a popper wrapper (a popover), not a case's own side sheet (`data-case-sheet`) and not a non-modal inspector. The palette and What's new are modal dialogs. Popovers, menus, case sheets and inspectors beside the page never hide it | A modal makes the step inert anyway; following the step's advice must not hide it |
| TOUR-D23 | The step copy of sections 6.3 to 6.9 is a draft until the part 2 anchor audit on the integrated tree. Each step names what it depends on; the audit confirms each fact and each quoted label, rewrites a sentence whose fact changed (recorded in `AS-BUILT.md`) and freezes the copy; `tour-copy.guard.test.ts` then checks that every quoted label exists verbatim in the file it names | The tours describe pages this round's packages are still changing (plan 2.6) |
| TOUR-D24 | One anchor grammar, `<area>.<name>` (`^[a-z]+\.[a-z-]+$`), for every `data-tour` attribute; an attribute exists only where a tour step names it. Browse connectors is `src.browse`, added by TOUR part 2. No `catalogue-search` and no key-guide anchor this round (no step reaches them) | One contract test for all packages (section 4.3) |
| TOUR-D25 | In the case view's key handler (`CaseDetail.tsx` 2103 to 2105, the "another dialog" check), a key typed inside a tour step counts as typed in the case for Alt+1 to Alt+6 and `]` only; letters and every other key typed in a step never act on the case | The triage tour tells the person to press those keys while focus is on the step |
| TOUR-D26 | The switch **Offer guided tours** controls only the one-time offer. Turning it off writes `{ tours_auto: false, tours_offer: null }` in one patch; turning it on writes `{ tours_auto: true }` and never brings an offer back | One write path, a true help sentence for every reader, no tour chunk loaded for an offer that will never show |

---

## 4. Files

### 4.1 Part 1 (wave 2, merged last in wave 2, after RBS part 4)

Owned (new unless marked):

| File | Content |
|---|---|
| `backend/app/models.py` (edit, additive block) | Round 21 tour keys, normalisers, `UserPrefs` properties (5.1) |
| `backend/app/api/routes_prefs.py` (edit) | `TOURS_SEEN_PREF_KEY` in `_AUDITED_MISC_KEYS`; public `prefs_bucket_id(request, state)` (the body of `_prefs_user_id`, which stays as an alias) |
| `backend/app/whats_new.py` (edit) | `stamp_new_account` also stamps the offer; new `stamp_tour_offer` |
| `backend/app/api/routes.py` (edit, `setup_complete` body only) | The first-completion stamp |
| `backend/tests/test_round21_tour_prefs.py` | Section 12.1, with the catalogue parity test |
| `backend/tests/test_round16_whats_new.py` (edit) | One test renamed and extended (12.1) |
| `webui/src/soc/whats-new/WhatsNewGate.tsx` (edit) | The request store (`TourRequest`, `getTourRequest`, `subscribeTour`, `setTourRequest`) and `loadTourHost`, added beside the unchanged `WhatsNewGate`; unused by the entry graph until part 2, so the part 1 build adds 0 entry bytes |
| `webui/src/soc/tours/catalog.json`, `catalog.ts` | The catalogue (5.3) |
| `webui/src/soc/tours/types.ts`, `plan.ts`, `runner.ts`, `place.ts`, `anchors.ts`, `layers.ts`, `attr.ts`, `copy.ts`, `storage.ts`, `marker.ts`, `entry.ts`, `TourHost.tsx`, `TourCard.tsx`, `TourSheet.tsx`, `Spotlight.tsx`, `OfferToast.tsx`, `TourStart.tsx` | The engine (5.5 to 5.8). `attr.ts` holds only `TOUR_STEP_ATTR = 'data-tour-step'` (no imports) |
| `webui/src/soc/tours/defs/index.ts` | `TOUR_DEFS` record, empty in part 1 |
| `webui/src/soc/tours/__tests__/**` | Section 12.2, with fixture definitions |
| `webui/src/soc/onboarding.ts` | Moved helpers, the delay constant, the tab flag and the What's new outcome (TOUR-D16) |
| `webui/src/soc/whats-new/notes.ts`, `WhatsNewHost.tsx` (edit) | Re-exports; `WhatsNewHost` calls `settleWhatsNew('nothing')` when its plan is `null` and `settleWhatsNew('opened')` plus `markPushed(username)` where it sets `open` to true, for the automatic welcome only (not a `force` re-open); its `anotherDialogOpen` is the `onboarding.ts` one, which also counts `[data-tour-step]` |
| `webui/src/soc/components/CustomizationSection.tsx` (edit) | The switch (5.9) |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` (edit) | Search words and one `SETTING_ANCHORS` row for the switch |
| `webui/src/lib/types.ts` (edit) | `TourPrefsMisc` |
| `webui/src/soc/__tests__/uix-files.ts` (edit) | Adds `soc/tours/` and `soc/onboarding.ts` so the spelling and relative-time guards read them |
| `docs/reference/configuration.md`, `docs/administration/settings.md` (edit) | Section 13 |

Generated in part 1, regenerated after its merge and never hand-merged: the console map
(`backend/app/knowledge/console_map.json`, through `npm run gen:console-map`; the new
`SETTING_ANCHORS` row and the Appearance keywords change it) and the app knowledge corpus
(`scripts/build_app_knowledge.py`), so part 1's `build_app_knowledge.py --check` gate passes.

### 4.2 Part 2 (wave 3, first, after every UI package merged)

Owned edits:

| File | Content |
|---|---|
| `webui/src/soc/whats-new/WhatsNewGate.tsx` | `OnboardingGate` (5.4); the file path is kept (the bundle test pins it) |
| `webui/src/soc/App.tsx` | Import and render `OnboardingGate` in place of `WhatsNewGate` (a rename) |
| `webui/src/soc/tours/defs/*.ts` | The seven definitions (section 6) |
| `webui/src/soc/tours/anchors.ts` | The alias table entries (6.1) |
| Anchor files (6.2): `pages/CaseManager.tsx`, `pages/CaseDetail.tsx`, `pages/casedetail/CaseHeaderMeta.tsx`, `chat/composer/Composer.tsx`, `chat/composer/ScopeControls.tsx`, `chat/workspace/StartLayout.tsx`, `chat/starters/CategoryPills.tsx`, `chat/workspace/HistoryRail.tsx`, `chat/workspace/ThreadToolbar.tsx`, `components/logs/explorer/QueryBar.tsx`, `SourceStrip.tsx`, `VolumeChart.tsx`, `FieldSidebar.tsx`, `components/logs/EventTable.tsx`, `EventPhoneList.tsx`, `pages/Sources.tsx`, `sources/browse/BrowseConnectors.tsx` (or the file holding SRC's **Browse connectors** button), `pages/Runbooks.tsx`, `runbooks/library/TrialsPanel.tsx`, `hunts/HuntsPage.tsx`, `ReportsTab.tsx`, `ReportView.tsx`, `LeadActions.tsx` | `data-tour` attributes only, plus the entry points below where named |
| `webui/src/soc/pages/CaseDetail.tsx` | Also the key exemption of TOUR-D25 (one condition in the existing handler) |
| `webui/src/soc/components/PageHeader.tsx` | `helpFooter?: React.ReactNode`, passed to `HelpTip`'s `footer` |
| `webui/src/soc/components/logs/explorer/LogsExplorer.tsx`, `pages/Sources.tsx`, `pages/Runbooks.tsx`, `hunts/HuntsPage.tsx` | `helpFooter` with `TourStart` |
| `webui/src/soc/pages/CaseManager.tsx` | Help tip footer, view menu item, About dialog button, empty pane link |
| `webui/src/soc/chat/composer/PromptLibrary.tsx` | The **Learn the app** line |
| `webui/src/soc/pages/Docs.tsx` | The **Guided tours** panel |
| `webui/src/soc/components/CommandPalette.tsx` | The **Guided tours** group |
| `webui/src/soc/whats-new/notes.ts`, `WhatsNewDialog.tsx`, `HighlightRow.tsx`, `WhatsNewHost.tsx` | The `tour` field and **Take the tour**; `HighlightRow` renders `TourStart`, which decides availability itself, so `pages/WhatsNew.tsx` passes nothing new and is not edited |
| `scripts/build_release_notes.py`, `scripts/test_build_release_notes.py` | The `tour` field; `Context.tours` with a default (5.10) |
| `webui/src/soc/__tests__/bundle-first-paint.test.ts` | Additive cases (12.4), after UIL's and KGD's |
| `webui/src/soc/whats-new/__tests__/gate.test.tsx`, `soc/__tests__/boot-prefs-rerender.test.tsx` | Renamed gate |
| `mkdocs.yml` (Get started nav entry), `docs/getting-started/tours.md` (new), `docs/getting-started/index.md`, `docs/development/ui-standard.md`, `docs/development/design-system.md`, `docs/reference/api.md`, `docs/USAGE.md` | Section 13 |
| `docs/research/2026-12-round21/tour/measure-tours.mjs`, `MEASURE.md`, `AS-BUILT.md` | Section 12.6 and the anchor audit record |

Generated, regenerated after the merge, never hand-merged: `webui/src/soc/whats-new/release-notes.gen.json`,
`docs/releases/whats-new.md`, the console map, the app knowledge corpus.

Read only (never edited by TOUR): `router.tsx`, `nav.ts`, `registry.tsx`, `AppShell.tsx`,
`components/NavSidebar.tsx`, `components/DemoIndicator.tsx`, `ui/popover.tsx`, `ui/sonner.tsx`,
`prefs.tsx`, `auth.tsx`, `demo.tsx`, `design-system/panel.tsx`, `styles/theme.css`,
`components/HelpTip.tsx` (its `footer` slot already exists), `pages/casedetail/caseSheet.ts`,
`chat/shortcuts/useChatShortcuts.ts`, `components/CaseHoverCard.tsx`, `chat/workspace/ChatWorkspace.tsx`,
`pages/WhatsNew.tsx`.

Merge position: part 1 after RBS part 4 (plan 5.4, last of wave 2). Part 2 first in wave 3, then
R21-INT. Anchor files are edited after UIL, UIG1, UIG2, SRC part 2, KGD part 2, RBT and RBS part 4
merged; part 2 changes nothing in them but adds attributes, the entry points named above and the
one condition of TOUR-D25.

### 4.3 Cross-package contracts and sign-offs

| With | Contract |
|---|---|
| Orchestrator | Signs off dropping plan 5.2's "one-shot `tour` router key" (section 11: +154 B, no Console consumer; tour links from the installed Help Center go to ROADMAP). Confirms all seven tours are required (TOUR-D1). Records the anchor grammar below in SRC and KGD before SRC part 2 and KGD part 2 build |
| SRC part 2 | The reserved anchor names become `data-tour="src.browse"` on the **Browse connectors** button, added by TOUR part 2; no `catalogue-search` anchor. The tour quotes SRC's **Browse connectors** and **Ask a SOC administrator to connect one.** (SRC 9) and relies on SRC-D14 (Browse connectors wherever Add source is not offered) |
| KGD part 2 | Sets no `data-tour` attribute (KGD C5 was optional and no Round 21 step reaches a credential field). If KGD merged with `data-tour="key-guide-trigger"`, TOUR part 2 removes that one attribute and records it in `AS-BUILT.md`. The tour quotes **Where do I find this?** (KGD-D4) |
| RBS part 4 | The tour quotes **Why this runbook** (RBS 8.4), **How a runbook is chosen** (RBS 8.1) and the RBS-D24 guidance sentence verbatim. RBS adds a `SETTING_ANCHORS` row before TOUR part 1; TOUR part 1 rebases on it |
| RBT | The tour quotes **In trial (not published yet)** (`IN_TRIAL_GROUP_LABEL`, RBT 5.10) |
| UIG1 | The queue row words (severity word, **Risk N**, status words, outcome word) and the header meta strip stay as the triage tour describes them; TOUR part 2 adds `data-tour` attributes to `CaseManager.tsx` and the case header after UIG1 |
| UIG2 | Edits `CustomizationSection.tsx` and `settings-sections-meta.ts` (width only) before TOUR part 1, and the Hunts and Logs modules before TOUR part 2; the state chip words **Off** and **On · next run {day} 06:00 ({zone})** stay (UIG2 6.1) |
| UIL | `bundle-first-paint.test.ts` cases land in the order UIL, KGD part 2, TOUR part 2; the tour's loading line follows L1 to L12 |
| REC | AGENTS.md names `WhatsNewGate` in its layout and Round 16 lines: REC renames it to `OnboardingGate` and adds the tour lines (section 13) |

---

## 5. Contracts

### 5.1 Backend: personal preference keys

In `backend/app/models.py`, after the Round 19 block:

```python
#: Round 21 (TOUR, D18): the guided tour keys in ``UserPrefs.misc``. ``tours_seen`` lists
#: the tours this person finished (``<tour>.<version>``); ``tours_offer`` is the one-time
#: offer stamped on a new account (``<tour>:<times left>``); ``tours_auto`` is the
#: personal switch "Offer guided tours" (a bool, absent means on). Normalised on load: an
#: invalid value is removed, never coerced.
TOURS_SEEN_PREF_KEY = "tours_seen"
TOURS_OFFER_PREF_KEY = "tours_offer"
TOURS_AUTO_PREF_KEY = "tours_auto"
TOUR_SEEN_PATTERN = r"^[a-z][a-z-]{1,23}\.[1-9][0-9]{0,2}$"
TOUR_OFFER_PATTERN = r"^[a-z][a-z-]{1,23}:[1-3]$"
MAX_TOURS_SEEN = 30
TOUR_OFFER_NEW_ACCOUNT = "console:3"
```

| Key | Type on the wire | Normaliser | Removed when |
|---|---|---|---|
| `tours_seen` | list of strings | Keep strings matching `TOUR_SEEN_PATTERN`; a repeated value keeps only its last position; keep the last `MAX_TOURS_SEEN` | not a list (the key is removed); invalid items are dropped |
| `tours_offer` | string | Kept as written when it matches `TOUR_OFFER_PATTERN` | anything else, `null` included |
| `tours_auto` | bool | Kept | not a bool |

The three join a `_ROUND21_PREFS` dict, added to the early-return check of
`UserPrefs._misc_chat_stream_mode` and to its `normalisers` tuple. Properties on `UserPrefs`:
`tours_seen -> list[str]` (empty when absent), `tours_offer -> str | None`, `tours_auto -> bool`
(`misc.get(...) is not False`). Nothing on the server reads them to decide anything.

`api/routes_prefs.py`: `_AUDITED_MISC_KEYS` becomes `(DASHBOARDS_HIDDEN_PREF_KEY,
DISMISSED_INTROS_PREF_KEY, WHATS_NEW_SEEN_PREF_KEY, TOURS_SEEN_PREF_KEY)`. A change to
`tours_seen` is therefore written through `audited_write` as `user.preferences_updated`, audit
before visible, `503 audit_unavailable` with nothing saved when the audit sink is down, result
summary **updated personal preferences: tours_seen**, to the real audit log with Demo on or off. A
resend that normalises to the stored list writes no row. `tours_offer` and `tours_auto` are not
audited.

`whats_new.py`:

```python
async def stamp_new_account(state: Any, username: str | None) -> None:
    """Stamp a just-created account (best effort): What's new seen up to the newest update this
    build ships (when the id is known) and the one-time tour offer. Never raises."""
    if not username:
        return
    misc: dict[str, Any] = {TOURS_OFFER_PREF_KEY: TOUR_OFFER_NEW_ACCOUNT}
    latest = latest_update_id()
    if latest:
        misc[WHATS_NEW_SEEN_PREF_KEY] = latest
    try:
        await state.user_prefs.patch(username, misc=misc)
    except Exception as exc:  # noqa: BLE001 (best effort; the create stands)
        logger.warning("whats_new: could not stamp a new account (%s)", type(exc).__name__)


async def stamp_tour_offer(state: Any, bucket: str | None) -> None:
    """Stamp the one-time tour offer on ``bucket`` (``None`` is the shared bucket with sign-in
    off), best effort. Called when first-run setup completes. Never raises."""
```

One write per account (both keys in one patch). The module docstring gains one paragraph on the
offer. Callers are unchanged (`routes.py` 6664 and 7018, `routes_setup.py` 233, `state.py` 3523).

`api/routes.py` `setup_complete`: after `audited_prefs_write` returns `(_before, prefs)`, when
`not _before.setup_complete`, call `await stamp_tour_offer(state, prefs_bucket_id(request, state))`.
A second completion (the wizard re-run from Settings, or a script posting it twice) stamps nothing.
The stamp writes no audit row (it is a stamp, not a choice; the setup row already records the
event), and a failed stamp never fails the request.

**When the Console sees the stamp.** The Console reads preferences once per sign-in session
(`prefs.tsx` `refresh`) and `App.tsx`'s wizard completion patches only `whats_new_seen` without a
re-read. So the person who ran the wizard sees the offer from the next page load (a reload or the
next sign-in), not straight after the wizard. `App.tsx` gains no refresh (entry bytes). The Help
Center page says so (section 13), and `tour-offer.test.tsx` holds it.

No route, request model, response model, audit action, realtime frame, KV namespace, index, table,
mapping or config key is added.

**Compatibility.** An older Console ignores the keys. An older backend stores the keys unnormalised
inside `misc` (a dict of any JSON), so a cleared offer stays as `null`, which the gate reads as no
offer. The 0.2.0 build in the rollback lane loads a bucket holding the keys (its `misc` is
`dict[str, Any]`).

### 5.2 Console: preference keys and browser storage

`webui/src/lib/types.ts`, beside `WhatsNewPrefsMisc`:

```ts
/**
 * Round 21 (TOUR): the guided tour keys of `UserPrefs.misc` (normalised on load by the backend):
 * `tours_seen` the tours finished (`<tour>.<version>`), `tours_offer` the one-time offer
 * (`<tour>:<times left>`), `tours_auto` the "Offer guided tours" switch (absent means on).
 */
export interface TourPrefsMisc {
  tours_seen?: string[];
  tours_offer?: string | null;
  tours_auto?: boolean;
}
```

Browser storage, every access in `try`/`catch` (storage may be blocked), `<user>` is the signed-in
username or `default`. A "tab" is a browser tab's `sessionStorage` lifetime (it survives a reload):

| Key | Store | Value | Written | Read |
|---|---|---|---|---|
| `soc.tour.progress:<user>` | session | `{"id","version","step"}` of the one paused or running tour | on every step shown; removed on end | **Resume** labels, resume start |
| `soc.onboarding.pushed:<user>` | session | `"1"` | when the automatic What's new dialog opens; when the offer toast shows | the offer rule |
| `soc.tours.seen:<user>` | local | JSON array of `<tour>.<version>` | when the marker could not be saved (TOUR-D4); cleared after a successful save that included it | merged with the account's list for states and into the next save |

`onboarding.ts` also keeps one module variable, `whatsNewSettled: 'opened' | 'nothing' | null`
(memory only, per page load), set by the automatic What's new host (TOUR-D16).

### 5.3 The catalogue

`webui/src/soc/tours/catalog.json` (imported by `catalog.ts`, read by the release notes generator
and by a backend parity test):

```json
{
  "schema": 1,
  "tours": [
    { "id": "console", "version": 1, "title": "Get to know the Console",
      "summary": "How the Console is laid out, where your queue is and where to find help.",
      "minutes": 1, "page": null, "view": null, "requires": null, "next": "case-manager",
      "keywords": ["console", "navigation", "introduction", "welcome", "start"] },
    { "id": "case-manager", "version": 1, "title": "Triage a case",
      "summary": "The queue, an open case, its views and how to act on it.",
      "minutes": 2, "page": "case_manager", "view": null, "requires": "cases:read", "next": "chat",
      "keywords": ["case manager", "triage", "queue", "case"] },
    { "id": "chat", "version": 1, "title": "Ask the assistant",
      "summary": "How to ask a question, choose what it reads and find your conversations.",
      "minutes": 1, "page": "chat", "view": null, "requires": null, "next": "logs",
      "keywords": ["chat", "assistant", "ask", "workspace"] },
    { "id": "logs", "version": 1, "title": "Search logs",
      "summary": "The query bar, the sources, the chart, the fields and one record.",
      "minutes": 1, "page": "logs", "view": null, "requires": "sources:read", "next": null,
      "keywords": ["logs", "search", "query", "events", "records"] },
    { "id": "sources", "version": 1, "title": "Connect and test a source",
      "summary": "Coverage, your sources, each source’s page and test, and the connectors.",
      "minutes": 1, "page": "sources", "view": "list", "requires": "sources:read", "next": null,
      "keywords": ["sources", "connect", "connector", "preset", "test connection", "key"] },
    { "id": "runbooks", "version": 1, "title": "Work with runbooks",
      "summary": "Runbook figures, trials, the library, rules with no runbook and runs on cases.",
      "minutes": 1, "page": "runbooks", "view": "list", "requires": "runbooks:read", "next": null,
      "keywords": ["runbooks", "runbook", "trial", "procedure"] },
    { "id": "hunts", "version": 1, "title": "Hunts and the daily review",
      "summary": "The daily event review: whether it runs, its reports and how to work a lead.",
      "minutes": 1, "page": "hunts", "view": "list", "requires": "hunts:read", "next": null,
      "keywords": ["hunts", "hunting", "daily review", "leads"] }
  ]
}
```

Rules (checked by `catalog.contract.test.ts`): `id` matches `^[a-z][a-z-]{1,23}$` and is unique;
`version` 1 to 999 (bumped when a tour changes materially, which shows **Updated since you took it**);
`title` at most 48 characters, `summary` at most 120 and written with the curly apostrophe U+2019;
`minutes` 1 to 5; `page` is a `PageId` or `null`; `view` is `"list"` or `null`, and `"list"` only
with a `page`; `requires` equals the registry `perm` of `page` as `resource:action` (or `null` when
the page has none); `next` is another id or `null`; `keywords` lower case.

`catalog.ts` exports `TourId` (the union of the seven ids), `TourCatalogEntry`, `TOUR_CATALOG`
(ordered), `tourEntry(id)` and `onListView(page, opts)` (TOUR-D21: `runbooks` without `id`,
`sources` without `sourceId`, `hunts` with no `tab` or `tab: "reports"`; true for any other page).

### 5.4 Entry: the store and the gate

The request store lives in `webui/src/soc/whats-new/WhatsNewGate.tsx` (part 1 adds it; it costs no
entry bytes until part 2 renders the gate), beside the gate:

```ts
export interface TourRequest {
  /** A catalogue id (validated by the host). */
  id: string;
  /** Increases with every request, so the same tour asked again is a new request. */
  seq: number;
  /** The control that asked, for focus return; null when none. */
  invoker: HTMLElement | null;
  /** Start at the step kept in sessionStorage for this tour. */
  resume: boolean;
}
export function getTourRequest(): TourRequest | null;
export function subscribeTour(listener: () => void): () => void; // the gate's only
export function setTourRequest(next: TourRequest | null): void;
export const loadTourHost = () => import('../tours/TourHost');
```

Only the gate subscribes. The tour host and the entry helpers read `getTourRequest()` during render:
the gate re-renders on every request change, and with it the lazy host, so the fallback of TOUR-D6
(a `useState` counter the store bumps through one module variable set in a gate effect) changes the
gate module only.

The gate becomes (comments kept short; exports `WHATS_NEW_LATEST`, `loadWhatsNew`,
`loadTourHost`, the store and `OnboardingGate`):

```tsx
const Tour = React.lazy<React.ComponentType>(() => loadTourHost().catch(() => ({ default: () => null })));

export function OnboardingGate(): React.ReactElement {
  const { prefs, loaded } = usePrefs();
  const request = React.useSyncExternalStore(subscribeTour, getTourRequest);
  const misc = prefs.misc || {};
  return (
    <>
      <React.Suspense fallback={null}>
        {loaded && misc.whats_new_auto !== false && misc.whats_new_seen !== WHATS_NEW_LATEST ? <Host /> : null}
      </React.Suspense>
      <React.Suspense fallback={null}>{request || (loaded && misc.tours_offer) ? <Tour /> : null}</React.Suspense>
    </>
  );
}
```

The What's new condition is unchanged. Each lazy host has its own boundary, so a host that suspends
never hides the other (a tour request while the What's new host is mounted, or both mounting on the
same load). The offer branch needs no `tours_auto` check: every write of `tours_auto: false` clears
`tours_offer` in the same patch (TOUR-D26), and the host checks the switch again. `App.tsx` renders
`<OnboardingGate />` where `<WhatsNewGate />` was, in the shell branch only (never over sign-in, the
forced password change, MFA enrolment, setup or the wizard). The `WhatsNewGate` name is removed.

### 5.5 Definitions, planner and runner

`webui/src/soc/tours/types.ts`:

```ts
export type Grant = readonly [resource: string, action: string];
export interface StepCopy { title: string; body: string }
export type AnchorId = string; // `<area>.<name>`, `^[a-z]+\.[a-z-]+$` (TOUR-D24)

export interface TourStepDef {
  /** `<tour>.<name>`, unique across all tours, the dismissed-intro grammar. */
  id: string;
  /** null: a centred step with no ring. */
  anchor: AnchorId | null;
  /** Tried in order, each from 300 ms into the wait. */
  fallbacks?: readonly AnchorId[];
  /** The anchor on phones (MOBILE_QUERY); omitted means `anchor`; null drops the step on phones. */
  phone?: AnchorId | null;
  /** Card side on desktop; default 'bottom'. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Drop the step unless the viewer holds `grant`, or unless Demo is (not) active. */
  when?: { grant?: Grant; demo?: boolean };
  /** No anchor or fallback found within the wait: skip the step (else show it centred). */
  optional?: boolean;
  /** Triage tour: Next opens the first queue row's case when none is open; a case opening advances. */
  opensCase?: boolean;
  /** Triage tour: dropped when no case is open after the `opensCase` step. */
  needsCase?: boolean;
  copy: StepCopy;
  variants?: {
    /** Shown when a fallback anchor was used (beats grant, phone and default). */
    fallback?: StepCopy;
    demo?: StepCopy;
    phone?: StepCopy;
    /** Viewer holds at least one of `anyOf`. */
    grant?: { anyOf: readonly Grant[]; copy: StepCopy };
    /** Viewer holds none of `anyOf`. */
    noGrant?: { anyOf: readonly Grant[]; copy: StepCopy };
  };
}
export interface TourDef { id: TourId; steps: readonly TourStepDef[] }
```

**Planner** (`plan.ts`, pure): `planTour(def, entry, ctx) -> PlannedStep[]` with
`ctx = { has(resource, action), demo: boolean, phone: boolean, openable(page) }`, where `phone` is
`MOBILE_QUERY` (TOUR-D19), never the sheet query. It drops steps whose `when` fails and, on phones,
steps with `phone: null`; picks the anchor (`phone` on phones when given); picks the planned copy by
precedence **demo, noGrant, grant, phone, default** (the first that applies wins) and records which
one it was; keeps `fallbacks`, `optional`, `opensCase`, `needsCase`, `side` and the step's
`fallback` copy. At resolution the host uses the `fallback` copy when the step resolved through a
fallback and the planned copy came from grant, phone or default; a demo or noGrant copy is kept.
`tourAvailable(entry, has)` is true when `entry.page` is `null` or `openable(entry.page)` (the
registry visibility rule) and `entry.requires` is `null` or held. An unavailable tour plans to `[]`
and never starts.

**Runner** (`runner.ts`, a pure reducer `tourReducer(state, event)`; `travel` is `forward`, `back`,
`resume` or `quiet`, and only `forward` and `back` move focus):

| State | Event | Next state |
|---|---|---|
| any | `START {plan, at}` | `preparing {index: at, travel: 'forward'}` (a running tour is replaced) |
| `preparing` | `RESOLVED {via: 'anchor' or 'fallback'}` | `showing`; with `via: 'fallback'` on an `opensCase` step, every `needsCase` step is removed from the plan |
| `preparing` | `RESOLVED {via: 'none'}` and the step is `optional` | the step is removed; `preparing` at the same index (forward, quiet) or index minus one (back); `ended {outcome: 'closed'}` when the plan is empty |
| `preparing` | `RESOLVED {via: 'none'}`, required | `showing {centred: true, missing: true}` |
| `showing` | `NEXT` on the last step | `ended {outcome: 'done'}` |
| `showing` | `NEXT` | `preparing {index + 1, forward}`; on an `opensCase` step with no case open after the open attempt, the `needsCase` steps are removed first |
| `showing` | `CASE_OPENED` on an `opensCase` step (the person opened a case) | `preparing {index + 1, quiet}` (focus stays where the person put it, TOUR-D20) |
| `showing` | `BACK` (index above 0) | `preparing {index - 1, back}` |
| `showing`, `preparing`, `hidden` | `CLOSE` | `ended {outcome: 'closed'}` |
| `showing`, `preparing` | `DIALOG_OPENED` | `hidden` (the anchor wait stops; its 4,000 ms restart on resume) |
| `hidden` | `DIALOG_CLOSED` | `preparing {same index, travel: 'resume'}` (focus is not moved, TOUR-D20) |
| `preparing`, `showing`, `hidden` | `ROUTE_LEFT` (TOUR-D12) | `paused` |
| `preparing` | `BLOCKED` | `ended {outcome: 'blocked'}` |
| `ended`, `paused` | any but `START` | unchanged |

The progress counter is "position in the current plan of the current plan's length", so it changes
when a step is removed.

### 5.6 The host

`TourHost.tsx` (default export, the lazy chunk). Reads `getTourRequest()` during render (5.4),
`usePrefs`, `useAuth` (`username`, `hasPermission`), `useDemo().active`, `useRoute`,
`useMediaQuery(MOBILE_QUERY)` for the plan and `useMediaQuery(SHEET_QUERY)` for the presentation
(TOUR-D19).

**Mount and unmount.** On mount the host cancels a pending clear. On unmount it schedules
`setTourRequest(null)` with `setTimeout(0)` and keeps the timer in a module variable; a remount in
the same task (StrictMode) cancels it, a real unmount (sign-out, a 401 back to sign-in) clears the
request, so the next person never inherits it.

**Runs.** A request whose `seq` the host has not seen starts a run: validate the id against the
catalogue and `tourAvailable` (else clear the request, nothing shows); `planTour`; with `resume`,
start at the stored step when `soc.tour.progress:<user>` names this id and version and the step is in
the plan, else at 0. Before preparing a step of a tour with a `page`, the host applies the view rule
(TOUR-D21): with `view: null` it calls `navigate(page)` only when the route is on another page; with
`view: "list"` it calls `navigate(page)` (no options) when the route is on another page or
`onListView(page, opts)` is false. Either call goes through the router, so an unsaved-changes guard
still asks; the host marks the change as its own. If the route has not reached the tour's view once
no modal dialog is open and 1,000 ms have passed since the call (a guard asked and the person
stayed), the run ends `BLOCKED`.

**Preparing.** The anchor resolver (5.6.1) runs for at most 4,000 ms. While it runs, the previous
card stays (TOUR-D10); a first step shows nothing until resolved. On a step change with travel
`forward` or `back` the card's heading takes focus (TOUR-D20).

**Hide and resume** (TOUR-D22). While preparing or showing, every 500 ms the host checks
`modalDialogOpen()` (`layers.ts`): any `[role="dialog"][data-state="open"]` or
`[role="alertdialog"][data-state="open"]` that is not inside `[data-radix-popper-content-wrapper]`,
does not carry `data-case-sheet` and is not `[data-sheet-modal="false"]`. Open gives
`DIALOG_OPENED`, closed again gives `DIALOG_CLOSED`. The step's own element never matches (it has no
`data-state`). So a help tip, the Demo chip popover, a menu, the case facts sheet or a Logs event
inspector beside the page leaves the step in place; the palette, What's new, a confirm dialog or an
inspector shown as a modal below 1280px hides it until it closes.

**Pause** (TOUR-D12). For a tour with a `page`, a navigation the host did not make gives
`ROUTE_LEFT` when the page changes, and for a `view: "list"` tour also when `onListView` turns false
(a runbook or a source page opened, the Leads, Schedule or Metrics tab chosen; selecting a day or a
lead in Reports keeps the tour). The host keeps the progress, clears the request and shows the
toast **Tour paused** with the description **Resume it from the Help Center or search.** (sonner
`toast.message`, default duration; the action is also reachable from every entry point, so the
toast carries no button). Resume applies the view rule again, so the tour returns to the list.

**End.** `done`: write the marker (below) and clear progress; when the person chose **Next tour:
{title}**, replace the request with the next tour (same invoker) instead of returning focus.
`closed`: clear progress. `blocked`: toast **The tour did not start** with **Save or discard your
changes on this page, then start the tour again.** Every end that does not chain returns focus
(TOUR-D20) and then calls `setTourRequest(null)`.

**Marker** (`marker.ts`, TOUR-D4). With `loaded` false, the marker goes to the local mirror only.
Otherwise the host reads `api.prefs.getUser()` first and merges:

```ts
const entry = `${id}.${version}`;
const keepLocally = () => writeSeenMirror(username, mergeSeen(readSeenMirror(username), entry));
if (!loaded) return keepLocally();
const fresh = await readAccountSeen(); // GET /api/prefs/user, misc.tours_seen; null on failure
if (fresh === null) return keepLocally();
const next = mergeSeen([...fresh, ...readSeenMirror(username), ...(prefs.misc?.tours_seen ?? [])], entry);
const saved = await patchMisc({ tours_seen: next });
if (saved) clearSeenMirror(username); else writeSeenMirror(username, next);
```

`mergeSeen(list, entry)` drops every item of the same tour as `entry` (any version), keeps the last
position of each remaining item, appends `entry`, and keeps the last 30. Two tabs finishing
different tours both keep both, unless their reads and writes interleave within one request's time
(a known, narrow race).

**Case opening (`opensCase`).** On **Next** with no `opts.caseId` and the step resolved to its
anchor: read the first `[data-tour="cm.queue-row"]` element in document order that is visible, take
its `data-case-id`, validate it with `isSafeCaseId` (`case-result-route.ts`), and call
`navigate('case_manager', { caseId })`. While the step shows, `opts.caseId` becoming set by the
person gives `CASE_OPENED`. The case id is never rendered by the tour (#9).

**The offer** (TOUR-D3). With no request, the host evaluates, on mount, whenever its inputs change and
every 1,000 ms:

* `loaded`; `tours_offer` parses as `<id>:<n>` with `n` 1 to 3, `id` in the catalogue and available;
  `tours_auto !== false`;
* What's new has settled: either the gate does not mount it (`whats_new_auto === false` or
  `whats_new_seen === WHATS_NEW_LATEST`) or `whatsNewSettled()` reads `'nothing'`. When the gate
  mounts it and the outcome is still unset 10,000 ms after the host mounted (the What's new chunk
  failed), the offer waits for the next page load;
* `wasPushed(username)` is false (What's new did not open, and the offer did not show, in this tab);
* the route's page is not `chat` (its composer is docked where the toast sits on a phone);
* `!opensRecord(route.opts)`; `!modalDialogOpen()`;
* at least 1,500 ms since the host mounted (`WHATS_NEW_OPEN_DELAY_MS` from `onboarding.ts`).

When all hold, once: mark the tab, write the count minus one, and show the offer toast (5.8.7):

```ts
markPushed(username);
void patchMisc({ tours_offer: n > 1 ? `${id}:${n - 1}` : null });
showOfferToast(id);
```

#### 5.6.1 Anchor resolution

`anchors.ts`:

* `ALIASES: Record<AnchorId, { desktop: string[]; phone?: string[] }>`: CSS selectors of existing
  literals for shell anchors (6.1). Every other id is the selector `[data-tour="<id>"]`.
* `isVisible(el)`: connected; `getClientRects()` non-empty with width and height above 0; neither
  the element itself nor any ancestor is `[inert]` or `[aria-hidden="true"]`; computed `visibility`
  not `hidden`.
* `target(el)`: when `el` carries `data-panel`, its first `[data-panel-title-row]` child, or `el`
  when the panel has no title row; else `el`.
* `resolve(ids, { signal, timeoutMs = 4000, fallbackDelayMs = 300 })`: on each animation frame, try
  the anchor's selectors, then (from 300 ms) each fallback in order; the first visible element wins
  (for a list anchor, the first visible match in document order). Resolves
  `{ el, via: 'anchor' | 'fallback' } | { via: 'none' }`.
* `reveal(el, { sheetHeight })`: when the target is not fully inside the viewport below the 56px
  top bar (and above the sheet in the sheet layout), set its inline `scroll-margin-top` to `72px` and
  `scroll-margin-bottom` to `16px` (or the sheet height plus 16px), call
  `scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })` (`block: 'start'` when
  the target is taller than the room), then restore the two inline values. A fixed target (the
  navigation, the top bar) is never scrolled.
* An anchor that disappears while its step shows triggers one more resolve; `via: 'none'` then shows
  the step centred with the missing line.

#### 5.6.2 Presentation

**Placement** (`place.ts`, pure). `placeCard(target, card, view, side)` with `target` the visible
part of the target's rect (the rect intersected with the viewport) or `null` for a centred step,
`card` the card's measured size and `view` the viewport size. It tries the step's side, then the
opposite side, then the two others (right then left, or bottom then top); a side fits when the card,
12px from the target, lies inside the viewport less 16px on every edge. On the cross axis the card
is centred on the target and shifted to stay 16px inside. When no side fits, the step's side is used
and both axes are clamped. A centred step sits at the horizontal centre of `#socMain`'s visible box,
96px below its top. Returns `{ top, left, side }`.

**Card** (`TourCard.tsx`, desktop): a `div` portalled into `document.body` with `role="dialog"`,
`aria-labelledby` (the heading) and `aria-describedby` (the progress line and the body),
`data-tour-step=""` (`TOUR_STEP_ATTR`), no `aria-modal` and no `data-state`; `fixed z-[42]
w-[min(22.5rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-4 text-popover-foreground
shadow-overlay`. It renders with `visibility: hidden` for the frame in which it is measured, then at
the `placeCard` position, updated on the spotlight's ticks (below). No open animation.
`onKeyDown` on the card: Escape gives `CLOSE`; `ArrowRight` gives **Next** and `ArrowLeft`
**Back**, only without modifier keys; each handled key calls `preventDefault()` and
`stopPropagation()`. Clicks outside do nothing (non-modal).

Anatomy, top to bottom on the 8px grid: the close button (icon `X`, `aria-label` **Close the tour**,
`size="icon"` 32px, top right); the progress line (`text-xs text-muted-foreground`, **{Tour title} ·
Step {n} of {total}**, `id` for `aria-describedby`); the heading (`h2`, `tabIndex={-1}`,
`text-sm font-semibold`); the body (`text-sm text-muted-foreground`); the missing line when shown
(**This part is not on screen right now.**) or the opening line (**Opening {page label}…**, after 200
ms, `aria-busy` on the card); the dots (`aria-hidden`, one per planned step); the footer: **Back**
(`variant="ghost" size="sm"`, absent on step 1), then **Next** or **Done** (`size="sm"`), and on the
last step, when the catalogue `next` is available to the viewer, **Next tour: {title}**
(`variant="outline" size="sm"`) before **Done**.

**Sheet** (`TourSheet.tsx`, the sheet layout): the same portalled `div` contract (`role="dialog"`,
`aria-labelledby`, `aria-describedby`, `data-tour-step=""`, no `aria-modal`, no `data-state`);
`fixed inset-x-0 bottom-0 z-[42] max-h-[45dvh] overflow-y-auto rounded-t-xl border-t border-border
bg-popover p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-overlay`; the same anatomy with
44px buttons (`h-11`); Escape and arrow keys handled on the container as on the card.

**Spotlight** (`Spotlight.tsx`): a portal `div`, `data-tour-spotlight=""`, `aria-hidden`,
`pointer-events-none`, `fixed z-[41] rounded-lg`, a 2px `--ring` outline drawn as `outline outline-2
outline-[hsl(var(--ring))]`, `forced-colors:outline-[Highlight]`. Its rect is the target rect grown
by 4px on each side, then intersected with the viewport inset by 2px, so the outline always shows
(the navigation panel is full height and, in the rail, partly off screen). On desktop also
`shadow-[0_0_0_9999px_hsl(var(--shadow-color)/0.20)] dark:shadow-[0_0_0_9999px_hsl(var(--shadow-color)/0.50)]`.
No spotlight for centred steps. Position (spotlight and card) updates on `resize`, on `scroll`
(capture, passive) and on a `ResizeObserver` of the target and the card, throttled to one per
animation frame. No transition.

**Phones.** The sheet layout; the target is revealed above the sheet before it shows (WCAG 2.4.11);
ring only.

### 5.7 Entry helpers

`webui/src/soc/tours/entry.ts` (lazy; imports `catalog.ts`, the store and `loadTourHost` from the
gate module, `onboarding.ts` and `storage.ts`; never the host or the definitions):

```ts
export function tourAvailable(id: TourId, has: HasPermission): boolean;
export type TourState = 'not-taken' | 'taken' | 'updated' | 'in-progress';
export function useTourState(id: TourId): TourState;   // progress, then account list plus mirror
export function tourMinutesText(minutes: number): string;   // "About 1 minute", "About 2 minutes"
export async function startTour(id: TourId, opts?: { invoker?: HTMLElement | null; resume?: boolean }): Promise<boolean>;
```

`startTour` awaits `loadTourHost()`; on success sets `{ id, seq: (previous seq or 0) + 1, invoker,
resume }` and resolves `true`; on failure shows `toast.error` **The tour could not load** with the
description **Check your connection and try again.** and resolves `false`.

`TourStart.tsx`: `{ tour: TourId; variant: 'help-tip' | 'menu-item' | 'link' | 'button'; label?: string; ariaLabel?: string }`.
Renders nothing when the tour is unavailable. **Take the tour** or **Resume the tour** by state
(`help-tip`: **Take the tour of this page** and a muted `tourMinutesText(minutes)`, wrapped in
`PopoverClose asChild` so the help tip closes before the tour starts). It passes its own element as
the invoker.

### 5.8 Entry points

1. **Help Center** (`pages/Docs.tsx`): a `Panel` titled **Guided tours** with the caption **Short
   walkthroughs you can take at any time.**, above **Find guidance**, `data-testid="docs-tours"`. One
   `ListRows` row per available tour in catalogue order: the title (`text-sm font-medium`), the
   summary (muted), **About {n} minute(s)**, the state word (**Not taken**, **Taken**, **In
   progress**, **Updated since you took it**) and a button: **Take the tour** (not taken, updated),
   **Take it again** (taken), **Resume** (in progress). Aside: a `PanelLink` **Tour offers in
   Settings** to `navigate('settings', { section: 'customization', anchor: 'tours-auto' })`.
2. **Command palette** (`components/CommandPalette.tsx`): with a non-empty query, an available tour
   is listed when the palette's own `localMatch` holds for the words `tour tours guided guide
   walkthrough onboarding introduction`, its title and its keywords (so **tour** lists every tour and
   **logs** lists **Search logs**). The matches form a group **Guided tours** after **Actions**:
   **Take the tour: {title}** or **Resume the tour: {title}**, value `tour-<id>`, icon `Compass`.
   Choosing one closes the palette, then calls `startTour(id)`. An empty query shows no tour.
3. **Help tips**: `PageHeader` gains `helpFooter`; Logs (`LogsExplorer.tsx`), Sources, Runbooks and
   Hunts pass `<TourStart tour="logs" variant="help-tip" />` (and `sources`, `runbooks`, `hunts`).
4. **Case Manager** (`pages/CaseManager.tsx`): the **About Case Manager** help tip gets the footer
   `<TourStart tour="case-manager" variant="help-tip" label="Take the triage tour" />`; the view menu
   gets, after **Keyboard shortcuts**, a menu item **Take the triage tour**; the compact **About Case
   Manager** dialog gets the same as a button that closes the dialog first; the empty pane (**No case
   open**) shows a link-style button **Take the triage tour** under its shortcuts while the state is
   not **Taken**.
5. **Chat** (`chat/composer/PromptLibrary.tsx`): while the dialog is filtered by the **Learn the app**
   pill (its categories include `app_help`), a line above the list: **New to chat?** and a link-style
   button **Take the chat tour** that closes the dialog, then starts the tour.
6. **What's new**: a highlight with `tour` shows **Take the tour** (dialog: `variant="ghost"
   size="sm"` in place of **Open**; page `HighlightRow`: `<TourStart variant="button">` drawn
   `variant="outline" size="sm"` before **Read more**), `aria-label` **Take the tour: {highlight
   title}**, only when the tour is available. `WhatsNewTarget` becomes `{ page?: PageId; opts?:
   NavOpts; tour?: TourId }`; the host's `close` writes the marker, then starts the tour.
7. **Offer toast** (`OfferToast.tsx`, `toast.custom` with `id: 'tour-offer'`, `duration: Infinity`):
   heading **Take a tour of the Console**; text **A one-minute tour shows how the Console is laid out
   and where to find help. Every tour stays in the Help Center.**; buttons **Take the tour** (primary,
   dismiss, `patchMisc({ tours_offer: null })`, `startTour('console')`), **Not now** (dismiss) and
   **Don’t show again** (dismiss, `patchMisc({ tours_offer: null, tours_auto: false })`). Handlers call
   module functions only, so they work after the host unmounted. Styled with `overlaySurface`,
   `w-[min(22rem,calc(100vw-2rem))]`. It never shows on Chat (5.6), and the existing
   `--soc-toast-clearance` lifts it above any registered bottom bar.

### 5.9 Settings switch

In `CustomizationSection.tsx` (Settings, Account, Appearance), after **Show What's new after
updates**, a section with `id="tours-auto"` (the palette anchor): heading **Offer guided tours**
(`id="tours-auto-label"`), help (`id="tours-auto-help"`) **A new account is offered a short tour of
the Console, at most three times. Turn this off to stop the offer. Every tour stays in the Help
Center and in search. Saved to your account.**, a `Switch` bound to `misc.tours_auto !== false`,
`onCheckedChange` → `patchMisc(on ? { tours_auto: true } : { tours_auto: false, tours_offer: null })`
(TOUR-D26), `data-testid="tours-auto-switch"`. In `settings-sections-meta.ts` the customization
keywords gain `'tour'`, `'tours'`, `'guided tour'`, `'onboarding'`, and `SETTING_ANCHORS` gains
`{ section: 'customization', anchor: 'tours-auto', label: 'Offer guided tours', keywords: ['tour',
'tours', 'guided tour', 'onboarding'] }` (the section is an element with that DOM `id`, as the
table's other anchors are). The switch shows for every account; for an account with no pending
offer it changes nothing, which its help says.

### 5.10 The release notes field

`scripts/build_release_notes.py`: `HIGHLIGHT_KEYS` gains `tour`. `Context` gains a last field
`tours: frozenset[str] = frozenset()` (a default, so `make_ctx` in
`scripts/test_build_release_notes.py` and every existing case keep building `Context` by keyword);
`Context.load` fills it from `webui/src/soc/tours/catalog.json` (`tours[].id`). Validation: when
present, `tour` is a string in `ctx.tours` (else `NotesError` "{file}: {path}.tour {value!r} is not a
guided tour (catalog.json)"), and a highlight naming both `tour` and `open` is refused ("{file}:
{path} names both open and tour; choose one"). Output: every highlight in
`release-notes.gen.json` carries `"tour": <id or null>`. `docs/releases/whats-new.md` renders nothing
for it. The notes schema stays 1 (an additive optional field). `NotesHighlight` in `notes.ts` gains
`tour: string | null`.

---

## 6. The tours

`{n}` placeholders are filled from the catalogue, never from data. Sides are desktop only.
"Optional" steps are skipped when nothing resolves. Every step id is `<tour>.<name>`. The **Depends
on** column names the package and the fact or quoted label (with its file) each sentence relies on;
the part 2 anchor audit confirms each one on the integrated tree (TOUR-D23) and the label guard keeps
them true afterwards (12.3).

### 6.1 Shell aliases (`anchors.ts`)

| Anchor | Desktop selectors | Phone selectors | Pinned literal and file |
|---|---|---|---|
| `shell.nav` | `aside[aria-label="Primary navigation"] .nav-clip` | `button[aria-label="Open navigation"]` | `aria-label="Primary navigation"` and `className="nav-clip ..."` in `components/NavSidebar.tsx`; `aria-label="Open navigation"` in `AppShell.tsx` |
| `shell.case-manager` | `[data-testid="nav-case_manager"]` | none | ``data-testid={`nav-${item.id}`}`` in `NavSidebar.tsx`; `id: 'case_manager'` in `registry.tsx` |
| `shell.search` | `[data-testid="top-bar-search"]`, then `button[aria-label="Open search"]` | `button[aria-label="Open search"]` | both in `AppShell.tsx` |
| `shell.demo` | `[data-testid="demo-indicator"]` | the same | `DemoIndicator.tsx` |
| `shell.help` | `[data-testid="nav-docs"]` | none | `NavSidebar.tsx` template; `id: 'docs'` in `registry.tsx` |

### 6.2 Page anchors (`data-tour`, part 2)

| Anchor | File | Element |
|---|---|---|
| `cm.scopes` | `pages/CaseManager.tsx` | the `case-queue-band-row` div |
| `cm.queue-row` | `pages/CaseManager.tsx` | every queue row root (`case-queue-row`) |
| `cm.queue-empty` | `pages/CaseManager.tsx` | the queue's `EmptyState` (a wrapping `div` when `EmptyState` does not pass attributes through) |
| `cm.meta` | `pages/casedetail/CaseHeaderMeta.tsx` | the `case-detail-meta` root |
| `cm.tabs` | `pages/CaseDetail.tsx` | the `TabsList` named **Case sections** |
| `cm.take-action` | `pages/CaseDetail.tsx` | the **Take action** trigger button |
| `cm.facts` | `pages/CaseDetail.tsx` | the **Case facts** button (`case-inspector-toggle`) |
| `chat.composer` | `chat/composer/Composer.tsx` | the `composer-frame` element |
| `chat.scope` | `chat/composer/ScopeControls.tsx` | the scope chip button (wide and merged forms) |
| `chat.starters` | `chat/workspace/StartLayout.tsx` | every `starter-card` item |
| `chat.categories` | `chat/starters/CategoryPills.tsx` | the `category-pills` group |
| `chat.history` | `chat/workspace/HistoryRail.tsx`, `ThreadToolbar.tsx` | `HistoryRail`'s header row and `HistoryStrip`'s toggle (both in `HistoryRail.tsx`, rendered by `ChatWorkspace.tsx`); the toolbar **History** button (sheet mode) |
| `logs.query-bar` | `components/logs/explorer/QueryBar.tsx` | the `logs-query-bar` root |
| `logs.sources` | `SourceStrip.tsx` | the `logs-source-strip` root |
| `logs.chart` | `VolumeChart.tsx` | the `logs-volume` root (its title row when it is a `Panel`) |
| `logs.fields` | `FieldSidebar.tsx` | the sidebar's heading row, not the `nav` |
| `logs.event-row` | `components/logs/EventTable.tsx`, `EventPhoneList.tsx` | every event row |
| `src.figures` | `pages/Sources.tsx` | the `coverage-banner` KPI strip |
| `src.list` | `pages/Sources.tsx` | the **Connected sources** `Panel` |
| `src.source-link` | `pages/Sources.tsx` | every row's source name link |
| `src.last-test` | `pages/Sources.tsx` | every row's last test cell |
| `src.add` | `pages/Sources.tsx` | the `addSourceButton` element (one constant, rendered in the header and in the first-run **Connect your first source** state) |
| `src.browse` | SRC part 2's file (`sources/browse/BrowseConnectors.tsx` or the Sources page) | the **Browse connectors** button (SRC-D14, D17) |
| `src.demo-note` | `pages/Sources.tsx` | the `sources-demo-fixed` notice |
| `rb.figures` | `pages/Runbooks.tsx` | the **Runbook figures** KPI strip |
| `rb.trials` | `runbooks/library/TrialsPanel.tsx` | its `Panel` |
| `rb.library` | `pages/Runbooks.tsx` | the **Library** `Panel` (`runbooks-table-panel`) |
| `rb.gaps` | `pages/Runbooks.tsx` | the **Rules with no runbook** `Panel` |
| `rb.runs` | `pages/Runbooks.tsx` | the **Recent runs** `Panel` |
| `hunt.tabs` | `hunts/HuntsPage.tsx` | the tab list |
| `hunt.state` | `hunts/HuntsPage.tsx` | the `hunt-state-chip` badge |
| `hunt.days` | `hunts/ReportsTab.tsx` | the `hunt-day-list` |
| `hunt.summary` | `hunts/ReportView.tsx` | the `hunt-report-summary` |
| `hunt.lead-actions` | `hunts/LeadActions.tsx` | the `lead-actions` root |

Part 2 starts with the **anchor audit** on the integrated tree: for every row above, confirm the
element exists in the stated form after UIL, UIG1, UIG2, SRC, KGD, RBT and RBS; where a package moved
or renamed it, attach the attribute to the element that now plays the role. Then, for every step,
confirm each fact in its **Depends on** cell; where a fact changed, rewrite the sentence within the
copy rules (section 9) and record old and new text in `AS-BUILT.md`. The audit ends by filling
`__tests__/tour-labels.ts` (12.3) and freezing the copy.

### 6.3 Get to know the Console (`console`, any page, no grant)

| Step | Anchor (phone) | Side | When | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `console.welcome` | centred | | | Welcome to Agentic SOC | The AI agent investigates cases and recommends a verdict. Code decides which cases close on their own, against your organisation’s auto-close policy, and you review the rest. This tour shows where each of those happens. | #3 only |
| `console.nav` | `shell.nav` (phone: the menu button) | right | | Everything is in the navigation | Pages are grouped by job: Overview, Triage, Intelligence, Analytics, Communication and Platform. Ctrl+B (Cmd+B on a Mac) folds the navigation to icons. | the six labels in `registry.tsx` `FEATURE_GROUPS`; `aria-keyshortcuts="Control+B Meta+B"` in `NavSidebar.tsx` |
| `console.case-manager` | `shell.case-manager`, fallback `shell.nav` (phone: dropped) | right | `cases:read` | Your queue is in Case Manager | Open a case there to see what the agent found, the evidence and what to do next. The tour Triage a case walks through it. | **Case Manager** in `registry.tsx`; the catalogue title |
| `console.search` | `shell.search` | bottom | | Jump anywhere | Search, or press Ctrl+K (Cmd+K on a Mac), to open any page, setting, case or source. Type tour to find every guided tour. | the palette's **Guided tours** group (5.8 item 2); UIG2 keeps the search in the top bar |
| `console.demo` | `shell.demo` | bottom | Demo active | You are in Demo mode | Everything here is sample data. Real cases are hidden, and nothing here costs money or touches your real cases. This chip explains Demo mode and how it ends. | UIG2 one Demo indicator per page (the chip stays); `DemoIndicator.tsx` |
| `console.help` | `shell.help` (phone: dropped) | right | | Help is always here | The Help Center has the guides for this version and every guided tour. You can also ask Chat how something in the Console works. | **Help Center** and **Chat** in `registry.tsx` |

Variants. `console.nav` phone: **Everything is in the menu** / **Open the menu for every page,
grouped by job. The Help Center is at the bottom of it, with every guided tour.** `console.search`
phone: **Jump anywhere** / **Search opens any page, setting, case or source. Search for tour to find
every guided tour.** Last step: **Next tour: Triage a case** when available.

### 6.4 Triage a case (`case-manager`, page `case_manager`, `cases:read`)

| Step | Anchor (phone) | Side | Flags | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `case-manager.scopes` | `cm.scopes` | bottom | | Your queue | Active holds open cases that need work and All holds every case. Mine, Review and Event activity appear when they apply: your cases, automatic closes picked for a second look, and event clusters waiting for a signal. | **Active**, **Mine**, **Review**, **All** in `pages/CaseManager.tsx`; **Event activity** in `pages/casedetail/queue.ts` (UIL, UIG1 keep the band) |
| `case-manager.open` | `cm.queue-row`, fallback `cm.queue-empty` | right | `opensCase` | Open a case | Each row shows a case’s severity, risk, status and number. Select one to open it beside the queue. | UIG1 4.4.5: the severity word, **Risk N**, the status words and the outcome word stay on the row |
| `case-manager.meta` | `cm.meta` | bottom | `needsCase` | What the agent found | The verdict and its confidence come from the AI investigation. The risk score is worked out by code from the case’s inputs. Select a figure to see how it was calculated. | UIG1 header meta strip (verdict as glyph and words, the Explain triggers kept) |
| `case-manager.tabs` | `cm.tabs` | bottom | `needsCase` | Views of one case | Summary comes first, then Evidence, the AI investigation, Response, Activity and Chat; Alt+1 to Alt+6 move between them. On Response, Why this runbook says how the case’s runbook was chosen. | tab labels in `case-tabs.ts`; **Why this runbook** in `runbooks/run/WhyAttached.tsx` (RBS 8.4); TOUR-D25 |
| `case-manager.act` | `cm.take-action` | bottom | `needsCase` | Act on the case | Acknowledge, assign, escalate or close from here. Whether a case closes on its own is decided by code against your auto-close policy, never by the AI’s wording. | **Take action** in `pages/CaseDetail.tsx`; #3 |
| `case-manager.facts` | `cm.facts` | left | `needsCase` | Facts and questions | Case facts opens the inspector beside the case; press ] to show or hide it. The Chat tab, Alt+6, asks the assistant about this case. The assistant only reads: it never changes the case. | `aria-label="Case facts"` in `pages/CaseDetail.tsx`; **Chat** in `case-tabs.ts`; TOUR-D25 |

Variants. `case-manager.open` phone body: **Each row shows a case’s severity, risk, status and
number. Select one to open it.** `case-manager.open` fallback: **Cases appear here** / **When cases
arrive, each one is a row here. Select one to open it beside the queue.** (the `needsCase` steps are
then removed and this step ends the tour). `case-manager.tabs` phone: **Views of one case** /
**Summary comes first, then Evidence, the AI investigation, Response, Activity and Chat. On
Response, Why this runbook says how the case’s runbook was chosen.** `case-manager.act` noGrant
(`cases:write`): **Acting on a case** / **Your role can read cases but not change them. People who
work cases acknowledge, assign, escalate and close them from here.** `case-manager.facts` phone:
**Facts and questions** / **Case facts shows the case’s details. The Chat tab asks the assistant
about this case; it only reads and never changes the case.** Last step: **Next tour: Ask the
assistant** when available.

### 6.5 Ask the assistant (`chat`, page `chat`, no grant)

| Step | Anchor (phone) | Side | Flags | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `chat.ask` | `chat.composer` | top | | Ask in plain language | Ask about cases, logs, metrics or the Console itself. The assistant only reads: it never changes a case or a setting. Answers can be wrong, so check the evidence it cites. | #5 (one engine, read only) |
| `chat.scope` | `chat.scope` | top | | Choose what it reads | Pick the sources and the time range a question may read. With Auto, each lookup uses its own default window. | **Auto** in `chat/composer/ScopeControls.tsx` |
| `chat.starters` | `chat.starters` | top | optional | Suggestions from your work | These come from your own cases and change with them. Nothing is spent until you ask one. | starter cards in `chat/workspace/StartLayout.tsx` (UIG2 changes only the zone spelling) |
| `chat.categories` | `chat.categories` | top | optional | Ready-made questions | Prompts for investigating, hunting, posture and reports. Learn the app answers questions about the Console from its guides. | **Learn the app** in `chat/starters/CategoryPills.tsx` |
| `chat.history` | `chat.history` | right | | Your conversations | Newest first, and visible only to you. A chat about a case stays with that case instead. | #5 (Case Manager chat stays case-scoped) |

The tour navigates to `chat` without options, so an open conversation stays open; the start screen
steps are then skipped. Last step: **Next tour: Search logs** when available.

### 6.6 Search logs (`logs`, page `logs`, `sources:read`)

| Step | Anchor (phone) | Side | Flags | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `logs.query` | `logs.query-bar` | bottom | | One query language | Write field:value conditions joined with and, or and not. The same query runs on every source you pick. Query syntax lists every operator. | **Query syntax** in `components/logs/explorer/QueryBar.tsx` (UIG2 moves the modules onto panels) |
| `logs.sources` | `logs.sources` | bottom | | Pick the sources | Each source shows how many records matched, or why it could not run the query. | `SourceStrip.tsx` (UIG2 untruncated names) |
| `logs.chart` | `logs.chart` | bottom | | Records over time | Split the chart by level, by kind (alert, event or undeclared) or by source. Drag across the bars to look at that span. | the splits **Level**, **Kind**, **Source** in `VolumeChart.tsx` |
| `logs.fields` | `logs.fields` (phone: dropped) | right | optional | Fields in the results | Each field and how many matching records have it. Open a field for its top values, then filter for or filter out a value. | **Filter for** and **Filter out** in `FieldSidebar.tsx` |
| `logs.event` | `logs.event-row` | top | optional | Open a record | Select a row to see all its fields and the records around it. | `EventTable.tsx`, `EventPhoneList.tsx`, the one event sheet |

### 6.7 Connect and test a source (`sources`, page `sources`, view `list`, `sources:read`)

| Step | Anchor (phone) | Side | When and flags | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `sources.figures` | `src.figures` | bottom | optional | Coverage at a glance | How many sources are enabled, how many events arrived in the last 24 hours, the cases they opened and which sources need attention. | the tiles **Sources enabled**, **Events in 24 hours**, **Cases opened**, **Need attention** in `pages/Sources.tsx` |
| `sources.list` | `src.list` | bottom | optional | Your sources | Each source with its status, its recent volume and when it was last tested. | **Connected sources** and **Last test** in `pages/Sources.tsx` (SRC part 2) |
| `sources.page` | `src.source-link` | right | optional | A page for each source | Open a source for its overview, feeds, fields, events, test, configuration and history. | the source page tabs (SRC part 2) |
| `sources.test` | `src.last-test` | left | optional | Test connection | When each source was last tested. Test connection, on a source’s page, checks that a pull source can be reached and read, or that a receiver is getting records, and shows a sample of what it sees. | **Test connection** (SRC part 2 test panel) |
| `sources.connectors` | `src.add`, fallbacks `src.browse`, `src.demo-note` | bottom | optional | Add a source | Add source walks you through choosing a connector or a vendor preset, connecting it and mapping its fields. A pull source is tested before it is saved; a receiver checks delivery after. Under a key field that has a guide, Where do I find this? shows how to get the key. | **Add source** in `pages/Sources.tsx`; presets (SRC part 2); **Check delivery** in `sources/add/AddSourceSteps.tsx`; **Where do I find this?** (KGD part 2) |

Variants of `sources.connectors`. Demo: **Connectors in Demo mode** / **These sources are managed for
you. Browse connectors lists every connector and vendor preset with its setup steps and where to
find its keys.** noGrant (`sources:manage`): **Connectors** / **Browse connectors lists every
connector and vendor preset with its setup steps. Ask a SOC administrator to connect one.**
Fallback (any other viewer for whom Add source is not shown, such as a list holding Demo sources
with Demo off): **Sources managed for you** / **These sources are managed for you. Browse connectors
lists every connector and vendor preset with its setup steps.** Labels: **Browse connectors** and
**Ask a SOC administrator to connect one.** (SRC 9). Resolved against the integrated tree: when KGD
part 2 did not merge, the last sentence of the default body is removed; when SRC's Browse connectors
did not merge, `src.browse` is removed from the fallbacks and the Demo and fallback bodies become
**These sources are managed for you, so Add source is hidden.**

### 6.8 Work with runbooks (`runbooks`, page `runbooks`, view `list`, `runbooks:read`)

| Step | Anchor (phone) | Side | Flags | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `runbooks.figures` | `rb.figures` | bottom | | Runbooks at work | Published runbooks, how many runs started and completed, how many cases have a runbook and what needs attention. | the tiles of **Runbook figures** in `pages/Runbooks.tsx` (UIL static frames) |
| `runbooks.trials` | `rb.trials` | bottom | optional | Try before you publish | A version in trial guides a separate investigation beside the normal one on sampled cases, so you can compare the two before you publish it. | `runbooks/library/TrialsPanel.tsx` |
| `runbooks.library` | `rb.library` | top | | The library | Every runbook and its state: Draft, In review, In trial, Published or Retired. Open one to read its steps and when it applies. | state words in `runbooks/shared/labels.ts` |
| `runbooks.gaps` | `rb.gaps` | top | | Rules with no runbook | Rules that raised cases recently but match no published runbook. Each one is a gap worth covering. | **Rules with no runbook** in `pages/Runbooks.tsx`; RBS keeps the panel's rule |
| `runbooks.runs` | `rb.runs` | top | | Runs on cases | On a case, Response shows the runbook, its steps and Why this runbook, which says how it was chosen. A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy. | **Why this runbook** in `runbooks/run/WhyAttached.tsx` (RBS 8.4); the RBS-D24 sentence verbatim (RBS 9.1) |

Variants. `runbooks.trials` grant (`runbooks:manage` or `runbooks:publish`): **Try before you
publish** / **A version in trial guides a separate investigation beside the normal one on sampled
cases, so you can compare the two before you publish it. A runbook with no published version is
listed in Start runbook under In trial (not published yet) until it is published.** (label
**In trial (not published yet)**, `runbooks/run/picker.ts`, RBT-D3.) `runbooks.library` grant
(`settings:manage`): **The library** / **Every runbook and its state: Draft, In review, In trial,
Published or Retired. Open one to read its steps and when it applies. How a runbook is chosen, in
Settings under Integrations, Runbooks, sets how a case gets its runbook.** (label **How a runbook is
chosen**, `runbooks/selection/SelectionCards.tsx` or `pages/settings/runbooks.tsx`, RBS 8.1.)
Opening a runbook from the library pauses the tour (TOUR-D12); Resume returns to the library.

### 6.9 Hunts and the daily review (`hunts`, page `hunts`, view `list`, `hunts:read`)

| Step | Anchor (phone) | Side | Flags | Title | Body | Depends on |
|---|---|---|---|---|---|---|
| `hunts.tabs` | `hunt.tabs` | bottom | | The daily event review | Reports, Leads, Schedule and Metrics for the review that reads your event logs on a schedule and looks for leads. | tab words in `hunts/text.ts` (UIG2 panels) |
| `hunts.state` | `hunt.state` | bottom | optional | On or off | The review is off until someone with permission turns it on after a passing source test. When it is on, this shows its next run, 06:00 by default, in the review’s time zone. | the chip words **Off** and **On · next run {day} 06:00 ({zone})** (UIG2 6.1); `HuntingSchedule` defaults |
| `hunts.days` | `hunt.days` | right | optional | One report per day | Select a day to read what the review found. | `hunts/ReportsTab.tsx` day list (UIG2) |
| `hunts.summary` | `hunt.summary` | bottom | optional | What it read | How many leads it found, what it read and any problems with the data, with the exact queries it ran. | `hunts/ReportView.tsx` summary and reads (UIG2) |
| `hunts.leads` | `hunt.lead-actions` | top | optional | Work a lead | Grade a lead Useful, Benign or Not enough information. Your role decides which other actions you see: Promote opens a case held for a person, Investigate starts an AI investigation, and Mark benign hides the lead from later reports for the days you choose. | **Useful**, **Benign**, **Not enough information** in `hunts/text.ts`; **Promote**, **Investigate**, **Mark benign** in `hunts/LeadActions.tsx` |

Variants. `hunts.state` Demo: **Sample reports** / **In Demo mode the review’s reports are sample
data, so you can see what it finds without reading a real source.** `hunts.leads` Demo: **Work a
lead** / **Grade a lead, promote it to a case, start an AI investigation or mark it benign from here.
In Demo mode these actions are turned off.** A viewer with none of the lead actions has no
`lead-actions` root, so the optional step is skipped. Choosing the Leads, Schedule or Metrics tab
pauses the tour (TOUR-D12); selecting a day or a lead in Reports does not.

### 6.10 Shared strings (`copy.ts`)

**Next**, **Back**, **Done**, **Close the tour**, **{Tour title} · Step {n} of {total}**, **Next
tour: {title}**, **This part is not on screen right now.**, **Opening {page label}…**, **Tour
paused**, **Resume it from the Help Center or search.**, **The tour did not start**, **Save or discard
your changes on this page, then start the tour again.**, **The tour could not load**, **Check your
connection and try again.**, **Take the tour**, **Take it again**, **Resume**, **Resume the tour**,
**Take the tour of this page**, **Take the triage tour**, **Take the chat tour**, **New to chat?**,
**About 1 minute**, **About {n} minutes**, **Not taken**, **Taken**, **In progress**, **Updated since
you took it**, **Guided tours**, **Short walkthroughs you can take at any time.**, **Tour offers in
Settings**, **Take the tour: {title}**, **Resume the tour: {title}**, the offer toast (5.8.7) and the
switch (5.9). These are final.

---

## 7. Non-negotiables

| # | How the package holds it | Test |
|---|---|---|
| 1 | No log or source read; the tour reads the DOM and the personal preferences only | `tour-host.test.tsx::the host makes no request except the preference read and writes` (spy on `api`) |
| 2 | Finishing a tour is a human preference write, audited before it is saved; no agent action is involved | `test_round21_tour_prefs.py::test_finishing_a_tour_is_audited_once_and_a_resend_writes_no_row`, `::test_the_row_is_refused_with_503_when_the_audit_is_down` |
| 3 | Copy says code decides closes, and that a guiding runbook can change a conclusion but never closes or escalates; the tour never acts on a case and never reaches `decide()` | `tour-copy.guard.test.ts::no step says the AI closes a case`; no backend decision code changes (`git diff` empty under `engine/`) |
| 4 | No ingestion change | none needed |
| 5 | The chat tour describes the one engine; no new chat entry point | `defs.test.ts::the chat tour starts no conversation` (no `newChat` option) |
| 6 | No model call | `tour-host.test.tsx::the host makes no request except the preference read and writes` |
| 7 | Nothing is sent to a model | as 6 |
| 8 | No enrichment | none needed |
| 9 | All copy is static bundle text rendered as text nodes; the one DOM value read (a case id) is validated and only used as a route option | `tour-copy.guard.test.ts::copy holds no placeholder but catalogue fields`; `tour-host.test.tsx::an invalid case id on the first row is ignored` |
| 10 | One gentle offer for new accounts, switchable off; existing accounts are not pushed | `tour-offer.test.tsx`; `test_round21_tour_prefs.py::test_an_existing_account_is_not_stamped` |
| 11 | Engine and state tested in part 1; breadth (tours) degrades to centred or skipped steps | sections 12.2 and 12.3 |
| 12 | Three keys in the existing `user_prefs` document; no namespace, index, table or mapping | `test_round21_tour_prefs.py::test_the_keys_live_in_the_prefs_bucket_only` |

---

## 8. Demo at $0

* Tours make no API call except `GET /api/prefs/user` just before the marker, and `PUT
  /api/prefs/user` for the marker and the offer; the marker lives in the real personal preferences
  and the audit row goes to the real audit log, never a Demo store (the What's new rule). No model
  call, no source read, no Demo store write. Selecting the first queue row in the triage tour reads
  the case as any person opening it does (its read-only events read and the coalesced
  `case.events_viewed` row).
* Variants apply: **You are in Demo mode** in the Console tour; **Connectors in Demo mode** on
  Sources; **Sample reports** and the disabled lead actions on Hunts.
* What the user sees in the seeded Demo once 0.2.2 is built: the What's new welcome or update dialog
  lists the featured **Guided tours** highlight with **Take the tour**; the Help Center shows the
  **Guided tours** panel with all seven tours (Admin holds every grant); searching **tour** lists them;
  the help tips of Logs, Sources, Runbooks and Hunts carry **Take the tour of this page**; Case Manager
  offers **Take the triage tour**. A fresh `run-demo.sh` (which posts `setup/complete` as the seeded
  account) stamps the offer, which appears from the next page load in a browser tab where What's new
  did not open, and never on Chat.
* Every tour runs in the Demo with data on every page: cases in Case Manager, starters in Chat,
  records in Logs, the Demo sources with Browse connectors, a runbook in trial, seven hunt reports.

---

## 9. Copy rules

The engine copy (sections 5 and 6.10) is final; the step copy (6.3 to 6.9) is frozen by the part 2
anchor audit (TOUR-D23). Rules (guarded in 12.3): British spelling; sentence case; no em or en dash;
no "playbook"; "Demo mode" (never "Demo Mode") in tour copy; no figure except key names (Ctrl+B,
Cmd+B, Ctrl+K, Cmd+K, Alt+1, Alt+6, ]), **06:00** and **24 hours** (the `{n}`, `{total}` and
`{n} minutes` placeholders come from the plan and the catalogue); a time names its zone (**06:00 by
default, in the review’s time zone**); log rows are records, never events, except inside a quoted
label (R20-D4); no stale counts ("six tabs", "21 checks"); never "the AI closes" a case; the
guidance sentence of RBS-D24 is quoted verbatim; every quoted Console label exists verbatim in the
file named for it; the curly apostrophe U+2019 as in **Can’t verify setup state**, in the catalogue
too; the ellipsis character in **Opening {page label}…**; the middle dot U+00B7 in the progress
line. Loading rules: L1 (the card never draws a moving mark), L3 (the opening line appears after 200
ms), L5 (one label), L10 (reduced motion: nothing moves). The naming contract holds: "Agentic SOC"
only.

---

## 10. Accessibility

* **Semantics.** Step: a portalled `div` with `role="dialog"` (card or sheet), `aria-labelledby`
  the heading, `aria-describedby` the progress line and the body; never `aria-modal`, never
  `data-state`. Spotlight and dots `aria-hidden`. The offer is a sonner toast in its polite live
  region.
* **Focus.** TOUR-D20. The offer never takes focus; **Alt+T** reaches it (sonner's hotkey). The
  heading has `tabIndex={-1}` and a visible focus style only with `focus-visible`.
* **Keyboard.** The tour adds no document key listener and is not a Radix layer. Inside the step:
  Tab moves through its buttons and then leaves the step (no trap; the step is portalled at the end
  of the page, so Shift+Tab from the top of the page reaches it); Escape ends the tour; Left and
  Right move steps; Enter and Space activate buttons; Alt+1 to Alt+6 and `]` still reach an open case
  (TOUR-D25); other keys typed in the step belong to the step, as in any dialog. Outside the step,
  with a step shown, every page key works as without the tour: Alt+1 to Alt+6, `]`, `[`, `/`, `?`, J
  and K in Case Manager, Ctrl+K, Ctrl+B, the Logs keys, Escape in the chat composer (stops a running
  answer) and on a navigation flyout, and case hover cards open (tested, 12.2 and 12.3).
* **Screen readers.** Each step makes sense alone; no instruction relies on colour or position.
* **Reduced motion.** No transition on the spotlight or the card; scrolling is instant.
* **Forced colours.** Ring in `Highlight`, no dim, card borders in system colours.
* **Zoom and reflow.** TOUR-D19 switches to the sheet at 200% zoom on a 1280 by 720 window and at 320
  by 256; the sheet scrolls inside; text spacing overrides do not clip (WCAG 1.4.4, 1.4.10, 1.4.12).
  A 1280 by 450 window keeps the desktop anchors with the sheet presentation.
* **Not obscured.** The card avoids its anchor by placement (5.6.2); in the sheet layout the anchor
  is revealed above the sheet; the offer never shows on Chat, where a phone's composer sits under
  the toast (WCAG 2.4.11).
* **Targets.** 32px buttons on desktop (above 24px, WCAG 2.5.8), 44px in the sheet.
* **Contrast.** The ring uses `--ring`, already gated on background, card and canvas in both themes
  (`scripts/gate-contrast.mjs` 112, 113, 208); the card uses `--popover` and `--popover-foreground`.

---

## 11. Performance and entry bytes

**Entry chunk.** Measured on a scratch copy of `dfbcd6bf`, `vite build` unstamped, base 318,017 B:

| Gate variant | Entry | Delta |
|---|---|---|
| Revision 1: one Suspense boundary, store in `tours/start.ts` | 318,291 B | +274 B (gate 543 B, store 90 B) |
| Two boundaries, store in `tours/start.ts` | 318,363 B | +346 B (gate 615 B, store 90 B) |
| Two boundaries, offer branch also checks `tours_auto` | 318,382 B | +365 B |
| **Two boundaries, store folded into the gate module (TOUR-D6)** | **318,354 B** | **+337 B** (gate 705 B) |
| Two boundaries, folded, `useState` counter for the store (the fallback) | 318,281 B | +264 B (gate 632 B) |

Allowance 350 B (plan 5.5). Part 1 adds 0 B (the store is not reached from the entry graph until
part 2). Part 2 measures again on the integrated tree, stamped as CI builds it, per file through the
source map, and records it in `AS-BUILT.md`; if it is over 350 B it applies the counter fallback
(a change to the gate module only, 5.4). Nothing else enters the entry. No baseline rebase.

**Lazy chunks.** Everything else is lazy: the host chunk (host, runner, planner, placement,
resolver, layers, marker, card, sheet, spotlight, offer, the seven definitions and copy) at most
34,000 B raw; `entry.ts` and `TourStart.tsx` in a small shared chunk at most 4,000 B raw; the Help
Center panel, palette group, Case Manager and prompt library additions inside their existing chunks.
The host chunk is loaded only on a request, a stored offer, or by `startTour`; it never imports the
release notes or `WhatsNewHost.tsx`.

**Runtime.** One `querySelectorAll` per animation frame during an anchor wait of at most 4 s; one
modal check every 500 ms while a step is preparing or shows; position updates throttled to one per
frame; no work when no tour runs. Layout shift caused by the tour: 0 (fixed and portalled elements
only).

**Backend.** No new route; the marker is one `GET` and one `PUT /api/prefs/user`, the offer one
`PUT`; the stamps add one KV patch to account creation and to the first setup completion.

---

## 12. Tests

### 12.1 Backend (pytest, offline, real stores)

`backend/tests/test_round21_tour_prefs.py`:

* `test_tour_keys_are_normalised_on_load`: valid lists, offers and bools kept; invalid items dropped;
  a repeated id keeps its last position; more than 30 keeps the newest 30; a non-list `tours_seen`,
  a bad offer (`console:4`, `Console:1`, `console`) and a non-bool switch removed.
* `test_a_null_offer_clears_the_key`: `PUT /api/prefs/user` with `{"misc": {"tours_offer": null}}`
  leaves no key.
* `test_switching_off_clears_the_offer_in_one_write`: `{"misc": {"tours_auto": false,
  "tours_offer": null}}` leaves `tours_auto` false and no offer, with no audit row.
* `test_a_bad_tour_value_never_fails_the_bucket`: saved views and the theme survive.
* `test_finishing_a_tour_is_audited_once_and_a_resend_writes_no_row`: one `user.preferences_updated`
  row naming `tours_seen`, none for the same list again.
* `test_the_offer_and_the_switch_are_not_audited`.
* `test_the_row_is_refused_with_503_when_the_audit_is_down`: nothing saved.
* `test_the_row_goes_to_the_real_log_with_demo_on_and_off`.
* `test_new_accounts_are_stamped_with_the_offer`: `POST /api/users`, `POST /api/setup/account`,
  single sign-on create, and the seeded admin on a completed installation get `console:3`; the
  creator's bucket is unchanged.
* `test_a_missing_notes_file_still_stamps_the_offer`.
* `test_setup_complete_stamps_the_caller_once`: the first completion stamps the caller (sign-in on)
  and the shared bucket (sign-in off); a second completion stamps nothing.
* `test_setup_complete_stands_when_the_stamp_fails`.
* `test_an_existing_account_is_not_stamped`: a restart of a completed installation and a settings
  write leave an existing bucket without `tours_offer`.
* `test_the_keys_live_in_the_prefs_bucket_only`: the KV namespaces written are `user_prefs` (and the
  audit sink).
* `test_user_delete_and_factory_reset_clear_the_tour_keys`.
* `test_the_stamped_tour_is_the_console_tour_of_the_catalogue`: reads
  `webui/src/soc/tours/catalog.json` and finds the id of `TOUR_OFFER_NEW_ACCOUNT` (the pattern of
  `test_latest_update_id_is_the_newest_id_the_console_notes_name`).

`backend/tests/test_round16_whats_new.py`: `test_a_stamp_without_an_id_or_a_name_writes_nothing`
becomes `test_a_stamp_without_a_name_writes_nothing_and_a_new_account_gets_both_keys`: the empty
name writes nothing; `"ana"` writes `{"misc": {WHATS_NEW_SEEN_PREF_KEY: latest,
TOURS_OFFER_PREF_KEY: "console:3"}}`; with `latest_update_id()` patched to `None`, `"ana"` writes the
offer alone. Run `test_round16_wp01_foundations.py`, `test_round16_fxe.py` and
`test_round16_wp18b_records.py` and update an exact-misc expectation only where it names the stamp.

`scripts/test_build_release_notes.py`: existing cases unchanged (the `tours` default);
`test_a_tour_must_name_a_catalogue_tour_and_excludes_open` (with `make_ctx(...)` given `tours`),
`test_the_generated_highlights_carry_a_tour_field`, `test_context_load_reads_the_catalogue_tours`.

### 12.2 Vitest, part 1 (`webui/src/soc/tours/__tests__/`, fixture definitions on a fixture page)

* `store.test.ts` (the store in the gate module): subscribe, set, unsubscribe; listeners added during
  emit are safe; the gate re-renders the lazy host on a request change.
* `plan.test.ts`: `when.grant`, `when.demo`, phone drops and phone anchors under `MOBILE_QUERY` only,
  copy precedence (demo, noGrant, grant, phone, default), the fallback copy replacing grant, phone and
  default but not demo or noGrant, availability by `pageOpenable` and `requires`.
* `runner.test.ts`: every row of the table in 5.5, including optional removal in both directions,
  the fallback on an `opensCase` step removing `needsCase` steps, the empty plan ending `closed`,
  `DIALOG_OPENED` from `preparing`, `CASE_OPENED` with `travel: 'quiet'`, and `hidden` to
  `preparing` with `travel: 'resume'`.
* `place.test.ts`: the preferred side; the flip to the opposite side, then the others; the cross-axis
  shift 16px inside; clamping when nothing fits; a target partly off screen placed against its
  visible part; the centred point.
* `anchors.test.ts`: aliases, `data-tour`, first visible list match, visibility rules (zero box,
  `inert`, `aria-hidden` on the element itself and on an ancestor, `visibility: hidden`), the
  `shell.nav` alias resolving to `.nav-clip` and never to the strip, the 300 ms fallback grace, the
  4,000 ms timeout, panel title row redirection and a panel with no title row, `reveal` restoring
  inline styles and never scrolling a fixed target.
* `layers.test.ts`: `modalDialogOpen()` true for a modal Radix dialog, an alert dialog and the
  palette; false for a popover in a popper wrapper, a `data-case-sheet` sheet, an inspector beside
  the page and the tour's own step.
* `tour-host.test.tsx`: a started tour focuses the heading; Next and Back move focus; a re-show after
  a dialog does not; a case the person opened advances without moving focus; Escape inside ends, a
  document listener never sees it, Escape outside reaches the page with `defaultPrevented` false;
  arrows only inside; focus returns to the invoker, else the first-step focus holder, else
  `#socMain`; hides under a modal dialog, not under a popover, a case sheet or its own step; the view
  rule for `view: null` (an open case, conversation or query kept) and `view: "list"` (an open
  runbook, a source page and the Hunts Leads tab each replaced by the bare page through `navigate`;
  a selected Hunts report or lead kept); pause on a page change it did not make and, for a list
  tour, on leaving the list view, but not on selecting a Hunts day, with progress kept and the toast;
  resume from progress returns to the list; the marker read before the write and merged (an entry
  another tab saved is kept), mirror only when `loaded` is false or the read fails, the mirror merged
  into the next save and cleared; the first case opened through the router; an invalid case id
  ignored; a navigation guard ends `blocked`; StrictMode mount, unmount and mount keeps the request,
  a real unmount clears it; the host makes no request except the preference read and writes.
* `tour-keys.test.tsx`: with a step shown, `blockingDialogOpen()` and `anyLayerOpen()` read false,
  `CaseHoverCard`'s modal check lets a card open, the `onboarding.ts` `anotherDialogOpen()` reads
  true, and no element matches `[role="dialog"][data-state="open"]`.
* `tour-offer.test.tsx`: the offer rule table (each condition alone blocks it: not loaded, no stamp,
  a bad stamp, the switch off, What's new pending, What's new opened in this tab, the page is Chat, a
  record open, a modal open, under 1,500 ms); What's new settling `'nothing'` lets it show (an older
  marker with no highlight this viewer can use, a marker from a newer build, this browser's mirror);
  an unset outcome after 10,000 ms keeps it for the next load; shown once, the decrement on show, the
  three buttons' writes, the tab flag, no focus change; a stamp written after the preferences were
  read shows nothing until the next load (TOUR-D5).
* `tour-card.test.tsx` and `tour-sheet.test.tsx`: semantics (`role`, labels, no `aria-modal`, no
  `data-state`, `data-tour-step`), the classes `z-[42]` and, for the spotlight, `z-[41]`, the
  progress line, Next tour on the last step, the missing and opening lines, `aria-disabled` while
  preparing, 44px sheet buttons, the sheet query, and a 1280 by 450 window giving desktop anchors in
  the sheet.
* `spotlight.test.tsx`: geometry (4px grow, clamped 2px inside the viewport), no dim in the sheet
  layout, `aria-hidden`, no element in centred steps.
* `catalog.contract.test.ts`: section 5.3 rules, including `requires` equal to the registry `perm`,
  `view` only with a page, the curly apostrophe, and `onListView` for each of its three pages with
  and without their record options.
* `whats-new/__tests__/host.pushed.test.tsx`: opening the automatic dialog sets the tab flag and
  settles `'opened'`; a plan of `null` settles `'nothing'`; a forced re-open sets neither.
* `soc/__tests__/customization.tours.test.tsx`: the switch reads `tours_auto`; off writes
  `{ tours_auto: false, tours_offer: null }`; on writes `{ tours_auto: true }` only.

### 12.3 Vitest, part 2

* `whats-new/__tests__/gate.test.tsx` (renamed gate): the existing cases, plus: a request loads the
  tour host; a stored offer loads it once preferences are read; neither loads nothing; a failed tour
  chunk renders nothing; a tour request while the What's new host is mounted never hides it (two
  boundaries).
* `tours/__tests__/defs.test.ts`: each definition at most six steps, ids unique and prefixed, every
  definition in the catalogue and back, the chat tour has no `newChat`, sides valid.
* `tours/__tests__/tour-anchors.contract.test.ts`: every anchor, fallback and phone anchor named by a
  definition is an alias or appears as `data-tour="<id>"` in the file 6.2 names; every `data-tour`
  literal under `src/` (tests excluded) matches the grammar of TOUR-D24 and is used by a definition;
  every alias's pinned literal exists in its file, `aria-label="Primary navigation"` and `nav-clip`
  among them.
* `tours/__tests__/tour-copy.guard.test.ts`: section 9 over the definitions, `copy.ts` and
  `catalog.json` (dashes, retired word, "Demo Mode", allowed figures, no "AI closes", placeholders
  only from catalogue fields, "event" only inside a quoted label in the Logs tour, the RBS-D24
  sentence verbatim in `runbooks.runs`); and the label check: for every entry of
  `__tests__/tour-labels.ts` (`stepId -> { text, file }[]`, filled by the anchor audit from the
  **Depends on** cells), `text` appears in one of the step's copies and verbatim in `file` (as a
  string literal or JSX text). The spelling and relative-time guards read the folder (4.1).
* `soc/pages/__tests__/CaseManager.tours.test.tsx`: the entry points; and, with a triage step shown,
  Alt+2 selects Evidence and `]` toggles the inspector with focus in the page and with focus in the
  step, while `a` typed in the step opens no action (TOUR-D25); `/` focuses the queue search.
* `soc/chat/composer/__tests__/Composer.tour-escape.test.tsx`: with a chat step shown and focus in
  the composer, Escape stops a fake running turn.
* `soc/components/__tests__/nav-rail.tour-escape.test.tsx`: with a step shown, Escape closes an open
  navigation flyout.
* `soc/components/__tests__/CaseHoverCard.tour.test.tsx`: with a step shown, a case hover card opens.
* `soc/__tests__/command-palette.tours.test.tsx`, `soc/pages/__tests__/Docs.tours.test.tsx`,
  `soc/chat/composer/__tests__/PromptLibrary.tours.test.tsx`,
  `soc/whats-new/__tests__/dialog.tour.test.tsx`, `soc/whats-new/__tests__/highlight-row.tour.test.tsx`,
  `soc/components/__tests__/PageHeader.help-footer.test.tsx`: each entry point shows only for an
  available tour, labels by state, closes its container before starting, and starts the right id.
* A Vitest contract reading `docs/getting-started/tours.md`: every catalogue title appears in it.

### 12.4 Bundle (`bundle-first-paint.test.ts`, run with `REQUIRE_DIST_BUILD=1`)

* `the tour engine stays off first paint`: no module under `soc/tours/` on the first-paint graph;
  `WhatsNewGate.tsx` reaches the host only through `import('../tours/TourHost')`; a lazy
  `TourHost-*.js` chunk exists and is not modulepreloaded; **Close the tour** is not in the entry; the
  tour chunk contains neither the first highlight title of `release-notes.gen.json` nor any module of
  `whats-new/WhatsNewHost.tsx`.

### 12.5 Compatibility and determinism

* Older backend: `tour-host.test.tsx::a stored null offer is no offer`.
* Older Console: the keys are ignored (no test; the backend accepts and normalises them).
* Rollback lane: run once with a bucket holding the three keys; the pinned v0.2.0 build loads it.
* Demo determinism: the Playwright run records the planned step ids per tour, width and theme; two
  runs on a fresh seeded Demo must match.

### 12.6 Browser pass (part 2)

`docs/research/2026-12-round21/tour/measure-tours.mjs` (the Round 20 `measure-chat.mjs` pattern: a
production build served by `vite preview` against a seeded Demo; Playwright from its resolution path;
axe-core from `webui/node_modules`; the sign-in name and password as options or environment variables,
never in the file). It runs on its **own** fresh seeded Demo, never the shared one, because it
finishes tours (audited `tours_seen` rows) and consumes offers; before each run it resets the
account's tour keys with one `PUT /api/prefs/user` (`tours_seen: []`, `tours_offer: null`,
`tours_auto: true`) and clears the browser's storage. For each tour at 1440 by 900 and 390 by 844,
light and dark: start from the Help Center panel, then for every step: axe 0 violations; the
spotlight within 2px of the anchor's target rect; with `pointer-events: auto` forced on
`[data-tour-spotlight]` for the check only, `document.elementFromPoint` at the midpoint of each
ring edge returns the spotlight (so no shell layer covers it, the navigation included); layout shift
caused by the tour 0; a screenshot. Also: Alt+2 and `]` with a triage step shown; Escape in the chat
composer with a chat step shown; reduced motion; forced colours (Chromium emulation) for the Console
and triage tours; 320 by 256 and 1280 by 450 for the sheet; the offer toast reached with Alt+T on
Overview; at 390 by 844 the offer never shows on Chat and does not overlap a registered bottom bar.
Results in `MEASURE.md`. Manual NVDA with Firefox and VoiceOver with Safari, one tour each, if a
machine is available; otherwise a known limitation.

---

## 13. Docs and records handed to REC

* **Help Center:** new `docs/getting-started/tours.md` **Guided tours** (what a tour is; the seven
  tours with what each covers and who can take it; how to start one from the Help Center, search,
  page help, Case Manager, the Chat prompt library and What's new; the one offer to new accounts,
  shown at most three times, never in a browser tab where What's new opened, never on Chat, and from
  the next page load after the setup wizard; the switch; keyboard, including that Alt+1 to Alt+6
  work while a step shows; phones; Demo mode as a way to see the tours with data; what is recorded:
  finishing a tour is saved to your account and recorded as a personal preference change, nothing
  else). `mkdocs.yml` Get started: **Guided tours: getting-started/tours.md** after **Your first
  case**; a line in `getting-started/index.md`. `reference/configuration.md`: three rows (the keys
  and the audit sentence). `reference/api.md`: the audited list names `misc.whats_new_seen` and
  `misc.tours_seen` beside the Round 14 keys (it omitted `whats_new_seen`). `administration/settings.md`:
  the switch. `USAGE.md`: one paragraph. `development/ui-standard.md`: a **Guided tours** section
  (non-modal, never a Radix layer, anatomy, layers, anchor grammar and rule, copy rules, the one-offer
  rule, the review checklist item "a page change that moves an anchor or a quoted label updates the
  definition and `tour-labels.ts`"). `development/design-system.md`: the tour engine as a Console
  module, not a design-system export.
* **CHANGELOG** `[Unreleased]`: "Guided tours: seven short tours of the Console, started from the
  Help Center, search, page help, Case Manager, the Chat prompt library or What's new; one offer to
  new accounts" and the contracts (three `misc` keys, `tours_seen` audited, the stamps, the `tour`
  field of release notes, the `OnboardingGate` rename).
* **What's new 0.2.2** featured highlight: id `guided-tours`, kind `new`, area `help`, title **Guided
  tours**, summary **Seven short tours show where things are: the Console, triaging a case, Chat,
  Logs, sources, runbooks and hunts. Start one from the Help Center or by searching for tour.**,
  `tour: "console"`, `help: "getting-started/tours/"`, screenshots of the triage tour's **Your queue**
  step in light and dark from the measurement run.
* **Known limitations:** no screen reader pass in the sandbox (unless done); a tour typed as a link
  is not supported; phones drop the steps whose anchors live in the menu; the triage tour opens the
  first case in the queue when none is open; existing accounts are not offered a tour; after the
  setup wizard the offer waits for the next page load; two tabs finishing tours at the same instant
  can still race.
* **ROADMAP:** tour deep links and tour links from the installed Help Center (same origin); a
  getting-started checklist for administrators; hotspots for new features; tours for Settings and
  Analytics; a key-guide step on a source's Configuration tab.
* **AGENTS.md:** layout lines for `webui/src/soc/tours/**` and `webui/src/soc/onboarding.ts`; the
  `WhatsNewGate` name in the layout and Round 16 lines becomes `OnboardingGate` (the gate module now
  holds the tour request store); the three `misc` keys and the stamps; the round bullet.
* **Journal** entries per part (the orchestrator appends them).

---

## 14. Build parts and gates

**Part 1 (wave 2).** 1) Backend keys, audit list, `prefs_bucket_id`, stamps and tests, the catalogue
parity test. 2) `onboarding.ts`, re-exports, the tab flag and the What's new outcome in
`WhatsNewHost.tsx`. 3) The request store and `loadTourHost` in `WhatsNewGate.tsx` (the gate itself
unchanged); catalogue, types, planner, runner, placement, layers, resolver, storage, marker, entry
helpers, `TourStart`, card, sheet, spotlight, offer, host, all on fixture definitions;
`defs/index.ts` empty. 4) The switch and its search words; `TourPrefsMisc`. 5) Regenerate the console
map (`npm run gen:console-map`) and the knowledge corpus (`scripts/build_app_knowledge.py`). 6) A
scratch build with the folded gate wired locally to measure the entry (not committed). Gates: section
5.10 of the plan (pytest with the count, ruff, `npm run build`, `test:strict` zero stderr, lint,
design gates, `check:types`, `docs:check`, `check_docs.py`, `build_app_knowledge.py --check`,
`check_version.py`, `build_release_notes.py --check`, the CI contract). Hand-off note
`HANDOFF-part2.md` with the measured bytes and a Journal entry.

**Part 2 (wave 3).** 1) Anchor audit (6.2) on the integrated tree: anchors, the **Depends on**
facts, the resolved drafts and `tour-labels.ts`, recorded in `AS-BUILT.md`; remove a stray KGD
anchor if one merged (4.3). 2) `OnboardingGate` and `App.tsx`; measure the stamped entry; apply the
counter fallback if over 350 B (section 11). 3) The seven definitions, the `data-tour` attributes and
the TOUR-D25 condition. 4) Entry points (5.8), the `tour` field and the generator. 5) Contract, copy,
label, key and bundle tests. 6) Docs, console map and knowledge regenerated, release notes
regenerated. 7) The browser pass (12.6) on its own seeded Demo, screenshots for REC. Gates: as part
1, plus the `verdict-stability` lane (unchanged expectations), the rollback lane once (12.5), axe and
the reduced motion check on every touched page in both themes, the smoothness measurement on Case
Manager, Chat, Logs, Sources, Runbooks and Hunts (no regression against the integrated tree before
part 2). Hand-off `AS-BUILT.md` and a Journal entry.

---

## 15. Answers to the open user questions

None of the four questions changes the engine, the state or the entry points. Two can change a
sentence; both sentences are checked again in the part 2 anchor audit.

### If the user answers yes to question 1 (start a trial version by hand)

RBT section 14 then adds trial version runs labelled **Trial version, not published**. Replace the
grant variant body of `runbooks.trials` with: **A version in trial guides a separate investigation
beside the normal one on sampled cases, so you can compare the two before you publish it. A runbook
with no published version is listed in Start runbook under In trial (not published yet); a
publisher can start that version there, which leaves the case out of the trial’s figures.** The
anchor audit checks the labels against RBT's built copy (and the narrower RBT-D15 answer, if the
orchestrator confirms it, by rewording "a runbook with no published version" to match).

### If the user answers no to question 1 (the default)

The copy in 6.8 stands.

### If the user answers question 2 either way (vendor logos and screenshots)

No change: the Sources tour names **Where do I find this?** and vendor presets without saying what
their figures or marks are.

### If the user answers question 3 with option B (a native pull connector this round)

No change: **Add source walks you through choosing a connector or a vendor preset** covers it, and
Browse connectors lists it.

### If the user asks for the fork's autorun or the narrower "AI assists the run" (question 4)

The RBS-D24 sentence in `runbooks.runs` must stay true; the builder confirms it against the built
feature. Add to `runbooks.runs` after it: **On a case, the AI can run a runbook’s read-only lookups
and suggest decisions; a person records every decision.** If the built feature lets the AI record
decisions itself, the sentence is rewritten with the orchestrator before merge, and
`tour-copy.guard.test.ts` keeps its "no AI closes" rule.

### If the user answers no to question 4 (the default)

The copy in 6.8 stands.

---

## 16. Risks

| Risk | Mitigation |
|---|---|
| Entry budget | Measured +337 B with two boundaries; a measured fallback at +264 B; no Demo chip item, no router key |
| The tour takes keys or Escape from the page | The step is never a Radix layer and has no `data-state`; keys handled on the step only; key tests on Case Manager, the composer, the navigation and hover cards; the browser pass checks Alt+2, `]` and composer Escape |
| The ring hides under a shell layer | Spotlight `z-[41]`, card `z-[42]`; the `elementFromPoint` check on every step |
| Anchors drift as pages change | Contract test, the anchor audit, fallbacks and the centred missing line (never a broken tour), the browser pass in REC's screenshot run |
| Stale or untrue copy | Drafts resolved in the audit against named dependencies; the label guard; catalogue versions; the ui-standard checklist item |
| Push fatigue | One offer, new accounts only, at most three times, never with What's new, never on Chat, switchable off |
| A lost finished tour | Read before write and merge; the local mirror |
| Focus surprises in a non-modal step | TOUR-D20 rules, tested; Escape scoped to the step |
| Screen reader variance | Heading focus; manual checks or a stated limitation |

---

## 17. Critique resolutions

1. Accepted. The step is a portalled `div role="dialog"` with no `data-state` on desktop and phones,
   placed by the pure `place.ts` (flip and 16px shift) and handling Escape and arrows on itself only
   (TOUR-D2, 5.6.2); `onboarding.ts` `anotherDialogOpen` adds `[data-tour-step]` for What's new; key,
   composer, flyout and hover card tests (12.2, 12.3); section 10 rewritten. Also TOUR-D25, so the
   keys the triage tour names work with focus in the step.
2. Accepted. `shell.nav` is `aside[aria-label="Primary navigation"] .nav-clip`, pinned in the anchor
   contract; `isVisible` tests the element itself; the research row corrected (section 2); the
   spotlight is clamped to the viewport because the panel is full height and partly off screen in
   the rail.
3. Accepted. Spotlight `z-[41]`, card and sheet `z-[42]` (TOUR-D11); the Playwright ring check uses
   `elementFromPoint` with `pointer-events: auto` forced on the spotlight for the check only, since
   hit testing skips `pointer-events: none`; a Vitest class check.
4. Accepted. Sections 6.3 to 6.9 are drafts resolved in the anchor audit with a **Depends on**
   column (TOUR-D23); `runbooks.runs` quotes the RBS-D24 sentence and names **Why this runbook**;
   `runbooks.library` has a `settings:manage` variant naming **How a runbook is chosen**;
   `sources.connectors` says "a connector or a vendor preset"; the RBT label **In trial (not
   published yet)** is quoted exactly (in `runbooks.trials`, beside the trial it describes); the
   label guard checks every quoted label in its file.
5. Accepted. Catalogue field `view`; `sources`, `runbooks` and `hunts` are `"list"` and navigate to
   the bare page through the router when the route is off their list view (`onListView`, TOUR-D21).
   Unlike the critique's "any record key", a Hunts `run` or `lead` keeps the Reports tab and its
   anchors (`HuntsPage.tsx` 260 to 291), so only another tab counts there; leaving the list view
   during such a tour pauses it (TOUR-D12); tests for all three.
6. Accepted. The marker is written only when `loaded`, after a fresh `GET /api/prefs/user`, merged
   with the mirror; mirror only otherwise (TOUR-D4, `marker.ts`); tests for both cases.
7. Accepted. `WhatsNewHost` settles `'opened'` or `'nothing'` in `onboarding.ts`; the offer waits on
   that outcome when the gate mounts What's new, and waits for the next load if it is unset after
   10,000 ms; three cases tested.
8. Accepted with one change: switching off writes `{ tours_auto: false, tours_offer: null }`
   (TOUR-D26) and the help is true for every reader; the gate does not also check `tours_auto`,
   because every write of `false` clears the offer in the same patch and the check costs 19 B
   measured (section 11); the host still checks it. Tested.
9. Accepted. Stated in TOUR-D5, 5.1 and the Help Center page; a `tour-offer.test.tsx` case; no
   refresh added to `App.tsx`.
10. Accepted. Two boundaries; measured +72 B over one boundary (not under 40 B), so the store is
    folded into the gate module to stay inside 350 B (+337 B), with the counter fallback measured at
    +264 B (TOUR-D6, section 11).
11. Accepted. `WHATS_NEW_OPEN_DELAY_MS` moves to `onboarding.ts` (TOUR-D16); the bundle case also
    checks that no `WhatsNewHost.tsx` module reaches the tour chunk.
12. Accepted. One grammar, `<area>.<name>`; SRC's reserved name becomes `src.browse`, no
    `catalogue-search`; KGD sets no anchor (TOUR part 2 removes one if it merged); recorded in 4.3
    for the orchestrator to copy into the SRC and KGD specs (TOUR-D24).
13. Accepted. One optional step `sources.connectors`: `src.add`, then `src.browse`, then
    `src.demo-note`, with Demo, noGrant (**Ask a SOC administrator to connect one.**) and fallback
    copy; the fallback copy rule is defined in the planner (5.5).
14. Accepted in substance. The pull and receiver sentence is used as proposed. For leads, a
    `cases:reinvestigate` noGrant variant would still be false (Investigate also needs `hunts:run`,
    `cases:write` and a role floor, `hunts/grants.ts` 51), so the body says the role decides which
    actions show; and "a few days" would be false (the dialog's days, default 30), so it says "for
    the days you choose".
15. Accepted. "06:00 by default, in the review’s time zone" (the local time is a setting);
    "Ctrl+B (Cmd+B on a Mac)"; records in the Logs steps and catalogue; U+2019 in the catalogue,
    with a contract check.
16. Accepted. The facts copy names the Chat tab and Alt+6, never Ask AI; `ctx.phone` is
    `MOBILE_QUERY` and `SHEET_QUERY` is presentation only (TOUR-D19), with a 1280 by 450 test;
    `target()` falls back to the panel without a title row.
17. Accepted. The step hides only under a modal dialog (not a popover, a case sheet or an inspector
    beside the page) or the palette (TOUR-D22, `layers.ts`), with tests.
18. Accepted. The offer never shows on Chat; the 390 by 844 check confirms it, and the existing
    toast clearance covers registered bottom bars.
19. Accepted. `Context.tours` defaults to `frozenset()`; listed in 4.2 and 5.10; `Context.load`
    reads the catalogue.
20. Accepted. Part 1 regenerates the console map and the knowledge corpus (4.1, step 5 of 14).
21. Accepted in part. UIG2 is named in 4.3; the REC hand-off renames `WhatsNewGate` in AGENTS.md.
    `ChatWorkspace.tsx` renders the rail and strip from `HistoryRail.tsx`, where the anchors go, so
    it is listed read only; `HighlightRow` renders `TourStart`, which decides availability, so
    `pages/WhatsNew.tsx` is listed read only.
22. Accepted. The correction now says the installed Help Center shares the Console's origin; the
    router key stays dropped, signed off by the orchestrator (4.3); tour links from the installed
    Help Center go to ROADMAP; all seven tours stay required (TOUR-D1).
23. Accepted. `CASE_OPENED` advances with `travel: 'quiet'`; D3 and 5.2 say a session is a browser
    tab; the Round 16 test is renamed and asserts the offer; a pytest checks the stamped tour against
    `catalog.json`; the browser pass runs on its own seeded Demo and resets the tour keys first.
