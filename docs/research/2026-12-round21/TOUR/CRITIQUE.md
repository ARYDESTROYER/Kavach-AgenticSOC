# R21-TOUR: critique of the SPEC

Independent critic. Read only: the SPEC, PLAN.md, the TOUR research note, the other Round 21
specs (UIL, UIG1, UIG2, SRC, KGD, RBT, RBS) and the code at `dfbcd6bf`. Line numbers are in that
tree. Every item below was checked in the code; none relies on the writer's summary.

Verdict: the engine shape, the state model, the backend stamps and the entry plan are sound, and
most of the 20 research corrections hold. Five problems would ship a broken or harmful tour if
built as written (items 1 to 5): the step card disables the very shortcuts the tours teach and
poisons every Escape on the page, the Console tour's navigation anchor is a 6px hidden strip, the
ring is drawn under the navigation, the copy is frozen before the pages it describes exist, and a
page tour started from a record view never reaches its anchors.

---

## Major

### 1. The step card disables page shortcuts and swallows every Escape on the page (major)

**Evidence.**
* The card is a Radix `PopoverContent` (SPEC 5.6.2), so it carries `role="dialog"` and
  `data-state="open"`. The SPEC only taught the What's new check to skip it (`data-tour-step`).
  Three other helpers treat any such element as a blocking modal:
  * `webui/src/soc/pages/casedetail/caseSheet.ts` 43 to 49 `blockingDialogOpen()`, read by
    `pages/CaseManager.tsx` 2452 (the page keys `/`, `?`, `[`, J and K) and `pages/CaseDetail.tsx`
    2108 (Alt+1 to Alt+6, `]`). While a triage step shows, the keys that steps
    `case-manager.tabs` ("Alt+1 to Alt+6 move between them") and `case-manager.facts` ("press ]")
    tell the person to press do nothing.
  * `webui/src/soc/chat/shortcuts/useChatShortcuts.ts` 68 to 71 `anyLayerOpen()`, read by
    `chat/composer/Composer.tsx` 597: Escape no longer stops a running answer while a chat step
    shows.
  * `webui/src/soc/components/CaseHoverCard.tsx` 110 to 116: every case hover card refuses to open
    while a step shows.
* Radix registers the card as a dismissable layer with a capture-phase `keydown` listener on the
  document (`@radix-ui/react-use-escape-keydown` dist line 12) and, for the top layer, either the
  SPEC's `onEscapeKeyDown` calls `preventDefault()` (focus outside the step) or Radix calls it
  itself before dismissing (`@radix-ui/react-dismissable-layer` dist 83 to 88). Either way the
  native event reaches page handlers with `defaultPrevented` true, and these bail on it:
  `Composer.tsx` 568 and 594, `chat/composer/PromptRunner.tsx` 116,
  `components/nav-rail-interactions.tsx` 163 (Escape closes a navigation flyout, during the
  Console tour), `components/nav-rail-tip.tsx` 176, `useChatShortcuts.ts` 96. The SPEC's claims in
  5.6.2 ("the page keeps its Escape") and section 10 ("Alt+1 to Alt+6, `[`, `]`, Ctrl+K and the
  Logs keys keep working") are false.

**Fix.** Do not render the desktop card through a Radix layer. Draw it as a portalled
`div role="dialog"` with `aria-labelledby` and `aria-describedby`, no `aria-modal` and no
`data-state` attribute (exactly as the phone sheet already is), positioned by the host from the
same target rect the spotlight uses: preferred side, flip when it does not fit, shift inside a 16px
collision padding, repositioned on the spotlight's scroll, resize and `ResizeObserver` ticks.
Escape and the arrow keys are handled in the card's own `onKeyDown`, never on the document. With no
`data-state="open"`, the three helpers above ignore the step without edits to UIG1's or the chat's
files; `onboarding.ts` `anotherDialogOpen` (owned by TOUR) adds `[data-tour-step]` for the What's
new host only, so What's new still waits while a step shows. Add tests: with a step shown, Alt+2 and
`]` act in Case Manager, Escape in the composer stops a fake running turn, Escape closes an open
navigation flyout, and a case hover card opens; and a test that no `[role="dialog"][data-state=
"open"]` exists while only a tour step is shown. Correct section 10's keyboard sentence once the
tests pass.

### 2. The `shell.nav` alias points at a 6px hidden click strip (major)

**Evidence.** `webui/src/soc/components/NavSidebar.tsx` 805 to 815: `data-testid="nav-strip"` is a
`button` with `tabIndex={-1}`, `aria-hidden="true"` and `absolute inset-y-0 left-60 w-1.5`, the
6px toggle strip past the panel's edge, not the navigation. The research box "(0,0 240x900)" was
mis-measured. The resolver's own `isVisible` rule (SPEC 5.6.1: no `[aria-hidden="true"]` ancestor)
rejects it if "ancestor" includes the element itself, so `console.nav`, a required step, shows
centred with **This part is not on screen right now.** on every desktop start of the one tour the
Console offers automatically; if it accepts it, the ring is a 6px vertical line. `console.case-
manager` falls back to the same alias.

**Fix.** Alias `shell.nav` to the panel itself: `aside[aria-label="Primary navigation"]` (line 749)
or the `.nav-clip` panel, which are existing literals and cost no entry bytes; pin the chosen
literal in `tour-anchors.contract.test.ts`; say in 5.6.1 whether `isVisible` tests the element
itself for `aria-hidden` (it should). Correct the research row in section 2.

### 3. The ring and the dim are drawn under the navigation (major)

**Evidence.** SPEC 5.6.2 puts the spotlight at `z-[35]` "above the 30 top bar, below the 40 card".
The desktop navigation is `fixed ... z-40` with an opaque `bg-surface` panel
(`NavSidebar.tsx` 752 and 758). The anchors of `console.case-manager` (`nav-case_manager`) and
`console.help` (`nav-docs`) lie inside that panel, so their 4px ring lies inside it too and is
painted over: two of the six desktop steps of the offered tour show no ring, and the dim never
covers the navigation. The card at `z-40` only wins over the panel by DOM order.

**Fix.** Order the layers explicitly against the shell: spotlight `z-[41]` (above the navigation),
card `z-[42]` (above the spotlight's dim), both under dialogs and sheets (`z-50`) and the skip link
(`z-[100]`, `AppShell.tsx` 1363). Add a Playwright assertion in `measure-tours.mjs` that
`document.elementFromPoint` at the ring's edge returns the spotlight for every step, and a Vitest
check of the class names.

### 4. Copy is declared final before the pages it describes are built, and misses what the plan says the tour must cover (major)

**Evidence.** SPEC header and 6.2 ("Copy is final"; "The copy does not change with the audit").
PLAN 2.6 item 1: "The tour must be written last, against the integrated tree, and must cover:
Browse connectors and presets, 'Where do I find this?', the selection method on the Response tab
('Why this runbook'), and In trial entries in Start runbook." What the SPEC covers:
* Selection method: only "why it was chosen". RBS-D22 (RBS SPEC 188) adds **Why this runbook** and
  strips that read "Chosen by {method}" and "Attached for people only"; RBS-D24 (190) requires "one
  truthful sentence about guidance everywhere": "A runbook that guides the agent can change what it
  concludes. A runbook never closes or escalates a case: code decides that against your auto-close
  policy." The tour's `runbooks.runs` says only "never closes a case" and nothing about guidance
  changing conclusions, and no step names the Settings toggle **How a runbook is chosen** for the
  people who can change it.
* Presets: `sources.add` names "choosing a connector" only.
* In trial: the RBT label is **In trial (not published yet)** with **Open the trial** (RBT SPEC 120,
  517); the tour says "listed under In trial".

**Fix.** Mark sections 6.3 to 6.9 as drafts resolved in the part 2 anchor audit, and add a per-step
"depends on" column naming the package and fact each sentence relies on (UIG1 queue row words,
RBS strip and sheet names, SRC presets and Browse connectors, KGD trigger text, RBT group label,
UIG2 hunt state words). Required content: `runbooks.runs` uses the RBS-D24 sentence verbatim and
names **Why this runbook**; a `settings:manage` grant variant of `runbooks.library` or
`runbooks.runs` adds "Settings, Integrations, Runbooks, How a runbook is chosen sets how a runbook
is picked."; `sources.add` reads "choosing a connector or a vendor preset"; the RBT variant quotes
**In trial (not published yet)**. `tour-copy.guard.test.ts` gains a check that every quoted label
in a step exists as a literal in the named file.

### 5. A page tour started on a record view never reaches its anchors (major)

**Evidence.** SPEC 5.6: the host navigates only "when the page differs, so a case or a query
already open is kept". The registry's record keys (`webui/src/soc/router.tsx` 187, 189, 197):
`runbooks` `id` opens one runbook (`pages/Runbooks.tsx` 700, a different header with no help tip),
`sources` `sourceId` opens a source page, `hunts` `tab`, `run`, `lead`. Starting **Work with
runbooks** from search, the Help Center or What's new while a runbook is open shows
`runbooks.figures`, `runbooks.library`, `runbooks.gaps` and `runbooks.runs` (all required) as four
centred "not on screen" cards. The same happens to `sources.add` on a source page and, on the Leads
tab, to most of the Hunts tour.

**Fix.** Add `view?: NavOpts | 'list'` to the catalogue entry: `logs`, `case-manager` and `chat`
keep today's rule; `runbooks`, `sources` and `hunts` navigate to `navigate(page)` with no options
whenever the current options hold any of that page's record keys (through `navigate`, so the
unsaved-changes guard still asks, TOUR-D13). Test each of the three in `tour-host.test.tsx`.

---

## Minor

### 6. `tours_seen` can lose finished tours (lost update)

**Evidence.** The marker is computed from the local list (SPEC 5.6 "Marker") and sent through
`patchMisc` (`webui/src/soc/prefs.tsx` 227 to 239), which sends the delta and never re-reads. The
store replaces a list value wholesale (`backend/app/stores/user_prefs.py` 129 and 155 to 162). Two tabs
finishing different tours, or a session whose preferences read failed (`stage` 1, `loaded` false,
prefs.tsx 176 to 197; the gate starts the host on a request without `loaded`), write a list that
drops tours the account already holds. The audit row then records the removal.

**Fix.** Write the marker only when `loaded` is true (mirror locally otherwise), and read
`GET /api/prefs/user` immediately before the write and merge, as the What's new mirror rule already
merges. Test both cases.

### 7. The offer waits forever when What's new decides to show nothing

**Evidence.** SPEC 5.6 makes the offer wait for `whats_new_seen === WHATS_NEW_LATEST`.
`whats-new/decide.ts` 66 to 79 returns no plan (nothing opens, no marker written) for an older
marker whose newer highlights this viewer cannot use, and for a marker written by a different
build (rolling deploys, the rollback lane); `WhatsNewHost.tsx` 68 to 70 also treats this browser's
mirror as seen without changing the account marker. In each case the offer never shows.

**Fix.** Have `WhatsNewHost` publish a module flag in `onboarding.ts` (`whatsNewSettled:
'opened' | 'nothing'`) once it decides; the offer waits on that flag (or on the marker equality when
the What's new host is not mounted), not on the marker alone. Test the three cases.

### 8. The switch is dead for existing accounts and can keep the tour chunk loading forever

**Evidence.** The gate loads the tour chunk whenever `misc.tours_offer` is set (SPEC 5.4). If the
person turns **Offer guided tours** off before the offer showed, the offer never shows, so the
count never goes down and the chunk loads on every page load. For every account without a stamp
(all existing accounts) the switch changes nothing, yet its help says "the Console may offer you a
short tour ... as it does for a new account" (SPEC 5.9).

**Fix.** Turning the switch off writes `{ tours_auto: false, tours_offer: null }`; the gate also
requires `misc.tours_auto !== false` for the offer branch. Rewrite the help as true for every
reader: "When this is on, a new account is offered a short tour of the Console, at most three
times. Every tour stays in the Help Center and in search. Saved to your account." Or show the
switch only while an offer is pending; either way, say which in 5.9 and test it.

### 9. After the wizard the stamp is invisible until the next preferences read

**Evidence.** The backend stamps at `POST /api/setup/complete` (SPEC 5.1), but the Console's copy
of the preferences was read before the wizard and `patchMisc` never refreshes it
(`prefs.tsx` 227 to 239; `App.tsx` 193 to 196 only patches `whats_new_seen`). The first person
sees the offer on the next page load, not after the wizard, which section 8 and the docs do not
say. Answer to open question 3: the backend stamp is acceptable (it also covers the environment
admin and sign-in off), but this behaviour must be stated.

**Fix.** State it in 5.1 and the Help Center page, and add a `tour-offer.test.tsx` case; do not add
a `refresh()` call to `App.tsx` (entry bytes).

### 10. One Suspense boundary couples the two lazy hosts

**Evidence.** SPEC 5.4 puts `<Host />` and `<Tour />` under one `Suspense`. A tour request is a
synchronous store update, so the new `React.lazy` suspends once and React hides the mounted What's
new host (its portal included) for that render; the reverse holds when What's new loads after the
tour host. The SPEC accepts "a microtask", but the What's new dialog's close animation and layout
effects are cut, and the welcome waits for the tour chunk when both start together.

**Fix.** Two boundaries, one per host; measure the bytes (expected under 40 B) inside the 350 B
allowance.

### 11. `WHATS_NEW_OPEN_DELAY_MS` would pull the release notes into the tour chunk

**Evidence.** SPEC 5.6 reuses `WHATS_NEW_OPEN_DELAY_MS`, which is exported from
`whats-new/WhatsNewHost.tsx` 37, a module that imports `RELEASE_NOTES` (line 24). TOUR-D16 moves
three helpers but not this constant.

**Fix.** Move the constant to `onboarding.ts` with the helpers (re-exported from the host), and
keep the bundle case "the tour chunk does not contain the first highlight title".

### 12. Anchor names disagree with SRC and KGD

**Evidence.** SRC SPEC 435 reserves `data-tour="sources-browse"` and `data-tour="catalogue-
search"`; KGD SPEC 342 sets `data-tour="key-guide-trigger"`. TOUR's grammar is `<area>.<name>`
(SPEC 5.5 `AnchorId`) and its table uses `src.browse`. Whichever lands first, the contract test
(every `data-tour` literal is used and matches the grammar) fails.

**Fix.** Settle one grammar with the orchestrator before SRC part 2 and KGD part 2 build
(recommended: TOUR's `src.browse`, `src.catalogue-search`, `src.key-guide`), and record it in all
three specs' cross-package sections.

### 13. Browse connectors for people who cannot manage sources is not toured

**Evidence.** SRC-D14 (SRC SPEC 79, 853): **Browse connectors** shows wherever Add source does not,
in Demo mode and for a viewer without `sources:manage`. TOUR's `sources.demo` step shows only with
Demo active; outside Demo a read-only viewer gets neither step. Also `sources.add` is required with
no fallback, while `demoManaged` is true when any source is a Demo source even with Demo off
(`pages/Sources.tsx` 248), which then shows a centred missing card.

**Fix.** One step `sources.connectors`: `src.add` for holders of `sources:manage` outside Demo,
otherwise `src.browse` with the Demo and no-grant variants ("Ask a SOC administrator to connect
one." per SRC 6.4), fallback `src.demo-note`.

### 14. Two copy sentences are false against the code

**Evidence.**
* `sources.add`: "connecting and testing it, and mapping its fields before anything is saved". The
  push flow saves before **Check delivery** (`sources/add/AddSourceSteps.tsx` 75 to 81).
* `hunts.leads`: "Investigate starts an AI investigation" shows to everyone, but Investigate is
  offered only with `cases:reinvestigate` (`hunts/LeadActions.tsx` 2 to 4); "Mark benign hides a
  lead" understates a suppression per method family for a number of days (same file).

**Fix.** "... connecting it and mapping its fields. A pull source is tested before it is saved; a
receiver checks delivery after." Give `hunts.leads` a `noGrant` variant for `cases:reinvestigate`,
and say "Mark benign hides similar leads for a few days."

### 15. Smaller copy rule breaks

**Evidence and fix.**
* `hunts.state` says "at 06:00" with no zone; the Round 19 rule is that every time names its zone,
  and UIG2 6.1 prints **On · next run Thu 06:00 (UTC)**. Say "at 06:00 in your organisation’s time
  zone".
* `console.nav` says "Ctrl+B" while the toggle declares `Control+B Meta+B` (`NavSidebar.tsx` 772)
  and `console.search` says "Cmd+K on a Mac". Say "Ctrl+B (Cmd+B on a Mac)".
* `logs.fields` and `logs.event` call rows "events"; under R20-D4 an undeclared record is never
  called an event (`components/logs/explorer/VolumeChart.tsx` 6 to 10). Use "records".
* The `sources` catalogue summary has a straight apostrophe ("source's", SPEC 348) against the
  section 9 rule; the guard reads `catalog.json`, so it fails. Use U+2019.

### 16. `case-manager.facts` names a control that can be hidden on desktop, and the planner's phone flag is undefined

**Evidence.** Ask AI is hidden by a pane container query (`hidden @[40rem]/case:inline-flex`,
`pages/CaseDetail.tsx` 2676), not by the viewport; with the queue and the inspector open a desktop
case pane can be narrower than 40rem, yet only the sheet query picks the phone copy. Separately,
`planTour` takes `ctx.phone` (5.5) but the SPEC never says whether it is `MOBILE_QUERY`
(767.98px, the shell's layout) or `SHEET_QUERY` (also `max-height: 479.98px`, 5.6). With the
second, a short desktop window uses the phone anchor `button[aria-label="Open navigation"]`, which
the desktop shell does not render.

**Fix.** Make the facts copy independent of Ask AI ("The Chat tab, Alt+6, asks the assistant about
this case"). Define `ctx.phone` as `MOBILE_QUERY` (anchors and copy follow the shell) and keep
`SHEET_QUERY` for presentation only; test a 1280 by 450 window. Also define `target(el)` for a
`Panel` with no title row (fall back to `el`).

### 17. The step disappears when the person uses the control it points at

**Evidence.** The hide rule fires for every open dialog (SPEC 5.6). The Case facts side sheet
(the narrow-pane inspector, a case sheet marked `data-case-sheet`, `caseSheet.ts` 22 and 43 to 49), the Demo chip popover
(`DemoIndicator.tsx` 121) and the Logs event sheet are dialogs, so `case-manager.facts`,
`console.demo` and `logs.event` vanish the moment the person follows their advice.

**Fix.** Do not hide for elements carrying `CASE_SHEET_ATTR`, for a popover whose trigger is the
current anchor, or for side sheets of kind `inspector`; hide only for modal dialogs and the palette.

### 18. The persistent offer can cover the chat composer on phones

**Evidence.** The offer is a sonner toast with `duration: Infinity` (5.8.7), bottom-right, which
sonner draws full width at the bottom on narrow screens; `--soc-toast-clearance` lifts toasts only
above registered bars (`webui/src/ui/sonner.tsx` 16 to 19), not the composer. A person landing on
Chat on a phone has the focused composer partly covered until they answer (WCAG 2.4.11).

**Fix.** Skip the offer while the route is `chat`, or register the clearance while it shows; add a
390 by 844 measurement of the composer's visible area with the offer up.

### 19. The generator change breaks its existing tests

**Evidence.** `scripts/test_build_release_notes.py` 47 to 55 builds `Context(...)` with keywords;
SPEC 5.10 adds a required `tours` field to the frozen dataclass, so every existing case fails.

**Fix.** `tours: frozenset[str] = frozenset()` with `Context.load` reading `catalog.json`, or update
`make_ctx`; say which in 4.2.

### 20. Part 1 changes generated knowledge files it does not list

**Evidence.** The new `SETTING_ANCHORS` row becomes a console map card
(`soc/__tests__/console-map.contract.test.ts` 307 to 321), so `backend/app/knowledge/console_map.json`
and the app knowledge corpus change in part 1, and the part 1 gate `build_app_knowledge.py --check`
fails unless they are regenerated there. SPEC 4.2 regenerates only in part 2.

**Fix.** Add "regenerate the console map and knowledge corpus" to part 1's steps and file list.

### 21. File list and shared-file notes are incomplete

**Evidence and fix.**
* UIG2 also edits `CustomizationSection.tsx` and `settings-sections-meta.ts` (UIG2 SPEC 164 to 168,
  358); name UIG2 beside RBS part 4 in the cross-package note.
* The docked chat history rail is in `chat/workspace/ChatWorkspace.tsx` 814, not `HistoryRail.tsx`;
  add the file to 6.2 and 4.2.
* The page-level **Take the tour** on the What's new page needs `pages/WhatsNew.tsx`, which is not
  listed.
* `AGENTS.md` names `WhatsNewGate` (layout and Round 16 lines); hand REC the rename.

### 22. Section 2's Help Center correction is half true; answer to open question 1

**Evidence.** The installed Help Center is served from the Console's own origin under
`/docs/<major.minor>/` (`pages/Docs.tsx` links it as `installedDocsUrl`); only the published copy is
on another origin. A relative link would work in the copy the Console opens.

**Fix.** Keep the decision (dropping the router key saves 154 B and nothing in the Console needs it;
the orchestrator signs off the deviation from plan 5.2), but rewrite the correction truthfully and
put "tour links from the installed Help Center" in ROADMAP. Open question 2: all seven tours are
required (D18, plan 5.9 item 6); keep them.

### 23. Smaller gaps

* **Focus on a case the person opened.** `CASE_OPENED` is treated "as NEXT" (5.5), so focus jumps
  from the row the person clicked to the card. Advance without moving focus in that case.
* **"Sessions" are tabs.** The pushed flag and the decrement are per `sessionStorage`, so a second
  tab in the same sign-in can show the offer after What's new opened in the first. Say so in D3, or
  use a flag keyed to the sign-in session id.
* **Test names.** `test_round16_whats_new.py::test_a_stamp_without_an_id_or_a_name_writes_nothing`
  becomes false (a stamp without an id now writes the offer); rename it and assert the offer.
* **Backend and catalogue parity.** The backend hard-codes `console:3`; add a pytest that reads
  `webui/src/soc/tours/catalog.json` and finds `console` (the pattern of
  `test_latest_update_id_is_the_newest_id_the_console_notes_name`).
* **The browser pass and the shared Demo.** `measure-tours.mjs` finishes tours (audited
  `tours_seen` rows) and consumes offers, and the determinism check needs a fresh seeded Demo; state
  that it runs on its own Demo instance and resets the account's `misc` keys before each run.

---

## Checked and holding

The six navigation groups; Take action as the phone overflow and the hidden More options;
`case-inspector-toggle` and `case-ask-ai`; `_AUDITED_MISC_KEYS` and the audit path (one row, 503
with nothing saved, no row for a normalised resend); `model_dump(exclude_none=True)` keeping `None`
inside `misc` (checked in the backend environment); the deep merge and the normalisers removing
`None`; only a factory reset sets `setup_complete` back to false, so the first-completion stamp
never reaches an existing account; `run-demo.sh` posting `setup/complete` after the seed; sonner
1.7.4's Alt+T default with no Console conflict; `PopoverClose`, `HelpTip.footer`, `Panel`
`data-panel` and `data-panel-title-row`; `isSafeCaseId`; the What's new bundle test keeping the gate
path; the prototype's entry figures. No non-negotiable is broken by the design: no read, no model
call, no new storage, audit before visible for the one audited key, and copy that never says the AI
closes a case.
